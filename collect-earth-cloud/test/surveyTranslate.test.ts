import { afterEach, describe, expect, it } from 'vitest';
import type { AiClient, AiRequest, AiResponse } from '../src/ai/client.js';
import { createFakeClient } from '../src/ai/fake.js';
import { MAX_TEXTS_PER_CALL, translatedText, translateTextsTurn, translationsOfModel } from '../src/ai/surveyHelp.js';
import { realDemoCep } from './fixtures/cep.js';
import { bearer, createProject, makeContext, setupPlatformAdmin, type TestContext } from './helpers.js';

describe('the survey\'s texts translated in one call', () => {
  it('numbers the texts for the model, which answers by number', () => {
    const turn = translateTextsTurn(['Land use', 'Tree cover (%)'], 'en', 'es');
    expect(turn.split('\n')[0]).toBe('Translate from the language "en" into the language "es".');
    expect(JSON.parse(turn.split('\n')[1])).toEqual({ texts: [{ n: 1, text: 'Land use' }, { n: 2, text: 'Tree cover (%)' }] });
  });

  it('takes only the numbers it gave, once each, with a text', () => {
    const got = translationsOfModel(
      { translations: [{ n: 2, text: 'Cobertura arbórea (%)' }, { n: 1, text: ' Uso del suelo ' }, { n: 1, text: 'otra vez' }, { n: 3, text: 'de más' }, { n: 0, text: 'cero' }, { n: 1.5, text: 'x' }, { n: 2 }, null] },
      2,
      100,
    );
    expect([...got]).toEqual([[1, 'Cobertura arbórea (%)'], [0, 'Uso del suelo']]);
    expect(translationsOfModel(null, 2, 100).size).toBe(0);
    expect(translationsOfModel({ translations: 'no' }, 2, 100).size).toBe(0);
  });

  it('keeps a translation\'s line breaks and its < and >, drops what cannot be seen, and cuts it', () => {
    expect(translatedText('Menos de  <10 %\n\n\n\nVea   la guía​ ', 100)).toBe('Menos de <10 %\n\nVea la guía');
    expect(translatedText('abcdef', 3)).toBe('abc');
    expect(translatedText(12, 3)).toBe('');
  });
});

describe('POST /survey/help, task translateTexts', () => {
  let ctx: TestContext;
  let client: AiClient = createFakeClient();
  const delegating: AiClient = { generate: (req: AiRequest) => client.generate(req) };
  let owner: { token: string; userId: string };
  let pid: string;
  afterEach(async () => {
    await ctx.app.close();
  });

  async function setUp() {
    client = createFakeClient();
    ctx = await makeContext({ aiVertexApiKey: 'test-key', aiConfigured: true }, { ai: { client: delegating } });
    owner = await setupPlatformAdmin(ctx.app);
    expect((await ctx.app.inject({ method: 'PUT', url: '/v1/admin/settings', headers: bearer(owner.token), payload: { aiEnabled: true } })).statusCode).toBe(200);
    pid = (await createProject(ctx.app, 'Translations')).projectId;
    await ctx.store.addMembership(pid, owner.userId, 'admin');
    expect((await ctx.app.inject({ method: 'PUT', url: `/v1/projects/${pid}/ai`, headers: bearer(owner.token), payload: { enabled: true } })).statusCode).toBe(200);
    const put = await ctx.app.inject({ method: 'PUT', url: `/v1/projects/${pid}/cep`, headers: { ...bearer(owner.token), 'content-type': 'application/zip' }, payload: realDemoCep() });
    expect(put.statusCode, put.body).toBe(200);
  }
  const help = (payload: unknown) => ctx.app.inject({ method: 'POST', url: `/v1/projects/${pid}/survey/help`, headers: bearer(owner.token), payload: payload as object });

  it('gives each text\'s translation back under the dashboard\'s id, into a language the survey has or is getting', async () => {
    await setUp();
    const texts = [{ id: 'node:12:label', text: 'Land use' }, { id: 'item:lu:F:label', text: 'Forest' }];
    const res = await help({ task: 'translateTexts', language: 'en', from: 'en', to: 'es', texts });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ task: 'translateTexts', translations: { 'node:12:label': '[es] Land use', 'item:lu:F:label': '[es] Forest' } });
    // Italian is not a language of the survey yet: one being added is translated into before it is saved
    const italian = await help({ task: 'translateTexts', language: 'en', from: 'en', to: 'it', texts: texts.slice(0, 1) });
    expect(italian.json().translations).toEqual({ 'node:12:label': '[it] Land use' });
  });

  it('leaves out what the model did not translate', async () => {
    await setUp();
    client = { generate: async (): Promise<AiResponse> => ({ text: JSON.stringify({ translations: [{ n: 2, text: 'Bosque' }, { n: 7, text: 'nada' }] }), calls: [], inputTokens: 10, outputTokens: 10, blocked: false }) };
    const res = await help({ task: 'translateTexts', language: 'en', from: 'en', to: 'es', texts: [{ id: 'a', text: 'Land use' }, { id: 'b', text: 'Forest' }] });
    expect(res.json().translations).toEqual({ b: 'Bosque' });
  });

  it('refuses a language the survey does not have to translate from, the same language twice, no text, and too many', async () => {
    await setUp();
    const one = [{ id: 'a', text: 'Land use' }];
    for (const payload of [
      { from: 'it', to: 'es', texts: one },
      { from: 'en', to: 'en', texts: one },
      { from: 'en', to: 'not a language', texts: one },
      { from: 'en', to: 'es', texts: [] },
      { from: 'en', to: 'es', texts: [{ id: 'a', text: '' }] },
      { from: 'en', to: 'es', texts: Array.from({ length: MAX_TEXTS_PER_CALL + 1 }, (_, i) => ({ id: String(i), text: 'x' })) },
      { from: 'en', to: 'es', texts: Array.from({ length: 3 }, (_, i) => ({ id: String(i), text: 'x'.repeat(3500) })) },
    ]) {
      const res = await help({ task: 'translateTexts', language: 'en', ...payload });
      expect(res.statusCode, JSON.stringify(payload).slice(0, 80)).toBe(400);
    }
  });
});
