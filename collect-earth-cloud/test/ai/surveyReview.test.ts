// The AI review of a whole survey in the designer (docs/plans/2026-12-08-survey-review.md, stage 1): the survey sent in
// parts with every text in every language, never a plot, an answer or a person; one run for all the parts; each
// finding kept only when it names something of the survey, its change only when the designer makes it and the survey
// check accepts it, tried on the plots collected.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import { AiError, type AiClient, type AiRequest } from '../../src/ai/client.js';
import { createFakeClient } from '../../src/ai/fake.js';
import { PART_CHARS, reviewOutline, reviewParts, SURVEY_REVIEW_SCHEMA } from '../../src/ai/surveyReview.js';
import { zipCep } from '../../src/cep.js';
import { LOCAL_OFF_ROUTES } from '../../src/local.js';
import { surveyDesign } from '../../src/survey/design.js';
import { newSurvey } from '../../src/survey/templates.js';
import type { SurveyDesign, SurveyDesignAnswer, SurveyLastReviewAnswer, SurveyReviewAnswer } from '../../src/wire/survey.js';
import { FIXTURE_DATE, realDemoCep } from '../fixtures/cep.js';
import { batchRequest, bearer, createProject, envelope, makeContext, setupPlatformAdmin, type TestContext } from '../helpers.js';
import { aiResponse, scripted } from './fakeClient.js';

const basic = readFileSync(fileURLToPath(new URL('../../templates/collect_earth.idm.xml', import.meta.url)));
const template = (t: 'multipurpose' | 'ipcc') => surveyDesign(newSurvey({ template: t, title: 'T', language: 'en', projectId: 'abcdef12', years: { first: 2000, last: 2024 } }).survey);

/** The questions and tables the form asks, by name */
function askedNames(design: SurveyDesign): string[] {
  const asked = (q: { fixed: boolean; formulas: unknown; hidden: boolean; key: boolean }) => !q.fixed && !q.formulas && !q.hidden && !q.key;
  return design.pages.flatMap((p) => p.items.flatMap((i) => (i.kind === 'table' ? [i.name, ...i.columns.filter(asked).map((c) => c.name)] : asked(i) ? [i.name] : [])));
}

describe('the survey in parts', () => {
  it('sends every question and table the form asks once, with every language, in parts that fit', () => {
    for (const design of [template('ipcc'), template('multipurpose'), surveyDesign(basic)]) {
      const { parts, left } = reviewParts(design);
      expect(left).toBe(0);
      const sent: string[] = [];
      for (const part of parts) {
        expect(JSON.stringify(part.content).length).toBeLessThanOrEqual(PART_CHARS + (part.key === 'part1' ? 6000 : 0));
        for (const block of (part.content.cards ?? []) as Array<{ items: Array<{ name: string; kind: string; columns?: Array<{ name: string }> }> }>) {
          for (const i of block.items) sent.push(i.name, ...(i.columns ?? []).map((c) => c.name));
        }
      }
      expect(sent.sort()).toEqual(askedNames(design).sort());
      // The fields Collect Earth fills in are not reviewed
      expect(sent).not.toContain('operator');
      // The survey's title and cards go with the first part; the lists the form shows after the cards
      expect(parts[0]!.content.survey).toMatchObject({ cards: expect.any(Array) });
      expect(parts.some((p) => Array.isArray(p.content.lists))).toBe(true);
    }
    const ipcc = template('ipcc');
    const all = JSON.stringify(reviewParts(ipcc).parts.map((p) => p.content));
    // Every language of a text, and a check's number, condition and message
    expect(all).toContain('"fr":"Utilisation des terres dans la placette 2024"');
    // A value the form calculates is not reviewed (nobody reads it in the form)
    expect(all).not.toContain('"fr":"Utilisation des terres 2024"');
    expect(all).toMatch(/"check":1,"flag":"error"/);
    expect(JSON.stringify(reviewOutline(ipcc))).toContain('"languages":["en","fr","pt","es"]');
  });

  it('cuts a card too long for one part, never a table', () => {
    const design = template('ipcc');
    const { parts } = reviewParts(design, 4000);
    expect(parts.length).toBeGreaterThan(reviewParts(design).parts.length);
    const tables = parts.flatMap((p) => ((p.content.cards ?? []) as Array<{ items: Array<{ kind: string; name: string }> }>).flatMap((b) => b.items.filter((i) => i.kind === 'table').map((i) => i.name)));
    expect(new Set(tables).size).toBe(tables.length);
  });
});

describe('POST /survey/review', () => {
  let ctx: TestContext;
  let client: AiClient = createFakeClient();
  const delegating: AiClient = { generate: (req: AiRequest) => client.generate(req) };
  let owner: { token: string; userId: string };
  let pid: string;
  let design: SurveyDesign;
  const review = (token = owner.token, payload: object = { language: 'en' }) => ctx.app.inject({ method: 'POST', url: `/v1/projects/${pid}/survey/review`, headers: bearer(token), payload });
  const last = async () => (await ctx.app.inject({ method: 'GET', url: `/v1/projects/${pid}/survey/review`, headers: bearer(owner.token) })).json() as SurveyLastReviewAnswer;
  const read = async () => (await ctx.app.inject({ method: 'GET', url: `/v1/projects/${pid}/survey/design`, headers: bearer(owner.token) })).json() as SurveyDesignAnswer;
  const secrets = ['SECRET ANSWER', 'zorbagrill', 'Secret Forest Project', '987654'];

  async function setUp(enabled = true) {
    client = createFakeClient();
    ctx = await makeContext({ aiVertexApiKey: 'test-key', aiConfigured: true }, { ai: { client: delegating } });
    owner = await setupPlatformAdmin(ctx.app);
    expect((await ctx.app.inject({ method: 'PUT', url: '/v1/admin/settings', headers: bearer(owner.token), payload: { aiEnabled: true } })).statusCode).toBe(200);
    const project = await createProject(ctx.app, 'Secret Forest Project');
    pid = project.projectId;
    await ctx.store.addMembership(pid, owner.userId, 'admin');
    if (enabled) expect((await ctx.app.inject({ method: 'PUT', url: `/v1/projects/${pid}/ai`, headers: bearer(owner.token), payload: { enabled: true } })).statusCode).toBe(200);
    const files = unzipSync(realDemoCep());
    delete files['survey_guide.pdf'];
    const entries = new Map(Object.entries(files));
    entries.set('placemark.idm.xml', basic);
    const up = await ctx.app.inject({ method: 'PUT', url: `/v1/projects/${pid}/cep`, headers: { ...bearer(project.adminToken), 'content-type': 'application/zip' }, payload: zipCep(entries, FIXTURE_DATE) });
    expect(up.statusCode, up.body).toBeLessThan(300);
    const records = [
      envelope({ recordKey: '1', operator: 'zorbagrill', summary: { collect_text_id: '1', collect_integer_integer_demo: '987654', collect_text_short_text_demo: 'SECRET ANSWER' } }),
      envelope({ recordKey: '2', operator: 'zorbagrill', summary: { collect_text_id: '2', collect_integer_integer_demo: '12' } }),
    ];
    expect((await batchRequest(ctx.app, pid, project.projectToken, records)).statusCode).toBe(200);
    design = (await read()).design!;
  }

  afterEach(async () => {
    await ctx.app.close();
  });

  it('keeps the findings about the survey, each change checked and tried on the plots; the model never sees an answer or a person', async () => {
    await setUp();
    const sent: AiRequest[] = [];
    const fake = createFakeClient();
    client = { generate: (req) => (sent.push(structuredClone(req)), fake.generate(req)) };
    const res = await review();
    expect(res.statusCode, res.body).toBe(200);
    const answer = res.json() as SurveyReviewAnswer;
    expect(answer).toMatchObject({ revision: (await read()).revision, surveyLanguage: 'en', parts: reviewParts(design).parts.length, failedParts: 0, leftParts: 0 });
    expect(sent.length).toBe(answer.parts);
    for (const r of sent) expect(r.responseSchema).toEqual(SURVEY_REVIEW_SCHEMA);
    for (const r of sent) for (const secret of secrets) expect(JSON.stringify(r)).not.toContain(secret);
    const { findings } = answer;
    // The finding about a question the survey does not have is dropped
    expect(findings.some((f) => f.text.includes('about a question the survey does not have'))).toBe(false);
    expect(findings.map((f) => f.id)).toEqual(findings.map((_, i) => `f${i + 1}`));
    // The most important first
    const order = { high: 0, medium: 1, low: 2 };
    expect(findings.map((f) => order[f.importance])).toEqual([...findings.map((f) => order[f.importance])].sort());
    // A text: the designer's setText, with what it says now and what it would say
    const text = findings.find((f) => f.change?.kind === 'text')!;
    expect(text.change).toMatchObject({ language: expect.any(String), after: expect.stringMatching(/\(test\)$/), effects: [] });
    expect(text.change!.operations[0]).toMatchObject({ op: 'setText', part: 'label', target: { kind: 'node' } });
    expect(text.change!.before).toBe(design.pages.flatMap((p) => p.items).find((i) => i.kind === 'question' && i.id === (text.about as { id: number }).id)!.label[text.change!.language!]);
    // A rule: tried on the plots, one of the two flagged
    const rule = findings.find((f) => f.change?.kind === 'rule')!;
    expect(rule.about).toMatchObject({ kind: 'node', name: 'integer_demo' });
    expect(rule.change!.effects).toContainEqual(expect.objectContaining({ kind: 'ruleFlags', flagged: 1, checked: 2 }));
    // An item: added with its description
    const item = findings.find((f) => f.change?.kind === 'item')!;
    expect(item.change!.operations.map((o) => o.op)).toEqual(['addItem', 'setText']);
    // Advice: no change; a change the survey check refuses: kept as advice, with why
    expect(findings.some((f) => f.change === null && !f.refused && f.text.includes('rename'))).toBe(true);
    expect(findings.find((f) => f.category === 'relevance')).toMatchObject({ change: null, refused: expect.any(String) });
    // One run for the whole review, its tokens summed
    const runs = await ctx.store.listAiRuns(pid, 10);
    expect(runs.filter((r) => r.kind === 'survey_review')).toHaveLength(1);
    expect(runs[0]).toMatchObject({ kind: 'survey_review', status: 'done' });
    expect(runs[0]!.inputTokens).toBeGreaterThan(0);
    // Not one of the AI tab's runs
    expect((await ctx.store.listAiRuns(pid, 10, { exceptViews: true })).some((r) => r.kind === 'survey_review')).toBe(false);
  });

  it('gives the last review, and says when the survey changed since; its changes save as the designer saves them', async () => {
    await setUp();
    expect(await last()).toEqual({ review: null, current: false });
    const answer = (await review()).json() as SurveyReviewAnswer;
    expect(await last()).toEqual({ review: answer, current: true });
    // Every change applies together, as the designer would save them
    const operations = answer.findings.flatMap((f) => f.change?.operations ?? []);
    expect(operations.length).toBeGreaterThan(2);
    const saved = await ctx.app.inject({ method: 'POST', url: `/v1/projects/${pid}/survey/design`, headers: bearer(owner.token), payload: { revision: answer.revision, operations } });
    expect(saved.statusCode, saved.body).toBe(200);
    expect((await read()).design!.lists.find((l) => l.name === 'demo_codelist')!.items.some((i) => i.code === 'fake_other')).toBe(true);
    expect(await last()).toEqual({ review: answer, current: false });
  });

  it('answers with the parts that answered, and fails only when none did', async () => {
    await setUp();
    const parts = reviewParts(design).parts.length;
    expect(parts).toBeGreaterThan(1);
    const fake = createFakeClient();
    let calls = 0;
    client = { generate: (req) => (++calls === 1 ? Promise.reject(new AiError('down', { status: 500 })) : fake.generate(req)) };
    let res = await review();
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ parts, failedParts: 1 });
    client = scripted(Array.from({ length: parts * 2 }, () => aiResponse({ text: null, blocked: true, blockReason: 'SAFETY' })));
    res = await review();
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ error: 'ai_failed', code: 'blocked' });
    expect((await ctx.store.listAiRuns(pid, 1))[0]).toMatchObject({ kind: 'survey_review', status: 'failed', errorCode: 'blocked' });
    // A failed review is not the last one
    expect((await last()).review?.failedParts).toBe(1);
  });

  it('follows the switches and the limits, counts a review once, and refuses a person collecting', async () => {
    await setUp(false);
    expect((await review()).json().error).toBe('ai_not_enabled');
    await ctx.app.inject({ method: 'PUT', url: `/v1/projects/${pid}/ai`, headers: bearer(owner.token), payload: { enabled: true } });
    expect((await review(owner.token, { language: 'xx' })).statusCode).toBe(400);
    // A review of several parts is one of the day's follow-ups and questions
    expect((await ctx.app.inject({ method: 'PUT', url: '/v1/admin/settings', headers: bearer(owner.token), payload: { aiFollowUpsPerDay: 1 } })).statusCode).toBe(200);
    expect((await review()).statusCode).toBe(200);
    expect((await review()).json()).toMatchObject({ error: 'ai_daily_limit' });
    const collector = await ctx.store.createUser({ username: 'collector', passwordHash: 'x', email: null });
    await ctx.store.addMembership(pid, collector.id, 'operator');
    const session = await ctx.store.createSession(collector.id);
    expect((await review(session)).statusCode).toBe(403);
    expect((await ctx.app.inject({ method: 'GET', url: `/v1/projects/${pid}/survey/review`, headers: bearer(session) })).statusCode).toBe(403);
    await ctx.app.inject({ method: 'PUT', url: '/v1/admin/settings', headers: bearer(owner.token), payload: { aiEnabled: false } });
    expect((await review()).json().error).toBe('ai_unavailable');
    expect(LOCAL_OFF_ROUTES).toContain('POST /v1/projects/:pid/survey/review');
    expect(LOCAL_OFF_ROUTES).toContain('GET /v1/projects/:pid/survey/review');
  });

  it('writes a new rule\'s message and item in the language asked, and keeps only languages of the survey for a text', async () => {
    await setUp();
    const part = (findings: unknown[]) => aiResponse({ text: JSON.stringify({ findings }) });
    const parts = reviewParts(design).parts.length;
    client = scripted([
      part([
        { about: { kind: 'question', name: 'integer_demo' }, category: 'check', importance: 'high', text: 'No upper limit.', change: { kind: 'rule', rule: { kind: 'range', flag: 'error', message: 'Como mucho 100', max: { number: 100, inclusive: true } } } },
        { about: { kind: 'question', name: 'integer_demo' }, category: 'translation', importance: 'high', text: 'In a language the survey lacks.', change: { kind: 'text', part: 'label', language: 'de', text: 'Ganze Zahl' } },
        { about: { kind: 'question', name: 'integer_demo' }, category: 'wording', importance: 'low', text: 'The same label again.', change: { kind: 'text', part: 'label', language: 'en', text: design.pages.flatMap((p) => p.items).find((i) => i.kind === 'question' && i.name === 'integer_demo')!.label.en } },
        { about: { kind: 'check', name: 'integer_demo', check: 9 }, category: 'mistake', importance: 'high', text: 'A check it does not have.' },
        { about: { kind: 'item', name: 'demo_codelist', code: 'A' }, category: 'wording', importance: 'medium', text: 'Says more in Spanish.', change: { kind: 'text', part: 'description', language: 'es', text: 'Una descripción nueva.' } },
        { about: { kind: 'question', name: 'integer_demo' }, category: 'structure', importance: 'medium', text: 'Delete it.', change: { kind: 'delete' } },
      ]),
      ...Array.from({ length: parts - 1 }, () => part([])),
    ]);
    const answer = (await review(owner.token, { language: 'en', surveyLanguage: 'es' })).json() as SurveyReviewAnswer;
    const by = (text: string) => answer.findings.find((f) => f.text === text);
    expect(by('No upper limit.')!.change!.operations[0]).toMatchObject({ op: 'addRule', rule: { message: { es: 'Como mucho 100' } } });
    expect(by('Says more in Spanish.')!.change!.operations[0]).toEqual({ op: 'setText', target: { kind: 'item', list: 'demo_codelist', code: 'A' }, part: 'help', language: 'es', text: 'Una descripción nueva.' });
    // A text in a language the survey lacks, a text that changes nothing, a delete: advice only; a check it lacks: dropped
    for (const text of ['In a language the survey lacks.', 'The same label again.', 'Delete it.']) expect(by(text)).toMatchObject({ change: null });
    expect(by('A check it does not have.')).toBeUndefined();
    // Mistakes and translations before checks, of the same importance
    expect(answer.findings.map((f) => f.text)).toEqual(['In a language the survey lacks.', 'No upper limit.', 'Says more in Spanish.', 'Delete it.', 'The same label again.']);
  });
});
