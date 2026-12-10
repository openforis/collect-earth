import { accuracyTargetOf } from '../accuracy.js';
import { judgedReference } from '../reference.js';
import { finishedTrainees } from './training.js';
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { audit } from '../activity.js';
import { isDate, isTimeZone } from '../days.js';
import { storageLimitBytes } from '../limits.js';
import { requireProjectMembership } from '../plugins/projectAuth.js';
import { fastSecondsOf, MAX_QUEUE_FLAGS, patternFlags, resubmittedAfterRecheck } from '../flags.js';
import { differencesWaiting, PACE_DAYS, progressReport, type AttentionInput } from '../progress.js';
import { reviewQueue } from '../reviewQueue.js';
import type { ProjectStateCache, ServedState } from '../projectState.js';
import { remember, type QualityService } from '../qualityService.js';
import type { Store } from '../store/store.js';
import { totalStorageBytes, type ProgressSettings } from '../types.js';
import type { ProgressAnswer } from '../wire/progress.js';
import type { SurveyReviewAnswer } from '../wire/survey.js';

const DAY_MS = 86_400_000;
export const DEFAULT_DAYS = 90;
export const MAX_DAYS = 366;
/** Old unsent work is judged on the uploads received in this many days. */
export const UNSENT_WINDOW_DAYS = 14;
export const MAX_TARGET = 10_000_000;
export const MAX_QUIET_DAYS = 365;

type BadRequest = { error: 'bad_request'; reason: string };
const bad = (reason: string): BadRequest => ({ error: 'bad_request', reason });

/** The settings of a PUT body, or why they are refused. Missing fields are null (quietDays: 3). */
export function settingsInput(body: unknown): ProgressSettings | BadRequest {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return bad('the body must be an object: { deadline, targetPlots, quietDays }');
  }
  const b = body as Record<string, unknown>;
  const deadline = b.deadline === undefined || b.deadline === null || b.deadline === '' ? null : b.deadline;
  if (deadline !== null && !isDate(deadline)) {
    return bad('deadline must be a date written YYYY-MM-DD, or null');
  }
  const target = b.targetPlots === undefined || b.targetPlots === null ? null : b.targetPlots;
  if (target !== null && !(Number.isInteger(target) && (target as number) >= 1 && (target as number) <= MAX_TARGET)) {
    return bad(`targetPlots must be a whole number from 1 to ${MAX_TARGET}, or null`);
  }
  const quiet = b.quietDays === undefined || b.quietDays === null ? 3 : b.quietDays;
  if (!(Number.isInteger(quiet) && (quiet as number) >= 1 && (quiet as number) <= MAX_QUIET_DAYS)) {
    return bad(`quietDays must be a whole number from 1 to ${MAX_QUIET_DAYS}`);
  }
  return { deadline: deadline as string | null, targetPlots: target as number | null, quietDays: quiet as number };
}

/**
 * The Progress tab (monitoring Phase 2): `GET /progress?days=90&tz=Europe/Rome` for
 * coordinators and reviewers (reviewers without the cards that name people), and the
 * progress settings for coordinators.
 */
export async function registerProgressRoutes(
  app: FastifyInstance,
  store: Store,
  quality: QualityService,
  states: ProjectStateCache,
  now: () => number = Date.now,
): Promise<void> {
  const reviewer = { preHandler: requireProjectMembership(store, 'reviewer') };
  const attentionOf = attentionReader(store, quality);
  const admin = { preHandler: requireProjectMembership(store, 'admin') };

  app.get('/v1/projects/:pid/progress', reviewer, async (request: FastifyRequest, reply: FastifyReply) => {
    const { projectId, role } = request.membership!;
    const query = (request.query ?? {}) as { days?: string; tz?: string };
    const asked = Number(query.days ?? DEFAULT_DAYS);
    // At least the forecast's pace days, so the pace is over days the chart shows.
    const days = Number.isInteger(asked) ? Math.min(MAX_DAYS, Math.max(PACE_DAYS, asked)) : DEFAULT_DAYS;
    const timeZone = isTimeZone(query.tz) ? query.tz : 'UTC';
    const at = now();
    const coordinator = role === 'admin';

    // The plots and the records resolved come from the project's state (kept between
    // requests); only the settings and the cards' inputs are read each time.
    const [served, settings] = await Promise.all([states.get(projectId, request.log), store.getProgressSettings(projectId)]);
    const { context, assignments, units } = served.state;
    const attention = coordinator ? await attentionOf(projectId, served, request, at) : undefined;
    const answer: ProgressAnswer = {
      ...progressReport({
        now: at,
        timeZone,
        days,
        records: [],
        prepared: units,
        info: context.info,
        units: context.units,
        copyHolders: context.copyHolders,
        mainHolders: context.mainHolders,
        fileUnits: context.fileUnits,
        assignments,
        settings,
        attention,
      }),
      // When the figures are older than the records (a newer state is being worked out).
      asOf: served.stale ? served.state.builtAt : null,
    };
    return reply.send(answer);
  });

  app.get('/v1/projects/:pid/progress/settings', admin, async (request: FastifyRequest, reply: FastifyReply) => {
    return reply.send((await store.getProgressSettings(request.membership!.projectId)) satisfies ProgressSettings);
  });

  app.put('/v1/projects/:pid/progress/settings', admin, async (request: FastifyRequest, reply: FastifyReply) => {
    const input = settingsInput(request.body);
    if ('error' in input) {
      return reply.code(400).send(input);
    }
    const projectId = request.membership!.projectId;
    const before = await store.getProgressSettings(projectId);
    // Saving the same settings again changes nothing: no write, no line in the activity log.
    if (before.deadline === input.deadline && before.targetPlots === input.targetPlots && before.quietDays === input.quietDays) {
      return reply.send(input satisfies ProgressSettings);
    }
    await store.setProgressSettings(projectId, input);
    await audit(store, request, 'settings.changed', { setting: 'progress' });
    return reply.send(input satisfies ProgressSettings);
  });
}

/**
 * What the "needs attention" cards are worked out from (the Progress tab's and the bell's), read
 * each time: the members' activity, the unsent work, the project file's date, the storage (its
 * bytes kept per project state and project file: summing the records takes tens of ms on a large
 * project) and the differences waiting (from the figures at hand only).
 */
export function attentionReader(store: Store, quality: QualityService) {
  const used = new Map<string, { key: string; bytes: number }>();
  const storageOf = async (projectId: string, version: string) => {
    const [cep, settings] = await Promise.all([store.getCepInfo(projectId), store.getSettings()]);
    const key = `${version} ${cep?.bytes ?? ''} ${cep?.updatedAt ?? ''}`;
    let hit = used.get(projectId);
    if (hit?.key !== key) {
      hit = { key, bytes: totalStorageBytes(await store.getProjectStorage(projectId)) };
    }
    remember(used, projectId, hit, 16);
    return { usedBytes: hit.bytes, limitBytes: storageLimitBytes(settings) };
  };
  return async (projectId: string, served: ServedState, request: { log: FastifyBaseLogger }, at: number): Promise<AttentionInput> => {
    const { context } = served.state;
    const [activity, unsentDelays, cep, storage, waiting, trainingFinished, surveyReviewed] = await Promise.all([
      store.listMemberActivity(projectId),
      store.unsentDelays(projectId, at - UNSENT_WINDOW_DAYS * DAY_MS),
      store.getCepInfo(projectId),
      storageOf(projectId, served.state.version),
      waitingDecisions(store, quality, projectId, request, context.copyHolders.size > 0 || (context.info?.reassessmentCode ?? null) !== null),
      finishedTrainees(store, projectId, (pid, log) => quality.outline(pid, log), request.log).catch((err: unknown) => {
        request.log.warn({ err, projectId }, 'progress: the training sets could not be read for the attention cards');
        return [];
      }),
      lastSurveyReview(store, projectId, at).catch((err: unknown) => {
        request.log.warn({ err, projectId }, 'progress: the survey review could not be read for the attention cards');
        return null;
      }),
    ]);
    return { members: served.members, activity, unsentDelays, cep, storage, differencesWaiting: waiting.differences, worthALookWaiting: waiting.worthALook, accuracy: waiting.accuracy, trainingFinished, surveyReviewed };
  };
}

/** How long the card of a survey review that ended stays (unless each coordinator marks it read) */
export const SURVEY_REVIEW_CARD_DAYS = 3;

/** The survey's AI review that ended in the last SURVEY_REVIEW_CARD_DAYS (an interrupted one too): its suggestions */
async function lastSurveyReview(store: Store, projectId: string, at: number): Promise<AttentionInput['surveyReviewed']> {
  const run = (await store.listAiRuns(projectId, 20)).find((r) => r.kind === 'survey_review');
  if (!run || run.status === 'running' || run.finishedAt === null || run.finishedAt < at - SURVEY_REVIEW_CARD_DAYS * DAY_MS) return null;
  const answer = ((await store.getAiRun(projectId, run.id))?.result as { result?: SurveyReviewAnswer } | null)?.result;
  if (!answer || !Array.isArray(answer.findings)) return null;
  return { reviewedAt: answer.reviewedAt, suggestions: answer.findings.length, failedParts: answer.failedParts + (answer.pendingParts ?? 0) };
}

/**
 * What waits in the review queue, from the quality figures this server has at hand (QualityService.peek): the Progress
 * tab, the bell and the weekly mail never wait for them nor start or refresh them (an out-of-date report counts until
 * the Quality tab brings it up to date). `differences`: differing plots without a decision, for a project with checks
 * (`checks`); `worthALook`: the queue's other plots (worth a look, submitted again), as the queue itself counts them.
 * `accuracy`: the reference plots' people under the target and answers in doubt (src/accuracy.ts, src/reference.ts).
 * Null when there are no figures yet (nobody opened the Quality tab) or they cannot be had: the card is left out.
 */
async function waitingDecisions(
  store: Store,
  quality: QualityService,
  projectId: string,
  request: { log: FastifyBaseLogger },
  checks: boolean,
): Promise<{ differences: number | null; worthALook: number | null; accuracy: AttentionInput['accuracy'] }> {
  try {
    const served = await quality.peek(projectId, request.log, { refresh: false });
    if (!served) {
      return { differences: null, worthALook: null, accuracy: null };
    }
    const [decisions, settings] = await Promise.all([store.listQualityDecisions(projectId), store.getQualitySettings(projectId)]);
    const decided = new Map(decisions.map((d) => [d.plot, d.decision]));
    const target = accuracyTargetOf(settings);
    const flags = patternFlags(served, decisions, { fastSeconds: fastSecondsOf(settings), limit: MAX_QUEUE_FLAGS });
    const queue = reviewQueue(
      { pairs: served.report.pairs, flags: flags.flags, resubmitted: resubmittedAfterRecheck(served.flags, decisions), decided, hidden: new Set(served.reference.byPlot.map((p) => p.plot)) },
      {},
    );
    return {
      differences: checks ? differencesWaiting(served.report, new Set(decided.keys())) : null,
      worthALook: queue.counts.flag + queue.counts.resubmitted,
      // The reference plots: who is under the accuracy target for certain, and the reference answers in doubt
      accuracy: {
        target,
        below: judgedReference(served.reference, target)
          .people.filter((p) => p.verdict === 'below')
          .map((p) => p.username),
        doubtful: served.reference.doubtfulTotal,
      },
    };
  } catch (err) {
    request.log.warn({ err, projectId }, 'progress: the quality figures could not be had for the review cards');
    return { differences: null, worthALook: null, accuracy: null };
  }
}
