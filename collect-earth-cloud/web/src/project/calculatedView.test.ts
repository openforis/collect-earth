import { describe, expect, it } from "vitest";
import { surveyDesign } from "../../../src/survey/design";
import { newSurvey } from "../../../src/survey/templates";
import type { DesignQuestion, Formula } from "../api";
import { asNew, moved, removed, resultOf, sameAsCandidates, unreachable, withCase, withCondition, withResult } from "./calculatedView";
import { conditionQuestions } from "./surveyLogicView";

const design = surveyDesign(newSurvey({ template: "multipurpose", title: "T", language: "en", projectId: "abcdef12", years: { first: 2000, last: 2024 } }).survey);
const change = design.pages.flatMap((p) => p.items).find((i) => i.kind === "table" && i.name === "change")!;
const columns = change.kind === "table" ? change.columns : [];
const column = (name: string) => columns.find((c) => c.name === name)!;
const f = (over: Partial<Formula>): Formula => ({ value: null, expression: null, when: null, whenRows: null, sameAs: null, ...over });

describe("a calculated attribute's cases should", () => {
  it("say what each gives: an answer, another answer's, an expression", () => {
    expect(resultOf(column("to_sub_label").formulas![0]!)).toEqual({ kind: "value", value: "type I" });
    expect(resultOf(column("to_lu").formulas![0]!)).toEqual({ kind: "sameAs", name: "lu_t2" });
    expect(resultOf(column("previous_label").formulas![0]!)).toMatchObject({ kind: "expression", text: expect.stringContaining("concat(") });
  });

  it("save the others as they are written when one changes", () => {
    const cases = [f({ value: "A", when: "x = 1" }), f({ expression: "parent()/lu_t2", sameAs: "lu_t2", when: "y = 2" }), f({ value: "C" })];
    expect(withCondition(cases, 0, { rows: { kind: "all", parts: [{ question: "x", test: "gte", value: 3 }] } })).toEqual([
      { value: "A", whenRows: { kind: "all", parts: [{ question: "x", test: "gte", value: 3 }] } },
      { expression: "parent()/lu_t2", when: "y = 2" },
      { value: "C" },
    ]);
    expect(withCondition(cases, 1, { text: "idm:blank(z)" })[1]).toEqual({ expression: "parent()/lu_t2", when: "idm:blank(z)" });
    expect(withCondition(cases, 0, null)[0]).toEqual({ value: "A" });
    expect(withResult(cases, 1, { kind: "value", value: "B" })[1]).toEqual({ value: "B", when: "y = 2" });
    expect(withResult(cases, 2, { kind: "sameAs", name: "from_lu" })[2]).toEqual({ sameAs: "from_lu" });
    expect(asNew(cases[1]!)).toEqual({ expression: "parent()/lu_t2", when: "y = 2" });
  });

  it("add a case before the one that always holds, which stays last; move, remove, but never the last one", () => {
    const cases = [f({ value: "A", when: "x = 1" }), f({ value: "C" })];
    expect(withCase(cases, { text: "x = 2" }, { kind: "value", value: "B" }).map((c) => c.value)).toEqual(["A", "B", "C"]);
    expect(withCase([cases[0]!], { text: "x = 2" }, { kind: "value", value: "B" }).map((c) => c.value)).toEqual(["A", "B"]);
    expect(withCase(cases, null, { kind: "value", value: "D" }).map((c) => c.value)).toEqual(["A", "C", "D"]);
    expect(moved(cases, 0, 1)!.map((c) => c.value)).toEqual(["C", "A"]);
    expect(moved(cases, 0, -1)).toBeNull();
    expect(removed(cases, 0)!.map((c) => c.value)).toEqual(["C"]);
    expect(removed([cases[0]!], 0)).toBeNull();
  });

  it("say which cases are never reached: after one that always holds", () => {
    expect(unreachable([f({ value: "A", when: "x = 1" }), f({ value: "B" }), f({ value: "C", when: "x = 2" })])).toEqual(new Set([2]));
    expect(unreachable(column("to_sub_label").formulas!)).toEqual(new Set());
  });

  it("offer for 'the same as' the answers of its kind: a choice of the same list", () => {
    const toLu = column("to_lu");
    const offered = sameAsCandidates(toLu, conditionQuestions(design, change.kind === "table" ? change : null, toLu.name)).map((q: DesignQuestion) => q.name);
    expect(offered).toContain("lu_t2");
    expect(offered).toContain("from_lu");
    expect(offered).not.toContain("to_lu");
    expect(offered).not.toContain("year_of_change");
  });
});
