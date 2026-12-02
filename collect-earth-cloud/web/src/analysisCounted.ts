import type { MessageKey, Translate } from "./i18n";
import { applyQuestion, measuresOf, type Filter, type Measure, type Question } from "./analysisQuestion";
import { quoteIdent, type Cube, type CubeColumn, type ViewConfig } from "./analysisView";

// Which records the analysis counts ("Plots counted"): a plot can be assessed several times (a quality check by a second
// person, a reference plot by everyone, a correction), and the results must count it once. The choice is a first-class
// control of the page, not one filter chip among the others: results (each plot's answer: its correction, else the
// answer a coordinator's decision took, else its first submitted assessment), the quality checks alone, the reference
// plots alone, or every assessment, to compare people. It is kept as filters of the view on three columns of the cube
// (_answer, _assessment, _reference), so the saved views, the links and Perspective's own panel carry it; the page
// hides those filters among the chips and shows the choice instead. Pure, and tested.

/** What is counted. "custom": filters on those columns that are none of the four (made in Perspective's panel). */
export type Counted = "results" | "checks" | "reference" | "all" | "custom";
/** The choices the page offers, in their order. */
export const COUNTED_CHOICES = ["results", "checks", "reference", "all"] as const satisfies readonly Counted[];

const SCOPE_IDS = ["_answer", "_assessment", "_reference"] as const;

interface ScopeColumns {
  answer?: CubeColumn;
  assessment?: CubeColumn;
  reference?: CubeColumn;
}

function scopeColumns(cube: Cube): ScopeColumns {
  const byId = new Map(cube.columns.map((c) => [c.id, c]));
  return { answer: byId.get("_answer"), assessment: byId.get("_assessment"), reference: byId.get("_reference") };
}

/**
 * Whether the cube says which row is each plot's answer: a coordinator's (a collector's own records say nothing of it,
 * and are all counted).
 */
export function hasCounted(cube: Cube): boolean {
  return scopeColumns(cube).answer !== undefined;
}

/** The names of the columns the choice is kept on: their filters are the choice's, not chips of the filter bar. */
export function countedColumns(cube: Cube): string[] {
  return cube.columns.filter((c) => (SCOPE_IDS as readonly string[]).includes(c.id)).map((c) => c.name);
}

/** The filters of a choice ("all": none). A cube without the reference column cannot keep to the reference plots. */
function filtersOf(cube: Cube, counted: Exclude<Counted, "custom">): Filter[] | null {
  const { answer, assessment, reference } = scopeColumns(cube);
  switch (counted) {
    case "results":
      return answer?.values?.true ? [[answer.name, "==", answer.values.true]] : null;
    case "checks":
      return assessment?.values?.check ? [[assessment.name, "==", assessment.values.check]] : null;
    case "reference":
      return reference?.values?.true ? [[reference.name, "==", reference.values.true]] : null;
    default:
      return [];
  }
}

/** The choices this cube can keep (the reference plots only where the server says which they are). */
export function countedChoices(cube: Cube): Exclude<Counted, "custom">[] {
  return COUNTED_CHOICES.filter((c) => filtersOf(cube, c) !== null);
}

/** A filter that keeps one value of a column: `column == value`, or `column in [value]`. */
const keepsOne = ([, op, v]: Filter, value: string) => (op === "==" && v === value) || (op === "in" && Array.isArray(v) && v.length === 1 && v[0] === value);

/** What the filters count. Without the answer column (a collector's own records): "all". */
export function countedOf(cube: Cube, filters: readonly Filter[]): Counted {
  if (!hasCounted(cube)) return "all";
  const names = new Set(countedColumns(cube));
  const scope = filters.filter(([c]) => names.has(c));
  if (scope.length === 0) return "all";
  if (scope.length > 1) return "custom";
  for (const choice of COUNTED_CHOICES) {
    const wanted = filtersOf(cube, choice);
    if (wanted && wanted.length === 1 && wanted[0][0] === scope[0][0] && keepsOne(scope[0], wanted[0][2] as string)) return choice;
  }
  return "custom";
}

/** The filters with the choice: those on the choice's columns replaced by the choice's, first; the others kept. */
export function withCounted(cube: Cube, filters: readonly Filter[], counted: Exclude<Counted, "custom">): Filter[] {
  const names = new Set(countedColumns(cube));
  return [...(filtersOf(cube, counted) ?? []), ...filters.filter(([c]) => !names.has(c))];
}

/** Whether each plot is counted once: the results, or a cube that says nothing of it (a collector's own plots). */
export const countsPlotsOnce = (counted: Counted) => counted === "results";

// --- the measures: "plots" when each is counted once, "assessments" otherwise ----------------------------------------

const ASSESSMENT_LABELS: Record<string, MessageKey> = {
  plots: "analysis.m.assessments",
  plotsPct: "analysis.m.assessmentsPct",
  plotsPctParent: "analysis.m.assessmentsPctParent",
};

/**
 * The measures by what is counted. `once`: the cube's own (the number of plots, the areas…). `many`, when a plot can be
 * counted several times: the same counts named "assessments" (a chart's axis must not say "plots" for 617 records of
 * 415 plots), and no areas: a plot's area is its answer's, and adding it up over the checks means nothing.
 */
export interface MeasureSets {
  once: Measure[];
  many: Measure[];
}

export function measureSets(cube: Cube, t: Translate): MeasureSets {
  const once = measuresOf(cube, t);
  if (!hasCounted(cube)) return { once, many: once };
  const nested = cube.table !== "plot";
  const many = once
    .filter((m) => m.group !== "area")
    .map((m) => (!nested && ASSESSMENT_LABELS[m.id] ? { ...m, label: t(ASSESSMENT_LABELS[m.id]) } : m));
  return { once, many };
}

/** The measures a view's filters go with. */
export function measuresFor(cube: Cube, sets: MeasureSets, filters: readonly Filter[]): Measure[] {
  return !hasCounted(cube) || countsPlotsOnce(countedOf(cube, filters)) ? sets.once : sets.many;
}

/**
 * A configuration asking the question, with the measures its filters go with: the other set's columns (the same counts
 * under their other name) are taken out, and a measure the set has not (an area, among the checks) gives way to the
 * count, so the view never keeps a figure that means nothing for what is counted.
 */
export function applyCounted(config: ViewConfig, q: Question, cube: Cube, sets: MeasureSets): ViewConfig {
  const target = measuresFor(cube, sets, q.filters);
  const other = target === sets.once ? sets.many : sets.once;
  const keep = new Set(target.map((m) => m.label));
  const drop = new Set(other.map((m) => m.label).filter((l) => !keep.has(l)));
  const without = <T,>(record: Record<string, T> | undefined) => Object.fromEntries(Object.entries(record ?? {}).filter(([k]) => !drop.has(k)));
  const cleaned: ViewConfig = {
    ...config,
    expressions: without(config.expressions),
    aggregates: without(config.aggregates as Record<string, unknown> | undefined),
    columns: (config.columns ?? []).filter((c) => c === null || !drop.has(c)),
  };
  const ids = new Set(target.map((m) => m.id));
  const measures = q.measures.filter((id) => ids.has(id));
  const extra = q.extra.filter((c) => !drop.has(c));
  return applyQuestion(cleaned, { ...q, extra, measures: measures.length > 0 || extra.length > 0 ? measures : [target[0].id] }, target, cube);
}

// --- the summary strip: what the project's records are ----------------------------------------------------------------

/** What the records of the project are, counted over the plot table as the server sent it. */
export interface CountedSummary {
  /** Plots with at least one record */
  plots: number;
  /** Plots with an answer (one row each: what the results count) */
  answers: number;
  /** Quality checks: a second (third…) assessment of a plot */
  checks: number;
  /** Reference plots, and their assessments */
  referencePlots: number;
  /** Plots whose answer is a correction */
  corrected: number;
  /** Every record */
  records: number;
}

/** The SQL of the summary, over the raw "plot" table (its fixed columns: src/analysis.ts ROW_COLUMNS on the server). */
export function summarySql(hasReference: boolean): string {
  const plot = quoteIdent("_plot");
  return `SELECT count(DISTINCT ${plot}) AS plots, count(*) FILTER (WHERE _answer) AS answers, count(*) FILTER (WHERE _assessment = 'check') AS checks, ${
    hasReference ? `count(DISTINCT ${plot}) FILTER (WHERE _reference)` : "0"
  } AS reference_plots, count(*) FILTER (WHERE _assessment = 'correction' AND _answer) AS corrected, count(*) AS records FROM plot`;
}

export function summaryOf(row: Record<string, unknown> | undefined): CountedSummary | null {
  if (!row) return null;
  const n = (k: string) => Number(row[k] ?? 0);
  return { plots: n("plots"), answers: n("answers"), checks: n("checks"), referencePlots: n("reference_plots"), corrected: n("corrected"), records: n("records") };
}
