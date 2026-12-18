// The attributes filled from the plot file and the columns that fill them, in each plot file
// (docs/plans/2026-12-11-calculated-and-plot-file-attributes.md, stage 2): by their order, not their names.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { zipCep } from '../src/cep.js';
import { plotFileFields } from '../src/survey/formModel.js';
import type { PlotFileColumnsAnswer, SurveyDesignAnswer } from '../src/wire/survey.js';
import { FIXTURE_DATE, realDemoCep } from './fixtures/cep.js';
import { bearer, createProject, makeContext, type TestContext } from './helpers.js';

const basic = readFileSync(fileURLToPath(new URL('../templates/collect_earth.idm.xml', import.meta.url)));

describe('GET /survey/plot-file-columns', () => {
  let ctx: TestContext;
  beforeEach(async () => {
    ctx = await makeContext();
  });
  afterEach(async () => {
    await ctx.app.close();
  });

  it("says each plot file's column for each attribute, its values, a column of another name, and the columns no attribute takes", async () => {
    const project = async () => {
      const p = await createProject(ctx.app);
      const files = unzipSync(realDemoCep());
      delete files['survey_guide.pdf'];
      const entries = new Map(Object.entries(files));
      entries.set('placemark.idm.xml', basic);
      const up = await ctx.app.inject({ method: 'PUT', url: `/v1/projects/${p.projectId}/cep`, headers: { ...bearer(p.adminToken), 'content-type': 'application/zip' }, payload: zipCep(entries, FIXTURE_DATE) });
      expect(up.statusCode, up.body).toBeLessThan(300);
      return {
        put: (name: string, csv: string) => ctx.app.inject({ method: 'PUT', url: `/v1/projects/${p.projectId}/csv-files/${name}`, headers: { ...bearer(p.adminToken), 'content-type': 'text/csv' }, payload: csv }),
        read: () => ctx.app.inject({ method: 'GET', url: `/v1/projects/${p.projectId}/survey/plot-file-columns`, headers: bearer(p.adminToken) }),
      };
    };
    const none = await createProject(ctx.app);
    expect((await ctx.app.inject({ method: 'GET', url: `/v1/projects/${none.projectId}/survey/plot-file-columns`, headers: bearer(none.adminToken) })).statusCode).toBe(404);
    const one = await project();
    expect((await one.put('full.csv', 'id,YCoordinate,XCoordinate,elevation,slope_deg,aspect,region\n1,-10,20,1200,5,90,North\n2,-10,21,1850,12,,South\n3,-10,22,2890,30,270,North\n')).statusCode).toBe(201);
    const res = await one.read();
    expect(res.statusCode, res.body).toBe(200);
    const answer = res.json() as PlotFileColumnsAnswer;
    // After the plot's id and its two coordinates, in the survey's order
    expect(answer.leading).toBe(3);
    // The coordinator's note: filled by the server, no column of the files
    expect(answer.attributes).toEqual([{ name: 'elevation', column: 3 }, { name: 'slope', column: 4 }, { name: 'aspect', column: 5 }, { name: 'coordinator_note', column: null }]);
    const full = answer.files[0]!;
    expect(full).toMatchObject({ filename: 'full.csv', plots: 3, hasHeader: true, columns: 7 });
    expect(full.attributes[0]).toMatchObject({ name: 'elevation', sameName: true, summary: { header: 'elevation', empty: 0, distinct: 3, range: { min: 1200, max: 2890 } } });
    // Read by its place: a column of another name fills it all the same, and that is said
    expect(full.attributes[1]).toMatchObject({ name: 'slope', sameName: false, summary: { header: 'slope_deg' } });
    expect(full.attributes[2]!.summary).toMatchObject({ empty: 1, distinct: 2 });
    // A column no attribute takes, its values listed
    expect(full.attributes[3]).toEqual({ name: 'coordinator_note', summary: null, sameName: null, byServer: true });
    expect(full.extra).toEqual([{ column: 6, header: 'region', empty: 0, distinct: 2, values: [{ value: 'North', count: 2 }, { value: 'South', count: 1 }], range: null }]);
    // A file without a header, one column short: the last attribute has none there
    const two = await project();
    expect((await two.put('short.csv', '7,-10,20,300,4\n8,-10,21,410,6\n')).statusCode).toBe(201);
    const short = ((await two.read()).json() as PlotFileColumnsAnswer).files[0]!;
    expect(short).toMatchObject({ hasHeader: false, columns: 5, extra: [] });
    expect(short.attributes.map((a) => (a.byServer ? 'server' : a.summary === null))).toEqual([false, false, true, 'server']);
    expect(short.attributes[0]).toMatchObject({ sameName: null, summary: { header: null, range: { min: 300, max: 410 } } });
  });
});

describe('adding an attribute from the plot file, and showing one read only', () => {
  let ctx: TestContext;
  beforeEach(async () => {
    ctx = await makeContext();
  });
  afterEach(async () => {
    await ctx.app.close();
  });

  it("adds it after the survey's last one, so that it takes the plot file's next column, and shows one read only", async () => {
    const p = await createProject(ctx.app);
    const files = unzipSync(realDemoCep());
    delete files['survey_guide.pdf'];
    const entries = new Map(Object.entries(files));
    entries.set('placemark.idm.xml', basic);
    expect((await ctx.app.inject({ method: 'PUT', url: `/v1/projects/${p.projectId}/cep`, headers: { ...bearer(p.adminToken), 'content-type': 'application/zip' }, payload: zipCep(entries, FIXTURE_DATE) })).statusCode).toBeLessThan(300);
    const design = async () => (await ctx.app.inject({ method: 'GET', url: `/v1/projects/${p.projectId}/survey/design`, headers: bearer(p.adminToken) })).json() as SurveyDesignAnswer;
    const save = async (operations: object[]) => ctx.app.inject({ method: 'POST', url: `/v1/projects/${p.projectId}/survey/design`, headers: bearer(p.adminToken), payload: { revision: (await design()).revision, operations } });
    const added = await save([
      { op: 'addList', name: 'regions', label: { en: 'Region' }, items: [{ code: 'North', label: { en: 'North' } }, { code: 'South', label: { en: 'South' } }] },
      { op: 'addPlotFileAttribute', label: { en: 'Region' }, name: 'region', type: 'choice', list: 'regions' },
      { op: 'addPlotFileAttribute', label: { en: 'Forest cover (%)' }, name: 'forest_cover', type: 'decimal' },
    ]);
    expect(added.statusCode, added.body).toBe(200);
    const d = (await design()).design!;
    // After the last one (the round is a key: before the coordinates, not one of these)
    expect(plotFileFields(d).map((q) => q.name)).toEqual(['elevation', 'slope', 'aspect', 'coordinator_note', 'region', 'forest_cover']);
    expect(d.fromPlotFile.find((q) => q.name === 'region')).toMatchObject({ type: 'choice', list: 'regions', fromPlotFile: true });
    const elevation = d.fromPlotFile.find((q) => q.name === 'elevation')!;
    expect((await save([{ op: 'setShowReadOnly', id: elevation.id, shown: true }])).statusCode).toBe(200);
    expect((await design()).design!.fromPlotFile.find((q) => q.name === 'elevation')!.showReadOnly).toBe(true);
    expect((await save([{ op: 'setShowReadOnly', id: elevation.id, shown: false }])).statusCode).toBe(200);
    expect((await design()).design!.fromPlotFile.find((q) => q.name === 'elevation')!.showReadOnly).toBeUndefined();
    expect((await save([{ op: 'setInHeader', id: elevation.id, shown: true }])).statusCode).toBe(200);
    expect((await design()).design!.fromPlotFile.find((q) => q.name === 'elevation')!.inHeader).toBe(true);
    expect((await save([{ op: 'setInHeader', id: elevation.id, shown: false }])).statusCode).toBe(200);
    expect((await design()).design!.fromPlotFile.find((q) => q.name === 'elevation')!.inHeader).toBeUndefined();
    // Not a value of the plot file; a name taken
    const asked = (await design()).design!.pages.flatMap((pg) => pg.items).find((i) => i.kind === 'question')!;
    expect((await save([{ op: 'setInHeader', id: asked.id, shown: true }])).statusCode).toBe(400);
    // A question left off the form and put back; a required one, a plot file's value and a key stay
    const free = (await design()).design!.pages.flatMap((pg) => pg.items).find((i) => i.kind === 'question' && i.required === 'never')!;
    expect((await save([{ op: 'setHidden', id: free.id, hidden: true }])).statusCode).toBe(200);
    expect((await design()).design!.hidden.find((q) => q.name === free.name)).toMatchObject({ uiHide: true, hidden: true });
    expect((await save([{ op: 'setRequired', id: free.id, required: true }, { op: 'setHidden', id: free.id, hidden: false }])).statusCode).toBe(200);
    expect((await design()).design!.pages.flatMap((pg) => pg.items).some((i) => i.name === free.name)).toBe(true);
    expect((await save([{ op: 'setHidden', id: free.id, hidden: true }])).statusCode).toBe(400);
    expect((await save([{ op: 'setHidden', id: elevation.id, hidden: true }])).statusCode).toBe(400);
    expect((await save([{ op: 'setShowReadOnly', id: asked.id, shown: true }])).statusCode).toBe(400);
    expect((await save([{ op: 'addPlotFileAttribute', label: { en: 'Again' }, name: 'region', type: 'text' }])).statusCode).toBe(400);
  });
});
