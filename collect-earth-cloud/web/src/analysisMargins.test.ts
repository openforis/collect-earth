import { describe, expect, it } from "vitest";
import type { AnalysisAnswer, AnalysisModel } from "./api";
import { marginsOf, marginsSql } from "./analysisMargins";
import { cubeOf } from "./analysisView";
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
  tables: [{ name: "plot", labels: {}, keyColumn: null, columns: [col("id"), col("land_use", { type: "code", list: "lu", labels: { en: "Land use" } })] }],
  lists: { lu: [{ code: "F", labels: { en: "Forest" }, parent: null, level: 0 }] },
};
const data: AnalysisAnswer = { model, scope: "project", areas: null, tables: [] };
const t = translator("en");

describe("the margins of error", () => {
  it("asks for each answer's plots, area and variance by stratum, each plot standing for 1 without areas", () => {
    const sql = marginsSql(cubeOf(data, "plot", "en", t), "Land use", [["Land use", "!=", "No answer"]]);
    expect(sql).toContain(`SELECT CAST("Land use" AS VARCHAR) AS v, CAST(1.0 AS DOUBLE) AS ef FROM (`);
    expect(sql).toContain(`"Land use" IS DISTINCT FROM 'No answer'`);
    expect(sql).toContain("strata AS (SELECT ef, count(*) AS n FROM base WHERE ef IS NOT NULL GROUP BY ef)");
    expect(sql).toContain("/ (s.n - 1) ELSE 0 END) AS variance");
    // with areas: the area each plot stands for
    const withAreas = cubeOf({ ...data, areas: { source: "strata", unmatched: 0 } as AnalysisAnswer["areas"] }, "plot", "en", t);
    const areaName = withAreas.columns.find((c) => c.id === "expansion_factor")!.name;
    expect(marginsSql(withAreas, "Land use", [])).toContain(`CAST("${areaName}" AS DOUBLE) AS ef`);
  });

  it("gives the share and the area with their 95% margins, as the Uncertainty page does", () => {
    // one stratum of 100 plots standing for 10 ha each: 40 forest. p = 0.4, Var = 1000² · 0.4·0.6/99
    const variance = (1000 * 1000 * 0.4 * 0.6) / 99;
    const m = marginsOf([
      { value: "Other", plots: 60n, area: 600, variance, total: 1000, n: 100n, strata: 1n, no_area: 3n },
      { value: "Forest", plots: 40n, area: 400, variance, total: 1000, n: 100n, strata: 1n, no_area: 3n },
    ]);
    expect(m).toMatchObject({ plots: 100, strata: 1, noArea: 3 });
    const forest = m.rows[1];
    expect(forest).toMatchObject({ value: "Forest", plots: 40, area: 400 });
    expect(forest.share).toBeCloseTo(0.4, 10);
    expect(forest.areaCi).toBeCloseTo(1.96 * Math.sqrt(variance), 6);
    expect(forest.areaCi).toBeCloseTo(96.5, 0);
    expect(forest.shareCi).toBeCloseTo(0.0965, 3);
    expect(forest.relative).toBeCloseTo(0.2413, 3);
  });

  it("stands with no rows, and with an estimate of zero", () => {
    expect(marginsOf([])).toEqual({ rows: [], plots: 0, strata: 0, noArea: 0 });
    expect(marginsOf([{ value: null, plots: 0, area: 0, variance: 0, total: 0, n: 0, strata: 0, no_area: 0 }]).rows[0]).toMatchObject({ value: null, share: 0, shareCi: 0, relative: null });
  });
});
