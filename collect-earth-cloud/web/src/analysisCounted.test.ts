import { describe, expect, it } from "vitest";
import type { AnalysisAnswer, AnalysisModel } from "./api";
import { applyCounted, countedChoices, countedColumns, countedOf, hasCounted, measureSets, measuresFor, summaryOf, summarySql, withCounted } from "./analysisCounted";
import { questionOf, type Filter, type Question } from "./analysisQuestion";
import { cubeOf, defaultView } from "./analysisView";
import { translator } from "./i18n";

const col = (name: string, over: Partial<AnalysisModel["tables"][number]["columns"][number]> = {}) => ({
  name,
  key: `collect_text_${name}`,
  labels: {},
  type: "text" as const,
  list: null,
  calculated: false,
  multiple: false,
  fromPlotFile: false,
  keyAttr: false,
  parent: null,
  relevantIf: null,
  ...over,
});
const model: AnalysisModel = {
  languages: ["en"],
  tables: [{ name: "plot", labels: {}, keyColumn: null, columns: [col("land_use_category", { type: "code", list: "land_uses", labels: { en: "Land use" } })] }],
  lists: { land_uses: [{ code: "F", labels: { en: "Forest" }, parent: null, level: 0 }] },
};
const data = (over: Partial<AnalysisAnswer> = {}): AnalysisAnswer => ({ model, scope: "project", areas: { source: "region_areas.csv", unknownColumns: [], noStratum: { plots: 0, examples: [] }, plots: 2, unmatched: 0 }, tables: [], ...over });
const t = translator("en");
const cube = cubeOf(data(), "plot", "en", t);
const own = cubeOf(data({ scope: "own" }), "plot", "en", t);
const sets = measureSets(cube, t);

describe("what is counted", () => {
  it("is a coordinator's choice: a collector's own records say nothing of it", () => {
    expect(hasCounted(cube)).toBe(true);
    expect(countedColumns(cube)).toEqual(["Assessment", "Plot's answer", "Reference plot"]);
    expect(countedChoices(cube)).toEqual(["results", "checks", "reference", "all"]);
    expect(hasCounted(own)).toBe(false);
    expect(countedColumns(own)).toEqual([]);
    expect(countedOf(own, [])).toBe("all");
  });

  it("is read from the view's filters: the results, the checks, the reference plots, everything, or something else", () => {
    expect(countedOf(cube, [])).toBe("all");
    expect(countedOf(cube, [["Plot's answer", "==", "Yes"]])).toBe("results");
    // Perspective's panel writes a list of one value as "in"
    expect(countedOf(cube, [["Plot's answer", "in", ["Yes"]]])).toBe("results");
    expect(countedOf(cube, [["Assessment", "==", "Quality check"]])).toBe("checks");
    expect(countedOf(cube, [["Reference plot", "==", "Yes"]])).toBe("reference");
    // the other filters do not matter
    expect(countedOf(cube, [["Land use", "==", "Forest"], ["Plot's answer", "==", "Yes"]])).toBe("results");
    // what the page does not offer: said as such, and warned about
    expect(countedOf(cube, [["Plot's answer", "==", "No"]])).toBe("custom");
    expect(countedOf(cube, [["Assessment", "in", ["Quality check", "Correction"]]])).toBe("custom");
    expect(countedOf(cube, [["Plot's answer", "==", "Yes"], ["Reference plot", "==", "Yes"]])).toBe("custom");
  });

  it("changes only its own filters, and puts them first", () => {
    const filters: Filter[] = [["Land use", "==", "Forest"], ["Plot's answer", "==", "Yes"]];
    expect(withCounted(cube, filters, "checks")).toEqual([["Assessment", "==", "Quality check"], ["Land use", "==", "Forest"]]);
    expect(withCounted(cube, filters, "all")).toEqual([["Land use", "==", "Forest"]]);
    expect(withCounted(cube, [["Assessment", "==", "Quality check"], ["Reference plot", "==", "No"]], "results")).toEqual([["Plot's answer", "==", "Yes"]]);
    for (const c of countedChoices(cube)) expect(countedOf(cube, withCounted(cube, filters, c))).toBe(c);
  });
});

describe("the measures by what is counted", () => {
  it("are plots and areas for the results, assessments and no areas otherwise", () => {
    expect(sets.once.map((m) => m.label).slice(0, 4)).toEqual(["Number of plots", "Plots (% of the total)", "Plots (% of the group above)", "Total area"]);
    expect(sets.many.map((m) => m.label)).toEqual(["Number of assessments", "Assessments (% of the total)", "Assessments (% of the group above)"]);
    expect(sets.many.map((m) => m.id)).toEqual(["plots", "plotsPct", "plotsPctParent"]);
    expect(measuresFor(cube, sets, [["Plot's answer", "==", "Yes"]])).toBe(sets.once);
    expect(measuresFor(cube, sets, [])).toBe(sets.many);
    // a collector's own plots: nothing to tell apart
    const mine = measureSets(own, t);
    expect(mine.many).toBe(mine.once);
    expect(measuresFor(own, mine, [])).toBe(mine.once);
  });

  it("a view that leaves the results is renamed, loses its areas, and gets them back by name when it returns", () => {
    const start = defaultView(data(), cube, t);
    const q = questionOf(start, sets.once);
    expect(q.filters).toEqual([["Plot's answer", "==", "Yes"]]);
    const withArea: Question = { ...q, measures: ["plots", "area"] };
    const results = applyCounted(start, withArea, cube, sets);
    expect(results.columns).toEqual(["Number of plots", "Total area"]);

    const everything = applyCounted(results, { ...withArea, filters: withCounted(cube, withArea.filters, "all") }, cube, sets);
    expect(everything.columns).toEqual(["Number of assessments"]);
    expect(Object.keys(everything.expressions ?? {})).toEqual(["Number of assessments"]);
    expect(everything.filter).toEqual([]);
    // the bar reads it back as the same measure
    const read = questionOf(everything, measuresFor(cube, sets, everything.filter ?? []));
    expect(read.measures).toEqual(["plots"]);
    expect(read.extra).toEqual([]);

    const back = applyCounted(everything, { ...read, filters: withCounted(cube, read.filters, "results") }, cube, sets);
    expect(back.columns).toEqual(["Number of plots"]);
    expect(Object.keys(back.expressions ?? {})).toEqual(["Number of plots"]);
  });

  it("only areas asked among the checks: the count takes their place", () => {
    const start = defaultView(data(), cube, t);
    const q: Question = { ...questionOf(start, sets.once), measures: ["area"], filters: withCounted(cube, [], "checks") };
    expect(applyCounted(start, q, cube, sets).columns).toEqual(["Number of assessments"]);
  });
});

describe("the summary of the project's records", () => {
  it("counts plots, answers, checks, reference plots and corrections over the plot table", () => {
    expect(summarySql(true)).toContain('count(DISTINCT "_plot") FILTER (WHERE _reference) AS reference_plots');
    expect(summarySql(false)).toContain("0 AS reference_plots");
    // DuckDB gives big integers
    expect(summaryOf({ plots: 415n, answers: 363n, checks: 242n, reference_plots: 30n, corrected: 0n, records: 617n })).toEqual({ plots: 415, answers: 363, checks: 242, referencePlots: 30, corrected: 0, records: 617 });
    expect(summaryOf(undefined)).toBeNull();
  });
});
