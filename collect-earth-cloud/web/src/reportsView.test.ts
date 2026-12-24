import { describe, expect, it } from "vitest";
import type { AnalysisAnswer, AnalysisColumn, AnalysisModel, ReportDraft } from "./api";
import { configIn } from "./analysisDraw";
import { measureSets } from "./analysisCounted";
import { cubeOf, fitToCube, type ViewConfig } from "./analysisView";
import { translator } from "./i18n";
import { outlineOfDraft, readyOutline, readySections, pictureHeight, reportQuestions, shownRecords } from "./reportsView";

const col = (name: string, over: Partial<AnalysisColumn> = {}): AnalysisColumn => ({ name, key: name, labels: {}, type: "text", list: null, calculated: false, multiple: false, fromPlotFile: false, keyAttr: false, parent: null, relevantIf: null, ...over });
const item = (code: string, en: string, es: string) => ({ code, labels: { en, es }, parent: null, level: 0 });
const model: AnalysisModel = {
  languages: ["en", "es"],
  tables: [
    {
      name: "plot",
      labels: {},
      keyColumn: null,
      columns: [
        col("id", { keyAttr: true }),
        col("operator"),
        col("province", { fromPlotFile: true, labels: { en: "Province", es: "Provincia" } }),
        col("land_use", { type: "code", list: "land_uses", labels: { en: "Land use", es: "Uso de la tierra" } }),
        col("land_use_before", { type: "code", list: "land_uses", labels: { en: "Land use before", es: "Uso anterior" } }),
        col("comment"),
        col("trees", { type: "integer", labels: { en: "Trees" } }),
      ],
    },
    { name: "cover", labels: { en: "Cover" }, keyColumn: "element", columns: [col("element", { type: "code", list: "land_uses", labels: { en: "Element" } })] },
  ],
  lists: { land_uses: [item("F", "Forest", "Bosque"), item("C", "Cropland", "Cultivos"), item("G", "Grassland", "Pastizal"), item("S", "Settlement", "Asentamiento")] },
};
const data: Pick<AnalysisAnswer, "model" | "scope" | "areas"> = { model, scope: "project", areas: null };
const [en, es] = [translator("en"), translator("es")];

const view = (over: Partial<ReportDraft["sections"][number]["view"]> = {}): ReportDraft["sections"][number]["view"] => ({ title: "Forest by province", why: "", rows: ["province"], columns: [], measures: ["plots"], chart: "hbars", filters: [{ column: "land_use", op: "is", codes: ["F"] }], order: "largest", ...over });

describe("the questions a report can be about", () => {
  it("are those the server knows of: no key, no person, no free text but the plot file's", () => {
    expect(reportQuestions(model, "es")).toEqual([
      { name: "province", label: "Provincia" },
      { name: "land_use", label: "Uso de la tierra" },
      { name: "land_use_before", label: "Uso anterior" },
      { name: "trees", label: "Trees" },
    ]);
  });
});

describe("an outline without the AI assistant", () => {
  it("has every ready-made view of the plots, those of the topic ticked", () => {
    const change = readyOutline(data, "change", "How the land changed", "en", en);
    expect(change.ticked).toEqual(["change:land_use_before:land_use"]);
    expect(readyOutline(data, "work", "Work", "en", en).ticked).toEqual(["byCollector", "perWeek"]);
    const results = readyOutline(data, "results", "Results", "en", en);
    expect(results.ticked).toContain("default");
    expect(results.ticked).not.toContain("perWeek");
    expect(results.sections.map((s) => s.id)).toEqual(change.sections.map((s) => s.id));
  });

  it("has the changes listed in a table of their own, ticked for a report on change only", () => {
    const changes = { name: "change", labels: { en: "Change" }, keyColumn: "n", columns: [col("n", { type: "integer", keyAttr: true }), col("yr", { type: "code", list: "years", labels: { en: "Year of change" } })] };
    const withChanges = { ...data, model: { ...model, tables: [...model.tables, changes], lists: { ...model.lists, years: [item("2024", "2024", "2024"), item("2010", "2010", "2010")] } } };
    const change = readyOutline(withChanges, "change", "x", "en", en);
    expect(change.ticked).toEqual(["change:land_use_before:land_use", "change/year:yr"]);
    expect(change.sections.find((s) => s.id === "change/year:yr")?.table).toBe("change");
    expect(readyOutline(withChanges, "results", "x", "en", en).ticked).not.toContain("change/year:yr");
  });

  it("ticks the first view when the survey has none of the topic", () => {
    const [plot, cover] = model.tables;
    const plain = { ...data, model: { ...model, tables: [{ ...plot, columns: plot.columns.filter((c) => c.name !== "land_use_before") }, cover] } };
    expect(readyOutline(plain, "change", "x", "en", en).ticked).toEqual(["default"]);
  });
});

describe("the AI assistant's outline", () => {
  it("has its sections as views of their own tables, each plot counted once; one naming a field not in the survey is left out", () => {
    const outline = outlineOfDraft(
      { title: "Forests", text: "Hello", sections: [{ table: "plot", text: "Where the forest is.", view: view() }, { table: "plot", text: "", view: view({ rows: ["gone"] }) }, { table: "gone", text: "", view: view() }, { table: "cover", text: "", view: view({ title: "Cover", rows: ["element"], measures: ["rows"], filters: [] }) }] },
      data,
      "en",
      en,
    );
    expect(outline).toMatchObject({ title: "Forests", text: "Hello", ticked: ["ai-0", "ai-3"] });
    expect(outline.sections.map((s) => [s.title, s.text, s.table, s.language])).toEqual([["Forest by province", "Where the forest is.", "plot", "en"], ["Cover", "", "cover", "en"]]);
    const config = outline.sections[0].config as ViewConfig;
    expect(config).toMatchObject({ plugin: "X Bar", group_by: ["Province"] });
    expect(config.filter).toContainEqual(["Land use", "in", ["Forest"]]);
    // the results: each plot by its answer
    expect(config.filter).toHaveLength(2);
    expect(config).not.toHaveProperty("table");
  });
});

describe("a section saved in one language", () => {
  it("is the same view in another", () => {
    const [saved] = readySections(data, "plot", "en", en);
    const cube = cubeOf(data, "plot", "es", es);
    const to = { language: "es", cube, sets: measureSets(cube, es) };
    const config = fitToCube(configIn(data, { ...saved, config: saved.config as ViewConfig }, to, {}), cube);
    expect(config.group_by).toEqual(["Uso de la tierra"]);
    expect(config).toMatchObject({ filter: readySections(data, "plot", "es", es)[0].config.filter, columns: readySections(data, "plot", "es", es)[0].config.columns });
  });
});

describe("the records a section has something to show for", () => {
  const cube = cubeOf(data, "plot", "en", en);
  it("answer its questions, and the number it averages", () => {
    const q = { rows: ["Land use"], columns: ["Province"], filters: [] };
    expect(shownRecords(cube, { ...q, measures: ["plots"] }, "No answer")).toEqual([["Land use", "!=", "No answer"], ["Province", "!=", "No answer"]]);
    expect(shownRecords(cube, { ...q, columns: [], filters: [["Land use", "==", "Forest"]], measures: ["avg:trees"] }, "No answer")).toEqual([["Land use", "==", "Forest"], ["Land use", "!=", "No answer"], ["Trees", "is not null", null]]);
    // two figures: the other may have something to show; a number in the rows is no word to compare
    expect(shownRecords(cube, { ...q, rows: ["Trees"], columns: [], measures: ["avg:trees", "plots"] }, "No answer")).toEqual([]);
  });
});

describe("the height of a chart's picture", () => {
  it("has a line for each category, from the usual height to a limit", () => {
    expect([0, 12, 30, 50, 400].map(pictureHeight)).toEqual([440, 440, 830, 1270, 1270]);
  });
});
