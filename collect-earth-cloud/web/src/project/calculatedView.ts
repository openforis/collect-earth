// A calculated attribute as cases (docs/plans/2026-12-11-calculated-and-plot-file-attributes.md, stage 1), as logic:
// each formula is a case, "when [condition] → [result]", the first that holds giving the value; one without a
// condition always holds ("otherwise"). A change of one case saves them all again: the others as they are written.

import type { ConditionRows, DesignListItem, DesignQuestion, Formula, NewFormula } from "../api";
import { evaluateBoolean, evaluateValue, UnsupportedExpression, type EvalAttribute, type EvalEntity, type Scalar } from "../../../src/survey/evaluate";

/** What a case gives: one of the list's answers, a number, a text or yes/no; another answer's; or an expression */
export type CaseResult = { kind: "value"; value: string } | { kind: "sameAs"; name: string } | { kind: "expression"; text: string };

/** When a case holds: the builder's rows, an expression as written, or always (null: "otherwise") */
export type CaseCondition = { rows: ConditionRows } | { text: string } | null;

/** A value a calculated attribute of this type takes: a whole number for integer (the server's setFormulas), a number for decimal, anything else as it is */
export const fitsType = (type: string, value: string): boolean =>
  type === "integer" ? /^-?\d+$/.test(value) : type === "decimal" ? /^-?\d+(\.\d+)?$/.test(value) : true;

export function resultOf(f: Formula): CaseResult {
  if (f.value !== null) return { kind: "value", value: f.value };
  if (f.sameAs) return { kind: "sameAs", name: f.sameAs };
  return { kind: "expression", text: f.expression ?? "" };
}

/** A formula saved again as it is written */
export function asNew(f: Formula): NewFormula {
  return { ...(f.value !== null ? { value: f.value } : { expression: f.expression ?? "" }), ...(f.when ? { when: f.when } : {}) };
}

function resultPart(r: CaseResult): NewFormula {
  if (r.kind === "value") return { value: r.value };
  if (r.kind === "sameAs") return { sameAs: r.name };
  return { expression: r.text };
}

function conditionPart(c: CaseCondition): NewFormula {
  if (c === null) return {};
  return "rows" in c ? { whenRows: c.rows } : { when: c.text };
}

/** Its condition without its result, and the other way round */
const resultOnly = (f: NewFormula): NewFormula => {
  const { when: _w, whenRows: _r, ...rest } = f;
  return rest;
};
const conditionOnly = (f: NewFormula): NewFormula => (f.whenRows ? { whenRows: f.whenRows } : f.when ? { when: f.when } : {});

/** Case `i` with another condition */
export function withCondition(formulas: readonly Formula[], i: number, c: CaseCondition): NewFormula[] {
  return formulas.map((f, j) => (j === i ? { ...resultOnly(asNew(f)), ...conditionPart(c) } : asNew(f)));
}

/** Case `i` giving another result */
export function withResult(formulas: readonly Formula[], i: number, r: CaseResult): NewFormula[] {
  return formulas.map((f, j) => (j === i ? { ...resultPart(r), ...conditionOnly(asNew(f)) } : asNew(f)));
}

/**
 * A new case: before the last case when that one always holds ("otherwise" stays last), else last; a new "otherwise"
 * is last
 */
export function withCase(formulas: readonly Formula[], c: CaseCondition, r: CaseResult): NewFormula[] {
  const all = formulas.map(asNew);
  const added = { ...resultPart(r), ...conditionPart(c) };
  const last = formulas.at(-1);
  if (c !== null && last && last.when === null) return [...all.slice(0, -1), added, all.at(-1)!];
  return [...all, added];
}

/** Case `i` one place up (-1) or down (+1); null when it cannot */
export function moved(formulas: readonly Formula[], i: number, by: -1 | 1): NewFormula[] | null {
  const j = i + by;
  if (j < 0 || j >= formulas.length) return null;
  const all = formulas.map(asNew);
  [all[i], all[j]] = [all[j]!, all[i]!];
  return all;
}

/** Without case `i`; null for the last case (a calculated attribute has at least one) */
export function removed(formulas: readonly Formula[], i: number): NewFormula[] | null {
  if (formulas.length <= 1) return null;
  return formulas.filter((_, j) => j !== i).map(asNew);
}

/** The cases that never give the value: after one that always holds */
export function unreachable(formulas: readonly Formula[]): Set<number> {
  const first = formulas.findIndex((f) => f.when === null);
  return new Set(first < 0 ? [] : formulas.map((_, i) => i).filter((i) => i > first));
}

/** The answers another answer can give the value of: of the same kind (a choice of the same list) */
export function sameAsCandidates(q: DesignQuestion, candidates: readonly DesignQuestion[]): DesignQuestion[] {
  const kind = (x: DesignQuestion) => (x.type === "integer" || x.type === "decimal" ? "number" : x.type === "memo" ? "text" : x.type);
  return candidates.filter((c) => c.name !== q.name && kind(c) === kind(q) && (q.list === null || c.list === q.list));
}

/** Every answer of a list, at every level, with its depth (for a choice of a value) */
export function allItems(items: readonly DesignListItem[], depth = 0): Array<{ item: DesignListItem; depth: number }> {
  return items.flatMap((item) => [{ item, depth }, ...allItems(item.items, depth + 1)]);
}

/** What trying the cases gives: the case that holds first and its value (null: none holds), or that it cannot be tried */
export type Tried = { index: number | null; value: Scalar | null } | { unsupported: true };

/** Answers to try a calculated attribute's cases on: by question name, and a table's rows by the table's name */
export type TryRow = Record<string, Scalar | null>;
export type TryAnswers = Record<string, Scalar | null | TryRow[]>;

/**
 * The case that holds first, and its value, worked out with Collect's rules on the answers given: those of the plot,
 * the rows of tables (a list of rows by the table's name, read by the plot's cases or by a row's: "change[1]/to_lu",
 * "parent()/change[idm:position($context) - 1]/from_lu_actual"), and, for a column of `table`, the answers of its own
 * row, which comes after the rows given for that table
 */
export function tryCases(q: DesignQuestion, table: { name: string; columns: ReadonlySet<string> } | null, answers: Readonly<TryAnswers>): Tried {
  const plot: EvalEntity = { kind: "entity", name: "plot", parent: null, index: 0, children: new Map() };
  const set = (at: EvalEntity, name: string, value: Scalar | null) => at.children.set(name, [{ kind: "attribute", name, parent: at, index: 0, value } satisfies EvalAttribute]);
  for (const [name, value] of Object.entries(answers)) {
    if (!Array.isArray(value)) continue;
    plot.children.set(name, value.map((row, index) => {
      const e: EvalEntity = { kind: "entity", name, parent: plot, index, children: new Map() };
      for (const [n, v] of Object.entries(row)) set(e, n, v);
      return e;
    }));
  }
  let context = plot;
  if (table) {
    const before = plot.children.get(table.name) ?? [];
    context = { kind: "entity", name: table.name, parent: plot, index: before.length, children: new Map() };
    plot.children.set(table.name, [...before, context]);
  }
  for (const [name, value] of Object.entries(answers)) {
    if (Array.isArray(value)) continue;
    set(table && table.columns.has(name) ? context : plot, name, value);
  }
  try {
    const formulas = q.formulas ?? [];
    for (let i = 0; i < formulas.length; i++) {
      const f = formulas[i]!;
      if (f.when !== null && !evaluateBoolean(f.when, context, null)) continue;
      if (f.value !== null) return { index: i, value: f.value };
      return { index: i, value: evaluateValue(f.expression ?? "", context, null) };
    }
    return { index: null, value: null };
  } catch (err) {
    if (err instanceof UnsupportedExpression) return { unsupported: true };
    throw err;
  }
}
