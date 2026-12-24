import { describe, expect, it } from "vitest";
import type { AnalysisAnswer, AnalysisModel } from "./api";
import { measuresOf, questionOf } from "./analysisQuestion";
import { codesCsv, cubeOf, defaultView, fitToCube, isVariant, labelIn, niceStep, numberRangeQueries, parseSavedViews, pivotCsv, rangeSql, rangesOfRow, readCsvSql, tableChoices, translateView, withSavedView, type Cube } from "./analysisView";
import { recordsCsv } from "./csv";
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
  languages: ["en", "es"],
  tables: [
    {
      name: "plot",
      labels: {},
      keyColumn: null,
      columns: [
        col("id", { labels: { en: "Plot id" } }),
        col("province", { fromPlotFile: true }),
        col("land_use_category", { type: "code", list: "land_uses", labels: { en: "Land use", es: "Uso de la tierra" } }),
        col("land_use_subdivision", { type: "code", list: "land_uses", labels: { en: "Land use" } }),
        col("tree_percentage", { type: "integer", labels: { en: "Trees (%)", es: "Árboles (%)" } }),
        col("confident", { type: "boolean", labels: { en: "Confident?" } }),
        col("planted", { type: "integer", labels: { en: "Year planted" } }),
      ],
    },
    {
      name: "land_cover",
      labels: { en: "Land cover", es: "Cobertura" },
      keyColumn: "element",
      columns: [col("element", { type: "code", list: "elements", labels: { en: "Element" } }), col("percentage", { type: "integer", labels: { en: "Percentage" } })],
    },
  ],
  lists: {
    land_uses: [
      { code: "F", labels: { en: "Forest", es: "Bosque" }, parent: null, level: 0 },
      { code: "broadleaf", labels: { en: "Broadleaf, \"dense\"" }, parent: "F", level: 1 },
      { code: "C", labels: { en: "Cropland" }, parent: null, level: 0 },
    ],
    elements: [{ code: "trees", labels: { en: "Trees" }, parent: null, level: 0 }],
    empty: [],
  },
};
const data = (over: Partial<AnalysisAnswer> = {}): AnalysisAnswer => ({ model, scope: "project", areas: { source: "region_areas.csv", unknownColumns: [], noStratum: { plots: 0, examples: [] }, plots: 3, unmatched: 0 }, tables: [], ...over });
const en = translator("en");
const es = translator("es");

describe("labels", () => {
  it("takes the language's, else the survey's default language's, else the name", () => {
    expect(labelIn({ en: "Forest", es: "Bosque" }, "es", model, "F")).toBe("Bosque");
    expect(labelIn({ en: "Forest" }, "fr", model, "F")).toBe("Forest");
    expect(labelIn({}, "fr", model, "F")).toBe("F");
    expect(labelIn({ "": " Plain " }, "en", model, "x")).toBe("Plain");
  });
});

describe("the code tables", () => {
  it("give each item its label and the labels of the levels above it", () => {
    const { csv, columns } = codesCsv(model, "es");
    expect(columns.map(([n]) => n)).toEqual(["list", "code", "label", "level_0"]);
    const lines = csv.trim().split("\n");
    expect(lines).toContain("land_uses,F,Bosque,Bosque");
    // no Spanish label: the survey's default language; the level above in Spanish
    expect(lines).toContain('land_uses,broadleaf,"Broadleaf, ""dense""",Bosque');
    expect(lines).toContain("elements,trees,Trees,Trees");
  });
});

describe("the cube of a table", () => {
  it("names the plot's columns by their labels, each code with its label, its code and its level above", () => {
    const cube = cubeOf(data(), "plot", "en", en);
    expect(cube.columns.map((c) => c.name)).toEqual([
      "Plot",
      "Collector",
      "Round",
      "Assessment",
      "Plot's answer",
      "Reference plot",
      "Submitted",
      "Saved on",
      "Month saved",
      "Week saved",
      "Plot id",
      "province",
      "Land use",
      "Land use (code)",
      "Land use (level 1)",
      // the same label twice: the second one is told apart by its name
      "Land use (land_use_subdivision)",
      "Land use (code) (land_use_subdivision)",
      "Land use (level 1) (land_use_subdivision)",
      "Trees (%)",
      "Confident?",
      "Year planted",
      "Year planted (year)",
      "Area",
      "Plot weight",
    ]);
    expect(cube.sql).toContain(`LEFT JOIN _codes c0 ON c0.list = 'land_uses' AND c0.code = t."land_use_category"`);
    // an empty answer is "No answer", not null, in the rows, columns and legends
    expect(cube.sql).toContain(`COALESCE(c0.label, t."land_use_category", 'No answer') AS "Land use"`);
    expect(cube.sql).toContain(`COALESCE(t."land_use_category", 'No answer') AS "Land use (code)"`);
    expect(cube.sql).toContain(`COALESCE(c0.level_0, 'No answer') AS "Land use (level 1)"`);
    expect(cube.columns.find((c) => c.name === "Land use")).toMatchObject({ list: "land_uses", source: "land_use_category", values: { F: "Forest", "": "No answer" } });
    expect(cube.sql).toContain(`CASE t._assessment WHEN 'main' THEN 'First assessment'`);
    expect(cube.sql.endsWith("FROM plot t LEFT JOIN _codes c0 ON c0.list = 'land_uses' AND c0.code = t.\"land_use_category\" LEFT JOIN _codes c1 ON c1.list = 'land_uses' AND c1.code = t.\"land_use_subdivision\"")).toBe(true);
  });

  it("says yes and no in words, and which fields follow time", () => {
    const cube = cubeOf(data(), "plot", "es", es);
    const confident = cube.columns.find((c) => c.id === "confident")!;
    expect(confident).toMatchObject({ kind: "text", values: { true: "Sí", false: "No", "": "Sin respuesta" } });
    expect(cube.sql).toContain(`CASE t."confident" WHEN TRUE THEN 'Sí' WHEN FALSE THEN 'No' ELSE 'Sin respuesta' END AS "Confident?"`);
    const time = cube.columns.filter((c) => c.time).map((c) => c.id);
    expect(time).toEqual(["_saved_on", "_saved_month", "_saved_week", "planted", "planted#year"]);
  });

  it("gives a collector no round and no assessment, and leaves the area out without an areas file", () => {
    const names = cubeOf(data({ scope: "own", areas: null }), "plot", "en", en).columns.map((c) => c.name);
    expect(names).not.toContain("Round");
    expect(names).not.toContain("Assessment");
    expect(names).not.toContain("Area");
  });

  it("puts each nested entity beside the answers of its plot", () => {
    const cube = cubeOf(data(), "land_cover", "es", es);
    expect(cube.columns.slice(0, 4).map((c) => c.name)).toEqual(["Element", "Element (código)", "Percentage", "Parcela"]);
    expect(cube.columns.find((c) => c.id === "plot.land_use_category")?.name).toBe("Uso de la tierra");
    expect(cube.columns.some((c) => c.id === "expansion_factor")).toBe(false);
    expect(cube.sql).toContain(`FROM "land_cover" t JOIN plot p ON p._record = t._record`);
  });

  it("lists the tables by their labels", () => {
    expect(tableChoices(model, "es", es)).toEqual([
      { name: "plot", label: "Parcelas" },
      { name: "land_cover", label: "Cobertura" },
    ]);
  });
});

describe("the default view", () => {
  it("adds up the area by land use as horizontal bars, largest first, first assessments only for coordinators", () => {
    const cube = cubeOf(data(), "plot", "en", en);
    expect(defaultView(data(), cube, en)).toMatchObject({
      plugin: "X Bar",
      settings: false,
      group_by: ["Land use"],
      // each bar in its land use's colour (analysisQuestion.ts, colouredByRows)
      split_by: ["Land use"],
      columns: ["Total area"],
      expressions: { "Total area": '"Area"' },
      aggregates: { "Total area": "sum" },
      filter: [["Plot's answer", "==", "Yes"]],
      sort: [["Total area", "desc"]],
    });
  });

  it("for a collector: their plots, without a filter; for an entity: rows by its key", () => {
    const own = data({ scope: "own", areas: null });
    expect(defaultView(own, cubeOf(own, "plot", "en", en), en)).toMatchObject({ columns: ["Number of plots"], filter: [] });
    expect(defaultView(data(), cubeOf(data(), "land_cover", "en", en), en)).toMatchObject({ group_by: ["Element"], columns: ["Number of rows", "Number of plots"] });
  });
});

describe("saved views", () => {
  it("are translated to another language, the person's own expressions kept", () => {
    const from = cubeOf(data(), "plot", "en", en);
    const to = cubeOf(data(), "plot", "es", es);
    const config = {
      plugin: "Y Bar",
      group_by: ["Land use"],
      split_by: ["Collector"],
      columns: ["Area", null, "share"],
      aggregates: { Area: "sum" },
      filter: [["Assessment", "==", "First assessment"], ["Land use", "in", ["Forest", "Mine"]], ["Collector", "==", "Forest"]] as [string, string, unknown][],
      sort: [["Trees (%)", "desc"]] as [string, string][],
      expressions: { share: '"Trees (%)" / 100 + "unknown"' },
      columns_config: { Area: { fixed: 0 } },
    };
    expect(translateView(config, from, to)).toEqual({
      plugin: "Y Bar",
      group_by: ["Uso de la tierra"],
      split_by: ["Recolector"],
      columns: ["Área", null, "share"],
      aggregates: { Área: "sum" },
      // the labels of the values too; the person's own values are kept
      filter: [["Evaluación", "==", "Primera evaluación"], ["Uso de la tierra", "in", ["Bosque", "Mine"]], ["Recolector", "==", "Forest"]],
      sort: [["Árboles (%)", "desc"]],
      expressions: { share: '"Árboles (%)" / 100 + "unknown"' },
      columns_config: { Área: { fixed: 0 } },
    });
  });

  it("keep their measures in another language, and names with quotes in the expressions", () => {
    const from = cubeOf(data(), "plot", "en", en);
    const to = cubeOf(data(), "plot", "es", es);
    const config = defaultView(data(), from, en);
    const before = questionOf(config, measuresOf(from, en));
    const translated = translateView(config, from, to, [{ from: measuresOf(from, en), to: measuresOf(to, es) }]);
    expect(questionOf(translated, measuresOf(to, es))).toMatchObject({ measures: before.measures, extra: [] });
    expect(before.measures.length).toBeGreaterThan(0);
    const quoted = (name: string): Cube => ({ table: "plot", sql: "", columns: [{ id: "h", name, sql: "", kind: "number", group: "survey" }] });
    expect(translateView({ expressions: { x: '"Height \\"measured\\"" * 2' } }, quoted('Height "measured"'), quoted('Hauteur "mesurée"')).expressions).toEqual({ x: '"Hauteur \\"mesurée\\"" * 2' });
  });

  it("are read from storage leniently and replaced by name", () => {
    expect(parseSavedViews(null)).toEqual([]);
    expect(parseSavedViews("not json")).toEqual([]);
    expect(parseSavedViews(JSON.stringify([{ name: "A", table: "plot", language: "en", config: {} }, { name: "", table: "plot" }, 3]))).toHaveLength(1);
    const a = { name: "B", table: "plot", language: "en", config: { plugin: "Datagrid" } };
    const views = withSavedView(withSavedView([], a), { ...a, config: { plugin: "Y Bar" } });
    expect(views).toEqual([{ ...a, config: { plugin: "Y Bar" } }]);
    expect(withSavedView(views, { ...a, name: "A" }).map((v) => v.name)).toEqual(["A", "B"]);
  });
});

it("reads a table's CSV with the types the server states", () => {
  expect(readCsvSql("land_cover", "land_cover.csv", [["_record", "VARCHAR"], ["it's", "BIGINT"]])).toBe(
    `CREATE OR REPLACE TABLE "land_cover" AS SELECT * FROM read_csv('land_cover.csv', header = true, auto_detect = false, delim = ',', quote = '"', escape = '"', ignore_errors = true, columns = {'_record': 'VARCHAR', 'it''s': 'BIGINT'})`,
  );
});

it("fits a view saved when yes/no questions were true and false to the words they are now", () => {
  const cube = cubeOf(data(), "plot", "en", en);
  expect(fitToCube({ filter: [["Confident?", "==", true], ["Confident?", "in", [false, "Yes"]], ["Land use", "==", true]] }, cube).filter).toEqual([
    ["Confident?", "==", "Yes"],
    ["Confident?", "in", ["No", "Yes"]],
    ["Land use", "==", true],
  ]);
});

it("fits a view to the table it opens on: a collector's has no assessment, a coordinator's shared view filters on it", () => {
  const own = cubeOf(data({ scope: "own" }), "plot", "en", en);
  expect(
    fitToCube(
      {
        group_by: ["Land use", "Round"],
        split_by: ["Assessment"],
        columns: ["Number of plots", "gone", null],
        expressions: { "Number of plots": "integer(1)", gone: '"Round" * 2', keep: '"Trees (%)" + 1' },
        aggregates: { "Number of plots": "sum", gone: "sum" },
        filter: [["Assessment", "==", "First assessment"], ["Land use", "==", "Forest"]],
        sort: [["Round", "asc"]],
      },
      own,
    ),
  ).toEqual({
    group_by: ["Land use"],
    split_by: [],
    columns: ["Number of plots", null],
    expressions: { "Number of plots": "integer(1)", keep: '"Trees (%)" + 1' },
    aggregates: { "Number of plots": "sum" },
    filter: [["Land use", "==", "Forest"]],
    sort: [],
  });
});

describe("the analysis downloads escape formulas", () => {
  it("prefixes a drill-through cell a spreadsheet would run", () => {
    const rows = [{ Plot: '=HYPERLINK("http://x")', Area: 1.5, Done: true }, { Plot: "p2", Area: null }];
    expect(recordsCsv(["Plot", "Area", "Done"], rows, "es")).toBe(`Plot;Area;Done\r\n"'=HYPERLINK(""http://x"")";1,5;true\r\np2;;\r\n`);
  });

  it("writes the pivot from its columns: the group by first, dates as days, formulas prefixed", () => {
    const columns = { __ROW_PATH__: [[], ["=cmd()"], ["Forest"]], "2026|Count": [3, 1, 2], Saved: [null, Date.UTC(2026, 0, 2), Date.UTC(2026, 0, 3)] };
    const schema = { "Land use": "string", Count: "integer", Saved: "date" };
    expect(pivotCsv(columns, schema, ["Land use"], "en")).toBe("Land use,2026|Count,Saved\r\n,3,\r\n'=cmd(),1,2026-01-02\r\nForest,2,2026-01-03\r\n");
  });
});

describe("the cube kept as a table", () => {
  it("is read by the queries written over the cube's own query, and only by those", async () => {
    const { CUBE_TABLE, overCubeTable } = await import("./analysisView");
    const cubeSql = 'SELECT t._plot AS "Plot" FROM plot t LEFT JOIN _codes c0 ON c0.code = t.x';
    const query = `SELECT count(*) AS n FROM (${cubeSql}) AS cube WHERE "Plot" IN (SELECT "Plot" FROM (${cubeSql}) AS v)`;
    expect(overCubeTable(query, cubeSql)).toBe(`SELECT count(*) AS n FROM ${CUBE_TABLE} AS cube WHERE "Plot" IN (SELECT "Plot" FROM ${CUBE_TABLE} AS v)`);
    // no cube kept yet, or a query over another cube: as written
    expect(overCubeTable(query, null)).toBe(query);
    expect(overCubeTable(query, "SELECT 1")).toBe(query);
  });
});

describe("numbers in ranges, dates by year and month", () => {
  const numbers: AnalysisModel = {
    languages: ["en"],
    tables: [
      {
        name: "plot",
        labels: {},
        keyColumn: null,
        columns: [
          { name: "id", key: "collect_text_id", labels: {}, type: "text", list: null, calculated: false, multiple: false, fromPlotFile: false, keyAttr: true, parent: null, relevantIf: null },
          { name: "trees", key: "collect_integer_trees", labels: { en: "Trees (%)" }, type: "integer", list: null, calculated: false, multiple: false, fromPlotFile: false, keyAttr: false, parent: null, relevantIf: null },
          { name: "slope", key: "collect_real_slope", labels: { en: "Slope" }, type: "real", list: null, calculated: false, multiple: false, fromPlotFile: false, keyAttr: false, parent: null, relevantIf: null },
          { name: "visited", key: "collect_date_visited", labels: { en: "Visited" }, type: "date", list: null, calculated: false, multiple: false, fromPlotFile: false, keyAttr: false, parent: null, relevantIf: null },
        ],
      },
    ],
    lists: {},
  };
  const t = translator("en");

  it("finds a round step for about six ranges", () => {
    expect(niceStep(0, 100, true)).toBe(20);
    expect(niceStep(260, 480, true)).toBe(50);
    expect(niceStep(0, 3, true)).toBe(1);
    expect(niceStep(0, 1, false)).toBe(0.2);
    expect(niceStep(0, 0.05, false)).toBe(0.01);
    expect(niceStep(5, 5, true)).toBeNull();
    expect(niceStep(Number.NaN, 5, true)).toBeNull();
  });

  it("asks each table for the smallest and largest value of its numbers", () => {
    const queries = numberRangeQueries(numbers);
    expect(queries).toEqual([{ sql: `SELECT min("trees") AS a0, max("trees") AS b0, min("slope") AS a1, max("slope") AS b1 FROM "plot"`, keys: ["plot.trees", "plot.slope"] }]);
    expect(rangesOfRow(queries[0].keys, { a0: 0n, b0: 100n, a1: null, b1: null })).toEqual({ "plot.trees": { min: 0, max: 100 } });
    expect(rangesOfRow(queries[0].keys, undefined)).toEqual({});
  });

  it("writes a range in words, padded so the ranges sort as their numbers", () => {
    expect(rangeSql("t.x", 20, 100, "'No answer'")).toBe(
      `CASE WHEN t.x IS NULL THEN 'No answer' ELSE lpad(CAST(CAST(floor(t.x / 20) * 20 AS BIGINT) AS VARCHAR), 3, ' ') || ' – ' || CAST(CAST(floor(t.x / 20) * 20 + 20 AS BIGINT) AS VARCHAR) END`,
    );
    expect(rangeSql("t.x", 0.2, 1, "'-'")).toContain(`lpad(printf('%.1f', CAST(floor(t.x / 0.2) * 0.2 AS DOUBLE)), 3, ' ')`);
  });

  it("adds them to the cube: a number's ranges when its values are known, a date's year and month", () => {
    const data: AnalysisAnswer = { model: numbers, scope: "project", areas: null, tables: [] };
    const plain = cubeOf(data, "plot", "en", t);
    expect(plain.columns.some((c) => c.id.endsWith("#range"))).toBe(false);
    const cube = cubeOf(data, "plot", "en", t, { "plot.trees": { min: 0, max: 100 }, "plot.slope": { min: 3, max: 3 } });
    const byId = new Map(cube.columns.map((c) => [c.id, c]));
    expect(byId.get("trees#range")).toMatchObject({ name: "Trees (%) (ranges)", kind: "text", source: "trees" });
    // every slope is the same: nothing to cut
    expect(byId.has("slope#range")).toBe(false);
    expect(byId.get("visited#year")).toMatchObject({ name: "Visited (year)", kind: "text", time: true });
    expect(byId.get("visited#month")).toMatchObject({ name: "Visited (month)", kind: "text", time: true });
    expect(isVariant(byId.get("trees#range")!)).toBe(true);
    expect(isVariant(byId.get("trees")!)).toBe(false);
  });
});
