import { describe, it, expect } from "vitest";
import { resolveConfig } from "../lib/config";
import { LAST_12_MONTHS, type LayerId, type Scene, type Year } from "../state/PlotContext";
import { differenceBlocked, sameImage, tileSide } from "./LayerSources";

const layers = resolveConfig(
  JSON.stringify({ v: 1, layers: [{ type: "sentinel2" }, { type: "landsat" }, { type: "sentinel2", start: "2022-01-01", end: "2022-07-01" }, { type: "sentinel1" }] }),
  2026,
).layers;
const rows = { 0: LAST_12_MONTHS, 1: 2015, 2: undefined, 3: 2020 } as const;
const LANDSAT: Scene = { sensor: "landsat", timeStart: 1700000000000, label: "Landsat 8 2023-11-14" };
const S2: Scene = { sensor: "sentinel2", timeStart: 1600000000000, label: "Sentinel-2 2020-09-13" };

/** `left` and `right` each a layer, with the left at the rows' years and the right at `rightYears`. */
const state = (left: LayerId, right: LayerId, rightYears: Record<number, Year | undefined> = rows, scene?: Scene, compareScene?: Scene) => ({
  layers,
  yearOf: (i: number) => rows[i as keyof typeof rows],
  rightYearOf: (i: number) => rightYears[i],
  bandsOf: (i: number | "scene") => (i === 1 ? "true-colour" : "false-colour"),
  activeLayer: left,
  compareLayer: right,
  scene,
  compareScene,
  end: "2026-01-01",
});

describe("tileSide", () => {
  it("each side's layer at that side's year, with the row's bands", () => {
    const p = state(1, 1, { ...rows, 1: 2010 });
    expect(tileSide(p, "left")).toEqual({ path: "tiles/landsat", year: 2015, bands: "true-colour" });
    expect(tileSide(p, "right")).toEqual({ path: "tiles/landsat", year: 2010, bands: "true-colour" });
    expect(tileSide(state(0, 2), "right")).toEqual({ path: "tiles/sentinel2", compositeStart: "2022-01-01", compositeEnd: "2022-07-01" });
  });

  it("the scene layer: that side's own scene, none without one even when the other side has a scene", () => {
    expect(tileSide(state("scene", "scene", rows, LANDSAT, S2), "right")).toEqual({ path: "tiles/scene", sensor: "sentinel2", timeStart: S2.timeStart });
    expect(tileSide(state("scene", "scene", rows, LANDSAT), "left")).toMatchObject({ timeStart: LANDSAT.timeStart });
    expect(tileSide(state("scene", "scene", rows, LANDSAT), "right")).toBeUndefined();
  });

  it("a scene sends the scenes' bands only when not the default", () => {
    const trueScenes = { ...state("scene", 1, rows, LANDSAT), bandsOf: (i: number | "scene") => (i === "scene" ? "true-colour" : "false-colour") };
    expect(tileSide(trueScenes, "left")).toEqual({ path: "tiles/scene", sensor: "landsat", timeStart: LANDSAT.timeStart, bands: "true-colour" });
    expect(tileSide(state("scene", 1, rows, LANDSAT), "left")).toEqual({ path: "tiles/scene", sensor: "landsat", timeStart: LANDSAT.timeStart });
  });

  it("the basemap: no request on either side", () => {
    expect(tileSide(state("base", 1), "left")).toBeUndefined();
    expect(tileSide(state(1, "base"), "right")).toBeUndefined();
  });

  it("no request for an entry whose first year is after the plot's end; the fixed window still asks", () => {
    const old = (left: LayerId, right: LayerId) => ({ ...state(left, right), end: "2012-12-31" });
    expect(tileSide(old(3, 0), "left")).toBeUndefined(); // Sentinel-1 from 2015
    expect(tileSide(old(3, 0), "right")).toBeUndefined(); // Sentinel-2 from 2016
    expect(tileSide(old(1, 2), "left")).toMatchObject({ path: "tiles/landsat" });
    expect(tileSide(old(1, 2), "right")).toMatchObject({ path: "tiles/sentinel2" });
    expect(differenceBlocked(old(1, 0))).toBe("No images in this plot's period");
  });
});

describe("sameImage and differenceBlocked", () => {
  it("one entry at two years is two images; at one year, or a fixed window on both sides, the same", () => {
    expect(sameImage(state(0, 0, { 0: 2024 }))).toBe(false);
    expect(differenceBlocked(state(0, 0, { 0: 2024 }))).toBeUndefined();
    expect(sameImage(state(0, 0))).toBe(true);
    expect(differenceBlocked(state(0, 0))).toBe("Both sides show the same image");
    expect(sameImage(state(2, 2))).toBe(true);
    expect(sameImage(state(0, 1))).toBe(false);
    expect(sameImage(state("scene", "scene", rows, LANDSAT, LANDSAT))).toBe(true);
    expect(sameImage(state("scene", "scene"))).toBe(false);
  });

  it("blocks radar or the basemap on either side, a side without an image, and two sensors", () => {
    expect(differenceBlocked(state(3, 1))).toBe("Not available for radar");
    expect(differenceBlocked(state(1, 3))).toBe("Not available for radar");
    expect(differenceBlocked(state(1, "scene", rows, LANDSAT))).toBe("No scene selected.");
    expect(differenceBlocked(state("base", 1))).toBe("Not available for the basemap");
    expect(differenceBlocked(state(1, "base"))).toBe("Not available for the basemap");
    expect(differenceBlocked(state(0, 1))).toBe("Only between two images of the same sensor");
    expect(differenceBlocked(state("scene", 0, rows, LANDSAT))).toBe("Only between two images of the same sensor");
    // A Landsat scene against the Landsat composite, or two scenes of one sensor.
    expect(differenceBlocked(state("scene", 1, rows, LANDSAT))).toBeUndefined();
    expect(differenceBlocked(state("scene", "scene", rows, S2, { ...S2, timeStart: 1 }))).toBeUndefined();
  });
});
