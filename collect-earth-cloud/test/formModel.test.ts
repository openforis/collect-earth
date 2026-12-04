// The form's model built in TypeScript (src/survey/formModel.ts) is the desktop's (SurveyFormModelBuilder.java): for
// every model the Java side wrote (SurveyFormModelFilesTest, designer/form-models/<survey>.<language>.json), the same
// survey read as the server reads it gives the same model, but for the differences below, each one named and why it
// does not change what the form shows or sends.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { surveyDesign } from '../src/survey/design.js';
import { formModel, sumRules, type FormModel } from '../src/survey/formModel.js';

const DESIGNER_DIR = fileURLToPath(new URL('../../collect-earth/collect-earth-app/src/test/resources/designer/', import.meta.url));
const MODELS_DIR = `${DESIGNER_DIR}form-models/`;

/** Every string under `key` in a model, changed */
function mapKey(value: unknown, key: string, change: (s: string) => string): void {
  if (Array.isArray(value)) value.forEach((v) => mapKey(v, key, change));
  else if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    for (const [k, v] of Object.entries(o)) {
      if (k === key && typeof v === 'string') o[k] = change(v);
      else mapKey(v, key, change);
    }
  }
}

/** The differences allowed, applied to the Java model */
const EXCEPTIONS: Array<{ name: string; apply: (java: FormModel, ts: FormModel) => void }> = [
  {
    // Collect names a survey when it imports it; read straight from its idm.xml it has none (null). The builder is given it.
    name: 'the survey name is given, not read',
    apply: (java, ts) => {
      java.survey = ts.survey;
    },
  },
  {
    // A tab's id is Collect's number for it (UIConfiguration's counter), which the form uses only as a React key; the
    // builder names a tab after its page, as unique
    name: 'tab ids are unique names, not Collect numbers',
    apply: (java, ts) => {
      expect(new Set(ts.tabs.map((t) => t.id)).size).toBe(ts.tabs.length);
      java.tabs.forEach((t, i) => (t.id = ts.tabs[i]?.id ?? t.id));
    },
  },
  {
    // Collect keeps a label's spaces at its ends, the design reads every text trimmed: a page shows neither
    name: 'labels without the spaces at their ends',
    apply: (java) => mapKey(java, 'label', (s) => s.trim()),
  },
];

const files = readdirSync(MODELS_DIR).filter((f) => f.endsWith('.json')).sort();

describe('the form model built in TypeScript is the desktop one', () => {
  it('has models to compare with', () => {
    expect(files.length).toBeGreaterThanOrEqual(18);
  });

  for (const file of files) {
    const [survey, language] = file.replace(/\.json$/, '').split(/\.(?=[^.]+$)/);
    it(`${survey} in ${language}`, () => {
      const java = JSON.parse(readFileSync(MODELS_DIR + file, 'utf8')) as FormModel;
      // the designer's test surveys, and form-models/extras.idm.xml for what they do not have
      const idml = [DESIGNER_DIR, MODELS_DIR].map((d) => `${d}${survey}.idm.xml`).find((p) => existsSync(p))!;
      const ts = formModel(surveyDesign(readFileSync(idml)), language, survey);
      for (const e of EXCEPTIONS) e.apply(java, ts);
      expect(ts).toEqual(java);
    });
  }
});

describe('a column total read from a check', () => {
  it('reads the plain forms as the Java side does', () => {
    expect(sumRules('sum(parent()/cover/pct) >= 90 and sum( cover/pct ) <= 100', 'cover', 'pct')).toEqual([
      { op: '>=', value: 90 },
      { op: '<=', value: 100 },
    ]);
    expect(sumRules('100 > sum(cover/pct)', 'cover', 'pct')).toEqual([{ op: '<', value: 100 }]);
    expect(sumRules('sum(cover/pct) == 100', 'cover', 'pct')).toEqual([{ op: '=', value: 100 }]);
    expect(sumRules('(sum(cover/pct) <= 100) and x = 1', 'cover', 'pct')).toHaveLength(1);
    for (const none of ['sum(cover/other) = 100', "sum(cover[type='a']/pct) = 100", 'sum(cover/pct) = 100 or skip = true()',
      'sum(cover/pct) >= 90.5x', 'sum(cover/pct) = total', '100 - sum(cover/pct) >= 10', 'sum(cover/pct) >= 90 - 5']) {
      expect(sumRules(none, 'cover', 'pct'), none).toEqual([]);
    }
    expect(sumRules(`sum(parent()${'/x'.repeat(20000)}/pct) >= 90`, 'cover', 'pct')).toEqual([]);
  });
});
