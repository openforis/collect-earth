// The survey designer's stage 7 (docs/plans/2026-11-18-survey-designer.md): formulas, conditions and rules written as
// expressions of Collect's language, each checked as Collect checks it before it is written. The changed basic template
// is written to the desktop's test resources, where DesignedSurveyIdmlTest reads it with Collect.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { zipCep } from '../src/cep.js';
import { surveyDesign } from '../src/survey/design.js';
import { SurveyEdit, SurveyEditError } from '../src/survey/edit.js';
import { newSurvey } from '../src/survey/templates.js';
import type { DesignQuestion, SurveyOperation } from '../src/wire/survey.js';
import { FIXTURE_DATE, realDemoCep } from './fixtures/cep.js';
import { bearer, createProject, makeContext, type TestContext } from './helpers.js';

const DESIGNER = fileURLToPath(new URL('../../collect-earth/collect-earth-app/src/test/resources/designer/', import.meta.url));
const basic = readFileSync(fileURLToPath(new URL('../templates/collect_earth.idm.xml', import.meta.url)));
const all = (survey: Buffer) => {
  const d = surveyDesign(survey);
  return [...d.pages.flatMap((p) => p.items), ...d.calculated, ...d.fromPlotFile, ...d.hidden] as DesignQuestion[];
};
const find = (survey: Buffer, name: string) => all(survey).find((q) => q.name === name)!;
const id = (name: string) => find(basic, name).id;
const apply = (survey: Buffer, ...ops: SurveyOperation[]) => {
  const s = new SurveyEdit(survey);
  for (const op of ops) s.apply(op);
  return s.bytes();
};
const refused = (op: SurveyOperation) => {
  try {
    apply(basic, op);
  } catch (err) {
    if (err instanceof SurveyEditError) return err.message;
    throw err;
  }
  return 'made';
};

describe('formulas, conditions and rules as text', () => {
  it("replaces a calculated value's formulas, values and expressions with their conditions", () => {
    const out = apply(basic, {
      op: 'setFormulas',
      id: id('calculated_elevation_range'),
      formulas: [
        { value: '1', when: 'elevation < 100' },
        { value: '2', when: 'elevation >= 100 and elevation < 200' },
        { expression: "'3'" },
      ],
    });
    expect(find(out, 'calculated_elevation_range').formulas!.map(({ value, expression, when }) => ({ value, expression, when }))).toEqual([
      { value: '1', expression: null, when: 'elevation < 100' },
      { value: '2', expression: null, when: 'elevation >= 100 and elevation < 200' },
      { value: null, expression: "'3'", when: null },
    ]);
    expect(new SurveyEdit(out).problems()).toEqual([]);
  });

  it('refuses what Collect would refuse, saying why', () => {
    const elevationRange = id('calculated_elevation_range');
    expect(refused({ op: 'setFormulas', id: elevationRange, formulas: [{ value: '1', when: 'nothing_here < 3' }] })).toMatch(/There is no question nothing_here/);
    expect(refused({ op: 'setFormulas', id: elevationRange, formulas: [{ value: '999' }] })).toBe('Formula 1: the list has no code 999.');
    expect(refused({ op: 'setFormulas', id: elevationRange, formulas: [{ value: '1', expression: "'1'" }] })).toBe('Formula 1 gives a value, another answer or an expression.');
    expect(refused({ op: 'setFormulas', id: elevationRange, formulas: [] })).toMatch(/1 to 100 formulas/);
    expect(refused({ op: 'setFormulas', id: id('integer_demo'), formulas: [{ value: '1' }] })).toBe('Only a calculated value has formulas.');
    expect(refused({ op: 'setExpression', id: id('integer_demo'), part: 'shownWhen', text: 'concat(' })).toMatch(/cannot be read/);
    // A whole number takes no decimals; a number with decimals takes both
    const calc = (type: 'integer' | 'decimal', value: string) =>
      refused({ op: 'addQuestion', label: { en: 'Calc' }, type, page: 'plot_tab', calculated: { shown: false, formulas: [{ value }] } });
    expect(calc('integer', '2.5')).toBe('Formula 1: 2.5 is not a number.');
    expect(calc('integer', '2')).toBe('made');
    expect(calc('decimal', '2.5')).toBe('made');
  });

  it("reads each formula's condition as the builder's rows, and an answer it only names", () => {
    const d = surveyDesign(newSurvey({ template: 'multipurpose', title: 'T', language: 'en', projectId: 'abcdef12', years: { first: 2000, last: 2024 } }).survey);
    const every = [...d.calculated, ...d.pages.flatMap((p) => p.items.flatMap((i) => (i.kind === 'table' ? i.columns : [])))];
    const q = (name: string) => every.find((x) => x.name === name)!;
    // Classes of a number: a range, all of two rows
    expect(q('calculated_slope').formulas!.find((f) => f.value === 'SLIGHT')!.whenRows).toMatchObject({
      kind: 'all',
      parts: [{ question: 'slope', test: 'gte', value: 6 }, { question: 'slope', test: 'lt', value: 16 }],
    });
    // Around north: any of two rows; no answer: "is not answered"
    expect(q('calculated_aspect').formulas!.find((f) => f.value === 'N')!.whenRows).toMatchObject({ kind: 'any', parts: [{ question: 'aspect', test: 'gt' }, { question: 'aspect', test: 'lte' }] });
    expect(q('calculated_slope').formulas!.find((f) => f.value === 'NA')!.whenRows).toMatchObject({ kind: 'all', parts: [{ question: 'aspect', test: 'notAnswered', value: null }] });
    // A value for each answer of another question
    expect(q('to_sub_label').formulas![0]).toMatchObject({ value: 'type I', whenRows: { kind: 'all', parts: [{ question: 'to_sub', test: 'is', value: 'Forest_type1' }] }, sameAs: null });
    // The same as another answer (the plot's, from the table's row)
    expect(q('to_lu').formulas![0]).toMatchObject({ expression: 'parent()/lu_t2', sameAs: 'lu_t2', whenRows: { kind: 'all', parts: [{ question: 'change_num', test: 'is', value: 1 }] } });
    // An expression of its own, and a formula with no condition
    expect(q('previous_label').formulas![0]).toMatchObject({ sameAs: null, whenRows: null });
  });

  it('writes cases: conditions from rows, another answer by its name', () => {
    const mp = newSurvey({ template: 'multipurpose', title: 'T', language: 'en', projectId: 'abcdef12', years: { first: 2000, last: 2024 } }).survey;
    const every = (s: Buffer) => surveyDesign(s).pages.flatMap((p) => p.items.flatMap((i) => (i.kind === 'table' ? i.columns : [])));
    const toLu = every(mp).find((c) => c.name === 'to_lu')!;
    const label = every(mp).find((c) => c.name === 'to_lu_label')!;
    const s = new SurveyEdit(mp);
    s.apply({ op: 'setFormulas', id: toLu.id, formulas: [{ sameAs: 'lu_t2', whenRows: { kind: 'all', parts: [{ question: 'change_num', test: 'is', value: 1 }] } }, { sameAs: 'from_lu' }] });
    s.apply({ op: 'setFormulas', id: label.id, formulas: [{ value: 'Forest', whenRows: { kind: 'all', parts: [{ question: 'to_lu', test: 'is', value: 'F' }] } }, { value: 'Other' }] });
    const out = s.bytes();
    const read = (name: string) => every(out).find((c) => c.name === name)!.formulas!;
    // From the table's row: the plot's answer through parent(), the row's own by its name
    expect(read('to_lu')).toMatchObject([
      { expression: 'parent()/lu_t2', when: 'change_num = 1', sameAs: 'lu_t2' },
      { expression: 'from_lu', when: null, sameAs: 'from_lu' },
    ]);
    expect(read('to_lu_label')).toMatchObject([{ value: 'Forest', when: "to_lu = 'F'" }, { value: 'Other', when: null }]);
    expect(new SurveyEdit(out).problems()).toEqual([]);
    expect(() => new SurveyEdit(mp).apply({ op: 'setFormulas', id: toLu.id, formulas: [{ sameAs: 'nothing_here' }] })).toThrow(/There is no question nothing_here/);
    expect(() => new SurveyEdit(mp).apply({ op: 'setFormulas', id: toLu.id, formulas: [{ sameAs: 'lu_t2', expression: 'x' }] })).toThrow(/a value, another answer or an expression/);
  });

  it('keeps a value its formulas give already though the list lacks it, and refuses a new one', () => {
    const mp = newSurvey({ template: 'multipurpose', title: 'T', language: 'en', projectId: 'abcdef12', years: { first: 2000, last: 2024 } }).survey;
    const slope = surveyDesign(mp).calculated.find((q) => q.name === 'calculated_slope')!;
    // The template's slope classes give NA, which their list lacks: saved again in another order, they stay
    expect(slope.formulas!.some((f) => f.value === 'NA')).toBe(true);
    const asWritten = slope.formulas!.map((f) => ({ ...(f.value !== null ? { value: f.value } : { expression: f.expression! }), ...(f.when ? { when: f.when } : {}) }));
    const s = new SurveyEdit(mp);
    s.apply({ op: 'setFormulas', id: slope.id, formulas: [...asWritten.slice(1), asWritten[0]!] });
    expect(surveyDesign(s.bytes()).calculated.find((q) => q.name === 'calculated_slope')!.formulas![0]!.value).toBe((asWritten[1] as { value?: string }).value);
    expect(() => new SurveyEdit(mp).apply({ op: 'setFormulas', id: slope.id, formulas: [...asWritten, { value: 'ZZZ' }] })).toThrow(/the list has no code ZZZ/);
  });

  it('adds a value worked out by the form, with its cases: on the plot, or a column of a table', () => {
    const mp = newSurvey({ template: 'multipurpose', title: 'T', language: 'en', projectId: 'abcdef12', years: { first: 2000, last: 2024 } }).survey;
    const d = surveyDesign(mp);
    const page = d.pages[0]!.name;
    const change = d.pages.flatMap((p) => p.items).find((i) => i.kind === 'table' && i.name === 'change')!;
    const s = new SurveyEdit(mp);
    s.apply({
      op: 'addQuestion',
      type: 'integer',
      label: { en: 'Elevation class' },
      name: 'elevation_class',
      page,
      calculated: { formulas: [{ value: '1', whenRows: { kind: 'all', parts: [{ question: 'elevation', test: 'lt', value: 1000 }] } }, { value: '2' }] },
    });
    s.apply({ op: 'addQuestion', type: 'text', label: { en: 'Previous land use' }, name: 'previous_lu', table: change.id, calculated: { formulas: [{ sameAs: 'lu_t2' }], shown: true } });
    const out = s.bytes();
    const after = surveyDesign(out);
    const added = after.calculated.find((q) => q.name === 'elevation_class')!;
    // Left off the form, its cases as written
    expect(added).toMatchObject({ hidden: true, formulas: [{ value: '1', when: 'elevation < 1000' }, { value: '2', when: null }] });
    const column = after.pages.flatMap((p) => p.items).flatMap((i) => (i.kind === 'table' ? i.columns : [])).find((c) => c.name === 'previous_lu')!;
    expect(column).toMatchObject({ hidden: false, formulas: [{ expression: 'parent()/lu_t2', sameAs: 'lu_t2' }] });
    expect(new SurveyEdit(out).problems()).toEqual([]);
    const refuse = (extra: object) => () => new SurveyEdit(mp).apply({ op: 'addQuestion', type: 'integer', label: { en: 'X' }, page, calculated: { formulas: [{ value: '1' }] }, ...extra } as SurveyOperation);
    expect(refuse({ required: true })).toThrow(/never required/);
    expect(refuse({ type: 'date' })).toThrow(/a choice, yes\/no, a number or a short text/);
    expect(refuse({ calculated: { formulas: [] } })).toThrow(/1 to 100 formulas/);
  });

  it('writes a show-when and a required-when as expressions, and takes them away', () => {
    const out = apply(
      basic,
      { op: 'setExpression', id: id('integer_demo'), part: 'shownWhen', text: "starts-with(short_text_demo, 'P')" },
      { op: 'setExpression', id: id('short_text_demo'), part: 'required', text: 'elevation > 1000' },
    );
    expect(find(out, 'integer_demo').shownWhen).toEqual({ kind: 'advanced', text: "starts-with(short_text_demo, 'P')" });
    expect(find(out, 'short_text_demo').required).toMatchObject({ when: { kind: 'all', parts: [{ question: 'elevation', test: 'gt', value: 1000 }] } });
    expect(new SurveyEdit(out).problems()).toEqual([]);
    const back = apply(out, { op: 'setExpression', id: id('integer_demo'), part: 'shownWhen', text: null }, { op: 'setExpression', id: id('short_text_demo'), part: 'required', text: null });
    expect(find(back, 'integer_demo').shownWhen).toBeNull();
    expect(find(back, 'short_text_demo').required).toBe('never');
  });

  it("writes a rule as an expression, and the trial of stage 7 the desktop's test reads", () => {
    const out = apply(
      basic,
      { op: 'addRule', id: id('integer_demo'), rule: { flag: 'warning', message: { en: 'Not 13' }, when: null, kind: 'expression', text: '$this != 13', whenText: "idm:blank(short_text_demo) or short_text_demo != 'x'" } },
      { op: 'setFormulas', id: id('calculated_slope_class'), formulas: [{ value: 'FLAT', when: 'slope <= 5' }, { value: 'STEEP' }] },
      { op: 'setExpression', id: id('memo_text_demo'), part: 'shownWhen', text: 'yes_no_demo = true() and integer_demo > 6' },
    );
    expect(find(out, 'integer_demo').rules[1]).toMatchObject({
      flag: 'warning',
      message: { en: 'Not 13' },
      // Written as text, read back as rows where the rows say it exactly
      when: { kind: 'any', parts: [{ question: 'short_text_demo', test: 'notAnswered', value: null }, { question: 'short_text_demo', test: 'isNot', value: 'x' }] },
      kind: 'advanced',
      text: '$this != 13',
      expression: true,
    });
    expect(new SurveyEdit(out).problems()).toEqual([]);
    const path = `${DESIGNER}text.idm.xml`;
    if (process.env.UPDATE_DESIGNER_IDML === '1' || !existsSync(path)) writeFileSync(path, out);
    expect(readFileSync(path, 'latin1').replace(/\r\n/g, '\n')).toBe(out.toString('latin1').replace(/\r\n/g, '\n'));
  });
});

describe('POST /survey/check', () => {
  let ctx: TestContext;
  beforeEach(async () => {
    ctx = await makeContext();
  });
  afterEach(async () => {
    await ctx.app.close();
  });

  it('checks a typed expression from the place of its question, writing nothing', async () => {
    const files = unzipSync(realDemoCep());
    delete files['survey_guide.pdf'];
    const entries = new Map(Object.entries(files));
    entries.set('placemark.idm.xml', basic);
    const p = await createProject(ctx.app);
    await ctx.app.inject({ method: 'PUT', url: `/v1/projects/${p.projectId}/cep`, headers: { ...bearer(p.adminToken), 'content-type': 'application/zip' }, payload: zipCep(entries, FIXTURE_DATE) });
    const check = (payload: object) => ctx.app.inject({ method: 'POST', url: `/v1/projects/${p.projectId}/survey/check`, headers: bearer(p.adminToken), payload });
    expect((await check({ id: id('integer_demo'), kind: 'boolean', text: 'elevation > 100' })).json()).toEqual({ ok: true });
    expect((await check({ id: id('integer_demo'), kind: 'boolean', text: 'elevashun > 100' })).json()).toEqual({
      ok: false,
      code: 'unknownQuestion',
      values: { name: 'elevashun', in: 'plot' },
      beyondCollect: false,
    });
    expect((await check({ id: id('integer_demo'), kind: 'value', text: 'idm:nothing()' })).json()).toMatchObject({ ok: false, code: 'unknownFunction' });
    expect((await check({ id: 999999, kind: 'boolean', text: 'true()' })).statusCode).toBe(400);
  });
});
