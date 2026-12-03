// The survey designer's stage 2 of the new layout: a question renamed with the expressions that name it, and given
// another kind of answer or another list, with what each does to the plots collected.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkSurvey } from '../src/survey/check.js';
import { surveyDesign } from '../src/survey/design.js';
import { SurveyEdit, SurveyEditError } from '../src/survey/edit.js';
import { surveyImpact } from '../src/survey/impact.js';
import type { DesignQuestion, SurveyOperation } from '../src/wire/survey.js';

const TEMPLATES = fileURLToPath(new URL('../templates/', import.meta.url));
const template = (name: string) => readFileSync(`${TEMPLATES}collect_earth${name}.idm.xml`);
const basic = template('');
const ipcc = template('_ipcc');

const apply = (survey: Buffer, ...ops: SurveyOperation[]) => {
  const s = new SurveyEdit(survey);
  for (const op of ops) s.apply(op);
  return s.bytes();
};
const questions = (survey: Buffer): DesignQuestion[] => {
  const d = surveyDesign(survey);
  return [...d.pages.flatMap((p) => p.items.flatMap((i) => (i.kind === 'table' ? i.columns : [i]))), ...d.fromPlotFile, ...d.calculated, ...d.hidden];
};
const question = (survey: Buffer, name: string) => questions(survey).find((q) => q.name === name)!;
const refusal = (survey: Buffer, op: SurveyOperation): SurveyEditError => {
  try {
    apply(survey, op);
  } catch (err) {
    if (err instanceof SurveyEditError) return err;
    throw err;
  }
  throw new Error('not refused');
};

describe('a question renamed', () => {
  it('takes its new name, and so do the conditions that name it', () => {
    // demo_date is required when code_demo is B; memo_text_demo is shown when yes_no_demo is yes
    const after = apply(basic, { op: 'renameQuestion', id: question(basic, 'code_demo').id, name: 'land_cover_class' }, { op: 'renameQuestion', id: question(basic, 'yes_no_demo').id, name: 'has_comment' });
    expect(question(after, 'code_demo')).toBeUndefined();
    expect(question(after, 'land_cover_class')).toMatchObject({ type: 'choice', list: 'demo_codelist', id: question(basic, 'code_demo').id });
    expect(question(after, 'demo_date').required).toMatchObject({ when: { parts: [{ question: 'land_cover_class' }] } });
    expect(question(after, 'memo_text_demo').shownWhen).toMatchObject({ parts: [{ question: 'has_comment', test: 'is' }] });
    // The survey still passes the check Collect Earth makes of it
    expect(checkSurvey(after)).toEqual(checkSurvey(basic));
    // Only the name and what names it changed
    const text = after.toString('latin1');
    expect(text).not.toMatch(/\bcode_demo\b/);
    expect(text).toContain('demo_codelist');
  });

  it('renames it in formulas and paths, not inside quotes nor in longer names', () => {
    // The IPCC survey's calculated values name land_use_category many times, also as a sub-list's parent
    const id = question(ipcc, 'land_use_category').id;
    const after = apply(ipcc, { op: 'renameQuestion', id, name: 'lu_now' });
    const text = after.toString('latin1');
    expect(text).not.toMatch(/(?<![\w$])land_use_category(?![\w(])/);
    // Longer names that start with it keep theirs
    expect(text).toContain('land_use_category_has_changed');
    expect(text).toContain('land_use_category_alias');
    expect(question(after, 'land_use_subdivision').parentQuestion).toBe('lu_now');
    expect(checkSurvey(after)).toEqual(checkSurvey(ipcc));
  });

  it('refuses a name taken or not a name, a key, a field Collect Earth fills, a value of the plot file, a table', () => {
    const id = question(basic, 'code_demo').id;
    expect(refusal(basic, { op: 'renameQuestion', id, name: 'integer_demo' }).code).toBe('nameTaken');
    expect(refusal(basic, { op: 'renameQuestion', id, name: 'Land Use' }).message).toMatch(/lower case/);
    expect(() => apply(basic, { op: 'renameQuestion', id: question(basic, 'id').id, name: 'plot_id' })).toThrow(SurveyEditError);
    expect(() => apply(basic, { op: 'renameQuestion', id: question(basic, 'elevation').id, name: 'height' })).toThrow(/plot file/);
    const table = surveyDesign(ipcc).pages.flatMap((p) => p.items).find((i) => i.kind === 'table')!;
    expect(() => apply(ipcc, { op: 'renameQuestion', id: table.id, name: 'cover' })).toThrow(/table/);
    // The same name: nothing changes
    expect(apply(basic, { op: 'renameQuestion', id, name: 'code_demo' }).equals(basic)).toBe(true);
  });

  it('refuses when another question has the same name and expressions name it', () => {
    // The IPCC survey has "coverage" and "percentage" in two tables, named by formulas
    const coverage = surveyDesign(ipcc).pages.flatMap((p) => p.items).flatMap((i) => (i.kind === 'table' ? i.columns : [])).filter((c) => c.name === 'percentage');
    expect(coverage.length).toBeGreaterThan(1);
    expect(refusal(ipcc, { op: 'renameQuestion', id: coverage[0].id, name: 'share' }).code).toBe('sameName');
  });

  it('says how many plots have an answer under the old name, also when none has', () => {
    const id = question(basic, 'integer_demo').id;
    const ops: SurveyOperation[] = [{ op: 'renameQuestion', id, name: 'tree_count' }];
    const records = [
      { recordKey: '1', summary: { collect_integer_integer_demo: '7' } },
      { recordKey: '2', summary: { collect_integer_integer_demo: '' } },
      { recordKey: '3', summary: { collect_integer_integer_demo: '12' } },
    ];
    expect(surveyImpact(basic, ops, records, apply(basic, ...ops)).effects).toEqual([{ kind: 'answersLeft', question: 'integer_demo', name: 'tree_count', answered: 2 }]);
    expect(surveyImpact(basic, ops, [], apply(basic, ...ops)).effects).toEqual([{ kind: 'answersLeft', question: 'integer_demo', name: 'tree_count', answered: 0 }]);
  });
});

describe('a question given another kind of answer', () => {
  it('stays the same question between a short and a long text, with its rules', () => {
    const q = question(basic, 'short_text_demo');
    const after = apply(basic, { op: 'setType', id: q.id, type: 'memo' });
    expect(question(after, 'short_text_demo')).toMatchObject({ type: 'memo', id: q.id, rules: q.rules, label: q.label });
    expect(apply(after, { op: 'setType', id: q.id, type: 'text' }).equals(basic)).toBe(true);
    expect(checkSurvey(after)).toEqual(checkSurvey(basic));
  });

  it('turns one answer into several and back, a whole number into a decimal one', () => {
    const code = question(basic, 'code_demo');
    const several = apply(basic, { op: 'setType', id: code.id, type: 'choices' });
    expect(question(several, 'code_demo')).toMatchObject({ type: 'choices', list: 'demo_codelist' });
    expect(question(apply(several, { op: 'setType', id: code.id, type: 'choice' }), 'code_demo').type).toBe('choice');
    const number = question(basic, 'integer_demo');
    const decimal = apply(basic, { op: 'setType', id: number.id, type: 'decimal' });
    expect(question(decimal, 'integer_demo')).toMatchObject({ type: 'decimal', rules: number.rules });
    expect(checkSurvey(decimal)).toEqual(checkSurvey(basic));
  });

  it('makes a text of a date, a choice of a text with its list, when nothing names it and it has no rule', () => {
    // demo_date: no rule, named by nothing
    const date = question(basic, 'demo_date');
    const text = apply(basic, { op: 'setType', id: date.id, type: 'text' });
    expect(question(text, 'demo_date')).toMatchObject({ type: 'text', id: date.id, required: date.required, label: date.label });
    const choice = apply(text, { op: 'setType', id: date.id, type: 'choice', list: 'demo_codelist' });
    expect(question(choice, 'demo_date')).toMatchObject({ type: 'choice', list: 'demo_codelist' });
    expect(checkSurvey(choice)).toEqual(checkSurvey(basic));
    // A choice needs a list, and one the survey has
    expect(() => apply(basic, { op: 'setType', id: date.id, type: 'choice' })).toThrow(/list/);
    expect(() => apply(basic, { op: 'setType', id: date.id, type: 'choice', list: 'nope' })).toThrow(SurveyEditError);
  });

  it('gives a choice another list, with nothing else changed; not while it has rules', () => {
    // degradation_year (IPCC): no rule, named by nothing
    const year = question(ipcc, 'degradation_year');
    const after = apply(ipcc, { op: 'setType', id: year.id, type: 'choice', list: 'plot_coverage' });
    expect(question(after, 'degradation_year')).toMatchObject({ type: 'choice', list: 'plot_coverage', shownWhen: year.shownWhen, required: year.required });
    expect(checkSurvey(after)).toEqual(checkSurvey(ipcc));
    // With a rule on its codes, its list stays until the rule is deleted
    const ruled = apply(ipcc, { op: 'addRule', id: year.id, rule: { kind: 'expression', text: "$this != '2000'", flag: 'error', message: {}, when: null } });
    expect(refusal(ruled, { op: 'setType', id: year.id, type: 'choice', list: 'plot_coverage' }).code).toBe('hasRules');
    // Several answers of the same list is the same question: its rule stays
    expect(question(apply(ruled, { op: 'setType', id: year.id, type: 'choices' }), 'degradation_year')).toMatchObject({ type: 'choices', list: 'years' });
  });

  it('refuses another kind while a condition names it or it has rules, and for a key, a calculated value, a sub-list', () => {
    // code_demo is named by demo_date's condition; integer_demo has a rule
    expect(refusal(basic, { op: 'setType', id: question(basic, 'code_demo').id, type: 'text' }).code).toBe('inUse');
    expect(refusal(basic, { op: 'setType', id: question(basic, 'integer_demo').id, type: 'text' }).code).toBe('hasRules');
    expect(() => apply(basic, { op: 'setType', id: question(basic, 'id').id, type: 'integer' })).toThrow(SurveyEditError);
    expect(refusal(basic, { op: 'setType', id: question(basic, 'calculated_elevation_range').id, type: 'text' }).code).toBe('typeStays');
    // land_use_subdivision follows land_use_category's answer; land_use_category is followed
    expect(refusal(ipcc, { op: 'setType', id: question(ipcc, 'land_use_subdivision').id, type: 'choices' }).code).toBe('typeStays');
    expect(refusal(ipcc, { op: 'setType', id: question(ipcc, 'land_use_category').id, type: 'choices' }).code).toBe('typeStays');
  });

  it('says what it does to the plots collected: answers left under the old kind, codes the new list lacks', () => {
    const number = question(basic, 'integer_demo');
    const toDecimal: SurveyOperation[] = [{ op: 'setType', id: number.id, type: 'decimal' }];
    const records: { recordKey: string; summary: Record<string, string> }[] = [
      { recordKey: '1', summary: { collect_integer_integer_demo: '7', collect_text_short_text_demo: 'abcdef', collect_code_degradation_year: '2010' } },
      { recordKey: '2', summary: { collect_integer_integer_demo: '', collect_code_degradation_year: '5' } },
    ];
    expect(surveyImpact(basic, toDecimal, records, apply(basic, ...toDecimal)).effects).toEqual([{ kind: 'answersLeft', question: 'integer_demo', answered: 1 }]);
    // A short text made long keeps its key: nothing to say
    const toMemo: SurveyOperation[] = [{ op: 'setType', id: question(basic, 'short_text_demo').id, type: 'memo' }];
    expect(surveyImpact(basic, toMemo, records, apply(basic, ...toMemo)).effects).toEqual([]);
    // Another list: the plots whose code it lacks
    const year = question(ipcc, 'degradation_year');
    const otherList: SurveyOperation[] = [{ op: 'setType', id: year.id, type: 'choice', list: 'plot_coverage' }];
    const effects = surveyImpact(ipcc, otherList, records, apply(ipcc, ...otherList)).effects;
    expect(effects).toEqual([{ kind: 'codesUnmatched', question: 'degradation_year', list: 'plot_coverage', chosen: expect.any(Number) }]);
  });
});
