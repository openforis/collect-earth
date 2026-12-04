import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Config } from '../config.js';
import { requireProjectMembership } from '../plugins/projectAuth.js';
import type { Store } from '../store/store.js';

/** The most points the Explorer reads in one call. */
export const MAX_GRID_POINTS = 2000;

const isLevel = (v: unknown): v is 0 | 1 | 2 => v === 0 || v === 1 || v === 2;
const isCode = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const isPair = (p: unknown) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n));

/**
 * The Explorer's grid endpoints, passed on for a project's coordinators (Explorer's API: docs/plans/2026-12-04-grid-generator.md):
 * - POST /v1/projects/:pid/grid/areas `{level, parent?}`: `{areas: [{code, name}]}` (GridAreas);
 * - POST /v1/projects/:pid/grid/outline `{level, code}`: a GeoJSON Feature (GridOutline);
 * - POST /v1/projects/:pid/grid/columns `{points: [[lat, lng]...], columns}`: `{columns, rows}` (GridColumns), with the key.
 * The Explorer's answer is sent as it is. 400 bad_request, 404 not_found (with its reason), 503 explorer_busy (retryable),
 * 502 explorer_failed; 404 not_available without EXPLORER_API_URL (and EXPLORER_GRID_KEY for the columns). Plot locations
 * are confidential: the body, the answer and the key are never logged (the request log has the method, path and status).
 */
export async function registerGridRoutes(app: FastifyInstance, store: Store, config: Config): Promise<void> {
  const admin = { preHandler: requireProjectMembership(store, 'admin') };
  const { explorerApiUrl: url, explorerGridKey: key } = config;

  async function pass(request: FastifyRequest, reply: FastifyReply, path: string, body: object, timeoutMs: number, withKey = false) {
    if (url === undefined || (withKey && key === undefined)) return reply.code(404).send({ error: 'not_available' });
    let res: Response;
    try {
      res = await fetch(`${url}/api/grid/${path}`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { 'content-type': 'application/json', ...(withKey ? { 'x-grid-key': key! } : {}) },
        body: JSON.stringify(body),
      });
    } catch (err) {
      request.log.warn({ path, failure: (err as Error).name }, "the Explorer's server did not answer");
      return reply.code(503).send({ error: 'explorer_busy', retryable: true, reason: "The Explorer's server did not answer in time." });
    }
    const answer = (await res.json().catch(() => null)) as { error?: { message?: unknown; retryable?: unknown } } | null;
    if (res.ok && answer !== null) return reply.send(answer);
    const reason = typeof answer?.error?.message === 'string' ? answer.error.message : undefined;
    if (res.status === 400) return reply.code(400).send({ error: 'bad_request', reason });
    if (res.status === 404) return reply.code(404).send({ error: 'not_found', reason });
    if (answer?.error?.retryable === true || res.status === 429 || res.status === 503) {
      return reply.code(503).send({ error: 'explorer_busy', retryable: true, reason });
    }
    // Its message may hold what was asked: only the status is logged.
    request.log.warn({ path, status: res.status }, "the Explorer's server refused a grid request");
    return reply.code(502).send({ error: 'explorer_failed', retryable: false });
  }

  const refuse = (reply: FastifyReply, reason: string) => reply.code(400).send({ error: 'bad_request', reason });

  app.post('/v1/projects/:pid/grid/areas', admin, async (request: FastifyRequest, reply: FastifyReply) => {
    const { level, parent } = (request.body ?? {}) as { level?: unknown; parent?: unknown };
    if (!isLevel(level) || (parent !== undefined && !isCode(parent))) return refuse(reply, 'level must be 0, 1 or 2, and parent an area code.');
    return pass(request, reply, 'areas', parent === undefined ? { level } : { level, parent }, 60_000);
  });

  app.post('/v1/projects/:pid/grid/outline', admin, async (request: FastifyRequest, reply: FastifyReply) => {
    const { level, code } = (request.body ?? {}) as { level?: unknown; code?: unknown };
    if (!isLevel(level) || !isCode(code)) return refuse(reply, 'level must be 0, 1 or 2, and code an area code.');
    // A whole country's outline the first time: Earth Engine can take minutes.
    return pass(request, reply, 'outline', { level, code }, 280_000);
  });

  app.post('/v1/projects/:pid/grid/columns', admin, async (request: FastifyRequest, reply: FastifyReply) => {
    const { points, columns } = (request.body ?? {}) as { points?: unknown; columns?: unknown };
    if (!Array.isArray(points) || points.length === 0 || points.length > MAX_GRID_POINTS || !points.every(isPair)) {
      return refuse(reply, `points must be 1 to ${MAX_GRID_POINTS} [latitude, longitude] pairs.`);
    }
    if (!Array.isArray(columns) || columns.length === 0 || !columns.every((c) => typeof c === 'string')) return refuse(reply, 'columns must be column names.');
    return pass(request, reply, 'columns', { points, columns }, 150_000, true);
  });
}
