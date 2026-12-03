// A new project from a Collect Earth backup (docs/plans/2026-11-11-backup-import.md): the zip of Collect Earth's "Export
// data to XML (ZIP)" holds the survey and the records but neither the project file nor the plot file. The project file
// is made from the survey and the plot layout the coordinator confirms (the survey's plot area and number of points
// suggest one), and goes through the upload path every project file takes (acceptCep); the plots that have records are
// written from the records into a plot file of their own (…_done.csv when submitted), the others come from the original
// plot file when the coordinator adds it; the records are stored as a sync stores them, each with the summary Collect
// Earth makes of it (src/backupImport.ts), under the account the coordinator named for its collector or the name typed
// in Collect Earth.
//
// - POST /v1/projects/from-backup/preview { backup (base64), plotFile? (text) } -> what would be made: nothing stored.
// - POST /v1/projects/from-backup { backup, plotFile?, plotFileName?, layout?, collectors?, name? } -> 201 { projectId, … }:
//   who may make a project (projectCreation, maxProjectsPerUser) as for POST /v1/projects; the caller is its coordinator.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { BackupError, layoutOf, openBackup, recordReader, stepOf, suggestedLayout, type BackupRecord, type BackupSurvey, type BackupZip } from '../backupImport.js';
import { CepError, ownRoundInfo, readCep, surveyInfo, type RoundInfo } from '../cep.js';
import { ATTRIBUTE_AREAS_CSV } from '../analysis.js';
import { backupReader } from '../collectImport.js';
import { madeProjectFile } from '../ceo/projectFile.js';
import type { PlotLayout } from '../ceo/plots.js';
import { checkUploadFits } from '../limits.js';
import { assembleUpload } from '../uploads.js';
import { applyLww, recordEventOf } from '../lww.js';
import { plotFileCsv, type DesignedPlot } from '../plotDesign.js';
import { isNumber, parsePlotFile } from '../plots.js';
import { requireSession } from '../plugins/projectAuth.js';
import type { RecordUpload, Store } from '../store/store.js';
import type { BackupImportAnswer, BackupImportPreview } from '../wire/projects.js';
import { acceptCep } from './platform.js';
import { plotFileFormat, type PlotFileFormat } from './plotDesign.js';
import { creationRefusal, IMPORT_CHUNK, teamAccount } from './projects.js';

interface ImportBody {
  /** the backup zip, in base64: a small one, in the request itself */
  backup?: unknown;
  /** or the id of an upload that holds it, sent in parts before (POST /v1/uploads): a backup of up to MAX_UPLOAD_BYTES */
  upload?: unknown;
  /** the project's original plot file (CSV), as text: the plots without records come from it */
  plotFile?: unknown;
  /** its name, for the stored plot file */
  plotFileName?: unknown;
  /** the plot layout (shape, points, spacing); the survey's suggestion otherwise */
  layout?: unknown;
  /** the collectors' names, as typed in Collect Earth: the username of an account to keep their records under */
  collectors?: unknown;
  /** the new project's name; the survey's by default */
  name?: unknown;
}

const MAX_NAME = 200;
/** Up to this many examples of a problem are named. */
const EXAMPLES = 5;

/** A backup's records, read (what the preview and the plot files need, not their XML): the ones that could not be, by their files. */
interface ReadBackup {
  zip: BackupZip;
  records: BackupRecord[];
  unreadable: string[];
}

function readAll(zip: BackupZip): ReadBackup {
  const read = recordReader(zip.survey);
  const records: BackupRecord[] = [];
  const unreadable: string[] = [];
  for (const entry of zip.records) {
    try {
      records.push(read(entry));
    } catch (e) {
      if (!(e instanceof BackupError)) throw e;
      unreadable.push(entry.name);
    }
  }
  return { zip, records, unreadable };
}

/** The body's backup (in it, or the upload it names, which must be the asker's), opened and read, or the answer refusing it */
async function backupOf(store: Store, userId: string, body: ImportBody, reply: FastifyReply): Promise<ReadBackup | null> {
  let zip: Buffer;
  if (typeof body.upload === 'string' && body.upload !== '') {
    const sent = await assembleUpload(store, body.upload, userId);
    if ('error' in sent) {
      void reply.code(sent.error === 'upload_not_found' ? 404 : 409).send(sent);
      return null;
    }
    zip = sent.file;
  } else if (typeof body.backup === 'string' && body.backup !== '') {
    zip = Buffer.from(body.backup, 'base64');
  } else {
    void reply.code(400).send({ error: 'bad_request', reason: 'backup must be the zip of the backup, in base64, or upload the id of the upload that holds it' });
    return null;
  }
  try {
    return readAll(openBackup(zip));
  } catch (e) {
    if (e instanceof BackupError) {
      void reply.code(e.code === 'too_large' ? 413 : 400).send({ error: e.code === 'too_large' ? 'backup_too_large' : 'backup_unreadable', reason: e.message });
      return null;
    }
    if (e instanceof CepError) {
      void reply.code(400).send({ error: 'backup_unreadable', reason: e.message });
      return null;
    }
    throw e;
  }
}

/** The original plot file the coordinator added, checked: its rows' plots, or a reason in words. */
interface GivenPlotFile {
  data: Buffer;
  /** each row's plot (its key without the round), and its fields, by row */
  rows: { plot: string; fields: string[]; start: number; next: number }[];
  header: { start: number; next: number } | null;
}

function givenPlotFile(raw: unknown, keys: PlotFileFormat['keys'] | null): GivenPlotFile | string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') return 'plotFile must be the text of the plot file (CSV)';
  const count = keys?.count ?? 1;
  const file = parsePlotFile(Buffer.from(raw, 'utf8'), count);
  if (file.rows.length === 0) return 'The plot file has no plots.';
  // Collect Earth's cloud places plots by latitude and longitude: a projected file (UTM, as EPSG:25831) is not read
  const projected = file.rows.find((r) => {
    const y = Number(r.fields[count]);
    const x = Number(r.fields[count + 1]);
    return !isNumber(r.fields[count] ?? '') || !isNumber(r.fields[count + 1] ?? '') || Math.abs(y) > 90 || Math.abs(x) > 180;
  });
  if (projected) {
    return `The plot file's coordinates are not latitudes and longitudes (plot ${projected.id}): a file in another coordinate system (UTM, for one) cannot be used here. Save it in EPSG:4326 first, or leave it out: the plots with records are made from the records.`;
  }
  const plotOf = (fields: string[]) => fields.slice(0, count).filter((_, i) => i !== keys?.roundIndex).join(',');
  return {
    data: file.data,
    rows: file.rows.map((r) => ({ plot: plotOf(r.fields), fields: r.fields, start: r.start, next: r.next })),
    header: file.header ? { start: file.header.start, next: file.header.next } : null,
  };
}

/** The round of a record (its round key's value), null when the survey has none. */
const roundOf = (survey: BackupSurvey, r: BackupRecord): string | null => {
  const i = survey.keys.indexOf('round');
  return i < 0 ? null : r.keyValues[i];
};

/** The round whose submitted record makes a plot done: the first of the survey's own round list; null (any round) without one. */
const firstRoundOf = (info: RoundInfo | null): string | null =>
  info?.state === 'own' ? (info.roundCodes.find((c) => c.code !== info.reassessmentCode)?.code ?? null) : null;

/** What is made of a backup's plots: those done (a submitted record of the first round), with records, without place. */
function plotsOf(read: ReadBackup, firstRound: string | null) {
  const survey = read.zip.survey;
  const withRecords = new Map<string, DesignedPlot & { id: string }>();
  const done = new Set<string>();
  const noPlace = new Set<string>();
  for (const r of read.records) {
    const round = roundOf(survey, r);
    if (r.activelySaved && (round === null || firstRound === null || round === firstRound)) done.add(r.plotId);
    if (!r.location) {
      if (!withRecords.has(r.plotId)) noPlace.add(r.plotId);
      continue;
    }
    noPlace.delete(r.plotId);
    if (!withRecords.has(r.plotId)) {
      withRecords.set(r.plotId, {
        id: r.plotId,
        lat: r.location.lat,
        lon: r.location.lon,
        columns: Object.fromEntries(Object.entries(r.columns).map(([k, v]) => [k.toLowerCase(), v])),
      });
    }
  }
  return { withRecords, done, noPlace };
}

/** The collectors of the records: the names typed in Collect Earth, with their records' count, most first. */
function collectorsOf(records: readonly BackupRecord[]): { name: string; records: number }[] {
  const counts = new Map<string, number>();
  for (const r of records) counts.set(r.operator, (counts.get(r.operator) ?? 0) + 1);
  return [...counts].map(([name, n]) => ({ name, records: n })).sort((a, b) => b.records - a.records || a.name.localeCompare(b.name));
}

/** What the dashboard shows before anything is made. */
function preview(read: ReadBackup, plotFile: GivenPlotFile | null, firstRound: string | null): BackupImportPreview {
  const survey = read.zip.survey;
  const { withRecords, done, noPlace } = plotsOf(read, firstRound);
  const inFile = plotFile ? new Set(plotFile.rows.map((r) => r.plot)) : null;
  const toDo = inFile ? [...inFile].filter((p) => !done.has(p)).length : [...withRecords.keys()].filter((p) => !done.has(p)).length;
  const steps = { entry: 0, cleansing: 0, analysis: 0 };
  for (const r of read.records) steps[r.step === 3 ? 'analysis' : r.step === 2 ? 'cleansing' : 'entry']++;
  const submitted = read.records.filter((r) => r.activelySaved).length;
  return {
    name: survey.title || survey.surveyName,
    surveyName: survey.surveyName,
    surveyUri: survey.uri,
    records: {
      total: read.records.length,
      submitted,
      drafts: read.records.length - submitted,
      steps,
      unreadable: read.unreadable.length,
      unreadableExamples: read.unreadable.slice(0, EXAMPLES),
    },
    collectors: collectorsOf(read.records),
    plots: {
      /** plots with records, placed by them */
      withRecords: withRecords.size,
      /** of them, with a submitted record: the done file */
      done: [...withRecords.keys()].filter((p) => done.has(p)).length,
      /** plots whose records have no location: in no plot file unless the original one has them */
      withoutPlace: noPlace.size,
      withoutPlaceExamples: [...noPlace].slice(0, EXAMPLES),
      /** plots of the original plot file, null when none was given */
      inFile: inFile ? inFile.size : null,
      /** plots to give out */
      toDo,
      /** plots of the records not in the original plot file */
      notInFile: inFile ? [...withRecords.keys()].filter((p) => !inFile.has(p)).length : null,
    },
    /** the strata with an area (lines of the backup's areas_per_attribute.csv), null without the file */
    strata: read.zip.areas === null ? null : Math.max(0, read.zip.areas.split(/\r?\n/).filter((l) => l.trim() !== '').length - 1),
    layout: suggestedLayout(survey),
    survey: { plotAreaHa: survey.plotAreaHa, samplePoints: survey.samplePoints, plotColumns: survey.plotColumns },
  };
}

export async function registerBackupImportRoutes(app: FastifyInstance, store: Store): Promise<void> {
  app.post('/v1/projects/from-backup/preview', { preHandler: requireSession(store) }, async (request: FastifyRequest, reply: FastifyReply) => {
    const body = (request.body ?? {}) as ImportBody;
    const read = await backupOf(store, request.userId!, body, reply);
    if (!read) return reply;
    // The survey's own keys, as the project would have them (a survey without round gets one: id only in the file)
    const survey = read.zip.survey;
    const roundIndex = survey.keys.indexOf('round');
    const keys = { count: survey.keys.length, roundIndex: roundIndex < 0 ? null : roundIndex, roundCode: '1' };
    const plotFile = givenPlotFile(body.plotFile, keys);
    if (typeof plotFile === 'string') return reply.code(400).send({ error: 'plot_file_unreadable', reason: plotFile });
    return reply.send(preview(read, plotFile, firstRoundOf(ownRoundInfo(surveyInfo(survey.xml)))));
  });

  app.post('/v1/projects/from-backup', { preHandler: requireSession(store) }, async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await store.getUserById(request.userId!);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const refused = await creationRefusal(store, user);
    if (refused) return reply.code(403).send(refused);
    const body = (request.body ?? {}) as ImportBody;
    const read = await backupOf(store, request.userId!, body, reply);
    if (!read) return reply;
    const original = read.zip.survey;
    let layout: PlotLayout = suggestedLayout(original);
    if (body.layout !== undefined && body.layout !== null) {
      const asked = layoutOf(body.layout);
      if (typeof asked === 'string') return reply.code(400).send({ error: 'bad_request', reason: asked });
      layout = asked;
    }
    const asked = typeof body.name === 'string' ? body.name.trim() : '';
    const name = (asked || original.title || original.surveyName).slice(0, MAX_NAME);

    // Whose records: the accounts the coordinator named, checked before anything is made; the others keep the name typed
    // in Collect Earth, which must not be an account's (its records would be that person's)
    const named = body.collectors !== null && typeof body.collectors === 'object' && !Array.isArray(body.collectors) ? (body.collectors as Record<string, unknown>) : {};
    const operators = new Map<string, { username: string; userId: string | null }>();
    for (const { name: typed } of collectorsOf(read.records)) {
      const username = typeof named[typed] === 'string' ? (named[typed] as string).trim() : '';
      if (username) {
        const account = await teamAccount(store, user.id, username);
        if (!account) {
          return reply.code(400).send({ error: 'unknown_account', reason: `No account "${username}" in your projects can take the work of "${typed}".`, username });
        }
        operators.set(typed, { username: account.username, userId: account.id });
      } else if (typed !== '' && (await store.isAccountUsername(typed))) {
        return reply.code(400).send({
          error: 'name_is_account',
          reason: `"${typed}" is the name of an account on this server: choose that account (or another) for the records of "${typed}".`,
          name: typed,
        });
      } else {
        operators.set(typed, { username: typed, userId: null });
      }
    }

    const cep = madeProjectFile(
      {
        idml: original.xml,
        surveyName: original.surveyName,
        comment: 'Collect Earth project made from a backup of its data',
        columns: original.plotColumns,
        layout,
        // the strata's areas, for the plots' expansion factors (analysis.ts), at the project file's root as Collect Earth's are
        files: read.zip.areas !== null ? new Map([[ATTRIBUTE_AREAS_CSV, read.zip.areas]]) : undefined,
      },
      new Date(),
    );
    const { projectId } = await store.createProject({ name });
    // Nothing half made: the project goes when anything fails
    try {
      await store.addMembership(projectId, user.id, 'admin');
      const accepted = await acceptCep(store, projectId, cep, request.log);
      if (!accepted.ok) {
        await store.deleteProject(projectId);
        return reply.code(accepted.status).send(accepted.body);
      }

      // The survey as served (a round, a note added): the records are read against it
      const stored = readCep((await store.getCep(projectId)) as Buffer);
      const servedXml = new TextDecoder().decode(stored.entries.get(stored.surveyPath)!);
      const info = accepted.info;
      const firstRound = firstRoundOf(info);
      const format = await plotFileFormat(store, projectId, request.log);
      const plotFile = givenPlotFile(body.plotFile, format?.keys ?? null);
      if (typeof plotFile === 'string') {
        await store.deleteProject(projectId);
        return reply.code(400).send({ error: 'plot_file_unreadable', reason: plotFile });
      }
      const { withRecords, done } = plotsOf(read, firstRound);

      // The plot files: the plots with a submitted record, made from the records; the others, from the original file
      // (its rows as they are) or, without it, from the records
      type StoredFile = { csvFileId: string; filename: string; plots: number };
      const storeFile = async (filename: string, data: Buffer): Promise<StoredFile | 'over'> => {
        const over = await checkUploadFits(store, projectId, { kind: 'csv', filename }, data.length);
        if (over) {
          await store.deleteProject(projectId);
          void reply.code(413).send(over);
          return 'over';
        }
        const meta = await store.putCsvFile(projectId, filename, data, parsePlotFile(data, format?.keys.count ?? 1).plotIds);
        return { csvFileId: meta.id, filename, plots: meta.plotCount };
      };
      const base = original.surveyName.replace(/[^\w.-]+/g, '_') || 'backup';
      let doneFile: StoredFile | null = null;
      let toDoFile: StoredFile | null = null;
      if (format) {
        const csv = (plots: (DesignedPlot & { id: string })[]) => Buffer.from(plotFileCsv(plots, format.keys, format.extra), 'utf8');
        const donePlots = [...withRecords.values()].filter((p) => done.has(p.id));
        // A done plot its records do not place keeps its row of the original plot file: else it is in no plot file
        const n = format.keys.count;
        const placed = new Set(donePlots.map((p) => p.id));
        for (const r of plotFile?.rows ?? []) {
          if (!done.has(r.plot) || placed.has(r.plot)) continue;
          placed.add(r.plot);
          const columns = Object.fromEntries((format.extra ?? []).map((c, i) => [c.toLowerCase(), r.fields[n + 2 + i] ?? '']));
          donePlots.push({ id: r.plot, lat: Number(r.fields[n]), lon: Number(r.fields[n + 1]), columns });
        }
        if (donePlots.length > 0) {
          const kept = await storeFile(`${base}_plots_done.csv`, csv(donePlots));
          if (kept === 'over') return reply;
          doneFile = kept;
        }
        let toDo: Buffer | null = null;
        if (plotFile) {
          const rows = plotFile.rows.filter((r) => !done.has(r.plot));
          if (rows.length > 0) {
            toDo = Buffer.concat([
              ...(plotFile.header ? [plotFile.data.subarray(plotFile.header.start, plotFile.header.next)] : []),
              ...rows.map((r) => plotFile.data.subarray(r.start, r.next)),
            ]);
          }
        } else {
          const rest = [...withRecords.values()].filter((p) => !done.has(p.id));
          if (rest.length > 0) toDo = csv(rest);
        }
        if (toDo) {
          const asked = typeof body.plotFileName === 'string' ? body.plotFileName.trim().replace(/[^\w.-]+/g, '_') : '';
          // never the done plots' file: it would be replaced by the plots still to do
          const free = asked !== '' && asked.toLowerCase() !== `${base}_plots_done.csv`.toLowerCase();
          const kept = await storeFile(plotFile && free ? asked : `${base}_plots.csv`, toDo);
          if (kept === 'over') return reply;
          toDoFile = kept;
        }
      }

      // The records fit the project's storage, as an import into a project must (routes/collectImport.ts)
      const over = await checkUploadFits(store, projectId, { kind: 'records' }, read.records.reduce((sum, r) => sum + r.bytes, 0));
      if (over) {
        await store.deleteProject(projectId);
        return reply.code(413).send(over);
      }

      // The records, as a sync stores them (last write wins, record events), each read against the served survey (with
      // the round, when the server added it) and stored IMPORT_CHUNK at a time. The accounts named are not made members:
      // the coordinator invites whom they choose (their records wait under their username).
      const readServed = backupReader(servedXml, info);
      let records = 0;
      const receivedAt = Date.now();
      let chunk: RecordUpload[] = [];
      const flush = async () => {
        if (chunk.length > 0) records += (await store.putRecordsWithEvents(projectId, chunk)).filter(Boolean).length;
        chunk = [];
      };
      for (const entry of read.zip.records) {
        const r = readServed({ name: entry.name, step: stepOf(entry.name), xml: new TextDecoder().decode(entry.read()) });
        if ('problem' in r) continue;
        const operator = operators.get(r.operator.trim())?.username;
        if (operator === undefined) continue;
        const recordKey = r.recordKey;
        const modifiedOn = r.modifiedOn ?? receivedAt;
        const envelope = {
          recordKey,
          surveyUri: original.uri,
          operator,
          modifiedOn,
          activelySaved: r.activelySaved,
          step: r.step,
          xml: r.xml,
          summary: r.summary,
          deleted: false,
          payloadVersion: 1,
          activeSeconds: null,
        };
        chunk.push({
          recordKey,
          operator,
          apply: (existing, submittedBefore) => {
            // Received when it was saved: it did not come late (the Progress tab's "work that arrives late")
            const { row, status } = applyLww(envelope, existing, modifiedOn);
            if (status !== 'stored') return null;
            const next = { ...row, projectId };
            return { row: next, event: recordEventOf(existing, next, submittedBefore) };
          },
        });
        if (chunk.length >= IMPORT_CHUNK) await flush();
      }
      await flush();

      try {
        await store.appendAudit(projectId, {
          actorUserId: user.id,
          action: 'project.imported',
          details: { source: 'backup', surveyUri: original.uri, records, collectors: operators.size, plotsWithRecords: withRecords.size, plotFile: plotFile !== null },
        });
        for (const file of [toDoFile, doneFile]) {
          if (file) await store.appendAudit(projectId, { actorUserId: user.id, action: 'csv.uploaded', details: { csvFileId: file.csvFileId, plots: file.plots } });
        }
      } catch (err) {
        request.log.error({ err }, 'audit log write failed');
      }
      request.log.info({ projectId, records, round: info.state }, 'project made from a Collect Earth backup');
      // the upload did its work: its parts are not kept (an upload nobody imports goes by itself in a few hours)
      if (typeof body.upload === 'string' && body.upload !== '') await store.deleteUpload(body.upload, user.id).catch((err: unknown) => request.log.warn({ err }, 'the upload could not be deleted'));
      return reply.code(201).send({
        projectId,
        name,
        round: info.state,
        layout,
        plotFile: toDoFile,
        doneFile,
        records,
        // the plot files cannot be written when the survey identifies a plot by several keys (plotFileFormat)
        plotFilesMade: format !== null,
        collectors: [...operators].map(([typed, o]) => ({ name: typed, username: o.username, account: o.userId !== null })),
        // what the preview showed, for the report
        backup: preview(read, plotFile, firstRound),
      } satisfies BackupImportAnswer);
    } catch (e) {
      await store.deleteProject(projectId);
      throw e;
    }
  });
}
