import { audit } from '../activity.js';
import { isPositionKey, withoutPositions } from '../positions.js';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { analysisModel, analysisTables, answerId, ATTRIBUTE_AREAS_CSV, csvTextOf, expansionFactors, recordId, REGION_AREAS_CSV, type AnalysisModel, type AnalysisRecord, type Factors } from '../analysis.js';
import { earlierTotalArea, strataFactors, strataOfFile, totalFactors, type AreaSettings } from '../areas.js';
import { plotFileOf } from '../plotFileCache.js';
import { fileKeyCount } from '../rounds.js';
import type { RoundInfo } from '../types.js';
import { readCep } from '../cep.js';
import { attachment } from '../download.js';
import { requireProjectMembership } from '../plugins/projectAuth.js';
import type { ProjectStateCache, ServedState } from '../projectState.js';
import { remember } from '../qualityService.js';
import { finalAnswers, recordResolver } from '../quality.js';
import { choicesStamp, loadCorrectedAnswers, loadPlotChoices, type CorrectedAnswer, type PlotChoices } from '../corrections.js';
import { periodSummaryKey, withPeriodColumns } from '../repeatSurvey.js';
import type { Store } from '../store/store.js';
import type { AnalysisReport, RecordRow, SharedAnalysisView } from '../types.js';
import type { AnalysisAnswer, AnalysisReportsAnswer, AnalysisReportSaved, AnalysisReportSection, AnalysisSummary, AreasSource, SharedAnalysisViewsAnswer, StandaloneAnalysis } from '../wire/analysis.js';
import { OPERATOR_SUMMARY_KEY } from '../anonymize.js';

/** The stand-alone page in the built dashboard, and where its data goes in it (web/standalone.config.ts writes both). */
export const STANDALONE_FILE = 'analysis-standalone.html';
export const STANDALONE_DATA = '<!--CE_ANALYSIS_DATA-->';

/** The stand-alone page of the built dashboard (read again when the file changes), or null when it was not built. */
let template: { path: string; mtimeMs: number; html: string } | null = null;
function standaloneTemplate(webDir: string | null): string | null {
  if (!webDir) return null;
  const path = join(webDir, STANDALONE_FILE);
  try {
    const { mtimeMs } = statSync(path);
    if (!template || template.path !== path || template.mtimeMs !== mtimeMs) template = { path, mtimeMs, html: readFileSync(path, 'utf8') };
    return template.html.includes(STANDALONE_DATA) ? template.html : null;
  } catch {
    return null;
  }
}

/** At most so many shared views per project, each at most so big (a view is a few kilobytes). */
const MAX_VIEWS = 200;
const MAX_VIEW_BYTES = 64 * 1024;
/** At most so many reports per project, each of at most so many sections and so big: a section is a view and its words. */
const MAX_REPORTS = 50;
const MAX_REPORT_SECTIONS = 30;
const MAX_REPORT_BYTES = 256 * 1024;

/** A text of a report as it is kept: trimmed; null when it is no text or too long. */
const textUpTo = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim().length <= max ? v.trim() : null);

/** The title, introduction and sections of a report to save, each section with an id; null when they are not a report. */
function reportInput(body: unknown): Pick<AnalysisReport, 'title' | 'text' | 'sections'> | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const [title, text] = [textUpTo(b.title, 120), textUpTo(b.text, 4000)];
  if (!title || text === null || !Array.isArray(b.sections) || b.sections.length === 0 || b.sections.length > MAX_REPORT_SECTIONS) return null;
  const sections: AnalysisReportSection[] = [];
  const ids = new Set<string>();
  for (const raw of b.sections as unknown[]) {
    const s = (raw ?? {}) as Record<string, unknown>;
    const [name, words, table, language] = [textUpTo(s.title, 160), textUpTo(s.text, 4000), textUpTo(s.table, 200), textUpTo(s.language, 10)];
    if (!name || words === null || !table || !language || !s.config || typeof s.config !== 'object' || Array.isArray(s.config)) return null;
    const id = typeof s.id === 'string' && s.id && s.id.length <= 40 && !ids.has(s.id) ? s.id : randomUUID();
    ids.add(id);
    sections.push({ id, title: name, text: words, table, language, config: s.config as Record<string, unknown> });
  }
  return { title, text, sections };
}

export type Parsed = { model: AnalysisModel; regionAreas?: string; attributeAreas?: string } | null;
/** The model of the last project files, by checksum (reading a survey takes a moment; the file changes rarely). */
const models = new Map<string, Parsed>();
const MAX_MODELS = 8;

export function modelOf(cep: Buffer): Parsed {
  const checksum = createHash('sha256').update(cep).digest('hex');
  if (models.has(checksum)) return models.get(checksum)!;
  let out: Parsed = null;
  try {
    const files = readCep(cep);
    const text = (path: string) => {
      // the file at the root of the project file, whatever its folder inside the zip
      const entry = [...files.entries].find(([name]) => name === path || name.endsWith(`/${path}`));
      return entry ? csvTextOf(entry[1]) : undefined;
    };
    out = { model: analysisModel(new TextDecoder().decode(files.entries.get(files.surveyPath)!)), regionAreas: text(REGION_AREAS_CSV), attributeAreas: text(ATTRIBUTE_AREAS_CSV) };
  } catch {
    out = null;
  }
  models.set(checksum, out);
  if (models.size > MAX_MODELS) models.delete(models.keys().next().value!);
  return out;
}

/**
 * `GET /v1/projects/:pid/analysis`: what the dashboard's analysis page (the Saiku replacement) needs, in one answer,
 * gzipped when the browser takes it: the model of the survey (tables, columns, labels, code lists) and the rows of every
 * table as CSV with their DuckDB types, plus the expansion factors from the project file's areas file.
 *
 * Who sees what: coordinators every record of the project, the round and whether it is a first assessment or a check
 * included. Reviewers nothing of it: a row per record is the project's data, and they analyse the project with the
 * summary counted here (GET …/analysis/summary), which names nobody and leaves out the reference plots. A collector their own
 * records only, without the round (nothing tells them which of their plots are checks, as on My work). Training records are never in it (they are kept apart). The local mode has its one account as
 * coordinator: everything.
 */
export async function registerAnalysisRoutes(app: FastifyInstance, store: Store, states: ProjectStateCache, webDir: string | null = null): Promise<void> {
  // Any member, and a coordinator only with the second step of their sign-in where the server requires it: these are
  // pages of the dashboard with the project's data, not the desktop's sync
  const member = { preHandler: requireProjectMembership(store, undefined, { dashboard: true }) };
  app.get('/v1/projects/:pid/analysis', member, async (request: FastifyRequest, reply: FastifyReply) => {
    // A row per record is the project's data: a reviewer has the summary below, counted here
    if (request.membership!.role === 'reviewer') {
      return reply.code(403).send({ error: 'summary_only', reason: 'reviewers analyse the project with its summary (GET …/analysis/summary), not its records' });
    }
    const payload = await analysisPayload(request, reply);
    if (!payload) return reply;
    const body = JSON.stringify(payload);
    reply.header('cache-control', 'no-store').type('application/json; charset=utf-8');
    if (/\bgzip\b/.test(String(request.headers['accept-encoding'] ?? ''))) {
      return reply.header('content-encoding', 'gzip').send(gzipSync(body, { level: 6 }));
    }
    return reply.send(body);
  });

  /**
   * `GET /v1/projects/:pid/analysis/standalone`: the analysis as one HTML file that opens in any browser with no server,
   * no internet and no installation (what replaces the stand-alone Saiku tool): the dashboard's stand-alone page (built
   * into web/dist by web/standalone.config.ts) with the same data as the page above, for whoever asks (a collector their
   * own records), gzipped inside it. Not for reviewers: the project's data leaves it as a file by its coordinators only
   * (the Data tab's downloads are theirs); a reviewer works on the page.
   */
  app.get('/v1/projects/:pid/analysis/standalone', member, async (request: FastifyRequest, reply: FastifyReply) => {
    if (request.membership!.role === 'reviewer') {
      return reply.code(403).send({ error: 'forbidden', reason: 'the stand-alone analysis file is for coordinators (and collectors, of their own plots)' });
    }
    const template = standaloneTemplate(webDir);
    if (!template) return reply.code(404).send({ error: 'no_standalone', message: 'This server was installed without the stand-alone analysis page.' });
    // Without plot locations (?coordinates=none): a file to share with whoever only needs the figures
    const noPositions = withoutPositions(request.query);
    const payload = await analysisPayload(request, reply, noPositions);
    if (!payload) return reply;
    const project = await store.getProject(request.membership!.projectId);
    const records = payload.tables.find((t) => t.name === 'plot')?.rows ?? 0;
    // A file that is easy to pass around: who took it, and whether with the plots' places
    await audit(store, request, 'export.downloaded', { kind: 'analysis', records, coordinates: !noPositions });
    const made = new Date();
    const data: StandaloneAnalysis = { ...payload, project: { id: request.membership!.projectId, name: project?.name ?? '' }, made: made.toISOString(), withoutPositions: noPositions };
    const embedded = `<script>window.__CE_ANALYSIS=${JSON.stringify(gzipSync(JSON.stringify(data), { level: 6 }).toString('base64'))}</script>`;
    // A function replacement: a replacement string would read "$&" or "$`" in the data as patterns
    const html = template.replace(STANDALONE_DATA, () => embedded);
    return reply
      .header('cache-control', 'no-store')
      .header('content-type', 'text/html; charset=utf-8')
      .header('content-disposition', attachment(`${project?.name ?? 'project'} - analysis ${made.toISOString().slice(0, 10)}.html`, 'analysis.html'))
      .send(html);
  });

  /**
   * `GET /v1/projects/:pid/analysis/summary?row=<question>&column=<question>`: the plots counted by the answers to one
   * question, or to two, with their area when the project has areas. What a reviewer's analysis page shows: figures of
   * the whole project and no row per plot (at most two questions at once, so the answers of a plot cannot be put back
   * together). Each plot counts once, by its first assessment; a reviewer's count leaves out the reference plots, as
   * everything else they see does.
   */
  app.get('/v1/projects/:pid/analysis/summary', { preHandler: requireProjectMembership(store, 'reviewer') }, async (request: FastifyRequest, reply: FastifyReply) => {
    const projectId = request.membership!.projectId;
    const cep = await store.getCep(projectId);
    if (!cep) return reply.code(404).send({ error: 'no_project_file', message: 'Upload the project file first: the analysis is built from its survey.' });
    const parsed = modelOf(cep);
    if (!parsed) return reply.code(409).send({ error: 'survey_unreadable', message: 'The survey of the project file cannot be read.' });
    const plotTable = parsed.model.tables.find((t) => t.name === 'plot');
    const columns = (plotTable?.columns ?? []).filter(
      (c) => (c.type === 'code' || c.type === 'boolean') && !c.multiple && !c.keyAttr && c.key !== '' && c.key !== OPERATOR_SUMMARY_KEY && !isPositionKey(c.key),
    );
    const q = (request.query ?? {}) as Record<string, unknown>;
    const asked = (name: string) => (typeof q[name] === 'string' && q[name] !== '' ? (q[name] as string) : null);
    const find = (name: string | null) => (name === null ? null : (columns.find((c) => c.name === name) ?? undefined));
    const row = find(asked('row'));
    const column = find(asked('column'));
    if (row === undefined || column === undefined) return reply.code(400).send({ error: 'bad_request', reason: 'row and column must be questions of the summary' });
    if (column && !row) return reply.code(400).send({ error: 'bad_request', reason: 'column needs row' });

    const cells = new Map<string, { row: string; column: string | null; plots: number; area: number | null }>();
    let plots = 0;
    let hasAreas = false;
    if (row) {
      const served = await states.get(projectId, request.log);
      const { context } = served.state;
      // the two questions' answers of each plot, kept on the project state with the factors
      const { factors, firsts, strata } = await stateFactors(store, projectId, parsed, served, { columns: column ? [row.name, column.name] : [row.name] });
      hasAreas = factors !== null;
      const hidden = request.membership!.role === 'reviewer' ? context.reference : null;
      for (const unit of firsts.keys()) {
        if (hidden?.has(unit)) continue;
        const values = strata.get(unit) ?? [];
        const a = values[0] ?? '';
        const b = column ? (values[1] ?? '') : null;
        const id = `${a}\u0000${b ?? ''}`;
        let cell = cells.get(id);
        if (!cell) cells.set(id, (cell = { row: a, column: b, plots: 0, area: factors ? 0 : null }));
        cell.plots += 1;
        plots += 1;
        if (factors) cell.area = (cell.area ?? 0) + (factors.byPlot.get(unit)?.factor ?? 0);
      }
    }
    const lists = Object.fromEntries(columns.filter((c) => c.list !== null && parsed.model.lists[c.list]).map((c) => [c.list!, parsed.model.lists[c.list!]]));
    return reply.header('cache-control', 'no-store').send({
      languages: parsed.model.languages,
      questions: columns.map((c) => ({ name: c.name, labels: c.labels, type: c.type as 'code' | 'boolean', list: c.list })),
      lists,
      row: row?.name ?? null,
      column: column?.name ?? null,
      cells: [...cells.values()],
      plots,
      hasAreas,
    } satisfies AnalysisSummary);
  });

  /** The page's data for whoever asks, or null when an error was sent instead. */
  async function analysisPayload(request: FastifyRequest, reply: FastifyReply, noPositions = false): Promise<AnalysisAnswer | null> {
    const projectId = request.membership!.projectId;
    const role = request.membership!.role;
    const cep = await store.getCep(projectId);
    if (!cep) {
      reply.code(404).send({ error: 'no_project_file', message: 'Upload the project file first: the analysis is built from its survey.' });
      return null;
    }
    const read = modelOf(cep);
    if (!read) {
      reply.code(409).send({ error: 'survey_unreadable', message: 'The survey of the project file cannot be read.' });
      return null;
    }
    // The places of the plots left out, when asked: their columns are not in the model, so not in the tables
    const parsed = noPositions ? { ...read, model: modelWithoutPositions(read.model) } : read;

    const served = await states.get(projectId, request.log);
    const { context } = served.state;
    const resolve = recordResolver({ info: context.info, units: context.units, copyHolders: context.copyHolders });
    // (reviewers never come here: the route refuses them, they have the summary)
    const everyone = role === 'admin';
    const username = everyone ? null : (served.members.find((m) => m.userId === request.userId)?.username ?? null);
    // A collector's own records only, read as such (not the whole project's answers)
    const rows = everyone
      ? await store.listRecordSummaries(projectId, { firstSubmissions: true })
      : username === null
        ? []
        : await store.listRecordSummaries(projectId, { operator: username });

    // A repeat survey's earlier periods: their answers as columns of the plot table, by the plot as they are kept
    const repeat = await store.getRepeatSettings(projectId);
    const periods = repeat
      ? await Promise.all(repeat.earlier.map(async (p) => ({ label: p.label, byPlot: new Map((await store.listPeriodAnswers(projectId, p.label)).map((a) => [a.plotKey, a.answers])) })))
      : [];
    const model = withPeriodColumns(parsed.model, periods.map((p) => ({ label: p.label, answered: new Set([...p.byPlot.values()].flatMap((a) => Object.keys(a).filter((k) => a[k] !== ''))) })));
    const withEarlier = (summary: Record<string, string>, plot: string): Record<string, string> => {
      if (model === parsed.model) return summary;
      const out = { ...summary };
      for (const p of periods) for (const [k, v] of Object.entries(p.byPlot.get(plot) ?? {})) out[periodSummaryKey(p.label, k)] = v;
      return out;
    };

    // The expansion factors are the plots', from their answers (a plot's correction, else its first assessment): over the
    // whole project, whoever asks
    const { factors, firsts, mains } = await stateFactors(store, projectId, read, served, everyone ? { rows } : {});
    // Which row is each plot's answer, told to coordinators (the column the views start filtered on)
    const answers = everyone ? new Set([...firsts.values()].map((f) => answerId(f.recordKey, f.operator, f.correction === true))) : null;

    const records: AnalysisRecord[] = [];
    for (const r of rows) {
      if (r.deleted) continue;
      const { unit, round } = resolve(r);
      records.push({
        recordKey: r.recordKey,
        operator: r.operator,
        plot: unit,
        round: round.round,
        assessment: round.assessment,
        submitted: r.activelySaved,
        modifiedOn: r.modifiedOn,
        summary: withEarlier(r.summary, round.plot),
        answer: answers ? answers.has(answerId(r.recordKey, r.operator)) : null,
        reference: everyone ? unit !== null && context.reference.has(unit) : null,
      });
    }
    // The plots' corrections (coordinators): a row of their own, each its plot's answer
    if (everyone) {
      for (const c of (await loadCorrectedAnswers(store, projectId, context.reference)).values()) {
        const { round } = resolve({ recordKey: c.recordKey, operator: c.operator });
        records.push({
          recordKey: c.recordKey,
          operator: c.operator,
          plot: c.plot,
          round: round.round,
          assessment: 'correction',
          submitted: true,
          modifiedOn: c.correctedAt,
          summary: withEarlier(c.summary, round.plot),
          answer: answers!.has(answerId(c.recordKey, c.operator, true)),
          reference: context.reference.has(c.plot),
        });
      }
    }

    // A collector's own records are weighted as their first assessments: corrections are no records of theirs
    const tables = analysisTables(model, records, factors ? factorsByRecord(factors, everyone ? firsts : mains) : null, { hideRounds: !everyone });
    return {
      model,
      scope: everyone ? 'project' : 'own',
      areas: factors
        ? { source: factors.source, plots: factors.byPlot.size, unmatched: factors.unmatched, unknownColumns: factors.unknownColumns, noStratum: factors.noStratum }
        : null,
      tables,
    };
  }

  // The views a coordinator shares with the team: everyone in the project sees them, coordinators save and delete them
  app.get('/v1/projects/:pid/analysis/views', member, async (request: FastifyRequest, reply: FastifyReply) => {
    const views = await store.getAnalysisViews(request.membership!.projectId);
    // Who shared a view is told to coordinators: a collector sees no one else's name
    const named = request.membership!.role === 'admin';
    return reply.header('cache-control', 'no-store').send({ views: named ? views : views.map((v) => ({ ...v, savedBy: '' })) } satisfies SharedAnalysisViewsAnswer);
  });

  const coordinator = { preHandler: requireProjectMembership(store, 'admin') };
  app.put('/v1/projects/:pid/analysis/views', coordinator, async (request: FastifyRequest, reply: FastifyReply) => {
    const body = (request.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const table = typeof body.table === 'string' ? body.table : '';
    const language = typeof body.language === 'string' ? body.language : '';
    const config = body.config;
    if (!name || name.length > 80 || !table || table.length > 200 || !language || language.length > 10 || !config || typeof config !== 'object' || Array.isArray(config)) {
      return reply.code(400).send({ error: 'invalid_view', message: 'A view needs a name (at most 80 characters), its table, its language and its configuration.' });
    }
    if (Buffer.byteLength(JSON.stringify(config)) > MAX_VIEW_BYTES) return reply.code(413).send({ error: 'view_too_large', message: 'This view is too large to share.' });
    const projectId = request.membership!.projectId;
    const [views, served] = await Promise.all([store.getAnalysisViews(projectId), states.get(projectId, request.log)]);
    const others = views.filter((v) => !(v.name === name && v.table === table));
    if (others.length >= MAX_VIEWS) return reply.code(409).send({ error: 'too_many_views', message: `A project shares at most ${MAX_VIEWS} views: delete some first.` });
    const savedBy = served.members.find((m) => m.userId === request.userId)?.username ?? '';
    const view: SharedAnalysisView = { name, table, language, config: config as Record<string, unknown>, savedBy, savedAt: Date.now() };
    const next = [...others, view].sort((a, b) => a.name.localeCompare(b.name) || a.table.localeCompare(b.table));
    await store.setAnalysisViews(projectId, next);
    return reply.send({ views: next } satisfies SharedAnalysisViewsAnswer);
  });

  app.delete('/v1/projects/:pid/analysis/views', coordinator, async (request: FastifyRequest, reply: FastifyReply) => {
    const q = request.query as Record<string, unknown>;
    const name = typeof q.name === 'string' ? q.name : '';
    const table = typeof q.table === 'string' ? q.table : '';
    const projectId = request.membership!.projectId;
    const views = await store.getAnalysisViews(projectId);
    const next = views.filter((v) => !(v.name === name && v.table === table));
    if (next.length === views.length) return reply.code(404).send({ error: 'not_found' });
    await store.setAnalysisViews(projectId, next);
    return reply.send({ views: next } satisfies SharedAnalysisViewsAnswer);
  });

  // The reports of Data > Reports: views put together with words, drawn by the dashboard from the data of the day. For
  // coordinators: a collector's analysis has only their own plots, and a reviewer's no rows.
  app.get('/v1/projects/:pid/analysis/reports', coordinator, async (request: FastifyRequest, reply: FastifyReply) =>
    reply.header('cache-control', 'no-store').send({ reports: await store.getAnalysisReports(request.membership!.projectId) } satisfies AnalysisReportsAnswer),
  );

  /** Saves a new report, or (`rid`) another version of one. */
  const saveReport = async (request: FastifyRequest, reply: FastifyReply, rid: string | null) => {
    const input = reportInput(request.body);
    if (!input) {
      return reply.code(400).send({ error: 'invalid_report', message: `A report needs a title (at most 120 characters) and 1 to ${MAX_REPORT_SECTIONS} sections, each with a title and its view.` });
    }
    if (Buffer.byteLength(JSON.stringify(input)) > MAX_REPORT_BYTES) return reply.code(413).send({ error: 'report_too_large', message: 'This report is too large to save.' });
    const basedOn = (request.body as { basedOn?: unknown }).basedOn;
    const projectId = request.membership!.projectId;
    const savedBy = (await store.listMembers(projectId)).find((m) => m.userId === request.userId)?.username ?? '';
    const id = rid ?? randomUUID();
    let refused: { code: 404 | 409; body: { error: string; message?: string } } | null = null;
    const reports = await store.changeAnalysisReports(projectId, (all) => {
      const before = all.find((r) => r.id === id);
      if (rid && !before) refused = { code: 404, body: { error: 'not_found' } };
      else if (!rid && all.length >= MAX_REPORTS) refused = { code: 409, body: { error: 'too_many_reports', message: `A project has at most ${MAX_REPORTS} reports: delete some first.` } };
      else if (before && basedOn !== before.savedAt) refused = { code: 409, body: { error: 'report_changed', message: 'Someone else saved this report since you opened it.' } };
      if (refused) return null;
      // later than the version it replaces, whatever the clock says: it is what a later save is checked against
      const report: AnalysisReport = { id, ...input, savedBy, savedAt: Math.max(Date.now(), (before?.savedAt ?? 0) + 1) };
      return [...all.filter((r) => r.id !== id), report].sort((a, b) => a.title.localeCompare(b.title));
    });
    // assigned in the callback, which the compiler does not follow
    const no = refused as { code: number; body: object } | null;
    if (no) return reply.code(no.code).send(no.body);
    return reply.send({ id, reports } satisfies AnalysisReportSaved);
  };
  app.post('/v1/projects/:pid/analysis/reports', coordinator, (request: FastifyRequest, reply: FastifyReply) => saveReport(request, reply, null));
  app.put('/v1/projects/:pid/analysis/reports/:rid', coordinator, (request: FastifyRequest, reply: FastifyReply) => saveReport(request, reply, (request.params as { rid: string }).rid));

  app.delete('/v1/projects/:pid/analysis/reports/:rid', coordinator, async (request: FastifyRequest, reply: FastifyReply) => {
    const { rid } = request.params as { rid: string };
    let found = false;
    const reports = await store.changeAnalysisReports(request.membership!.projectId, (all) => {
      found = all.some((r) => r.id === rid);
      return found ? all.filter((r) => r.id !== rid) : null;
    });
    if (!found) return reply.code(404).send({ error: 'not_found' });
    return reply.send({ reports } satisfies AnalysisReportsAnswer);
  });
}

/**
 * The first assessment of each plot of the project, by plot unit: submitted, not deleted, not a check (training records
 * are kept apart, never listed). What the expansion factors and the uncertainty (routes/uncertainty.ts) are worked out from.
 */
export interface FirstAssessment {
  recordKey: string;
  operator: string;
  summary: Record<string, string>;
  /** It is the plot's correction (src/corrections.ts), not a record */
  correction?: boolean;
}
/**
 * `choices.taken`: the records a coordinator took for their plots (a decision "first" or "check": the export's final
 * "yes"), each its plot's answer instead of its first assessment; `choices.corrected` (loadPlotChoices): a plot's
 * correction, its answer before anything else. So everything worked out from these (the areas, the uncertainty, the
 * IPCC files, the export's weights) reads what the coordinators chose. Without choices: the first assessments.
 */
export function firstAssessments(
  rows: readonly RecordRow[],
  resolve: ReturnType<typeof recordResolver>,
  choices: { corrected?: ReadonlyMap<string, CorrectedAnswer>; taken?: (r: RecordRow) => boolean } = {},
): Map<string, FirstAssessment> {
  const firsts = new Map<string, FirstAssessment & { at: number }>();
  for (const r of rows) {
    if (r.deleted || !r.activelySaved) continue;
    const { unit, round } = resolve(r);
    if (unit === null || round.assessment !== 'main') continue;
    // several main assessments of a plot: the first submitted, whatever order the store lists them in
    const at = r.firstSubmittedOn ?? r.modifiedOn;
    const had = firsts.get(unit);
    if (had && (had.at < at || (had.at === at && recordId(had.recordKey, had.operator) <= recordId(r.recordKey, r.operator)))) continue;
    firsts.set(unit, { recordKey: r.recordKey, operator: r.operator, summary: r.summary, at });
  }
  if (choices.taken) {
    for (const r of rows) {
      if (r.deleted || !r.activelySaved || !choices.taken(r)) continue;
      const { unit } = resolve(r);
      if (unit !== null) firsts.set(unit, { recordKey: r.recordKey, operator: r.operator, summary: r.summary, at: r.firstSubmittedOn ?? r.modifiedOn });
    }
  }
  for (const c of (choices.corrected ?? new Map<string, CorrectedAnswer>()).values()) {
    firsts.set(c.plot, { recordKey: c.recordKey, operator: c.operator, summary: c.summary, correction: true, at: c.correctedAt });
  }
  return firsts;
}

/**
 * Each plot's answer as the coordinators chose it (PlotChoices): its correction, else the record a decision took ("first"
 * or "check"), else its first submitted assessment.
 */
export function plotAnswers(rows: readonly RecordRow[], context: Parameters<typeof recordResolver>[0], choices: PlotChoices): Map<string, FirstAssessment> {
  const resolve = recordResolver(context);
  if (choices.decided.size === 0 && choices.corrected.size === 0) return firstAssessments(rows, resolve);
  const finalOf = finalAnswers({ records: rows, ...context }, choices.decided, new Set(choices.corrected.keys()));
  return firstAssessments(rows, resolve, { corrected: choices.corrected, taken: (r) => finalOf(r) === 'yes' });
}

/**
 * The expansion factors of the plots: from the project's strata and areas set on the dashboard (src/areas.ts), else the
 * project file's areas file, else a total area typed before on another page (earlierTotalArea); null when there is none
 * of them. The analysis, the uncertainty, the IPCC files and a repeat survey's change areas all read them here.
 */
export async function projectFactors(
  store: Store,
  projectId: string,
  parsed: NonNullable<Parsed>,
  firsts: ReadonlyMap<string, FirstAssessment>,
  info: RoundInfo | null,
  files: PlotFiles = plotFilesOf(store, projectId),
): Promise<Factors | null> {
  const settings = await store.getAreaSettings(projectId);
  if (settings?.mode === 'total') return totalFactors(settings.area, firsts.keys());
  if (settings?.mode === 'strata') {
    const { values, unknownColumns } = await strataValues(files, parsed.model, info, settings.columns, firsts);
    return strataFactors(settings, values, { source: 'strata', unknownColumns });
  }
  if (parsed.regionAreas) return expansionFactors(parsed.regionAreas, new Map([...firsts].map(([unit, f]) => [unit, f.summary])), parsed.model);
  // The project file's areas_per_attribute.csv: its columns read as the dashboard's strata are, plot files included
  const file = parsed.attributeAreas ? strataOfFile(parsed.attributeAreas) : null;
  if (file) {
    const { values, unknownColumns } = await strataValues(files, parsed.model, info, file.areas.columns, firsts);
    return strataFactors(file.areas, values, { source: ATTRIBUTE_AREAS_CSV, unknownColumns, unmatched: file.unreadable });
  }
  const total = await earlierTotalArea(store, projectId);
  return total ? totalFactors(total, firsts.keys()) : null;
}

/** What stateFactors gives: projectFactors', the plots' first assessments without their answers, and the plots' values of `columns`. */
export interface StateFactors {
  factors: Factors | null;
  /** Each plot's answer: its correction where it has one, else its first submitted assessment */
  firsts: Map<string, Pick<FirstAssessment, 'recordKey' | 'operator' | 'correction'>>;
  /** Each plot's first submitted assessment, corrections left aside (a collector's own records are weighted by these) */
  mains: Map<string, Pick<FirstAssessment, 'recordKey' | 'operator'>>;
  /** Each first-assessed plot's values of the columns asked for, as strataValues gives them. */
  strata: Map<string, (string | undefined)[]>;
}
/** At most so many kept per project state (the analysis', the Areas page's saved columns, the uncertainty's, two summaries): each holds a few MB on a large project. */
const FACTORS_PER_STATE = 5;

/** The summary keys of some column names (any case): their plot questions' and the text Collect Earth sent of a plot file's column. */
export function summaryKeysOf(model: AnalysisModel, names: readonly string[]): string[] {
  const out = new Set<string>();
  for (const name of names) {
    for (const c of model.tables[0].columns) if (c.key && c.name.toLowerCase() === name.toLowerCase()) out.add(c.key);
    out.add(`collect_text_${name}`);
  }
  return [...out];
}

/** Every summary key projectFactors may read, whatever the areas come from (a few more than one source needs). */
export function factorKeys(parsed: NonNullable<Parsed>, settings: AreaSettings | null): string[] {
  const fileColumns = parsed.attributeAreas ? (strataOfFile(parsed.attributeAreas)?.areas.columns ?? []) : [];
  return summaryKeysOf(parsed.model, ['region', 'plot_file', ...(settings?.mode === 'strata' ? settings.columns : []), ...fileColumns]);
}

/**
 * projectFactors over the project's first assessments, worked out once per project state (its records, plot files and
 * members) and areas setting, and kept on the state (so as many and as long as the states are): reading every first
 * assessment's answers is hundreds of MB on a large project. `rows`: the project's records (firstSubmissions) when
 * the caller has read them anyway. A stale state (records changed since) is not kept to: worked out from the records now.
 */
export async function stateFactors(
  store: Store,
  projectId: string,
  parsed: NonNullable<Parsed>,
  served: ServedState,
  options: { rows?: readonly RecordRow[]; columns?: readonly string[] } = {},
): Promise<StateFactors> {
  const { state } = served;
  const columns = options.columns ?? [];
  // The coordinators' choices make the plots' answers (src/corrections.ts): a correction or a decision changes no record,
  // so they are part of what the factors are kept by
  const [settings, total, choices] = await Promise.all([
    store.getAreaSettings(projectId),
    earlierTotalArea(store, projectId),
    loadPlotChoices(store, projectId, state.context.reference),
  ]);
  const compute = async (): Promise<StateFactors> => {
    // only the answers the factors and the columns are read from: not every answer of every record
    const keys = [...new Set([...factorKeys(parsed, settings), ...summaryKeysOf(parsed.model, columns)])];
    const rows = options.rows ?? (await store.listRecordSummaries(projectId, { firstSubmissions: true, keys }));
    const { context } = state;
    const resolverInput = { info: context.info, units: context.units, copyHolders: context.copyHolders };
    const mains = firstAssessments(rows, recordResolver(resolverInput));
    const firsts = choices.corrected.size > 0 || choices.decided.size > 0 ? plotAnswers(rows, resolverInput, choices) : mains;
    const plotFiles = plotFilesOf(store, projectId);
    const factors = await projectFactors(store, projectId, parsed, firsts, context.info, plotFiles);
    const strata = columns.length > 0 ? (await strataValues(plotFiles, parsed.model, context.info, columns, firsts)).values : new Map<string, (string | undefined)[]>();
    const ids = (from: Map<string, FirstAssessment>) => new Map([...from].map(([unit, f]) => [unit, { recordKey: f.recordKey, operator: f.operator, correction: f.correction }]));
    return { factors, firsts: ids(firsts), mains: ids(mains), strata };
  };
  // A stale state keeps its factors too (as old as the rest of what it serves): with collectors syncing all day, a state
  // is stale most of the time, and working the factors out for each request read every first assessment each time.
  const key = JSON.stringify([settings, total, columns, choicesStamp(choices)]);
  const kept = (state.factors ??= new Map());
  const had = kept.get(key);
  // (the same survey: modelOf gives one object per project file)
  if (had && had.parsed === parsed) {
    remember(kept, key, had, FACTORS_PER_STATE);
    return had.value;
  }
  const value = compute();
  remember(kept, key, { parsed, value }, FACTORS_PER_STATE);
  value.catch(() => {
    if (kept.get(key)?.value === value) kept.delete(key);
  });
  return value;
}

/** Where the areas come from, in projectFactors' order: the dashboard's setting, a file, or a total typed before. */
export async function areasSource(store: Store, projectId: string, parsed: NonNullable<Parsed>): Promise<AreasSource | null> {
  const settings = await store.getAreaSettings(projectId);
  if (settings) return settings.mode;
  if (parsed.regionAreas) return REGION_AREAS_CSV;
  if (parsed.attributeAreas && strataOfFile(parsed.attributeAreas)) return ATTRIBUTE_AREAS_CSV;
  return (await earlierTotalArea(store, projectId)) ? 'total' : null;
}

/** The survey's plot question of a column's name (any case), or null: a column of the plot files only. */
export const questionOf = (model: AnalysisModel, name: string) =>
  model.tables[0].columns.find((c) => c.name === name) ?? model.tables[0].columns.find((c) => c.name.toLowerCase() === name.toLowerCase()) ?? null;

/**
 * Each first-assessed plot's values of the strata's columns: a question of the survey from its answers, any other
 * column from the plot's row in the plot files. `unknownColumns`: in neither.
 */
export async function strataValues(
  plotFiles: PlotFiles,
  model: AnalysisModel,
  info: RoundInfo | null,
  columns: readonly string[],
  firsts: ReadonlyMap<string, FirstAssessment>,
): Promise<{ values: Map<string, (string | undefined)[]>; unknownColumns: string[] }> {
  const keys = columns.map((c) => questionOf(model, c)?.key ?? null);
  const files = keys.some((k) => k === null) ? await plotFileValues(plotFiles, info, columns) : null;
  // A column no question of the survey: the plot file's, else what Collect Earth sent as text (an older project's way)
  const sent = columns.map((c) => `collect_text_${c}`);
  const valueOf = (unit: string, summary: Record<string, string>, i: number) =>
    keys[i] !== null ? summary[keys[i]!] : (files?.values.get(unit)?.[i] ?? summary[sent[i]]);
  const values = new Map([...firsts].map(([unit, first]) => [unit, columns.map((_, i) => valueOf(unit, first.summary, i))] as const));
  const unknownColumns = columns.filter((_, i) => keys[i] === null && !files?.found[i] && ![...firsts.values()].some((f) => sent[i] in f.summary));
  return { values, unknownColumns };
}

/** The project's plot files, fetched at most once however many times they are asked for (in one request). */
export type PlotFiles = () => Promise<NonNullable<Awaited<ReturnType<Store['getCsvFile']>>>[]>;
export function plotFilesOf(store: Store, projectId: string): PlotFiles {
  let read: ReturnType<PlotFiles> | null = null;
  return () =>
    (read ??= store.listCsvFiles(projectId).then(async (metas) => {
      const files = await Promise.all(metas.map((m) => store.getCsvFile(projectId, m.id)));
      return files.filter((f) => f !== null);
    }));
}

/**
 * The plots' values of some columns of the plot files (by header, any case), by plot unit (a plot in several files: its
 * first row). `found`: whether each column is in some file. `headers`: the files' other columns, for choosing.
 */
export async function plotFileValues(
  plotFiles: PlotFiles,
  info: RoundInfo | null,
  columns: readonly string[],
): Promise<{ values: Map<string, (string | undefined)[]>; found: boolean[]; headers: string[] }> {
  const keyCount = fileKeyCount(info);
  const values = new Map<string, (string | undefined)[]>();
  const found = columns.map(() => false);
  const headers = new Map<string, string>();
  for (const file of await plotFiles()) {
    const parsedFile = plotFileOf(file, keyCount);
    const header = parsedFile.header?.fields ?? [];
    // the keys and the place (latitude, longitude) make no strata
    header.forEach((h, i) => {
      const name = h.trim();
      if (i >= keyCount + 2 && name !== '' && !headers.has(name.toLowerCase())) headers.set(name.toLowerCase(), name);
    });
    const at = columns.map((c) => header.findIndex((h) => h.trim().toLowerCase() === c.toLowerCase()));
    at.forEach((i, n) => {
      if (i >= 0) found[n] = true;
    });
    if (at.every((i) => i < 0)) continue;
    for (const row of parsedFile.rows) if (!values.has(row.id)) values.set(row.id, at.map((i) => (i >= 0 ? row.fields[i] : undefined)));
  }
  return { values, found, headers: [...headers.values()] };
}

/** The factors by the record that counts for each plot (its first assessment): what analysisTables writes. */
export function factorsByRecord(factors: Factors, firsts: ReadonlyMap<string, Pick<FirstAssessment, 'recordKey' | 'operator' | 'correction'>>): Map<string, { factor: number; weight: number }> {
  const out = new Map<string, { factor: number; weight: number }>();
  for (const [unit, first] of firsts) {
    const f = factors.byPlot.get(unit);
    if (f) out.set(answerId(first.recordKey, first.operator, first.correction === true), f);
  }
  return out;
}

/** The model with no column that says where a plot is (src/positions.ts). */
function modelWithoutPositions(model: AnalysisModel): AnalysisModel {
  return { ...model, tables: model.tables.map((t) => ({ ...t, columns: t.columns.filter((c) => !c.key || !isPositionKey(c.key)) })) };
}
