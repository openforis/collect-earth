// The survey designer's help from the AI assistant (stage 4b): the model is sent the survey's structure only, and
// every rule it answers is checked as a coordinator's and tried on the plots collected before it is offered.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import { AiError, type AiClient, type AiRequest } from '../../src/ai/client.js';
import { createFakeClient } from '../../src/ai/fake.js';
import { calculatedOfModel, DESCRIBE_SCHEMA, examplesOfModel, helpStructure, writeCalculatedTurn, ruleOfModel, SUGGEST_SCHEMA, WRITE_CALCULATED_SCHEMA, writeCalculatedSystem, WRITE_QUESTIONS_SCHEMA, writeQuestionsSystem, writeQuestionsTurn, yearLists } from '../../src/ai/surveyHelp.js';
import { zipCep } from '../../src/cep.js';
import { LOCAL_OFF_ROUTES } from '../../src/local.js';
import { surveyDesign } from '../../src/survey/design.js';
import type { ConditionRows, SurveyDesignAnswer, SurveyHelpAnswer } from '../../src/wire/survey.js';
import { FIXTURE_DATE, realDemoCep } from '../fixtures/cep.js';
import { batchRequest, bearer, createProject, envelope, makeContext, setupPlatformAdmin, type TestContext } from '../helpers.js';
import { aiResponse, scripted } from './fakeClient.js';

const basic = readFileSync(fileURLToPath(new URL('../../templates/collect_earth.idm.xml', import.meta.url)));

describe('what the model is sent and what is kept of its answer', () => {
  it('sends the questions, their lists and rules, never more', () => {
    const s = helpStructure(surveyDesign(basic), 'en');
    const integer = s.questions.find((q) => q.name === 'integer_demo')!;
    expect(integer).toMatchObject({ type: 'integer', place: 'plot', required: 'always' });
    expect(integer.rules?.[0]).toMatch(/^error: range/);
    expect(s.questions.find((q) => q.name === 'memo_text_demo')?.shownWhen).toBe('yes_no_demo is true');
    // The fields Collect Earth fills in are not sent
    expect(s.questions.some((q) => q.name === 'operator' || q.name === 'location')).toBe(false);
    expect(s.lists.find((l) => l.name === 'demo_codelist')?.codes[0]).toEqual({ code: 'A', label: expect.any(String) });
  });

  it("sends a calculated value's cases only for the calculated attribute's help, and tells it how to read a table", () => {
    const design = surveyDesign(basic);
    const slope = (s: ReturnType<typeof helpStructure>) => s.questions.find((q) => q.name === 'calculated_slope_class')!;
    expect(slope(helpStructure(design, 'en')).formulas).toBeUndefined();
    const sent = slope(helpStructure(design, 'en', { withFormulas: true })).formulas!;
    expect(sent.length).toBe(design.calculated.find((q) => q.name === 'calculated_slope_class')!.formulas!.length);
    expect(sent[0]).toMatch(/^when .+: /);
    // On Demo 2 every value of the plot over the change table was refused: the old prompt forbade naming another place
    const system = writeCalculatedSystem('en', 'en');
    expect(system).toContain('count(change[...])');
    expect(system).toContain('parent()/table[idm:position($context) - 1]/column');
    expect(system).not.toContain('of the same table as the calculated attribute. Never');
    // A code's label: one case per code while they are few (read and changed in words); a lookup text only beyond
    expect(system).toContain('20 or fewer');
    expect(system).toContain('each row of a table it gives has every column the cases read of that table');
    // The IPCC template's yearly conversions: the most recent change of category in the 20 years, the years included
    expect(system).toContain('the most recent change of land use category from Y-20 to Y (both years included)');
    expect(system).toContain('change[from_lu_actual != to_lu and number(change_yr) >= 2004 and number(change_yr) <= 2024][1]/from_lu_actual');
    // The land use of an earlier year is written inside the attribute: on Demo 2 the transition 2020 to 2024 was refused
    // as needing "Land use in 2020" first
    expect(system).toContain('never a reason to ask for another attribute first');
    expect(system).toContain('count(change[number(change_yr) > 2020]) = 0 or change[number(change_yr) > 2020][last()]/from_lu_actual = lu_t2');
    expect(system).not.toContain('the land use in 2020 before the transition from 2020 to 2024), say which one to add first');
    expect(system).toContain("substring-before(substring-after('|F:Forest|C:Cropland|G:Grassland|', concat('|', lu_t2, ':')), '|')");
  });

  it('takes a new list of up to 40 answers: the 36 IPCC conversions fit', () => {
    const lu = ['F', 'C', 'G', 'S', 'W', 'O'];
    const conversions = lu.flatMap((a) => lu.map((b) => ({ code: a + b, label: a === b ? `${a} remaining ${a}` : `${a} converted to ${b}` })));
    const read = calculatedOfModel({ label: 'IPCC conversion 2024', valueType: 'choice', list: '', newList: conversions }, new Set());
    expect(read?.newItems).toHaveLength(36);
    const more = Array.from({ length: 45 }, (_, i) => ({ code: `C${i}`, label: `Class ${i}` }));
    expect(calculatedOfModel({ label: 'Many', valueType: 'choice', list: '', newList: more }, new Set())?.newItems).toHaveLength(40);
    expect(writeCalculatedTurn({ languages: ['en'], questions: [], lists: [] }, { kind: 'new', place: 'plot' }, 'x')).toContain('at most 40 answers');
  });

  it("reads the model's examples: the plot's answers and the rows of a table it reads, typed by their question", () => {
    const own = new Map([['lu_t2', 'choice'], ['base_year', 'choice']] as const);
    const tables = new Map([['change', new Map([['change_yr', 'choice'], ['from_lu_actual', 'choice'], ['change_num', 'integer']] as const)]]);
    const rows = [
      { example: 1, row: 0, question: 'lu_t2', answer: 'F' },
      { example: 1, row: 1, question: 'change_yr', answer: '2020' },
      { example: 1, row: 1, question: 'from_lu_actual', answer: 'C' },
      { example: 1, row: 1, question: 'change_num', answer: '1' },
      { example: 1, row: 2, question: 'change_yr', answer: '2018' },
      { example: 1, row: 2, question: 'from_lu_actual', answer: 'G' },
      { example: 1, row: 2, question: 'change_num', answer: '2' },
      { example: 1, row: 1, question: 'made_up', answer: 'x' },
      { example: 2, row: 0, question: 'lu_t2', answer: 'G' },
      { example: 3, row: 1, question: 'change_num', answer: 'many' },
      // A change with no land use before it (on Demo 2 it gave "C", no code of the list): the example is left out
      { example: 4, row: 0, question: 'lu_t2', answer: 'C' },
      { example: 4, row: 1, question: 'change_yr', answer: '2020' },
      { example: 4, row: 1, question: 'change_num', answer: '1' },
    ];
    expect(examplesOfModel(rows, own, tables)).toEqual([
      { lu_t2: 'F', change: [{ change_yr: '2020', from_lu_actual: 'C', change_num: 1 }, { change_yr: '2018', from_lu_actual: 'G', change_num: 2 }] },
      { lu_t2: 'G' },
    ]);
  });

  it("reads the model's rule as the builder's, or not at all", () => {
    expect(ruleOfModel({ kind: 'range', flag: 'warning', message: 'Too high', max: { number: 50, inclusive: false } }, 'es')).toEqual({
      flag: 'warning',
      message: { es: 'Too high' },
      when: null,
      kind: 'range',
      min: null,
      max: { bound: { number: 50 }, inclusive: false },
    });
    expect(ruleOfModel({ kind: 'range', flag: 'error', message: 'x' }, 'en')).toBeNull();
    expect(ruleOfModel({ kind: 'pattern', flag: 'error', message: 'x' }, 'en')).toBeNull();
    expect(ruleOfModel({ kind: 'length', flag: 'error', message: 'x', minChars: 2, when: { kind: 'all', parts: [{ question: 'a', test: 'answered', value: 'ignored' }] } }, 'en')?.when).toEqual({
      kind: 'all',
      parts: [{ question: 'a', test: 'answered', value: null }],
    });
  });
});

describe("the calculated attribute's schema", () => {
  it('is flat, every field required, none named as a keyword of JSON Schema: Gemini refused the first one', () => {
    const depth = (v: unknown): number => (v && typeof v === 'object' ? 1 + Math.max(0, ...Object.values(v).map(depth)) : 0);
    expect(depth(WRITE_CALCULATED_SCHEMA)).toBeLessThanOrEqual(7);
    const objects: Array<{ properties: Record<string, { type?: string }>; required?: string[] }> = [];
    const walk = (v: unknown) => {
      if (!v || typeof v !== 'object') return;
      const o = v as Record<string, unknown>;
      if (o.properties && typeof o.properties === 'object') objects.push(o as never);
      Object.values(o).forEach(walk);
    };
    walk(WRITE_CALCULATED_SCHEMA);
    // The new attributes' schema too: its attribute's "required" is "mandatory", its "description" "helpText"
    walk(WRITE_QUESTIONS_SCHEMA);
    expect(depth(WRITE_QUESTIONS_SCHEMA)).toBeLessThanOrEqual(7);
    for (const o of objects) {
      expect(Object.keys(o.properties).filter((n) => ['required', 'type', 'properties', 'items', 'enum', 'examples', 'default', 'anyOf', 'title', 'description', 'minimum', 'maximum', 'format'].includes(n))).toEqual([]);
      expect([...(o.required ?? [])].sort()).toEqual(Object.keys(o.properties).sort());
    }
  });
});

describe('POST /survey/help', () => {
  let ctx: TestContext;
  let client: AiClient = createFakeClient();
  const delegating: AiClient = { generate: (req: AiRequest) => client.generate(req) };
  let owner: { token: string; userId: string };
  let pid: string;
  let design: NonNullable<SurveyDesignAnswer['design']>;
  const id = (name: string) => [...design.pages.flatMap((p) => p.items), ...design.calculated].find((q) => q.name === name)!.id;
  const help = (payload: object, token = owner.token) => ctx.app.inject({ method: 'POST', url: `/v1/projects/${pid}/survey/help`, headers: bearer(token), payload });
  /** Two items of the demonstration list with no description: the template's own have theirs in every language */
  const addBareItems = async () => {
    const read = (await ctx.app.inject({ method: 'GET', url: `/v1/projects/${pid}/survey/design`, headers: bearer(owner.token) })).json() as SurveyDesignAnswer;
    const saved = await ctx.app.inject({
      method: 'POST',
      url: `/v1/projects/${pid}/survey/design`,
      headers: bearer(owner.token),
      payload: { revision: read.revision, operations: ['X', 'Y'].map((code) => ({ op: 'addItem', list: 'demo_codelist', item: { code, label: { en: `Extra ${code}` } } })) },
    });
    expect(saved.statusCode, saved.body).toBe(200);
  };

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
    design = ((await ctx.app.inject({ method: 'GET', url: `/v1/projects/${pid}/survey/design`, headers: bearer(owner.token) })).json() as SurveyDesignAnswer).design!;
  }

  afterEach(async () => {
    await ctx.app.close();
  });

  it('writes a described rule, checked and tried on the plots; the model never sees an answer or a person', async () => {
    await setUp();
    const fake = scripted([
      aiResponse({ text: JSON.stringify({ possible: true, why: 'A range.', rule: { kind: 'range', flag: 'error', message: 'Entre 0 y 100', min: { number: 0, inclusive: true }, max: { number: 100, inclusive: true } } }) }),
    ]);
    client = fake;
    const res = await help({ task: 'describe', question: id('integer_demo'), text: 'between 0 and 100', language: 'fr', surveyLanguage: 'es' });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      task: 'describe',
      rule: { flag: 'error', message: { es: 'Entre 0 y 100' }, when: null, kind: 'range', min: { bound: { number: 0 }, inclusive: true }, max: { bound: { number: 100 }, inclusive: true } },
      why: 'A range.',
      flagged: 1,
      checked: 2,
    } satisfies SurveyHelpAnswer);
    const [req] = fake.requests;
    expect(req.responseSchema).toEqual(DESCRIBE_SCHEMA);
    const sent = JSON.stringify(req);
    expect(sent).toContain('integer_demo');
    expect(sent).toContain('French');
    for (const secret of ['SECRET ANSWER', 'zorbagrill', 'Secret Forest Project', '987654']) expect(sent).not.toContain(secret);
    // Counted as a run of its own, not in the AI tab
    expect((await ctx.store.listAiRuns(pid, 10))[0]).toMatchObject({ kind: 'survey', status: 'done' });
    expect((await ctx.app.inject({ method: 'GET', url: `/v1/projects/${pid}/ai/runs`, headers: bearer(owner.token) })).json().runs).toEqual([]);
  });

  it("refuses a rule the coordinator's checks refuse, and says when a request cannot be a rule", async () => {
    await setUp();
    client = scripted([
      aiResponse({ text: JSON.stringify({ possible: true, why: 'Long enough.', rule: { kind: 'length', flag: 'error', message: 'x', minChars: 3 } }) }),
      aiResponse({ text: JSON.stringify({ possible: false, why: 'A pattern of letters is not a rule of the designer.' }) }),
    ]);
    const wrongKind = (await help({ task: 'describe', question: id('integer_demo'), text: 'three letters', language: 'en' })).json();
    expect(wrongKind).toMatchObject({ rule: null, why: 'Long enough. A length is for a text.' });
    expect((await help({ task: 'describe', question: id('short_text_demo'), text: 'like AB-123', language: 'en' })).json()).toMatchObject({ rule: null, why: 'A pattern of letters is not a rule of the designer.' });
  });

  it('suggests only rules that pass the checks, with the plots each would flag', async () => {
    await setUp();
    const fake = scripted([
      aiResponse({
        text: JSON.stringify({
          suggestions: [
            { question: 'integer_demo', why: 'Never negative.', rule: { kind: 'range', flag: 'warning', message: 'Not negative', min: { number: 0, inclusive: true } } },
            { question: 'integer_demo', why: 'Under 100.', rule: { kind: 'range', flag: 'warning', message: 'Under 100', max: { number: 100, inclusive: true } } },
            { question: 'made_up', why: 'x', rule: { kind: 'range', flag: 'error', message: 'x', min: { number: 0, inclusive: true } } },
            { question: 'code_demo', why: 'x', rule: { kind: 'range', flag: 'error', message: 'x', min: { number: 0, inclusive: true } } },
          ],
        }),
      }),
    ]);
    client = fake;
    const res = await help({ task: 'suggest', language: 'en' });
    expect(res.statusCode, res.body).toBe(200);
    expect(fake.requests[0].responseSchema).toEqual(SUGGEST_SCHEMA);
    const answer = res.json() as Extract<SurveyHelpAnswer, { task: 'suggest' }>;
    expect(answer.suggestions.map((s) => [s.questionName, s.why, s.flagged, s.checked])).toEqual([
      ['integer_demo', 'Never negative.', 0, 2],
      ['integer_demo', 'Under 100.', 1, 2],
    ]);
  });

  it('translates a message into languages of the survey, and explains an advanced condition', async () => {
    await setUp();
    // Only into the survey's own languages
    expect((await help({ task: 'translate', text: 'Too high', from: 'en', to: ['de'], language: 'en' })).statusCode).toBe(400);
    const ok = await help({ task: 'translate', text: 'Too high', from: 'en', to: ['es', 'fr', 'de'], language: 'en' });
    expect(ok.json()).toEqual({ task: 'translate', translations: { es: '[es] Too high', fr: '[fr] Too high' } });
    // The basic template's demo_date is required under a condition the rows read; its calculated values have formulas
    const calculated = design.calculated[0];
    const explained = await help({ task: 'explain', question: calculated.id, which: 'formula', index: 0, language: 'en' });
    expect(explained.statusCode, explained.body).toBe(200);
    expect(explained.json().text).toMatch(/^Test assistant \(no AI model\): it depends on/);
    // Only the survey's own expressions are explained
    expect((await help({ task: 'explain', question: id('integer_demo'), which: 'shownWhen', language: 'en' })).statusCode).toBe(400);
  });

  it('works with the development fake, and follows the switches', async () => {
    await setUp(false);
    expect((await help({ task: 'suggest', language: 'en' })).json().error).toBe('ai_not_enabled');
    await ctx.app.inject({ method: 'PUT', url: `/v1/projects/${pid}/ai`, headers: bearer(owner.token), payload: { enabled: true } });
    const described = (await help({ task: 'describe', question: id('integer_demo'), text: 'at most 100', language: 'en' })).json();
    expect(described.rule).toMatchObject({ kind: 'range', max: { bound: { number: 100 } } });
    expect(described).toMatchObject({ flagged: 1, checked: 2 });
    expect((await help({ task: 'suggest', language: 'en' })).json().suggestions.length).toBeGreaterThan(0);
    expect((await help({ task: 'nothing', language: 'en' })).statusCode).toBe(400);
    expect(LOCAL_OFF_ROUTES).toContain('POST /v1/projects/:pid/survey/help');
  });

  // Relevance, code lists and descriptions (added 4 December 2026)
  const secrets = ['SECRET ANSWER', 'zorbagrill', 'Secret Forest Project', '987654'];
  const answer = (json: object) => aiResponse({ text: JSON.stringify(json) });

  it('writes a show-when from words, with the answers it would hide; refuses what the survey check refuses', async () => {
    await setUp();
    const when = (parts: object[]) => ({ possible: true, why: 'Only then.', when: { kind: 'any', parts } });
    const fake = scripted([
      answer(when([{ question: 'code_demo', test: 'is', value: 'A' }])),
      answer(when([{ question: 'code_demo', test: 'is', value: 'Z' }])),
      answer(when([{ question: 'made_up', test: 'answered' }])),
      answer(when([{ question: 'short_text_demo', test: 'answered' }])),
      // yes_no_demo already shows memo_text_demo: a circle
      answer(when([{ question: 'memo_text_demo', test: 'answered' }])),
      answer({ possible: false, why: 'A date of the image is not in the survey.' }),
    ]);
    client = fake;
    const ask = (question: string, text = 'only for the first option') => help({ task: 'describeRelevance', question: id(question), text, language: 'tr', surveyLanguage: 'en' });
    const res = await ask('short_text_demo');
    expect(res.statusCode, res.body).toBe(200);
    // Plot 1 answered the text with no answer to code_demo: the condition would hide it
    expect(res.json()).toEqual({ task: 'describeRelevance', when: { kind: 'any', parts: [{ question: 'code_demo', test: 'is', value: 'A' }] }, why: 'Only then.', hidden: 1 } satisfies SurveyHelpAnswer);
    const sent = JSON.stringify(fake.requests[0]);
    expect(fake.requests[0].system).toContain('IPCC');
    expect(sent).toContain('Turkish');
    for (const secret of secrets) expect(sent).not.toContain(secret);
    for (const refused of [await ask('short_text_demo'), await ask('short_text_demo'), await ask('short_text_demo'), await ask('yes_no_demo')]) {
      expect(refused.json()).toMatchObject({ when: null, hidden: 0, why: expect.stringMatching(/^Only then\. ./) });
    }
    expect((await ask('short_text_demo')).json()).toEqual({ task: 'describeRelevance', when: null, why: 'A date of the image is not in the survey.', hidden: 0 });
    // A calculated value, a value of the plot file and a field Collect Earth fills are not shown: no show-when for them
    for (const q of [design.calculated[0].id, design.fromPlotFile[0].id, 999999]) {
      expect((await help({ task: 'describeRelevance', question: q, text: 'x', language: 'en' })).statusCode).toBe(400);
    }
    expect((await help({ task: 'describeRelevance', question: id('integer_demo'), text: 'x'.repeat(601), language: 'en' })).statusCode).toBe(400);
  });

  it('suggests show-whens only for questions shown always, each checked', async () => {
    await setUp();
    const yes: ConditionRows = { kind: 'all', parts: [{ question: 'yes_no_demo', test: 'is', value: true }] };
    client = scripted([
      answer({
        suggestions: [
          { question: 'integer_demo', why: 'A follow-up.', when: yes },
          { question: 'integer_demo', why: 'Twice.', when: yes },
          { question: 'memo_text_demo', why: 'Has one.', when: yes },
          { question: 'elevation', why: 'Plot file.', when: yes },
          { question: 'made_up', why: 'x', when: yes },
          { question: 'short_text_demo', why: 'Bad code.', when: { kind: 'all', parts: [{ question: 'code_demo', test: 'is', value: 'Z' }] } },
        ],
      }),
    ]);
    const res = await help({ task: 'suggestRelevance', language: 'en' });
    expect(res.statusCode, res.body).toBe(200);
    // Both plots answered integer_demo and neither yes_no_demo
    expect(res.json()).toEqual({ task: 'suggestRelevance', suggestions: [{ question: id('integer_demo'), questionName: 'integer_demo', when: yes, why: 'A follow-up.', hidden: 2 }] } satisfies SurveyHelpAnswer);
  });

  it('suggests items with valid new codes and new labels only, under an item too', async () => {
    await setUp();
    const fake = scripted([
      answer({
        why: '',
        items: [
          { code: 'C', label: '  Third   option ', description: 'The third < 10 %.' },
          { code: 'A', label: 'Code taken' },
          { code: 'D', label: 'first option a' },
          { code: 'E E', label: 'A space in the code' },
          { code: 'C', label: 'Code given twice' },
          { code: 'x'.repeat(41), label: 'Code too long' },
          { code: 'F', label: 'Y'.repeat(300) },
          { code: 'G', label: '' },
        ],
      }),
      answer({ why: '', items: [{ code: 'A1', label: 'Under A' }] }),
    ]);
    client = fake;
    const res = await help({ task: 'suggestItems', list: 'demo_codelist', text: 'the third option', language: 'en', surveyLanguage: 'en' });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      task: 'suggestItems',
      items: [{ code: 'C', label: 'Third option', description: 'The third < 10 %.' }, { code: 'F', label: 'Y'.repeat(200) }],
      why: '',
    } satisfies SurveyHelpAnswer);
    const sent = JSON.stringify(fake.requests[0]);
    expect(sent).toContain('First Option A');
    expect(sent).toContain('the third option');
    for (const secret of secrets) expect(sent).not.toContain(secret);
    expect((await help({ task: 'suggestItems', list: 'demo_codelist', under: 'A', language: 'en' })).json().items).toEqual([{ code: 'A1', label: 'Under A' }]);
    expect(JSON.stringify(fake.requests[1])).toContain('under the item \\"A\\"');
    for (const bad of [{ list: 'made_up' }, { list: 'demo_codelist', under: 'Z' }, { list: 'demo_codelist', text: 'x'.repeat(601) }]) {
      expect((await help({ task: 'suggestItems', language: 'en', ...bad })).statusCode).toBe(400);
    }
  });

  it('takes a label already used under another item, never one used beside it; codes stay new in the whole list', async () => {
    await setUp();
    const read = (await ctx.app.inject({ method: 'GET', url: `/v1/projects/${pid}/survey/design`, headers: bearer(owner.token) })).json() as SurveyDesignAnswer;
    const saved = await ctx.app.inject({
      method: 'POST',
      url: `/v1/projects/${pid}/survey/design`,
      headers: bearer(owner.token),
      payload: { revision: read.revision, operations: [{ op: 'addItem', list: 'demo_codelist', under: 'A', item: { code: 'other_a', label: { en: 'Other' } } }] },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const other = (code: string, label = 'Other') => ({ code, label });
    client = scripted([
      answer({ why: '', items: [other('other_b'), other('other_b2', ' other '), other('other_a'), other('B_NS', 'Not sure')] }),
      answer({ why: '', items: [other('other_a2')] }),
    ]);
    // Under B: "Other" is new among B's items; given twice there, the second is dropped; other_a is A's item's code
    expect((await help({ task: 'suggestItems', list: 'demo_codelist', under: 'B', language: 'en' })).json().items).toEqual([other('other_b'), other('B_NS', 'Not sure')]);
    // Under A, which has an "Other" already
    expect((await help({ task: 'suggestItems', list: 'demo_codelist', under: 'A', language: 'en' })).json().items).toEqual([]);
  });

  it("reviews a list in words, naming only the list's codes", async () => {
    await setUp();
    client = scripted([answer({ findings: [{ text: 'A and B overlap.', codes: ['A', 'B', 'Z', 'A'] }, { text: 'No “Other”.', codes: [] }, { text: '', codes: ['A'] }] })]);
    const res = await help({ task: 'reviewList', list: 'demo_codelist', language: 'en' });
    expect(res.json()).toEqual({ task: 'reviewList', findings: [{ text: 'A and B overlap.', codes: ['A', 'B'] }, { text: 'No “Other”.', codes: [] }] } satisfies SurveyHelpAnswer);
    expect((await help({ task: 'reviewList', list: 'made_up', language: 'en' })).statusCode).toBe(400);
  });

  it('drafts a description, and the missing descriptions of items in the survey language', async () => {
    await setUp();
    const fake = scripted([
      answer({ text: 'Look at the plot.\n\nChoose one. '.padEnd(700, 'x') }),
      answer({ descriptions: [{ code: 'X', text: 'La primera.' }, { code: 'X', text: 'Twice.' }, { code: 'Z', text: 'Unknown.' }, { code: 'Y', text: '' }] }),
    ]);
    client = fake;
    const described = (await help({ task: 'writeDescription', question: id('code_demo'), language: 'en', surveyLanguage: 'es' })).json();
    expect(described.text).toMatch(/^Look at the plot\.\n\nChoose one\. x+$/);
    expect(described.text).toHaveLength(600);
    expect(JSON.stringify(fake.requests[0])).toContain('Primera Opción A');
    // Every item of the template has its description: the model is not asked (the scripted client has one answer left)
    expect((await help({ task: 'describeItems', list: 'demo_codelist', language: 'en', surveyLanguage: 'es' })).json()).toEqual({ task: 'describeItems', descriptions: {} });
    await addBareItems();
    expect((await help({ task: 'describeItems', list: 'demo_codelist', language: 'en', surveyLanguage: 'es' })).json()).toEqual({ task: 'describeItems', descriptions: { X: 'La primera.' } });
    expect(JSON.parse(fake.requests[1].turns[0].text!.split('\n').at(-1)!)).toEqual({ codes: ['X', 'Y'] });
    for (const req of fake.requests) for (const secret of secrets) expect(JSON.stringify(req)).not.toContain(secret);
    expect((await help({ task: 'writeDescription', question: design.calculated[0].id, language: 'en' })).statusCode).toBe(400);
  });

  it('answers the new kinds with the development fake', async () => {
    await setUp();
    const ok = async (payload: object) => {
      const res = await help({ language: 'en', ...payload });
      expect(res.statusCode, res.body).toBe(200);
      return res.json();
    };
    expect((await ok({ task: 'describeRelevance', question: id('integer_demo'), text: 'only when it is the Second Option B' })).when).toEqual({ kind: 'any', parts: [{ question: 'code_demo', test: 'is', value: 'B' }] });
    expect((await ok({ task: 'suggestRelevance' })).suggestions.length).toBeGreaterThan(0);
    expect((await ok({ task: 'suggestItems', list: 'demo_codelist' })).items.map((i: { code: string }) => i.code)).toEqual(['OTH', 'NS']);
    expect((await ok({ task: 'reviewList', list: 'demo_codelist' })).findings.length).toBeGreaterThan(0);
    expect((await ok({ task: 'writeDescription', question: id('integer_demo') })).text).toMatch(/^Test assistant/);
    await addBareItems();
    expect(Object.keys((await ok({ task: 'describeItems', list: 'demo_codelist', surveyLanguage: 'es' })).descriptions)).toEqual(['X', 'Y']);
  });

  it('writes a new calculated attribute from words: each case checked, the others left out and said, saved as proposed', async () => {
    await setUp();
    const fake = scripted([
      answer({
        possible: true,
        why: 'Classes of the integer.',
        label: 'Integer class',
        valueType: 'choice',
        list: '',
        newList: [{ code: 'LOW', label: '< 100' }, { code: 'HIGH', label: '>= 100' }, { code: 'bad code!', label: 'Bad' }],
        cases: [
          // A number written as text, as Gemini writes it in a condition given as JSON text: read as the number
          { condition: JSON.stringify({ kind: 'all', parts: [{ question: 'integer_demo', test: 'lt', value: '100' }] }), conditionExpression: '', result: 'value', value: 'LOW' },
          { condition: JSON.stringify({ kind: 'all', parts: [{ question: 'made_up', test: 'answered' }] }), conditionExpression: '', result: 'value', value: 'LOW' },
          { condition: JSON.stringify({ kind: 'all', parts: [{ question: 'integer_demo', test: 'gte', value: 100 }] }), conditionExpression: '', result: 'value', value: 'NOPE' },
          { condition: '{"kind":', conditionExpression: '', result: 'value', value: 'HIGH' },
          { condition: '', conditionExpression: 'integer_demo >= 100', result: 'value', value: 'HIGH' },
        ],
        tryWith: [
          { example: 1, question: 'integer_demo', answer: '50' },
          { example: 1, question: 'made_up', answer: '1' },
          { example: 2, question: 'made_up', answer: '2' },
          { example: 3, question: 'integer_demo', answer: 'many' },
        ],
      }),
      answer({ possible: false, why: 'The survey has no date of the image.', label: '', valueType: 'text', list: '', newList: [], cases: [], tryWith: [] }),
    ]);
    client = fake;
    const page = design.pages[0].name;
    const res = await help({ task: 'writeCalculated', page, text: 'the integer in two classes, under 100 and from 100', language: 'en', surveyLanguage: 'en' });
    expect(res.statusCode, res.body).toBe(200);
    const json = res.json() as Extract<SurveyHelpAnswer, { task: 'writeCalculated' }>;
    expect(json.why).toBe('Classes of the integer.');
    const p = json.proposal!;
    expect(p.question).toMatchObject({ name: 'integer_class', type: 'choice', list: 'integer_class', hidden: true });
    // The fifth case's condition, written as an expression, reads as rows too
    expect(p.question.formulas!.map((f) => [f.whenRows?.kind === 'all' ? f.whenRows.parts : null, f.value])).toEqual([
      [[{ question: 'integer_demo', test: 'lt', value: 100 }], 'LOW'],
      [[{ question: 'integer_demo', test: 'gte', value: 100 }], 'HIGH'],
    ]);
    expect(p.list!.items.map((i) => [i.code, i.label.en])).toEqual([['LOW', '\uFF1C 100'], ['HIGH', '≥ 100']]);
    expect(p.dropped.map((d) => d.case)).toEqual([2, 3, 4]);
    expect(p.dropped[2].reason).toBe('Its condition cannot be read.');
    expect(p.examples).toEqual([{ integer_demo: 50 }]);
    expect(p.operations.map((o) => o.op)).toEqual(['addList', 'addQuestion']);
    const sent = JSON.stringify(fake.requests[0]);
    expect(sent).toContain('A new calculated attribute, at the plot');
    // Low thinking: the rules are in the prompt, and at medium a plain IPCC conversion thought through every output token
    expect(fake.requests[0].thinking).toBe('low');
    for (const secret of secrets) expect(sent).not.toContain(secret);
    // Saved as proposed, the designer reads it back the same
    const read = (await ctx.app.inject({ method: 'GET', url: `/v1/projects/${pid}/survey/design`, headers: bearer(owner.token) })).json() as SurveyDesignAnswer;
    const saved = await ctx.app.inject({ method: 'POST', url: `/v1/projects/${pid}/survey/design`, headers: bearer(owner.token), payload: { revision: read.revision, operations: p.operations } });
    expect(saved.statusCode, saved.body).toBe(200);
    const after = (saved.json() as SurveyDesignAnswer).design!;
    expect(after.calculated.find((q) => q.name === 'integer_class')!.formulas).toEqual(p.question.formulas);
    // Not possible: said, nothing proposed
    expect((await help({ task: 'writeCalculated', page, text: 'the date of the image', language: 'en' })).json()).toEqual({ task: 'writeCalculated', why: 'The survey has no date of the image.', proposal: null });
    // Only a calculated attribute, a card or a table
    for (const payload of [{ question: id('integer_demo') }, { question: 999999 }, { page: 'no_such_card' }, {}, { table: 999999 }]) {
      expect((await help({ task: 'writeCalculated', text: 'x', language: 'en', ...payload })).statusCode).toBe(400);
    }
  });

  it("rewrites an existing calculated attribute's cases with the development fake, its list kept", async () => {
    await setUp();
    const target = design.calculated.find((q) => q.name === 'calculated_elevation_range')!;
    const res = await help({ task: 'writeCalculated', question: target.id, text: 'the elevation in classes of 1000', language: 'en' });
    expect(res.statusCode, res.body).toBe(200);
    const p = (res.json() as Extract<SurveyHelpAnswer, { task: 'writeCalculated' }>).proposal!;
    expect(p.operations).toEqual([{ op: 'setFormulas', id: target.id, formulas: expect.any(Array) }]);
    expect(p.list).toBeNull();
    expect(p.question).toMatchObject({ name: 'calculated_elevation_range', list: target.list });
    expect(p.question.formulas!.map((f) => f.whenRows?.kind === 'all' ? f.whenRows.parts.map((x) => `${x.test} ${String(x.value)}`).join(' & ') : null)).toEqual(['lt 1000', 'gte 1000 & lt 2000', 'gte 2000']);
    expect(p.examples).toEqual([{ elevation: 500 }, { elevation: 1000 }, { elevation: 2000 }]);
    expect(p.question.uses).toEqual(['elevation']);
    // A case naming a question the survey lacks is left out and said
    const unknown = (await help({ task: 'writeCalculated', question: target.id, text: 'the elevation in classes of 1000, and an unknown one', language: 'en' })).json() as Extract<SurveyHelpAnswer, { task: 'writeCalculated' }>;
    expect(unknown.proposal!.dropped).toEqual([{ case: 2, reason: expect.any(String) }]);
    expect(unknown.proposal!.question.formulas).toHaveLength(3);
  });

  it('writes a section from words: lists, a table and its columns, each part checked, saved on its revision as proposed', async () => {
    await setUp();
    const cond = (parts: object[]) => JSON.stringify({ kind: 'all', parts });
    const attribute = (a: object) => ({ name: '', label: '', valueType: 'text', list: '', inTable: false, mandatory: false, shownWhen: '', lowest: '', highest: '', totalTest: 'none', total: '', message: '', helpText: '', ...a });
    const fake = scripted([
      answer({
        possible: true,
        why: 'Trees and their species.',
        tableLabel: 'Trees',
        tableRows: '',
        // A yes/no's value written as text, as Gemini writes it in a condition given as JSON text
        tableShownWhen: cond([{ question: 'has_trees', test: 'is', value: 'true' }]),
        lists: [{ list: 'sp', label: 'Species' }, { list: 'empty', label: 'Nothing in it' }],
        answers: [{ list: 'sp', code: 'PINE', label: 'Pine' }, { list: 'sp', code: 'OAK', label: 'Oak' }, { list: 'sp', code: 'bad code!', label: 'Bad' }],
        attributes: [
          attribute({ name: 'has_trees', label: 'Are there trees?', valueType: 'yesNo', mandatory: true, helpText: 'Look at the latest image.' }),
          attribute({ name: 'tree_species', label: 'Species', valueType: 'choice', list: 'sp', inTable: true, mandatory: true }),
          attribute({ name: 'tree_height', label: 'Height (m)', valueType: 'decimal', inTable: true, shownWhen: cond([{ question: 'tree_species', test: 'is', value: 'PINE' }]), lowest: '0', highest: '80', message: 'From 0 to 80 m' }),
          attribute({ name: 'tree_share', label: 'Share of the plot (%)', valueType: 'integer', inTable: true, lowest: '0', highest: '100', totalTest: 'atMost', total: '100', message: 'At most 100 %' }),
          attribute({ name: 'kind', label: 'Kind', valueType: 'choice', list: 'nope' }),
          attribute({ name: 'broken', label: 'Broken', shownWhen: '{"kind":' }),
          attribute({ name: 'ghost', label: 'Ghost', shownWhen: cond([{ question: 'made_up', test: 'answered' }]) }),
        ],
      }),
    ]);
    client = fake;
    const read = (await ctx.app.inject({ method: 'GET', url: `/v1/projects/${pid}/survey/design`, headers: bearer(owner.token) })).json() as SurveyDesignAnswer;
    const page = design.pages[0].name;
    const res = await help({ task: 'writeQuestions', scope: 'section', page, text: 'whether there are trees, and a table of their species, height and share', language: 'en', surveyLanguage: 'en' });
    expect(res.statusCode, res.body).toBe(200);
    const json = res.json() as Extract<SurveyHelpAnswer, { task: 'writeQuestions' }>;
    expect(json.why).toBe('Trees and their species.');
    const p = json.proposal!;
    expect(p.revision).toBe(read.revision);
    expect(p.questions.map((q) => q.name)).toEqual(['has_trees', 'tree_species', 'tree_height', 'tree_share', 'broken', 'ghost']);
    expect(p.questions[0]).toMatchObject({ type: 'yesNo', required: 'always', help: { en: 'Look at the latest image.' } });
    expect(p.table).toMatchObject({ name: 'trees', rowsList: null, shownWhen: { kind: 'all', parts: [{ question: 'has_trees', test: 'is', value: true }] } });
    expect(p.table!.columns.map((c) => c.name)).toEqual(expect.arrayContaining(['tree_species', 'tree_height', 'tree_share']));
    expect(p.lists.map((l) => [l.name, l.items.map((i) => i.code)])).toEqual([['species', ['PINE', 'OAK']]]);
    const height = p.questions[2];
    expect(height.shownWhen).toMatchObject({ kind: 'all', parts: [{ question: 'tree_species', test: 'is', value: 'PINE' }] });
    expect(height.rules).toHaveLength(1);
    expect(p.questions[3].rules.map((r) => r.kind)).toEqual(['range', 'total']);
    expect(p.dropped).toEqual([
      { label: 'Kind', part: 'attribute', reason: 'It has no list of answers.' },
      { label: 'Broken', part: 'shownWhen', reason: 'Its condition cannot be read.' },
      { label: 'Ghost', part: 'shownWhen', reason: expect.any(String) },
    ]);
    expect(p.operations.map((o) => o.op)).toEqual(['addQuestion', 'addList', 'addTable', 'addQuestion', 'addQuestion', 'addQuestion', 'addQuestion', 'addQuestion', 'setText', 'setShownWhen', 'addRule', 'addRule', 'addRule', 'setShownWhen']);
    const sent = JSON.stringify(fake.requests[0]);
    expect(sent).toContain('a section of the form to add');
    expect(fake.requests[0].thinking).toBe('low');
    for (const secret of secrets) expect(sent).not.toContain(secret);
    // Saved on the revision it was written on, the new nodes take the ids the proposal names
    const saved = await ctx.app.inject({ method: 'POST', url: `/v1/projects/${pid}/survey/design`, headers: bearer(owner.token), payload: { revision: p.revision, operations: p.operations } });
    expect(saved.statusCode, saved.body).toBe(200);
    const after = (saved.json() as SurveyDesignAnswer).design!;
    const table = after.pages.flatMap((x) => x.items).find((i) => i.kind === 'table' && i.name === 'trees');
    expect(table).toEqual(p.table);
    expect(after.pages.flatMap((x) => x.items).find((i) => i.name === 'has_trees')).toEqual(p.questions[0]);
  });

  it('takes ranges coded by their bounds as a new list', async () => {
    await setUp();
    const pct = ['0', '1-10', '11-20', '21-30', '91-100'];
    client = scripted([answer({
      possible: true, why: 'The burnt share in classes.', cardLabel: '', tableLabel: '', tableRows: '', tableShownWhen: '',
      lists: [{ list: 'pct', label: 'Burnt area' }], answers: pct.map((code) => ({ list: 'pct', code, label: `${code} %`, under: '' })),
      attributes: [{ name: 'burnt', label: 'Burnt area', valueType: 'choice', list: 'pct', subListOf: '', inTable: false, mandatory: true, shownWhen: '', lowest: '', highest: '', totalTest: 'none', total: '', message: '', helpText: '' }],
    })]);
    const res = await help({ task: 'writeQuestions', scope: 'attribute', page: design.pages[0].name, text: 'how much of the plot burnt', language: 'en' });
    const p = (res.json() as Extract<SurveyHelpAnswer, { task: 'writeQuestions' }>).proposal!;
    expect(p.lists[0].items.map((i) => i.code)).toEqual(pct);
    expect(p.dropped).toEqual([]);
  });

  it('writes one attribute with the development fake: its check, when it is shown, where it goes; or says why not', async () => {
    await setUp();
    const page = design.pages[0].name;
    const ask = async (payload: object) => {
      const res = await help({ task: 'writeQuestions', scope: 'attribute', page, language: 'en', ...payload });
      expect(res.statusCode, res.body).toBe(200);
      return (res.json() as Extract<SurveyHelpAnswer, { task: 'writeQuestions' }>);
    };
    const year = (await ask({ text: 'The year of the last fire, only for the first option' })).proposal!;
    expect(year.questions).toHaveLength(1);
    expect(year.questions[0]).toMatchObject({ name: 'new_attribute', type: 'integer', required: 'always', shownWhen: { kind: 'all', parts: [{ question: 'code_demo', test: 'is', value: 'A' }] } });
    expect(year.questions[0].rules[0]).toMatchObject({ kind: 'range', min: { bound: { number: 2000 } }, max: { bound: { number: 2024 } } });
    expect(year.table).toBeNull();
    // Before a question of the card: it goes there
    const before = id('integer_demo');
    const placed = (await ask({ text: 'Is the plot burnt', before })).proposal!;
    expect(placed.operations[0]).toMatchObject({ op: 'addQuestion', type: 'yesNo', page, before });
    // A condition naming a question the survey lacks is left out, the attribute kept
    const unknown = (await ask({ text: 'The tree cover, unknown' })).proposal!;
    expect(unknown.dropped).toEqual([{ label: 'The tree cover', part: 'shownWhen', reason: expect.any(String) }]);
    expect(unknown.questions[0].shownWhen).toBeNull();
    expect(await ask({ text: 'impossible: the owner of the land' })).toEqual({ task: 'writeQuestions', why: expect.stringContaining('cannot answer'), proposal: null });
    // A section: a yes/no, then its table, shown when it is yes
    const res = await help({ task: 'writeQuestions', scope: 'section', page, text: 'the changes of the plot', language: 'en' });
    const section = (res.json() as Extract<SurveyHelpAnswer, { task: 'writeQuestions' }>).proposal!;
    expect(section.table?.shownWhen).toMatchObject({ kind: 'all', parts: [{ question: 'changed', test: 'is', value: true }] });
    expect(section.questions.map((q) => q.name)).toEqual(['changed', 'change_year', 'change_kind', 'change_share']);
    // A card, a table and a place it knows
    for (const payload of [{ page: 'no_such_card' }, { scope: 'many' }, { table: 999999 }, { before: 'x' }, { text: '' }]) {
      expect((await help({ task: 'writeQuestions', scope: 'attribute', page, text: 'x', language: 'en', ...payload })).statusCode).toBe(400);
    }
    expect(writeQuestionsSystem('en', 'en', 'attribute')).toContain('ONE new attribute');
    // A year is a choice of the survey's list of years (Demo 2's fire year was a number from 2000 to 2024)
    expect(writeQuestionsSystem('en', 'en', 'section')).toContain("A year (of a change, a fire, a disturbance, a planting) is a choice of the survey's list of years");
    const years = { languages: ['en'], questions: [], lists: [{ name: 'years', codes: [{ code: '2015', label: '2015' }, { code: '2024', label: '2024' }] }, { name: 'land_uses', codes: [{ code: 'F', label: 'Forest' }] }] };
    // Code lists over numbers (easier to analyse): a wide quantity in ranges such as 1-10 ... 91-100, which the checks take
    const sectionPrompt = writeQuestionsSystem('en', 'en', 'section');
    expect(sectionPrompt).toContain('Always prefer a choice of a code list to a number or a text');
    expect(sectionPrompt).toContain('A percentage (a cover, a share of the plot) is always the ten classes "1-10", "11-20", ... "91-100", never wider or narrower');
    expect(sectionPrompt).toContain('one width for every class');
    expect(sectionPrompt).toContain('a new list of those years (code and label the year, one per year) when they are at most 80');
    expect(yearLists(years)).toEqual(['years']);
    expect(writeQuestionsTurn(years, { page: null, newCard: true }, 'x')).toContain('The survey\'s lists of years: ["years"].');
    expect(writeQuestionsTurn({ ...years, lists: [years.lists[1]] }, { page: null, newCard: true }, 'x')).toContain('The survey has no list of years.');
  });

  it('writes a section on a new card, with a list of answers under answers and the attribute asking the one under', async () => {
    await setUp();
    const first = design.pageOrder[0];
    const res = await help({ task: 'writeQuestions', scope: 'section', page: first, newCard: true, text: 'the land use now and its subdivision', language: 'en' });
    expect(res.statusCode, res.body).toBe(200);
    const p = (res.json() as Extract<SurveyHelpAnswer, { task: 'writeQuestions' }>).proposal!;
    expect(p.card).toEqual({ name: 'tab_land_use_now', label: 'Land use now' });
    expect(p.operations[0]).toEqual({ op: 'addPage', label: { en: 'Land use now' }, name: 'tab_land_use_now', before: design.pageOrder[1] });
    // The answer under one the list lacks is left out; the others are under theirs
    const list = p.lists[0];
    expect(list.items.map((i) => [i.code, i.items.map((x) => x.code)])).toEqual([['F', ['FN', 'FP']], ['C', ['CA']]]);
    expect(p.questions.map((q) => [q.name, q.list, q.parentQuestion])).toEqual([['lu_now', list.name, null], ['lu_sub_now', list.name, 'lu_now']]);
    const saved = await ctx.app.inject({ method: 'POST', url: `/v1/projects/${pid}/survey/design`, headers: bearer(owner.token), payload: { revision: p.revision, operations: p.operations } });
    expect(saved.statusCode, saved.body).toBe(200);
    const after = (saved.json() as SurveyDesignAnswer).design!;
    expect(after.pageOrder.slice(0, 2)).toEqual([first, 'tab_land_use_now']);
    expect(after.pages.find((x) => x.name === 'tab_land_use_now')!.items.map((i) => i.name)).toEqual(['lu_now', 'lu_sub_now']);
    // Without a card to follow: the form's last; a new card is a section's only, never with a table
    const last = (await help({ task: 'writeQuestions', scope: 'section', newCard: true, text: 'the changes of the plot', language: 'en' })).json() as Extract<SurveyHelpAnswer, { task: 'writeQuestions' }>;
    expect(last.proposal!.operations[0]).toEqual({ op: 'addPage', label: { en: 'Changes' }, name: 'tab_changes' });
    expect(last.proposal!.table!.name).toBe('changes');
    for (const payload of [{ scope: 'attribute', newCard: true }, { scope: 'section', newCard: 'yes', page: first }, { scope: 'section', newCard: true, table: id('integer_demo') }]) {
      expect((await help({ task: 'writeQuestions', text: 'x', language: 'en', ...payload })).statusCode).toBe(400);
    }
  });

  it('follows the switches and the limits for the new kinds, and refuses a person collecting', async () => {
    await setUp(false);
    const ask = (token = owner.token) => help({ task: 'reviewList', list: 'demo_codelist', language: 'en' }, token);
    expect((await ask()).json().error).toBe('ai_not_enabled');
    await ctx.app.inject({ method: 'PUT', url: `/v1/projects/${pid}/ai`, headers: bearer(owner.token), payload: { enabled: true } });
    expect((await ctx.app.inject({ method: 'PUT', url: '/v1/admin/settings', headers: bearer(owner.token), payload: { aiFollowUpsPerDay: 1 } })).statusCode).toBe(200);
    expect((await ask()).statusCode).toBe(200);
    expect((await ask()).json()).toMatchObject({ error: 'ai_daily_limit' });
    const collector = await ctx.store.createUser({ username: 'collector', passwordHash: 'x', email: null });
    await ctx.store.addMembership(pid, collector.id, 'operator');
    expect((await ask(await ctx.store.createSession(collector.id))).statusCode).toBe(403);
    await ctx.app.inject({ method: 'PUT', url: '/v1/admin/settings', headers: bearer(owner.token), payload: { aiEnabled: false } });
    expect((await ask()).json().error).toBe('ai_unavailable');
  });

  it('asks once more when the model ran out of room, and says why a call failed', async () => {
    await setUp();
    const out = (n: number) => aiResponse({ text: null, blocked: true, blockReason: 'MAX_TOKENS', outputTokens: n });
    const good = aiResponse({ text: JSON.stringify({ possible: false, why: 'The plot file has no country.' }) });
    const ask = () => help({ task: 'describeRelevance', question: id('integer_demo'), text: 'when the plot is located in Zambia', language: 'en' });
    // Out of room once: asked again with four times the tokens, and answered
    let fake = scripted([out(2048), good]);
    client = fake;
    let res = await ask();
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ when: null, why: 'The plot file has no country.' });
    expect(fake.requests.map((r) => r.maxOutputTokens)).toEqual([2048, 8192]);
    // Out of room twice: a 502 that says the model gave no usable answer, and the run keeps why
    fake = scripted([out(2048), out(8192)]);
    client = fake;
    res = await ask();
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ error: 'ai_failed', code: 'blocked' });
    const failed = (await ctx.store.listAiRuns(pid, 10))[0];
    expect(failed).toMatchObject({ status: 'failed', errorCode: 'blocked' });
    expect((await ctx.store.getAiRun(pid, failed.id))?.error).toContain('(MAX_TOKENS)');
    // Google refusing the credentials, the model not found, the quota spent: each says so
    for (const [status, code] of [[401, 'ai_refused'], [403, 'ai_refused'], [404, 'ai_model_missing'], [429, 'ai_quota'], [500, 'ai_unavailable']] as const) {
      client = { generate: async () => { throw new AiError('refused', { status }); } };
      res = await ask();
      expect(res.statusCode).toBe(502);
      expect(res.json()).toMatchObject({ error: 'ai_failed', code });
    }
  });
});
