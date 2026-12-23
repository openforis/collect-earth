import { afterEach, describe, expect, it } from 'vitest';
import { analysisModel } from '../../src/analysis.js';
import { reportSystem, reportTurn, REPORT_DRAFT_SCHEMA, validateReportDraft } from '../../src/ai/analysisReports.js';
import { analysisStructure } from '../../src/ai/analysisViews.js';
import type { AiClient, AiRequest } from '../../src/ai/client.js';
import { createFakeClient } from '../../src/ai/fake.js';
import { readCep } from '../../src/cep.js';
import { LOCAL_OFF_ROUTES } from '../../src/local.js';
import { realDemoCep } from '../fixtures/cep.js';
import { batchRequest, bearer, createProject, envelope, makeContext, setupPlatformAdmin, type TestContext } from '../helpers.js';
import { aiResponse, scripted } from './fakeClient.js';

const files = readCep(realDemoCep());
const model = analysisModel(new TextDecoder().decode(files.entries.get(files.surveyPath)!));
const structures = ['plot', 'land_cover'].map((name) => analysisStructure(model, name, 'en', false)!);
const section = (over: Record<string, unknown> = {}) => ({ table: 'plot', title: 'Land use', text: 'The plots by land use.', rows: ['land_use_category'], columns: [], measures: ['plots'], chart: 'hbars', filters: [], order: 'largest', ...over });
const draft = (sections: unknown[], over: Record<string, unknown> = {}) => ({ title: 'Our land', text: 'An introduction.', sections, ...over });

describe('the outline of a report', () => {
  it('keeps the sections whose view can be drawn, each over its own table, once, as many as the length has', () => {
    const out = validateReportDraft(
      draft([
        section(),
        section({ title: 'The same again' }),
        section({ title: 'Made up', rows: ['made_up'] }),
        section({ title: 'No such table', table: 'nowhere' }),
        section({ title: 'In Madrid', filters: [{ column: 'province', op: 'matches', text: 'Madrid' }] }),
        section({ title: 'Cover', table: 'land_cover', rows: ['element'], columns: ['plot.land_use_category'], measures: ['rows'], chart: 'stacked' }),
        section({ title: 'By collector', rows: ['_operator'] }),
        section({ title: 'One too many', rows: ['_saved_week'] }),
      ]),
      structures,
      'short',
    )!;
    expect(out.title).toBe('Our land');
    expect(out.sections.map((s) => [s.table, s.view.title, s.text])).toEqual([
      ['plot', 'Land use', 'The plots by land use.'],
      ['land_cover', 'Cover', 'The plots by land use.'],
      ['plot', 'By collector', 'The plots by land use.'],
    ]);
  });

  it('is none without a section to draw, and has its first section\'s title when it has none', () => {
    for (const bad of [null, 'x', {}, draft([]), draft([section({ rows: ['made_up'] })])]) expect(validateReportDraft(bad, structures, 'long')).toBeNull();
    expect(validateReportDraft(draft([section()], { title: 3, text: undefined }), structures, 'long')).toMatchObject({ title: 'Land use', text: '' });
  });

  it('is asked for with the readers, the length and the questions; the plot\'s questions are sent once', () => {
    const system = reportSystem({ topic: 'change', readers: 'public', length: 'long', language: 'es' });
    expect(system).toContain('8 sections');
    expect(system).toContain('the general public');
    expect(system).toContain('Never state or guess a figure');
    expect(system).toContain('Write every text in Spanish.');
    const turn = reportTurn(structures, { questions: ['land_use_category'] }, '');
    expect(turn).toContain('["land_use_category"]');
    expect(turn).not.toContain('plot.land_use_category');
    expect(turn).not.toContain('request');
  });
});

describe('the reports of a project', () => {
  let ctx: TestContext;
  let client: AiClient = createFakeClient();
  let owner: { token: string; userId: string };
  let pid: string;
  const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', path = '', payload?: unknown, token = owner.token) =>
    ctx.app.inject({ method, url: `/v1/projects/${pid}/analysis/reports${path}`, headers: bearer(token), ...(payload === undefined ? {} : { payload: payload as object }) });
  const wish = (over: Record<string, unknown> = {}) => ({ topic: 'results', readers: 'managers', length: 'medium', questions: [], language: 'en', ...over });
  const report = (over: Record<string, unknown> = {}) => ({ title: 'Our land', text: 'Hello', sections: [{ id: 's1', title: 'Land use', text: '', table: 'plot', language: 'en', config: { plugin: 'X Bar' } }], ...over });

  async function setUp(enabled = true) {
    client = createFakeClient();
    ctx = await makeContext({ aiVertexApiKey: 'test-key', aiConfigured: true }, { ai: { client: { generate: (req: AiRequest) => client.generate(req) } } });
    owner = await setupPlatformAdmin(ctx.app);
    await ctx.app.inject({ method: 'PUT', url: '/v1/admin/settings', headers: bearer(owner.token), payload: { aiEnabled: true } });
    const project = await createProject(ctx.app, 'Secret Forest Project');
    pid = project.projectId;
    await ctx.store.addMembership(pid, owner.userId, 'admin');
    if (enabled) await ctx.app.inject({ method: 'PUT', url: `/v1/projects/${pid}/ai`, headers: bearer(owner.token), payload: { enabled: true } });
    const cep = await ctx.app.inject({ method: 'PUT', url: `/v1/projects/${pid}/cep`, headers: { ...bearer(project.adminToken), 'content-type': 'application/zip' }, payload: realDemoCep() });
    expect(cep.statusCode, cep.body).toBe(200);
    await batchRequest(ctx.app, pid, project.projectToken, [envelope({ recordKey: '1', operator: 'zorbagrill', summary: { collect_code_land_use_category: 'F', collect_text_id: '1', collect_text_comment: 'SECRET ANSWER' } })]);
  }
  const collector = async (username: string) => {
    const user = await ctx.store.createUser({ username, passwordHash: 'x', email: null });
    await ctx.store.addMembership(pid, user.id, 'operator');
    return ctx.store.createSession(user.id);
  };
  afterEach(async () => {
    await ctx.app.close();
  });

  it('are drafted from the survey\'s structure and the coordinator\'s words, the usernames replaced; nothing is saved', async () => {
    await setUp();
    await collector('zorbagrill');
    const fake = scripted([aiResponse({ text: JSON.stringify(draft([section({ text: 'The work of Person B.' })])) })]);
    client = fake;
    const res = await call('POST', '/draft', wish({ questions: ['land_use_category'], request: 'What Zorbagrill did' }));
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ title: 'Our land', sections: [{ table: 'plot', text: 'The work of zorbagrill.', view: { rows: ['land_use_category'], chart: 'hbars' } }] });
    expect(fake.requests[0].responseSchema).toEqual(REPORT_DRAFT_SCHEMA);
    const sent = JSON.stringify(fake.requests[0]);
    expect(sent).toContain('What Person B did');
    for (const secret of ['orbagrill', 'SECRET ANSWER', 'Secret Forest Project']) expect(sent).not.toContain(secret);
    expect(await ctx.store.listAiRuns(pid, 10)).toMatchObject([{ kind: 'views', status: 'done' }]);
    expect((await call('GET')).json()).toEqual({ reports: [] });
  });

  it('are refused a draft for a wish that is none, a collector, and a project with the assistant off', async () => {
    await setUp();
    for (const bad of [{ topic: 'x' }, { readers: 'x' }, { length: 'x' }, { language: 'xx' }, { questions: ['made_up'] }, { questions: 'x' }, { topic: 'other' }, { request: 'x'.repeat(501) }]) {
      expect((await call('POST', '/draft', wish(bad))).statusCode, JSON.stringify(bad)).toBe(400);
    }
    expect(await ctx.store.listAiRuns(pid, 10)).toEqual([]);
    expect((await call('POST', '/draft', wish(), await collector('ana'))).statusCode).toBe(403);
    client = scripted([aiResponse({ text: JSON.stringify(draft([])) })]);
    expect((await call('POST', '/draft', wish())).json()).toMatchObject({ error: 'ai_failed', code: 'invalid_answer' });
    await ctx.app.close();
    await setUp(false);
    expect((await call('POST', '/draft', wish())).json()).toMatchObject({ error: 'ai_not_enabled' });
  });

  it('are saved, changed and deleted by coordinators; one changed by someone else meanwhile is not overwritten', async () => {
    await setUp();
    const made = (await call('POST', '', report())).json();
    expect(made.reports).toMatchObject([{ id: made.id, title: 'Our land', savedBy: 'owner', sections: [{ id: 's1', config: { plugin: 'X Bar' } }] }]);
    const { savedAt } = made.reports[0];
    const changed = await call('PUT', `/${made.id}`, report({ title: 'Our forests', basedOn: savedAt }));
    expect(changed.json().reports).toMatchObject([{ id: made.id, title: 'Our forests' }]);
    // from the version opened before that change
    const late = await call('PUT', `/${made.id}`, report({ title: 'Lost', basedOn: savedAt }));
    expect([late.statusCode, late.json().error]).toEqual([409, 'report_changed']);
    expect((await call('GET')).json().reports).toMatchObject([{ title: 'Our forests' }]);
    expect((await call('PUT', '/nowhere', report({ basedOn: 1 }))).statusCode).toBe(404);
    expect((await call('DELETE', '/nowhere')).statusCode).toBe(404);
    expect((await call('DELETE', `/${made.id}`)).json()).toEqual({ reports: [] });
  });

  it('are refused when they are not reports, and to collectors', async () => {
    await setUp();
    const [s] = report().sections;
    for (const bad of [{ title: ' ' }, { title: 'x'.repeat(121) }, { text: 3 }, { sections: [] }, { sections: [{ ...s, title: '' }] }, { sections: [{ ...s, config: [] }] }, { sections: Array(31).fill(s) }]) {
      expect((await call('POST', '', report(bad))).statusCode, JSON.stringify(bad)).toBe(400);
    }
    expect((await call('POST', '', report({ sections: [{ ...s, config: { x: 'y'.repeat(300_000) } }] }))).statusCode).toBe(413);
    // two sections of the same id are told apart
    const two = (await call('POST', '', report({ sections: [s, s] }))).json().reports[0].sections;
    expect(two[0].id).not.toBe(two[1].id);
    const ana = await collector('ana');
    for (const res of [await call('GET', '', undefined, ana), await call('POST', '', report(), ana), await call('PUT', '/x', report(), ana), await call('DELETE', '/x', undefined, ana)]) expect(res.statusCode).toBe(403);
  });

  it('are off in the local mode', () => {
    expect(LOCAL_OFF_ROUTES).toContain('POST /v1/projects/:pid/analysis/reports/draft');
    expect(LOCAL_OFF_ROUTES).toContain('POST /v1/projects/:pid/analysis/reports');
  });
});
