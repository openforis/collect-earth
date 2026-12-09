// The record of the survey designer's preview, settled as Collect settles a record after each answer
// (RecordDependentsUpdater): what is relevant, what the calculated attributes give, what the defaults fill, on the
// plot and on every row of its entities, the rows a person adds among them. Hand-written expressions are evaluated as
// Collect does (src/survey/evaluate.ts): `parent()/change[idm:position($context) - 1]/from_lu` reads the row before.
//
// As Collect Earth has it:
// - an attribute not relevant loses its value, typed, defaulted or calculated;
// - a calculated attribute takes the first of its formulas whose condition holds, whatever that gives (nothing
//   included), each time something changes; one hidden with relevant="false()" is calculated all the same;
// - Collect looks again only at what depends on what changed (the attributes a condition or a formula of theirs
//   names, and so on from one to the next): an asked attribute left empty takes its default when it is looked at (its
//   row is new, or something it depends on changed); the value then stays until it is answered over or not relevant.
//   (Collect visits them in an order of its own, so a default reading a value that stops being relevant in the same
//   step may or may not get it there; here it reads the settled values.)
// - an answer from a sub-list goes when the answer it hangs under changes, or is empty and looked at again
//   (clearDependentCodeAttributes); a save's answers are applied one after the other, a parent's first;
// - the key of an enumerated row is its list's item.
// What an expression the preview cannot evaluate decides stays as it was: shown, and the value left alone.

import { evaluateBoolean, evaluateValue, type EvalAttribute, type EvalEntity, type Scalar } from "../../../src/survey/evaluate";
import { namesUsed } from "../../../src/survey/condition";
import { parameterPrefix } from "../../../src/survey/formModel";
import type { DesignItem, DesignList, DesignQuestion, DesignTable, Formula, SurveyDesign } from "../api";
import { parseCodes } from "../shared/form/model";
import { allQuestions } from "./surveyDesignView";
import { isShown, type Answer, type Answers, type Expressions, type Place } from "./surveyPreviewView";

/** What the preview keeps between the form's requests */
export interface RecordState {
  /** The answers typed, by parameter name, as the form sent them */
  values: Map<string, string>;
  /** The values a default gave, by parameter name: kept until answered over or not relevant */
  defaulted: Map<string, string>;
  /** The rows added to each entity whose rows the person adds */
  counts: Map<string, number>;
  /** The calculated values of the last settling: what a newly relevant attribute's default reads first */
  calculated: Map<string, string>;
  /** The attributes the record had at the last settling: one that was not there is new (its row was added) */
  known: Set<string>;
  /** Each sub-list answer's parent value at the last settling */
  parents: Map<string, string>;
}

export const newRecordState = (): RecordState =>
  ({ values: new Map(), defaulted: new Map(), counts: new Map(), calculated: new Map(), known: new Set(), parents: new Map() });

/** An attribute of the record: the plot's, or one of a table's row */
export interface Instance {
  q: DesignQuestion;
  place: Place;
  /** Its parameter name, as the form and Collect Earth name it */
  name: string;
}

export interface SettledRecord {
  /** Every value of the record (typed, defaulted, calculated), as the builder's conditions read them */
  answers: Answers;
  /** Every attribute of the record, the hidden and calculated ones too */
  instances: Instance[];
  /** An attribute's value as the form holds it, by parameter name; "" for none */
  value(name: string): string;
  /** Whether an attribute (with its table) or a table is relevant now */
  shown(item: DesignItem, place: Place): boolean;
  expressions: Expressions;
}

/** The rows of a table: its list's items for an enumerated one, else 1, 2... as many as were added */
export function rowsOf(table: DesignTable, lists: Map<string, DesignList>, counts: Map<string, number>): string[] {
  const key = enumeratorOf(table);
  if (key) return (lists.get(table.rowsList!)?.items ?? []).map((i) => i.code);
  return Array.from({ length: counts.get(table.name) ?? 0 }, (_, i) => String(i + 1));
}

const enumeratorOf = (table: DesignTable): DesignQuestion | undefined =>
  table.rowsList === null ? undefined : table.columns.find((c) => c.key && c.list === table.rowsList);

/** A question's parameter name at a place (BalloonInputFieldsUtils); a kind the form cannot save is named after itself */
export function parameterOf(q: DesignQuestion, place: Place): string {
  const prefixed = (parameterPrefix(q) ?? "") + q.name;
  return place.table && place.row !== undefined ? `collect_entity_${place.table.name}[${place.row}].${prefixed}` : `collect_${prefixed}`;
}

const isMany = (q: DesignQuestion) => q.type === "choices" || q.multiple === true;

/** A value as Collect compares it, from what the form sent */
function scalarsOf(q: DesignQuestion, raw: string | undefined): Scalar[] {
  if (raw === undefined || raw.trim() === "") return [];
  switch (q.type) {
    case "choice":
    case "choices":
      return parseCodes(raw).map((c) => c.code).filter((c) => c !== "");
    case "integer":
    case "decimal": {
      const n = Number(raw.trim().replace(",", "."));
      return Number.isNaN(n) ? [] : [n];
    }
    case "yesNo":
      return raw === "true" ? [true] : raw === "false" ? [false] : [];
    default:
      return [raw];
  }
}

/** What the form holds for a value an expression gave, as Collect makes an attribute's value of it (createValue) */
function rawOf(q: DesignQuestion, v: Scalar | null): string | undefined {
  if (v === null) return undefined;
  if (q.type === "integer" || q.type === "decimal") {
    const n = typeof v === "number" ? v : typeof v === "boolean" ? NaN : Number(v);
    if (Number.isNaN(n)) return undefined;
    return String(q.type === "integer" ? Math.round(n) : n);
  }
  // BooleanValue(String): anything but "true" is no
  if (q.type === "yesNo") return typeof v === "boolean" ? String(v) : String(String(v).trim().toLowerCase() === "true");
  const text = typeof v === "string" ? v : String(v);
  return text.trim() === "" ? undefined : text;
}

/** The answer of a question as the builder's conditions read it */
function answerOf(q: DesignQuestion, raw: string): Answer {
  if (q.type !== "choice" && q.type !== "choices") return raw;
  const codes = parseCodes(raw).map((c) => c.code);
  return isMany(q) ? codes : (codes[0] ?? "");
}

/** No formula holds, or the one that holds gives nothing */
const NOTHING = Symbol("nothing");
/** The preview cannot say */
const UNKNOWN = Symbol("unknown");

/** The names of the survey an attribute's relevance, formulas and defaults use; and whether one of them reads other rows */
interface Uses { names: string[]; otherRows: boolean }

export function settleRecord(
  design: SurveyDesign,
  lists: Map<string, DesignList>,
  state: RecordState,
  typeOf: (name: string) => DesignQuestion["type"] | undefined,
  /** The attributes (by parameter name) whose answer changed since the last settling: what depends on them is looked at again */
  touched: ReadonlySet<string> = new Set(),
): SettledRecord {
  const tables = design.pages.flatMap((p) => p.items).filter((i): i is DesignTable => i.kind === "table");
  const columns = new Set(tables.flatMap((t) => t.columns));
  const plotQuestions = allQuestions(design).filter((q) => !columns.has(q));
  const plotByName = new Map(plotQuestions.map((q) => [q.name, q]));

  // ---- The record as a tree, for the expressions; its values change in place as it settles ----
  const plot: EvalEntity = { kind: "entity", name: "plot", parent: null, index: 0, children: new Map() };
  interface Entry extends Instance { entity: EvalEntity; raw: string | undefined }
  const entries = new Map<string, Entry>();
  const rowEntities = new Map<string, EvalEntity>();
  const answers: Answers = { plot: {}, rows: {} };

  const setNodes = (entry: Entry) => {
    const values = scalarsOf(entry.q, entry.raw);
    const nodes: EvalAttribute[] = isMany(entry.q)
      ? values.map((value, index) => ({ kind: "attribute", name: entry.q.name, parent: entry.entity, index, value }))
      : [{ kind: "attribute", name: entry.q.name, parent: entry.entity, index: 0, value: values[0] ?? null }];
    entry.entity.children.set(entry.q.name, nodes);
  };
  const setRaw = (entry: Entry, raw: string | undefined) => {
    entry.raw = raw;
    setNodes(entry);
    const { table, row } = entry.place;
    const target = table && row !== undefined ? ((answers.rows[table.name] ??= {})[row] ??= {}) : answers.plot;
    if (raw === undefined) delete target[entry.q.name];
    else target[entry.q.name] = answerOf(entry.q, raw);
  };
  const add = (q: DesignQuestion, place: Place, entity: EvalEntity) => {
    const name = parameterOf(q, place);
    const entry: Entry = { q, place, name, entity, raw: undefined };
    entries.set(name, entry);
    // an answer typed is the value; a default's stays only while nothing is typed over it; a calculated one starts
    // from what it was
    const typed = state.values.get(name);
    if (typed !== undefined) state.defaulted.delete(name);
    setRaw(entry, q.formulas !== null ? state.calculated.get(name) : (typed ?? state.defaulted.get(name)));
  };
  for (const q of plotQuestions) add(q, {}, plot);
  for (const table of tables) {
    const rows = rowsOf(table, lists, state.counts);
    const key = enumeratorOf(table);
    plot.children.set(table.name, rows.map((row, index) => {
      const entity: EvalEntity = { kind: "entity", name: table.name, parent: plot, index, children: new Map() };
      rowEntities.set(`${table.name}[${row}]`, entity);
      for (const c of table.columns) add(c, { table, row }, entity);
      // an enumerated row holds its item's code in its key, as Collect fills it
      if (key) setRaw(entries.get(parameterOf(key, { table, row }))!, row);
      return entity;
    }));
  }

  // ---- What Collect looks at again: the new attributes, the changed ones, and what depends on them, on and on ----
  const allNames = new Set([...plotQuestions, ...columns].map((q) => q.name));
  const usesOf = (entry: Entry): Uses => {
    const texts: string[] = [];
    const add = (c: DesignItem["shownWhen"]) => {
      if (c?.kind === "advanced") texts.push(c.text);
      else if ((c?.kind === "all" || c?.kind === "any") && c.written !== undefined) texts.push(c.written);
      else if (c?.kind === "all" || c?.kind === "any") texts.push(c.parts.map((p) => p.question).join(" "));
    };
    add(entry.q.shownWhen);
    if (entry.place.table) add(entry.place.table.shownWhen);
    for (const f of [...(entry.q.formulas ?? []), ...(entry.q.defaults ?? [])]) texts.push(f.when ?? "", f.expression ?? "");
    const text = texts.join(" ");
    return { names: namesUsed(text, allNames), otherRows: entry.place.table !== undefined && text.includes(`${entry.place.table.name}[`) };
  };
  /** The attributes an attribute reads by a name: its row's own (and the other rows', when it reads them), the plot's, another table's */
  const readBy = (entry: Entry, uses: Uses): string[] => {
    const out: string[] = [];
    for (const name of uses.names) {
      const own = entry.place.table?.columns.find((c) => c.name === name);
      if (own) {
        const rows = uses.otherRows ? rowsOf(entry.place.table!, lists, state.counts) : [entry.place.row!];
        for (const row of rows) out.push(parameterOf(own, { table: entry.place.table, row }));
      }
      const onPlot = plotByName.get(name);
      if (onPlot) out.push(parameterOf(onPlot, {}));
      for (const table of tables) {
        if (table === entry.place.table) continue;
        const column = table.columns.find((c) => c.name === name);
        if (column) for (const row of rowsOf(table, lists, state.counts)) out.push(parameterOf(column, { table, row }));
      }
    }
    return out;
  };
  const dependents = new Map<string, string[]>();
  for (const entry of entries.values()) {
    for (const read of readBy(entry, usesOf(entry))) {
      if (read === entry.name) continue;
      const list = dependents.get(read);
      if (list) list.push(entry.name);
      else dependents.set(read, [entry.name]);
    }
  }
  const visited = new Set<string>();
  const queue = [...entries.keys()].filter((name) => !state.known.has(name) || touched.has(name));
  for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
    if (visited.has(name)) continue;
    visited.add(name);
    queue.push(...(dependents.get(name) ?? []));
  }

  // ---- Hand-written expressions, on that tree ----
  const entityAt = (place: Place) => (place.table && place.row !== undefined ? rowEntities.get(`${place.table.name}[${place.row}]`) : undefined) ?? plot;
  const selfAt = (place: Place, self: string | undefined): EvalAttribute | null => {
    if (self === undefined) return null;
    const q = place.table?.columns.find((c) => c.name === self) ?? plotByName.get(self);
    if (!q) return null;
    const inRow = place.table?.columns.includes(q) ? place : {};
    return (entityAt(inRow).children.get(q.name)?.[0] as EvalAttribute | undefined) ?? null;
  };
  const expressions: Expressions = {
    condition(text, place, self) {
      try {
        return evaluateBoolean(text, entityAt(place), selfAt(place, self));
      } catch {
        return undefined;
      }
    },
    number(text, place, self) {
      try {
        const v = evaluateValue(text, entityAt(place), selfAt(place, self));
        const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
        return Number.isNaN(n) ? undefined : n;
      } catch {
        return undefined;
      }
    },
  };

  /** What the first formula that holds gives: a value as the form holds it, NOTHING, or UNKNOWN */
  const formulaValue = (entry: Entry, formulas: Formula[]): string | typeof NOTHING | typeof UNKNOWN => {
    for (const f of formulas) {
      if (f.when !== null && f.when.trim() !== "") {
        const holds = expressions.condition(f.when, entry.place, entry.q.name);
        if (holds === undefined) return UNKNOWN;
        if (!holds) continue;
      }
      if (f.value !== null && f.value.trim() !== "") return rawOf(entry.q, f.value) ?? NOTHING;
      if (f.expression === null) return NOTHING;
      try {
        return rawOf(entry.q, evaluateValue(f.expression, entry.entity, entry.entity.children.get(entry.q.name)?.[0] ?? null)) ?? NOTHING;
      } catch {
        return UNKNOWN;
      }
    }
    return NOTHING;
  };

  const tableShown = (table: DesignTable) => isShown(table, answers, {}, typeOf, expressions);
  const relevant = (entry: Entry) => (!entry.place.table || tableShown(entry.place.table)) && isShown(entry.q, answers, entry.place, typeOf, expressions);
  /** Old Collect Earth surveys hide a calculated attribute with relevant="false()": Collect calculates it all the same */
  const hiddenCalculated = (q: DesignQuestion) => q.formulas !== null && q.shownWhen?.kind === "never";
  const isKeyOfRow = (entry: Entry) => entry.place.table !== undefined && enumeratorOf(entry.place.table) === entry.q;

  /** One pass over the record: what is not relevant emptied, what is calculated calculated; whether anything changed */
  const pass = (): boolean => {
    let changed = false;
    for (const entry of entries.values()) {
      if (isKeyOfRow(entry)) continue;
      const calculated = entry.q.formulas !== null;
      if (!relevant(entry) && !hiddenCalculated(entry.q)) {
        if (entry.raw !== undefined) {
          setRaw(entry, undefined);
          changed = true;
        }
        continue;
      }
      if (!calculated) {
        // relevant again within this settling (what it depends on was not calculated yet): its answer is back
        const kept = state.values.get(entry.name) ?? state.defaulted.get(entry.name);
        if (entry.raw === undefined && kept !== undefined) {
          setRaw(entry, kept);
          changed = true;
        }
        continue;
      }
      const value = formulaValue(entry, entry.q.formulas!);
      if (value === UNKNOWN) continue;
      const raw = value === NOTHING ? undefined : value;
      if (raw !== entry.raw) {
        setRaw(entry, raw);
        changed = true;
      }
    }
    return changed;
  };
  const hasDefaults = (entry: Entry) => entry.q.formulas === null && entry.q.defaults !== undefined && !isKeyOfRow(entry);
  /** What an asked attribute's default gives now, "" for nothing or what the preview cannot say */
  const candidateOf = (entry: Entry): string => {
    const value = formulaValue(entry, entry.q.defaults!);
    return value === UNKNOWN || value === NOTHING ? "" : value;
  };
  const giveDefault = (entry: Entry, value: string) => {
    state.defaulted.set(entry.name, value);
    setRaw(entry, value);
    defaultedNow.add(entry.name);
  };
  const defaultedNow = new Set<string>();
  /** The parent of a sub-list answer that is asked: in its row, else on the plot */
  const parentOf = (entry: Entry): Entry | undefined => {
    if (entry.q.formulas !== null || !entry.q.parentQuestion) return undefined;
    const inRow = entry.place.table?.columns.find((c) => c.name === entry.q.parentQuestion);
    const parent = inRow ?? plotByName.get(entry.q.parentQuestion);
    return parent ? entries.get(parameterOf(parent, inRow ? entry.place : {})) : undefined;
  };
  /**
   * A sub-list answer goes when its parent's answer changed, or when the parent is empty and Collect looks at it again
   */
  const clearUnderChangedParents = (): boolean => {
    let changed = false;
    for (const entry of entries.values()) {
      const parentEntry = parentOf(entry);
      if (!parentEntry || entry.raw === undefined) continue;
      const parent = parentEntry.raw ?? "";
      const before = state.parents.get(entry.name);
      const parentChanged = before !== undefined && before !== parent;
      if (!parentChanged && !(parent === "" && visited.has(parentEntry.name))) continue;
      setRaw(entry, undefined);
      state.values.delete(entry.name);
      state.defaulted.delete(entry.name);
      changed = true;
    }
    return changed;
  };
  const settlePasses = () => { for (let i = 0; i < 50 && pass(); i++); };

  // Until nothing changes: Collect stops an attribute at fifty evaluations (a loop of formulas) too
  for (let round = 0; round < 10; round++) {
    settlePasses();
    let changed = clearUnderChangedParents();
    // the defaults of the attributes Collect looks at again, left empty
    for (const entry of entries.values()) {
      if (!hasDefaults(entry) || entry.raw !== undefined || !visited.has(entry.name) || defaultedNow.has(entry.name) || !relevant(entry)) continue;
      const value = candidateOf(entry);
      if (value === "") continue;
      giveDefault(entry, value);
      changed = true;
    }
    if (!changed) break;
  }
  // Settled: what is not relevant has lost its answer for good, as Collect Earth clears it; and what the next
  // settling compares with is kept
  state.calculated.clear();
  state.known = new Set(entries.keys());
  state.parents.clear();
  for (const entry of entries.values()) {
    if (isKeyOfRow(entry)) continue;
    const isRelevant = relevant(entry);
    if (!isRelevant && !hiddenCalculated(entry.q)) {
      state.values.delete(entry.name);
      state.defaulted.delete(entry.name);
    }
    if (entry.q.formulas !== null && entry.raw !== undefined) state.calculated.set(entry.name, entry.raw);
    const parent = parentOf(entry);
    if (parent) state.parents.set(entry.name, parent.raw ?? "");
  }

  return {
    answers,
    instances: [...entries.values()],
    value: (name) => entries.get(name)?.raw ?? "",
    shown: (item, place) => (item.kind === "table" ? tableShown(item) : (!place.table || tableShown(place.table)) && isShown(item, answers, place, typeOf, expressions)),
    expressions,
  };
}
