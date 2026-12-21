import { telemetry } from '../telemetry.js';
import { isUtf8 } from 'node:buffer';
import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isUuid } from '../accountRules.js';
import { audit, noteActivity } from '../activity.js';
import { noteColumn, type RoundInfo } from '../cep.js';
import type { Config } from '../config.js';
import { checksumOf } from '../csv.js';
import { copiesSubmittedAsMain, fileAssignment, type FileAssignment } from '../division.js';
import { attachment } from '../download.js';
import { checkUploadFits } from '../limits.js';
import { nearbyRanksOf, servedNearby } from '../nearby.js';
import { buildPlotFile, idsNotFittingKeys, isNumber, noteText, parsePlotFile, withoutColumns, type NoteColumn, type RoundColumn } from '../plots.js';
import { referenceCopyPlan } from '../reference.js';
import { fileKeyCount, keyShape, recordKeysOfUnit, unitOfRecord } from '../rounds.js';
import { requireProjectMembership } from '../plugins/projectAuth.js';
import type { Store, UserPlots } from '../store/store.js';
import type { Assignment, RecordRow, StoredDistribution } from '../types.js';
import type { AssignmentsAnswer, AssignmentsSaved, CsvFilesAnswer, CsvFileWarnings, CsvUploadAnswer, MyPlotsAnswer, ReplaceImpact } from '../wire/plotFiles.js';
import { mergePlotFiles, myPlotsVersion, type MergedPlots, type PlotFilePart } from '../myPlots.js';
import { oneSetFlags, oneSetRefusal } from '../projectPlots.js';
import { standaloneCep } from '../standaloneCep.js';
import { plotFileOf } from '../plotFileCache.js';
import type { ProjectStateCache } from '../projectState.js';
import type { SamplingService } from '../samplingService.js';
import { loadPlotContext, type Log } from '../qualityService.js';
import { recheckFileId, sentBackTo, type RecheckFile } from '../sendBack.js';
import type { Question } from '../surveyOutline.js';
import { registerDivisionRoutes } from './division.js';
import { hasPolygonColumn } from '../plotShape.js';
import { coordinate, PlotPlaceReader } from './plotPlaces.js';
import { finishedTraining, trainingAssignments, trainingUnits } from './training.js';

interface AssignmentsBody {
  assignments?: { userId?: string; csvFileId?: string }[];
}

/**
 * Phase-B routes: plot CSV files and per-operator assignments. Admins upload CSVs
 * and set the csv↔operator mapping; an operator fetches only its own assignment
 * (my-assignment) plus the CSV content it is entitled to download. A divided file
 * (its plots shared out one by one, see division.ts) is served to each person as
 * their own file: the header row plus only their plots.
 *
 * While the survey has a round the server can fill in (roundColumnOf), every file a
 * person gets carries it: Collect Earth reads the plot's keys from the first columns
 * and the coordinates right after them, so a file without the round column would put
 * the coordinates in the wrong place. Admins still get the uploaded file without
 * ?mine=1.
 *
 * Plots sent back for another look (src/sendBack.ts) come as one more file per plot
 * file, "To check again – <file>", listed after the others, under an id worked out from
 * the plot file's (recheckFileId): only the person's own plots sent back and not yet
 * submitted again, each with the round of their own record.
 */
export async function registerAssignmentRoutes(
  app: FastifyInstance,
  store: Store,
  config: Config,
  deps: {
    outline?: (projectId: string, log: Log) => Promise<ReadonlyMap<string, Question> | null>;
    /** The Progress and People pages' project state: its plot context is shared (else loaded each time). */
    states?: ProjectStateCache;
    /** The check sampling: a due draw is made before a plot list is answered. */
    sampling?: SamplingService;
    /** Where plots are (shared with the map and the quality pages): order 'nearby' reads its places. */
    places?: PlotPlaceReader;
  } = {},
): Promise<void> {
  const placeReader = deps.places ?? new PlotPlaceReader(store);
  /**
   * The rows' order of a person's file of a divided file: along the curve of a 'nearby'
   * division (Task 15), else undefined (file order).
   */
  const rowRank = async (
    projectId: string,
    file: { id: string; checksum: string; data: Buffer; distribution?: StoredDistribution | null },
    info: RoundInfo | null,
    log: FastifyRequest['log'],
  ): Promise<ReadonlyMap<string, number> | undefined> => {
    if (!servedNearby(file.distribution)) {
      return undefined;
    }
    const keyCount = fileKeyCount(info);
    // The file in hand is parsed for its places; null when they cannot be read (the ranks are then retried soon).
    return nearbyRanksOf(file, keyCount, async () => (await placeReader.placesOfFile(projectId, file.id, file.checksum, keyCount, log, file))?.places ?? null);
  };
  /**
   * The person's "To check again" files (none for a project token). The plot context is read
   * only when a plot of theirs may still be waiting (sentBackTo's waitingOnly).
   */
  const recheckFilesFor = async (projectId: string, userId: string | undefined, info: RoundInfo | null, log: Log): Promise<RecheckFile[]> => {
    if (!userId) return [];
    const user = await store.getUserById(userId);
    if (!user) return [];
    const sent = await sentBackTo(store, projectId, { userId, username: user.username }, {
      info,
      waitingOnly: true,
      context: async () => (deps.states ? (await deps.states.get(projectId, log)).state.context : loadPlotContext(store, projectId, log, { info })),
      outline: () => (deps.outline ? deps.outline(projectId, log) : Promise.resolve(null)),
    });
    return sent.files;
  };

  /**
   * What replacing a project's file named `filename` with plots `newIds` takes away: its plots
   * missing from the new content (and from every other file), how many of those people hold and
   * how many have submitted records. Null when no file has that name.
   */
  const replaceImpact = async (projectId: string, filename: string, newIds: readonly string[], keyCount: number, info: RoundInfo | null): Promise<ReplaceImpact | null> => {
    const files = await store.listCsvFiles(projectId);
    const existing = files.find((f) => f.filename === filename);
    if (!existing) {
      return null;
    }
    // Nothing to lose without holdings or submitted work (the file is then not read).
    const [holdings, records] = await Promise.all([store.listPlotAssignments(projectId, existing.id), store.listRecordStates(projectId)]);
    const submitted = records.filter((r) => r.activelySaved && !r.deleted);
    if (holdings.length === 0 && submitted.length === 0) {
      return null;
    }
    const old = await store.getCsvFile(projectId, existing.id);
    if (!old) {
      return null;
    }
    const kept = new Set(newIds);
    const oldIds = plotFileOf(old, keyCount).plotIds;
    let removed = oldIds.filter((id) => !kept.has(id));
    if (removed.length > 0) {
      // A plot another file also has stays in the project.
      for (const other of files) {
        if (other.id === existing.id || removed.length === 0) continue;
        const file = await store.getCsvFile(projectId, other.id);
        if (!file) continue;
        const ids = new Set(plotFileOf(file, keyCount).plotIds);
        removed = removed.filter((id) => !ids.has(id));
      }
    }
    const removedSet = new Set(removed);
    const oldSet = new Set(oldIds);
    let heldRemoved = 0;
    let submittedRemoved = 0;
    let checksRemoved = 0;
    let referenceRemoved = 0;
    if (removedSet.size > 0) {
      heldRemoved = new Set(holdings.filter((h) => removedSet.has(h.plotKey)).map((h) => h.plotKey)).size;
      submittedRemoved = submitted.filter((r) => unitOfRecord(r.recordKey, removedSet, info) !== null).length;
      // What the quality rules lose with them, which the coordinator is told too: the drawn checks, and the reference
      // plots (unmarked with their copies, which changes the accuracy figures)
      checksRemoved = holdings.filter((h) => removedSet.has(h.plotKey) && h.sampledAt != null).length;
      referenceRemoved = (await store.listReferencePlots(projectId)).filter((r) => r.csvFileId === existing.id && removedSet.has(r.plotKey)).length;
    }
    return {
      removedPlots: removed.length,
      heldRemoved,
      submittedRemoved,
      checksRemoved,
      referenceRemoved,
      keptPlots: newIds.filter((id) => oldSet.has(id)).length,
      newPlots: newIds.filter((id) => !oldSet.has(id)).length,
      divided: Boolean(existing.distribution),
    };
  };

  /** What may be wrong with an uploaded file that is still taken: ids on several rows, rows without usable coordinates. */
  const fileWarnings = async (parsed: ReturnType<typeof parsePlotFile>, keyCount: number, projectId: string, log: FastifyRequest['log']): Promise<CsvFileWarnings | null> => {
    const rowsOf = new Map<string, number>();
    for (const row of parsed.rows) rowsOf.set(row.id, (rowsOf.get(row.id) ?? 0) + 1);
    const duplicates = [...rowsOf].filter(([, n]) => n > 1).map(([id]) => id);
    // Polygon files carry their shapes, not a place in the coordinate columns.
    const polygons = parsed.rows.length > 0 && hasPolygonColumn(parsed.rows[0].fields);
    const bad: string[] = [];
    const facts = await placeReader.surveyFacts(projectId, log);
    // Ids an integer or real key of the survey cannot take (Collect Earth would not find their records).
    const badIds = facts.keys ? idsNotFittingKeys(parsed.plotIds, facts.keys, keyCount) : [];
    if (!polygons) {
      // Plots are WGS84 latitude and longitude in decimal degrees: within -90..90 and -180..180
      const [latLimit, lonLimit] = [90, 180];
      for (const row of parsed.rows) {
        if (coordinate(row.fields[keyCount], latLimit) === null || coordinate(row.fields[keyCount + 1], lonLimit) === null) {
          bad.push(row.id);
        }
      }
    }
    if (duplicates.length === 0 && bad.length === 0 && badIds.length === 0) {
      return null;
    }
    return {
      badIds: badIds.length,
      badIdExamples: badIds.slice(0, 5),
      duplicateIds: duplicates.length,
      duplicateExamples: duplicates.slice(0, 5),
      badCoordinates: bad.length,
      badCoordinateExamples: bad.slice(0, 5),
    };
  };

  // Upload / replace a plot CSV (admin). Raw CSV body (text/csv or octet-stream).
  app.put(
    '/v1/projects/:pid/csv-files/:filename',
    { preHandler: requireProjectMembership(store, 'admin') },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const filename = (request.params as { filename: string }).filename;
      // Reject path-traversal / separator characters: the filename is echoed back to
      // clients that use it to build a local write path.
      if (!filename || /[/\\\0]/.test(filename) || filename === '.' || filename === '..' || filename.includes('..')) {
        return reply.code(400).send({ error: 'bad_request', reason: 'invalid filename' });
      }
      let data = request.body as Buffer;
      if (!Buffer.isBuffer(data) || data.length === 0) {
        return reply.code(400).send({ error: 'bad_request', reason: 'expected a non-empty CSV body' });
      }
      const over = await checkUploadFits(store, request.membership!.projectId, { kind: 'csv', filename }, data.length);
      if (over) {
        return reply.code(413).send(over);
      }
      // The new content's plot ids (as many key columns as the survey has, less the
      // round the server added): a divided file keeps the holdings of those.
      const projectId = request.membership!.projectId;
      const info = await store.getRoundInfo(projectId);
      const keyCount = fileKeyCount(info);
      let parsed = parsePlotFile(data, keyCount);
      // A `user` column (and `reviewers`) gives the plots out (not in the local mode: one person there).
      const fromFile = config.localMode ? null : fileAssignment(parsed, await membersWithEmail(store, projectId), keyCount);
      if (fromFile) {
        // Taken out of the stored file: only the dashboard reads them, and collectors are not told who checks them.
        data = withoutColumns(parsed, fromFile.columns);
        parsed = parsePlotFile(data, keyCount);
      }
      const plotIds = parsed.plotIds;
      if (plotIds.length === 0) {
        return reply.code(400).send({
          error: 'no_plots',
          reason: 'This file has no plots: only a header row, or no row with a number in it. Each plot needs its own row, with its id and coordinates.',
        });
      }
      // shortcut: refuses non-UTF-8 ids (each such letter reads as the same U+FFFD, merging plots) instead of decoding them; upgrade once Collect Earth's plot-file charset is confirmed
      if (!isUtf8(data) && plotIds.some((id) => id.includes('\uFFFD'))) {
        return reply.code(400).send({ error: 'not_utf8', reason: 'Some plot ids have letters that are not UTF-8: save the file as "CSV UTF-8" and upload it again.' });
      }
      // The server puts the coordinator's note in a column of that name (Task 16): a file that has one
      // of its own would be read two ways (by name in the web balloon, by place in the form).
      if (noteColumn(info) !== null && parsed.header?.fields.some((f) => f.toLowerCase() === 'coordinator_note')) {
        return reply.code(409).send({
          error: 'note_column_in_file',
          reason:
            "This file has a column named coordinator_note, the column the server adds to carry the coordinator's " +
            'note to Collect Earth. Rename that column or leave it out, then upload the file again.',
        });
      }
      // A training set's plot is no production plot: its records go to the training records.
      const training = await trainingUnits(store, projectId);
      const inTraining = training.size > 0 ? plotIds.filter((id) => training.has(id)) : [];
      if (inTraining.length > 0) {
        return reply.code(409).send({
          error: 'training_plot_in_file',
          reason: 'This file holds plots of a training set (calibration or learning plots). Leave them out of this file, or delete the training set first.',
          plots: inTraining.slice(0, 20),
        });
      }
      // A reference plot must be in one plot file only (Task 14: its records are paired by plot
      // across files, and a second file could give it a second first assessment). Refused rather
      // than unmarking it quietly: unmarking changes the accuracy figures and drops copies, which
      // the coordinator decides on the Quality tab ("Remove"), then uploads again.
      const references = await store.listReferencePlots(projectId);
      if (references.length > 0) {
        const existing = (await store.listCsvFiles(projectId)).find((f) => f.filename === filename);
        const elsewhere = new Set(references.filter((r) => r.csvFileId !== existing?.id).map((r) => r.plotKey));
        const clash = plotIds.filter((id) => elsewhere.has(id));
        if (clash.length > 0) {
          return reply.code(409).send({
            error: 'reference_plot_in_file',
            reason: 'This file holds reference plots of another plot file. Remove them as reference plots first (Quality tab), or leave them out of this file.',
            plots: clash.slice(0, 20),
          });
        }
      }
      // The project's plots are one set (src/projectPlots.ts): a plot in one plot file only, every plot file with the
      // same columns, so the plots are divided over the project and each person gets theirs in one file. Not in the local
      // mode: one person, and Collect Earth's plot file of the moment
      const oneSet = config.localMode ? null : await oneSetRefusal(store, projectId, filename, parsed, keyCount);
      if (oneSet) return reply.code(409).send(oneSet);
      // Replacing a file: plots it loses take their holdings and submitted work out of every file
      // (unless another file has them). Asked first when there is any (?confirm=replace goes ahead).
      const confirmed = (request.query as { confirm?: string } | undefined)?.confirm === 'replace';
      if (!confirmed) {
        const impact = await replaceImpact(projectId, filename, plotIds, keyCount, info);
        if (impact && (impact.heldRemoved > 0 || impact.submittedRemoved > 0)) {
          return reply.code(409).send({
            error: 'replace_needs_confirm',
            reason: 'This file replaces one whose plots are given out or have submitted work; plots left out of the new file leave the project.',
            ...impact,
          });
        }
      }
      let meta = await store.putCsvFile(projectId, filename, data, plotIds);
      await audit(store, request, 'csv.uploaded', { csvFileId: meta.id, plots: meta.plotCount });
      let assignment: Omit<FileAssignment, 'plots' | 'columns'> | undefined;
      if (fromFile) {
        // The file says who has which plot: its holdings become the file's (reference plots keep theirs, setDivision).
        const distribution: StoredDistribution = { mode: 'manual' };
        // The copies the check sampling drew stay with their checkers, as a division keeps them, unless the file gives them the plot
        const given = new Set(fromFile.plots.map((a) => `${a.plotKey} ${a.userId}`));
        const inFile = new Set(plotIds);
        const drawn = (await store.listPlotAssignments(projectId, meta.id)).filter((a) => a.sampledAt !== undefined && inFile.has(a.plotKey) && !given.has(`${a.plotKey} ${a.userId}`));
        await store.setDivision(projectId, meta.id, distribution, [...fromFile.plots, ...drawn]);
        await audit(store, request, 'division.applied', { csvFileId: meta.id, mode: 'file', people: new Set(fromFile.plots.map((a) => a.userId)).size, plots: meta.plotCount });
        meta = { ...meta, distribution };
        const { plots: _plots, columns: _columns, ...counts } = fromFile;
        assignment = { ...counts, unknown: counts.unknown.slice(0, 100) };
      }
      const warnings = await fileWarnings(parsed, keyCount, projectId, request.log);
      return reply.code(201).send({ ...meta, ...(fromFile ? { divided: true as const, assignment } : {}), ...(warnings ? { warnings } : {}) } satisfies CsvUploadAnswer);
    },
  );

  // List a project's CSV files (admin), each saying whether it is divided and
  // between how many people (those holding at least one plot).
  app.get(
    '/v1/projects/:pid/csv-files',
    { preHandler: requireProjectMembership(store, 'admin') },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const projectId = request.membership!.projectId;
      const [files, holders, info] = await Promise.all([store.listCsvFiles(projectId), store.countPlotHolders(projectId), store.getRoundInfo(projectId)]);
      // A project from before the rules of one set of plots may break them: said per file
      const flags = files.length > 1 ? await oneSetFlags(store, projectId, fileKeyCount(info)) : new Map();
      return reply.send({
        csvFiles: files.map((f) => ({
          ...f,
          divided: Boolean(f.distribution),
          dividedPeople: f.distribution ? holders.get(f.id) ?? 0 : 0,
          columnsDiffer: flags.get(f.id)?.columnsDiffer ?? false,
          sharedPlots: flags.get(f.id)?.sharedPlots ?? 0,
        })),
      } satisfies CsvFilesAnswer);
    },
  );

  // Download a CSV's content. Admins may fetch any in full (without ?mine=1);
  // operators only files assigned to them. Of a divided file, everyone else (and an
  // admin asking ?mine=1) gets their own file, 404 if they hold no plot in it; of a
  // whole file, the file with the round column when the survey has one to fill in.
  // The checksum of what is served is in a header so the client can verify.
  // my-assignment adds the checksum it listed as ?v=: when the file served now has
  // another (it changed in between), the answer is 409 and nothing is served, so the
  // desktop app does not overwrite its copy with a file it would then refuse.
  app.get(
    '/v1/projects/:pid/csv-files/:id/content',
    { preHandler: requireProjectMembership(store) },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const projectId = request.membership!.projectId;
      const id = (request.params as { id: string }).id;
      const isAdmin = request.membership!.role === 'admin';
      const query = request.query as { mine?: string; v?: string };
      const mine = query.mine === '1';
      const expected = typeof query.v === 'string' && query.v.length > 0 ? query.v : null;
      const userId = request.userId;
      const file = isUuid(id) ? await store.getCsvFile(projectId, id) : null;
      if (!file) {
        // A "To check again" file: the caller's own, whatever their role.
        const source = isUuid(id) ? (await store.listCsvFiles(projectId)).find((f) => recheckFileId(f.id) === id) : undefined;
        if (!source) {
          return reply.code(404).send({ error: 'not_found' });
        }
        const info = await store.getRoundInfo(projectId);
        const recheck = (await recheckFilesFor(projectId, userId, info, request.log)).find((f) => f.id === id);
        const sourceFile = recheck ? await store.getCsvFile(projectId, source.id) : null;
        const built = recheck && sourceFile ? recheckServed(sourceFile, recheck, info) : null;
        if (!recheck || !built) {
          // Listed a moment ago (?v= comes from my-assignment) and emptied since (submitted again,
          // the decision undone): 409 changed, Refresh, as any file that changed. Someone with no
          // plot of that plot file never had it: 404.
          if (expected !== null && userId && (await holdsPlotsOf(store, projectId, source.id, userId))) {
            return changed(reply);
          }
          return reply.code(404).send({ error: 'not_found' });
        }
        return sendPlotFile(request, reply, recheck.filename, built, expected);
      }
      let data = file.data;
      let checksum = file.checksum;
      const info = await store.getRoundInfo(projectId);
      if (file.distribution && (mine || !isAdmin)) {
        const plots = userId ? await store.listUserPlots(projectId, id, userId) : null;
        const own =
          userId && plots && plots.plotKeys.length > 0
            ? ownFile(file, plots, info, await copiesServedAsMain(store, projectId, userId, info)(plots), await rowRank(projectId, file, info, request.log))
            : null;
        if (!own) {
          return reply.code(404).send({ error: 'not_found' });
        }
        ({ data, checksum } = own);
      } else if (!isAdmin && !(userId && (await store.isAssigned(projectId, id, userId)))) {
        return reply.code(404).send({ error: 'not_found' });
      } else if (mine || !isAdmin) {
        ({ data, checksum } = wholeFile(file, info));
      }
      return sendPlotFile(request, reply, file.filename, { data, checksum }, expected);
    },
  );

  // Replace the project's whole assignment set (admin).
  app.put(
    '/v1/projects/:pid/assignments',
    { preHandler: requireProjectMembership(store, 'admin') },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const projectId = request.membership!.projectId;
      const body = (request.body ?? {}) as AssignmentsBody;
      const raw = Array.isArray(body.assignments) ? body.assignments : [];
      // Members of this project only: any account's id was taken, and the list then gave its
      // username, whatever project it belongs to. Ids that are not uuids are refused too (a 500 before).
      const members = new Set((await store.listMembers(projectId)).map((m) => m.userId));
      const assignments: Assignment[] = [];
      for (const a of raw) {
        if (typeof a?.userId !== 'string' || typeof a?.csvFileId !== 'string') continue;
        if (!isUuid(a.csvFileId) || !members.has(a.userId)) {
          return reply.code(400).send({ error: 'bad_request', reason: 'each assignment needs a member of this project and one of its plot files' });
        }
        assignments.push({ userId: a.userId, csvFileId: a.csvFileId });
      }
      await store.setAssignments(projectId, assignments);
      await audit(store, request, 'assignments.set', { count: assignments.length });
      return reply.send({ ok: true, count: assignments.length } satisfies AssignmentsSaved);
    },
  );

  // View the full assignment matrix (admin).
  app.get(
    '/v1/projects/:pid/assignments',
    { preHandler: requireProjectMembership(store, 'admin') },
    async (request: FastifyRequest, reply: FastifyReply) => {
      return reply.send({ assignments: await store.listAssignments(request.membership!.projectId) } satisfies AssignmentsAnswer);
    },
  );

  /**
   * The plot files one person gets, as my-assignment lists them and in its order, without the training sets: their
   * whole files, their own file of each divided file, then the plots sent back to them to check again. Nothing is
   * built here: each comes with what its content depends on (`key`, from the plots held and the file's checksum) and
   * builds itself when served, so asking whether a person's plots changed builds nothing. Before the list: a due
   * check draw is made (a checker's Refresh gets its copies), and a collector gets their copies of the reference plots.
   */
  const personFiles = async (request: FastifyRequest, projectId: string, userId: string | undefined): Promise<{ files: PersonFile[]; info: RoundInfo | null }> => {
    await deps.sampling?.runIfDue(projectId, request.log);
    // A collector without a copy of a reference plot yet (joined since it was marked, or a
    // collector since) gets it now, so it is in the plot list below (Task 14).
    if (userId && request.membership!.role === 'operator') {
      await addOwnReferenceCopies(store, projectId, userId).catch((err: unknown) =>
        request.log.error({ err, projectId }, 'my-assignment: could not add the reference plots'),
      );
    }
    const info = await store.getRoundInfo(projectId);
    if (!userId) return { files: [], info };
    const files: PersonFile[] = [];
    // A round column or the coordinator's note column (Task 16): every file is built.
    const withRound = roundColumnOf(info, new Set()) !== null || noteColumnOf(info) !== undefined;
    for (const f of await store.listAssignmentsForUser(projectId, userId)) {
      const common = { csvFileId: f.id, filename: f.filename, sourceId: f.id, sourceFilename: f.filename };
      if (!withRound) {
        // Served as uploaded: its stored checksum (as ?v= too, so a file replaced in between is refused, 409, before
        // the desktop app writes it)
        files.push({
          ...common,
          built: false,
          key: `stored:${f.checksum}`,
          listed: { checksum: f.checksum, plotCount: f.plotCount },
          serve: async () => {
            const file = await store.getCsvFile(projectId, f.id);
            return file ? { data: file.data, checksum: file.checksum, plotCount: file.plotCount } : null;
          },
        });
        continue;
      }
      // The file as this person gets it, with the round column.
      files.push({
        ...common,
        built: true,
        key: wholeKey(f, info),
        listed: null,
        serve: async () => {
          const cached = cachedWholeFile(f, info);
          if (cached) {
            return cached;
          }
          const file = await store.getCsvFile(projectId, f.id);
          return file ? wholeFile(file, info) : null;
        },
      });
    }
    // Divided files where the person holds plots: their own file.
    const holdings = await store.listPlotHoldings(projectId, userId);
    const asMainOf = copiesServedAsMain(store, projectId, userId, info);
    const metas = new Map((await store.listCsvFiles(projectId)).map((f) => [f.id, f]));
    for (const holding of holdings) {
      const meta = metas.get(holding.csvFileId);
      if (!meta) {
        continue;
      }
      const asMain = await asMainOf(holding);
      files.push({
        csvFileId: meta.id,
        filename: meta.filename,
        sourceId: meta.id,
        sourceFilename: meta.filename,
        built: true,
        key: ownKey(meta, holding, info, asMain),
        listed: null,
        serve: async () => {
          const cached = cachedOwnFile(meta, holding, info, asMain);
          if (cached !== undefined) {
            return cached;
          }
          const file = await store.getCsvFile(projectId, holding.csvFileId);
          return file ? ownFile(file, holding, info, asMain, await rowRank(projectId, file, info, request.log)) : null;
        },
      });
    }
    // The plots sent back for another look, one file per plot file, after the others: Collect
    // Earth keeps selected the last listed file whose name ends the path of the file in use,
    // and "To check again – north.csv" ends with "north.csv".
    let rechecks: RecheckFile[] = [];
    try {
      rechecks = await recheckFilesFor(projectId, userId, info, request.log);
    } catch (err) {
      request.log.error({ err, csvFileId: 'to-check-again' }, 'my-assignment: could not build the plot file');
    }
    for (const recheck of rechecks) {
      const meta = metas.get(recheck.sourceFileId);
      if (!meta) {
        continue;
      }
      files.push({
        csvFileId: recheck.id,
        filename: recheck.filename,
        sourceId: meta.id,
        sourceFilename: meta.filename,
        built: true,
        key: recheckKey(meta, recheck, info),
        listed: null,
        serve: async () => {
          const file = await store.getCsvFile(projectId, recheck.sourceFileId);
          return file ? recheckServed(file, recheck, info) : null;
        },
      });
    }
    return { files, info };
  };
  /** A file's content as served, or null when it cannot be read or built (logged, never a 500) */
  const served = async (request: FastifyRequest, f: PersonFile): Promise<ServedFile | null> => {
    try {
      return await f.serve();
    } catch (err) {
      request.log.error({ err, csvFileId: f.sourceId }, 'my-assignment: could not build the plot file');
      return null;
    }
  };

  // The caller's own assigned CSVs, with download URLs + checksums (operator view).
  app.get(
    '/v1/projects/:pid/my-assignment',
    { preHandler: requireProjectMembership(store) },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const projectId = request.membership!.projectId;
      // A user session yields request.userId; a bare project (operator) token has no
      // user, so it has no personal assignment — return an empty list rather than 404.
      const userId = request.userId;
      const { files, info } = await personFiles(request, projectId, userId);
      const base = config.publicBaseUrl ? config.publicBaseUrl.replace(/\/+$/, '') : '';
      const assignments: { csvFileId: string; filename: string; checksum: string; plotCount: number; downloadPath: string; downloadUrl: string | null }[] = [];
      for (const f of files) {
        // A file served as uploaded is listed as stored; the others are built (none of the person's plots left: not listed)
        const listed = f.listed ?? (await served(request, f));
        if (!listed) continue;
        // Built files are downloaded with ?mine=1 and the checksum listed here (?v=).
        const path = `/v1/projects/${projectId}/csv-files/${f.csvFileId}/content${f.built ? `?mine=1&v=${listed.checksum}` : `?v=${listed.checksum}`}`;
        assignments.push({
          csvFileId: f.csvFileId,
          filename: f.filename,
          checksum: listed.checksum,
          plotCount: listed.plotCount,
          downloadPath: path,
          downloadUrl: base ? `${base}${path}` : null,
        });
      }
      // Calibration and learning sets the person takes part in, last.
      if (userId) {
        let sets: Awaited<ReturnType<typeof trainingAssignments>> | null = null;
        try {
          sets = await trainingAssignments(store, projectId, userId, info, base);
        } catch (err) {
          telemetry.captureError(err, { route: 'my-assignment training', project: projectId });
          request.log.error({ err, csvFileId: 'training' }, 'my-assignment: could not build the plot file');
        }
        if (sets) assignments.push(...sets);
      }
      // Trainings over: Collect Earth takes their files away, deletes its records of their plots and moves to the
      // person's plot file (docs/plans/2026-11-17-training-the-team.md). Absent when there was none.
      let ended: Awaited<ReturnType<typeof finishedTraining>> | null = null;
      try {
        ended = await finishedTraining(store, projectId, userId ?? null);
      } catch (err) {
        telemetry.captureError(err, { route: 'my-assignment finished training', project: projectId });
        request.log.error({ err }, 'my-assignment: could not list the training over');
      }
      noteActivity(request, { plotsDownload: true }, { desktop: true });
      return reply.send({ assignments, ...(ended && ended.plots.length > 0 ? { finishedTraining: ended } : {}) });
    },
  );

  /**
   * The person's plots (docs/plans/2026-11-16-plots-from-the-server.md): every plot they hold, of every role, in one
   * plot file (src/myPlots.ts), which Collect Earth keeps on the computer and asks about every few minutes. Training
   * sets stay apart (my-assignment). Built once per version.
   */
  const myPlots = async (request: FastifyRequest, plotFile: boolean, userId = request.userId): Promise<{ version: string; merged: MergedPlots; keyCount: number }> => {
    const projectId = request.membership!.projectId;
    const { files, info } = await personFiles(request, projectId, userId);
    // The plots sent back first: their row carries the coordinator's note
    const ordered = [...files.filter((f) => f.csvFileId !== f.sourceId), ...files.filter((f) => f.csvFileId === f.sourceId)];
    const keyCount = keyShape(info).count;
    // A row whose coordinates Collect Earth cannot read stops Google Earth Pro's plot file: left out (a file of
    // polygons has its shapes, as the upload's warnings take it)
    const { srid } = await placeReader.surveyFacts(projectId, request.log);
    // WGS84 latitude and longitude only (acceptCep): out of -90..90 or -180..180 is no place
    const [latLimit, lonLimit] = [90, 180];
    const readable = (fields: readonly string[]) =>
      hasPolygonColumn(fields) || (coordinate(fields[keyCount], latLimit) !== null && coordinate(fields[keyCount + 1], lonLimit) !== null);
    // From what each part depends on: nothing is built to answer whether the person's plots changed
    const version = myPlotsVersion(ordered.map((f) => ({ csvFileId: f.csvFileId, checksum: f.key })), [srid]);
    const cacheKey = `${projectId}:${userId ?? '-'}:${version}:${plotFile ? 1 : 0}`;
    let merged = mergedPlots.get(cacheKey);
    if (merged) {
      mergedPlots.delete(cacheKey);
    } else {
      const parts: PlotFilePart[] = [];
      for (const f of ordered) {
        // Not `served`, which takes a failure for a file with none of the person's plots: a part left out would be
        // answered and cached under the version of the whole set, and Collect Earth told 304 (the same) from then on.
        // A failure fails the request: Collect Earth keeps its copy and asks again at its next check.
        const file = await f.serve();
        if (file) parts.push({ csvFileId: f.sourceId, filename: f.sourceFilename, data: file.data });
      }
      merged = mergePlotFiles(parts, keyCount, { plotFile, readable });
      mergedBytes += merged.data.length;
    }
    // Two requests that both missed while building: the one replaced no longer counts
    const replaced = mergedPlots.get(cacheKey);
    if (replaced && replaced !== merged) mergedBytes -= replaced.data.length;
    mergedPlots.set(cacheKey, merged);
    while (mergedPlots.size > 0 && (mergedPlots.size > MERGED_CACHE_ENTRIES || mergedBytes > MERGED_CACHE_BYTES)) {
      const [oldest, value] = mergedPlots.entries().next().value as [string, MergedPlots];
      mergedPlots.delete(oldest);
      mergedBytes -= value.data.length;
    }
    return { version, merged, keyCount };
  };
  app.get(
    '/v1/projects/:pid/my-plots',
    { preHandler: requireProjectMembership(store) },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { version, merged, keyCount } = await myPlots(request, false);
      const projectId = request.membership!.projectId;
      return reply.header('cache-control', 'no-store').send({
        version,
        plots: merged.plots,
        keyColumns: keyCount,
        sources: merged.sources,
        leftOut: merged.leftOut,
        repeated: merged.repeated,
        unreadable: merged.unreadable,
        downloadPath: `/v1/projects/${projectId}/my-plots.csv?v=${version}`,
      } satisfies MyPlotsAnswer);
    },
  );
  app.get(
    '/v1/projects/:pid/my-plots.csv',
    { preHandler: requireProjectMembership(store) },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const query = (request.query ?? {}) as { v?: unknown; plotFile?: unknown };
      const { version, merged } = await myPlots(request, query.plotFile === '1' || query.plotFile === 'true');
      // Listed by my-plots a moment ago and changed since: 409, as a plot file that changed (the desktop asks again)
      if (typeof query.v === 'string' && query.v !== '' && query.v !== version) {
        return changed(reply);
      }
      // The file with the plot_file column is another file: its own tag, so a 304 is never for the other one
      const etag = merged.plotFileColumn ? `"${version}-f"` : `"${version}"`;
      reply.header('etag', etag).header('cache-control', 'private, no-cache');
      if (request.headers['if-none-match'] === etag) {
        return reply.code(304).send();
      }
      noteActivity(request, { plotsDownload: true }, { desktop: true });
      return reply
        .header('content-type', 'text/csv')
        .header('x-checksum-sha256', merged.checksum)
        .header('x-plots', String(merged.plots))
        // Whether the last column is the plot_file asked for (?plotFile=1): Collect Earth takes it off the file it reads
        .header('x-plot-file-column', merged.plotFileColumn ? '1' : '0')
        .header('content-disposition', attachment('my-plots.csv'))
        .send(merged.data);
    },
  );

  /**
   * The project file for working alone (src/standaloneCep.ts): with the person's plots (`?plots=mine`, any member), all
   * the project's plots (`?plots=all`) or one person's (`?userId=`), the last two for coordinators. The plots as Collect
   * Earth gets them from the server (the round and note columns, rows it cannot read left out).
   */
  app.get(
    '/v1/projects/:pid/cep/standalone',
    { preHandler: requireProjectMembership(store) },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const projectId = request.membership!.projectId;
      const query = (request.query ?? {}) as { plots?: unknown; userId?: unknown };
      const isAdmin = request.membership!.role === 'admin';
      const all = query.plots === 'all';
      const forUser = typeof query.userId === 'string' && query.userId !== '' ? query.userId : null;
      if ((all || forUser) && !isAdmin) return reply.code(403).send({ error: 'forbidden', reason: 'only coordinators download all the plots, or another person’s' });
      if (!all && !forUser && query.plots !== 'mine') return reply.code(400).send({ error: 'bad_request', reason: 'plots=mine, plots=all or userId=' });
      const cep = await store.getCep(projectId);
      if (!cep) return reply.code(409).send({ error: 'no_project_file', reason: 'the project has no project file yet' });
      const [project, members] = await Promise.all([store.getProject(projectId), store.listMembers(projectId)]);
      let who: string;
      let plots: Buffer;
      let count: number;
      if (all) {
        const info = await store.getRoundInfo(projectId);
        const keyCount = keyShape(info).count;
        const parts: PlotFilePart[] = [];
        for (const meta of await store.listCsvFiles(projectId)) {
          const file = await store.getCsvFile(projectId, meta.id);
          if (file) parts.push({ csvFileId: meta.id, filename: meta.filename, data: wholeFile(file, info).data });
        }
        const [latLimit, lonLimit] = [90, 180];
        const merged = mergePlotFiles(parts, keyCount, {
          readable: (fields) => hasPolygonColumn(fields) || (coordinate(fields[keyCount], latLimit) !== null && coordinate(fields[keyCount + 1], lonLimit) !== null),
        });
        ({ data: plots, plots: count } = merged);
        who = 'all';
      } else {
        const userId = forUser ?? request.userId;
        const member = members.find((m) => m.userId === userId);
        if (!userId || !member) return reply.code(forUser ? 400 : 403).send({ error: 'bad_request', reason: 'userId: a person of the project' });
        const { merged } = await myPlots(request, false, userId);
        ({ data: plots, plots: count } = merged);
        who = member.username;
      }
      if (count === 0) return reply.code(409).send({ error: 'no_plots', reason: 'there are no plots to put in the project file' });
      const zip = standaloneCep(cep, plots, new Date());
      await audit(store, request, 'export.downloaded', { kind: 'standalone', plots: count, ...(forUser ? { userId: forUser } : {}), ...(all ? { all: true } : {}) });
      const name = `${(project?.name ?? 'project').replace(/[^\p{L}\p{N} ._-]+/gu, '_').trim() || 'project'} - ${who}.cep`;
      return reply.header('content-type', 'application/zip').header('x-plots', String(count)).header('content-disposition', attachment(name)).send(zip);
    },
  );

  /**
   * The sampling design (coordinators): every plot of the project's plot files in one CSV, as the files were uploaded.
   * One file is sent as it is; several are joined under one header (myPlots.ts mergePlotFiles: a plot in two files
   * written once, a file whose columns differ left out and named in `x-left-out`, its names URI-encoded).
   */
  app.get(
    '/v1/projects/:pid/sampling-design.csv',
    { preHandler: requireProjectMembership(store, 'admin') },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const projectId = request.membership!.projectId;
      const [project, metas, info] = await Promise.all([store.getProject(projectId), store.listCsvFiles(projectId), store.getRoundInfo(projectId)]);
      const parts: PlotFilePart[] = [];
      for (const meta of metas) {
        const file = await store.getCsvFile(projectId, meta.id);
        if (file) parts.push({ csvFileId: meta.id, filename: meta.filename, data: file.data });
      }
      if (parts.length === 0) return reply.code(409).send({ error: 'no_plots', reason: 'the project has no plot file yet' });
      let data: Buffer;
      let plots: number;
      let leftOut: string[] = [];
      if (parts.length === 1) {
        data = parts[0].data;
        plots = metas[0].plotCount;
      } else {
        const merged = mergePlotFiles(parts, fileKeyCount(info));
        ({ data, plots } = merged);
        leftOut = merged.leftOut.map((l) => l.filename);
      }
      await audit(store, request, 'export.downloaded', { kind: 'samplingDesign', plots, files: parts.length - leftOut.length });
      const name = `${(project?.name ?? 'project').replace(/[^\p{L}\p{N} ._-]+/gu, '_').trim() || 'project'} - sampling design.csv`;
      reply.header('content-type', 'text/csv').header('x-plots', String(plots)).header('content-disposition', attachment(name, 'sampling-design.csv'));
      if (leftOut.length > 0) reply.header('x-left-out', leftOut.map(encodeURIComponent).join(','));
      return reply.send(data);
    },
  );

  await registerDivisionRoutes(app, store, placeReader);
}

/** 409: the file changed (or emptied) after my-assignment listed it. */
function changed(reply: FastifyReply) {
  return reply.code(409).send({
    error: 'changed',
    reason: 'This plot file changed after the list of your plot files was read. Press Refresh to get the new list, then download it again.',
  });
}

/** Whether a person is given a plot file whole or holds a plot of it (divided). */
async function holdsPlotsOf(store: Store, projectId: string, csvFileId: string, userId: string): Promise<boolean> {
  return (await store.isAssigned(projectId, csvFileId, userId)) || (await store.listUserPlots(projectId, csvFileId, userId)).plotKeys.length > 0;
}

/**
 * Sends a plot file as served (its checksum in a header), or 409 when my-assignment listed
 * another checksum (?v=): the file changed in between, and the desktop app would refuse it.
 */
function sendPlotFile(
  request: FastifyRequest,
  reply: FastifyReply,
  filename: string,
  served: { data: Buffer; checksum: string },
  expected: string | null,
) {
  if (expected !== null && expected !== served.checksum) {
    return changed(reply);
  }
  noteActivity(request, { plotsDownload: true }, { desktop: true });
  return reply
    .header('content-type', 'text/csv')
    .header('x-checksum-sha256', served.checksum)
    .header('content-disposition', attachment(filename))
    .send(served.data);
}

/**
 * The round column of the files one person gets, or null when files are served as
 * uploaded. `copies` are the plot units they hold as quality-check copies.
 * - round added by the server: inserted after the id, 2 on copies and 1 elsewhere;
 * - the survey's own round with a reassessment code: that code on copies, the file's
 *   own value elsewhere;
 * - otherwise (no round, or own round without a reassessment code): none.
 */
export function roundColumnOf(info: RoundInfo | null, copies: ReadonlySet<string>): RoundColumn | null {
  if (info?.state === 'added') {
    return { kind: 'insert', value: (plotId) => (copies.has(plotId) ? '2' : '1') };
  }
  const { roundIndex } = keyShape(info);
  const code = info?.reassessmentCode ?? null;
  if (info?.state === 'own' && code !== null && roundIndex !== null) {
    return { kind: 'replace', index: roundIndex, value: (plotId, current) => (copies.has(plotId) ? code : current) };
  }
  return null;
}

/**
 * The coordinator's note column of the files people get (Task 16), when the served survey has
 * the note: at its extra column, empty but for the plots of `notes` (a "To check again" file's
 * comments, already as noteText writes them). Undefined when files carry no note.
 */
export function noteColumnOf(info: RoundInfo | null, notes?: ReadonlyMap<string, string>): NoteColumn | undefined {
  const column = noteColumn(info);
  if (column === null) return undefined;
  return { keyFields: fileKeyCount(info), column, value: (plotId) => notes?.get(plotId) ?? '' };
}

/**
 * The plot file a served project file brings (its `csv`, used until an assigned file is chosen),
 * built as a whole plot file is served (wholeFile): with the round column (every row "1") when the
 * server added round to the survey in this upload, and the coordinator's note column (empty) when it
 * added the note, each unless the file's header already names it. Without them Collect Earth says the
 * columns do not match the survey the first time the plot settings open (Task 22's real run). Read
 * back as Collect Earth reads it (keys, the latitude and longitude when both are numbers, then the
 * extra columns): every row with round "1" after its key and the note at its extra column, else
 * this throws (a bug, never handed out). Unchanged bytes when nothing is to add.
 */
export function servedBundledPlotFile(data: Buffer, info: RoundInfo, added: { round: boolean; note: boolean }): Buffer {
  const keyFields = fileKeyCount(info);
  const named = (name: string) => parsePlotFile(data, keyFields).header?.fields.some((f) => f.toLowerCase() === name) === true;
  // A file that names its round column already (the survey had it once) keeps it: its keys are then one more.
  const hasRound = info.state === 'added' && named('round');
  const fileKeys = keyFields + (hasRound ? 1 : 0);
  const parsed = parsePlotFile(data, fileKeys);
  const round = added.round && !hasRound ? roundColumnOf(info, new Set()) : null;
  const noteAt = added.note && !named('coordinator_note') ? noteColumnOf(info) : undefined;
  const note = noteAt ? { ...noteAt, keyFields: fileKeys } : undefined;
  if (round?.kind !== 'insert' && !note) return data;
  const out = buildPlotFile(parsed, null, round?.kind === 'insert' ? round : undefined, undefined, note);
  // Read back as Collect Earth reads the rows (KmlGenerator: keys, coordinates when both are numbers, extra columns).
  const servedKeys = fileKeys + (round ? 1 : 0);
  const check = parsePlotFile(out, servedKeys);
  const num = (fields: readonly string[], i: number) => i < fields.length && isNumber(fields[i].replace(/,/g, '.'));
  const coords = (fields: readonly string[]) => (num(fields, servedKeys) && num(fields, servedKeys + 1) ? 2 : 0);
  const lead = check.rows.length > 0 ? coords(check.rows[0].fields) : 2;
  const ok =
    check.rows.length === parsed.rows.length &&
    check.rows.every((row) => (!round || row.fields[keyFields] === '1') && (!note || row.fields[servedKeys + coords(row.fields) + note.column] === '')) &&
    (!check.header ||
      ((!round || check.header.fields[keyFields] === 'round') && (!note || check.header.fields[servedKeys + lead + note.column] === 'coordinator_note')));
  if (!ok) throw new Error("servedBundledPlotFile: the project file's plot file does not read back with the round and the note where the survey has them");
  return out;
}

/**
 * For one person: which of their copies (in a divided file) are served as main, as
 * they submitted the plot's main assessment (copiesSubmittedAsMain). Only matters
 * while files get a round column; only the person's records of their copies' plots are read,
 * each key once for all the files of one plot list.
 */
function copiesServedAsMain(
  store: Store,
  projectId: string,
  userId: string,
  info: RoundInfo | null,
): (plots: UserPlots) => Promise<ReadonlySet<string>> {
  let user: Promise<{ username: string } | null> | null = null;
  // The person's records read so far, by record key; each file's copies read the keys not read yet
  // (one memo for every file of the list: the first file's keys alone would leave a later file's
  // copies unread, and its listed checksum would differ from the download's).
  const records = new Map<string, RecordRow[]>();
  return async (plots) => {
    if (plots.copyKeys.length === 0 || roundColumnOf(info, new Set()) === null) {
      return new Set();
    }
    user ??= store.getUserById(userId).then((u) => (u ? { username: u.username } : null));
    const who = await user;
    if (!who) {
      return new Set();
    }
    // Only the records the copies' plots can have (every collector holds copies once there are
    // reference plots, Task 14: reading every record of the project for each plot list would not do).
    const keys = new Set<string>();
    for (const unit of plots.copyKeys) for (const k of recordKeysOfUnit(unit, info)) keys.add(k);
    const missing = [...keys].filter((k) => !records.has(k));
    if (missing.length > 0) {
      for (const k of missing) records.set(k, []);
      // Only the person's records, filtered in the query (every collector's records of a reference plot are not read).
      for (const r of await store.listRecordsByKeys(projectId, missing, who.username)) {
        records.get(r.recordKey)?.push(r);
      }
    }
    const mine = [...keys].flatMap((k) => records.get(k) ?? []);
    return copiesSubmittedAsMain(mine, userId, who.username, plots, info);
  };
}

/**
 * The reference copies a collector does not hold yet (Task 14): added in one transaction, only
 * while each plot is still a reference plot of a divided file (changeReferencePlots).
 */
async function addOwnReferenceCopies(store: Store, projectId: string, userId: string): Promise<void> {
  const references = await store.listReferencePlots(projectId);
  if (references.length === 0) return;
  const holdings = new Map<string, { plotKey: string; userId: string; overlap: boolean }[]>(references.map((r) => [r.csvFileId, []]));
  for (const h of await store.listPlotHoldings(projectId, userId)) {
    const copies = new Set(h.copyKeys);
    holdings.set(h.csvFileId, h.plotKeys.map((plotKey) => ({ plotKey, userId, overlap: copies.has(plotKey) })));
  }
  const plan = referenceCopyPlan({
    references,
    members: [{ userId, username: '', role: 'operator' }],
    holdings,
    hasRecord: () => false,
    only: userId,
  });
  if (plan.add.length > 0) {
    await store.changeReferencePlots(projectId, { unmark: [], dropCopies: [], mark: [], addCopies: plan.add, at: Date.now(), by: null });
  }
}

interface ServedFile {
  data: Buffer;
  checksum: string;
  plotCount: number;
}

/** A plot file as one person gets it (personFiles) */
interface PersonFile {
  /** Its id in my-assignment's list: the plot file's, or a "To check again" file's (recheckFileId) */
  csvFileId: string;
  filename: string;
  /** The plot file its plots come from */
  sourceId: string;
  sourceFilename: string;
  /** Built for the person (downloaded with ?mine=1), or served as uploaded */
  built: boolean;
  /** What its content depends on (the plots held, the file's checksum, the round and the note): known without building it */
  key: string;
  /** A file served as uploaded: its stored checksum and plot count; null for one built */
  listed: { checksum: string; plotCount: number } | null;
  /** The file as served, built when needed; null when none of the person's plots is in it any more, or it went */
  serve: () => Promise<ServedFile | null>;
}

/** The person's plots (my-plots) recently built, by project, person and version: at most 16, and 64 MB in all. */
const MERGED_CACHE_ENTRIES = 16;
const MERGED_CACHE_BYTES = 64 * 1024 * 1024;
const mergedPlots = new Map<string, MergedPlots>();
let mergedBytes = 0;

/**
 * Recently built files, the same for my-assignment and the download that follows it:
 * at most 32, and SERVED_FILES_CACHE_MB in all (default 32 MB for a 512 MiB instance; it was
 * 128, Task 22 review B6). A null entry is a person with no plot left in the file.
 */
const SERVED_CACHE_ENTRIES = 32;
export const DEFAULT_SERVED_CACHE_MB = 32;
let SERVED_CACHE_BYTES = DEFAULT_SERVED_CACHE_MB * 1024 * 1024;
/** Sets the built files' memory bound (the server's config, SERVED_FILES_CACHE_MB). */
export function setServedCacheMb(mb: number): void {
  SERVED_CACHE_BYTES = mb * 1024 * 1024;
}
const servedFiles = new Map<string, ServedFile | null>();
let servedBytes = 0;

function cacheGet(key: string): ServedFile | null | undefined {
  if (!servedFiles.has(key)) {
    return undefined;
  }
  const value = servedFiles.get(key)!;
  servedFiles.delete(key);
  servedFiles.set(key, value);
  return value;
}

function cacheSet(key: string, value: ServedFile | null): void {
  const old = servedFiles.get(key);
  if (old) {
    servedBytes -= old.data.length;
  }
  servedFiles.delete(key);
  if (value && value.data.length > SERVED_CACHE_BYTES / 4) {
    return; // a very big file is built each time rather than pushing everything out
  }
  servedFiles.set(key, value);
  servedBytes += value?.data.length ?? 0;
  while (servedFiles.size > SERVED_CACHE_ENTRIES || servedBytes > SERVED_CACHE_BYTES) {
    const [oldest, entry] = servedFiles.entries().next().value as [string, ServedFile | null];
    servedFiles.delete(oldest);
    servedBytes -= entry?.data.length ?? 0;
  }
}

/** What a built file depends on, apart from the plots: the content, the round and the note's column. */
function roundKey(file: { checksum: string }, info: RoundInfo | null): string {
  return [file.checksum, fileKeyCount(info), info?.state ?? '-', info?.roundIndex ?? '-', info?.reassessmentCode ?? '-', noteColumn(info) ?? '-'].join(':');
}

function wholeKey(file: { checksum: string }, info: RoundInfo | null): string {
  return `whole:${roundKey(file, info)}`;
}

function ownKey(
  file: { checksum: string; distribution?: StoredDistribution | null },
  plots: UserPlots,
  info: RoundInfo | null,
  asMain: ReadonlySet<string>,
): string {
  const hash = createHash('sha256')
    .update(JSON.stringify([[...plots.plotKeys].sort(), [...plots.copyKeys].sort(), [...asMain].sort()]))
    .digest('hex');
  return `own:${roundKey(file, info)}:${servedNearby(file.distribution) ? 'nearby' : 'file'}:${hash}`;
}

/** The whole file with the round column inserted (or the note's), when it was built recently. */
function cachedWholeFile(file: { checksum: string }, info: RoundInfo | null): ServedFile | null {
  return info?.state === 'added' || noteColumn(info) !== null ? cacheGet(wholeKey(file, info)) ?? null : null;
}

/** One person's built file when it was built recently (null: none of their plots), else undefined. */
function cachedOwnFile(
  file: { checksum: string; distribution?: StoredDistribution | null },
  plots: UserPlots,
  info: RoundInfo | null,
  asMain: ReadonlySet<string>,
): ServedFile | null | undefined {
  return cacheGet(ownKey(file, plots, info, asMain));
}

/**
 * A whole (not divided) file as people get it. Only an inserted round or the note column
 * (Task 16) changes it: a whole file has no quality-check copies, so a replaced round would
 * keep every value, and the file is otherwise served as uploaded.
 */
export function wholeFile(file: { checksum: string; data: Buffer; plotCount: number }, info: RoundInfo | null): ServedFile {
  const round = roundColumnOf(info, new Set());
  const note = noteColumnOf(info);
  if (round?.kind !== 'insert' && !note) {
    return { data: file.data, checksum: file.checksum, plotCount: file.plotCount };
  }
  const cached = cachedWholeFile(file, info);
  if (cached) {
    return cached;
  }
  const plotFile = plotFileOf(file, fileKeyCount(info));
  const data = buildPlotFile(plotFile, null, round?.kind === 'insert' ? round : undefined, undefined, note);
  const built = { data, checksum: checksumOf(data), plotCount: plotFile.plotIds.length };
  cacheSet(wholeKey(file, info), built);
  return built;
}

/**
 * One person's "To check again" file (src/sendBack.ts): the header row and the rows of their
 * plots sent back, in file order, each with the round of their own record (2 or the
 * reassessment code on a check, as on the copy they were given); null when none of them is in
 * the file (any more). When the served survey has the coordinator's note (Task 16), each plot's
 * row carries the decision's comment in it.
 */
function recheckServed(file: { checksum: string; data: Buffer }, recheck: RecheckFile, info: RoundInfo | null): ServedFile | null {
  const notes = recheckNotes(recheck);
  const key = recheckKey(file, recheck, info);
  const cached = cacheGet(key);
  if (cached !== undefined) {
    return cached;
  }
  const plotFile = plotFileOf(file, fileKeyCount(info));
  const keys = new Set(plotFile.plotIds.filter((id) => recheck.plots.has(id)));
  let built: ServedFile | null = null;
  if (keys.size > 0) {
    const round = roundColumnOf(info, recheck.checks) ?? undefined;
    const data = buildPlotFile(plotFile, keys, round, undefined, noteColumnOf(info, notes));
    built = { data, checksum: checksumOf(data), plotCount: keys.size };
  }
  cacheSet(key, built);
  return built;
}

/** The coordinator's comments of a "To check again" file, as its note column writes them */
function recheckNotes(recheck: RecheckFile): Map<string, string> {
  return new Map([...recheck.notes].map(([plot, comment]) => [plot, noteText(comment)]));
}

/** What a "To check again" file's content depends on: its plots and checks, their comments, the plot file's content */
function recheckKey(file: { checksum: string }, recheck: RecheckFile, info: RoundInfo | null): string {
  const hash = createHash('sha256')
    .update(JSON.stringify([[...recheck.plots].sort(), [...recheck.checks].sort(), noteColumn(info) === null ? [] : [...recheckNotes(recheck)].sort()]))
    .digest('hex');
  return `recheck:${roundKey(file, info)}:${hash}`;
}

/**
 * One person's file of a divided plot file, from the plots they hold, with the round
 * column when the survey has one to fill in; null when none of their plots is in the
 * file (any more). The plot keys are the file's first fileKeyCount(info) columns.
 * `asMain` are the copies served with the main round (copiesServedAsMain): the value
 * 1 (added) or the file's own value, not the reassessment code. `rank` (rowRank: a division
 * in order 'nearby', Task 15) lists the rows along its curve, copies and reference or drawn
 * copies among them; without it, in file order.
 */
function ownFile(
  file: { checksum: string; data: Buffer; distribution?: StoredDistribution | null },
  plots: UserPlots,
  info: RoundInfo | null,
  asMain: ReadonlySet<string>,
  rank?: ReadonlyMap<string, number>,
): ServedFile | null {
  const key = ownKey(file, plots, info, asMain);
  const cached = cacheGet(key);
  if (cached !== undefined) {
    return cached;
  }
  const plotFile = plotFileOf(file, fileKeyCount(info));
  const inFile = new Set(plotFile.plotIds);
  const keys = new Set(plots.plotKeys.filter((k) => inFile.has(k)));
  let built: ServedFile | null = null;
  if (keys.size > 0) {
    const round = roundColumnOf(info, new Set(plots.copyKeys.filter((k) => !asMain.has(k)))) ?? undefined;
    const data = buildPlotFile(plotFile, keys, round, servedNearby(file.distribution) ? rank : undefined, noteColumnOf(info));
    built = { data, checksum: checksumOf(data), plotCount: keys.size };
  }
  cacheSet(key, built);
  return built;
}

/** The project's members with their accounts' e-mails (a plot file's user column may name either). */
async function membersWithEmail(store: Store, projectId: string): Promise<{ userId: string; username: string; email: string | null }[]> {
  const members = await store.listMembers(projectId);
  const users = await Promise.all(members.map((m) => store.getUserById(m.userId)));
  return members.map((m, i) => ({ userId: m.userId, username: m.username, email: users[i]?.email ?? null }));
}
