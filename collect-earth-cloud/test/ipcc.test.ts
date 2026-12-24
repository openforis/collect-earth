import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { analysisModel } from '../src/analysis.js';
import { readCep, readZip, zipCep } from '../src/cep.js';
import { ghgiXml, IPCC_END_YEAR, IPCC_START_YEAR, ipccPlots, ipccSurvey, landUnitsCsv, landUseIn, matrixSheets, perPlotCsv, strataMatrixSheets, timeSeriesXml, type IpccPlot, type Subdivision } from '../src/ipcc.js';
import { batchRequest, bearer, createProject, envelope, makeContext, setupPlatformAdmin, type TestContext } from './helpers.js';
import { newSurvey } from '../src/survey/templates.js';
import { demoCep, FIXTURE_DATE } from './fixtures/cep.js';

const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)));
type Summaries = Record<string, Record<string, string>>;
// The survey of a desktop export, with the ipcc_<year>_* questions IPCCSurveyAdapter wrote into it, and records of it as
// Collect Earth sends them: Collect worked out those questions (collect-import/SummaryDump.java, ipccScenarios.py)
const survey = ipccSurvey(analysisModel(new TextDecoder().decode(readZip(fixture('desktop-xml-export.zip')).get('idml.xml')!)));
const exported: Summaries = JSON.parse(fixture('collect-import/desktop-xml-export.summaries.json').toString('utf8'));
const scenarios: Summaries = JSON.parse(fixture('collect-import/ipcc-scenarios.summaries.json').toString('utf8'));
const YEARS = Array.from({ length: IPCC_END_YEAR - IPCC_START_YEAR + 1 }, (_, i) => IPCC_START_YEAR + i);

/** The plots of some summaries, the land uses worked out by the rules (not read from the survey's own questions). */
const plotsOf = (summaries: Summaries, areas: Record<string, number> = {}) =>
  ipccPlots({ ...survey, own: new Map(), id: undefined }, Object.entries(summaries).map(([id, summary]) => ({ id, summary, area: areas[id] ?? null })));
const byId = (plots: IpccPlot[], id: string) => plots.find((p) => p.id === id)!;

describe("a plot's land use in each year", () => {
  it('is what Collect works out with the rules IPCCSurveyAdapter writes into the survey', () => {
    const all = { ...exported, ...scenarios };
    const plots = plotsOf(all);
    expect(plots).toHaveLength(17);
    for (const p of plots) {
      const summary = all[p.id];
      YEARS.forEach((year, i) => {
        expect(p.years[i], `${p.id} in ${year}`).toEqual({ category: summary[`collect_code_ipcc_${year}_category`], subdivision: summary[`collect_code_ipcc_${year}_subdivision`] });
      });
    }
    // what the scenarios are: forest to cropland in 2010; grassland since 2005 from forest, settlement since 2018
    expect(byId(plots, '1/9001.xml').years[9]).toEqual({ category: 'F', subdivision: 'broadleaf_dec' });
    expect(byId(plots, '1/9001.xml').years[10]).toEqual({ category: 'C', subdivision: 'annual_crops' });
    expect(byId(plots, '1/9004.xml').years.map((y) => y.category).join('')).toBe('FFFFFGGGGGGGGGGGGGSSSSSS');
  });

  it("is read from the survey's own yearly questions when it has them", () => {
    const own = ipccPlots(survey, [{ id: '1', summary: { ...scenarios['1/9001.xml'], collect_code_ipcc_2000_category: 'G' }, area: null }]);
    expect(own[0].years[0].category).toBe('G');
    expect(own[0].years[23]).toEqual({ category: 'C', subdivision: 'annual_crops' });
  });
});

describe('what the survey needs', () => {
  it("is the IPCC template's questions and the strata's", () => {
    expect(survey.missing).toEqual([]);
    expect(survey.subdivisions.filter((s) => s.category === 'S').map((s) => [s.code, s.id, s.management])).toEqual([
      ['city', 1, 'OTHER'],
      ['village', 2, 'OTHER'],
      ['mining', 3, 'OTHER'],
      ['infrastructure', 4, 'OTHER'],
      ['built_up', 5, 'OTHER'],
      ['urban_park', 6, 'OTHER'],
    ]);
    const none = ipccSurvey({ languages: ['en'], tables: [{ name: 'plot', labels: {}, keyColumn: null, columns: [] }], lists: {} });
    expect(none.missing).toEqual([
      'land_use_subcategory',
      'land_use_subdivision',
      'land_use_initial_subdivision',
      'land_use_subcategory_year_of_change',
      'land_use_subdivision_change',
      'land_use_subdivision_year_of_change',
      'second_lu_change',
      'second_lu_conversion',
      'second_lu_conversion_year',
      'second_lu_subdivision',
      'climate',
      'soil',
      'gez',
    ]);
  });
});

describe('a survey made from the multi-purpose template', () => {
  const made = newSurvey({ template: 'multipurpose', title: 'Many uses', language: 'en', years: { first: 2000, last: 2025 }, projectId: 'abcd1234' }).survey;
  const multi = ipccSurvey(analysisModel(new TextDecoder().decode(made)));
  type Row = { yr?: number; type?: string; lu?: string; sub?: string };
  const summaryOf = (lu: string, sub: string, rows: Row[]) => ({
    collect_code_lu_t2: lu,
    collect_code_sub_t2: sub,
    collect_code_climate: '10',
    ...Object.fromEntries(
      rows.flatMap((r, i) => [
        [`collect_entity_change[${i + 1}].code_change_yr`, String(r.yr ?? '')],
        [`collect_entity_change[${i + 1}].code_lu_change_type`, r.type ?? 'lu_change'],
        [`collect_entity_change[${i + 1}].code_from_lu`, r.lu ?? ''],
        [`collect_entity_change[${i + 1}].code_from_sub`, r.sub ?? ''],
      ]),
    ),
  });
  const plotWith = (lu: string, sub: string, rows: Row[], area: number | null = null) => ipccPlots(multi, [{ id: '1', summary: summaryOf(lu, sub, rows), area }])[0];
  const line = (p: IpccPlot) => p.years.map((y) => y.category).join('');

  it('has what the exports need: its land use and its table of changes', () => {
    expect(multi.missing).toEqual([]);
    expect(multi.changes).not.toBeNull();
    // its perennial crops are perennial; the management of the rest is the desktop's
    expect(multi.subdivisions.filter((s) => s.category === 'C').map((s) => [s.code, s.management])).toEqual([['Annual_crop', 'ANNUAL'], ['Perennial_crop', 'PERENNIAL']]);
    // the IPCC template is read by its own questions
    expect(survey.changes).toBeNull();
  });

  it('gives each year its land use, going back over the changes, however many', () => {
    expect(line(plotWith('F', 'Forest_type1', []))).toBe('F'.repeat(24));
    const twice = plotWith('S', 'Settlement_type1', [{ yr: 2018, lu: 'C', sub: 'Annual_crop' }, { yr: 2005, lu: 'F', sub: 'Forest_type1' }]);
    expect(line(twice)).toBe('FFFFF' + 'C'.repeat(13) + 'SSSSSS');
    expect(twice.years[4]).toEqual({ category: 'F', subdivision: 'Forest_type1' });
    expect(twice.years[5]).toEqual({ category: 'C', subdivision: 'Annual_crop' });
    const thrice = plotWith('S', 'Settlement_type1', [{ yr: 2018, lu: 'C', sub: 'Annual_crop' }, { yr: 2010, lu: 'G', sub: 'Grassland_type1' }, { yr: 2005, lu: 'F', sub: 'Forest_type1' }]);
    expect(line(thrice)).toBe('FFFFF' + 'GGGGG' + 'CCCCCCCC' + 'SSSSSS');
    // a change after the last year of the files is not in them yet
    expect(line(plotWith('C', 'Annual_crop', [{ yr: 2024, lu: 'F', sub: 'Forest_type1' }]))).toBe('F'.repeat(24));
  });

  it('does not take a disturbance, or a change without its year, for a change of land use', () => {
    const disturbed = plotWith('F', 'Forest_type2', [{ yr: 2015, type: 'disturbance' }, { yr: 2008, lu: 'C', sub: 'Annual_crop' }, { lu: 'G', sub: 'Grassland_type1' }]);
    expect(line(disturbed)).toBe('C'.repeat(8) + 'F'.repeat(16));
    expect(disturbed.answers).toMatchObject({ subcategory: 'CF', changeYear: '2008', secondChange: 'false' });
  });

  it("says the same as the IPCC template's answers, which the file for the IPCC Inventory Software is made from", () => {
    const cases: [string, string, Row[]][] = [
      ['F', 'Forest_type1', []],
      ['C', 'Annual_crop', [{ yr: 2010, lu: 'F', sub: 'Forest_type1' }]],
      ['C', 'Perennial_crop', [{ yr: 2012, lu: 'C', sub: 'Annual_crop' }]],
      ['S', 'Settlement_type1', [{ yr: 2018, lu: 'C', sub: 'Annual_crop' }, { yr: 2005, lu: 'F', sub: 'Forest_type1' }]],
      ['F', 'Forest_type2', [{ yr: 2016, lu: 'G', sub: 'Grassland_type1' }, { yr: 2003, lu: 'F', sub: 'Forest_type1' }]],
    ];
    for (const [lu, sub, rows] of cases) {
      const p = plotWith(lu, sub, rows);
      expect(p.years, `${sub} ${JSON.stringify(rows)}`).toEqual(YEARS.map((y) => landUseIn(p.answers, y)));
    }
  });

  it('makes the matrices and the file for the IPCC Inventory Software, every hectare in it', () => {
    const all = ipccPlots(multi, [
      { id: '1', summary: summaryOf('C', 'Annual_crop', [{ yr: 2010, lu: 'F', sub: 'Forest_type1' }]), area: 100 },
      { id: '2', summary: summaryOf('C', 'Perennial_crop', [{ yr: 2012, lu: 'C', sub: 'Annual_crop' }]), area: 30 },
      { id: '3', summary: summaryOf('F', 'Forest_type1', []), area: 7 },
    ]);
    const sheet = matrixSheets(multi, all).find((s) => s.title === 'LU Matrix 2009-2010')!;
    expect(sheet.rows.flat()).toContain(100);
    const xml = ghgiXml(multi, all, { country: 'SRL', regionOf: () => 'X', soilRemarks: new Map() });
    const units = [...xml.matchAll(/isSource="true">([^<]*)</g)].map((m) => Number(m[1]));
    expect(units.sort((a, b) => a - b)).toEqual([7, 30, 100]);
    expect(xml).toContain('<convYear>2010</convYear>');
  });
});

describe('the land use change matrices (IPCCDataExportMatrixExcel)', () => {
  // 101: broadleaf evergreen forest all along; 9001: broadleaf deciduous forest, cropland in 2010; 9004: broadleaf
  // evergreen forest, grassland in 2005, settlement in 2018; 102: not submitted, so blank
  const plots = plotsOf({ '101': exported['1/247102.xml'], '102': exported['1/247103.xml'], '9001': scenarios['1/9001.xml'], '9004': scenarios['1/9004.xml'] }, { 101: 5, 9001: 10, 9004: 20 });

  it('has one sheet for each year and the next, the hectares that went from each subdivision to each other', () => {
    const sheets = matrixSheets(survey, plots);
    expect(sheets.map((s) => s.title)).toEqual(YEARS.slice(0, -1).map((y) => `LU Matrix ${y}-${y + 1}`));
    expect(sheets[4].rows).toEqual([
      ['Transition 2004/2005', 'F / Managed / Broadleaf deciduous', 'F / Managed / Broadleaf evergreen', 'G / Managed / Grassland'],
      ['F / Managed / Broadleaf deciduous', 10, 0, 0],
      ['F / Managed / Broadleaf evergreen', 0, 5, 20],
      ['G / Managed / Grassland', 0, 0, 0],
    ]);
    // the year of the change to cropland: categories in their code's order (C before F)
    expect(sheets[9].rows[0]).toEqual(['Transition 2009/2010', 'C / Annual / Annual crops', 'F / Managed / Broadleaf deciduous', 'F / Managed / Broadleaf evergreen', 'G / Managed / Grassland']);
    expect(sheets[9].rows[2]).toEqual(['F / Managed / Broadleaf deciduous', 10, 0, 0, 0]);
    expect(matrixSheets(survey, [])).toEqual([]);
  });

  it('by ecological zone, climate and soil, each stratum under its labels', () => {
    const north = { ...scenarios['1/9001.xml'], collect_code_climate: '3' };
    const sheets = strataMatrixSheets(survey, [...plots, ...plotsOf({ n: north }, { n: 1 })]);
    expect(sheets).toHaveLength(23);
    const rows = sheets[9].rows;
    // in the order of the climate list: CTM (3) before CTD (4)
    expect(rows.slice(0, 5)).toEqual([[], ['Climate', 'CTM'], ['Soil', 'HAC'], ['Global Ecological Zone (GEZ)', 'TAwb'], []]);
    expect(rows[5]).toEqual(['Transition 2009/2010', 'C / Annual / Annual crops', 'F / Managed / Broadleaf deciduous']);
    expect(rows[7]).toEqual(['F / Managed / Broadleaf deciduous', 1, 0]);
    expect(rows.slice(8, 16)).toEqual([[], [], [], [], ['Climate', 'CTD'], ['Soil', 'HAC'], ['Global Ecological Zone (GEZ)', 'TAwb'], []]);
  });
});

describe("the desktop's exporters on the same plots", () => {
  // plots.json: plots of the scenarios above in several strata, with their areas, as src/ipcc.ts reads them; desktop/:
  // what the desktop's own exporters make of them (ipcc/IpccDesktopDump.java)
  const input = JSON.parse(fixture('ipcc/plots.json').toString('utf8')) as { subdivisions: Subdivision[]; plots: (Omit<IpccPlot, 'summary'> & { province: string })[] };
  // the subdivisions with management types chosen as on the form, some not the defaults
  const chosen = { ...survey, subdivisions: input.subdivisions };
  const plots: IpccPlot[] = input.plots.map(({ province, ...p }) => ({ ...p, summary: { collect_text_province: province } }));
  const desktop = (name: string) => fixture(`ipcc/desktop/${name}`).toString('utf8');
  /** The GUIDs (random at each export) numbered in the order they first appear. */
  const numbered = (xml: string) => {
    const seen = new Map<string, number>();
    return xml.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (g) => {
      if (!seen.has(g)) seen.set(g, seen.size);
      return `guid-${seen.get(g)}`;
    });
  };
  /** The desktop's header has a space before most names (how its SQL was split): left out by the cloud. */
  const trimmedHeader = (csv: string) => csv.replace(/^.*\n/, (line) => line.replace(/" /g, '"'));

  it('give the same matrices', () => {
    expect(matrixSheets(chosen, plots)).toEqual(JSON.parse(desktop('LU_Matrixes.json')));
    expect(strataMatrixSheets(chosen, plots)).toEqual(JSON.parse(desktop('LU_Matrixes_stratified.json')));
  });

  it('give the same land uses of each plot and land units', () => {
    expect(perPlotCsv(chosen, plots)).toBe(trimmedHeader(desktop('LU_Timeseries_per_plot.csv')));
    expect(landUnitsCsv(chosen, plots)).toBe(trimmedHeader(desktop('LU_Timeseries_grouped.csv')));
  });

  it('write a plot id a spreadsheet would run as a formula as text', () => {
    expect(perPlotCsv(chosen, [{ ...plots[0], id: '=1+1' }]).split('\n')[1]).toMatch(/^"'=1\+1",/);
  });

  it('give the same time series', () => {
    expect(numbered(timeSeriesXml(chosen, plots))).toBe(numbered(desktop('LU_Timeseries.xml')));
  });

  /** Each region's area and its land units ("unitCode area"). */
  const regionsOf = (xml: string) =>
    xml.split('<lrtRegion>').slice(1).map((r) => ({
      name: /<name>([^<]*)</.exec(r)![1],
      area: Number(/<area>([^<]*)</.exec(r)![1]),
      units: [...r.matchAll(/<unitCode>([^<]*)<[\s\S]*?isSource="true">([^<]*)</g)].map((m) => `${m[1]} ${m[2]}`),
    }));

  it('give the same file for the IPCC Inventory Software, with the land units the desktop leaves out', () => {
    // the harness's soil descriptions; the regions are the plots' provinces
    const soilRemarks = new Map([...survey.labels.soil].map(([code, label]) => [code, `${label} description`]));
    const xml = ghgiXml(chosen, plots, { country: 'ALG', regionOf: (p) => p.summary.collect_text_province || null, soilRemarks });
    const withoutUnits = (x: string) => numbered(x.replace(/<landCategories>[\s\S]*?<\/landCategories>/g, '<landCategories/>'));
    expect(withoutUnits(xml)).toBe(withoutUnits(desktop('GHGi_tool_data.xml')));
    // the desktop leaves out the plots of an unknown climate, soil or ecological zone (O'Brien's, part of Madrid's): every
    // land unit it writes is here, and here each region's land units add up to its area
    const regions = regionsOf(xml);
    for (const r of regionsOf(desktop('GHGi_tool_data.xml'))) expect(regions.find((x) => x.name === r.name)!.units).toEqual(expect.arrayContaining(r.units));
    for (const r of regions) expect(r.units.reduce((sum, u) => sum + Number(u.split(' ')[1]), 0), r.name).toBeCloseTo(r.area);
  });

  it('put the plots of an unknown climate, soil or ecological zone in the one NO_DATA land class, with their area', () => {
    const unknown = (id: string, climate: string, area: number): IpccPlot => ({ ...plots[0], id, area, answers: { ...plots[0].answers, climate, soil: 'zz', gez: '' } });
    const xml = ghgiXml(chosen, [unknown('a', '', 7), unknown('b', 'zz', 11)], { country: 'ALG', regionOf: () => 'X', soilRemarks: new Map() });
    expect(xml.match(/isSource="true">[^<]*</g)).toEqual(['isSource="true">18.0<']);
  });
});

describe('the IPCC export routes', () => {
  let ctx: TestContext;
  let pid: string;
  let owner: { token: string; userId: string };
  let ana: string;
  const get = (path: string, token = owner.token) => ctx.app.inject({ method: 'GET', url: `/v1/projects/${pid}/exports/ipcc${path}`, headers: bearer(token) });

  beforeEach(async () => {
    ctx = await makeContext();
    owner = await setupPlatformAdmin(ctx.app);
    pid = (await createProject(ctx.app, 'IPCC')).projectId;
    await ctx.store.addMembership(pid, owner.userId, 'admin');
    const invite = await ctx.app.inject({ method: 'POST', url: `/v1/projects/${pid}/invites`, headers: bearer(owner.token), payload: { role: 'operator', maxUses: 1 } });
    ana = (await ctx.app.inject({ method: 'POST', url: '/v1/auth/register', payload: { username: 'ana', password: 'password12', inviteToken: invite.json().inviteToken } })).json().token;
    const res = await ctx.app.inject({ method: 'PUT', url: `/v1/projects/${pid}/cep`, headers: { ...bearer(owner.token), 'content-type': 'application/zip' }, payload: zipCep(new Map(readCep(demoCep()).entries), FIXTURE_DATE) });
    expect(res.statusCode, res.body).toBe(200);
    await ctx.app.inject({ method: 'PUT', url: `/v1/projects/${pid}/csv-files/plots.csv`, headers: { ...bearer(owner.token), 'content-type': 'text/csv' }, payload: 'id,round,lat,lon\n9001,1,-10,20\n9004,1,-10,21\n' });
  });
  afterEach(async () => {
    await ctx.app.close();
  });

  it('are for coordinators, and say what the export is made of', async () => {
    expect((await get('', ana)).statusCode).toBe(403);
    expect((await get('/matrix', ana)).statusCode).toBe(403);
    expect((await get('')).json()).toMatchObject({ missing: [], plots: 0, areas: null, region: 'province' });
    expect((await get('/matrix')).json().error).toBe('no_plots');
    expect((await get('/nothing')).statusCode).toBe(404);
  });

  it('give the matrices of the plots, with their areas, and note each download', async () => {
    const records = ['1/9001.xml', '1/9004.xml'].map((f) => envelope({ recordKey: `${scenarios[f].collect_text_id},1`, operator: 'ana', modifiedOn: Date.UTC(2026, 10, 1), summary: scenarios[f] }));
    expect((await batchRequest(ctx.app, pid, ana, records)).statusCode).toBe(200);
    await ctx.app.inject({ method: 'PUT', url: `/v1/projects/${pid}/areas`, headers: bearer(owner.token), payload: { settings: { mode: 'total', area: 1000 } } });
    expect((await get('')).json()).toMatchObject({ missing: [], plots: 2, areas: 'total' });
    const res = await get('/matrix');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toContain('LU_Matrixes.xlsx');
    const files = unzipSync(res.rawPayload);
    expect(strFromU8(files['xl/workbook.xml'])).toContain('<sheet name="LU Matrix 2004-2005"');
    // 2004 to 2005: 9004 went from broadleaf evergreen forest to grassland, 500 ha
    expect(strFromU8(files['xl/worksheets/sheet5.xml'])).toMatch(/Broadleaf evergreen<\/t><\/is><\/c><c r="B3"><v>0<\/v><\/c><c r="C3"><v>0<\/v><\/c><c r="D3"><v>500<\/v>/);
    expect((await get('/matrix-strata')).statusCode).toBe(200);
    const csv = await get('/plots');
    expect(csv.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(csv.body.split('\n').slice(1, 3).map((l) => l.slice(0, 25))).toEqual(['"9004","CTD","HAC","TAwb"', '"9001","CTD","HAC","TAwb"']);
    expect((await get('/land-units')).body).toMatch(/^"land_unit_id",.*\n"LU_0001",.*"500\.0"\n"LU_0002",.*"500\.0"\n$/);
    expect((await get('/timeseries')).body).toContain('<areaHa>500.0</areaHa>');
    const log = await ctx.store.listAudit(pid, { limit: 10, action: 'export.downloaded' });
    expect(log.map((e) => e.details.file)).toEqual(['timeseries', 'land-units', 'plots', 'matrix-strata', 'matrix']);
    expect(log[0].details).toEqual({ kind: 'ipcc', file: 'timeseries', name: 'LU_Timeseries.xml', plots: 2 });
  });

  it("count the plots the files are made of without reading the records; none when the survey lacks the IPCC's questions", async () => {
    const summary = (f: string) => scenarios[f];
    const sync = (records: Parameters<typeof envelope>[0][]) => batchRequest(ctx.app, pid, ana, records.map((r) => envelope({ operator: 'ana', modifiedOn: Date.UTC(2026, 10, 1), ...r })));
    // 9001 submitted, 9004 only saved, a plot in no plot file submitted
    expect((await sync([
      { recordKey: '9001,1', summary: summary('1/9001.xml') },
      { recordKey: '9004,1', summary: summary('1/9004.xml'), activelySaved: false },
      { recordKey: '9999,1', summary: summary('1/9002.xml') },
    ])).statusCode).toBe(200);
    const rowsOfPlotsFile = async () => (await get('/plots')).body.trim().split('\n').length - 1;
    expect((await get('')).json().plots).toBe(1);
    expect(await rowsOfPlotsFile()).toBe(1);
    expect((await sync([{ recordKey: '9004,1', summary: summary('1/9004.xml'), modifiedOn: Date.UTC(2026, 10, 2) }])).statusCode).toBe(200);
    expect((await get('')).json().plots).toBe(2);
    expect(await rowsOfPlotsFile()).toBe(2);
    // The same project file with a question the exports need renamed
    const files = readCep(demoCep());
    const entries = new Map(files.entries);
    entries.set(files.surveyPath, new TextEncoder().encode(new TextDecoder().decode(entries.get(files.surveyPath)!).replaceAll('name="gez"', 'name="gez_not"')));
    const res = await ctx.app.inject({ method: 'PUT', url: `/v1/projects/${pid}/cep`, headers: { ...bearer(owner.token), 'content-type': 'application/zip' }, payload: zipCep(entries, FIXTURE_DATE) });
    expect(res.statusCode, res.body).toBe(200);
    const status = (await get('')).json();
    expect(status.missing.length).toBeGreaterThan(0);
    expect(status).toMatchObject({ plots: 0, areas: null });
    expect((await get('/plots')).json().error).toBe('survey_not_ipcc');
  });

  it('give the file for the IPCC Inventory Software with the choices of the form', async () => {
    const records = ['1/9001.xml', '1/9004.xml'].map((f) => envelope({ recordKey: `${scenarios[f].collect_text_id},1`, operator: 'ana', modifiedOn: Date.UTC(2026, 10, 1), summary: scenarios[f] }));
    expect((await batchRequest(ctx.app, pid, ana, records)).statusCode).toBe(200);
    const status = (await get('')).json();
    expect(status.countries).toContainEqual(['ALG', 'Algeria']);
    expect(status.regions).toContain('province');
    expect(status.subdivisions).toContainEqual({ category: 'S', code: 'city', name: 'City', management: 'OTHER' });
    const post = (payload: Record<string, unknown>, token = owner.token) => ctx.app.inject({ method: 'POST', url: `/v1/projects/${pid}/exports/ipcc/ghgi`, headers: bearer(token), payload });
    expect((await post({ country: 'ALG', region: 'province' }, ana)).statusCode).toBe(403);
    expect((await post({ country: 'XX', region: 'province' })).json().error).toBe('invalid_choice');
    expect((await post({ country: 'ALG', region: 'nothing' })).json().error).toBe('invalid_choice');
    const res = await post({ country: 'ALG', region: 'province', management: { 'S/city': 'TREED', 'C/annual_crops': 'NOPE' } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toContain('GHGi_tool_data.xml');
    // the settlement treed as chosen, the cropland annual (its default) for a choice it does not have
    expect(res.body).toContain('<settlementTypeId>9</settlementTypeId>');
    expect(res.body).toContain('<perennialCrops>false</perennialCrops>');
    expect(res.body).toContain('<name>Madrid</name>');
    expect((await ctx.store.listAudit(pid, { limit: 1, action: 'export.downloaded' }))[0].details).toEqual({ kind: 'ipcc', file: 'ghgi', name: 'GHGi_tool_data.xml', plots: 2 });
  });
});
