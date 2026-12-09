// The survey designer's Undo (stage 3 of the new layout): the version kept before the last change, while the survey
// is still at that change, and what bringing it back does to the plots collected, compared survey to survey.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { surveyDesign } from '../src/survey/design.js';
import { SurveyEdit } from '../src/survey/edit.js';
import { restoreImpact } from '../src/survey/impact.js';
import type { DesignQuestion, SurveyDesignAnswer, SurveyOperation, SurveyUndoAnswer } from '../src/wire/survey.js';
import { demoCep } from './fixtures/cep.js';
import { batchRequest, bearer, createProject, envelope, makeContext, type TestContext } from './helpers.js';

const TEMPLATES = fileURLToPath(new URL('../templates/', import.meta.url));
const basic = readFileSync(`${TEMPLATES}collect_earth.idm.xml`);

const apply = (survey: Buffer, ...ops: SurveyOperation[]) => {
  const s = new SurveyEdit(survey);
  for (const op of ops) s.apply(op);
  return s.bytes();
};
const question = (survey: Uint8Array, name: string): DesignQuestion => {
  const d = surveyDesign(survey);
  return d.pages.flatMap((p) => p.items.flatMap((i) => (i.kind === 'table' ? i.columns : [i]))).find((q) => q.name === name)!;
};

describe('what bringing back an earlier survey does to the plots collected', () => {
  const records: { recordKey: string; summary: Record<string, string> }[] = [
    { recordKey: '1', summary: { collect_integer_integer_demo: '7', collect_code_code_demo: 'B', collect_text_notes: 'seen' } },
    { recordKey: '2', summary: { collect_integer_integer_demo: '', collect_code_code_demo: 'A' } },
  ];

  it('nothing, between a survey and itself, or for words alone', () => {
    expect(restoreImpact(basic, basic, records)).toEqual({ plots: 2, effects: [] });
    const relabelled = apply(basic, { op: 'setText', target: { kind: 'node', id: question(basic, 'integer_demo').id }, part: 'label', language: 'en', text: 'Trees' });
    expect(restoreImpact(relabelled, basic, records).effects).toEqual([]);
  });

  it('an attribute added since leaves its answers; a renamed or retyped one leaves those under its new key', () => {
    const added = apply(basic, { op: 'addQuestion', type: 'text', label: { en: 'Notes' }, name: 'notes', page: surveyDesign(basic).pages[0].name });
    expect(restoreImpact(added, basic, records).effects).toEqual([{ kind: 'questionDeleted', question: 'notes', answered: 1 }]);
    const id = question(basic, 'integer_demo').id;
    const renamed = apply(basic, { op: 'renameQuestion', id, name: 'trees' });
    const answeredRenamed = [{ recordKey: '1', summary: { collect_integer_trees: '4' } }];
    expect(restoreImpact(renamed, basic, answeredRenamed).effects).toEqual([{ kind: 'answersLeft', question: 'trees', name: 'integer_demo', answered: 1 }]);
    const decimal = apply(basic, { op: 'setType', id, type: 'decimal' });
    expect(restoreImpact(decimal, basic, [{ recordKey: '1', summary: { collect_real_integer_demo: '4.5' } }]).effects).toEqual([
      { kind: 'answersLeft', question: 'integer_demo', answered: 1 },
    ]);
  });

  it('an item added to a code list since leaves the plots that chose it', () => {
    const more = apply(basic, { op: 'addItem', list: 'demo_codelist', item: { code: 'Z', label: { en: 'Zed' } } });
    const chose: { recordKey: string; summary: Record<string, string> }[] = [...records, { recordKey: '3', summary: { collect_code_code_demo: 'Z' } }];
    expect(restoreImpact(more, basic, chose).effects).toEqual([{ kind: 'itemDeleted', list: 'demo_codelist', code: 'Z', chosen: 1 }]);
  });
});

describe('GET /v1/projects/:pid/survey/undo', () => {
  let ctx: TestContext;
  beforeEach(async () => {
    ctx = await makeContext();
  });
  afterEach(async () => {
    await ctx.app.close();
  });

  it('offers the version before the last change while the survey is at it, says what undoing does, and redoes', async () => {
    const p = await createProject(ctx.app);
    const up = await ctx.app.inject({ method: 'PUT', url: `/v1/projects/${p.projectId}/cep`, headers: { ...bearer(p.adminToken), 'content-type': 'application/zip' }, payload: demoCep() });
    expect(up.statusCode, up.body).toBeLessThan(300);
    const get = async () => (await ctx.app.inject({ method: 'GET', url: `/v1/projects/${p.projectId}/survey/design`, headers: bearer(p.adminToken) })).json() as SurveyDesignAnswer;
    const undo = async () => (await ctx.app.inject({ method: 'GET', url: `/v1/projects/${p.projectId}/survey/undo`, headers: bearer(p.adminToken) })).json() as SurveyUndoAnswer;
    const save = async (revision: string, operations: SurveyOperation[]) => {
      const res = await ctx.app.inject({ method: 'POST', url: `/v1/projects/${p.projectId}/survey/design`, headers: bearer(p.adminToken), payload: { revision, operations } });
      expect(res.statusCode, res.body).toBe(200);
      return res.json() as SurveyDesignAnswer;
    };
    const restore = async (vid: string, revision: string) =>
      (await ctx.app.inject({ method: 'POST', url: `/v1/projects/${p.projectId}/survey/versions/${vid}/restore`, headers: bearer(p.adminToken), payload: { revision } })).json() as SurveyDesignAnswer;

    const first = await get();
    // Nothing changed yet: nothing to undo
    expect(await undo()).toMatchObject({ version: null, revision: first.revision, effects: [] });
    const page = first.design!.pages[0].name;
    const added = await save(first.revision!, [{ op: 'addQuestion', type: 'text', label: { en: 'Notes' }, name: 'notes', page }]);
    // Answered since
    const sync = await batchRequest(ctx.app, p.projectId, p.projectToken, [envelope({ recordKey: '9,1', summary: { collect_text_notes: 'seen' } })]);
    expect(sync.statusCode, sync.body).toBe(200);
    const offer = await undo();
    expect(offer).toMatchObject({ version: expect.any(String), revision: added.revision, restore: false, plots: 1, effects: [{ kind: 'questionDeleted', question: 'notes', answered: 1 }] });
    const undone = await restore(offer.version!, offer.revision!);
    expect(undone.revision).toBe(first.revision);
    // Undoing the undo is a redo: the survey with the attribute again
    const redo = await undo();
    expect(redo).toMatchObject({ version: expect.any(String), restore: true, effects: [] });
    const redone = await restore(redo.version!, redo.revision!);
    expect(redone.revision).toBe(added.revision);
    // Once someone else's change came after it, the last change is theirs, still undoable; an upload forgets them all
    // (the demonstration file again would lose the answer to "notes": refused, src/surveyReplace.ts)
    const put = (cep: Buffer) => ctx.app.inject({ method: 'PUT', url: `/v1/projects/${p.projectId}/cep`, headers: { ...bearer(p.adminToken), 'content-type': 'application/zip' }, payload: cep });
    const lossy = await put(demoCep());
    expect(lossy.statusCode).toBe(409);
    expect(lossy.json()).toMatchObject({ error: 'survey_data_loss', losses: [{ question: 'collect_text_notes', reason: 'removed', plots: 1 }] });
    const served = await ctx.app.inject({ method: 'GET', url: `/v1/projects/${p.projectId}/cep`, headers: bearer(p.adminToken) });
    const up2 = await put(served.rawPayload);
    expect(up2.statusCode, up2.body).toBeLessThan(300);
    expect((await undo()).version).toBeNull();
    // Collectors cannot ask
    expect((await ctx.app.inject({ method: 'GET', url: `/v1/projects/${p.projectId}/survey/undo`, headers: bearer(p.projectToken) })).statusCode).toBe(403);
  });
});
