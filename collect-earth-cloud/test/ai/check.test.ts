// The AI connection check: one tiny call with no data, sent before the AI is switched on, that says what went wrong.
import { afterEach, describe, expect, it } from 'vitest';
import { checkModel, CHECK_SCHEMA } from '../../src/ai/check.js';
import { AiError, type AiClient, type AiRequest } from '../../src/ai/client.js';
import { createFakeClient } from '../../src/ai/fake.js';
import { CHECKS_PER_MINUTE } from '../../src/ai/service.js';
import { LOCAL_OFF_ROUTES } from '../../src/local.js';
import type { Config } from '../../src/config.js';
import type { AiCheckAnswer } from '../../src/wire/ai.js';
import { bearer, createProject, makeContext, setupPlatformAdmin, type TestContext } from '../helpers.js';
import { aiResponse, scripted } from './fakeClient.js';

const failing = (err: unknown): AiClient => ({ generate: () => Promise.reject(err) });

describe('checkModel', () => {
  it('sends a fixed question with no data, and is fine with {"ok": true}', async () => {
    const client = scripted([aiResponse({ text: '{"ok": true}' })]);
    expect(await checkModel(client)).toMatchObject({ ok: true });
    const [req] = client.requests as [AiRequest];
    expect(req.responseSchema).toEqual(CHECK_SCHEMA);
    expect(req.tools).toBeUndefined();
    expect(req.turns).toEqual([{ role: 'user', text: 'Are you there?' }]);
  });

  it('says why it failed, with the service’s own message', async () => {
    expect(await checkModel(null)).toMatchObject({ ok: false, code: 'ai_not_configured' });
    expect(await checkModel(failing(new AiError('Permission denied on resource project x.', { status: 403 })))).toMatchObject({
      ok: false,
      code: 'ai_refused',
      message: 'Permission denied on resource project x.',
    });
    expect(await checkModel(failing(new AiError('nope', { status: 401 })))).toMatchObject({ code: 'ai_refused' });
    expect(await checkModel(failing(new AiError('Publisher model not found', { status: 404 })))).toMatchObject({ code: 'ai_model_missing' });
    expect(await checkModel(failing(new AiError('Resource exhausted', { status: 429 })))).toMatchObject({ code: 'ai_quota' });
    expect(await checkModel(failing(new AiError('late', { timeout: true })))).toMatchObject({ code: 'ai_timeout' });
    expect(await checkModel(failing(new AiError('Internal error', { status: 500 })))).toMatchObject({ code: 'ai_unavailable' });
    // Not the service's error: nothing of it is passed on
    expect(await checkModel(failing(new Error('socket at 10.0.0.3 closed')))).toEqual({ ok: false, ms: expect.any(Number), code: 'ai_unavailable', message: 'The call to the AI model failed.' });
    expect(await checkModel(scripted([aiResponse({ blocked: true, blockReason: 'prompt:SAFETY' })]))).toMatchObject({ code: 'ai_blocked', message: expect.stringContaining('prompt:SAFETY') });
    expect(await checkModel(scripted([aiResponse({ text: 'Hello!' })]))).toMatchObject({ code: 'ai_bad_answer' });
    expect(await checkModel(scripted([aiResponse({ text: '{"ok": false}' })]))).toMatchObject({ code: 'ai_bad_answer' });
  });

  it('is answered by the development fake', async () => {
    expect(await checkModel(createFakeClient())).toMatchObject({ ok: true });
  });
});

describe('POST /v1/admin/ai/check and /v1/projects/:pid/ai/check', () => {
  let ctx: TestContext;
  afterEach(async () => {
    await ctx?.app.close();
  });

  const start = async (config: Partial<Config>, client: AiClient | null) => {
    ctx = await makeContext(config, { ai: { client } });
    const owner = await setupPlatformAdmin(ctx.app);
    const project = await createProject(ctx.app, 'Forest');
    await ctx.store.addMembership(project.projectId, owner.userId, 'admin');
    const adminCheck = (token = owner.token) => ctx.app.inject({ method: 'POST', url: '/v1/admin/ai/check', headers: bearer(token) });
    const projectCheck = (token = owner.token) => ctx.app.inject({ method: 'POST', url: `/v1/projects/${project.projectId}/ai/check`, headers: bearer(token) });
    return { owner, project, adminCheck, projectCheck };
  };

  it("checks for the server owner while the AI is still off, with Google's reason and how the server reaches it", async () => {
    const { adminCheck, project } = await start(
      { aiVertexApiKey: 'secret-key', aiConfigured: true, aiModel: 'gemini-x' },
      failing(new AiError('API keys are not supported by this API.', { status: 401 })),
    );
    const res = await adminCheck();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      ok: false,
      code: 'ai_refused',
      message: 'API keys are not supported by this API.',
      model: 'gemini-x',
      region: 'global',
      setup: 'key',
      ms: expect.any(Number),
    } satisfies AiCheckAnswer);
    expect(res.body).not.toContain('secret-key');
    // Only the server owner: a project token is no session
    expect((await adminCheck(project.adminToken)).statusCode).toBe(401);
  });

  it('says when the server has no AI settings, and a working one with the service account', async () => {
    const none = await start({}, null);
    expect((await none.adminCheck()).json()).toMatchObject({ ok: false, code: 'ai_not_configured', setup: null });
    await ctx.app.close();
    const ok = await start({ aiVertexProject: 'p', aiVertexRegion: 'europe-west4', aiConfigured: true }, scripted([aiResponse({ text: '{"ok":true}' })]));
    expect((await ok.adminCheck()).json()).toMatchObject({ ok: true, code: null, message: null, region: 'europe-west4', setup: 'service_account' });
  });

  it("checks for a coordinator once the server allows it, with the code only", async () => {
    const { projectCheck, project } = await start(
      { aiVertexApiKey: 'k', aiConfigured: true },
      failing(new AiError('Vertex AI API has not been used in project 123456789', { status: 403 })),
    );
    expect((await projectCheck()).statusCode).toBe(409);
    // The server owner could not switch it on with the model refusing (below): on in the store
    await ctx.store.updateSettings({ aiEnabled: true });
    const res = await projectCheck();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: false, code: 'ai_refused', message: null, setup: null });
    expect(res.body).not.toContain('123456789');
    // A person, not a project token
    expect((await projectCheck(project.adminToken)).statusCode).toBe(403);
    // Not a run: nothing stored
    expect((await ctx.store.listAiRuns(project.projectId, 10)).length).toBe(0);
  });

  it('keeps the AI off when the server owner switches it on and the test request fails, saying why', async () => {
    const refusing = await start({ aiVertexApiKey: 'secret-key', aiConfigured: true }, failing(new AiError('Vertex AI API has not been used in project 42', { status: 403 })));
    const put = (payload: object) => ctx.app.inject({ method: 'PUT', url: '/v1/admin/settings', headers: bearer(refusing.owner.token), payload });
    const res = await put({ aiEnabled: true, aiReportsPerDay: 7 });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'ai_check_failed', check: { ok: false, code: 'ai_refused', message: 'Vertex AI API has not been used in project 42', setup: 'key' } });
    expect(res.body).not.toContain('secret-key');
    // Nothing of the change saved
    expect(await ctx.store.getSettings()).toMatchObject({ aiEnabled: false, aiReportsPerDay: 5 });
    // Switching off, and other settings, need no test
    expect((await put({ aiEnabled: false, aiReportsPerDay: 7 })).statusCode).toBe(200);
    await ctx.app.close();

    const answering = scripted([aiResponse({ text: '{"ok":true}' })]);
    const working = await start({ aiVertexApiKey: 'k', aiConfigured: true }, answering);
    const on = await ctx.app.inject({ method: 'PUT', url: '/v1/admin/settings', headers: bearer(working.owner.token), payload: { aiEnabled: true } });
    expect(on.statusCode).toBe(200);
    expect(answering.requests).toHaveLength(1);
    // Already on: saving again sends nothing
    expect((await ctx.app.inject({ method: 'PUT', url: '/v1/admin/settings', headers: bearer(working.owner.token), payload: { aiEnabled: true } })).statusCode).toBe(200);
    expect(answering.requests).toHaveLength(1);
  });

  it(`sends at most ${CHECKS_PER_MINUTE} a minute on the server`, async () => {
    const { adminCheck } = await start({ aiVertexApiKey: 'k', aiConfigured: true }, createFakeClient());
    for (let i = 0; i < CHECKS_PER_MINUTE; i++) expect((await adminCheck()).statusCode).toBe(200);
    const limited = await adminCheck();
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ error: 'ai_check_limit', retryAfter: expect.any(Number) });
  });

  it('is not offered in local mode', () => {
    expect(LOCAL_OFF_ROUTES).toContain('POST /v1/admin/ai/check');
  });
});
