import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { surveyDesign } from "../../../src/survey/design";
import type { DesignQuestion, ReviewFinding, SurveyDesign } from "../api";
import { aboutOf, dismissedIds, findingIdentity, findingState, MAX_DISMISSED, openCounts, operationsOf, readDismissed, writeDismissed } from "./surveyReviewView";

const basic = surveyDesign(readFileSync(new URL("../../../templates/collect_earth.idm.xml", import.meta.url)));
const questions = basic.pages.flatMap((p) => p.items).filter((i): i is DesignQuestion => i.kind === "question");
const integer = questions.find((q) => q.name === "integer_demo")!;

const finding = (over: Partial<ReviewFinding>): ReviewFinding => ({
  id: "f1",
  about: { kind: "node", id: integer.id, name: integer.name },
  category: "wording",
  importance: "medium",
  text: "Something.",
  change: null,
  ...over,
});
const text = (to: string, id = "f1"): ReviewFinding =>
  finding({ id, change: { kind: "text", operations: [{ op: "setText", target: { kind: "node", id: integer.id }, part: "label", language: "en", text: to }], effects: [], language: "en", before: integer.label.en, after: to } });
/** The survey with the integer question's English label changed */
const relabelled = (label: string): SurveyDesign => {
  const d = structuredClone(basic);
  const q = d.pages.flatMap((p) => p.items).find((i) => i.kind === "question" && i.id === integer.id) as DesignQuestion;
  q.label = { ...q.label, en: label };
  return d;
};

describe("a finding of the review in the survey as it is now", () => {
  it("is applied once its change is there, whoever made it; open before; gone when what it is about is", () => {
    expect(findingState(basic, text("A number, from 0 to 100"))).toBe("open");
    expect(findingState(relabelled("A number,  from 0 to 100"), text("A number, from 0 to 100"))).toBe("applied");
    expect(findingState(basic, finding({}))).toBe("open");
    expect(findingState(basic, finding({ about: { kind: "node", id: 999_999, name: "gone" } }))).toBe("gone");
    expect(findingState(basic, finding({ about: { kind: "rule", id: integer.id, name: integer.name, index: 5 } }))).toBe("gone");
    expect(findingState(basic, finding({ about: { kind: "item", list: "demo_codelist", code: "A" } }))).toBe("open");
    expect(findingState(basic, finding({ about: { kind: "item", list: "demo_codelist", code: "nope" } }))).toBe("gone");
  });

  it("knows an item, a rule, a condition and required as applied when the survey has them", () => {
    const item = (code: string) => finding({ about: { kind: "list", name: "demo_codelist" }, change: { kind: "item", operations: [{ op: "addItem", list: "demo_codelist", item: { code, label: { en: code } } }], effects: [] } });
    expect(findingState(basic, item("A"))).toBe("applied");
    expect(findingState(basic, item("Z"))).toBe("open");
    const existing = integer.rules[0]!;
    expect(existing.kind).toBe("range");
    const rule = (max: number) =>
      finding({ change: { kind: "rule", operations: [{ op: "addRule", id: integer.id, rule: { kind: "range", flag: "warning", message: {}, when: null, min: existing.kind === "range" ? existing.min as never : null, max: { bound: { number: max }, inclusive: true } } }], effects: [] } });
    const sameMax = existing.kind === "range" && existing.max && "number" in existing.max.bound ? existing.max.bound.number : -1;
    expect(findingState(basic, rule(sameMax))).toBe(existing.kind === "range" && existing.max?.inclusive ? "applied" : "open");
    expect(findingState(basic, rule(123_456))).toBe("open");
    const required = (r: boolean) => finding({ change: { kind: "required", operations: [{ op: "setRequired", id: integer.id, required: r }], effects: [] } });
    expect(findingState(basic, required(integer.required === "always"))).toBe("applied");
    expect(findingState(basic, required(integer.required !== "always"))).toBe("open");
    const shown = finding({ change: { kind: "shownWhen", operations: [{ op: "setShownWhen", id: integer.id, when: { kind: "all", parts: [{ question: "yes_no_demo", test: "is", value: true }] } }], effects: [] } });
    expect(findingState(basic, shown)).toBe("open");
  });
});

describe("the findings together", () => {
  it("count the open ones of each kind, the dismissed left out", () => {
    const findings = [text("x", "f1"), finding({ id: "f2", category: "mistake" }), finding({ id: "f3", category: "mistake" }), finding({ id: "f4", about: { kind: "node", id: 1, name: "gone" } })];
    const states = new Map(findings.map((f) => [f.id, findingState(basic, f)] as const));
    expect(openCounts(findings, states, new Set(["f3"]))).toEqual({ mistake: 1, translation: 0, check: 0, relevance: 0, wording: 1, structure: 0 });
  });

  it("apply as one change, a text written twice once (the later), an item added twice once", () => {
    const add = (id: string, label: string) => finding({ id, change: { kind: "item", operations: [{ op: "addItem", list: "demo_codelist", item: { code: "Z", label: { en: label } } }], effects: [] } });
    const ops = operationsOf([text("first", "f1"), add("f2", "Zed"), text("second", "f3"), add("f4", "Zed again")]);
    expect(ops).toEqual([
      expect.objectContaining({ op: "setText", text: "second" }),
      expect.objectContaining({ op: "addItem", item: { code: "Z", label: { en: "Zed again" } } }),
    ]);
  });

  it("name what each is about as the outline does, and what to choose to see it", () => {
    expect(aboutOf(basic, { kind: "node", id: integer.id, name: integer.name }, "en")).toEqual({ select: { kind: "node", id: integer.id }, label: integer.label.en });
    expect(aboutOf(basic, { kind: "item", list: "demo_codelist", code: "A" }, "en").select).toEqual({ kind: "list", name: "demo_codelist" });
    expect(aboutOf(basic, { kind: "node", id: 999_999, name: "gone_one" }, "en")).toEqual({ select: null, label: "gone_one" });
  });

  it("keep what was dismissed in the browser, and work where it cannot be kept", () => {
    expect(readDismissed("r.1")).toEqual(new Set());
    expect(() => writeDismissed("r.1", new Set(["f1"]))).not.toThrow();
  });

  it("keep a finding dismissed by what it says: in the review after, numbered again, it stays dismissed", () => {
    const one = finding({ id: "f1", text: "A placeholder is left." });
    const two = finding({ id: "f2", text: "Another thing." });
    const dismissed = new Set([findingIdentity(one)]);
    expect(dismissedIds([one, two], dismissed)).toEqual(new Set(["f1"]));
    // The next review: the same finding numbered f3, another one first
    expect(dismissedIds([{ ...two, id: "f1" }, { ...one, id: "f3" }], dismissed)).toEqual(new Set(["f3"]));
    // Said otherwise, or about something else: another finding
    expect(dismissedIds([{ ...one, text: "A placeholder is still left." }], dismissed)).toEqual(new Set());
    expect(dismissedIds([{ ...one, about: { kind: "survey" } }], dismissed)).toEqual(new Set());
    expect(MAX_DISMISSED).toBeGreaterThan(100);
  });
});
