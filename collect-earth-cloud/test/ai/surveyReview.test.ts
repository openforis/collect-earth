// The AI review of a whole survey in the designer (docs/plans/2026-12-08-survey-review.md, stage 1): the survey sent in
// parts with every text in every language, never a plot, an answer or a person; one run for all the parts; each
// finding kept only when it names something of the survey, its change only when the designer makes it and the survey
// check accepts it, tried on the plots collected.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiError, type AiClient, type AiRequest, type AiResponse } from '../../src/ai/client.js';
import { createFakeClient } from '../../src/ai/fake.js';
import { askParts, LIST_PART_CHARS, PART_CHARS, reviewOutline, reviewParts, salvageFindings, surveyAskSystem, surveyReviewSystem, SURVEY_ASK_SCHEMA, SURVEY_REVIEW_SCHEMA, SURVEY_SUMMARY_SCHEMA } from '../../src/ai/surveyReview.js';
import { zipCep } from '../../src/cep.js';
import { LOCAL_OFF_ROUTES } from '../../src/local.js';
import { surveyDesign } from '../../src/survey/design.js';
import { RANGES_RULE, writeQuestionsSystem } from '../../src/ai/surveyHelp.js';
import { newSurvey } from '../../src/survey/templates.js';
import { reviewed, reviewFindings, reviewHashes } from '../../src/routes/surveyReview.js';
import type { SurveyAskAnswer, SurveyDesign, SurveyDesignAnswer, SurveyLastReviewAnswer, SurveyReviewAnswer } from '../../src/wire/survey.js';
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
        // Lists in smaller parts: most findings are about their items
        expect(JSON.stringify(part.content).length).toBeLessThanOrEqual(('lists' in part.content ? LIST_PART_CHARS : PART_CHARS) + (part.key === 'part1' ? 6000 : 0));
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

  it('names in the outline the fields nobody answers, which checks and conditions use: none is called missing', () => {
    const outline = reviewOutline(template('multipurpose'));
    const change = (outline.cards as Array<{ items: Array<{ name: string; notAsked?: string[] }> }>).flatMap((c) => c.items).find((i) => i.name === 'change');
    // Its key and its calculated, hidden columns (the table's checks and conditions name to_lu and change_num)
    expect(change?.notAsked).toEqual(expect.arrayContaining(['change_num', 'to_lu', 'from_lu_actual']));
    expect(outline.hidden).toEqual(expect.arrayContaining(['operator', 'actively_saved']));
    expect(surveyReviewSystem('en', 'en')).toContain('A name found there exists');
    expect(surveyAskSystem('en', 'en')).toContain('A name found there exists');
  });

  it('says code lists rather than numbers, in the same strict ranges as the new attributes, never by changing a kind', () => {
    const review = surveyReviewSystem('en', 'en');
    expect(review).toContain('code lists rather than numbers');
    expect(review).toContain(RANGES_RULE);
    expect(writeQuestionsSystem('en', 'en', 'section')).toContain(RANGES_RULE);
    expect(RANGES_RULE).toContain('A percentage (a cover, a share of the plot) is always the ten classes "1-10", "11-20", ... "91-100"');
    expect(review).toContain('Report it as a finding without a change');
    // A change request is not a review: it is not told to look for numbers
    expect(surveyAskSystem('en', 'en')).not.toContain('code lists rather than numbers');
  });

  it("names a table's column by its table: two tables can each have a column of the same name", async () => {
    const survey = newSurvey({ template: 'ipcc', title: 'T', language: 'en', projectId: 'abcdef12', years: { first: 2000, last: 2024 } }).survey;
    const design = surveyDesign(survey);
    const sent = JSON.stringify(reviewParts(design).parts.map((p) => p.content));
    expect(sent).toContain('"ref":"land_cover/coverage"');
    expect(sent).toContain('"ref":"land_use/coverage"');
    const about = (name: string) => ({ about: { kind: 'question', name }, category: 'wording', importance: 'low', text: name });
    const findings = await reviewFindings([{ findings: [about('coverage'), about('land_use/coverage'), about('land_cover/coverage'), about('element')] }], reviewed(design, Buffer.from(survey), [], 'en'));
    // "coverage" alone could be either: dropped; each ref names its own; a name only one question has is enough
    expect(findings.map((f) => [f.text, f.about])).toEqual([
      ['land_use/coverage', { kind: 'node', id: 63368, name: 'coverage' }],
      ['land_cover/coverage', { kind: 'node', id: 17, name: 'coverage' }],
      ['element', { kind: 'node', id: 16, name: 'element' }],
    ]);
  });

  it("keeps the answer's schema flat: Gemini refused the review's first one, rule and condition nested in it", () => {
    const depth = (v: unknown): number => (v && typeof v === 'object' ? 1 + Math.max(0, ...Object.values(v).map(depth)) : 0);
    for (const schema of [SURVEY_REVIEW_SCHEMA, SURVEY_ASK_SCHEMA, SURVEY_SUMMARY_SCHEMA]) {
      expect(depth(schema)).toBeLessThanOrEqual(9);
      // No field named as a keyword of JSON Schema
      const names: string[] = [];
      const walk = (v: unknown) => {
        if (!v || typeof v !== 'object') return;
        const o = v as Record<string, unknown>;
        if (o.properties && typeof o.properties === 'object') names.push(...Object.keys(o.properties));
        Object.values(o).forEach(walk);
      };
      walk(schema);
      expect(names.filter((n) => ['required', 'type', 'properties', 'items', 'enum'].includes(n))).toEqual([]);
      // The findings: no limit on the array, one flat object of required fields (Gemini refused optional nested ones)
      const findings = (schema.properties as Record<string, { maxItems?: number; items: { properties: Record<string, { type: string }>; required: string[] } }>).findings;
      if (!findings) continue; // the summary's
      expect(findings.maxItems).toBeUndefined();
      expect(Object.values(findings.items.properties).every((p) => p.type !== 'object' && p.type !== 'array')).toBe(true);
      expect([...findings.items.required].sort()).toEqual(Object.keys(findings.items.properties).sort());
    }
  });

  it('sends a list too long for one part in pieces that say so, each with the whole list\'s first level', () => {
    const lists = reviewParts(template('ipcc')).parts.flatMap((p) => (p.content.lists ?? []) as Array<{ name: string; piece?: string; firstLevelItems?: string[]; items: Array<{ code: string }> }>);
    const pieces = lists.filter((l) => l.name === 'land_uses');
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.map((p) => p.piece)).toEqual(pieces.map((_, i) => `${i + 1} of ${pieces.length}`));
    for (const p of pieces) expect(p.firstLevelItems).toEqual(expect.arrayContaining([expect.stringMatching(/^F: /), expect.stringMatching(/^O: /)]));
    // A list that fits is sent whole, without either
    expect(lists.find((l) => l.name === 'plot_type')).not.toHaveProperty('piece');
  });

  it('sends every check with its messages in every language in a part of its own', () => {
    const parts = reviewParts(template('ipcc')).parts;
    const checks = parts.flatMap((p) => (p.content.checksOfTheSurvey ?? []) as Array<{ ref?: string; name: string; checks: Array<{ check: number; checks: string; message?: Record<string, string> }> }>);
    const coverage = checks.find((c) => c.ref === 'land_cover/coverage')!;
    expect(coverage.checks[0]).toMatchObject({ check: 1, checks: expect.stringContaining('>=80'), message: { en: expect.any(String), es: expect.any(String), fr: expect.any(String), pt: expect.any(String) } });
    expect(parts.at(-1)!.content).toHaveProperty('checksOfTheSurvey');
  });

  it('keeps "<" and ">" in what a finding says', async () => {
    const survey = newSurvey({ template: 'multipurpose', title: 'T', language: 'en', projectId: 'abcdef12', years: { first: 2000, last: 2024 } }).survey;
    const design = surveyDesign(survey);
    const findings = await reviewFindings([{ findings: [{ about: { kind: 'survey' }, category: 'mistake', importance: 'high', text: 'The check change_yr < base_year names <Forest type I>.' }] }], reviewed(design, Buffer.from(survey), [], 'en'));
    expect(findings[0]!.text).toBe('The check change_yr < base_year names <Forest type I>.');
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
  const start = (token = owner.token, payload: object = { language: 'en' }) => ctx.app.inject({ method: 'POST', url: `/v1/projects/${pid}/survey/review`, headers: bearer(token), payload });
  const last = async () => (await ctx.app.inject({ method: 'GET', url: `/v1/projects/${pid}/survey/review`, headers: bearer(owner.token) })).json() as SurveyLastReviewAnswer;
  /**
   * A review started (202), then waited for to its end in the background, and read as the page reads it: the review
   * (as 200), or the model's failure (as the 502 it was before the review went to the background); a refusal as it came
   */
  const review = async (token = owner.token, payload: object = { language: 'en' }) => {
    const res = await start(token, payload);
    if (res.statusCode !== 202) return { statusCode: res.statusCode, body: res.body, json: () => res.json() };
    await ctx.app.aiRuns.idle();
    const got = await last();
    const body = got.failed
      ? { error: 'ai_failed', code: got.failed.code, reason: got.failed.reason, ...(got.failed.modelStatus !== undefined ? { modelStatus: got.failed.modelStatus } : {}) }
      : got.review;
    const text = JSON.stringify(body);
    return { statusCode: got.failed ? 502 : 200, body: text, json: () => JSON.parse(text) };
  };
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
    // Each part, then the summary of the survey from its outline
    expect(sent.length).toBe(answer.parts + 1);
    for (const r of sent.slice(0, -1)) expect(r.responseSchema).toEqual(SURVEY_REVIEW_SCHEMA);
    expect(sent.at(-1)!.responseSchema).toEqual(SURVEY_SUMMARY_SCHEMA);
    expect(answer.summary).toMatch(/land use/);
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
    expect(await last()).toEqual({ review: null, current: false, running: null, failed: null });
    const answer = (await review()).json() as SurveyReviewAnswer;
    expect(await last()).toEqual({ review: answer, current: true, running: null, failed: null });
    // Every change applies together, as the designer would save them
    const operations = answer.findings.flatMap((f) => f.change?.operations ?? []);
    expect(operations.length).toBeGreaterThan(2);
    const saved = await ctx.app.inject({ method: 'POST', url: `/v1/projects/${pid}/survey/design`, headers: bearer(owner.token), payload: { revision: answer.revision, operations } });
    expect(saved.statusCode, saved.body).toBe(200);
    expect((await read()).design!.lists.find((l) => l.name === 'demo_codelist')!.items.some((i) => i.code === 'fake_other')).toBe(true);
    expect(await last()).toEqual({ review: answer, current: false, running: null, failed: null });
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
    // Why it failed, by the part's number: the server's code and the model's status, never its words
    expect((res.json() as SurveyReviewAnswer).partFailures).toEqual([{ part: 1, failed: 'ai_unavailable', status: 500 }]);
    const firstFindings = (res.json() as SurveyReviewAnswer).findings.length;
    // Reviewed again: only the part that failed is asked (the others' answers and the summary are kept)
    const again: AiRequest[] = [];
    client = { generate: (req) => (again.push(req), fake.generate(req)) };
    res = await review();
    expect(res.json()).toMatchObject({ parts, failedParts: 0, partFailures: [] });
    expect(again).toHaveLength(1);
    expect(again[0]!.responseSchema).toEqual(SURVEY_REVIEW_SCHEMA);
    expect((res.json() as SurveyReviewAnswer).findings.length).toBeGreaterThanOrEqual(firstFindings);
    // Every part answered: reviewed again, the survey is reviewed afresh; every part failing is the model's failure
    client = scripted(Array.from({ length: parts * 2 + 2 }, () => aiResponse({ text: null, blocked: true, blockReason: 'SAFETY' })));
    res = await review();
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ error: 'ai_failed', code: 'blocked' });
    expect((await ctx.store.listAiRuns(pid, 1))[0]).toMatchObject({ kind: 'survey_review', status: 'failed', errorCode: 'blocked' });
    // A failed review is not the last one: the one before it is shown, with the failure
    const now = await last();
    expect(now.review?.failedParts).toBe(0);
    expect(now.failed).toMatchObject({ code: 'blocked', reason: expect.any(String) });
  });

  /** A client whose answers wait until let go (the first asked first): a review seen while it goes on */
  function held() {
    const fake = createFakeClient();
    const waiting: Array<() => void> = [];
    const asked: AiRequest[] = [];
    const heldClient: AiClient = { generate: (req) => (asked.push(req), new Promise<AiResponse>((resolve) => waiting.push(() => resolve(fake.generate(req))))) };
    return {
      client: heldClient,
      asked,
      /** The next answer let go, once its call was made */
      next: async () => {
        await vi.waitFor(() => expect(waiting.length).toBeGreaterThan(0));
        waiting.shift()!();
      },
      /** Every answer let go until the review has ended */
      all: async () => {
        const pump = setInterval(() => waiting.splice(0).forEach((go) => go()), 5);
        await ctx.app.aiRuns.idle();
        clearInterval(pump);
      },
    };
  }

  it('answers at once and goes on in the background: its findings shown as each part ends, one review at a time', async () => {
    await setUp();
    const parts = reviewParts(design).parts.length;
    expect(parts).toBeGreaterThan(1);
    const h = held();
    client = h.client;
    const res = await start();
    expect(res.statusCode, res.body).toBe(202);
    const started = res.json() as SurveyLastReviewAnswer;
    expect(started).toMatchObject({ current: true, failed: null, running: { parts, done: 0, startedBy: expect.any(String), startedAt: expect.any(Number) } });
    expect(started.review).toMatchObject({ parts, pendingParts: parts, failedParts: 0, findings: [] });
    // One at a time: another review waits for this one
    expect((await start()).statusCode).toBe(409);
    // Its calls all at once: every part and the summary asked before any answers, each with up to 4 minutes
    await vi.waitFor(() => expect(h.asked).toHaveLength(parts + 1));
    expect(h.asked[0]!.timeoutMs).toBeGreaterThan(230_000);
    expect(h.asked[0]!.timeoutMs).toBeLessThanOrEqual(240_000);
    await h.next();
    await vi.waitFor(async () => expect((await last()).running?.done).toBe(1));
    expect((await last()).review?.pendingParts).toBe(parts - 1);
    await h.all();
    const end = await last();
    expect(end).toMatchObject({ running: null, failed: null, current: true });
    expect(end.review).toMatchObject({ parts, failedParts: 0, reviewedAt: started.review!.reviewedAt });
    expect(end.review!.pendingParts).toBeUndefined();
    expect(end.review!.findings.length).toBeGreaterThan(0);
    // The bell and the Progress tab say it ended, with its suggestions; each review a card of its own
    const attention = async () =>
      (await ctx.app.inject({ method: 'GET', url: `/v1/projects/${pid}/attention`, headers: bearer(owner.token) })).json() as { items: Array<{ key: string; item: { kind: string } }> };
    const card = (await attention()).items.find((i) => i.item.kind === 'surveyReviewed');
    expect(card?.item).toEqual({ kind: 'surveyReviewed', count: end.review!.findings.length, reviewedAt: end.review!.reviewedAt, failedParts: 0 });
    // A review with nothing to suggest has no card
    client = scripted([...Array.from({ length: parts }, () => aiResponse({ text: JSON.stringify({ findings: [] }) })), aiResponse({ text: JSON.stringify({ summary: 'A survey.' }) })]);
    await review();
    expect((await attention()).items.some((i) => i.item.kind === 'surveyReviewed')).toBe(false);
  });

  it('keeps what a review interrupted had reviewed, and reviewing again asks only the rest', async () => {
    await setUp();
    const parts = reviewParts(design).parts.length;
    const h = held();
    client = h.client;
    expect((await start()).statusCode).toBe(202);
    await h.next();
    await vi.waitFor(async () => expect((await last()).running?.done).toBe(1));
    // The server stops: the review is ended as interrupted, with what it had
    await ctx.app.aiRuns.close();
    const stoppedAt = await last();
    expect(stoppedAt).toMatchObject({ running: null, failed: null });
    expect(stoppedAt.review).toMatchObject({ parts, failedParts: parts - 1 });
    expect(stoppedAt.review!.pendingParts).toBeUndefined();
    expect(stoppedAt.review!.partFailures).toEqual(Array.from({ length: parts - 1 }, (_, i) => ({ part: i + 2, failed: 'interrupted' })));
    // Its calls coming back after change nothing
    await h.all();
    expect((await last()).review).toEqual(stoppedAt.review);
    // Reviewed again: the parts not reviewed, and the summary that had not come
    const asked: AiRequest[] = [];
    const fake = createFakeClient();
    client = { generate: (req) => (asked.push(req), fake.generate(req)) };
    const again = (await review()).json() as SurveyReviewAnswer;
    expect(again).toMatchObject({ parts, failedParts: 0, partFailures: [] });
    expect(asked).toHaveLength(parts - 1 + 1);
    expect(asked.at(-1)!.responseSchema).toEqual(SURVEY_SUMMARY_SCHEMA);
    expect(again.summary).toMatch(/land use/);
  });

  it('shows a review another server runs, and ends it as interrupted once past its deadline', async () => {
    await setUp();
    const { revision } = await read();
    const stored = (pending: number) => ({
      result: { revision, reviewedAt: 1, surveyLanguage: 'en', summary: null, findings: [], parts: 2, failedParts: 0, partFailures: [], leftParts: 0, pendingParts: pending },
      pseudonyms: {},
      plots: {},
      reuse: { revision, language: 'en', surveyLanguage: 'en', parts: [{ hash: 'a', output: { findings: [] } }, { hash: 'b', output: null }], summary: null },
    });
    const window = (now: number) => ({ now, staleBefore: 0, dayStart: 0, monthStart: 0, reportsPerDay: 99, followUpsPerDay: 99, monthlyTokens: 1e9 });
    // Started 10 minutes ago elsewhere, one part of two reviewed: past its deadline, it is ended here
    const old = await ctx.store.startAiRun(pid, { kind: 'survey_review', startedBy: owner.userId, model: 'm' }, window(Date.now() - 10 * 60_000));
    if (!old.ok) throw new Error('not started');
    await ctx.store.updateAiRun(pid, old.run.id, { inputTokens: 5, outputTokens: 5, toolCalls: [], result: stored(1) });
    const ended = await last();
    expect(ended).toMatchObject({ running: null, failed: null, review: { failedParts: 1, partFailures: [{ part: 2, failed: 'interrupted' }] } });
    expect(await ctx.store.getAiRun(pid, old.run.id)).toMatchObject({ status: 'failed', errorCode: 'interrupted' });
    // Started a minute ago elsewhere: shown as going on
    const recent = await ctx.store.startAiRun(pid, { kind: 'survey_review', startedBy: owner.userId, model: 'm' }, window(Date.now() - 60_000));
    if (!recent.ok) throw new Error('not started');
    await ctx.store.updateAiRun(pid, recent.run.id, { inputTokens: 5, outputTokens: 5, toolCalls: [], result: stored(1) });
    expect(await last()).toMatchObject({ running: { parts: 2, done: 1 }, review: { pendingParts: 1 } });
    expect(await ctx.store.getAiRun(pid, recent.run.id)).toMatchObject({ status: 'running' });
  });

  it("asks again only what a part is asked with that changed: its content, the survey's structure, the instructions", () => {
    const d = template('multipurpose');
    const hashes = (x: SurveyDesign, language: 'en' | 'fr' = 'en', surveyLanguage = 'en') => reviewHashes(x, reviewParts(x).parts, language, surveyLanguage);
    const before = hashes(d);
    expect(new Set(before.parts).size).toBe(before.parts.length);
    // A label of one question: its part only, and the summary (the outline has the labels)
    const relabelled = structuredClone(d);
    const question = relabelled.pages[0]!.items.find((i) => i.kind === 'question')!;
    question.label = { ...question.label, en: 'Another label' };
    const after = hashes(relabelled);
    const changed = after.parts.filter((h, i) => h !== before.parts[i]).length;
    expect(changed).toBe(1);
    expect(after.outline).not.toBe(before.outline);
    // A name: every part (checks and conditions name them)
    const renamed = structuredClone(d);
    renamed.pages[0]!.items.find((i) => i.kind === 'question')!.name = 'another_name';
    expect(hashes(renamed).parts.filter((h, i) => h === before.parts[i])).toEqual([]);
    // Other languages of the explanations or of the new texts: every part
    expect(hashes(d, 'fr').parts.filter((h, i) => h === before.parts[i])).toEqual([]);
    expect(hashes(d, 'en', 'es').parts.filter((h, i) => h === before.parts[i])).toEqual([]);
    expect(hashes(d)).toEqual(before);
  });

  it('thinks medium over each part, or as a review asks (to compare); its answers kept only for a review asked the same', async () => {
    await setUp();
    const parts = reviewParts(design).parts.length;
    const asked: AiRequest[] = [];
    const fake = createFakeClient();
    client = { generate: (req) => (asked.push(req), fake.generate(req)) };
    await review();
    expect(asked.slice(0, parts).map((r) => r.thinking)).toEqual(Array(parts).fill('medium'));
    asked.length = 0;
    await review(owner.token, { language: 'en', thinking: 'low', fresh: true });
    const partCalls = asked.filter((r) => r.responseSchema === SURVEY_REVIEW_SCHEMA);
    expect(partCalls.map((r) => r.thinking)).toEqual(Array(parts).fill('low'));
    // All at once: the parts and the summary in one round
    expect(asked).toHaveLength(parts + 1);
    const hashes = (thinking?: 'low' | 'medium') => reviewHashes(design, reviewParts(design).parts, 'en', 'en', thinking).parts;
    expect(hashes('low').filter((h, i) => h === hashes()[i])).toEqual([]);
    expect(hashes('medium')).toEqual(hashes());
  });

  it('after a change of the survey, asks only the parts it changed; asked fresh, every part', async () => {
    await setUp();
    const parts = reviewParts(design).parts.length;
    const asked: AiRequest[] = [];
    const fake = createFakeClient();
    client = { generate: (req) => (asked.push(req), fake.generate(req)) };
    const first = (await review()).json() as SurveyReviewAnswer;
    expect(asked).toHaveLength(parts + 1);
    expect(first.reusedParts).toBeUndefined();
    // One label changed in the designer
    const now = await read();
    const question = now.design!.pages.flatMap((p) => p.items).find((i) => i.kind === 'question')!;
    const saved = await ctx.app.inject({
      method: 'POST',
      url: `/v1/projects/${pid}/survey/design`,
      headers: bearer(owner.token),
      payload: { revision: now.revision, operations: [{ op: 'setText', target: { kind: 'node', id: question.id }, part: 'label', language: 'en', text: 'A label changed' }] },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const changedParts = reviewHashes((await read()).design!, reviewParts((await read()).design!).parts, 'en', 'en').parts.filter((h, i) => h !== reviewHashes(design, reviewParts(design).parts, 'en', 'en').parts[i]).length;
    // Its card's part (and the checks' part, which names a check's question by its label, when it has checks)
    expect(changedParts).toBeGreaterThan(0);
    expect(changedParts).toBeLessThan(parts);
    asked.length = 0;
    const second = (await review()).json() as SurveyReviewAnswer;
    // That part and the summary (its outline has the labels); the others' findings kept, checked on the survey now
    expect(asked).toHaveLength(changedParts + 1);
    expect(second).toMatchObject({ parts, failedParts: 0, reusedParts: parts - changedParts, revision: (await read()).revision });
    expect(second.findings.length).toBeGreaterThan(0);
    // The same survey reviewed whole: asked again, afresh
    asked.length = 0;
    expect((await review()).json()).toMatchObject({ parts, failedParts: 0 });
    expect(asked).toHaveLength(parts + 1);
    // And asked fresh after a change: every part
    const again = await read();
    await ctx.app.inject({ method: 'POST', url: `/v1/projects/${pid}/survey/design`, headers: bearer(owner.token), payload: { revision: again.revision, operations: [{ op: 'setText', target: { kind: 'node', id: question.id }, part: 'label', language: 'en', text: 'Changed again' }] } });
    asked.length = 0;
    const fresh = (await review(owner.token, { language: 'en', fresh: true })).json() as SurveyReviewAnswer;
    expect(asked).toHaveLength(parts + 1);
    expect(fresh.reusedParts).toBeUndefined();
  });

  it('keeps the findings written whole of a part cut off for want of tokens, without asking it again', async () => {
    await setUp();
    const parts = reviewParts(design).parts.length;
    const fake = createFakeClient();
    const whole = (await review()).json() as SurveyReviewAnswer;
    // The first part's answer cut in its last finding (a model that keeps writing runs out of tokens)
    const asked: string[] = [];
    const counts = { written: 0, kept: 0 };
    let cutDone = false;
    client = {
      generate: async (req) => {
        asked.push(req.turns[0]!.text!);
        const res = await fake.generate(req);
        const written = req.responseSchema === SURVEY_REVIEW_SCHEMA ? (JSON.parse(res.text!) as { findings: unknown[] }).findings.length : 0;
        if (cutDone || written < 2) return res;
        cutDone = true;
        const text = res.text!;
        const partialText = text.slice(0, text.lastIndexOf('{"about"') + 20);
        Object.assign(counts, { written, kept: salvageFindings(partialText)?.findings.length ?? 0 });
        return aiResponse({ text: null, blocked: true, blockReason: 'MAX_TOKENS', partialText });
      },
    };
    const cut = await review();
    expect(cut.statusCode, cut.body).toBe(200);
    const answer = cut.json() as SurveyReviewAnswer;
    expect(answer).toMatchObject({ parts, failedParts: 0, partFailures: [] });
    // Asked once each (the parts and the summary): the part cut off was not asked again
    expect(asked).toHaveLength(parts + 1);
    // Its findings but the one cut kept
    expect(cutDone).toBe(true);
    expect(counts.kept).toBe(counts.written - 1);
    expect(answer.findings.length).toBeGreaterThan(0);
    expect(answer.findings.length).toBeLessThanOrEqual(whole.findings.length);

    // Nothing whole before the cut: not asked again (it starts with the most tokens a call has), said with the failure
    let first: string | null = null;
    const sent: Array<{ turn: string; tokens: number }> = [];
    client = {
      generate: async (req) => {
        const turn = req.turns[0]!.text!;
        sent.push({ turn, tokens: req.maxOutputTokens });
        if (first === null) {
          first = turn;
          return aiResponse({ text: null, blocked: true, blockReason: 'MAX_TOKENS', partialText: '{"findings":[{"about":"it' });
        }
        return fake.generate(req);
      },
    };
    const late = (await review()).json() as SurveyReviewAnswer;
    expect(late.partFailures).toEqual([{ part: 1, failed: 'blocked', stopped: 'MAX_TOKENS' }]);
    expect(sent.filter((c) => c.turn === first)).toHaveLength(1);
    // Every part with room for its findings and the model's thinking
    expect(sent.slice(0, parts).map((c) => c.tokens)).toEqual(Array(parts).fill(16_384));
  });

  it('reads the findings written whole from an answer cut off', () => {
    const one = { about: 'item', name: 'a', text: 'Says "{x}" and \\ a back slash' };
    const two = { about: 'list', name: 'b', text: 'Has ] and } in it' };
    const head = `{"findings": [${JSON.stringify(one)}, ${JSON.stringify(two)}`;
    expect(salvageFindings(`${head}, {"about":"car`)).toEqual({ findings: [one, two] });
    expect(salvageFindings(`${head}]}`)).toEqual({ findings: [one, two] });
    expect(salvageFindings('{"findings":[{"about":"car')).toBeNull();
    expect(salvageFindings('{"summary":"x"')).toBeNull();
    // A model repeating itself: at most so many kept
    expect(salvageFindings(`{"findings":[${Array.from({ length: 60 }, () => JSON.stringify(one)).join(',')}`)?.findings).toHaveLength(25);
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

  // Ask for a change (stage 3)
  const ask = (text: string, token = owner.token) => ctx.app.inject({ method: 'POST', url: `/v1/projects/${pid}/survey/ask`, headers: bearer(token), payload: { language: 'en', surveyLanguage: 'en', text } });

  it('asks for a change in words: the whole survey and the request sent once, never an answer; the changes checked as the review\'s', async () => {
    await setUp();
    const sent: AiRequest[] = [];
    const fake = createFakeClient();
    client = { generate: (req) => (sent.push(structuredClone(req)), fake.generate(req)) };
    const res = await ask('Make the labels shorter');
    expect(res.statusCode, res.body).toBe(200);
    const answer = res.json() as SurveyAskAnswer;
    expect(sent).toHaveLength(1);
    expect(sent[0]!.responseSchema).toEqual(SURVEY_ASK_SCHEMA);
    for (const secret of secrets) expect(JSON.stringify(sent[0])).not.toContain(secret);
    expect(sent[0]!.turns[0]!.text).toContain('{"request":"Make the labels shorter"}');
    expect(answer).toMatchObject({ revision: (await read()).revision, request: 'Make the labels shorter', reply: expect.stringContaining('shorter'), partial: false });
    // One change per language of the label, each a text with what it says now
    expect(answer.findings.length).toBe(design.languages.length);
    expect(answer.findings.map((f) => f.id)).toEqual(answer.findings.map((_, i) => `a${i + 1}`));
    expect(answer.findings.every((f) => f.change?.kind === 'text' && f.change.after!.endsWith('(shorter)'))).toBe(true);
    // Applied together, as the designer saves them
    const saved = await ctx.app.inject({ method: 'POST', url: `/v1/projects/${pid}/survey/design`, headers: bearer(owner.token), payload: { revision: answer.revision, operations: answer.findings.flatMap((f) => f.change!.operations) } });
    expect(saved.statusCode, saved.body).toBe(200);
    // A check: tried on the plots; a request nothing can do: a reply and no change
    const check = (await ask('Add a check on the number')).json() as SurveyAskAnswer;
    expect(check.findings[0]!.change!.effects).toContainEqual(expect.objectContaining({ kind: 'ruleFlags', flagged: 1, checked: 2 }));
    expect((await ask('Write me a poem')).json()).toMatchObject({ findings: [], reply: expect.stringContaining('nothing') });
    // One run each, of the designer's help
    expect((await ctx.store.listAiRuns(pid, 10)).filter((r) => r.kind === 'survey')).toHaveLength(3);
  });

  it('refuses an empty or too long request, follows the switches, and is off in local mode', async () => {
    await setUp(false);
    expect((await ask('Shorter labels')).json().error).toBe('ai_not_enabled');
    await ctx.app.inject({ method: 'PUT', url: `/v1/projects/${pid}/ai`, headers: bearer(owner.token), payload: { enabled: true } });
    expect((await ask('   ')).statusCode).toBe(400);
    expect((await ask('x'.repeat(1001))).statusCode).toBe(400);
    const collector = await ctx.store.createUser({ username: 'collector', passwordHash: 'x', email: null });
    await ctx.store.addMembership(pid, collector.id, 'operator');
    expect((await ask('Shorter labels', await ctx.store.createSession(collector.id))).statusCode).toBe(403);
    expect(LOCAL_OFF_ROUTES).toContain('POST /v1/projects/:pid/survey/ask');
    // The templates' surveys are sent whole
    expect(askParts(template('ipcc')).partial).toBe(false);
  });

  it('reads a rule and a condition written as JSON text, an item beside them, and says the model\'s HTTP status when it refuses', async () => {
    await setUp();
    const parts = reviewParts(design).parts.length;
    const part = (findings: unknown[]) => aiResponse({ text: JSON.stringify({ findings }) });
    client = scripted([
      part([
        { about: { kind: 'question', name: 'integer_demo' }, category: 'check', importance: 'high', text: 'Rule.', change: { kind: 'rule', rule: JSON.stringify({ kind: 'range', flag: 'warning', message: 'At most 50', max: { number: 50, inclusive: true } }) } },
        { about: { kind: 'question', name: 'integer_demo' }, category: 'relevance', importance: 'high', text: 'Shown.', change: { kind: 'shownWhen', when: JSON.stringify({ kind: 'all', parts: [{ question: 'yes_no_demo', test: 'is', value: true }] }) } },
        { about: { kind: 'question', name: 'integer_demo' }, category: 'check', importance: 'medium', text: 'Required.', change: { kind: 'required', answer: 'never' } },
        { about: { kind: 'list', name: 'demo_codelist' }, category: 'structure', importance: 'medium', text: 'Item.', change: { kind: 'item', code: 'Z', label: 'Zed', description: 'The last one.' } },
        { about: { kind: 'question', name: 'integer_demo' }, category: 'check', importance: 'low', text: 'Broken JSON.', change: { kind: 'rule', rule: '{"kind":"range",' } },
      ]),
      ...Array.from({ length: parts - 1 }, () => part([])),
    ]);
    const answer = (await review()).json() as SurveyReviewAnswer;
    const by = (text: string) => answer.findings.find((f) => f.text === text)!;
    expect(by('Rule.').change!.operations[0]).toMatchObject({ op: 'addRule', rule: { kind: 'range', max: { bound: { number: 50 } } } });
    expect(by('Shown.').change!.operations[0]).toMatchObject({ op: 'setShownWhen', when: { kind: 'all' } });
    expect(by('Required.').change!.operations[0]).toMatchObject({ op: 'setRequired', required: false });
    expect(by('Item.').change!.operations.map((o) => o.op)).toEqual(['addItem', 'setText']);
    expect(by('Broken JSON.').change).toBeNull();
    // Gemini refusing the request: its HTTP status said, never its words
    client = { generate: async () => { throw new AiError('Request contains an invalid argument: secret words', { status: 400 }); } };
    const refused = await review();
    expect(refused.statusCode).toBe(502);
    expect(refused.json()).toEqual({ error: 'ai_failed', code: 'ai_unavailable', reason: expect.any(String), modelStatus: 400 });
    expect(refused.body).not.toContain('secret words');
  });

  it('says the model failed when every part of the survey failed, though the summary answered; such a review is not the last one', async () => {
    await setUp();
    const parts = reviewParts(design).parts.length;
    const fake = createFakeClient();
    // Every call about a part refused, with its schema and without (the summary's call answers)
    client = { generate: (req) => (req.system.startsWith('You review the survey') ? Promise.reject(new AiError('bad request', { status: 400 })) : fake.generate(req)) };
    const res = await review();
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ error: 'ai_failed', modelStatus: 400 });
    expect(parts).toBeGreaterThan(0);
    expect((await last()).review).toBeNull();
  });

  it('reads the flat finding the model writes, "none", "" and 0 where a field does not apply', async () => {
    const { findingOfModel } = await import('../../src/routes/surveyReview.js');
    const flat = { about: 'check', name: 'integer_demo', check: 1, code: '', category: 'mistake', importance: 'high', text: 'Wrong message.', change: 'text', part: 'message', language: 'en', value: 'At most 100', rule: '', when: '', answer: 'none', newCode: '', description: '', under: '' };
    expect(findingOfModel(flat)).toEqual({
      about: { kind: 'check', name: 'integer_demo', check: 1, code: undefined },
      category: 'mistake',
      importance: 'high',
      text: 'Wrong message.',
      change: { kind: 'text', part: 'message', language: 'en', text: 'At most 100', rule: undefined, when: undefined, answer: undefined, code: undefined, label: 'At most 100', description: '', under: undefined },
    });
    expect(findingOfModel({ ...flat, change: 'none' })).not.toHaveProperty('change');
  });

  it('asks once more without the schema when the model refuses it, and reads the JSON it writes then', async () => {
    await setUp();
    const fake = createFakeClient();
    const sent: AiRequest[] = [];
    client = {
      generate: async (req) => {
        sent.push(req);
        if (req.responseSchema) throw new AiError('schema refused', { status: 400 });
        // Without the schema: the JSON in a fence, as a model may write it
        const answer = await fake.generate({ ...req, responseSchema: SURVEY_ASK_SCHEMA });
        return { ...answer, text: 'Here it is:\n```json\n' + answer.text + '\n```' };
      },
    };
    const res = await ask('Make the labels shorter');
    expect(res.statusCode, res.body).toBe(200);
    expect((res.json() as SurveyAskAnswer).findings.length).toBeGreaterThan(0);
    expect(sent.map((r) => r.responseSchema === undefined)).toEqual([false, true]);
    expect(sent[1]!.system).toContain('Answer with the JSON object only');
  });
});
