// Collect's expressions evaluated for the form's preview (src/survey/evaluate.ts), as Collect evaluates them: the
// rules below are those of collect-core's ModelRelationalExpression, NodePropertyHandler, BooleanExpression and
// IDMFunctions, and of JXPath's conversions. web/src/project/previewRecord.test.ts holds the whole of it to what the
// real Collect Earth answered on the Multipurpose template.
import { describe, expect, it } from 'vitest';
import { canEvaluate, evaluateBoolean, evaluateValue, UnsupportedExpression, type EvalAttribute, type EvalEntity, type Scalar } from '../src/survey/evaluate.js';

/** A plot with its answers, and rows of `change` with theirs */
function record(plot: Record<string, Scalar | Scalar[] | null>, changes: Array<Record<string, Scalar | null>> = []) {
  const root: EvalEntity = { kind: 'entity', name: 'plot', parent: null, index: 0, children: new Map() };
  const fill = (entity: EvalEntity, values: Record<string, Scalar | Scalar[] | null>) => {
    for (const [name, value] of Object.entries(values)) {
      const all = Array.isArray(value) ? value : [value];
      entity.children.set(name, all.map((v, index): EvalAttribute => ({ kind: 'attribute', name, parent: entity, index, value: v })));
    }
  };
  fill(root, plot);
  const rows = changes.map((values, index) => {
    const row: EvalEntity = { kind: 'entity', name: 'change', parent: root, index, children: new Map() };
    fill(row, values);
    return row;
  });
  root.children.set('change', rows);
  return { root, rows, self: (entity: EvalEntity, name: string) => entity.children.get(name)![0] };
}

describe('comparisons, as Collect makes them', () => {
  const { root } = record({ lu: 'F', other: null, trees: 12, year: '2015', burnt: false, wet: true, uses: ['a', 'b'] });
  const holds = (e: string) => evaluateBoolean(e, root, null);

  it('is false with nothing to compare, "is not" too', () => {
    expect(holds("lu = 'F'")).toBe(true);
    expect(holds("lu != 'F'")).toBe(false);
    expect(holds("other = 'F'")).toBe(false);
    expect(holds("other != 'F'")).toBe(false);
    expect(holds("not(other = 'F')")).toBe(true);
    expect(holds('nothing_named_so > 1')).toBe(false);
  });

  it('compares two texts as texts, anything with a number as numbers, yes and no with true() and false()', () => {
    expect(holds("year < '2020'")).toBe(true);
    expect(holds("'9' < '10'")).toBe(false);
    expect(holds('year < 2020')).toBe(true);
    expect(holds('trees >= 12 and trees < 12.5')).toBe(true);
    expect(holds('burnt = false()')).toBe(true);
    expect(holds('burnt = true()')).toBe(false);
    expect(holds('wet = true()')).toBe(true);
  });

  it('holds when any of several answers does', () => {
    expect(holds("uses = 'b'")).toBe(true);
    expect(holds("uses != 'a'")).toBe(true);
    expect(holds("uses = 'c'")).toBe(false);
  });

  it('reads a path as "there is an answer" under and, or and not(), a yes/no by its answer; and as its own value when alone', () => {
    expect(holds('burnt')).toBe(false);
    expect(holds('wet')).toBe(true);
    expect(holds('lu')).toBe(true);
    expect(holds('other')).toBe(false);
    expect(holds('burnt and wet')).toBe(false);
    expect(holds('burnt or wet')).toBe(true);
    expect(holds('not(burnt)')).toBe(true);
    expect(holds('lu and wet')).toBe(true);
    expect(holds('not(other)')).toBe(true);
    expect(holds('other or lu')).toBe(true);
  });

  it('counts what is not there as 0 in arithmetic, and compares nothing as false', () => {
    expect(holds('trees + nothing_named_so >= 12')).toBe(true);
    expect(holds('nothing_named_so + other >= 20')).toBe(false);
    expect(evaluateValue('trees - other', root, null)).toBe(12);
  });
});

describe('paths and functions', () => {
  const { root, rows, self } = record(
    { lu: 'F', sub: 'Forest_type1', base_year: '2000' },
    [
      { change_num: 1, from_lu: 'C', from_sub: 'Annual_crop', year: '2015', share: 40 },
      { change_num: 2, from_lu: null, from_sub: null, year: '2010', share: 60 },
    ],
  );

  it("reads the plot from a row, and the row before by its position", () => {
    expect(evaluateValue('parent()/lu', rows[0], null)).toBe('F');
    expect(evaluateValue('idm:position($context)', rows[1], null)).toBe(2);
    expect(evaluateValue('parent()/change[idm:position($context) - 1]/from_lu', rows[1], null)).toBe('C');
    // the first row has none before it
    expect(evaluateValue('parent()/change[idm:position($context) - 1]/from_lu', rows[0], null)).toBeNull();
    expect(evaluateBoolean('idm:position($context) = 1', rows[0], null)).toBe(true);
    expect(evaluateValue('parent()/change[change_num = 2]/year', rows[0], null)).toBe('2010');
    expect(evaluateValue('change[2]/year', root, null)).toBe('2010');
  });

  it('checks an answer against another row with $this', () => {
    const check = '$this < parent()/change[idm:position($context) - 1]/year';
    expect(evaluateBoolean(check, rows[1], self(rows[1], 'year'))).toBe(true);
    expect(evaluateBoolean("$this != parent()/sub", rows[0], self(rows[0], 'from_sub'))).toBe(true);
    // no answer of the row before to compare with: false, which fails the check
    expect(evaluateBoolean(check, rows[0], self(rows[0], 'year'))).toBe(false);
  });

  it('gives texts, counts and sums', () => {
    expect(evaluateValue("concat(lu, ': ', sub)", root, null)).toBe('F: Forest_type1');
    expect(evaluateValue("concat(lu, ': ', nothing)", root, null)).toBe('F: ');
    expect(evaluateBoolean("starts-with(sub, 'Forest')", root, null)).toBe(true);
    expect(evaluateValue('count(change)', root, null)).toBe(2);
    expect(evaluateValue('sum(change/share)', root, null)).toBe(100);
    expect(evaluateValue('math:max(change/share)', root, null)).toBe(60);
    expect(evaluateBoolean('idm:blank(change[2]/from_lu)', root, null)).toBe(true);
    expect(evaluateBoolean('idm:not-blank(lu)', root, null)).toBe(true);
    expect(evaluateBoolean("idm:contains(change/from_lu, 'C')", root, null)).toBe(true);
    expect(evaluateValue('change[1]/share div 100 * 2 + 1', root, null)).toBeCloseTo(1.8);
  });

  it('says what it cannot evaluate', () => {
    expect(canEvaluate('parent()/change[idm:position($context) - 1]/from_lu')).toBe(true);
    expect(canEvaluate("idm:lookup('sampling_design', 'region', 'plot', id)")).toBe(false);
    expect(canEvaluate("idm:samplingPointData('x')")).toBe(false);
    expect(canEvaluate('lu = ')).toBe(false);
    expect(() => evaluateValue("idm:lookup('a', 'b', 'c', lu)", root, null)).toThrow(UnsupportedExpression);
  });
});
