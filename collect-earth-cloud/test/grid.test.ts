import { Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bearer, createProject, makeContext, type TestContext } from './helpers.js';

const EXPLORER = 'https://explorer.example.org';
const KEY = 'grid-key-for-the-tests-0123456789';
// Made-up points, distinctive enough to be searched for in the log.
const POINTS = [
  [12.3456789, -3.2109876],
  [-7.6543219, 101.9876543],
];

/** The Explorer's server, faked: answers `status` with `body` (or throws `fail`), remembering each call. */
function explorer(status = 200, body: unknown = { ok: 1 }, fail?: Error) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (fail) throw fail;
      return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('the grid routes (the Explorer passed on)', () => {
  let ctx: TestContext;
  let pid: string;
  let admin: string;
  let collector: string;
  const lines: string[] = [];

  beforeEach(async () => {
    lines.length = 0;
    const stream = new Writable({
      write(chunk, _enc, done) {
        lines.push(String(chunk));
        done();
      },
    });
    ctx = await makeContext({ explorerApiUrl: EXPLORER, explorerGridKey: KEY }, { logger: { stream, level: 'info' } });
    const project = await createProject(ctx.app, 'Grid');
    pid = project.projectId;
    admin = project.adminToken;
    collector = project.projectToken;
  });

  afterEach(async () => {
    await ctx.app.close();
  });

  const post = (path: string, payload: unknown, token = admin) =>
    ctx.app.inject({ method: 'POST', url: `/v1/projects/${pid}/grid/${path}`, headers: bearer(token), payload: payload as never });

  it('passes each request on with its known fields only; the key goes only with the columns', async () => {
    const calls = explorer(200, { areas: [{ code: 1, name: 'A' }] });
    const areas = await post('areas', { level: 1, parent: 133, extra: 'x' });
    expect(areas.statusCode).toBe(200);
    expect(areas.json()).toEqual({ areas: [{ code: 1, name: 'A' }] });
    expect((await post('areas', { level: 0 })).statusCode).toBe(200);
    expect((await post('outline', { level: 2, code: 42, name: 'x' })).statusCode).toBe(200);
    expect((await post('columns', { points: POINTS, columns: ['elevation', 'district'], project: 'p' })).statusCode).toBe(200);
    expect(calls.map((c) => c.url)).toEqual([`${EXPLORER}/api/grid/areas`, `${EXPLORER}/api/grid/areas`, `${EXPLORER}/api/grid/outline`, `${EXPLORER}/api/grid/columns`]);
    expect(calls.map((c) => JSON.parse(String(c.init.body)))).toEqual([
      { level: 1, parent: 133 },
      { level: 0 },
      { level: 2, code: 42 },
      { points: POINTS, columns: ['elevation', 'district'] },
    ]);
    const keys = calls.map((c) => new Headers(c.init.headers).get('x-grid-key'));
    expect(keys).toEqual([null, null, null, KEY]);
    expect(calls.every((c) => c.init.redirect === 'error' && c.init.signal instanceof AbortSignal && c.init.method === 'POST')).toBe(true);
  });

  it('refuses a body of the wrong shape before calling the Explorer', async () => {
    const calls = explorer();
    const bad = [
      ['areas', { level: 3 }],
      ['areas', { level: 1, parent: 1.5 }],
      ['outline', { level: 1 }],
      ['outline', { level: 0, code: '12' }],
      ['columns', { points: [], columns: ['elevation'] }],
      ['columns', { points: Array.from({ length: 2001 }, () => [0, 0]), columns: ['elevation'] }],
      ['columns', { points: [[1, 2, 3]], columns: ['elevation'] }],
      ['columns', { points: [['1', 2]], columns: ['elevation'] }],
      ['columns', { points: POINTS, columns: [] }],
      ['columns', { points: POINTS, columns: [7] }],
    ] as const;
    for (const [path, body] of bad) {
      const res = await post(path, body);
      expect(res.statusCode, JSON.stringify(body).slice(0, 80)).toBe(400);
      expect(res.json().error).toBe('bad_request');
    }
    expect(calls).toEqual([]);
  });

  it("maps the Explorer's errors: its 400 and 404 with their message, busy as retryable, the rest as failed", async () => {
    explorer(400, { error: { code: 'bad_request', message: 'point 2 is not a [latitude, longitude] pair', retryable: false } });
    expect((await post('columns', { points: POINTS, columns: ['soil'] })).json()).toEqual({ error: 'bad_request', reason: 'point 2 is not a [latitude, longitude] pair' });
    explorer(404, { error: { code: 'not_found', message: 'no such area', retryable: false } });
    const missing = await post('outline', { level: 1, code: 9 });
    expect([missing.statusCode, missing.json()]).toEqual([404, { error: 'not_found', reason: 'no such area' }]);
    for (const status of [429, 503]) {
      explorer(status, { error: { code: 'busy', message: 'Earth Engine is busy', retryable: true } });
      const busy = await post('columns', { points: POINTS, columns: ['soil'] });
      expect([busy.statusCode, busy.json()]).toEqual([503, { error: 'explorer_busy', retryable: true, reason: 'Earth Engine is busy' }]);
    }
    for (const status of [401, 500]) {
      explorer(status, { error: { code: 'unauthorized', message: 'a valid key is required', retryable: false } });
      const failed = await post('columns', { points: POINTS, columns: ['soil'] });
      expect([failed.statusCode, failed.json()]).toEqual([502, { error: 'explorer_failed', retryable: false }]);
    }
    // Not JSON at all
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { status: 502 })));
    expect((await post('areas', { level: 0 })).json()).toEqual({ error: 'explorer_failed', retryable: false });
  });

  it('a timeout or a network failure is a retryable 503', async () => {
    explorer(200, {}, new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
    const late = await post('columns', { points: POINTS, columns: ['gez'] });
    expect([late.statusCode, late.json().error, late.json().retryable]).toEqual([503, 'explorer_busy', true]);
    explorer(200, {}, new TypeError('fetch failed'));
    expect((await post('areas', { level: 0 })).json()).toMatchObject({ error: 'explorer_busy', retryable: true });
  });

  it('only coordinators may ask', async () => {
    const calls = explorer();
    for (const path of ['areas', 'outline', 'columns']) expect((await post(path, {}, collector)).statusCode).toBe(403);
    expect(calls).toEqual([]);
  });

  it('logs no coordinate, no key and no body, whatever the answer', async () => {
    explorer(200, { columns: ['elevation'], rows: [[1], [2]] });
    await post('columns', { points: POINTS, columns: ['elevation'] });
    explorer(500, { error: { code: 'internal', message: `failed at ${POINTS[0].join(',')}`, retryable: false } });
    await post('columns', { points: POINTS, columns: ['elevation'] });
    explorer(200, {}, new TypeError('fetch failed'));
    await post('columns', { points: POINTS, columns: ['elevation'] });
    const log = lines.join('\n');
    expect(log).toContain('/grid/columns');
    for (const secret of ['12.3456789', '3.2109876', '101.9876543', KEY]) expect(log).not.toContain(secret);
  });
});

describe('the grid routes without the settings', () => {
  it('answer not_available with no address, and the columns too with no key; the Explorer is never called', async () => {
    const calls = explorer();
    const none = await makeContext();
    const project = await createProject(none.app, 'None');
    const post = (app: TestContext['app'], pid: string, token: string, path: string, payload: unknown) =>
      app.inject({ method: 'POST', url: `/v1/projects/${pid}/grid/${path}`, headers: bearer(token), payload: payload as never });
    for (const [path, body] of [['areas', { level: 0 }], ['outline', { level: 0, code: 1 }], ['columns', { points: POINTS, columns: ['soil'] }]] as const) {
      const res = await post(none.app, project.projectId, project.adminToken, path, body);
      expect([res.statusCode, res.json()]).toEqual([404, { error: 'not_available' }]);
    }
    await none.app.close();
    const noKey = await makeContext({ explorerApiUrl: EXPLORER });
    const other = await createProject(noKey.app, 'No key');
    expect((await post(noKey.app, other.projectId, other.adminToken, 'columns', { points: POINTS, columns: ['soil'] })).json()).toEqual({ error: 'not_available' });
    expect(calls).toEqual([]);
    expect((await post(noKey.app, other.projectId, other.adminToken, 'areas', { level: 0 })).statusCode).toBe(200);
    expect(calls).toHaveLength(1);
    await noKey.app.close();
  });
});
