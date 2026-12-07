// The survey designer's logic builder (docs/plans/2026-11-18-survey-designer.md, stage 4): conditions as rows of
// question, test and answer, and rules as limits, edited as text in the form's fields and turned into what the
// server writes Collect's expressions from (it checks them again). The same tests per kind of question as the
// server's (src/survey/logic.ts testsFor).

import type {
  ConditionPart,
  ConditionRows,
  DesignCondition,
  DesignList,
  DesignListItem,
  DesignQuestion,
  DesignRule,
  DesignTable,
  NewRule,
  NewRuleLimit,
  QuestionType,
  SurveyDesign,
  TotalTest,
} from "../api";
import { languageLoaded, translator, type Translate } from "../i18n";
import { allQuestions, itemsExpression, itemsOfExpression, textIn } from "./surveyDesignView";

export type ConditionTest = ConditionPart["test"];

/** The tests a row can make on a question of each kind */
export function testsFor(type: QuestionType): ConditionTest[] {
  switch (type) {
    case "choice":
    case "choices":
    case "yesNo":
    case "text":
    case "memo":
      return ["is", "isNot", "answered", "notAnswered"];
    case "integer":
    case "decimal":
      return ["is", "isNot", "lt", "lte", "gt", "gte", "answered", "notAnswered"];
    default:
      return ["answered", "notAnswered"];
  }
}

/** Whether a test compares with an answer (a value to give) */
export const needsValue = (test: ConditionTest) => test !== "answered" && test !== "notAnswered";

/**
 * The questions a condition of a node can name, as Collect reaches them: the columns of its own table first, then the
 * plot's questions; not the node itself (`self`), nor the fields Collect Earth fills in
 */
export function conditionQuestions(design: SurveyDesign, table: DesignTable | null, self: string | null): DesignQuestion[] {
  const columns = new Set(design.pages.flatMap((p) => p.items.flatMap((i) => (i.kind === "table" ? i.columns : []))));
  const plot = allQuestions(design).filter((q) => !columns.has(q));
  return [...(table?.columns ?? []), ...plot].filter((q) => !q.fixed && q.name !== self);
}

/** A row as its fields hold it: the answer as typed or picked */
export interface RowDraft {
  question: string;
  test: ConditionTest;
  value: string;
}

export interface ConditionDraft {
  kind: "all" | "any";
  rows: RowDraft[];
}

const valueText = (v: ConditionPart["value"]) => (v === null ? "" : String(v));

/** The rows of a condition, to change them; null for one the rows cannot say (advanced, never) */
export function draftOf(condition: DesignCondition | null | undefined): ConditionDraft | null {
  if (!condition || (condition.kind !== "all" && condition.kind !== "any")) return null;
  return { kind: condition.kind, rows: condition.parts.map((p) => ({ question: p.question, test: p.test, value: valueText(p.value) })) };
}

/** A new row on a question: its first test, no answer yet */
export function newRow(q: DesignQuestion | undefined): RowDraft {
  if (!q) return { question: "", test: "answered", value: "" };
  const test = testsFor(q.type)[0];
  return { question: q.name, test, value: q.type === "yesNo" ? "true" : "" };
}

/** A number as typed, with a comma or a point; NaN when it is not one */
export function parseNumber(text: string): number {
  const t = text.trim().replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}

/** The row the server takes, or null while it is not complete */
export function partOf(row: RowDraft, q: DesignQuestion | undefined): ConditionPart | null {
  if (!q || !testsFor(q.type).includes(row.test)) return null;
  if (!needsValue(row.test)) return { question: q.name, test: row.test, value: null };
  switch (q.type) {
    case "yesNo":
      return row.value === "true" || row.value === "false" ? { question: q.name, test: row.test, value: row.value === "true" } : null;
    case "integer":
    case "decimal": {
      const n = parseNumber(row.value);
      return Number.isNaN(n) ? null : { question: q.name, test: row.test, value: n };
    }
    default:
      return row.value === "" ? null : { question: q.name, test: row.test, value: row.value };
  }
}

/** The condition the server takes, or null while a row is not complete */
export function rowsOf(draft: ConditionDraft, questions: ReadonlyMap<string, DesignQuestion>): ConditionRows | null {
  if (draft.rows.length === 0) return null;
  const parts = draft.rows.map((r) => partOf(r, questions.get(r.question)));
  return parts.every((p): p is ConditionPart => p !== null) ? { kind: draft.kind, parts } : null;
}

/** Every answer of a list, at every level, in order */
export function listOptions(items: readonly DesignListItem[]): DesignListItem[] {
  return items.flatMap((i) => [i, ...listOptions(i.items)]);
}

/**
 * An example of a rule written as an expression in the question's own terms: an answer of its list named by its code
 * (in quotes, as Collect compares codes), or a text's length; null where the general example does
 */
export function expressionExample(
  q: DesignQuestion,
  lists: ReadonlyMap<string, DesignList>,
  language: string,
  languages: readonly string[],
): { kind: "list"; code: string; label: string } | { kind: "text" } | null {
  if (q.type === "choice" && q.list) {
    const first = listOptions(lists.get(q.list)?.items ?? [])[0];
    return first ? { kind: "list", code: first.code, label: textIn(first.label, language, languages) || first.code } : null;
  }
  if (q.type === "text" || q.type === "memo") return { kind: "text" };
  return null;
}

export type RuleKind = "range" | "length" | "total" | "items" | "expression";

/** The items a check of the attribute can name: its code list's, at the level it chooses from; none for a sub-list */
export function itemChoices(q: DesignQuestion, lists: ReadonlyMap<string, DesignList> | undefined): DesignListItem[] {
  if (q.type !== "choice" || !q.list || q.parentQuestion) return [];
  const list = lists?.get(q.list);
  return list && !list.external ? list.items : [];
}

/**
 * The rules the builder makes for a question: a number's range (and a table's total), a text's length, the items of
 * a code list allowed or not (with the lists given)
 */
export function ruleKinds(q: DesignQuestion, table: DesignTable | null, lists?: ReadonlyMap<string, DesignList>): RuleKind[] {
  if (q.fixed || q.formulas || q.hidden || q.fromPlotFile) return [];
  if (itemChoices(q, lists).length > 0) return ["items", "expression"];
  // Any question's rule can be written as an expression (stage 7)
  if (q.type === "integer" || q.type === "decimal") return table && table.layout !== "group" ? ["range", "total", "expression"] : ["range", "expression"];
  if (q.type === "text" || q.type === "memo") return ["length", "expression"];
  return ["expression"];
}

/** Whether the builder can change a rule as it is (else it can only be deleted) */
export const builderRule = (rule: DesignRule) =>
  (rule.kind === "advanced" && rule.expression) ||
  // a range, length or total keeps its condition only as rows: an advanced or never one would be dropped
  ((!rule.when || draftOf(rule.when) !== null) &&
    (rule.kind === "length" || rule.kind === "total" || (rule.kind === "range" && [rule.min, rule.max].every((l) => !l || !("expression" in l.bound)))));

export interface LimitDraft {
  mode: "none" | "number" | "question";
  number: string;
  question: string;
  inclusive: boolean;
}

/** A rule as its fields hold it */
export interface RuleDraft {
  kind: RuleKind;
  flag: "error" | "warning";
  message: string;
  onlyWhen: boolean;
  when: ConditionDraft;
  min: LimitDraft;
  max: LimitDraft;
  minChars: string;
  maxChars: string;
  totalTest: TotalTest;
  total: string;
  /** The items ticked, and whether they are the only ones allowed or the ones that are not */
  items: string[];
  itemsAllowed: boolean;
  /** A rule written as an expression: the expression the answer must make true, and its condition written so */
  expressionText: string;
  whenText: string;
}

const noLimit: LimitDraft = { mode: "none", number: "", question: "", inclusive: true };

function limitDraft(limit: { bound: { number: number } | { question: string } | { expression: string }; inclusive: boolean } | null): LimitDraft {
  if (!limit) return noLimit;
  if ("number" in limit.bound) return { mode: "number", number: String(limit.bound.number), question: "", inclusive: limit.inclusive };
  if ("question" in limit.bound) return { mode: "question", number: "", question: limit.bound.question, inclusive: limit.inclusive };
  return noLimit;
}

/** The fields of a rule: a rule to change, or a new one of the first kind the question takes */
export function ruleDraftOf(rule: DesignRule | null, kinds: readonly RuleKind[], message: string): RuleDraft {
  const when = draftOf(rule?.when) ?? { kind: "all" as const, rows: [] };
  const base: RuleDraft = {
    kind: kinds[0] ?? "range",
    flag: rule?.flag ?? "error",
    message,
    onlyWhen: when.rows.length > 0,
    when,
    min: noLimit,
    max: noLimit,
    minChars: "",
    maxChars: "",
    totalTest: "atMost",
    total: "",
    items: [],
    itemsAllowed: false,
    expressionText: "",
    whenText: "",
  };
  if (!rule) return base;
  switch (rule.kind) {
    case "range":
      return { ...base, kind: "range", min: limitDraft(rule.min), max: limitDraft(rule.max) };
    case "length":
      return { ...base, kind: "length", minChars: rule.min === null ? "" : String(rule.min), maxChars: rule.max === null ? "" : String(rule.max) };
    case "total":
      return { ...base, kind: "total", totalTest: rule.test, total: String(rule.total) };
    case "advanced": {
      // Items allowed or not, as the ticks wrote them: read back into the ticks (its condition as rows, or none)
      const items = kinds.includes("items") && rule.expression && (!rule.when || draftOf(rule.when) !== null) ? itemsOfExpression(rule.text) : null;
      if (items) return { ...base, kind: "items", items: items.codes, itemsAllowed: items.allowed };
      return {
        ...base,
        kind: "expression",
        expressionText: rule.text,
        // a "never" condition is read from `false()`, which the rows cannot say
        whenText: rule.when?.kind === "advanced" ? rule.when.text : rule.when?.kind === "never" ? "false()" : "",
      };
    }
    default:
      return base;
  }
}

/** A limit the server takes: null for none, undefined while it is not complete */
function limitOf(l: LimitDraft): NewRuleLimit | null | undefined {
  if (l.mode === "none") return null;
  if (l.mode === "question") return l.question ? { bound: { question: l.question }, inclusive: l.inclusive } : undefined;
  const n = parseNumber(l.number);
  return Number.isNaN(n) ? undefined : { bound: { number: n }, inclusive: l.inclusive };
}

/** A whole number of characters, null for none, undefined when it is not one */
function charsOf(text: string): number | null | undefined {
  if (text.trim() === "") return null;
  return /^\d+$/.test(text.trim()) ? Number(text.trim()) : undefined;
}

/**
 * The rule the server takes, with no message yet (the dialog gives it), or null while it is not complete: a range or
 * a length needs a limit, a total its number, "only when" its rows
 */
export function ruleOf(draft: RuleDraft, questions: ReadonlyMap<string, DesignQuestion>): NewRule | null {
  if (draft.kind === "expression") {
    const text = draft.expressionText.trim();
    const whenText = draft.whenText.trim();
    if (text === "") return null;
    // A typed condition replaces the rows; else the rows the server read from a simple `if` stay (it uses them when no text comes),
    // and hidden rows not complete (left from another kind) are not sent
    const when = whenText === "" && draft.onlyWhen ? rowsOf(draft.when, questions) : null;
    return { flag: draft.flag, when, message: {}, kind: "expression", text, ...(whenText !== "" ? { whenText } : {}) };
  }
  let when: ConditionRows | null = null;
  if (draft.onlyWhen) {
    when = rowsOf(draft.when, questions);
    if (!when) return null;
  }
  const base = { flag: draft.flag, when, message: {} };
  switch (draft.kind) {
    case "items": {
      // Written as the expression Collect checks: the dialog reads it back into the ticks
      const text = itemsExpression({ allowed: draft.itemsAllowed, codes: draft.items });
      return text === null ? null : { ...base, kind: "expression", text };
    }
    case "range": {
      const min = limitOf(draft.min);
      const max = limitOf(draft.max);
      if (min === undefined || max === undefined || (min === null && max === null)) return null;
      return { ...base, kind: "range", min, max };
    }
    case "length": {
      const min = charsOf(draft.minChars);
      const max = charsOf(draft.maxChars);
      if (min === undefined || max === undefined || (min === null && max === null)) return null;
      return { ...base, kind: "length", min, max };
    }
    case "total": {
      const total = parseNumber(draft.total);
      return Number.isNaN(total) ? null : { ...base, kind: "total", test: draft.totalTest, total };
    }
  }
}

/** The questions a range can compare with: the numbers a condition of the question could name */
export function numberQuestions(candidates: readonly DesignQuestion[]): DesignQuestion[] {
  return candidates.filter((q) => q.type === "integer" || q.type === "decimal");
}

/** The dashboard's words in a survey language it has ("pt_BR" reads Portuguese), once downloaded (loadLanguage); else null */
export function surveyTranslator(language: string): Translate | null {
  const base = language.split("_")[0];
  return languageLoaded(base) ? translator(base) : null;
}
