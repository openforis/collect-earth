import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { attr, cepProperties, childrenOf, elements, hiddenKeys, parseSurvey, readCep, surveyInfo } from '../cep.js';
import { hasPolygonColumn, plotOutline, visibleId } from '../plotShape.js';
import { plotFileOf } from '../plotFileCache.js';
import { isNumber } from '../plots.js';
import { requireProjectMembership } from '../plugins/projectAuth.js';
import { fileKeyCount, keyShape, splitKey } from '../rounds.js';
import type { Store } from '../store/store.js';
import type { PlotPlace, PlotPlaces } from '../wire/map.js';

/** Most plots one call may ask for (a page of the Quality tab's differences). */
export const MAX_PLACES = 200;
/** Longest plot id, as for a decision. */
const MAX_PLOT = 1000;
/** Plot files whose places are kept (least recently used out first)... */
export const MAX_CACHED_FILES = 8;
/** ...holding this many places together at most (a file with more is read each time). */
export const MAX_CACHED_PLACES = 250_000;
/** What is read once from a served project file: its first spatial reference system, its plot shape's properties, its hidden keys. */
export interface SurveyFacts {
  srid: string;
  properties: Map<string, string> | null;
  hidden: boolean[] | null;
  /** The root entity's key attributes (name, type), in order; null without a readable project file. */
  keys?: { name: string; type: string }[] | null;
}

/** Served project files whose facts are kept. */
/** Survey facts kept (a few hundred bytes each): one per project in use; each miss reads the whole project file. */
export const MAX_CACHED_SRS = 256;

/**
 * A coordinate field as Collect Earth reads it (KmlGenerator.getPlotObject): a decimal
 * comma is a point, and it must be a number; null otherwise or out of range.
 */
export function coordinate(value: string | undefined, limit: number): number | null {
  const text = (value ?? '').replace(',', '.').trim();
  if (!isNumber(text)) {
    return null;
  }
  const n = Number(text);
  return Number.isFinite(n) && Math.abs(n) <= limit ? n : null;
}

/**
 * Whether a spatial reference system is WGS84 latitude and longitude (GeoUtils.isUsingWGS84): none, LATLONG, WGS84 or
 * EPSG:4326. Collect Earth takes plots only so, in decimal degrees: it converts no other system (acceptCep refuses a
 * project file whose survey has one).
 */
export function isWgs84(srid: string): boolean {
  const s = srid.trim().toUpperCase();
  return s === '' || s === 'LATLONG' || s === 'WGS84' || s === 'EPSG:4326';
}

/** A project file's survey's first spatial reference system when it is not WGS84 (isWgs84); null when it is, or the survey cannot be read. */
export function otherSrsOf(cep: Buffer): string | null {
  try {
    const files = readCep(cep);
    const srid = firstSrid(new TextDecoder().decode(files.entries.get(files.surveyPath)!));
    return isWgs84(srid) ? null : srid.trim();
  } catch {
    // An unreadable file is refused, or not, by what reads it next
    return null;
  }
}

/** The id of a survey's first spatial reference system ("" when it has none), as KmlGenerator reads it. */
export function firstSrid(idmXml: string): string {
  const { surveyChildren } = parseSurvey(idmXml);
  const list = elements(surveyChildren, 'spatialReferenceSystems')[0];
  const first = list ? elements(childrenOf(list), 'spatialReferenceSystem')[0] : undefined;
  return (first && attr(first, 'srid')) ?? '';
}

/** The places of one plot file, and whether its rows hold polygons. */
export interface FilePlaces {
  places: ReadonlyMap<string, readonly [number, number]>;
  polygons: boolean;
}

/** Every place of a plot file's rows (the first row giving a plot a place wins), as Collect Earth reads them. */
export function placesOfPlotFile(file: Parameters<typeof plotFileOf>[0], keyCount: number): FilePlaces {
  const places = new Map<string, readonly [number, number]>();
  const rows = plotFileOf(file, keyCount).rows;
  // As Collect Earth: a polygon column in the (first) row means the plots are those polygons.
  const polygons = rows.length > 0 && hasPolygonColumn(rows[0].fields);
  for (const row of rows) {
    if (places.has(row.id)) {
      continue;
    }
    const lat = coordinate(row.fields[keyCount], 90);
    const lon = coordinate(row.fields[keyCount + 1], 180);
    if (lat !== null && lon !== null) {
      places.set(row.id, [lat, lon]);
    }
  }
  return { places, polygons };
}

/** A plot file's places by the plot without its round (the first round's place where rounds differ), made once per file read. */
const unroundedPlaces = new WeakMap<ReadonlyMap<string, readonly [number, number]>, Map<string, readonly [number, number]>>();
function withoutRound(places: ReadonlyMap<string, readonly [number, number]>, keyCount: number, roundIndex: number): Map<string, readonly [number, number]> {
  let byPlot = unroundedPlaces.get(places);
  if (!byPlot) {
    byPlot = new Map();
    for (const [id, at] of places) {
      const { plot } = splitKey(id, keyCount, roundIndex);
      if (!byPlot.has(plot)) byPlot.set(plot, at);
    }
    unroundedPlaces.set(places, byPlot);
  }
  return byPlot;
}

/** Least recently used out first. */
function touch<K, V>(map: Map<K, V>, key: K, value: V): void {
  map.delete(key);
  map.set(key, value);
}

/**
 * Where plots are, read from a project's plot files and served project file, with what
 * was read kept: the places of each plot file by its checksum (so turning the page of
 * the differences does not read every file again), and the spatial reference system of
 * each served project file.
 */
export class PlotPlaceReader {
  private readonly files = new Map<string, FilePlaces>();
  private cachedPlaces = 0;
  private readonly facts = new Map<string, SurveyFacts>();
  /** Facts being read, by the same key as `facts`: asked again meanwhile, the same read */
  private readonly readingFacts = new Map<string, Promise<SurveyFacts>>();

  constructor(private readonly store: Store) {}

  /**
   * Where some plots are, as Collect Earth places them (KmlGenerator.getPlotObject): the
   * latitude is the column after the plot's key columns and the longitude the next one,
   * in the survey's first spatial reference system. Only latitude and longitude are
   * read (Collect Earth transforms other systems; for those no place is given). A plot
   * in several files takes the first file listed that gives it a place; a plot in none,
   * or without numeric coordinates, is left out.
   */
  async places(projectId: string, plots: readonly string[], log: FastifyRequest['log']): Promise<PlotPlaces> {
    const wanted = new Set(plots);
    const facts = await this.surveyFacts(projectId, log);
    if (wanted.size === 0) {
      return { places: [], outline: plotOutline(facts.properties) };
    }
    if (!isWgs84(facts.srid)) {
      return { places: [], outline: { kind: 'place' }, unsupportedSrs: facts.srid };
    }
    const [info, files] = await Promise.all([this.store.getRoundInfo(projectId), this.store.listCsvFiles(projectId)]);
    const keyCount = fileKeyCount(info);
    // A survey whose key holds the round, with the round in the plot file too: the file names its plots with their
    // round ("1,1"), the export and the analysis without it ("1"). A plot is where it is in every round.
    const { roundIndex } = keyShape(info);
    const unrounded = roundIndex !== null && roundIndex < keyCount;
    const found = new Map<string, PlotPlace>();
    // A plot file with polygons: Collect Earth draws those, not the survey's shape.
    let polygons = false;
    for (const meta of files) {
      if (found.size === wanted.size) {
        break;
      }
      const file = await this.placesOfFile(projectId, meta.id, meta.checksum, keyCount, log);
      polygons ||= file?.polygons ?? false;
      const byPlot = file && unrounded ? withoutRound(file.places, keyCount, roundIndex) : undefined;
      for (const plot of wanted) {
        const at = found.has(plot) ? undefined : (file?.places.get(plot) ?? byPlot?.get(plot));
        if (at) {
          found.set(plot, { plot, lat: at[0], lon: at[1], name: visibleId(plot, facts.hidden) });
        }
      }
    }
    return { places: [...wanted].flatMap((plot) => found.get(plot) ?? []), outline: plotOutline(facts.properties, polygons) };
  }

  /** What the served project file says of its plots ("" srid, no properties, no keys when it has none or cannot be read). */
  async surveyFacts(projectId: string, log: FastifyRequest['log']): Promise<SurveyFacts> {
    const none: SurveyFacts = { srid: '', properties: null, hidden: null, keys: null };
    const info = await this.store.getCepInfo(projectId);
    if (!info) {
      return none;
    }
    const key = `${projectId}\u0000${info.bytes}\u0000${info.updatedAt}`;
    const hit = this.facts.get(key);
    if (hit !== undefined) {
      touch(this.facts, key, hit);
      return hit;
    }
    const pending = this.readingFacts.get(key);
    if (pending) return pending;
    const reading = this.readFacts(projectId, key, none, log);
    this.readingFacts.set(key, reading);
    try {
      return await reading;
    } finally {
      this.readingFacts.delete(key);
    }
  }

  private async readFacts(projectId: string, key: string, none: SurveyFacts, log: FastifyRequest['log']): Promise<SurveyFacts> {
    let facts = none;
    let cep: Awaited<ReturnType<Store['getCep']>>;
    try {
      cep = await this.store.getCep(projectId);
    } catch (err) {
      log.warn({ err }, 'could not read the project file');
      return none; // not kept: a passing failure (the database) is read again next time
    }
    try {
      if (cep) {
        const files = readCep(cep);
        const idm = new TextDecoder().decode(files.entries.get(files.surveyPath)!);
        facts = { srid: firstSrid(idm), properties: cepProperties(files), hidden: hiddenKeys(idm), keys: surveyInfo(idm).keys.map((k) => ({ name: k.name, type: k.type })) };
      }
    } catch (err) {
      log.warn({ err }, 'could not read the plot shape of the project file');
    }
    touch(this.facts, key, facts);
    while (this.facts.size > MAX_CACHED_SRS) {
      this.facts.delete(this.facts.keys().next().value as string);
    }
    return facts;
  }

  /**
   * Every place of one plot file (the first row giving a plot a place wins), or null when it
   * cannot be read; kept by checksum and key count (a file of more than MAX_CACHED_PLACES places
   * is read each time). Also the places of order 'nearby' (Task 15). `inHand`: the file already
   * read (its content is parsed, not read again by id, so the places are of that very content).
   */
  async placesOfFile(
    projectId: string,
    fileId: string,
    checksum: string,
    keyCount: number,
    log: FastifyRequest['log'],
    inHand?: Parameters<typeof plotFileOf>[0],
  ): Promise<FilePlaces | null> {
    const key = `${checksum}\u0000${keyCount}`;
    const hit = this.files.get(key);
    if (hit) {
      touch(this.files, key, hit);
      return hit;
    }
    try {
      const file = inHand ?? (await this.store.getCsvFile(projectId, fileId));
      if (!file) {
        return null;
      }
      const result = placesOfPlotFile(file, keyCount);
      this.keep(key, result);
      return result;
    } catch (err) {
      log.error({ err, csvFileId: fileId }, 'could not read the plot file');
      return null;
    }
  }

  private keep(key: string, file: FilePlaces): void {
    if (file.places.size > MAX_CACHED_PLACES) {
      return;
    }
    // Two requests that both missed: the entry replaced no longer counts
    const replaced = this.files.get(key);
    if (replaced) this.cachedPlaces -= replaced.places.size;
    this.files.set(key, file);
    this.cachedPlaces += file.places.size;
    while (this.files.size > MAX_CACHED_FILES || this.cachedPlaces > MAX_CACHED_PLACES) {
      const [oldest, entry] = this.files.entries().next().value as [string, FilePlaces];
      this.files.delete(oldest);
      this.cachedPlaces -= entry.places.size;
    }
  }
}

/**
 * Where the plots of the Quality tab's differences and the review queue are (coordinators
 * and reviewers, read-only), so the dashboard can link each to Google Earth and Earth Map: POST { plots: [...] } -> { places: [{ plot, lat, lon }] },
 * with `unsupportedSrs` (and no places) when the survey's coordinates are not latitude
 * and longitude. The plots are units as the quality figures pair them (Difference.plot).
 */
export async function registerPlotPlaceRoutes(app: FastifyInstance, store: Store, reader = new PlotPlaceReader(store)): Promise<void> {
  const reviewer = { preHandler: requireProjectMembership(store, 'reviewer') };
  app.post('/v1/projects/:pid/quality/places', reviewer, async (request: FastifyRequest, reply: FastifyReply) => {
    const plots = (request.body as { plots?: unknown } | null)?.plots;
    if (
      !Array.isArray(plots) ||
      plots.length > MAX_PLACES ||
      !plots.every((p): p is string => typeof p === 'string' && p.length > 0 && p.length <= MAX_PLOT)
    ) {
      return reply.code(400).send({ error: 'bad_request', reason: `plots must be a list of at most ${MAX_PLACES} plot ids of 1-${MAX_PLOT} characters` });
    }
    const { projectId, role } = request.membership!;
    // A reviewer is given no reference plot's place (Decision 10): the answer is as for a plot in no file.
    let asked: readonly string[] = plots;
    if (role !== 'admin') {
      const reference = new Set((await store.listReferencePlots(projectId)).map((r) => r.plotKey));
      if (reference.size > 0) asked = plots.filter((p) => !reference.has(p));
    }
    return reply.send((await reader.places(projectId, asked, request.log)) satisfies PlotPlaces);
  });
}
