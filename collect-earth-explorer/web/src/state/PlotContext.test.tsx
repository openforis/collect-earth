import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { ReactNode } from "react";
import { LAST_12_MONTHS, PlotProvider, usePlot } from "./PlotContext";
import type { PlotParams } from "../lib/urlParams";
import { resolveConfig } from "../lib/config";
import { viewKey } from "./view";

const params: PlotParams = {
  plot: { type: "Polygon", coordinates: [[[30, -2], [31, -2], [31, -3], [30, -3], [30, -2]]] },
  start: "2000-01-01",
  end: "2025-06-15",
  plotId: "demo",
};

const standard = resolveConfig(undefined, 2026);
const wrapper = ({ children }: { children: ReactNode }) => (
  <PlotProvider params={params} config={standard}>{children}</PlotProvider>
);
const withLayers = (layers: object[]) => {
  const config = resolveConfig(JSON.stringify({ v: 1, layers }), 2026);
  return ({ children }: { children: ReactNode }) => (
    <PlotProvider params={params} config={config}>{children}</PlotProvider>
  );
};

describe("PlotProvider / usePlot", () => {
  it("exposes the plot params and sensible defaults", () => {
    const { result } = renderHook(() => usePlot(), { wrapper });
    expect(result.current.plot).toEqual(params.plot);
    expect(result.current.start).toBe("2000-01-01");
    expect(result.current.end).toBe("2025-06-15");
    expect(result.current.plotId).toBe("demo");
    // Layers are entry positions: 0 = Sentinel-2, 1 = Landsat, 2 = Sentinel-1 in the standard configuration.
    expect(result.current.layers.map((l) => l.type)).toEqual(["sentinel2", "landsat", "sentinel1"]);
    expect(result.current.charts).toHaveLength(6);
    expect(result.current.notices).toEqual([]);
    expect(result.current.activeLayer).toBe(0);
    expect(result.current.yearOf(1)).toBe(2024);
    expect(result.current.yearOf(2)).toBe(2024);
    expect(result.current.scene).toBeUndefined();
    expect(result.current.compare).toBe(false);
    expect(result.current.compareLayer).toBe(1);
  });

  it("setScene stores the scene and switches the active layer to it", () => {
    const { result } = renderHook(() => usePlot(), { wrapper });
    const scene = { sensor: "landsat" as const, timeStart: 1700000000000, label: "Landsat 8 2023-11-14" };
    act(() => result.current.setScene(scene));
    expect(result.current.scene).toEqual(scene);
    expect(result.current.activeLayer).toBe("scene");
  });

  it("difference starts off, stays on through compareAround, and turning Compare off clears it", () => {
    const { result } = renderHook(() => usePlot(), { wrapper });
    expect(result.current.difference).toBe(false);
    act(() => result.current.setCompare(true));
    act(() => result.current.setDifference(true));
    expect(result.current.difference).toBe(true);
    act(() => result.current.compareAround("landsat", 2015));
    expect(result.current.difference).toBe(true);
    act(() => result.current.setCompare(false));
    expect(result.current.difference).toBe(false);
    expect(result.current.compare).toBe(false);
  });

  it("not comparing, setLayer and setYear change the left, and setYear keeps its identity", () => {
    const { result } = renderHook(() => usePlot(), { wrapper });
    const { setYear } = result.current;
    act(() => result.current.setLayer(1));
    act(() => result.current.setYear("left", 1, 1999));
    expect(result.current.side).toBe("left");
    expect(result.current.activeLayer).toBe(1);
    expect(result.current.yearOf(1)).toBe(1999);
    expect(result.current.compareLayer).toBe(1);
    expect(result.current.setYear).toBe(setYear);
  });

  it("keeps a stable context value across re-renders when nothing changed", () => {
    const { result, rerender } = renderHook(() => usePlot(), { wrapper });
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
    expect(result.current.setScene).toBe(first.setScene);
  });

  it("keeps a separate year for each Landsat entry; a year does not change the layer", () => {
    const { result } = renderHook(() => usePlot(), { wrapper: withLayers([{ type: "landsat" }, { type: "landsat", year: 2000 }]) });
    expect(result.current.yearOf(0)).toBe(2024);
    expect(result.current.yearOf(1)).toBe(2000);
    act(() => result.current.setYear("left", 1, 2005));
    expect(result.current.yearOf(0)).toBe(2024);
    expect(result.current.yearOf(1)).toBe(2005);
    expect(result.current.activeLayer).toBe(0);
  });

  it("starts a Landsat entry at its year, else the last of its years, clamped into its years", () => {
    const { result } = renderHook(() => usePlot(), {
      wrapper: withLayers([
        { type: "landsat", years: [2000, 2010] },
        { type: "landsat", years: [2000, 2010], year: 2015 },
        { type: "landsat", years: [2000, 2010], year: 2003 },
        { type: "landsat", years: [2025, 2026] },
      ]),
    });
    expect([0, 1, 2, 3].map(result.current.yearOf)).toEqual([2010, 2010, 2003, 2026]);
  });

  it("starts a Sentinel-2 entry at the last 12 months, else its year clamped into its years; a fixed window has no year", () => {
    const { result } = renderHook(() => usePlot(), {
      wrapper: withLayers([
        { type: "sentinel2" },
        { type: "sentinel2", years: [2018, 2020] },
        { type: "sentinel2", year: 2019 },
        { type: "sentinel2", years: [2018, 2020], year: 2023 },
        { type: "sentinel2", start: "2022-01-01", end: "2022-07-01" },
      ]),
    });
    expect([0, 1, 2, 3, 4].map(result.current.yearOf)).toEqual([LAST_12_MONTHS, LAST_12_MONTHS, 2019, 2020, undefined]);
    act(() => result.current.setYear("left", 0, 2017));
    expect(result.current.yearOf(0)).toBe(2017);
    act(() => result.current.setYear("left", 0, LAST_12_MONTHS));
    expect(result.current.yearOf(0)).toBe(LAST_12_MONTHS);
  });

  it("keeps the bands of each entry, starting at its bands parameter, without changing the active layer", () => {
    const { result } = renderHook(() => usePlot(), {
      wrapper: withLayers([{ type: "sentinel2", bands: "true-colour" }, { type: "sentinel2" }, { type: "landsat" }]),
    });
    expect([0, 1, 2].map(result.current.bandsOf)).toEqual(["true-colour", "false-colour", "false-colour"]);
    act(() => result.current.setBands(2, "true-colour"));
    expect([0, 1, 2].map(result.current.bandsOf)).toEqual(["true-colour", "false-colour", "true-colour"]);
    expect(result.current.activeLayer).toBe(0);
  });

  const S1 = { sensor: "sentinel2" as const, timeStart: 1600000000000, label: "Sentinel-2 2020-09-13" };
  const S2 = { sensor: "sentinel2" as const, timeStart: 1700000000000, label: "Sentinel-2 2023-11-14" };

  it("the first tick opens the Right tab with the left entry at the year before, the left unchanged", () => {
    const { result } = renderHook(() => usePlot(), { wrapper });
    act(() => result.current.setCompare(true));
    expect(result.current.side).toBe("right");
    expect([result.current.activeLayer, result.current.yearOf(0)]).toEqual([0, LAST_12_MONTHS]);
    // Against the last 12 months: the last full year.
    expect([result.current.compareLayer, result.current.rightYearOf(0)]).toEqual([0, 2024]);
    // The right's other years start as the left's.
    expect(result.current.rightYearOf(1)).toBe(2024);

    const landsat = renderHook(() => usePlot(), { wrapper: withLayers([{ type: "landsat" }]) }).result;
    act(() => landsat.current.setYear("left", 0, 2010));
    act(() => landsat.current.setCompare(true));
    expect(landsat.current.rightYearOf(0)).toBe(2009);
    // At the first year: the year after.
    const first = renderHook(() => usePlot(), { wrapper: withLayers([{ type: "landsat", year: 1984 }]) }).result;
    act(() => first.current.setCompare(true));
    expect(first.current.rightYearOf(0)).toBe(1985);
  });

  it("the first tick on a fixed window leaves the right's layer; on the scene it puts the scene there with none of its own", () => {
    const { result } = renderHook(() => usePlot(), { wrapper: withLayers([{ type: "sentinel2", start: "2022-01-01", end: "2022-07-01" }, { type: "landsat" }]) });
    act(() => result.current.setCompare(true));
    expect([result.current.compareLayer, result.current.rightYearOf(1)]).toEqual([1, 2024]);

    const scene = renderHook(() => usePlot(), { wrapper }).result;
    act(() => scene.current.setScene(S1));
    act(() => scene.current.setCompare(true));
    expect(scene.current.scene).toEqual(S1);
    expect(scene.current.compareLayer).toBe("scene");
    expect(scene.current.compareScene).toBeUndefined();
  });

  it("setLayer and setScene change only the open side, setYear only its side", () => {
    const { result } = renderHook(() => usePlot(), { wrapper });
    act(() => result.current.setCompare(true));
    act(() => result.current.setLayer(1));
    act(() => result.current.setYear("right", 1, 2010));
    expect([result.current.compareLayer, result.current.rightYearOf(1)]).toEqual([1, 2010]);
    expect([result.current.activeLayer, result.current.yearOf(1)]).toEqual([0, 2024]);
    act(() => result.current.setScene(S1));
    expect([result.current.compareLayer, result.current.compareScene]).toEqual(["scene", S1]);
    expect([result.current.activeLayer, result.current.scene]).toEqual([0, undefined]);

    act(() => result.current.setSide("left"));
    expect(result.current.side).toBe("left");
    act(() => result.current.setLayer(2));
    act(() => result.current.setScene(S2));
    expect([result.current.activeLayer, result.current.scene]).toEqual(["scene", S2]);
    expect([result.current.compareLayer, result.current.compareScene]).toEqual(["scene", S1]);

    // Not comparing: always the left, whatever tab was open.
    act(() => result.current.setCompare(false));
    expect(result.current.side).toBe("left");
    act(() => result.current.setLayer(1));
    expect([result.current.activeLayer, result.current.compareLayer]).toEqual([1, "scene"]);
  });

  it("untick then tick keeps the right's layer, year and scene, unless the left now shows that very image", () => {
    const { result } = renderHook(() => usePlot(), { wrapper });
    act(() => result.current.setCompare(true));
    act(() => result.current.setLayer(1));
    act(() => result.current.setYear("right", 1, 2010));
    act(() => result.current.setSide("left"));
    act(() => result.current.setCompare(false));
    act(() => result.current.setCompare(true));
    expect(result.current.side).toBe("right");
    expect([result.current.compareLayer, result.current.rightYearOf(1)]).toEqual([1, 2010]);
    act(() => result.current.setScene(S1));
    act(() => result.current.setCompare(false));
    act(() => result.current.setCompare(true));
    expect([result.current.compareLayer, result.current.compareScene]).toEqual(["scene", S1]);

    // The left set to the right's image: the right goes a year back.
    act(() => result.current.setLayer(1));
    act(() => result.current.setCompare(false));
    act(() => result.current.setLayer(1));
    act(() => result.current.setYear("left", 1, 2010));
    act(() => result.current.setCompare(true));
    expect([result.current.activeLayer, result.current.yearOf(1)]).toEqual([1, 2010]);
    expect([result.current.compareLayer, result.current.rightYearOf(1)]).toEqual([1, 2009]);
  });

  it("swapSides exchanges the layers, both sides' years and the scenes", () => {
    const { result } = renderHook(() => usePlot(), { wrapper });
    act(() => result.current.setCompare(true));
    act(() => result.current.setScene(S2));
    act(() => result.current.setLayer(2));
    act(() => result.current.setYear("right", 2, 2020));
    act(() => result.current.setSide("left"));
    act(() => result.current.setScene(S1));
    act(() => result.current.setLayer(1));
    act(() => result.current.setYear("left", 1, 2015));
    act(() => result.current.swapSides());
    expect([result.current.activeLayer, result.current.compareLayer]).toEqual([2, 1]);
    expect([0, 1, 2].map(result.current.yearOf)).toEqual([2024, 2024, 2020]);
    expect([0, 1, 2].map(result.current.rightYearOf)).toEqual([LAST_12_MONTHS, 2015, 2024]);
    expect([result.current.scene, result.current.compareScene]).toEqual([S2, S1]);
  });

  it("the basemap goes to the left, or the open side while comparing; ticking with it on the left keeps the right's layer and year", () => {
    const { result } = renderHook(() => usePlot(), { wrapper });
    act(() => result.current.setLayer("base"));
    expect([result.current.activeLayer, result.current.compareLayer]).toEqual(["base", 1]);
    act(() => result.current.setCompare(true));
    expect([result.current.compareLayer, result.current.rightYearOf(1)]).toEqual([1, 2024]);
    act(() => result.current.setSide("left"));
    act(() => result.current.setLayer(0));
    act(() => result.current.setSide("right"));
    act(() => result.current.setLayer("base"));
    expect([result.current.activeLayer, result.current.compareLayer]).toEqual([0, "base"]);
  });

  it("swapSides moves a basemap side across", () => {
    const { result } = renderHook(() => usePlot(), { wrapper });
    act(() => result.current.setCompare(true));
    act(() => result.current.setLayer("base"));
    act(() => result.current.swapSides());
    expect([result.current.activeLayer, result.current.compareLayer]).toEqual(["base", 0]);
  });

  it("compareAround puts the entry's year before on the left and the year after on the right, within its years", () => {
    const { result } = renderHook(() => usePlot(), { wrapper });
    act(() => result.current.compareAround("landsat", 2015));
    expect(result.current.compare).toBe(true);
    expect([result.current.activeLayer, result.current.yearOf(1)]).toEqual([1, 2014]);
    expect([result.current.compareLayer, result.current.rightYearOf(1)]).toEqual([1, 2016]);
    act(() => result.current.compareAround("landsat", 2025));
    expect([result.current.yearOf(1), result.current.rightYearOf(1)]).toEqual([2024, 2025]);
  });

  it("compareScenes puts one scene on each side", () => {
    const { result } = renderHook(() => usePlot(), { wrapper });
    act(() => result.current.compareScenes(S1, S2));
    expect(result.current.compare).toBe(true);
    expect([result.current.activeLayer, result.current.scene]).toEqual(["scene", S1]);
    expect([result.current.compareLayer, result.current.compareScene]).toEqual(["scene", S2]);
  });

  it("compares with the first entry when there is only one", () => {
    const { result } = renderHook(() => usePlot(), { wrapper: withLayers([{ type: "landsat" }]) });
    expect(result.current.activeLayer).toBe(0);
    expect(result.current.compareLayer).toBe(0);
  });

  it("throws when used outside the provider", () => {
    expect(() => renderHook(() => usePlot())).toThrow(/outside PlotProvider/);
  });
});

describe("the view remembered between plots", () => {
  const nextPlot = (end: string, config = standard) => ({ children }: { children: ReactNode }) => (
    <PlotProvider params={{ ...params, plotId: "next", end }} config={config}>{children}</PlotProvider>
  );
  const scene = { sensor: "landsat" as const, timeStart: 1700000000000, label: "Landsat 8 2023-11-14" };

  it("restores the active layer, each entry's year and bands, Compare, the right side's layer and years, and Difference on the next plot", () => {
    const first = renderHook(() => usePlot(), { wrapper });
    act(() => first.result.current.setLayer(1));
    act(() => first.result.current.setYear("left", 1, 2015));
    act(() => first.result.current.setBands(1, "true-colour"));
    act(() => first.result.current.setYear("left", 0, 2020));
    act(() => first.result.current.setCompare(true));
    act(() => first.result.current.setLayer(0));
    act(() => first.result.current.setYear("right", 0, 2019));
    act(() => first.result.current.setDifference(true));
    first.unmount();
    const { result } = renderHook(() => usePlot(), { wrapper: nextPlot("2025-06-15") });
    expect(result.current.activeLayer).toBe(1);
    expect(result.current.yearOf(1)).toBe(2015);
    expect(result.current.bandsOf(1)).toBe("true-colour");
    expect(result.current.yearOf(0)).toBe(2020);
    expect(result.current.compare).toBe(true);
    expect(result.current.side).toBe("right");
    expect(result.current.compareLayer).toBe(0);
    expect([result.current.rightYearOf(0), result.current.rightYearOf(1)]).toEqual([2019, 2014]);
    expect(result.current.difference).toBe(true);
    // The right has its own years: ticking again keeps them.
    act(() => result.current.setCompare(false));
    act(() => result.current.setCompare(true));
    expect([result.current.compareLayer, result.current.rightYearOf(0)]).toEqual([0, 2019]);
  });

  it("a view stored with Compare off has no right side: the next tick starts from the left", () => {
    const first = renderHook(() => usePlot(), { wrapper });
    act(() => first.result.current.setCompare(true));
    act(() => first.result.current.setLayer(1));
    act(() => first.result.current.setYear("right", 1, 2010));
    act(() => first.result.current.setCompare(false));
    first.unmount();
    const { result } = renderHook(() => usePlot(), { wrapper: nextPlot("2025-06-15") });
    act(() => result.current.setYear("left", 0, 2020));
    act(() => result.current.setCompare(true));
    expect([result.current.compareLayer, result.current.rightYearOf(0), result.current.rightYearOf(1)]).toEqual([0, 2019, 2024]);
  });

  it("checks the stored right-hand years like the rows' ones, takes the rows' years when there are none, and never opens on one image twice", () => {
    const stored = (view: object) => localStorage.setItem(viewKey(standard.layers), JSON.stringify({ compare: true, ...view }));
    const open = () => renderHook(() => usePlot(), { wrapper }).result.current;
    stored({ compareLayer: 1, rightYears: { 0: "x", 1: 1900 } });
    const a = open();
    expect([a.rightYearOf(0), a.rightYearOf(1)]).toEqual([LAST_12_MONTHS, 1984]);
    // Stored by the live site: no right-hand years.
    stored({ compareLayer: 1, years: { 1: 2012 } });
    expect(open().rightYearOf(1)).toBe(2012);
    // The same image on both sides: the right a year back.
    stored({ active: 1, compareLayer: 1, years: { 1: 2012 }, rightYears: { 1: 2012 } });
    expect(open().rightYearOf(1)).toBe(2011);
    stored({ active: 0, compareLayer: 0 });
    expect(open().rightYearOf(0)).toBe(2024);
  });

  it("clamps a remembered year into the next plot's range and keeps the last 12 months", () => {
    const first = renderHook(() => usePlot(), { wrapper });
    act(() => first.result.current.setYear("left", 1, 2024));
    first.unmount();
    const { result } = renderHook(() => usePlot(), { wrapper: nextPlot("2010-06-15") });
    expect(result.current.yearOf(1)).toBe(2010);
    expect(result.current.yearOf(0)).toBe(LAST_12_MONTHS);
  });

  it("never restores a scene: the last entry layer on each side instead", () => {
    const first = renderHook(() => usePlot(), { wrapper });
    act(() => first.result.current.setLayer(1));
    act(() => first.result.current.compareScenes(scene, { ...scene, timeStart: scene.timeStart + 86400000 }));
    expect(first.result.current.activeLayer).toBe("scene");
    expect(first.result.current.compareLayer).toBe("scene");
    first.unmount();
    const { result } = renderHook(() => usePlot(), { wrapper: nextPlot("2025-06-15") });
    expect(result.current.activeLayer).toBe(1);
    expect(result.current.compareLayer).toBe(1);
    expect(result.current.compare).toBe(true);
    expect(result.current.scene).toBeUndefined();
    expect(result.current.compareScene).toBeUndefined();
    // Landsat 2024 on both sides: the right opens a year back.
    expect(result.current.rightYearOf(1)).toBe(2023);
  });

  it("restores the basemap on either side, whatever the configuration's layers", () => {
    const first = renderHook(() => usePlot(), { wrapper });
    act(() => first.result.current.setLayer("base"));
    act(() => first.result.current.setCompare(true));
    first.unmount();
    const { result } = renderHook(() => usePlot(), { wrapper: nextPlot("2025-06-15") });
    expect([result.current.activeLayer, result.current.compare, result.current.compareLayer]).toEqual(["base", true, 1]);
    const one = resolveConfig(JSON.stringify({ v: 1, layers: [{ type: "landsat" }] }), 2026);
    localStorage.setItem(viewKey(one.layers), JSON.stringify({ active: 0, compare: true, compareLayer: "base" }));
    const other = renderHook(() => usePlot(), { wrapper: nextPlot("2025-06-15", one) }).result;
    expect([other.current.activeLayer, other.current.compareLayer]).toEqual([0, "base"]);
  });

  it("is ignored by a configuration with other layers", () => {
    const first = renderHook(() => usePlot(), { wrapper });
    act(() => first.result.current.setLayer(1));
    act(() => first.result.current.setYear("left", 1, 2015));
    act(() => first.result.current.setCompare(true));
    first.unmount();
    const other = resolveConfig(JSON.stringify({ v: 1, layers: [{ type: "sentinel2" }, { type: "landsat", maxCloud: 20 }] }), 2026);
    const { result } = renderHook(() => usePlot(), { wrapper: nextPlot("2025-06-15", other) });
    expect(result.current.activeLayer).toBe(0);
    expect(result.current.yearOf(1)).toBe(2024);
    expect(result.current.compare).toBe(false);
  });

  it("falls back to the defaults, part by part, for a broken or outdated stored view", () => {
    for (const stored of ["{not json", "null", "42", JSON.stringify({ active: 7, years: { 1: "x", 0: 1999 }, bands: { 1: "infrared" }, compare: "yes", compareLayer: -1, difference: true })]) {
      localStorage.setItem(viewKey(standard.layers), stored);
      const { result, unmount } = renderHook(() => usePlot(), { wrapper });
      expect(result.current.activeLayer).toBe(0);
      expect(result.current.yearOf(1)).toBe(2024);
      expect(result.current.bandsOf(1)).toBe("false-colour");
      expect(result.current.compare).toBe(false);
      expect(result.current.compareLayer).toBe(1);
      expect(result.current.difference).toBe(false);
      unmount();
    }
  });

  it("works when storage throws", () => {
    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const { result } = renderHook(() => usePlot(), { wrapper });
    act(() => result.current.setLayer(1));
    expect(result.current.activeLayer).toBe(1);
    get.mockRestore();
    set.mockRestore();
  });
});
