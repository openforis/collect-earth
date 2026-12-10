// The designer's Review panel (docs/plans/2026-12-08-survey-review.md, stage 2), as logic: what a finding of the AI
// review is about in the survey as it is now, whether its change is there already (applied here, or by hand) or what it
// was about is gone, the findings of a kind, and the changes of several findings as one.

import type { DesignCondition, DesignListItem, DesignQuestion, NewRule, ReviewAbout, ReviewCategory, ReviewFinding, SurveyDesign, SurveyOperation } from "../api";
import { findNode, textIn } from "./surveyDesignView";
import { surveyTexts, targetKey, textOf } from "./surveyEditView";

export type FindingState = "open" | "applied" | "gone";

const allItems = (items: readonly DesignListItem[]): DesignListItem[] => items.flatMap((i) => [i, ...allItems(i.items)]);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** A question of the survey by id, a table's column among them (findNode gives tables too) */
function questionOf(design: SurveyDesign, id: number): DesignQuestion | null {
  const found = findNode(design, id);
  return found && found.item.kind === "question" ? found.item : null;
}

/** The limits and test of a rule, as the builder writes them: a rule added is there when one of the question's says the same */
function ruleKey(r: { kind: string } & Record<string, unknown>): string {
  return JSON.stringify([r.kind, r.min ?? null, r.max ?? null, r.test ?? null, r.total ?? null]);
}

/** A condition of the builder's rows as the survey reads it back */
const conditionKey = (c: DesignCondition | { kind: string; parts?: unknown } | null) => JSON.stringify(c);

/** Whether what the finding is about is still in the survey */
function aboutThere(design: SurveyDesign, about: ReviewAbout): boolean {
  switch (about.kind) {
    case "survey":
      return true;
    case "page":
      return design.pageOrder.includes(about.name);
    case "node":
      return findNode(design, about.id) !== null;
    case "rule":
      return (questionOf(design, about.id)?.rules.length ?? 0) > about.index;
    case "list":
      return design.lists.some((l) => l.name === about.name);
    case "item":
      return allItems(design.lists.find((l) => l.name === about.list)?.items ?? []).some((i) => i.code === about.code);
  }
}

/**
 * A finding in the survey as it is now: "applied" when what its change does is there (applied from the panel, by
 * hand, or by someone else), "gone" when what it is about is no longer in the survey, else "open". Advice (no change)
 * is "open" while what it is about is there.
 */
export function findingState(design: SurveyDesign, f: ReviewFinding, texts: ReadonlyMap<string, Record<string, string>> = surveyTexts(design)): FindingState {
  if (!aboutThere(design, f.about)) return "gone";
  const change = f.change;
  if (!change) return "open";
  const done = change.operations.every((op) => opThere(design, op, texts));
  return done ? "applied" : "open";
}

function opThere(design: SurveyDesign, op: SurveyOperation, texts: ReadonlyMap<string, Record<string, string>>): boolean {
  switch (op.op) {
    case "setText": {
      const now = textOf(texts, op.target, op.part, op.language);
      return now !== undefined && oneLine(now) === oneLine(op.text);
    }
    case "addItem":
      return allItems(design.lists.find((l) => l.name === op.list)?.items ?? []).some((i) => i.code === op.item.code);
    case "addRule": {
      const q = questionOf(design, op.id);
      const key = ruleKey(op.rule as NewRule & Record<string, unknown>);
      return q !== null && q.rules.some((r) => ruleKey(r as typeof r & Record<string, unknown>) === key);
    }
    case "setShownWhen": {
      const found = findNode(design, op.id);
      return found !== null && conditionKey(found.item.shownWhen) === conditionKey(op.when);
    }
    case "setRequired": {
      const q = questionOf(design, op.id);
      if (!q) return false;
      if (op.required === true) return q.required === "always";
      if (op.required === false) return q.required === "never";
      return typeof q.required === "object" && conditionKey(q.required.when) === conditionKey(op.required);
    }
    default:
      return false;
  }
}

/** The review's categories, in the order the panel lists them (the server's order of importance) */
export const CATEGORIES: readonly ReviewCategory[] = ["mistake", "translation", "check", "relevance", "wording", "structure"];

/** How many findings of each category are still open */
export function openCounts(findings: readonly ReviewFinding[], states: ReadonlyMap<string, FindingState>, dismissed: ReadonlySet<string>): Record<ReviewCategory, number> {
  const out = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<ReviewCategory, number>;
  for (const f of findings) if (states.get(f.id) === "open" && !dismissed.has(f.id)) out[f.category]++;
  return out;
}

/**
 * The operations of several findings as one change: in the findings' order, a text written twice only once (the
 * later), an item added twice only once
 */
export function operationsOf(findings: readonly ReviewFinding[]): SurveyOperation[] {
  const out: SurveyOperation[] = [];
  const at = new Map<string, number>();
  for (const f of findings) {
    for (const op of f.change?.operations ?? []) {
      const key = op.op === "setText" ? `t:${targetKey(op.target, op.part)}:${op.language}` : op.op === "addItem" ? `i:${op.list}:${op.item.code}` : null;
      if (key !== null && at.has(key)) {
        out[at.get(key)!] = op;
        continue;
      }
      if (key !== null) at.set(key, out.length);
      out.push(op);
    }
  }
  return out;
}

/** What a finding is about, as the outline names it: what to choose in the outline to see it, and its label */
export function aboutOf(design: SurveyDesign, about: ReviewAbout, language: string): { select: { kind: "survey" } | { kind: "page"; name: string } | { kind: "node"; id: number } | { kind: "list"; name: string } | null; label: string } {
  const text = (l: Record<string, string> | undefined, fallback: string) => (l && textIn(l, language, design.languages)) || fallback;
  switch (about.kind) {
    case "survey":
      return { select: { kind: "survey" }, label: text(design.title, "") };
    case "page": {
      const page = [...design.pages, ...design.emptyPages].find((p) => p.name === about.name);
      return { select: page ? { kind: "page", name: about.name } : null, label: text(page?.label, about.name) };
    }
    case "node":
    case "rule": {
      const found = findNode(design, about.id);
      return { select: found ? { kind: "node", id: about.id } : null, label: text(found?.item.label, about.name) };
    }
    case "list": {
      const list = design.lists.find((l) => l.name === about.name);
      return { select: list ? { kind: "list", name: about.name } : null, label: text(list?.label, about.name) };
    }
    case "item": {
      const list = design.lists.find((l) => l.name === about.list);
      const item = allItems(list?.items ?? []).find((i) => i.code === about.code);
      return { select: list ? { kind: "list", name: about.list } : null, label: `${text(item?.label, about.code)} (${text(list?.label, about.list)})` };
    }
  }
}

/**
 * What a finding says, the same in every review that finds it: a part not asked again keeps its findings, numbered
 * again among the others'. Dismissed ones are kept by it.
 */
export function findingIdentity(f: Pick<ReviewFinding, "about" | "text">): string {
  return JSON.stringify([f.about, f.text]);
}

/** The ids of the findings dismissed (by what they say) */
export function dismissedIds(findings: readonly ReviewFinding[], dismissed: ReadonlySet<string>): Set<string> {
  return new Set(findings.filter((f) => dismissed.has(findingIdentity(f))).map((f) => f.id));
}

/** The most kept: the latest dismissed */
export const MAX_DISMISSED = 500;

/**
 * The findings dismissed in this browser, by project (`key`), as what they say (findingIdentity): kept across visits
 * and reviews, never sent anywhere
 */
const dismissedKey = (key: string) => `ce.surveyReview.dismissed.${key}`;

export function readDismissed(key: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(dismissedKey(key));
    const ids = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

export function writeDismissed(key: string, ids: ReadonlySet<string>): void {
  try {
    window.localStorage.setItem(dismissedKey(key), JSON.stringify([...ids].slice(-MAX_DISMISSED)));
  } catch {
    // Storage blocked or full: the dismissed ones are forgotten when the page is left
  }
}
