import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { surveyDesign } from "../../../src/survey/design";
import type { DesignList, DesignQuestion } from "../api";
import { translator } from "../i18n";
import { proposalWords, questionLines } from "./questionsView";
import { words } from "./surveyDesignView";

const basic = surveyDesign(readFileSync(new URL("../../../templates/collect_earth.idm.xml", import.meta.url)));
const w = words(basic, "en", translator("en"));

const list: DesignList = { id: 900, name: "burn_classes", label: { en: "Burn classes" }, items: [{ id: 901, code: "LOW", label: { en: "Low" }, help: {}, items: [], usedBy: [] }, { id: 902, code: "HIGH", label: { en: "High" }, help: {}, items: [], usedBy: [] }] as unknown as DesignList["items"], external: false, usedBy: ["burn"] };
const question = (q: Partial<DesignQuestion>): DesignQuestion => ({
  kind: "question", id: 1000, name: "burnt", type: "yesNo", label: { en: "Burnt?" }, help: {}, list: null, parentQuestion: null, layout: null,
  required: "never", shownWhen: null, rules: [], key: false, fromPlotFile: false, hidden: false, formulas: null, uses: [], notExported: false, fixed: false, ...q,
});

describe("the assistant's new attributes in words", () => {
  it("says each one's list (new or the survey's), required, when it is relevant (naming the new ones), checks and help", () => {
    const burnt = question({ required: "always", help: { en: "Look for black patches." } });
    const burn = question({
      id: 1001, name: "burn", type: "choice", label: { en: "Burn severity" }, list: "burn_classes",
      shownWhen: { kind: "all", parts: [{ question: "burnt", test: "is", value: true }] },
    });
    const year = question({
      id: 1002, name: "burn_year", type: "integer", label: { en: "Year of the fire" },
      rules: [{ kind: "range", flag: "error", message: {}, when: null, min: { bound: { number: 2000 }, inclusive: true }, max: { bound: { number: 2024 }, inclusive: true } }] as DesignQuestion["rules"],
    });
    const pw = proposalWords(w, { questions: [burnt, burn, year], lists: [list] });
    expect(questionLines(pw, burnt, new Set(["burn_classes"]))).toEqual(["Required", "Help text: Look for black patches."]);
    const lines = questionLines(pw, burn, new Set(["burn_classes"]));
    expect(lines[0]).toBe("A new code list: Low (LOW), High (HIGH)");
    expect(lines[1]).toMatch(/^Relevant when Burnt\? is yes/i);
    // The survey's own list: named, not listed
    expect(questionLines(pw, burn, new Set())[0]).toBe("Its code list: Burn classes");
    expect(questionLines(pw, year, new Set())[0]).toMatch(/2000/);
    expect(questionLines(pw, year, new Set())[0]).toMatch(/2024/);
  });

  it("says a new list's answers under answers, and that a sub-list offers those under the other's answer", () => {
    const nested: DesignList = { ...list, name: "lu_now", items: [
      { id: 1, code: "F", label: { en: "Forest" }, help: {}, usedBy: [], items: [{ id: 2, code: "FN", label: { en: "Natural" }, help: {}, usedBy: [], items: [] }] },
      { id: 3, code: "C", label: { en: "Cropland" }, help: {}, usedBy: [], items: [] },
    ] as unknown as DesignList["items"] };
    const lu = question({ name: "lu", type: "choice", label: { en: "Land use" }, list: "lu_now" });
    const sub = question({ id: 1001, name: "lu_sub", type: "choice", label: { en: "Subdivision" }, list: "lu_now", parentQuestion: "lu" });
    const pw = proposalWords(w, { questions: [lu, sub], lists: [nested] });
    expect(questionLines(pw, lu, new Set(["lu_now"]))[0]).toBe("A new code list: Forest (F) [Natural (FN)], Cropland (C)");
    expect(questionLines(pw, sub, new Set(["lu_now"]))[0]).toBe("Its answers: those under the answer to “Land use”");
  });
});
