// A list's answers replaced by a code list file's (Collect's code list import, in the dashboard's designer): the
// answers kept keep their place in the survey, the others are added or deleted, the file's languages only are written,
// and what that does to the plots collected is counted before saving.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { zipCep } from '../src/cep.js';
import { surveyDesign } from '../src/survey/design.js';
import { SurveyEdit } from '../src/survey/edit.js';
import { surveyImpact } from '../src/survey/impact.js';
import type { DesignListItem, ImportedItem, SurveyDesignAnswer, SurveyOperation } from '../src/wire/survey.js';
import { FIXTURE_DATE, realDemoCep } from './fixtures/cep.js';
import { batchRequest, bearer, createProject, envelope, makeContext, type TestContext } from './helpers.js';

const TEMPLATES = fileURLToPath(new URL('../templates/', import.meta.url));
const basic = readFileSync(`${TEMPLATES}collect_earth.idm.xml`);
const apply = (survey: Buffer, ...ops: SurveyOperation[]) => {
  const s = new SurveyEdit(survey);
  for (const op of ops) s.apply(op);
  return s.bytes();
};
const list = (survey: Buffer, name: string) => surveyDesign(survey).lists.find((l) => l.name === name)!;
const item = (code: string, en: string, items: ImportedItem[] = [], more: Partial<ImportedItem> = {}): ImportedItem => ({ code, label: { en }, help: {}, items, ...more });
const tree = (items: DesignListItem[]): unknown[] => items.map((i) => (i.items.length > 0 ? [i.code, tree(i.items)] : i.code));
const setItems = (items: ImportedItem[], more: Partial<Extract<SurveyOperation, { op: 'setListItems' }>> = {}): SurveyOperation => ({
  op: 'setListItems',
  list: 'demo_codelist',
  items,
  labelLanguages: ['en'],
  helpLanguages: [],
  ...more,
});

describe("a list's answers replaced by a code list file's", () => {
  it('keeps the answers of the same code (their id, their texts in the languages the file has not), adds and deletes the others', () => {
    const before = list(basic, 'demo_codelist');
    const b = before.items.find((i) => i.code === 'B')!;
    const out = apply(basic, setItems([item('C', 'Third', [], { help: { en: 'The third one' } }), item('B', 'Second, renamed'), item('D', 'Fourth', [], { qualifiable: true })], { helpLanguages: ['en'] }));
    const after = list(out, 'demo_codelist');
    expect(after.items.map((i) => i.code)).toEqual(['C', 'B', 'D']);
    const b2 = after.items[1];
    expect(b2.id).toBe(b.id);
    expect(b2.label.en).toBe('Second, renamed');
    expect(b2.label.es).toBe(b.label.es);
    expect(after.items[0].help).toEqual({ en: 'The third one' });
    expect(after.items[2].qualifiable).toBe(true);
    expect(new Set(after.items.map((i) => i.id)).size).toBe(3);
    expect(new SurveyEdit(out).problems()).toEqual([]);
  });

  it('builds levels as the file has them, named as the file names them; an answer moved under another keeps its place', () => {
    const regions = apply(basic, { op: 'addList', name: 'regions', label: { en: 'Regions' }, items: [{ code: 'x', label: { en: 'X' } }] });
    const out = apply(regions, {
      op: 'setListItems',
      list: 'regions',
      items: [item('N', 'North', [item('1', 'Lakes'), item('2', 'Hills')]), item('S', 'South', [item('3', 'Coast')])],
      labelLanguages: ['en', 'es'],
      helpLanguages: [],
      levels: ['province', 'district'],
    });
    const regionList = list(out, 'regions');
    expect(tree(regionList.items)).toEqual([['N', ['1', '2']], ['S', ['3']]]);
    expect(regionList.levels).toEqual(['province', 'district']);
    // A language of the file's with an empty cell: no text in it
    expect(regionList.items[0].label).toEqual({ en: 'North' });
    expect(new SurveyEdit(out).problems()).toEqual([]);
    // Again with the same file: the same survey
    expect(apply(out, { op: 'setListItems', list: 'regions', items: [item('N', 'North', [item('1', 'Lakes'), item('2', 'Hills')]), item('S', 'South', [item('3', 'Coast')])], labelLanguages: ['en', 'es'], helpLanguages: [], levels: ['province', 'district'] }).equals(out)).toBe(true);
    // Flat again: the answers under it are gone, the levels are kept (Collect's lists keep theirs too)
    const flat = apply(out, { op: 'setListItems', list: 'regions', items: [item('N', 'North'), item('2', 'Hills')], labelLanguages: ['en'], helpLanguages: [] });
    expect(tree(list(flat, 'regions').items)).toEqual(['N', '2']);
    expect(list(flat, 'regions').items[1].id).toBe(regionList.items[0].items[1].id);
    expect(new SurveyEdit(flat).problems()).toEqual([]);
  });

  it("refuses a file without answers, a code twice in the list, a language the survey has not, and deleting an answer the survey's logic uses", () => {
    expect(() => apply(basic, setItems([]))).toThrow(/at least one/);
    expect(() => apply(basic, setItems([item('B', 'One'), item('B', 'Two')]))).toThrow(/more than once/);
    expect(() => apply(basic, setItems([item('A', 'One', [item('B', 'Two')]), item('B', 'Two')]))).toThrow(/more than once/);
    expect(() => apply(basic, setItems([item('A', 'A'), item('B', 'B')], { labelLanguages: ['de'] }))).toThrow(/no language de/);
    expect(() => apply(basic, setItems([item('A', 'A'), item('B b', 'B')]))).toThrow(/characters/);
    // B is named by demo_date's condition
    expect(() => apply(basic, setItems([item('A', 'A')]))).toThrow(/demo_date/);
  });

  it('counts the plots that chose an answer the file has not', () => {
    const records = [
      { recordKey: '1', summary: { collect_code_code_demo: 'A' } },
      { recordKey: '2', summary: { collect_code_code_demo: 'B' } },
    ];
    expect(surveyImpact(basic, [setItems([item('B', 'B'), item('C', 'C')])], records)).toEqual({
      plots: 2,
      effects: [{ kind: 'itemDeleted', list: 'demo_codelist', code: 'A', chosen: 1 }],
    });
  });

  it('counts each code a replacement deletes, the records read once for all of them', () => {
    const records = [
      { recordKey: '1', summary: { collect_code_code_demo: 'A' } },
      { recordKey: '2', summary: { collect_code_code_demo: 'B' } },
      { recordKey: '3', summary: { collect_code_code_demo: 'A' } },
      { recordKey: '4', summary: { collect_code_code_demo: 'A===B' } },
      { recordKey: '5', summary: { collect_code_code_demo: 'C' } },
    ];
    expect(surveyImpact(basic, [setItems([item('C', 'C')])], records).effects).toEqual([
      { kind: 'itemDeleted', list: 'demo_codelist', code: 'A', chosen: 3 },
      { kind: 'itemDeleted', list: 'demo_codelist', code: 'B', chosen: 2 },
    ]);
  });
});

describe('the route', () => {
  let ctx: TestContext;
  beforeEach(async () => {
    ctx = await makeContext();
  });
  afterEach(async () => {
    await ctx.app.close();
  });

  it("counts the plots, saves a file's answers, and refuses one it cannot read", async () => {
    const files = unzipSync(realDemoCep());
    delete files['survey_guide.pdf'];
    const entries = new Map(Object.entries(files));
    entries.set('placemark.idm.xml', basic);
    const p = await createProject(ctx.app);
    const up = await ctx.app.inject({ method: 'PUT', url: `/v1/projects/${p.projectId}/cep`, headers: { ...bearer(p.adminToken), 'content-type': 'application/zip' }, payload: zipCep(entries, FIXTURE_DATE) });
    expect(up.statusCode, up.body).toBeLessThan(300);
    const sync = await batchRequest(ctx.app, p.projectId, p.projectToken, [envelope({ recordKey: '7', operator: 'ana', summary: { collect_code_code_demo: 'A', collect_text_id: '7' } })]);
    expect(sync.statusCode, sync.body).toBe(200);
    const url = `/v1/projects/${p.projectId}/survey/design`;
    const first = (await ctx.app.inject({ method: 'GET', url, headers: bearer(p.adminToken) })).json() as SurveyDesignAnswer;
    const ops = [setItems([item('B', 'Bee'), item('C', 'Sea', [item('C1', 'Under')])], { levels: ['kind', 'sub_kind'] })];
    const impact = await ctx.app.inject({ method: 'POST', url: `${url}/impact`, headers: bearer(p.adminToken), payload: { operations: ops } });
    expect(impact.json()).toEqual({ plots: 1, effects: [{ kind: 'itemDeleted', list: 'demo_codelist', code: 'A', chosen: 1 }] });
    const saved = await ctx.app.inject({ method: 'POST', url, headers: bearer(p.adminToken), payload: { revision: first.revision, operations: ops } });
    expect(saved.statusCode, saved.body).toBe(200);
    const after = (saved.json() as SurveyDesignAnswer).design!.lists.find((l) => l.name === 'demo_codelist')!;
    expect(tree(after.items)).toEqual(['B', ['C', ['C1']]]);
    expect(after.levels).toEqual(['kind', 'sub_kind']);
    const bad = await ctx.app.inject({ method: 'POST', url: `${url}/impact`, headers: bearer(p.adminToken), payload: { operations: [{ ...ops[0], items: [{ code: 'x' }] }] } });
    expect(bad.statusCode).toBe(400);
    // Ten levels are taken (the last level's answers have none under them), eleven are not
    const deep = (n: number): ImportedItem => item(`L${n}`, `Level ${n}`, n > 1 ? [deep(n - 1)] : []);
    const levels = (n: number) => setItems([item('B', 'Bee'), deep(n)], { levels: Array.from({ length: n }, (_, i) => `level${i + 1}`) });
    const ten = await ctx.app.inject({ method: 'POST', url: `${url}/impact`, headers: bearer(p.adminToken), payload: { operations: [levels(10)] } });
    expect(ten.statusCode, ten.body).toBe(200);
    const eleven = await ctx.app.inject({ method: 'POST', url: `${url}/impact`, headers: bearer(p.adminToken), payload: { operations: [{ ...levels(10), items: [deep(11)] }] } });
    expect(eleven.statusCode).toBe(400);
  });
});
