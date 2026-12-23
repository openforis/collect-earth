import { DEFAULT_AI_MODEL, DEFAULT_AI_REGION } from '../config.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isUuid } from '../accountRules.js';
import { audit } from '../activity.js';
import { analysisStructure, MAX_REQUEST_CHARS } from '../ai/analysisViews.js';
import { checkAnswerOf, checkLimitBody } from '../ai/check.js';
import { aiAvailable } from '../ai/available.js';
import { AI_LANGUAGES, FOLLOW_UP_ACTIONS, type AiLanguage, type FollowUpAction } from '../ai/prompts.js';
import { FAILURE_MESSAGES, MAX_QUESTION_CHARS, questionWithRealNames, withRealNames, type AiReport, type StoredResult } from '../ai/run.js';
import type { AiRunService, RunRequest } from '../ai/service.js';
import type { Config } from '../config.js';
import { requirePlatformAdmin, requireProjectMembership } from '../plugins/projectAuth.js';
import type { Store } from '../store/store.js';
import type { AiRunRow, AiRunSummary, ServerSettings } from '../types.js';
import type { AnalysisModel } from '../analysis.js';
import type { AiRunAnswer, AiRunListed, AiRunsAnswer, AiRunStarted } from '../wire/ai.js';
import type { ProposedViewsAnswer, ReportDraft, ReportWish } from '../wire/analysis.js';
import type { ProjectAi } from '../wire/projectSettings.js';
import { areasSource, modelOf } from './analysis.js';

/** Runs listed by default, and at most. */
export const DEFAULT_LISTED_RUNS = 50;
export const MAX_LISTED_RUNS = 200;
/** Questions a report can be asked to be about, at most. */
const MAX_REPORT_QUESTIONS = 12;
/** Invisible and control characters taken out of a free question (as run.ts does). */
const INVISIBLE = /[\p{Cf}\u0000-\u0009\u000B-\u001F\u007F]/gu;

export const SESSION_REQUIRED = {
  error: 'user_session_required',
  reason: 'Sign in to the dashboard with your account to use the AI assistant.',
} as const;
export const UNAVAILABLE = {
  error: 'ai_unavailable',
  reason: 'The AI assistant is not available on this server. The server owner can set it up and switch it on.',
} as const;
export const NOT_ENABLED = {
  error: 'ai_not_enabled',
  reason: 'The AI assistant is switched off for this project. A coordinator can switch it on in the project settings.',
} as const;

const bad = (reason: string) => ({ error: 'bad_request', reason });

/** A run as listed: who, when, what, and its tokens; never a result, a question or tool arguments. */
function summaryOf(r: AiRunSummary): AiRunListed {
  return {
    id: r.id,
    kind: r.kind,
    status: r.status,
    startedAt: r.startedAt,
    finishedAt: r.finishedAt,
    startedBy: r.startedBy,
    inputTokens: r.inputTokens,
    outputTokens: r.outputTokens,
    tokens: r.inputTokens + r.outputTokens,
    parentRunId: r.parentRun,
    findingIndex: r.findingIndex,
    action: r.action,
    errorCode: r.errorCode,
  };
}

/** One run for the dashboard: its progress (the tools used so far), and its result with real names and plot ids. */
function runOf(r: AiRunRow): AiRunAnswer {
  return {
    ...summaryOf(r),
    // Stored with pseudonyms for the usernames in it: shown with the real names.
    question: r.question !== null && r.questionNames ? questionWithRealNames(r.question, r.questionNames) : r.question,
    progress: { tools: r.toolCalls.map((c) => c.name) },
    result: r.status === 'done' && r.result !== null ? withRealNames(r.result as StoredResult<NonNullable<AiRunAnswer['result']>>) : null,
    error: r.status === 'failed' ? { code: r.errorCode ?? 'server_error', message: r.error ?? '' } : null,
    refusal: r.status === 'refused' ? r.error : null,
  };
}

export interface AiRouteOptions {
  runs: AiRunService;
}

/**
 * The AI assistant's project routes (admin): its switch, and its runs. The switch is
 * off by default, and can only be switched on while the assistant is available on the
 * server (Agent Platform configured and switched on by the server owner); switching it off is
 * always allowed. Runs start with POST and run in the background; GET reads them. Both need a
 * person's session (403 user_session_required for a project token).
 */
export async function registerAiRoutes(app: FastifyInstance, store: Store, config: Config, options: AiRouteOptions): Promise<void> {
  const admin = { preHandler: requireProjectMembership(store, 'admin') };
  const { runs } = options;

  // Runs a crashed process left running are failed once they are past the time limit,
  // on every start, list or read of that project's runs (newer ones may belong to
  // another instance still running them). Nothing goes over every project at boot: a
  // stale row changes nothing until its project is used, and then it is failed first.
  app.addHook('onClose', async () => {
    await runs.close();
  });

  // Whether the assistant is on, and where what is sent is processed, for the coordinator deciding to switch it on (a
  // region of "global" is not one place: Google may process it in any of its regions). Both GET and PUT answer it.
  const aiState = (enabled: boolean, available: boolean): ProjectAi => ({
    enabled,
    available,
    where: available ? { provider: 'Google Gemini (Agent Platform)', model: config.aiModel ?? DEFAULT_AI_MODEL, region: config.aiVertexRegion ?? DEFAULT_AI_REGION } : null,
  });

  app.get('/v1/projects/:pid/ai', admin, async (request: FastifyRequest, reply: FastifyReply) => {
    const projectId = request.membership!.projectId;
    const [enabled, settings] = await Promise.all([store.isAiEnabled(projectId), store.getSettings()]);
    return reply.send(aiState(enabled, aiAvailable(config, settings)));
  });

  app.put('/v1/projects/:pid/ai', admin, async (request: FastifyRequest, reply: FastifyReply) => {
    const projectId = request.membership!.projectId;
    // A person decides, not a project token: the runs it allows are kept under who started them.
    if (!request.membership!.userId) {
      return reply.code(403).send({
        error: 'user_session_required',
        reason: 'Sign in to the dashboard with your account to switch the AI assistant on or off.',
      });
    }
    const enabled = ((request.body ?? {}) as { enabled?: unknown }).enabled;
    if (typeof enabled !== 'boolean') {
      return reply.code(400).send({ error: 'bad_request', reason: 'enabled must be true or false' });
    }
    const available = aiAvailable(config, await store.getSettings());
    if (enabled && !available) {
      return reply.code(409).send(UNAVAILABLE);
    }
    await store.setAiEnabled(projectId, enabled);
    await audit(store, request, 'settings.changed', { setting: 'ai', enabled });
    return reply.send(aiState(enabled, available));
  });

  // The connection check (src/ai/check.ts): one tiny call with no data, sent before the AI is switched on and from the
  // server settings' "Test the AI". The server owner's works while the AI is still off (that is when it is wanted) and
  // carries Google's own reason; a coordinator's needs it available and carries the code only.
  const checkAnswer = async (reply: FastifyReply, owner: boolean) => {
    const result = await runs.check();
    if ('limited' in result) {
      return reply.code(429).header('retry-after', String(result.retryAfter)).send(checkLimitBody(result.retryAfter));
    }
    return reply.send(checkAnswerOf(result, config, runs.model, owner));
  };

  app.post('/v1/admin/ai/check', { preHandler: requirePlatformAdmin(store) }, async (_request: FastifyRequest, reply: FastifyReply) => checkAnswer(reply, true));

  app.post('/v1/projects/:pid/ai/check', admin, async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.membership!.userId) {
      return reply.code(403).send(SESSION_REQUIRED);
    }
    if (!aiAvailable(config, await store.getSettings()) || !runs.hasClient) {
      return reply.code(409).send(UNAVAILABLE);
    }
    return checkAnswer(reply, false);
  });

  app.post('/v1/projects/:pid/ai/runs', admin, async (request: FastifyRequest, reply: FastifyReply) => {
    const { projectId, userId } = request.membership!;
    if (!userId) {
      return reply.code(403).send(SESSION_REQUIRED);
    }
    const [settings, enabled] = await Promise.all([store.getSettings(), store.isAiEnabled(projectId)]);
    if (!aiAvailable(config, settings) || !runs.hasClient) {
      return reply.code(409).send(UNAVAILABLE);
    }
    if (!enabled) {
      return reply.code(409).send(NOT_ENABLED);
    }
    const parsed = await runRequest(store, projectId, request.body);
    if ('status' in parsed) {
      return reply.code(parsed.status).send(parsed.body);
    }
    const started = await runs.start(projectId, userId, parsed, settings);
    if (started.ok) {
      return reply.code(202).send({ runId: started.runId } satisfies AiRunStarted);
    }
    if (started.limit === 'busy') {
      return reply.code(409).send({ error: 'busy', reason: 'The assistant is already working for this project. Wait until it has finished.' });
    }
    // A limit of 0 allows none at all: it never resets, so no resetsAt.
    if (started.limit === 'daily') {
      const which = parsed.kind === 'report' ? 'reports' : 'follow_ups';
      const none = (which === 'reports' ? settings.aiReportsPerDay : settings.aiFollowUpsPerDay) === 0;
      return reply.code(429).send({
        error: 'ai_daily_limit',
        limit: which,
        resetsAt: none ? null : started.resetsAt,
        reason: none
          ? which === 'reports'
            ? 'AI reports are not allowed on this server: the daily limit is 0.'
            : 'Follow-ups and questions to the AI assistant are not allowed on this server: the daily limit is 0.'
          : which === 'reports'
            ? 'This project has used all its AI reports for today.'
            : 'This project has used all its follow-ups and questions to the AI assistant for today.',
      });
    }
    const none = settings.aiMonthlyTokens === 0;
    return reply.code(429).send({
      error: 'ai_monthly_limit',
      resetsAt: none ? null : started.resetsAt,
      reason: none
        ? 'The AI assistant is not allowed on this server: its monthly limit is 0.'
        : 'This project has used all the AI assistant time it may use this month.',
    });
  });

  /** The server's settings when the project may ask the assistant now; else null, the refusal sent. */
  async function usableSettings(projectId: string, reply: FastifyReply): Promise<ServerSettings | null> {
    const [settings, enabled] = await Promise.all([store.getSettings(), store.isAiEnabled(projectId)]);
    if (!aiAvailable(config, settings) || !runs.hasClient) {
      await reply.code(409).send(UNAVAILABLE);
      return null;
    }
    if (!enabled) {
      await reply.code(409).send(NOT_ENABLED);
      return null;
    }
    return settings;
  }

  /** The model of the project's survey, and whether it has areas; else null, the refusal sent. */
  async function surveyToAnalyse(projectId: string, reply: FastifyReply): Promise<{ model: AnalysisModel; hasAreas: boolean } | null> {
    const cep = await store.getCep(projectId);
    if (!cep) {
      await reply.code(404).send({ error: 'no_project_file', reason: 'Upload the project file first: the views are worked out from its survey.' });
      return null;
    }
    const parsed = modelOf(cep);
    if (!parsed) {
      await reply.code(409).send({ error: 'survey_unreadable', reason: 'The survey of the project file cannot be read.' });
      return null;
    }
    return { model: parsed.model, hasAreas: (await areasSource(store, projectId, parsed)) !== null };
  }

  // Views for the analysis page, proposed from the survey's structure (src/ai/analysisViews.ts): the model is sent the
  // questions, their labels and code lists, never a plot, an answer or a person. Waited for (one call, no tools), and
  // counted as a run of its own kind against the project's limits. With `request` (what the coordinator typed), the view
  // that answers it (at most 3); the request is never written to a log or an error.
  app.post('/v1/projects/:pid/analysis/proposals', admin, async (request: FastifyRequest, reply: FastifyReply) => {
    const { projectId, userId } = request.membership!;
    if (!userId) {
      return reply.code(403).send(SESSION_REQUIRED);
    }
    const settings = await usableSettings(projectId, reply);
    if (!settings) return reply;
    const body = (request.body ?? {}) as { table?: unknown; language?: unknown; request?: unknown };
    const table = body.table === undefined ? 'plot' : body.table;
    const language = body.language === undefined ? 'en' : body.language;
    if (typeof table !== 'string' || !AI_LANGUAGES.includes(language as AiLanguage)) {
      return reply.code(400).send(bad(`table must be a table's name, language one of ${AI_LANGUAGES.join(', ')}`));
    }
    const wish = typeof body.request === 'string' ? body.request.replace(INVISIBLE, '').trim() : '';
    if (body.request !== undefined && (wish === '' || wish.length > MAX_REQUEST_CHARS)) {
      return reply.code(400).send(bad(`request must have 1 to ${MAX_REQUEST_CHARS} characters`));
    }
    const survey = await surveyToAnalyse(projectId, reply);
    if (!survey) return reply;
    const structure = analysisStructure(survey.model, table, language as string, survey.hasAreas);
    if (!structure) {
      return reply.code(400).send(bad('the survey has no such table'));
    }
    await runs.failStale(projectId);
    const out = await runs.proposeViews(projectId, userId, structure, language as AiLanguage, settings, wish || undefined);
    if (out.ok) {
      return reply.header('cache-control', 'no-store').send({ views: out.views } satisfies ProposedViewsAnswer);
    }
    return sendOneCallRefusal(reply, out, settings);
  });

  // A report outlined for the wizard of Data > Reports (src/ai/analysisReports.ts): as the views, from the survey's
  // structure only, one call waited for and counted as they are. Nothing is saved: the coordinator checks it first.
  app.post('/v1/projects/:pid/analysis/reports/draft', admin, async (request: FastifyRequest, reply: FastifyReply) => {
    const { projectId, userId } = request.membership!;
    if (!userId) {
      return reply.code(403).send(SESSION_REQUIRED);
    }
    const settings = await usableSettings(projectId, reply);
    if (!settings) return reply;
    const wish = reportWish(request.body);
    if (typeof wish === 'string') {
      return reply.code(400).send(bad(wish));
    }
    const survey = await surveyToAnalyse(projectId, reply);
    if (!survey) return reply;
    const structures = survey.model.tables
      .map((x) => analysisStructure(survey.model, x.name, wish.language, survey.hasAreas))
      .filter((x) => x !== null)
      .sort((a, b) => Number(b.table === 'plot') - Number(a.table === 'plot'));
    const known = new Set(structures[0]?.columns.map((c) => c.id));
    if (wish.questions.some((q) => !known.has(q))) {
      return reply.code(400).send(bad('questions must be names of questions of the plots'));
    }
    await runs.failStale(projectId);
    const out = await runs.draftReport(projectId, userId, wish, structures, settings);
    if (!out.ok) return sendOneCallRefusal(reply, out, settings);
    if (!out.draft) return reply.code(502).send({ error: 'ai_failed', code: 'invalid_answer', reason: FAILURE_MESSAGES.invalid_answer });
    return reply.header('cache-control', 'no-store').send(out.draft satisfies ReportDraft);
  });

  // Reading the runs needs a person too, as starting them: a project token is no one, and
  // the results name the project's people.
  app.get('/v1/projects/:pid/ai/runs', admin, async (request: FastifyRequest, reply: FastifyReply) => {
    const { projectId, userId } = request.membership!;
    if (!userId) {
      return reply.code(403).send(SESSION_REQUIRED);
    }
    const raw = (request.query as { limit?: string }).limit;
    const limit = raw === undefined ? DEFAULT_LISTED_RUNS : Number(raw);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LISTED_RUNS) {
      return reply.code(400).send(bad(`limit must be a whole number from 1 to ${MAX_LISTED_RUNS}`));
    }
    await runs.failStale(projectId);
    // The views proposed for the analysis page are runs too (they count against the limits), but no part of the AI tab
    return reply.send({ runs: (await store.listAiRuns(projectId, limit, { exceptViews: true })).map(summaryOf) } satisfies AiRunsAnswer);
  });

  app.get('/v1/projects/:pid/ai/runs/:id', admin, async (request: FastifyRequest, reply: FastifyReply) => {
    const { projectId, userId } = request.membership!;
    if (!userId) {
      return reply.code(403).send(SESSION_REQUIRED);
    }
    const id = (request.params as { id: string }).id;
    if (!isUuid(id)) {
      return reply.code(404).send({ error: 'not_found' });
    }
    await runs.failStale(projectId);
    const run = await store.getAiRun(projectId, id);
    if (!run) {
      return reply.code(404).send({ error: 'not_found' });
    }
    return reply.send(runOf(run));
  });
}

const isOneOf = <T extends string>(all: readonly T[], v: unknown): v is T => (all as readonly unknown[]).includes(v);

/** The body of POST …/analysis/reports/draft, or what is wrong with it. */
function reportWish(body: unknown): ReportWish | string {
  const b = (body ?? {}) as Record<string, unknown>;
  const { topic, readers, length, language = 'en', questions = [] } = b;
  if (!isOneOf(['results', 'change', 'work', 'other'] as const, topic)) return 'topic must be results, change, work or other';
  if (!isOneOf(['technical', 'managers', 'public'] as const, readers)) return 'readers must be technical, managers or public';
  if (!isOneOf(['short', 'medium', 'long'] as const, length)) return 'length must be short, medium or long';
  if (!isOneOf(AI_LANGUAGES, language)) return `language must be one of ${AI_LANGUAGES.join(', ')}`;
  if (!Array.isArray(questions) || questions.length > MAX_REPORT_QUESTIONS || !questions.every((q) => typeof q === 'string')) return `questions must be at most ${MAX_REPORT_QUESTIONS} names`;
  const request = typeof b.request === 'string' ? b.request.replace(INVISIBLE, '').trim() : '';
  if (request.length > MAX_REQUEST_CHARS || (topic === 'other' && !request)) return `request must have at most ${MAX_REQUEST_CHARS} characters, and at least one for the topic other`;
  return { topic, readers, length, language, questions: questions as string[], ...(request ? { request } : {}) };
}

type Refused = { status: 400 | 404; body: { error: string; reason: string } };

/** The body of POST /ai/runs as a RunRequest, its parent report loaded; or why it is refused. */
async function runRequest(store: Store, projectId: string, body: unknown): Promise<RunRequest | Refused> {
  const b = (body ?? {}) as Record<string, unknown>;
  const language = b.language === undefined ? 'en' : b.language;
  if (!AI_LANGUAGES.includes(language as AiLanguage)) {
    return { status: 400, body: bad(`language must be one of ${AI_LANGUAGES.join(', ')}`) };
  }
  const lang = language as AiLanguage;
  if (b.kind === 'report') {
    return { kind: 'report', language: lang };
  }
  if (b.kind !== 'follow_up' && b.kind !== 'question') {
    return { status: 400, body: bad('kind must be report, follow_up or question') };
  }
  const parentRun = b.parentRunId;
  if (typeof parentRun !== 'string') {
    return { status: 400, body: bad('parentRunId must be the id of a report') };
  }
  const row = isUuid(parentRun) ? await store.getAiRun(projectId, parentRun) : null;
  if (!row || row.kind !== 'report' || row.status !== 'done' || row.result === null) {
    return { status: 404, body: { error: 'not_found', reason: 'This project has no finished AI report with that id.' } };
  }
  const parent = row.result as StoredResult<AiReport>;
  if (b.kind === 'follow_up') {
    const findingIndex = b.findingIndex;
    if (typeof findingIndex !== 'number' || !Number.isInteger(findingIndex) || findingIndex < 0 || findingIndex >= parent.result.findings.length) {
      return { status: 400, body: bad('findingIndex must be the number of a finding of the report (from 0)') };
    }
    if (!FOLLOW_UP_ACTIONS.includes(b.action as FollowUpAction)) {
      return { status: 400, body: bad(`action must be one of ${FOLLOW_UP_ACTIONS.join(', ')}`) };
    }
    return { kind: 'follow_up', language: lang, parentRun, parent, findingIndex, action: b.action as FollowUpAction };
  }
  const question = typeof b.question === 'string' ? b.question.replace(INVISIBLE, '').trim() : '';
  if (question === '' || question.length > MAX_QUESTION_CHARS) {
    return { status: 400, body: bad(`question must have 1 to ${MAX_QUESTION_CHARS} characters`) };
  }
  return { kind: 'question', language: lang, parentRun, parent, question };
}

/**
 * Why a one-call use of the assistant (the analysis views, the survey designer's help) gave no answer: the model failed
 * (502), another run is working (409), or a limit is reached (429).
 */
export function sendOneCallRefusal(
  reply: FastifyReply,
  out: { failed: keyof typeof FAILURE_MESSAGES; status?: number } | { limit: 'busy' } | { limit: 'daily' | 'monthly'; resetsAt: number },
  settings: { aiFollowUpsPerDay: number; aiMonthlyTokens: number },
): FastifyReply {
  if ('failed' in out) {
    return reply.code(502).send({ error: 'ai_failed', code: out.failed, reason: FAILURE_MESSAGES[out.failed], ...(out.status !== undefined ? { modelStatus: out.status } : {}) });
  }
  if (out.limit === 'busy') {
    return reply.code(409).send({ error: 'busy', reason: 'The assistant is already working for this project. Wait until it has finished.' });
  }
  if (out.limit === 'daily') {
    const none = settings.aiFollowUpsPerDay === 0;
    return reply.code(429).send({
      error: 'ai_daily_limit',
      limit: 'follow_ups',
      resetsAt: none ? null : out.resetsAt,
      reason: none
        ? 'Follow-ups and questions to the AI assistant are not allowed on this server: the daily limit is 0.'
        : 'This project has used all its follow-ups and questions to the AI assistant for today.',
    });
  }
  const none = settings.aiMonthlyTokens === 0;
  return reply.code(429).send({
    error: 'ai_monthly_limit',
    resetsAt: none ? null : out.resetsAt,
    reason: none ? 'The AI assistant is not allowed on this server: its monthly limit is 0.' : 'This project has used all the AI assistant time it may use this month.',
  });
}
