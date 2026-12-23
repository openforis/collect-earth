// The AI assistant's runs on the server (Task 15): a run is started by a request, checked
// against the limits and stored as running under a lock, then runs in the background in
// this process. It loads the project's data (one project, through the store's RLS), runs
// src/ai/run.ts, writes its progress (tool calls, tokens) as it goes and its end: the
// pseudonymous result with its mappings, a failure code, or a refusal.
import { loadPlotContext, WorkerBusyError, WorkerRestartedError, type Log, type QualityService } from '../qualityService.js';
import { recordsOfPlot } from '../quality.js';
import { surveyHealth } from '../surveyHealth.js';
import type { Store } from '../store/store.js';
import { AI_INTERRUPTED, type AiRunWindow, type AiToolCall, type RecordRow, type ServerSettings } from '../types.js';
import { checkModel, type CheckResult } from './check.js';
import { AiError, type AiClient, type AiResponse } from './client.js';
import { reportSystem, reportTurn, REPORT_DRAFT_SCHEMA, validateReportDraft } from './analysisReports.js';
import { MAX_ANSWERS, MAX_PROPOSALS, validateProposals, viewsSystem, viewsTurn, VIEWS_SCHEMA, type AnalysisStructure, type ProposedView } from './analysisViews.js';
import type { AiLanguage, FollowUpAction } from './prompts.js';
import type { ReportDraft, ReportWish } from '../wire/analysis.js';
import {
  FAILURE_MESSAGES,
  questionWithPseudonyms,
  withRealNames,
  runFollowUp,
  runQuestion,
  runReport,
  type AiAnswer,
  type AiReport,
  type AiRunContext,
  type AiRunLimits,
  type RunOutcome,
  type RunProgress,
  type StoredResult,
  callFailureCode,
} from './run.js';

/** A run still running this long after it started is taken for dead (crashed, or cut off) and failed as `interrupted`. */
export const RUN_STALE_MS = 10 * 60_000;
/**
 * A run's own time limit: no call to the model starts after it, and none may last past
 * it, so a live run is always younger than RUN_STALE_MS (the tools and the store take
 * the rest).
 */
export const RUN_DEADLINE_MS = 9 * 60_000;
/** While the quality figures' worker is busy with other projects, the run waits and tries again. */
export const CONTEXT_RETRY_MS = 5_000;
const DEFAULT_CALL_TIMEOUT_MS = 60_000;
const DAY_MS = 24 * 60 * 60_000;

/** The UTC day and month of a time, and when the next ones begin (the limits' windows). */
export function limitWindows(now: number): { dayStart: number; nextDay: number; monthStart: number; nextMonth: number } {
  const d = new Date(now);
  const dayStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return {
    dayStart,
    nextDay: dayStart + DAY_MS,
    monthStart: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1),
    nextMonth: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1),
  };
}

/** What a run is asked to do, once the route has checked it (the parent is a done report of the project). */
export type RunRequest =
  | { kind: 'report'; language: AiLanguage }
  | { kind: 'follow_up'; language: AiLanguage; parentRun: string; parent: StoredResult<AiReport>; findingIndex: number; action: FollowUpAction }
  | { kind: 'question'; language: AiLanguage; parentRun: string; parent: StoredResult<AiReport>; question: string };

/** How long proposing views may take: one call to the model, no tools. */
export const PROPOSALS_TIMEOUT_MS = 90_000;
/** A designer's help call that ran out of output tokens is asked once more with this many times as many, up to the most */
export const HELP_RETRY_TOKENS_FACTOR = 4;
export const HELP_MAX_OUTPUT_TOKENS = 16_384;
const PROPOSALS_OUTPUT_TOKENS = 6144;

/** How a call to the model failed (run.ts callFailureCode) */
type CallFailure = ReturnType<typeof callFailureCode>;

export type ProposalsResult =
  | { ok: true; views: ProposedView[] }
  | { ok: false; limit: 'busy' }
  | { ok: false; limit: 'daily' | 'monthly'; resetsAt: number }
  | { ok: false; failed: 'blocked' | 'invalid_answer' | CallFailure };

/** The survey designer's help: the model's JSON answer, or why there is none */
export type HelpCallResult =
  | { ok: true; json: unknown }
  | { ok: false; limit: 'busy' }
  | { ok: false; limit: 'daily' | 'monthly'; resetsAt: number }
  | { ok: false; failed: 'blocked' | 'invalid_answer' | CallFailure; status?: number };

/**
 * A whole survey reviewed (src/ai/surveyReview.ts): its calls so many at a time (the IPCC template's 16 parts and its
 * summary in one round), all within this long. 4 minutes: the review goes on in the background, no request waits for
 * it (170 s while one did); with several reviews at once a part of the IPCC template took more than 170 s.
 */
export const REVIEW_TIMEOUT_MS = 240_000;
export const REVIEW_CONCURRENCY = 18;

/** A review's answer, built from the parts' JSON (null for a part that failed); or why there is none */
/** Why one call of a survey review got no answer: the server's code, the model's status, why it stopped */
export interface ReviewCallFailure {
  failed: 'blocked' | 'invalid_answer' | CallFailure | 'interrupted';
  status?: number;
  stopped?: string;
}

/** One call of a survey review, ended: its JSON (null: none), or why not, and the tokens it used */
export interface ReviewCallOutcome {
  json: unknown | null;
  failure: ReviewCallFailure | null;
  inputTokens: number;
  outputTokens: number;
}

/** One call of the designer's help or review: its system prompt, its one turn, the answer's schema */
export interface HelpCall {
  system: string;
  turn: string;
  schema: object;
  maxOutputTokens: number;
  /**
   * When the model refuses the schema itself (HTTP 400), ask once more without it: the system prompt says the JSON
   * wanted, and the caller checks the answer as it checks any (the AI review's calls)
   */
  withoutSchemaIfRefused?: boolean;
  /** How long the call may take, when longer than the help's (PROPOSALS_TIMEOUT_MS) */
  timeoutMs?: number;
  /**
   * An answer cut off for want of output tokens: the JSON to keep from what was written (null: nothing whole), instead
   * of asking again with more tokens. A model that keeps writing (the same findings again and again) runs out of tokens,
   * and asked again it runs out of time: two of Demo 2's three review parts ended so, at the deadline.
   */
  salvage?: (text: string) => unknown;
  /** How much the model may think (default medium) */
  thinking?: 'low' | 'medium';
}

/** What one call answered: its JSON, or why not; the tokens it used, and why the model stopped (for the log) */
type JsonOutcome = { json: unknown; failed: null; inputTokens: number; outputTokens: number; stopped: null } | { json: null; failed: 'blocked' | 'invalid_answer' | CallFailure; inputTokens: number; outputTokens: number; stopped: string | null; status?: number };

export type StartResult =
  | { ok: true; runId: string }
  | { ok: false; limit: 'busy' }
  | { ok: false; limit: 'daily' | 'monthly'; resetsAt: number };

export interface AiRunServiceOptions {
  /** Null when the assistant is not set up (no run can start). */
  client: AiClient | null;
  /** Stored with each run. */
  model: string;
  /** The clock of the limits and of the stored times; Date.now by default. */
  now?: () => number;
  limits?: Partial<AiRunLimits>;
  /** For tests: a shorter RUN_DEADLINE_MS. */
  deadlineMs?: number;
  /** For tests: a shorter CONTEXT_RETRY_MS. */
  contextRetryMs?: number;
}

/**
 * A client whose calls never start after `deadline` (real time) nor last past it: at the
 * deadline the call's signal is aborted, which cancels its HTTP request, and the run
 * goes on at once without waiting for it.
 */
export function withDeadline(client: AiClient, deadline: number): AiClient {
  return {
    async generate(req): Promise<AiResponse> {
      const left = deadline - Date.now();
      if (left < 1000) {
        throw new AiError('The run reached its time limit.', { timeout: true });
      }
      const timeoutMs = Math.min(req.timeoutMs ?? DEFAULT_CALL_TIMEOUT_MS, left);
      const controller = new AbortController();
      const signal = req.signal ? AbortSignal.any([req.signal, controller.signal]) : controller.signal;
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new AiError('The run reached its time limit.', { timeout: true }));
        }, left);
      });
      try {
        return await Promise.race([client.generate({ ...req, timeoutMs, signal }), late]);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/** Connection checks a minute, on the whole server: enough to try again, too few to run up a bill. */
export const CHECKS_PER_MINUTE = 10;

export class AiRunService {
  /** Runs this process is running: what close() fails as interrupted. */
  private readonly inFlight = new Map<string, { projectId: string; done: Promise<void> }>();
  private readonly now: () => number;

  constructor(
    private readonly store: Store,
    private readonly quality: QualityService,
    private readonly log: Log & { info(obj: unknown, msg?: string): void },
    private readonly options: AiRunServiceOptions,
  ) {
    this.now = options.now ?? Date.now;
  }

  get hasClient(): boolean {
    return this.options.client !== null;
  }

  /** The model's name, as the runs store it. */
  get model(): string {
    return this.options.model;
  }

  /** When the last checks started: at most CHECKS_PER_MINUTE in a minute, on the whole server. */
  private readonly checkTimes: number[] = [];

  /**
   * The connection check (src/ai/check.ts): one tiny call, not a run. `limited` when CHECKS_PER_MINUTE were sent in
   * the last minute, with when to try again (`retryAfter`, in seconds).
   */
  async check(): Promise<CheckResult | { limited: true; retryAfter: number }> {
    const now = this.now();
    while (this.checkTimes.length > 0 && this.checkTimes[0]! <= now - 60_000) this.checkTimes.shift();
    if (this.checkTimes.length >= CHECKS_PER_MINUTE) {
      return { limited: true, retryAfter: Math.max(1, Math.ceil((this.checkTimes[0]! + 60_000 - now) / 1000)) };
    }
    this.checkTimes.push(now);
    const result = await checkModel(this.options.client, this.now);
    if (result.ok) this.log.info({ ms: result.ms }, 'ai: the connection check answered');
    else this.log.warn({ code: result.code, reason: result.message, ms: result.ms }, 'ai: the connection check failed');
    return result;
  }

  /** The window a new run is checked against now, with these settings. */
  window(settings: ServerSettings): AiRunWindow & { nextDay: number; nextMonth: number } {
    const now = this.now();
    const w = limitWindows(now);
    return {
      now,
      staleBefore: now - RUN_STALE_MS,
      dayStart: w.dayStart,
      monthStart: w.monthStart,
      nextDay: w.nextDay,
      nextMonth: w.nextMonth,
      reportsPerDay: settings.aiReportsPerDay,
      followUpsPerDay: settings.aiFollowUpsPerDay,
      monthlyTokens: settings.aiMonthlyTokens,
    };
  }

  /** Checks the limits and stores the run; it then runs in the background. */
  async start(projectId: string, userId: string, req: RunRequest, settings: ServerSettings): Promise<StartResult> {
    const client = this.options.client;
    if (!client) {
      throw new Error('the AI assistant is not set up');
    }
    const w = this.window(settings);
    if (req.kind === 'question') {
      // The usernames in a free question become pseudonyms before it is stored or sent;
      // the run keeps those pseudonyms (as its parent's), so its answer maps back the same way.
      const members = (await this.store.listMembers(projectId)).map((m) => m.username);
      const named = questionWithPseudonyms(req.question, members, req.parent.pseudonyms);
      req = { ...req, question: named.question, parent: { ...req.parent, pseudonyms: named.names } };
    }
    const started = await this.store.startAiRun(
      projectId,
      {
        kind: req.kind,
        startedBy: userId,
        model: this.options.model,
        parentRun: req.kind === 'report' ? null : req.parentRun,
        findingIndex: req.kind === 'follow_up' ? req.findingIndex : null,
        action: req.kind === 'follow_up' ? req.action : null,
        question: req.kind === 'question' ? req.question : null,
        questionNames: req.kind === 'question' ? req.parent.pseudonyms : null,
      },
      w,
    );
    if (!started.ok) {
      if (started.limit === 'busy') return { ok: false, limit: 'busy' };
      return { ok: false, limit: started.limit, resetsAt: started.limit === 'daily' ? w.nextDay : w.nextMonth };
    }
    const runId = started.run.id;
    const done = new Promise<void>((resolve) => {
      setImmediate(() => {
        this.execute(projectId, runId, req, client)
          .catch((err: unknown) => this.log.error({ err, projectId, runId }, 'ai: the run could not be ended'))
          .finally(() => {
            this.inFlight.delete(runId);
            resolve();
          });
      });
    });
    this.inFlight.set(runId, { projectId, done });
    return { ok: true, runId };
  }

  /**
   * Views of the analysis page proposed from the survey's structure (never its data): one call to the model, waited
   * for, stored as a run of kind `views` so it counts against the project's limits as the other runs do (one run at a
   * time, the day's follow-ups and questions, the month's tokens). `request`: the coordinator's words (cleaned by the
   * route), whose view is asked for; sent with the project's usernames replaced by pseudonyms, as a free question is,
   * and never logged.
   */
  async proposeViews(projectId: string, userId: string, structure: AnalysisStructure, language: AiLanguage, settings: ServerSettings, request?: string): Promise<ProposalsResult> {
    const client = this.options.client;
    if (!client) {
      throw new Error('the AI assistant is not set up');
    }
    const named = request ? questionWithPseudonyms(request, (await this.store.listMembers(projectId)).map((m) => m.username), {}) : null;
    const w = this.window(settings);
    const started = await this.store.startAiRun(projectId, { kind: 'views', startedBy: userId, model: this.options.model }, w);
    if (!started.ok) {
      if (started.limit === 'busy') return { ok: false, limit: 'busy' };
      return { ok: false, limit: started.limit, resetsAt: started.limit === 'daily' ? w.nextDay : w.nextMonth };
    }
    const runId = started.run.id;
    let used = { inputTokens: 0, outputTokens: 0 };
    let outcome: { ok: true; views: ProposedView[] } | { ok: false; failed: 'blocked' | 'invalid_answer' | CallFailure };
    let stopped: string | null = null;
    try {
      const timed = withDeadline(client, Date.now() + PROPOSALS_TIMEOUT_MS);
      const ask = (maxOutputTokens: number) =>
        timed.generate({
          system: viewsSystem(language, !!named),
          turns: [{ role: 'user', text: viewsTurn(structure, named?.question) }],
          responseSchema: VIEWS_SCHEMA,
          maxOutputTokens,
          thinking: 'medium',
          timeoutMs: PROPOSALS_TIMEOUT_MS - 5_000,
        });
      let res = await ask(PROPOSALS_OUTPUT_TOKENS);
      used = { inputTokens: res.inputTokens, outputTokens: res.outputTokens };
      // As the designer's help: once more with room for the thinking and the answer
      if (res.blocked && res.blockReason === 'MAX_TOKENS') {
        res = await ask(Math.min(PROPOSALS_OUTPUT_TOKENS * HELP_RETRY_TOKENS_FACTOR, HELP_MAX_OUTPUT_TOKENS));
        used = { inputTokens: used.inputTokens + res.inputTokens, outputTokens: used.outputTokens + res.outputTokens };
      }
      if (res.blocked || res.text === null) {
        stopped = res.blockReason ?? 'no text';
        this.log.warn({ projectId, runId, blockReason: stopped }, 'ai: proposing analysis views got no usable answer');
        outcome = { ok: false, failed: 'blocked' };
      } else {
        let json: unknown = null;
        try {
          json = JSON.parse(res.text);
        } catch {
          json = null;
        }
        outcome = json === null ? { ok: false, failed: 'invalid_answer' } : { ok: true, views: validateProposals(json, structure, named ? MAX_ANSWERS : MAX_PROPOSALS) };
      }
    } catch (err) {
      this.log.warn({ err, projectId, runId }, 'ai: proposing analysis views failed');
      outcome = { ok: false, failed: callFailureCode(err) };
    }
    const finishedAt = this.now();
    const end = { ...used, toolCalls: [], finishedAt };
    // Stored as the other runs' results are ({ result, pseudonyms, plots }): it names no one and no plot
    await (outcome.ok
      ? this.store.finishAiRun(projectId, runId, { ...end, status: 'done', result: { result: { views: outcome.views }, pseudonyms: named?.names ?? {}, plots: {} }, error: null, errorCode: null })
      : this.store.finishAiRun(projectId, runId, {
          ...end,
          status: 'failed',
          result: null,
          error: stopped ? `${FAILURE_MESSAGES[outcome.failed]} (${stopped})` : FAILURE_MESSAGES[outcome.failed],
          errorCode: outcome.failed,
        }));
    // a pseudonym the model wrote back (a collector's plots: a `matches` on the collector) is the username again
    return outcome.ok && named ? { ok: true, views: withRealNames({ result: outcome.views, pseudonyms: named.names, plots: {} }) } : outcome;
  }

  /**
   * A report outlined from the survey's structure (src/ai/analysisReports.ts), as the views are proposed: a run of the
   * kind `views`, the coordinator's words sent with the usernames replaced. Null: the answer had no section to use.
   */
  async draftReport(projectId: string, userId: string, wish: ReportWish, structures: readonly AnalysisStructure[], settings: ServerSettings): Promise<Exclude<HelpCallResult, { ok: true }> | { ok: true; draft: ReportDraft | null }> {
    const named = questionWithPseudonyms(wish.request ?? '', wish.request ? (await this.store.listMembers(projectId)).map((m) => m.username) : [], {});
    const call: HelpCall = {
      system: reportSystem(wish),
      turn: reportTurn(structures, wish, named.question),
      schema: REPORT_DRAFT_SCHEMA,
      maxOutputTokens: PROPOSALS_OUTPUT_TOKENS,
    };
    const out = await this.surveyHelp(projectId, userId, call, settings, { kind: 'views', pseudonyms: named.names, what: 'outlining a report' });
    if (!out.ok) return out;
    const draft = validateReportDraft(out.json, structures, wish.length);
    return { ok: true, draft: draft && withRealNames({ result: draft, pseudonyms: named.names, plots: {} }) };
  }

  /**
   * One call for the survey designer's help (src/ai/surveyHelp.ts): a run of the kind "survey", counted against the
   * project's limits as the analysis views are; its JSON answer, which the caller checks. `as`: a report's outline,
   * which is a run of the views' kind.
   */
  async surveyHelp(
    projectId: string,
    userId: string,
    call: HelpCall,
    settings: ServerSettings,
    as: { kind: 'survey' | 'views'; pseudonyms: Record<string, string>; what: string } = { kind: 'survey', pseudonyms: {}, what: "the survey designer's help" },
  ): Promise<HelpCallResult> {
    const client = this.options.client;
    if (!client) {
      throw new Error('the AI assistant is not set up');
    }
    const w = this.window(settings);
    const started = await this.store.startAiRun(projectId, { kind: as.kind, startedBy: userId, model: this.options.model }, w);
    if (!started.ok) {
      if (started.limit === 'busy') return { ok: false, limit: 'busy' };
      return { ok: false, limit: started.limit, resetsAt: started.limit === 'daily' ? w.nextDay : w.nextMonth };
    }
    const runId = started.run.id;
    const asked = await this.askJson(client, call, Date.now() + (call.timeoutMs ?? PROPOSALS_TIMEOUT_MS), { projectId, runId, what: as.what });
    const used = { inputTokens: asked.inputTokens, outputTokens: asked.outputTokens };
    const stopped = asked.stopped;
    const outcome: HelpCallResult = asked.failed === null ? { ok: true, json: asked.json } : { ok: false, failed: asked.failed, ...(asked.status !== undefined ? { status: asked.status } : {}) };
    const end = { ...used, toolCalls: [], finishedAt: this.now() };
    // The answer is about the survey's structure: it names no one and no plot
    await (outcome.ok
      ? this.store.finishAiRun(projectId, runId, { ...end, status: 'done', result: { result: outcome.json, pseudonyms: as.pseudonyms, plots: {} }, error: null, errorCode: null })
      : 'failed' in outcome
        ? this.store.finishAiRun(projectId, runId, {
            ...end,
            status: 'failed',
            result: null,
            error: stopped ? `${FAILURE_MESSAGES[outcome.failed]} (${stopped})` : FAILURE_MESSAGES[outcome.failed],
            errorCode: outcome.failed,
          })
        : Promise.resolve());
    return outcome;
  }

  /**
   * One call for its JSON answer, before `deadline`: once more with four times the output tokens (up to the most) when
   * the model's thinking used them all before the answer, as it can on a large survey.
   */
  private async askJson(client: AiClient, call: HelpCall, deadline: number, at: { projectId: string; runId: string; what: string }): Promise<JsonOutcome> {
    let used = { inputTokens: 0, outputTokens: 0 };
    /** It ran out of output tokens once: said with a failure after (the call asked again, which ran out of time) */
    let cutOff = false;
    const kept = (r: AiResponse): unknown => (call.salvage && r.blocked && r.blockReason === 'MAX_TOKENS' && r.partialText ? call.salvage(r.partialText) : null);
    try {
      const timed = withDeadline(client, deadline);
      let schema: object | undefined = call.schema;
      const ask = (maxOutputTokens: number) =>
        timed.generate({
          system: schema ? call.system : `${call.system}\nAnswer with the JSON object only, with no text before or after it.`,
          turns: [{ role: 'user', text: call.turn }],
          ...(schema ? { responseSchema: schema } : {}),
          maxOutputTokens,
          thinking: call.thinking ?? 'medium',
          timeoutMs: Math.max(1000, deadline - Date.now() - 5_000),
        });
      let res: AiResponse;
      try {
        res = await ask(call.maxOutputTokens);
      } catch (err) {
        if (!(call.withoutSchemaIfRefused && err instanceof AiError && err.status === 400)) throw err;
        this.log.warn({ projectId: at.projectId, runId: at.runId }, `ai: ${at.what}: the model refused the request (400), asked again without the answer's schema`);
        schema = undefined;
        res = await ask(call.maxOutputTokens);
      }
      used = { inputTokens: res.inputTokens, outputTokens: res.outputTokens };
      if (res.blocked && res.blockReason === 'MAX_TOKENS') {
        cutOff = true;
        const json = kept(res);
        if (json !== null && json !== undefined) {
          this.log.info({ projectId: at.projectId, runId: at.runId, maxOutputTokens: call.maxOutputTokens }, `ai: ${at.what} ran out of output tokens, kept what was whole`);
          return { json, failed: null, ...used, stopped: null };
        }
        // Asked again only with more (a call that started with the most would run out the same way, later)
        const more = Math.min(call.maxOutputTokens * HELP_RETRY_TOKENS_FACTOR, HELP_MAX_OUTPUT_TOKENS);
        if (more > call.maxOutputTokens) {
          this.log.info({ projectId: at.projectId, runId: at.runId, maxOutputTokens: call.maxOutputTokens }, `ai: ${at.what} ran out of output tokens, asked again with more`);
          res = await ask(more);
          used = { inputTokens: used.inputTokens + res.inputTokens, outputTokens: used.outputTokens + res.outputTokens };
          const again = kept(res);
          if (again !== null && again !== undefined) return { json: again, failed: null, ...used, stopped: null };
        }
      }
      if (res.blocked || res.text === null) {
        const stopped = res.blockReason ?? 'no text';
        this.log.warn({ projectId: at.projectId, runId: at.runId, blockReason: stopped }, `ai: ${at.what} got no usable answer`);
        return { json: null, failed: 'blocked', ...used, stopped };
      }
      let json: unknown = null;
      try {
        // Without a schema the model may wrap the JSON in a fence or a sentence: the object from its first { to its last }
        const text = schema ? res.text : res.text.slice(res.text.indexOf('{'), res.text.lastIndexOf('}') + 1);
        json = JSON.parse(text);
      } catch {
        json = null;
      }
      if (json === null || typeof json !== 'object') {
        this.log.warn({ projectId: at.projectId, runId: at.runId }, `ai: ${at.what} got an answer that is not JSON`);
        return { json: null, failed: 'invalid_answer', ...used, stopped: null };
      }
      return { json, failed: null, ...used, stopped: null };
    } catch (err) {
      this.log.warn({ err, projectId: at.projectId, runId: at.runId }, `ai: ${at.what} failed`);
      // The model's own HTTP status, said in the refusal: what failed, without Google's words (they can quote the request)
      return { json: null, failed: callFailureCode(err), ...used, stopped: cutOff ? 'MAX_TOKENS' : null, ...(err instanceof AiError && err.status !== undefined ? { status: err.status } : {}) };
    }
  }

  /**
   * A whole survey reviewed in the designer (src/ai/surveyReview.ts), in the background: the run is stored and this
   * returns; its calls then go REVIEW_CONCURRENCY at a time, all in one run of the kind `survey_review`, which counts
   * once against the day's follow-ups and questions (and its tokens against the month's). A null call is one not
   * asked (a part answered by an earlier review, kept). `update` makes the run's result from the calls ended so far:
   * stored at once, and again after each call, so the page shows the findings as they come and a review interrupted
   * keeps them. `end` makes the last result, and says why the run failed when it did (every part failed).
   */
  async startSurveyReview(
    projectId: string,
    userId: string,
    settings: ServerSettings,
    job: {
      calls: ReadonlyArray<HelpCall | null>;
      update: (ended: ReadonlyArray<ReviewCallOutcome | null>) => Promise<unknown>;
      end: (ended: ReadonlyArray<ReviewCallOutcome | null>) => Promise<{ result: unknown; failed: ReviewCallFailure | null }>;
    },
  ): Promise<StartResult> {
    const client = this.options.client;
    if (!client) {
      throw new Error('the AI assistant is not set up');
    }
    const w = this.window(settings);
    const started = await this.store.startAiRun(projectId, { kind: 'survey_review', startedBy: userId, model: this.options.model }, w);
    if (!started.ok) {
      if (started.limit === 'busy') return { ok: false, limit: 'busy' };
      return { ok: false, limit: started.limit, resetsAt: started.limit === 'daily' ? w.nextDay : w.nextMonth };
    }
    const runId = started.run.id;
    const ended: Array<ReviewCallOutcome | null> = job.calls.map(() => null);
    const tokens = () => {
      const used = { inputTokens: 0, outputTokens: 0 };
      for (const o of ended) {
        used.inputTokens += o?.inputTokens ?? 0;
        used.outputTokens += o?.outputTokens ?? 0;
      }
      return used;
    };
    // The result stored one at a time, in order: each from every call ended until then
    let saving: Promise<void> = Promise.resolve();
    const save = () => {
      saving = saving.then(async () => {
        try {
          const result = await job.update(ended);
          const progress = { ...tokens(), toolCalls: [], result };
          this.reviewProgress.set(runId, progress);
          await this.store.updateAiRun(projectId, runId, progress);
        } catch (err) {
          this.log.warn({ err, projectId, runId }, 'ai: could not store the progress of the survey review');
        }
      });
      return saving;
    };
    await save();
    const done = new Promise<void>((resolve) => {
      setImmediate(() => {
        this.runSurveyReview(projectId, runId, client, job, ended, save, tokens)
          .catch((err: unknown) => this.log.error({ err, projectId, runId }, 'ai: the survey review could not be ended'))
          .finally(() => {
            this.inFlight.delete(runId);
            this.reviewProgress.delete(runId);
            resolve();
          });
      });
    });
    this.inFlight.set(runId, { projectId, done });
    return { ok: true, runId };
  }

  private async runSurveyReview(
    projectId: string,
    runId: string,
    client: AiClient,
    job: Parameters<AiRunService['startSurveyReview']>[3],
    ended: Array<ReviewCallOutcome | null>,
    save: () => Promise<void>,
    tokens: () => { inputTokens: number; outputTokens: number },
  ): Promise<void> {
    const deadline = Date.now() + REVIEW_TIMEOUT_MS;
    const asked = job.calls.flatMap((call, i) => (call ? [{ call, i }] : []));
    const total = asked.length;
    let next = 0;
    const worker = async () => {
      while (next < asked.length) {
        const { call, i } = asked[next++]!;
        const o = await this.askJson(client, call, deadline, { projectId, runId, what: `the survey review (call ${i + 1} of ${job.calls.length})` });
        ended[i] = {
          json: o.json,
          failure: o.failed === null ? null : { failed: o.failed, ...(o.status !== undefined ? { status: o.status } : {}), ...(o.stopped ? { stopped: o.stopped } : {}) },
          inputTokens: o.inputTokens,
          outputTokens: o.outputTokens,
        };
        await save();
      }
    };
    await Promise.all(Array.from({ length: Math.min(REVIEW_CONCURRENCY, total) }, worker));
    await save();
    const end = { ...tokens(), toolCalls: [], finishedAt: this.now() };
    let last: { result: unknown; failed: ReviewCallFailure | null };
    try {
      last = await job.end(ended);
    } catch (err) {
      this.log.error({ err, projectId, runId }, 'ai: the survey review could not be put together');
      await this.store.finishAiRun(projectId, runId, { ...end, status: 'failed', result: this.reviewProgress.get(runId)?.result ?? null, error: FAILURE_MESSAGES.server_error, errorCode: 'server_error' });
      return;
    }
    if (last.failed) {
      const { failed, stopped } = last.failed;
      const code = failed as keyof typeof FAILURE_MESSAGES;
      await this.store.finishAiRun(projectId, runId, { ...end, status: 'failed', result: last.result, error: stopped ? `${FAILURE_MESSAGES[code]} (${stopped})` : FAILURE_MESSAGES[code], errorCode: failed });
      return;
    }
    await this.store.finishAiRun(projectId, runId, { ...end, status: 'done', result: last.result, error: null, errorCode: null });
  }

  /** Whether this process runs that run now (a review shown as running elsewhere may have been left by a stopped server) */
  isRunningHere(runId: string): boolean {
    return this.inFlight.has(runId);
  }

  /** The survey reviews' last stored progress: kept when the server stops before they end */
  private readonly reviewProgress = new Map<string, { inputTokens: number; outputTokens: number; toolCalls: AiToolCall[]; result: unknown }>();

  /** Fails the project's runs left running too long (on every start, list and read). */
  failStale(projectId: string): Promise<number> {
    const now = this.now();
    return this.store.failStaleAiRuns(projectId, now - RUN_STALE_MS, AI_INTERRUPTED.code, AI_INTERRUPTED.message, now);
  }

  /** Resolves when no run of this process is running (tests). */
  async idle(): Promise<void> {
    while (this.inFlight.size > 0) {
      await Promise.all([...this.inFlight.values()].map((r) => r.done));
    }
  }

  /**
   * The server stops: the runs of this process cannot end, so they are failed as
   * interrupted now. Their calls may still come back; ending them then changes nothing.
   */
  async close(): Promise<void> {
    const now = this.now();
    await Promise.all(
      [...this.inFlight].map(([runId, r]) =>
        this.store
          .finishAiRun(r.projectId, runId, {
            status: 'failed',
            errorCode: AI_INTERRUPTED.code,
            error: AI_INTERRUPTED.message,
            result: null,
            finishedAt: now,
            ...(this.reviewProgress.get(runId) ?? this.lastProgress(runId)),
          })
          .catch((err: unknown) => this.log.error({ err, runId }, 'ai: could not mark the run interrupted')),
      ),
    );
  }

  private readonly progress = new Map<string, RunProgress>();

  private lastProgress(runId: string): { inputTokens: number; outputTokens: number; toolCalls: RunProgress['toolCalls'] } {
    const p = this.progress.get(runId);
    return { inputTokens: p?.inputTokens ?? 0, outputTokens: p?.outputTokens ?? 0, toolCalls: p?.toolCalls ?? [] };
  }

  private async execute(projectId: string, runId: string, req: RunRequest, client: AiClient): Promise<void> {
    const deadline = Date.now() + (this.options.deadlineMs ?? RUN_DEADLINE_MS);
    let outcome: RunOutcome<AiReport | AiAnswer>;
    try {
      const ctx = await this.context(projectId, runId, req.language, withDeadline(client, deadline), deadline);
      outcome =
        req.kind === 'report'
          ? await runReport(ctx)
          : req.kind === 'follow_up'
            ? await runFollowUp(ctx, req.parent, req.findingIndex, req.action)
            : await runQuestion(ctx, req.parent, req.question);
    } catch (err) {
      this.log.error({ err, projectId, runId }, 'ai: the run could not load the project data');
      outcome = { ...this.lastProgress(runId), modelCalls: 0, status: 'failed', code: 'server_error', error: FAILURE_MESSAGES.server_error };
    }
    this.progress.delete(runId);
    const used = { inputTokens: outcome.inputTokens, outputTokens: outcome.outputTokens, toolCalls: outcome.toolCalls };
    const finishedAt = this.now();
    let ended: boolean;
    if (outcome.status === 'done') {
      const stored: StoredResult<unknown> = { result: outcome.result, pseudonyms: outcome.pseudonyms, plots: outcome.plots };
      ended = await this.store.finishAiRun(projectId, runId, { ...used, status: 'done', result: stored, error: null, errorCode: null, finishedAt });
    } else if (outcome.status === 'refused') {
      ended = await this.store.finishAiRun(projectId, runId, { ...used, status: 'refused', result: null, error: outcome.message, errorCode: 'off_topic', finishedAt });
    } else {
      // The cause (a block reason, the service's error, an exception) is for this log only.
      this.log.warn({ projectId, runId, code: outcome.code, httpStatus: outcome.httpStatus, cause: outcome.cause }, 'ai: a run failed');
      ended = await this.store.finishAiRun(projectId, runId, { ...used, status: 'failed', result: null, error: outcome.error, errorCode: outcome.code, finishedAt });
    }
    if (!ended) {
      this.log.warn({ projectId, runId }, 'ai: the run ended after it was taken for interrupted; its end is not stored');
    }
  }

  /** The project's data for one run, read through the store (one project, under its RLS). */
  private async context(projectId: string, runId: string, language: AiLanguage, client: AiClient, deadline: number): Promise<AiRunContext> {
    const [figures, outline, notes, members, plotContext, decisions] = await Promise.all([
      this.figures(projectId, deadline),
      this.quality.outline(projectId, this.log),
      this.store.listGuidanceNotes(projectId),
      this.store.listMembers(projectId),
      loadPlotContext(this.store, projectId, this.log),
      this.store.listQualityDecisions(projectId),
    ]);
    const report = figures.report;
    let records: Promise<RecordRow[]> | null = null;
    return {
      client,
      language,
      members: members.map((m) => m.username),
      report,
      outline,
      notes,
      plots: plotContext.units,
      health: surveyHealth(figures, decisions),
      plotRecords: async (plot) => {
        records ??= this.store.listRecordSummaries(projectId);
        return recordsOfPlot({ records: await records, info: plotContext.info, units: plotContext.units, copyHolders: plotContext.copyHolders }, plot);
      },
      ...(this.options.limits ? { limits: this.options.limits } : {}),
      onProgress: async (p) => {
        this.progress.set(runId, p);
        try {
          await this.store.updateAiRun(projectId, runId, { inputTokens: p.inputTokens, outputTokens: p.outputTokens, toolCalls: p.toolCalls });
        } catch (err) {
          // The run goes on: its end stores the same figures.
          this.log.warn({ err, projectId, runId }, 'ai: could not store the progress of a run');
        }
      },
    };
  }

  /** The quality figures (cached), waiting while the worker is busy with other projects. */
  private async figures(projectId: string, deadline: number) {
    const retry = this.options.contextRetryMs ?? CONTEXT_RETRY_MS;
    for (;;) {
      try {
        return await this.quality.report(projectId, this.log);
      } catch (err) {
        const busy = err instanceof WorkerBusyError || err instanceof WorkerRestartedError;
        if (!busy || Date.now() + retry > deadline - 60_000) throw err;
        await new Promise((resolve) => setTimeout(resolve, retry));
      }
    }
  }
}


declare module 'fastify' {
  interface FastifyInstance {
    /** The AI assistant's runs (tests wait on it with idle()). */
    aiRuns: AiRunService;
  }
}
