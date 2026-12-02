import type { AnalysisModel } from "./api";
import { defaultChange, plotColumn } from "./analysisInsights";
import { whereSql, type Filter, type Question } from "./analysisQuestion";
import { surveyRoles } from "./analysisSuggest";
import { quoteIdent, type Cube, type CubeColumn } from "./analysisView";

// The analysis's Map tab: the plots of the view on a map, coloured by any question; as dots or as a grid of cells (the
// share of an answer where the plots are many); the land use year by year where the survey asks when it changed; the
// plots chosen by drawing on the map, to keep only them in the analysis; and the plots as a file for a GIS. What is
// worked out here is pure, and tested; the drawing is components/analysis/MapExplorer.tsx.

// --- the fields ------------------------------------------------------------------------------------------------------

/** The fields a map can be coloured by: answers in words (a colour each) and numbers (classes), not the plot's own id. */
export function mapColourFields(cube: Cube): CubeColumn[] {
  return cube.columns.filter((c) => c.group !== "area" && c.id !== "_plot" && (c.kind === "text" || c.kind === "boolean" || c.kind === "number") && !c.time);
}

/** The field the map is coloured by at first: the view's first row field, else the survey's main question. */
export function defaultMapColour(model: AnalysisModel, cube: Cube, question: Pick<Question, "rows" | "columns">): string | null {
  const offered = new Set(mapColourFields(cube).map((c) => c.name));
  const main = plotColumn(cube, surveyRoles(model).main?.name)?.name;
  return [...question.rows, ...question.columns, main].find((n): n is string => !!n && offered.has(n)) ?? null;
}

/** The fields of a land use change on the map: before, after, and the year it happened where the survey asks it. */
export interface MapChange {
  from: string;
  to: string;
  year: string | null;
}

export function mapChange(model: AnalysisModel, cube: Cube): MapChange | null {
  const change = defaultChange(model, cube);
  if (!change) return null;
  return { ...change, year: plotColumn(cube, surveyRoles(model).year?.name)?.name ?? null };
}

/** A plot's popup says at most this many answers. */
export const POPUP_FIELDS = 8;

/**
 * The fields read for each plot: what it is coloured by first, then the change's, the view's rows and columns and the
 * survey's main question (the popup's lines, and the properties of the plots in a GIS file), each once.
 */
export function mapFields(model: AnalysisModel, cube: Cube, question: Pick<Question, "rows" | "columns">, colour: string | null, change: MapChange | null): string[] {
  const names = new Set(cube.columns.map((c) => c.name));
  const main = plotColumn(cube, surveyRoles(model).main?.name)?.name;
  const wanted = [colour, change?.from, change?.to, change?.year, ...question.rows, ...question.columns, main];
  return [...new Set(wanted.filter((n): n is string => !!n && names.has(n)))].slice(0, POPUP_FIELDS);
}

/** The SQL of the plots behind the view: each plot once, with its value of each field (`v<i>`). */
export function mapRowsSql(cube: Cube, fields: readonly string[], filters: readonly Filter[]): string | null {
  const plot = cube.columns.find((c) => c.id === "_plot")?.name;
  if (!plot) return null;
  const values = fields.map((f, i) => `, any_value(${quoteIdent(f)}) AS v${i}`).join("");
  return `SELECT ${quoteIdent(plot)} AS plot${values} FROM (${cube.sql}) AS cube WHERE ${whereSql(cube, filters).sql} AND ${quoteIdent(plot)} IS NOT NULL GROUP BY 1`;
}

/** A value as the database gives it, for the map: a number (a BigInt too), else its text; null for none. */
export function mapValue(raw: unknown): string | number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "bigint") return Number(raw);
  return String(raw);
}

// --- numbers in classes ----------------------------------------------------------------------------------------------

/** Light to dark, told apart with the common colour blindnesses and seen on a street map as on satellite pictures. */
const RAMP = ["#ffffcc", "#fed976", "#fd8d3c", "#e31a1c", "#800026"];

/** The colours of `classes` classes (1 to 5), from the lightest to the darkest. */
export function rampColours(classes: number): string[] {
  const n = Math.max(1, Math.min(RAMP.length, classes));
  if (n === RAMP.length) return [...RAMP];
  if (n === 1) return [RAMP[2]];
  return Array.from({ length: n }, (_, i) => RAMP[Math.round((i * (RAMP.length - 1)) / (n - 1))]);
}

/**
 * The upper bounds of the classes numbers are drawn in: as many values in each (quantiles), five at most, fewer when
 * the values are few. A value is in the first class whose bound is not below it.
 */
export function numberClasses(values: readonly number[], classes = RAMP.length): number[] {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return [];
  const bounds: number[] = [];
  for (let k = 1; k <= classes; k++) {
    const bound = sorted[Math.min(sorted.length - 1, Math.ceil((k * sorted.length) / classes) - 1)];
    if (bounds.length === 0 || bound > bounds[bounds.length - 1]) bounds.push(bound);
  }
  return bounds;
}

/** The class of a value (the last one for a value above every bound). */
export function classOf(value: number, bounds: readonly number[]): number {
  const i = bounds.findIndex((b) => value <= b);
  return i < 0 ? bounds.length - 1 : i;
}

/** The shares of an answer in a cell of the grid, in five classes of twenty percent. */
export const SHARE_BOUNDS = [0.2, 0.4, 0.6, 0.8, 1];

// --- the grid --------------------------------------------------------------------------------------------------------

const TILE = 256;
const MAX_LAT = 85.05112878;

/** A place in the pixels of the whole world at a zoom (Web Mercator, as the map's tiles). */
export function worldPixel(lat: number, lon: number, zoom: number): [number, number] {
  const scale = TILE * 2 ** zoom;
  const phi = (Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180;
  return [((lon + 180) / 360) * scale, ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * scale];
}

/** The place of a pixel of the whole world at a zoom. */
export function placeOfPixel(x: number, y: number, zoom: number): [number, number] {
  const scale = TILE * 2 ** zoom;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  return [(180 / Math.PI) * Math.atan(Math.sinh(n)), (x / scale) * 360 - 180];
}

export interface GridCell {
  south: number;
  west: number;
  north: number;
  east: number;
  /** The plots in the cell */
  n: number;
  /** How many of them by answer ("" for none) */
  byValue: Map<string, number>;
  /** For a field of numbers: their sum, and how many plots have one */
  sum: number;
  numbers: number;
}

/**
 * The plots in the cells of a grid of `cellPx` pixels at a zoom: square on the screen, so zooming in splits them. Each
 * cell knows how many plots it has by answer, and the sum of their numbers.
 */
export function gridCells(points: readonly { lat: number; lon: number; value: string | number | null }[], zoom: number, cellPx: number): GridCell[] {
  const cells = new Map<string, GridCell>();
  for (const p of points) {
    const [x, y] = worldPixel(p.lat, p.lon, zoom);
    const cx = Math.floor(x / cellPx);
    const cy = Math.floor(y / cellPx);
    const key = `${cx} ${cy}`;
    let cell = cells.get(key);
    if (!cell) {
      const [north, west] = placeOfPixel(cx * cellPx, cy * cellPx, zoom);
      const [south, east] = placeOfPixel((cx + 1) * cellPx, (cy + 1) * cellPx, zoom);
      cell = { south, west, north, east, n: 0, byValue: new Map(), sum: 0, numbers: 0 };
      cells.set(key, cell);
    }
    cell.n++;
    if (typeof p.value === "number") {
      cell.sum += p.value;
      cell.numbers++;
    } else {
      const v = p.value ?? "";
      cell.byValue.set(v, (cell.byValue.get(v) ?? 0) + 1);
    }
  }
  return [...cells.values()];
}

/** The answers of a cell, the most common first (ties by name, so the same cell always says the same). */
export function cellAnswers(cell: GridCell): [string, number][] {
  return [...cell.byValue].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

// --- the land use year by year ---------------------------------------------------------------------------------------

/** The year a value says: a number of four digits, alone or in a label ("2015", "Year 2015", 2015). */
export function yearOf(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const m = /(?:^|\D)((?:19|20)\d{2})(?:\D|$)/.exec(String(value));
  return m ? Number(m[1]) : null;
}

/**
 * A plot's land use at the end of a year, from the land use before, the one after and the year it changed. A plot
 * changed when both are answered and differ: before its year it has the land use before, from it the one after (a
 * change whose year nobody said counts from the start). `changed`: it has changed by that year.
 */
export function landUseAt(from: string | null, to: string | null, year: number | null, at: number | null, none: string): { value: string | null; changed: boolean } {
  const answered = (v: string | null): v is string => v !== null && v !== "" && v !== none;
  if (!answered(from) || !answered(to) || from === to) return { value: answered(to) ? to : answered(from) ? from : null, changed: false };
  if (year !== null && at !== null && year > at) return { value: from, changed: false };
  return { value: to, changed: true };
}

/** The years a change map can be moved along: from the first to the last year a plot changed, each year between. */
export function changeYears(years: readonly (number | null)[]): number[] {
  const known = years.filter((y): y is number => y !== null);
  if (known.length === 0) return [];
  const first = Math.min(...known);
  const last = Math.max(...known);
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

// --- the plots chosen on the map -------------------------------------------------------------------------------------

/** More plots than this are not kept as a filter (it lists each plot): the person is told to draw a smaller shape. */
export const KEEP_AT_MOST = 5000;

/** The view's filters with only these plots kept: a filter on the plot's own column, replacing an earlier one. */
export function withPlots(cube: Cube, filters: readonly Filter[], plots: readonly string[]): Filter[] | null {
  const plot = cube.columns.find((c) => c.id === "_plot")?.name;
  if (!plot) return null;
  return [...filters.filter(([c]) => c !== plot), [plot, "in", [...plots]]];
}

// --- the plots as a file for a GIS -----------------------------------------------------------------------------------

export interface MapFeature {
  plot: string;
  /** The id the collector sees of the plot */
  name: string;
  lat: number;
  lon: number;
  /** Its answers, by the fields' names */
  properties: Record<string, string | number | null>;
  /** Its colour on the map (#rrggbb) */
  colour: string;
}

/** The plots as GeoJSON points (longitude, latitude: EPSG:4326), with their answers as properties. */
export function geojsonOf(features: readonly MapFeature[]): string {
  return JSON.stringify({
    type: "FeatureCollection",
    features: features.map((f) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [f.lon, f.lat] },
      properties: { plot: f.plot, ...(f.name !== f.plot ? { name: f.name } : {}), ...f.properties },
    })),
  });
}

const xml = (text: string) => text.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);

/** A colour as KML writes it: opacity, blue, green, red. */
export function kmlColour(colour: string): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colour);
  return m ? `ff${m[3]}${m[2]}${m[1]}`.toLowerCase() : "ffffffff";
}

/** The plots as a KML file (Google Earth): a point each in its colour of the map, its answers in its balloon. */
export function kmlOf(title: string, features: readonly MapFeature[]): string {
  const colours = [...new Set(features.map((f) => f.colour))];
  const styles = colours.map((c, i) => `<Style id="c${i}"><IconStyle><color>${kmlColour(c)}</color><scale>0.8</scale><Icon><href>http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href></Icon></IconStyle><LabelStyle><scale>0</scale></LabelStyle></Style>`);
  const placemarks = features.map((f) => {
    const data = Object.entries(f.properties)
      .map(([k, v]) => `<Data name="${xml(k)}"><value>${xml(v === null ? "" : String(v))}</value></Data>`)
      .join("");
    return `<Placemark><name>${xml(f.name)}</name><styleUrl>#c${colours.indexOf(f.colour)}</styleUrl><ExtendedData>${data}</ExtendedData><Point><coordinates>${f.lon},${f.lat},0</coordinates></Point></Placemark>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(title)}</name>${styles.join("")}${placemarks.join("")}</Document></kml>\n`;
}

// --- regions from a boundaries file ----------------------------------------------------------------------------------

/** A region of a boundaries file: its name and its shapes (each a list of rings of [longitude, latitude]). */
export interface Region {
  name: string;
  polygons: number[][][][];
  /** west, south, east, north */
  bbox: [number, number, number, number];
}

/** The properties a region's name is looked for in, in this order; else its first text property. */
const NAME_KEYS = ["name", "nombre", "nom", "nome", "admin", "region", "province", "district", "label", "title", "adm2_name", "adm1_name", "adm0_name", "shapename"];

function nameOf(properties: unknown, index: number): string {
  const p = properties && typeof properties === "object" ? (properties as Record<string, unknown>) : {};
  const byLower = new Map(Object.entries(p).map(([k, v]) => [k.toLowerCase(), v]));
  const known = NAME_KEYS.map((k) => byLower.get(k)).find((v) => (typeof v === "string" && v.trim() !== "") || typeof v === "number");
  const first = known ?? Object.values(p).find((v) => typeof v === "string" && v.trim() !== "");
  return first !== undefined ? String(first).trim() : `#${index + 1}`;
}

const isPosition = (x: unknown): x is number[] => Array.isArray(x) && x.length >= 2 && typeof x[0] === "number" && typeof x[1] === "number";
const isRing = (x: unknown): x is number[][] => Array.isArray(x) && x.length >= 3 && x.every(isPosition);
const isPolygon = (x: unknown): x is number[][][] => Array.isArray(x) && x.length > 0 && x.every(isRing);

/**
 * The regions of a GeoJSON file (a FeatureCollection, a Feature or a geometry; polygons and multi-polygons, in
 * longitude and latitude): anything else in it is left out. Empty when the file has no shape.
 */
export function regionsOfGeojson(json: unknown): Region[] {
  const out: Region[] = [];
  const take = (geometry: unknown, properties: unknown) => {
    const g = geometry && typeof geometry === "object" ? (geometry as { type?: unknown; coordinates?: unknown; geometries?: unknown }) : null;
    if (!g) return;
    if (g.type === "GeometryCollection" && Array.isArray(g.geometries)) return void g.geometries.forEach((x) => take(x, properties));
    const polygons: number[][][][] = g.type === "Polygon" && isPolygon(g.coordinates) ? [g.coordinates] : g.type === "MultiPolygon" && Array.isArray(g.coordinates) ? g.coordinates.filter(isPolygon) : [];
    if (polygons.length === 0) return;
    const bbox: Region["bbox"] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const polygon of polygons) {
      for (const [lon, lat] of polygon[0]) {
        bbox[0] = Math.min(bbox[0], lon);
        bbox[1] = Math.min(bbox[1], lat);
        bbox[2] = Math.max(bbox[2], lon);
        bbox[3] = Math.max(bbox[3], lat);
      }
    }
    out.push({ name: nameOf(properties, out.length), polygons, bbox });
  };
  const root = json && typeof json === "object" ? (json as { type?: unknown; features?: unknown; geometry?: unknown; properties?: unknown }) : null;
  if (!root) return out;
  if (root.type === "FeatureCollection" && Array.isArray(root.features)) {
    for (const f of root.features) if (f && typeof f === "object") take((f as { geometry?: unknown }).geometry, (f as { properties?: unknown }).properties);
  } else if (root.type === "Feature") take(root.geometry, root.properties);
  else take(root, null);
  return out;
}

function inRing(lat: number, lon: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Whether a place is in a region: inside one of its shapes, and in none of that shape's holes. */
export function inRegion(lat: number, lon: number, region: Region): boolean {
  const [west, south, east, north] = region.bbox;
  if (lon < west || lon > east || lat < south || lat > north) return false;
  return region.polygons.some((polygon) => inRing(lat, lon, polygon[0]) && !polygon.slice(1).some((hole) => inRing(lat, lon, hole)));
}

export interface RegionCell extends GridCell {
  region: Region;
}

/**
 * The plots in each region (a plot is counted in the first region it is in), as the grid's cells are: how many by
 * answer, and the sum of their numbers. `outside`: the plots in no region.
 */
export function regionCells(points: readonly { lat: number; lon: number; value: string | number | null }[], regions: readonly Region[]): { cells: RegionCell[]; outside: number } {
  const cells: RegionCell[] = regions.map((region) => ({ region, west: region.bbox[0], south: region.bbox[1], east: region.bbox[2], north: region.bbox[3], n: 0, byValue: new Map(), sum: 0, numbers: 0 }));
  let outside = 0;
  for (const p of points) {
    const cell = cells.find((c) => inRegion(p.lat, p.lon, c.region));
    if (!cell) {
      outside++;
      continue;
    }
    cell.n++;
    if (typeof p.value === "number") {
      cell.sum += p.value;
      cell.numbers++;
    } else {
      const v = p.value ?? "";
      cell.byValue.set(v, (cell.byValue.get(v) ?? 0) + 1);
    }
  }
  return { cells, outside };
}
