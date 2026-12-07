import { layerChoices, yearRange, type LayerEntry } from "../lib/config";
import { entriesHash } from "../lib/folds";
import { readPref } from "../lib/prefs";
import { initialYear, LAST_12_MONTHS, type LayerId, type Year } from "./PlotContext";

/** The map view remembered between plots (Collect Earth reloads the page for each one). */
export interface View {
  active: Exclude<LayerId, "scene">;
  years: Record<number, Year | undefined>;
  bands: Record<number, string>;
  compare: boolean;
  compareLayer: Exclude<LayerId, "scene">;
  /** The right-hand side's year per entry (`PlotContext` `rightYearOf`); only while comparing. */
  rightYears?: Record<number, Year | undefined>;
  difference: boolean;
}

/** Where the view is stored: per list of layers, so another configuration does not get it. */
export const viewKey = (layers: LayerEntry[]) => `explorer.view.${entriesHash("layers", layers)}`;

/** A remembered year checked against `entry` on a plot ending `end`: clamped into its range, else its initial year. */
function rememberedYear(entry: LayerEntry, end: string, y: unknown): Year | undefined {
  const start = initialYear(entry, end);
  if (start === undefined) return undefined;
  if (y === LAST_12_MONTHS && entry.type === "sentinel2") return y;
  if (typeof y !== "number" || !Number.isFinite(y)) return start;
  const [min, max] = yearRange(entry, end);
  return Math.min(Math.max(Math.round(y), min), max);
}

/**
 * The year to compare `entry` at `y` with: the year before (after it at the first year, the last full year against
 * the last 12 months), within its range.
 */
export function yearBefore(entry: LayerEntry, end: string, y: Year): number {
  const [min, max] = yearRange(entry, end);
  const b = y === LAST_12_MONTHS ? max - 1 : y === min ? y + 1 : y - 1;
  return Math.min(Math.max(b, min), max);
}

/** The view stored for `layers`, each part checked; what is missing, outdated or broken falls back to the defaults. */
export function storedView(layers: LayerEntry[], end: string): View {
  let s: Record<string, unknown> = {};
  try {
    const v: unknown = JSON.parse(readPref(viewKey(layers), "{}"));
    if (v && typeof v === "object") s = v as Record<string, unknown>;
  } catch {
    // corrupt: the defaults
  }
  const entry = (l: unknown, fallback: number): View["active"] =>
    l === "base" || (typeof l === "number" && Number.isInteger(l) && l >= 0 && l < layers.length) ? l : fallback;
  const yearsOf = (stored: unknown) => Object.fromEntries(layers.map((e, i) => [i, rememberedYear(e, end, ((stored ?? {}) as Record<number, unknown>)[i])]));
  const bands = (s.bands ?? {}) as Record<number, unknown>;
  const compare = s.compare === true;
  const active = entry(s.active, 0);
  const compareLayer = entry(s.compareLayer, layers.length > 1 ? 1 : 0);
  const years = yearsOf(s.years);
  // A view stored by an earlier release has no right-hand years: the rows' years then.
  const rightYears = compare ? yearsOf(s.rightYears ?? s.years) : undefined;
  // A comparison never opens with the same image on both sides.
  if (typeof active === "number") {
    const y = rightYears?.[active];
    if (rightYears && compareLayer === active && y !== undefined && y === years[active]) rightYears[active] = yearBefore(layers[active], end, y);
  }
  return {
    active,
    years,
    bands: Object.fromEntries(
      layers.map((e, i) => [i, layerChoices(e.type, "bands").includes(bands[i] as string) ? (bands[i] as string) : (e.params.bands as string)]),
    ),
    compare,
    compareLayer,
    rightYears,
    difference: compare && s.difference === true,
  };
}
