import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { PlotParams, Polygon } from "../lib/urlParams";
import { SCENE_BANDS, yearRange, type ChartEntry, type LayerEntry, type resolveConfig } from "../lib/config";
import { usePref, writePref } from "../lib/prefs";
import type { Status } from "../hooks/useApi";
import type { Summary } from "../lib/seriesStats";
import { storedView, viewKey, yearBefore, type View } from "./view";

/** The position of an entry in `layers`, the implicit scene layer, or the basemap alone with no imagery over it. */
export type LayerId = number | "scene" | "base";
/** A side of the comparison; the single map shows the left. */
export type Side = "left" | "right";
/** A Sentinel-2 entry's year when it shows the last 12 months (the API's default composite) rather than a calendar year. */
export const LAST_12_MONTHS = "last-12-months";
export type Year = number | typeof LAST_12_MONTHS;

export interface Scene {
  sensor: "landsat" | "sentinel2" | "hls";
  timeStart: number;
  label: string;
}

export interface PlotState extends PlotParams {
  layers: LayerEntry[];
  charts: ChartEntry[];
  notices: string[];
  /** The left side's layer: the single map's. */
  activeLayer: LayerId;
  /** The left side's year of Landsat or Sentinel-2 entry `i`; undefined for a Sentinel-2 entry with a fixed window. */
  yearOf: (i: number) => Year | undefined;
  /** The band combination of entry `i`, or of the scenes, on both sides. */
  bandsOf: (i: number | "scene") => string;
  setBands: (i: number | "scene", b: string) => void;
  /** The left side's scene. */
  scene?: Scene;
  /** The side a choice (layer, year, chart point) goes to: the open tab while comparing, else the left. */
  side: Side;
  setSide: (s: Side) => void;
  /** Sets the open side's layer. */
  setLayer: (l: LayerId) => void;
  /** Sets the year of entry `i` on `side` (named, so a late slider commit cannot land on the other side); the layer stays. */
  setYear: (side: Side, i: number, y: Year) => void;
  /** A clicked chart point: the open side's scene, and that side's layer. */
  setScene: (s: Scene) => void;
  compare: boolean;
  /** Ticking opens the Right tab with what the right last showed, built from the left when it has nothing of its own or the same image. */
  setCompare: (c: boolean) => void;
  /** The right side's layer, year per entry and scene; kept while Compare is off. */
  compareLayer: LayerId;
  rightYearOf: (i: number) => Year | undefined;
  compareScene?: Scene;
  /** Whether a `type` entry with a year slider exists for `compareAround`. */
  canCompareAround: (type: LayerEntry["type"]) => boolean;
  /** Compares that entry's composite of the year before `year` (left) with the year after it (right). */
  compareAround: (type: LayerEntry["type"], year: number) => void;
  /** Compares two scenes: `before` on the left, `after` on the right. */
  compareScenes: (before: Scene, after: Scene) => void;
  /** Exchanges the comparison's sides: layers, years and scenes; the bands stay with their rows. */
  swapSides: () => void;
  /** While comparing: one map of the NDVI change from the left side to the right instead of the swipe. */
  difference: boolean;
  setDifference: (d: boolean) => void;
  /** What each open Landsat/Sentinel-2/HLS series card publishes for the summary above the charts, by chart position. */
  summaries: Record<number, SeriesSummary | undefined>;
  setSummary: (i: number, s: SeriesSummary | undefined) => void;
  /** The address's plot, whatever is drawn on the map since: where the R key brings the map back to. */
  home: Polygon;
  /** Whether `plot` is a shape drawn on the map instead of the address's. */
  redrawn: boolean;
  /** Analyses `p` instead of the address's plot (undefined returns to it); in memory only. Clears the scenes, which belong to the old shape's series. */
  setPlot: (p?: Polygon) => void;
}

export interface SeriesSummary {
  status: Status;
  /** Set once the series is loaded. */
  result?: Summary;
}

const Ctx = createContext<PlotState | null>(null);

/**
 * Its `year`, else (Landsat) the last of its `years`, else the year before the plot's end, clamped into `years`;
 * a Sentinel-2 entry without `year` starts at the last 12 months, one with a fixed window has none.
 */
export function initialYear(entry: LayerEntry, end: string): Year | undefined {
  if (entry.type === "sentinel2" && entry.params.start !== undefined) return undefined;
  if (entry.type === "sentinel2" && entry.params.year === undefined) return LAST_12_MONTHS;
  const [min, max] = yearRange(entry, end);
  const y = (entry.params.year as number | undefined) ?? (entry.params.years as [number, number] | undefined)?.[1] ?? new Date(end).getUTCFullYear() - 1;
  return Math.min(Math.max(y, min), max);
}

export function PlotProvider({
  params,
  config,
  children,
}: {
  params: PlotParams;
  config: ReturnType<typeof resolveConfig>;
  children: ReactNode;
}) {
  const [view] = useState(() => storedView(config.layers, params.end));
  const [activeLayer, setActiveLayer] = useState<LayerId>(view.active);
  const [years, setYears] = useState(view.years);
  const [bands, setBandsState] = useState(view.bands);
  // The scenes' bands are not an entry's, so they are remembered apart (for every configuration).
  const [sceneBands, setSceneBands] = usePref("explorer.sceneBands", SCENE_BANDS[0]);
  const [scene, setSceneState] = useState<Scene>();
  const [compare, setCompareState] = useState(view.compare);
  const [compareLayer, setCompareLayer] = useState<LayerId>(view.compareLayer);
  const [rightYears, setRightYears] = useState(view.rightYears ?? view.years);
  const [compareScene, setCompareScene] = useState<Scene>();
  const [tab, setSide] = useState<Side>("right");
  const side: Side = compare ? tab : "left";
  const [difference, setDifference] = useState(view.difference);
  const [drawn, setDrawn] = useState<Polygon>();
  const [summaries, setSummaries] = useState<Record<number, SeriesSummary | undefined>>({});
  const setSummary = useCallback((i: number, s: SeriesSummary | undefined) => setSummaries((all) => ({ ...all, [i]: s })), []);
  // Remembers the view for the next plot; a scene is this plot's own, so the last entry layer is stored instead.
  const lastEntry = useRef({ active: view.active, compareLayer: view.compareLayer });
  useEffect(() => {
    if (activeLayer !== "scene") lastEntry.current.active = activeLayer;
    if (compareLayer !== "scene") lastEntry.current.compareLayer = compareLayer;
    const stored: View = { ...lastEntry.current, years, bands, compare, rightYears: compare ? rightYears : undefined, difference };
    writePref(viewKey(config.layers), JSON.stringify(stored));
  }, [config.layers, activeLayer, years, bands, compare, compareLayer, rightYears, difference]);
  // Whether the right has nothing of its own yet: no comparison since the page opened with Compare off.
  const fresh = useRef(view.rightYears === undefined);
  // The first comparison starts the right's years from the left's.
  const claimRight = useCallback(() => {
    if (fresh.current) setRightYears(years);
    fresh.current = false;
  }, [years]);
  // Ticking keeps what the right last showed, unless it has nothing of its own yet or would show the left's image:
  // then the left entry at the year before, or the scene layer with no scene (the next chart click chooses it).
  const setCompare = useCallback(
    (c: boolean) => {
      setCompareState(c);
      setSide("right");
      if (!c) return setDifference(false);
      const wasFresh = fresh.current;
      const right = wasFresh ? years : rightYears;
      claimRight();
      // The basemap on the left has nothing to build the right from.
      if (activeLayer === "base") return;
      const same =
        activeLayer === compareLayer &&
        (activeLayer === "scene"
          ? scene?.sensor === compareScene?.sensor && scene?.timeStart === compareScene?.timeStart
          : years[activeLayer] === right[activeLayer]);
      if (!wasFresh && !same) return;
      if (activeLayer === "scene") {
        setCompareLayer("scene");
        setCompareScene(undefined);
        return;
      }
      const y = years[activeLayer];
      if (y === undefined) return;
      setCompareLayer(activeLayer);
      setRightYears((ys) => ({ ...ys, [activeLayer]: yearBefore(config.layers[activeLayer], params.end, y) }));
    },
    [years, rightYears, claimRight, activeLayer, compareLayer, scene, compareScene, config.layers, params.end],
  );
  const compareScenes = useCallback(
    (before: Scene, after: Scene) => {
      claimRight();
      setSceneState(before);
      setActiveLayer("scene");
      setCompareLayer("scene");
      setCompareScene(after);
      setCompareState(true);
    },
    [claimRight],
  );
  // The first entry of the type whose year can change (not a Sentinel-2 one with a fixed window).
  const yearEntry = useCallback(
    (type: LayerEntry["type"]) => config.layers.findIndex((e) => e.type === type && e.params.start === undefined),
    [config.layers],
  );
  const canCompareAround = useCallback((type: LayerEntry["type"]) => yearEntry(type) >= 0, [yearEntry]);
  const compareAround = useCallback(
    (type: LayerEntry["type"], year: number) => {
      const i = yearEntry(type);
      if (i < 0) return;
      const [min, max] = yearRange(config.layers[i], params.end);
      const clamp = (y: number) => Math.min(Math.max(y, min), max);
      claimRight();
      setYears((ys) => ({ ...ys, [i]: clamp(year - 1) }));
      setRightYears((ys) => ({ ...ys, [i]: clamp(year + 1) }));
      setActiveLayer(i);
      setCompareLayer(i);
      setCompareState(true);
    },
    [yearEntry, config.layers, params.end, claimRight],
  );
  // React batches the state updates below into a single render.
  const setScene = useCallback(
    (s: Scene) => {
      if (side === "left") {
        setSceneState(s);
        setActiveLayer("scene");
      } else {
        setCompareScene(s);
        setCompareLayer("scene");
      }
    },
    [side],
  );
  const setLayer = useCallback((l: LayerId) => (side === "left" ? setActiveLayer : setCompareLayer)(l), [side]);
  const swapSides = useCallback(() => {
    setActiveLayer(compareLayer);
    setCompareLayer(activeLayer);
    setYears(rightYears);
    setRightYears(years);
    setSceneState(compareScene);
    setCompareScene(scene);
  }, [activeLayer, compareLayer, years, rightYears, scene, compareScene]);
  const yearOf = useCallback((i: number) => years[i], [years]);
  const rightYearOf = useCallback((i: number) => rightYears[i], [rightYears]);
  const setYear = useCallback((s: Side, i: number, y: Year) => (s === "left" ? setYears : setRightYears)((ys) => ({ ...ys, [i]: y })), []);
  const bandsOf = useCallback(
    (i: number | "scene") => (i !== "scene" ? bands[i] : SCENE_BANDS.includes(sceneBands) ? sceneBands : SCENE_BANDS[0]),
    [bands, sceneBands],
  );
  const setBands = useCallback(
    (i: number | "scene", b: string) => (i === "scene" ? setSceneBands(b) : setBandsState((bs) => ({ ...bs, [i]: b }))),
    [setSceneBands],
  );
  const setPlot = useCallback((p?: Polygon) => {
    setDrawn(p);
    setSceneState(undefined);
    setCompareScene(undefined);
    setActiveLayer((l) => (l === "scene" ? lastEntry.current.active : l));
    setCompareLayer((l) => (l === "scene" ? lastEntry.current.compareLayer : l));
  }, []);
  const value = useMemo<PlotState>(
    () => ({
      ...params,
      plot: drawn ?? params.plot,
      home: params.plot,
      redrawn: drawn !== undefined,
      setPlot,
      ...config,
      activeLayer,
      yearOf,
      bandsOf,
      setBands,
      scene,
      side,
      setSide,
      setLayer,
      setYear,
      setScene,
      compare,
      setCompare,
      compareLayer,
      rightYearOf,
      compareScene,
      canCompareAround,
      compareAround,
      compareScenes,
      swapSides,
      difference,
      setDifference,
      summaries,
      setSummary,
    }),
    [params, drawn, setPlot, config, activeLayer, yearOf, bandsOf, setBands, scene, side, setLayer, setYear, setScene, compare, setCompare, compareLayer, rightYearOf, compareScene, canCompareAround, compareAround, compareScenes, swapSides, difference, summaries, setSummary],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePlot(): PlotState {
  const v = useContext(Ctx);
  if (!v) throw new Error("usePlot outside PlotProvider");
  return v;
}
