import type { AnalysisAnswer, AnalysisModel, AnalysisTable } from "./api";
import type { MessageKey, Translate } from "./i18n";
import { applyQuestion, measuresOf, ref, type Measure } from "./analysisQuestion";
import { templatesOf } from "./analysisSuggest";
import { csvText, csvTime } from "./csv";

// The analysis page (docs/plans/2026-11-05-node-and-arena.md, stage 6a: what replaces Saiku). The server sends the
// survey's model and the rows of its tables (src/analysis.ts there); the browser loads them into DuckDB and pivots
// them with Perspective (src/analysisEngine.ts). What is here is pure, and tested: the "cube" of each table (its
// columns named by their labels in the dashboard's language, every code with its label and the levels above it, as
// Saiku's joins to the code tables gave), the default view, and the saved views, which keep working when the
// language changes (their column names are translated).

/** A column of a cube: its stable id (what a saved view is kept with) and the name the person sees. */
export interface CubeColumn {
  id: string;
  name: string;
  /** The SQL that gives it, over the table aliased "t" (an entity's plot: "p") and the code tables "c<n>". */
  sql: string;
  /** For a column of labels: each value's label by its code, to translate a filter's values with the column's name. */
  values?: Record<string, string>;
  /** What its values are: how they are filtered (a list of values, or a range) and added up. */
  kind: ColumnKind;
  /** Where it comes from, to list the fields in groups as Saiku's dimension tree. */
  group: ColumnGroup;
  /** The code list its values are of (a code's label, its code, a level above it): for their colours. */
  list?: string;
  /** Its values follow time (dates, months, weeks, years): lines and areas make sense along it. */
  time?: boolean;
  /** The survey's column it shows (its name in the model), for what the ready-made views know of the question. */
  source?: string;
}

export type ColumnKind = "text" | "number" | "boolean" | "date";
/** collection: what Collect Earth Cloud knows of the record; plotFile: from the plot file; survey: the plot's answers; entity: the nested table's own; area: the areas. */
export type ColumnGroup = "collection" | "plotFile" | "survey" | "entity" | "area";

const KIND_OF_TYPE: Record<string, ColumnKind> = { code: "text", boolean: "boolean", integer: "number", real: "number", text: "text", date: "date", time: "text" };

export interface Cube {
  /** The table's name in the model ("plot", or the multiple entity's). */
  table: string;
  columns: CubeColumn[];
  /** The query that gives the cube, for DuckDB. */
  sql: string;
}

/** A label in a language: the survey's own in that language, else its default language's, else any, else the name. */
export function labelIn(labels: Record<string, string> | undefined, language: string, model: Pick<AnalysisModel, "languages">, fallback: string): string {
  if (!labels) return fallback;
  const pick = labels[language] || labels[model.languages[0] ?? ""] || labels[""] || Object.values(labels).find((l) => l);
  return pick?.trim() || fallback;
}

/** A name for SQL: in double quotes, any double quote doubled. */
export const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;
/** A string for SQL: in single quotes, any single quote doubled. */
export const quoteString = (value: string) => `'${value.replace(/'/g, "''")}'`;

/** A list whose codes are all years (the year of a change): an axis over time. */
export function isYearList(model: Pick<AnalysisModel, "lists">, list: string | null | undefined): boolean {
  const items = list ? model.lists[list] : undefined;
  return !!items && items.length > 0 && items.every((i) => /^\d{4}$/.test(i.code) && Number(i.code) >= 1900 && Number(i.code) <= 2100);
}

/** A number question named a year ("Year of planting", "Año"): an axis over time too. */
const YEAR_WORDS = /year|año|\bano\b|année|annee/i;

/** The deepest level of each list (0 for a flat list). */
export function listDepths(model: AnalysisModel): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [list, items] of Object.entries(model.lists)) out[list] = items.reduce((m, i) => Math.max(m, i.level), 0);
  return out;
}

/**
 * The code tables, as one CSV for DuckDB: for every item of every list, its label in the language and the label of
 * the item at each level above it (or its own, at its own level). A code's label is then one join, whatever the depth.
 */
export function codesCsv(model: AnalysisModel, language: string): { csv: string; columns: [string, string][] } {
  const depth = Math.max(0, ...Object.values(listDepths(model)));
  const columns: [string, string][] = [["list", "VARCHAR"], ["code", "VARCHAR"], ["label", "VARCHAR"]];
  for (let k = 0; k < depth; k++) columns.push([`level_${k}`, "VARCHAR"]);
  const lines = [columns.map(([n]) => n).join(",")];
  for (const [list, items] of Object.entries(model.lists)) {
    const byCode = new Map(items.map((i) => [i.code, i]));
    for (const item of items) {
      const label = labelIn(item.labels, language, model, item.code);
      const levels: string[] = Array.from({ length: depth }, () => "");
      // Up the hierarchy (a loop in a broken list stops at the depth)
      let at: typeof item | undefined = item;
      for (let guard = 0; at && guard <= depth; guard++) {
        if (at.level < depth) levels[at.level] = labelIn(at.labels, language, model, at.code);
        at = at.parent !== null ? byCode.get(at.parent) : undefined;
      }
      lines.push([list, item.code, label, ...levels].map(csvField).join(","));
    }
  }
  return { csv: lines.join("\n") + "\n", columns };
}

/**
 * The pivot as the viewer shows it, as CSV (Perspective's own to_csv leaves cells that are formulas as they are): its
 * to_columns (with __ROW_PATH__ when grouped, split columns named "a|b|measure"), its schema and group by.
 */
export function pivotCsv(columns: Record<string, unknown[]>, schema: Record<string, string>, groupBy: readonly string[], language: string): string {
  const paths = columns.__ROW_PATH__ as unknown[][] | undefined;
  const names = Object.keys(columns).filter((k) => k !== "__ROW_PATH__");
  const levels = paths ? groupBy : [];
  // Perspective gives dates and times as milliseconds
  const value = (v: unknown, type: string | undefined): string | number | null =>
    v === null || v === undefined ? null : type === "date" ? new Date(v as number).toISOString().slice(0, 10) : type === "datetime" ? csvTime(v as number) : typeof v === "number" ? v : String(v);
  const count = paths?.length ?? columns[names[0]]?.length ?? 0;
  const rows = Array.from({ length: count }, (_, i) => [
    ...levels.map((g, l) => value(paths![i][l], schema[g])),
    ...names.map((n) => value(columns[n][i], schema[n.split("|").pop()!])),
  ]);
  return csvText([...levels, ...names], rows, language);
}

// For the code tables DuckDB reads (not a download): no formula escaping, the codes must stay as they are
function csvField(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** The fixed columns: what Collect Earth Cloud knows of each record, beside its answers. */
const FIXED: { id: string; key: MessageKey; sql: (alias: string, t: Translate) => string; kind: ColumnKind; rounds?: boolean; time?: boolean; values?: (t: Translate) => Record<string, string> }[] = [
  { id: "_plot", key: "analysis.col.plot", sql: (a) => `${a}._plot`, kind: "text" },
  { id: "_operator", key: "analysis.col.operator", sql: (a) => `${a}._operator`, kind: "text" },
  { id: "_round", key: "analysis.col.round", sql: (a) => `${a}._round`, kind: "text", rounds: true },
  {
    id: "_assessment",
    key: "analysis.col.assessment",
    sql: (a, t) =>
      `CASE ${a}._assessment WHEN 'main' THEN ${quoteString(t("analysis.assessment.main"))} WHEN 'check' THEN ${quoteString(t("analysis.assessment.check"))} WHEN 'other' THEN ${quoteString(t("analysis.assessment.other"))} WHEN 'correction' THEN ${quoteString(t("analysis.assessment.correction"))} END`,
    kind: "text",
    rounds: true,
    values: (t) => ({ main: t("analysis.assessment.main"), check: t("analysis.assessment.check"), other: t("analysis.assessment.other"), correction: t("analysis.assessment.correction") }),
  },
  // Whether the row is its plot's answer: its correction, else the record a coordinator's decision took, else its first
  // submitted assessment (the row the areas are on): the views start filtered on it
  {
    id: "_answer",
    key: "analysis.col.answer",
    sql: (a, t) => `CASE WHEN ${a}._answer THEN ${quoteString(t("common.yes"))} ELSE ${quoteString(t("common.no"))} END`,
    kind: "text",
    rounds: true,
    values: (t) => ({ true: t("common.yes"), false: t("common.no") }),
  },
  // Whether the plot is a reference plot: its assessments measure the collectors against the coordinators' reference
  {
    id: "_reference",
    key: "analysis.col.reference",
    sql: (a, t) => `CASE WHEN ${a}._reference THEN ${quoteString(t("common.yes"))} ELSE ${quoteString(t("common.no"))} END`,
    kind: "text",
    rounds: true,
    values: (t) => ({ true: t("common.yes"), false: t("common.no") }),
  },
  { id: "_submitted", key: "analysis.col.submitted", sql: (a) => `${a}._submitted`, kind: "boolean" },
  { id: "_saved_on", key: "analysis.col.savedOn", sql: (a) => `${a}._saved_on`, kind: "date", time: true },
  // The month and the week, to follow the work over time (Saiku split the save date into year, month and day)
  { id: "_saved_month", key: "analysis.col.savedMonth", sql: (a) => `strftime(${a}._saved_on, '%Y-%m')`, kind: "text", time: true },
  { id: "_saved_week", key: "analysis.col.savedWeek", sql: (a) => `strftime(${a}._saved_on, '%G-W%V')`, kind: "text", time: true },
];

// --- numbers in ranges ------------------------------------------------------------------------------------------------

/** The smallest and largest value of each number column, by "<table>.<column>": what their ranges are made from. */
export type NumberRanges = Record<string, { min: number; max: number }>;

/** The queries that read the ranges: one per table, over the tables as the server sent them, with the keys of its columns. */
export function numberRangeQueries(model: AnalysisModel): { sql: string; keys: string[] }[] {
  return model.tables.flatMap((table) => {
    const numbers = table.columns.filter((c) => (c.type === "integer" || c.type === "real") && !c.multiple);
    if (numbers.length === 0) return [];
    const parts = numbers.flatMap((c, i) => [`min(${quoteIdent(c.name)}) AS a${i}`, `max(${quoteIdent(c.name)}) AS b${i}`]);
    return [{ sql: `SELECT ${parts.join(", ")} FROM ${quoteIdent(table.name)}`, keys: numbers.map((c) => `${table.name}.${c.name}`) }];
  });
}

/** The ranges from a query's row (numberRangeQueries); a column with no value has none. */
export function rangesOfRow(keys: readonly string[], row: Record<string, unknown> | undefined): NumberRanges {
  const out: NumberRanges = {};
  keys.forEach((key, i) => {
    const min = row?.[`a${i}`];
    const max = row?.[`b${i}`];
    if (min === null || min === undefined || max === null || max === undefined) return;
    out[key] = { min: Number(min), max: Number(max) };
  });
  return out;
}

/**
 * A round step that cuts the values in about six ranges (1, 2 or 5 times a power of ten; whole for whole numbers).
 * Null when every value is the same: nothing to cut.
 */
export function niceStep(min: number, max: number, whole: boolean): number | null {
  const span = max - min;
  if (!Number.isFinite(span) || span <= 0) return null;
  const raw = span / 6;
  const power = 10 ** Math.floor(Math.log10(raw));
  const m = raw / power;
  const step = Number(((m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * power).toPrecision(12));
  return whole ? Math.max(1, Math.round(step)) : step;
}

/**
 * The SQL of a number's range, in words: "20 – 40" (from 20, below 40). The start is padded with spaces to the width
 * of the largest, so the ranges sort as their numbers do.
 */
export function rangeSql(col: string, step: number, max: number, noneSql: string): string {
  const digits = step >= 1 ? 0 : Math.min(8, Math.ceil(-Math.log10(step)));
  const text = (x: string) => (digits === 0 ? `CAST(CAST(${x} AS BIGINT) AS VARCHAR)` : `printf('%.${digits}f', CAST(${x} AS DOUBLE))`);
  const width = (Math.floor(max / step) * step).toFixed(digits).length;
  const low = `floor(${col} / ${step}) * ${step}`;
  return `CASE WHEN ${col} IS NULL THEN ${noneSql} ELSE lpad(${text(low)}, ${width}, ' ') || ' – ' || ${text(`${low} + ${step}`)} END`;
}

/** A field made from another: a code's own code, a level of its list, a number's ranges, a date's year or month. */
export function isVariant(column: Pick<CubeColumn, "id">): boolean {
  return column.id.includes("#");
}

/**
 * The cube of a table: for the plot, its columns; for a multiple entity, its columns and then the plot's (each row is
 * an entity, with the answers of the plot it is in, as Saiku's cube of a nested entity).
 */
export function cubeOf(data: Pick<AnalysisAnswer, "model" | "scope" | "areas">, tableName: string, language: string, t: Translate, ranges: NumberRanges = {}): Cube {
  const { model } = data;
  const plot = model.tables.find((x) => x.name === "plot");
  const table = model.tables.find((x) => x.name === tableName) ?? plot;
  if (!plot || !table) throw new Error(`No table ${tableName}`);
  const depths = listDepths(model);
  const columns: CubeColumn[] = [];
  const joins: string[] = [];
  const used = new Set<string>();
  const unique = (name: string, alt: string) => {
    let out = name;
    if (used.has(out)) out = `${name} (${alt})`;
    for (let n = 2; used.has(out); n++) out = `${name} (${alt} ${n})`;
    used.add(out);
    return out;
  };
  const add = (id: string, name: string, alt: string, sql: string, kind: ColumnKind, group: ColumnGroup, values?: Record<string, string>, more: Partial<CubeColumn> = {}) =>
    columns.push({ id, name: unique(name, alt), sql, kind, group, ...(values ? { values } : {}), ...more });
  // An empty answer is "No answer" in the rows, columns and legends (not "null"), and filtered as such; in `values` it
  // is the code "", so a filter on it is translated with the others
  const none = t("analysis.noAnswer");
  const noneSql = quoteString(none);
  const labelsOfList = (list: string) => ({ ...Object.fromEntries(model.lists[list].map((i) => [i.code, labelIn(i.labels, language, model, i.code)])), "": none });

  const answers = (tm: AnalysisTable, alias: string, idPrefix: string, ownGroup: ColumnGroup) => {
    for (const c of tm.columns) {
      const group: ColumnGroup = c.fromPlotFile ? "plotFile" : ownGroup;
      const label = labelIn(c.labels, language, model, c.name);
      const id = `${idPrefix}${c.name}`;
      const col = `${alias}.${quoteIdent(c.name)}`;
      const source = c.name;
      if (c.type === "code" && c.list && model.lists[c.list]?.length && !c.multiple) {
        const j = `c${joins.length}`;
        joins.push(`LEFT JOIN _codes ${j} ON ${j}.list = ${quoteString(c.list)} AND ${j}.code = ${col}`);
        const values = labelsOfList(c.list);
        const time = isYearList(model, c.list);
        add(id, label, c.name, `COALESCE(${j}.label, ${col}, ${noneSql})`, "text", group, values, { list: c.list, time, source });
        add(`${id}#code`, t("analysis.code", { label }), c.name, `COALESCE(${col}, ${noneSql})`, "text", group, undefined, { list: c.list, time, source });
        for (let k = 0; k < (depths[c.list] ?? 0); k++) {
          add(`${id}#${k}`, t("analysis.level", { label, level: k + 1 }), c.name, `COALESCE(${j}.level_${k}, ${noneSql})`, "text", group, values, { list: c.list, source });
        }
      } else if (c.type === "boolean" && !c.multiple) {
        // Yes, No or No answer, in words: a chart's legend and a table's rows say it, and nothing reads "null"
        const values = { true: t("common.yes"), false: t("common.no"), "": none };
        add(id, label, c.name, `CASE ${col} WHEN TRUE THEN ${quoteString(values.true)} WHEN FALSE THEN ${quoteString(values.false)} ELSE ${noneSql} END`, "text", group, values, { source });
      } else {
        const kind = c.multiple ? "text" : (KIND_OF_TYPE[c.type] ?? "text");
        const time = kind === "date" || (kind === "number" && (YEAR_WORDS.test(c.name) || YEAR_WORDS.test(label)));
        add(id, label, c.name, col, kind, group, undefined, time ? { source, time } : { source });
        // A number in ranges, a date by its year and its month: to count the plots by them, as by any answer in words
        const range = kind === "number" && !time ? ranges[`${tm.name}.${c.name}`] : undefined;
        const step = range ? niceStep(range.min, range.max, c.type === "integer") : null;
        if (range && step !== null) add(`${id}#range`, t("analysis.range", { label }), c.name, rangeSql(col, step, range.max, noneSql), "text", group, undefined, { source });
        if (kind === "number" && time) add(`${id}#year`, t("analysis.dateYear", { label }), c.name, `COALESCE(CAST(CAST(${col} AS INTEGER) AS VARCHAR), ${noneSql})`, "text", group, undefined, { source, time: true });
        if (kind === "date") {
          add(`${id}#year`, t("analysis.dateYear", { label }), c.name, `COALESCE(strftime(TRY_CAST(${col} AS DATE), '%Y'), ${noneSql})`, "text", group, undefined, { source, time: true });
          add(`${id}#month`, t("analysis.dateMonth", { label }), c.name, `COALESCE(strftime(TRY_CAST(${col} AS DATE), '%Y-%m'), ${noneSql})`, "text", group, undefined, { source, time: true });
        }
      }
    }
  };

  const nested = table.name !== "plot";
  if (nested) answers(table, "t", "", "entity");
  const plotAlias = nested ? "p" : "t";
  for (const f of FIXED) {
    if (f.rounds && data.scope === "own") continue;
    add(f.id, t(f.key), f.id, f.sql(plotAlias, t), f.kind, "collection", f.values?.(t), f.time ? { time: true } : {});
  }
  answers(plot, plotAlias, nested ? "plot." : "", "survey");
  if (data.areas && !nested) {
    add("expansion_factor", t("analysis.col.area"), "expansion_factor", `${plotAlias}.expansion_factor`, "number", "area");
    add("plot_weight", t("analysis.col.weight"), "plot_weight", `${plotAlias}.plot_weight`, "number", "area");
  }
  const from = nested ? `${quoteIdent(table.name)} t JOIN plot p ON p._record = t._record` : "plot t";
  const sql = `SELECT ${columns.map((c) => `${c.sql} AS ${quoteIdent(c.name)}`).join(", ")} FROM ${from} ${joins.join(" ")}`;
  return { table: table.name, columns, sql };
}

/** The tables the person can choose: the plots, then each multiple entity, by their labels. */
export function tableChoices(model: AnalysisModel, language: string, t: Translate): { name: string; label: string }[] {
  return model.tables.map((x) => ({ name: x.name, label: x.name === "plot" ? t("analysis.table.plot") : labelIn(x.labels, language, model, x.name) }));
}

/** A Perspective view's configuration (what viewer.save() gives and viewer.restore() takes): only what is used here. */
export interface ViewConfig {
  plugin?: string;
  group_by?: string[];
  split_by?: string[];
  columns?: (string | null)[];
  aggregates?: Record<string, unknown>;
  filter?: [string, string, unknown][];
  sort?: [string, string][];
  expressions?: Record<string, string>;
  [other: string]: unknown;
}

/**
 * The view the page opens with: the first ready-made view, the survey's main question (its land use) by the number
 * of plots and their share, as horizontal bars, largest first; for coordinators each plot's answer only (its correction,
 * else its first submitted assessment), as the quality checks are other people's answers for the same plots. Perspective's panel starts closed: the question bar
 * above it is the way in.
 */
export function defaultView(data: Pick<AnalysisAnswer, "model" | "scope" | "areas">, cube: Cube, t: Translate): ViewConfig {
  const measures = measuresOf(cube, t);
  const [first] = templatesOf(data, cube, measures, t);
  return applyQuestion({ plugin: "Datagrid", settings: false, group_by: [], split_by: [], columns: [], aggregates: {}, filter: [], sort: [], expressions: {} }, first.question, measures, cube);
}

/**
 * A view fitted to the cube it is opened on: what names a column the cube does not have is left out (a coordinator's
 * view shared with collectors filters on the assessment, which a collector's table has not; a column renamed in a new
 * version of the survey), as are the person's own expressions reading such a column. Perspective refuses a view
 * naming an unknown column.
 */
export function fitToCube(config: ViewConfig, cube: Cube): ViewConfig {
  const known = new Set(cube.columns.map((c) => c.name));
  const expressions = Object.fromEntries(
    Object.entries(config.expressions ?? {}).filter(([, e]) => [...e.matchAll(/"((?:[^"\\]|\\.)*)"/g)].every((m) => known.has(m[1].replace(/\\(.)/g, "$1")))),
  );
  const ok = (n: string | null) => n === null || known.has(n) || n in expressions;
  // A yes/no question is a column of words ("Yes", "No", "No answer"): a view saved when it was of true and false
  // filters on the words
  const byName = new Map(cube.columns.map((c) => [c.name, c]));
  const word = (column: string, v: unknown): unknown => {
    const values = byName.get(column)?.values;
    if (!values || values.true === undefined) return v;
    if (typeof v === "boolean") return values[String(v)];
    if (Array.isArray(v)) return v.map((x) => word(column, x));
    return v;
  };
  return {
    ...config,
    expressions,
    group_by: (config.group_by ?? []).filter(ok),
    split_by: (config.split_by ?? []).filter(ok),
    columns: (config.columns ?? []).filter(ok),
    filter: (config.filter ?? []).filter(([c]) => ok(c)).map(([c, op, v]): [string, string, unknown] => [c, op, word(c, v)]),
    sort: (config.sort ?? []).filter(([c]) => ok(c)),
    ...(config.aggregates ? { aggregates: Object.fromEntries(Object.entries(config.aggregates).filter(([k]) => ok(k))) } : {}),
  };
}

/** A view the person saved: its name, the table, and the configuration in the language it was saved in. */
export interface SavedView {
  name: string;
  table: string;
  language: string;
  config: ViewConfig;
}

/**
 * A view's configuration with its column names in another language (or with other labels): each name the `from`
 * cube has is replaced by the `to` cube's name for the same column, and each measure's label (of each set of
 * `measures`) by its label in `to`; names neither has (the person's own expressions) are kept.
 */
export function translateView(config: ViewConfig, from: Cube, to: Cube, measures: readonly { from: readonly Measure[]; to: readonly Measure[] }[] = []): ViewConfig {
  const toById = new Map(to.columns.map((c) => [c.id, c.name]));
  const map = new Map<string, string>();
  for (const c of from.columns) {
    const name = toById.get(c.id);
    if (name !== undefined) map.set(c.name, name);
  }
  for (const set of measures) {
    for (const m of set.from) {
      const target = set.to.find((x) => x.id === m.id);
      if (target) map.set(m.label, target.label);
    }
  }
  const name = (n: string) => map.get(n) ?? n;
  // A filter's values on a column of labels: the same item's label in the other language
  const valueMaps = new Map<string, Map<string, string>>();
  for (const c of from.columns) {
    const target = to.columns.find((x) => x.id === c.id);
    if (!c.values || !target?.values) continue;
    const m = new Map<string, string>();
    for (const [code, label] of Object.entries(c.values)) if (target.values[code] !== undefined) m.set(label, target.values[code]);
    valueMaps.set(c.name, m);
  }
  const value = (column: string, v: unknown): unknown => {
    const m = valueMaps.get(column);
    if (!m) return v;
    if (typeof v === "string") return m.get(v) ?? v;
    if (Array.isArray(v)) return v.map((x) => (typeof x === "string" ? (m.get(x) ?? x) : x));
    return v;
  };
  const out: ViewConfig = { ...config };
  if (config.group_by) out.group_by = config.group_by.map(name);
  if (config.split_by) out.split_by = config.split_by.map(name);
  if (config.columns) out.columns = config.columns.map((c) => (c === null ? null : name(c)));
  if (config.aggregates) out.aggregates = Object.fromEntries(Object.entries(config.aggregates).map(([k, v]) => [name(k), v]));
  if (config.filter) out.filter = config.filter.map(([c, op, v]) => [name(c), op, value(c, v)]);
  if (config.sort) out.sort = config.sort.map(([c, dir]) => [name(c), dir]);
  if (config.expressions) {
    // An expression reads the columns by their names in double quotes
    out.expressions = Object.fromEntries(
      Object.entries(config.expressions).map(([k, e]) => [
        name(k),
        e.replace(/"((?:[^"\\]|\\.)*)"/g, (m, raw: string) => {
          const to = map.get(raw.replace(/\\(.)/g, "$1"));
          return to === undefined ? m : ref(to);
        }),
      ]),
    );
  }
  for (const key of ["columns_config", "plugin_config"] as const) {
    const v = config[key];
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const inner = v as Record<string, unknown>;
      // columns_config is by column; plugin_config's columns too (the datagrid's widths and colours)
      if (key === "columns_config") out[key] = Object.fromEntries(Object.entries(inner).map(([k, x]) => [name(k), x]));
      else if (inner.columns && typeof inner.columns === "object") out[key] = { ...inner, columns: Object.fromEntries(Object.entries(inner.columns as Record<string, unknown>).map(([k, x]) => [name(k), x])) };
    }
  }
  return out;
}

/** The saved views of a project, kept in this browser (read from storage text: anything unreadable is dropped). */
export function parseSavedViews(text: string | null): SavedView[] {
  if (!text) return [];
  try {
    const list = JSON.parse(text) as unknown;
    if (!Array.isArray(list)) return [];
    return list.filter(
      (v): v is SavedView =>
        !!v && typeof v === "object" && typeof v.name === "string" && v.name.trim() !== "" && typeof v.table === "string" && typeof v.language === "string" && !!v.config && typeof v.config === "object",
    );
  } catch {
    return [];
  }
}

/** The views with this one saved (a view of the same name and table replaced), in name order. */
export function withSavedView(views: readonly SavedView[], view: SavedView): SavedView[] {
  return [...views.filter((v) => !(v.name === view.name && v.table === view.table)), view].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * How the columns are typed in DuckDB, for read_csv (the server says each one's type: nothing is guessed). A row with
 * a value that does not fit its type (a date saved as 2025-23-09) is skipped (ignore_errors): without it one bad
 * record failed the whole table and with it the page.
 */
export function readCsvSql(name: string, file: string, columns: readonly [string, string][]): string {
  const types = columns.map(([n, ty]) => `${quoteString(n)}: ${quoteString(ty)}`).join(", ");
  return `CREATE OR REPLACE TABLE ${quoteIdent(name)} AS SELECT * FROM read_csv(${quoteString(file)}, header = true, auto_detect = false, delim = ',', quote = '"', escape = '"', ignore_errors = true, columns = {${types}})`;
}

/** The table the cube shown is kept as in DuckDB. */
export const CUBE_TABLE = "_cube_shown";

/**
 * A query written over a cube's own query ("FROM (<cube.sql>) AS cube", as the pure builders of analysisQuestion.ts and
 * analysisInsights.ts write it) reading the table the cube is kept as instead: the same rows, without running the
 * cube's joins again. A query over another cube's query is left as it is.
 */
export function overCubeTable(sql: string, cubeSql: string | null): string {
  return cubeSql ? sql.split(`(${cubeSql})`).join(CUBE_TABLE) : sql;
}
