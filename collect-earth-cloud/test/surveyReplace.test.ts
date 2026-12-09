// A project's survey replaced once it has data: the same survey (its URI) only, keeping every answer collected; and
// the person's projects with the survey of a project file about to be imported.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { surveyLosses, surveyUriOfCep, surveyUriOfIdml } from '../src/surveyReplace.js';
import type { SurveyMatchesAnswer } from '../src/wire/projects.js';
import { demoCep, demoCepWithSurvey } from './fixtures/cep.js';
import { batchRequest, bearer, createProject, envelope, makeContext, setupPlatformAdmin, type TestContext } from './helpers.js';

const idml = readFileSync(fileURLToPath(new URL('../templates/collect_earth.idm.xml', import.meta.url)), 'utf8');
const URI = 'http://www.openforis.org/idm/collectEarth';
const otherUri = (xml: string) => xml.replace(/<uri>[^<]*<\/uri>/, '<uri>http://www.openforis.org/idm/another</uri>');
const DEMO_URI = surveyUriOfCep(demoCep())!;
const withoutInteger = (xml: string) => xml.replace(/<number id="1310" name="integer_demo"[\s\S]*?<\/number>/, '');
const codeMultiple = (xml: string) => xml.replace('<code id="1304" name="code_demo"', '<code id="1304" multiple="true" name="code_demo"');
const withoutCodeA = (xml: string) => xml.replace(/<item id="1314">[\s\S]*?<\/item>\s*/, '');

describe('surveyLosses', () => {
  it('reads the survey URI', () => {
    expect(surveyUriOfIdml(idml)).toBe(URI);
    expect(DEMO_URI).toMatch(/^http:\/\/www\.openforis\.org\/idm\//);
    expect(surveyUriOfCep(Buffer.from('no zip'))).toBeNull();
  });

  it('counts the answers a new survey would lose: a question gone, of another kind, an option gone', () => {
    const answers: Record<string, string>[] = [
      { collect_integer_integer_demo: '12', collect_code_code_demo: 'A' },
      { collect_integer_integer_demo: '7', collect_code_code_demo: 'A' },
      { collect_integer_integer_demo: '', collect_code_code_demo: 'B', not_a_question: 'x' },
    ];
    expect(surveyLosses(idml, idml, answers)).toEqual([]);
    expect(surveyLosses(idml, withoutInteger(idml), answers)).toEqual([
      { question: 'collect_integer_integer_demo', label: expect.any(String), reason: 'removed', option: null, plots: 2 },
    ]);
    expect(surveyLosses(idml, codeMultiple(idml), answers)).toMatchObject([{ question: 'collect_code_code_demo', reason: 'kind', plots: 3 }]);
    const noA = withoutCodeA(idml);
    expect(noA).not.toBe(idml);
    expect(surveyLosses(idml, noA, answers)).toMatchObject([{ question: 'collect_code_code_demo', reason: 'option', option: 'A', plots: 2 }]);
    // Nothing answered there: nothing lost
    expect(surveyLosses(idml, withoutInteger(idml), [{ collect_code_code_demo: 'B' }])).toEqual([]);
  });
});

describe('PUT /cep once the project has data', () => {
  let ctx: TestContext;
  let p: Awaited<ReturnType<typeof createProject>>;
  const put = (cep: Buffer) => ctx.app.inject({ method: 'PUT', url: `/v1/projects/${p.projectId}/cep`, headers: { ...bearer(p.adminToken), 'content-type': 'application/zip' }, payload: cep });
  beforeEach(async () => {
    ctx = await makeContext();
    p = await createProject(ctx.app, 'Forest');
  });
  afterEach(async () => {
    await ctx.app.close();
  });

  it('takes any survey before data, then only the same survey keeping every answer', async () => {
    expect((await put(demoCepWithSurvey(otherUri))).statusCode).toBe(200);
    expect((await put(demoCep())).statusCode).toBe(200);
    const sync = await batchRequest(ctx.app, p.projectId, p.projectToken, [envelope({ recordKey: '9,1', summary: { collect_code_land_use_category: 'F' } })]);
    expect(sync.statusCode, sync.body).toBe(200);

    const other = await put(demoCepWithSurvey(otherUri));
    expect(other.statusCode).toBe(409);
    expect(other.json()).toMatchObject({ error: 'survey_other_uri', current: DEMO_URI, uploaded: 'http://www.openforis.org/idm/another' });
    // The code F of the land use renamed: the plot's answer would lose its option
    const lossy = await put(demoCepWithSurvey((x) => x.replace('<code>F</code>', '<code>FX</code>')));
    expect(lossy.statusCode).toBe(409);
    expect(lossy.json()).toMatchObject({ error: 'survey_data_loss', count: 1, losses: [{ question: 'collect_code_land_use_category', reason: 'option', option: 'F', plots: 1 }] });
    // A change that loses nothing (a new label) is taken
    expect((await put(demoCepWithSurvey((x) => x.replace(/<project([^>]*)>[^<]*<\/project>/, '<project$1>Forest 2027</project>')))).statusCode).toBe(200);
  });
});

describe('POST /v1/me/survey-matches', () => {
  let ctx: TestContext;
  afterEach(async () => {
    await ctx.app.close();
  });

  it("lists the person's projects with that survey, saying whether they have data to coordinators only", async () => {
    ctx = await makeContext();
    const owner = await setupPlatformAdmin(ctx.app);
    const mine = await createProject(ctx.app, 'Mine');
    const theirs = await createProject(ctx.app, 'Collecting');
    const other = await createProject(ctx.app, 'Another survey');
    const stranger = await createProject(ctx.app, 'Not mine');
    await ctx.store.addMembership(mine.projectId, owner.userId, 'admin');
    await ctx.store.addMembership(theirs.projectId, owner.userId, 'operator');
    await ctx.store.addMembership(other.projectId, owner.userId, 'admin');
    const upload = (pid: string, token: string, cep: Buffer) => ctx.app.inject({ method: 'PUT', url: `/v1/projects/${pid}/cep`, headers: { ...bearer(token), 'content-type': 'application/zip' }, payload: cep });
    for (const [proj, cep] of [[mine, demoCep()], [theirs, demoCep()], [other, demoCepWithSurvey(otherUri)], [stranger, demoCep()]] as const) {
      expect((await upload(proj.projectId, proj.adminToken, cep)).statusCode).toBe(200);
    }
    await batchRequest(ctx.app, mine.projectId, mine.projectToken, [envelope({ recordKey: '9,1' })]);
    await batchRequest(ctx.app, theirs.projectId, theirs.projectToken, [envelope({ recordKey: '9,1' })]);

    const ask = (uri: unknown, token: string | null = owner.token) => ctx.app.inject({ method: 'POST', url: '/v1/me/survey-matches', headers: token ? bearer(token) : {}, payload: { uri } });
    const res = await ask(` ${DEMO_URI} `);
    expect(res.statusCode).toBe(200);
    const { matches } = res.json() as SurveyMatchesAnswer;
    expect(matches.map((m) => [m.projectName, m.role, m.hasRecords]).sort()).toEqual([['Collecting', 'operator', false], ['Mine', 'admin', true]]);
    expect((await ask('http://nothing')).json()).toEqual({ matches: [] });
    expect((await ask('')).statusCode).toBe(400);
    expect((await ask(DEMO_URI, null)).statusCode).toBe(401);
    expect((await ask(DEMO_URI, mine.adminToken)).statusCode).toBe(401);
  });
});
