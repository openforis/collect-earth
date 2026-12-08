// Surveys checked against Collect's XML Schemas (schemas/README.md, src/survey/xsd.ts): what Collect, the designer, the
// templates and the CEO import write is valid, the known gaps of Collect's own writer aside; a save that brings a new
// schema error is refused, one the survey had already is not.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { zipCep } from '../src/cep.js';
import { newSurvey } from '../src/survey/templates.js';
import { KNOWN_GAPS, newXsdErrors, xsdErrors } from '../src/survey/xsd.js';
import type { SurveyDesignAnswer } from '../src/wire/survey.js';
import { FIXTURE_DATE, realDemoCep } from './fixtures/cep.js';
import { bearer, createProject, makeContext, setupPlatformAdmin, type TestContext } from './helpers.js';

const TEMPLATES = fileURLToPath(new URL('../templates/', import.meta.url));
const DESKTOP = fileURLToPath(new URL('../../collect-earth/collect-earth-app/src/test/resources/', import.meta.url));

/** A save can be made to bring a schema error (the designer's operations do not): the next check of a survey says so */
const xsd = vi.hoisted(() => ({ refuseNext: false }));
vi.mock('../src/survey/xsd.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/survey/xsd.js')>();
  return {
    ...real,
    xsdErrors: async (survey: Uint8Array) => {
      const errors = await real.xsdErrors(survey);
      if (xsd.refuseNext && Buffer.from(survey).includes('Refused by the schema')) return [...errors, { line: 7, message: "Element 'label': not expected." }];
      return errors;
    },
  };
});

describe("Collect's schemas", () => {
  it('find nothing in the templates, nor in new surveys made from them, in any language', async () => {
    for (const f of readdirSync(TEMPLATES).filter((f) => f.endsWith('.xml'))) expect(await xsdErrors(readFileSync(TEMPLATES + f)), f).toEqual([]);
    for (const template of ['blank', 'basic', 'multipurpose', 'ipcc'] as const) {
      for (const language of ['en', 'sw']) {
        const years = template === 'multipurpose' || template === 'ipcc' ? { years: { first: 2000, last: 2024 } } : {};
        const { survey } = newSurvey({ template, title: 'Écrit <ici> & là', language, projectId: 'abcdef12', ...years });
        expect(await xsdErrors(survey), `${template} ${language}`).toEqual([]);
      }
    }
  });

  it("find nothing in what the designer, the CEO import and the demonstration project write", async () => {
    const files = [
      ...readdirSync(`${DESKTOP}designer/`).filter((f) => f.endsWith('.idm.xml')).map((f) => `designer/${f}`),
      ...readdirSync(`${DESKTOP}ceo/`).filter((f) => f.endsWith('.idm.xml')).map((f) => `ceo/${f}`),
      'test_survey.idm.xml',
    ];
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) expect(await xsdErrors(readFileSync(DESKTOP + f)), f).toEqual([]);
    expect(await xsdErrors(Buffer.from(unzipSync(realDemoCep())['placemark.idm.xml']!))).toEqual([]);
  });

  it("say what else is wrong, with its line, both the survey's and the form's options; the known gaps only are left out", async () => {
    const basic = readFileSync(`${TEMPLATES}collect_earth.idm.xml`, 'utf8');
    const broken = basic.replace(/<([a-z0-9]+:)?tab name="/, (m) => m.replace('name="', 'bogus="x" name="')).replace('<codeLists>', '<codeLists><unknownThing/>');
    const errors = await xsdErrors(Buffer.from(broken));
    expect(errors.map((e) => e.message)).toEqual([
      expect.stringMatching(/ui\}tab', attribute 'bogus': The attribute 'bogus' is not allowed/),
      expect.stringMatching(/unknownThing'.*not expected/),
    ]);
    expect(errors.every((e) => typeof e.line === 'number' && e.line > 1)).toBe(true);
    expect(KNOWN_GAPS).toHaveLength(3);
    // An error only counts when the change brings it, wherever it moved
    const a = { line: 3, message: 'm' };
    expect(newXsdErrors([a], [{ ...a, line: 9 }])).toEqual([]);
    expect(newXsdErrors([a], [a, { line: 4, message: 'm' }, { line: 5, message: 'n' }])).toEqual([{ line: 4, message: 'm' }, { line: 5, message: 'n' }]);
  });
});

describe('a save of the designer', () => {
  let ctx: TestContext;
  afterEach(async () => {
    xsd.refuseNext = false;
    await ctx.app.close();
  });

  it("is refused when it brings a schema error, and goes through with one the survey had already", async () => {
    ctx = await makeContext();
    const owner = await setupPlatformAdmin(ctx.app);
    const project = await createProject(ctx.app, 'Schemas');
    await ctx.store.addMembership(project.projectId, owner.userId, 'admin');
    // A survey uploaded with a schema error (an attribute Collect's form options do not have)
    const files = unzipSync(realDemoCep());
    delete files['survey_guide.pdf'];
    const entries = new Map(Object.entries(files));
    const basic = readFileSync(`${TEMPLATES}collect_earth.idm.xml`, 'utf8').replace(/<([a-z0-9]+:)?tab name="/, (m) => m.replace('name="', 'bogus="x" name="'));
    entries.set('placemark.idm.xml', Buffer.from(basic));
    const up = await ctx.app.inject({ method: 'PUT', url: `/v1/projects/${project.projectId}/cep`, headers: { ...bearer(project.adminToken), 'content-type': 'application/zip' }, payload: zipCep(entries, FIXTURE_DATE) });
    expect(up.statusCode, up.body).toBeLessThan(300);
    const read = async () => (await ctx.app.inject({ method: 'GET', url: `/v1/projects/${project.projectId}/survey/design`, headers: bearer(owner.token) })).json() as SurveyDesignAnswer;
    const save = async (text: string) => {
      const answer = await read();
      return ctx.app.inject({
        method: 'POST',
        url: `/v1/projects/${project.projectId}/survey/design`,
        headers: bearer(owner.token),
        payload: { revision: answer.revision, operations: [{ op: 'setText', target: { kind: 'title' }, part: 'label', language: 'en', text }] },
      });
    };
    expect((await save('A new title')).statusCode).toBe(200);
    xsd.refuseNext = true;
    const refused = await save('Refused by the schema');
    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({ error: 'survey_problems', problems: [{ code: 'schema', values: { line: '7', message: "Element 'label': not expected." } }] });
    expect((await read()).design!.title.en).toBe('A new title');
  });
});
