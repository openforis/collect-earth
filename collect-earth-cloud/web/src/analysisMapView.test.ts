import { describe, expect, it } from "vitest";
import type { AnalysisAnswer, AnalysisModel } from "./api";
import {
  cellAnswers,
  changeYears,
  classOf,
  defaultMapColour,
  geojsonOf,
  gridCells,
  inRegion,
  regionCells,
  regionsOfGeojson,
  kmlColour,
  kmlOf,
  landUseAt,
  mapChange,
  mapColourFields,
  mapFields,
  mapRowsSql,
  mapValue,
  numberClasses,
  placeOfPixel,
  rampColours,
  withPlots,
  worldPixel,
  yearOf,
} from "./analysisMapView";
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
const lu = (code: string, en: string) => ({ code, labels: { en }, parent: null, level: 0 });

const model: AnalysisModel = {
  languages: ["en"],
  tables: [
    {
      name: "plot",
      labels: {},
      keyColumn: null,
      columns: [
        col("id"),
        col("province", { fromPlotFile: true }),
        col("land_use_category", { type: "code", list: "land_uses", labels: { en: "Land use" } }),
        col("previous_land_use", { type: "code", list: "land_uses", labels: { en: "Land use before" } }),
        col("year_of_change", { type: "code", list: "years", labels: { en: "Year of change" } }),
        col("tree_percentage", { type: "integer", labels: { en: "Trees (%)" } }),
      ],
    },
  ],
  lists: { land_uses: [lu("F", "Forest"), lu("C", "Cropland"), lu("G", "Grassland")], years: [lu("2001", "2001"), lu("2002", "2002")] },
};
const data: AnalysisAnswer = { model, scope: "project", areas: null, tables: [] };
const cube = cubeOf(data, "plot", "en", translator("en"));

describe("the fields of the map", () => {
  it("colours by answers in words and by numbers, never by the plot's id or a date", () => {
    const names = mapColourFields(cube).map((c) => c.name);
    expect(names).toContain("Land use");
    expect(names).toContain("Trees (%)");
    expect(names).toContain("province");
    expect(names).toContain("Collector");
    expect(names).not.toContain("Plot");
    expect(mapColourFields(cube).every((c) => !c.time && c.kind !== "date")).toBe(true);
  });

  it("starts with the view's first row field, else the survey's main question", () => {
    expect(defaultMapColour(model, cube, { rows: ["province"], columns: [] })).toBe("province");
    expect(defaultMapColour(model, cube, { rows: [], columns: ["Land use before"] })).toBe("Land use before");
    expect(defaultMapColour(model, cube, { rows: [], columns: [] })).toBe("Land use");
    // a field the map cannot be coloured by gives way to the next
    expect(defaultMapColour(model, cube, { rows: ["Plot"], columns: [] })).toBe("Land use");
  });

  it("knows the change: before, after and its year", () => {
    expect(mapChange(model, cube)).toEqual({ from: "Land use before", to: "Land use", year: "Year of change" });
    const noYear: AnalysisModel = { ...model, tables: [{ ...model.tables[0], columns: model.tables[0].columns.filter((c) => c.name !== "year_of_change") }] };
    expect(mapChange(noYear, cubeOf({ ...data, model: noYear }, "plot", "en", translator("en")))?.year).toBeNull();
    const noBefore: AnalysisModel = { ...model, tables: [{ ...model.tables[0], columns: model.tables[0].columns.filter((c) => c.name !== "previous_land_use") }] };
    expect(mapChange(noBefore, cubeOf({ ...data, model: noBefore }, "plot", "en", translator("en")))).toBeNull();
  });

  it("reads for each plot the colour, the change, the view's fields and the main question, each once", () => {
    const change = mapChange(model, cube);
    expect(mapFields(model, cube, { rows: ["province", "Land use"], columns: ["nowhere"] }, "Trees (%)", change)).toEqual(["Trees (%)", "Land use before", "Land use", "Year of change", "province"]);
    expect(mapFields(model, cube, { rows: [], columns: [] }, null, null)).toEqual(["Land use"]);
  });

  it("asks for each plot once with its values, under the view's filters", () => {
    const sql = mapRowsSql(cube, ["Land use", 'A "b"'], [["province", "==", "North"]]);
    expect(sql).toContain(`SELECT "Plot" AS plot, any_value("Land use") AS v0, any_value("A ""b""") AS v1 FROM (`);
    expect(sql).toContain(`"province" = 'North' AND "Plot" IS NOT NULL GROUP BY 1`);
    expect(mapRowsSql({ ...cube, columns: cube.columns.filter((c) => c.id !== "_plot") }, [], [])).toBeNull();
  });

  it("takes the database's values as numbers or text", () => {
    expect(mapValue(12n)).toBe(12);
    expect(mapValue(1.5)).toBe(1.5);
    expect(mapValue("Forest")).toBe("Forest");
    expect(mapValue(true)).toBe("true");
    expect(mapValue(null)).toBeNull();
    expect(mapValue("")).toBeNull();
    expect(mapValue(Number.NaN)).toBeNull();
  });
});

describe("numbers in classes", () => {
  it("puts as many values in each class, five at most, fewer when the values are few", () => {
    expect(numberClasses([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toEqual([2, 4, 6, 8, 10]);
    expect(numberClasses([0, 0, 0, 0, 50, 100])).toEqual([0, 50, 100]);
    expect(numberClasses([7, 7, 7])).toEqual([7]);
    expect(numberClasses([])).toEqual([]);
    expect(numberClasses([3, Number.NaN, 1], 2)).toEqual([1, 3]);
  });

  it("finds a value's class, and gives as many colours from light to dark", () => {
    const bounds = [2, 4, 6, 8, 10];
    expect([1, 2, 2.5, 10, 11].map((v) => classOf(v, bounds))).toEqual([0, 0, 1, 4, 4]);
    expect(rampColours(5)).toHaveLength(5);
    expect(rampColours(3)).toEqual([rampColours(5)[0], rampColours(5)[2], rampColours(5)[4]]);
    expect(rampColours(1)).toHaveLength(1);
    expect(rampColours(9)).toHaveLength(5);
  });
});

describe("the grid", () => {
  it("places the world in pixels and back", () => {
    expect(worldPixel(0, 0, 0)).toEqual([128, 128]);
    expect(worldPixel(0, -180, 1)[0]).toBe(0);
    const [x, y] = worldPixel(41.9, 12.5, 7);
    const [lat, lon] = placeOfPixel(x, y, 7);
    expect(lat).toBeCloseTo(41.9, 6);
    expect(lon).toBeCloseTo(12.5, 6);
    // beyond the map's poles: kept on it
    expect(Number.isFinite(worldPixel(90, 0, 3)[1])).toBe(true);
  });

  it("counts the plots of each cell by answer, and adds up their numbers", () => {
    const points = [
      { lat: 10.001, lon: 20.001, value: "Forest" },
      { lat: 10.002, lon: 20.002, value: "Forest" },
      { lat: 10.003, lon: 20.003, value: "Cropland" },
      { lat: 10.004, lon: 20.004, value: null },
      { lat: -30, lon: 100, value: "Forest" },
    ];
    const cells = gridCells(points, 4, 64);
    expect(cells).toHaveLength(2);
    const big = cells.find((c) => c.n === 4)!;
    expect(cellAnswers(big)).toEqual([
      ["Forest", 2],
      ["", 1],
      ["Cropland", 1],
    ]);
    // the cell holds its plots
    expect(big.south).toBeLessThan(10.001);
    expect(big.north).toBeGreaterThan(10.004);
    expect(big.west).toBeLessThan(20.001);
    expect(big.east).toBeGreaterThan(20.004);
    // zooming in splits the cells
    expect(gridCells(points, 18, 64).length).toBe(5);
    const numbers = gridCells([{ lat: 1, lon: 1, value: 10 }, { lat: 1, lon: 1, value: 30 }, { lat: 1, lon: 1, value: null }], 3, 64);
    expect(numbers[0]).toMatchObject({ n: 3, sum: 40, numbers: 2 });
  });
});

describe("the land use year by year", () => {
  it("reads a year in a number or a label", () => {
    expect(yearOf("2015")).toBe(2015);
    expect(yearOf(2003)).toBe(2003);
    expect(yearOf("Year 1998 (estimate)")).toBe(1998);
    expect(yearOf("No answer")).toBeNull();
    expect(yearOf("120150")).toBeNull();
    expect(yearOf(null)).toBeNull();
  });

  it("has the land use before until the year of the change, the one after from it", () => {
    const none = "No answer";
    expect(landUseAt("Forest", "Cropland", 2010, 2009, none)).toEqual({ value: "Forest", changed: false });
    expect(landUseAt("Forest", "Cropland", 2010, 2010, none)).toEqual({ value: "Cropland", changed: true });
    // a change whose year nobody said counts from the start; so does every change when no year is looked at
    expect(landUseAt("Forest", "Cropland", null, 2001, none)).toEqual({ value: "Cropland", changed: true });
    expect(landUseAt("Forest", "Cropland", 2010, null, none)).toEqual({ value: "Cropland", changed: true });
    // no change: the same land use, or one of the two not answered
    expect(landUseAt("Forest", "Forest", 2010, 2020, none)).toEqual({ value: "Forest", changed: false });
    expect(landUseAt(none, "Forest", null, 2020, none)).toEqual({ value: "Forest", changed: false });
    expect(landUseAt("Forest", null, null, 2020, none)).toEqual({ value: "Forest", changed: false });
    expect(landUseAt(null, none, null, 2020, none)).toEqual({ value: null, changed: false });
  });

  it("moves along every year from the first change to the last", () => {
    expect(changeYears([2003, null, 2001, 2003])).toEqual([2001, 2002, 2003]);
    expect(changeYears([null])).toEqual([]);
  });
});

describe("the plots chosen on the map", () => {
  it("are kept as a filter on the plot, replacing an earlier one", () => {
    expect(withPlots(cube, [["province", "==", "North"], ["Plot", "in", ["9"]]], ["1", "2"])).toEqual([
      ["province", "==", "North"],
      ["Plot", "in", ["1", "2"]],
    ]);
    expect(withPlots({ ...cube, columns: cube.columns.filter((c) => c.id !== "_plot") }, [], ["1"])).toBeNull();
  });
});

describe("the plots as a file for a GIS", () => {
  const features = [
    { plot: "1", name: "A-1", lat: 10.5, lon: 20.25, properties: { "Land use": "Forest", "Trees (%)": 80 }, colour: "#1b5e20" },
    { plot: "2", name: "2", lat: -1, lon: -2, properties: { "Land use": "Crops & <more>", "Trees (%)": null }, colour: "#f9a825" },
  ];

  it("as GeoJSON points, longitude first, with their answers", () => {
    const json = JSON.parse(geojsonOf(features));
    expect(json.type).toBe("FeatureCollection");
    expect(json.features[0]).toEqual({ type: "Feature", geometry: { type: "Point", coordinates: [20.25, 10.5] }, properties: { plot: "1", name: "A-1", "Land use": "Forest", "Trees (%)": 80 } });
    // the name is said only when it is not the plot's id
    expect(json.features[1].properties).toEqual({ plot: "2", "Land use": "Crops & <more>", "Trees (%)": null });
  });

  it("as KML, each point in its colour of the map, its texts escaped", () => {
    expect(kmlColour("#1B5e20")).toBe("ff205e1b");
    expect(kmlColour("red")).toBe("ffffffff");
    const kml = kmlOf("Plots <2026>", features);
    expect(kml).toContain("<name>Plots &lt;2026&gt;</name>");
    expect(kml).toContain('<Style id="c0"><IconStyle><color>ff205e1b</color>');
    expect(kml).toContain("<Placemark><name>A-1</name><styleUrl>#c0</styleUrl>");
    expect(kml).toContain('<Data name="Land use"><value>Crops &amp; &lt;more&gt;</value></Data>');
    expect(kml).toContain('<Data name="Trees (%)"><value></value></Data>');
    expect(kml).toContain("<coordinates>20.25,10.5,0</coordinates>");
    expect(kml).toContain("<styleUrl>#c1</styleUrl>");
  });
});

describe("regions from a boundaries file", () => {
  const square = (w: number, s: number, e: number, n: number) => [
    [w, s],
    [e, s],
    [e, n],
    [w, n],
    [w, s],
  ];
  const file = {
    type: "FeatureCollection",
    features: [
      { type: "Feature", properties: { NAME: "North", pop: 3 }, geometry: { type: "Polygon", coordinates: [square(0, 10, 10, 20), square(4, 14, 6, 16)] } },
      { type: "Feature", properties: { code: 7, label: "Islands" }, geometry: { type: "MultiPolygon", coordinates: [[square(20, 0, 22, 2)], [square(30, 0, 32, 2)]] } },
      { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [square(0, 0, 10, 10)] } },
      { type: "Feature", properties: { name: "A road" }, geometry: { type: "LineString", coordinates: [[0, 0], [1, 1]] } },
      null,
    ],
  };

  it("reads the polygons and multi-polygons with their names, and leaves the rest out", () => {
    const regions = regionsOfGeojson(file);
    expect(regions.map((r) => r.name)).toEqual(["North", "Islands", "#3"]);
    expect(regions[0].bbox).toEqual([0, 10, 10, 20]);
    expect(regions[1].polygons).toHaveLength(2);
    expect(regions[1].bbox).toEqual([20, 0, 32, 2]);
    // a lone feature, a lone geometry, and files with nothing to draw
    expect(regionsOfGeojson(file.features[0])).toHaveLength(1);
    expect(regionsOfGeojson({ type: "Polygon", coordinates: [square(0, 0, 1, 1)] })[0].name).toBe("#1");
    expect(regionsOfGeojson({ type: "FeatureCollection", features: [] })).toEqual([]);
    expect(regionsOfGeojson("nothing")).toEqual([]);
    expect(regionsOfGeojson({ type: "Polygon", coordinates: [[[0, 0]]] })).toEqual([]);
  });

  it("knows whether a place is in a region: in a shape, not in its hole", () => {
    const [north, islands] = regionsOfGeojson(file);
    expect(inRegion(12, 2, north)).toBe(true);
    expect(inRegion(15, 5, north)).toBe(false); // the hole
    expect(inRegion(5, 5, north)).toBe(false);
    expect(inRegion(1, 31, islands)).toBe(true);
    expect(inRegion(1, 25, islands)).toBe(false); // between the islands
  });

  it("counts the plots of each region by answer, and those in none", () => {
    const { cells, outside } = regionCells(
      [
        { lat: 12, lon: 2, value: "Forest" },
        { lat: 18, lon: 8, value: "Forest" },
        { lat: 11, lon: 1, value: null },
        { lat: 5, lon: 5, value: "Cropland" },
        { lat: 15, lon: 5, value: "Forest" }, // in the hole of North: in no region
        { lat: 50, lon: 50, value: "Forest" },
      ],
      regionsOfGeojson(file),
    );
    expect(outside).toBe(2);
    expect(cells.map((c) => [c.region.name, c.n])).toEqual([
      ["North", 3],
      ["Islands", 0],
      ["#3", 1],
    ]);
    expect(cellAnswers(cells[0])).toEqual([
      ["Forest", 2],
      ["", 1],
    ]);
    const numbers = regionCells([{ lat: 12, lon: 2, value: 10 }, { lat: 13, lon: 3, value: 20 }], regionsOfGeojson(file));
    expect(numbers.cells[0]).toMatchObject({ n: 2, sum: 30, numbers: 2 });
  });
});
