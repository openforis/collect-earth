/**
 * The AI assistant's connection check: one tiny call to the model, sent when the AI is switched on (server settings,
 * project settings) and from the server settings' "Test the AI" button, so a missing key, a model the project cannot
 * use or the Agent Platform API left off are said at once, with what to do, instead of at the first real use.
 *
 * The call carries no survey, no data and no plot: a fixed question and a fixed schema. It is not a run: it is not
 * stored, nor counted against a project's limits (it costs a few dozen tokens).
 */
import { DEFAULT_AI_REGION, type Config } from '../config.js';
import type { AiCheckAnswer } from '../wire/ai.js';
import { AiError, type AiClient } from './client.js';
import { callFailureCode } from './run.js';

/** What the model is asked: answer `{ "ok": true }`. */
export const CHECK_SYSTEM = 'You check that this service answers. Reply with the JSON object {"ok": true} and nothing else.';
export const CHECK_SCHEMA = {
  type: 'object',
  properties: { ok: { type: 'boolean' } },
  required: ['ok'],
} as const;
/** Room for the model's thinking as well as its answer (both count as output). */
const CHECK_MAX_OUTPUT_TOKENS = 4096;
export const CHECK_TIMEOUT_MS = 30_000;

/**
 * Why the check failed (src/wire/ai.ts `AiCheckCode`): the codes of a failed call (callFailureCode), plus
 * `ai_not_configured` (no AI_VERTEX_* on the server), `ai_blocked` (the model refused or stopped early) and
 * `ai_bad_answer` (it answered something else than asked).
 */
export type CheckCode = ReturnType<typeof callFailureCode> | 'ai_not_configured' | 'ai_blocked' | 'ai_bad_answer';

export type CheckResult = { ok: true; ms: number } | { ok: false; ms: number; code: CheckCode; message: string };

/** Sends the check's one call and says how it went. Never throws. */
export async function checkModel(client: AiClient | null, now: () => number = Date.now): Promise<CheckResult> {
  const started = now();
  const took = () => Math.max(0, now() - started);
  if (!client) {
    return { ok: false, ms: 0, code: 'ai_not_configured', message: 'The server has no Agent Platform settings (AI_VERTEX_API_KEY, or AI_VERTEX_PROJECT).' };
  }
  try {
    const res = await client.generate({
      system: CHECK_SYSTEM,
      turns: [{ role: 'user', text: 'Are you there?' }],
      responseSchema: CHECK_SCHEMA,
      maxOutputTokens: CHECK_MAX_OUTPUT_TOKENS,
      thinking: 'medium',
      timeoutMs: CHECK_TIMEOUT_MS,
    });
    if (res.blocked) {
      return { ok: false, ms: took(), code: 'ai_blocked', message: `The model gave no answer (${res.blockReason ?? 'blocked'}).` };
    }
    let answer: unknown = null;
    try {
      answer = JSON.parse(res.text ?? '');
    } catch {
      // said below
    }
    if (!answer || typeof answer !== 'object' || (answer as { ok?: unknown }).ok !== true) {
      return { ok: false, ms: took(), code: 'ai_bad_answer', message: 'The model answered, but not what it was asked.' };
    }
    return { ok: true, ms: took() };
  } catch (err) {
    // AiError's message is the service's own (the key taken out by the client); anything else is ours, kept out
    const message = err instanceof AiError ? err.message : 'The call to the AI model failed.';
    return { ok: false, ms: took(), code: callFailureCode(err), message };
  }
}

/**
 * The check as the dashboard gets it. `owner`: the server owner, who gets Google's own reason and how the server
 * reaches Agent Platform; a coordinator gets the code only (Google's message can name the Google Cloud project).
 */
export function checkAnswerOf(result: CheckResult, config: Config, model: string, owner: boolean): AiCheckAnswer {
  return {
    ok: result.ok,
    code: result.ok ? null : result.code,
    message: owner && !result.ok ? result.message : null,
    model,
    // With a key the SDK always calls the global endpoint
    region: config.aiFake ? 'fake' : config.aiVertexApiKey ? 'global' : (config.aiVertexRegion ?? DEFAULT_AI_REGION),
    setup: !owner || !config.aiConfigured || config.aiFake ? null : config.aiVertexApiKey ? 'key' : 'service_account',
    ms: result.ms,
  };
}

/** The refusal when the check was sent too often (CHECKS_PER_MINUTE in src/ai/service.ts). */
export const checkLimitBody = (retryAfter: number) => ({
  error: 'ai_check_limit',
  reason: 'The AI connection was checked too often in the last minute: try again shortly.',
  retryAfter,
});
