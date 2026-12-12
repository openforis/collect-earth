import { useApi, type ApiOptions } from "../hooks/useApi";
import { postApi, type PlotBody, type TileResponse } from "../lib/api";
import { nonDefault, noYears, SCENE_BANDS, type LayerEntry } from "../lib/config";
import { t } from "../lib/i18n";
import { usePlot, type LayerId, type PlotState, type Scene, type Side, type Year } from "../state/PlotContext";

/**
 * The request fields for an entry's non-default parameters; the standard entries send none.
 * A Sentinel-2 entry's dates are its composite window, sent apart from the plot's own start/end;
 * at a year its window is that calendar year, at the last 12 months it sends none (the API's default).
 */
function layerFields(entry: LayerEntry, year: Year | undefined): Record<string, unknown> {
  if (entry.type === "landsat") return nonDefault(entry, ["bands", "maxCloud"]);
  if (entry.type === "sentinel1") return nonDefault(entry, ["bands"]);
  const { start, end, ...rest } = nonDefault(entry, ["bands", "maxCloud", "start", "end"]);
  if (start !== undefined) return { ...rest, compositeStart: start, compositeEnd: end };
  return typeof year === "number" ? { ...rest, compositeStart: `${year}-01-01`, compositeEnd: `${year + 1}-01-01` } : rest;
}

/** An imagery entry's tile endpoint and its request fields besides the plot's. */
function layerSide(entry: LayerEntry, year: Year | undefined): TileSide {
  const fields = layerFields(entry, year);
  if (entry.type === "sentinel2") return { path: "tiles/sentinel2", ...fields };
  return { path: `tiles/${entry.type}`, year, ...fields };
}

/** The API path and body of an imagery entry's tile request for a plot (the map and the next-plot warm-up share it). */
export function layerRequest(entry: LayerEntry, year: Year | undefined, p: PlotBody): { path: string; body: PlotBody & Record<string, unknown> } {
  const { path, ...fields } = layerSide(entry, year);
  return { path, body: { ...p, ...fields } };
}

/** A tile request without the plot: the endpoint and its own fields (one side of `tiles/difference`). */
export type TileSide = { path: string } & Record<string, unknown>;

/** What decides the two sides' images. */
type Sides = Pick<PlotState, "layers" | "yearOf" | "rightYearOf" | "bandsOf" | "activeLayer" | "compareLayer" | "scene" | "compareScene" | "end">;

/**
 * The tile request of one side: its layer (an entry, with that side's year and the row's bands, or that side's
 * scene with the scenes' bands); undefined for the basemap, for the scene layer while that side has no scene, and for an entry with no
 * year in the plot's period (`noYears`).
 */
export function tileSide(p: Sides, side: Side): TileSide | undefined {
  const layer = side === "left" ? p.activeLayer : p.compareLayer;
  if (layer === "base") return undefined;
  if (layer === "scene") {
    const scene = side === "left" ? p.scene : p.compareScene;
    const bands = p.bandsOf("scene");
    // The default bands are not sent, so the request (and the server's key) stays as it was.
    return scene && { path: "tiles/scene", sensor: scene.sensor, timeStart: scene.timeStart, ...(bands !== SCENE_BANDS[0] && { bands }) };
  }
  if (noYears(p.layers[layer], p.end)) return undefined;
  // The row's band selector overrides the entry's bands.
  const entry = { ...p.layers[layer], params: { ...p.layers[layer].params, bands: p.bandsOf(layer) } };
  return layerSide(entry, (side === "left" ? p.yearOf : p.rightYearOf)(layer));
}

/**
 * Fetches the tile URL for one side's imagery; refetches when its inputs change.
 * Pass `{ enabled: false }` to hold the request (see `ApiOptions.enabled`). A side without a request (the basemap,
 * or the scene layer without a scene) asks for nothing and has no tiles.
 */
export function useLayerTiles(side: Side, options?: ApiOptions) {
  const p = usePlot();
  const { plot, start, end } = p;
  const request = tileSide(p, side);
  const state = useApi<TileResponse>(
    (signal) => {
      const { path, ...fields } = request!;
      return postApi(path, { plot, start, end, ...fields }, signal);
    },
    [JSON.stringify(request), plot],
    { enabled: (options?.enabled ?? true) && !!request },
  );
  // useApi keeps the last data while held, which would leave the old imagery on the map.
  return request ? state : { ...state, data: undefined };
}

/** Whether both sides of the comparison show the same image (the right then reuses the left's tiles). */
export function sameImage(p: Sides): boolean {
  const left = tileSide(p, "left");
  return !!left && JSON.stringify(left) === JSON.stringify(tileSide(p, "right"));
}

/** Why the NDVI difference cannot be shown for the current comparison, or undefined when it can. */
export function differenceBlocked(p: Sides): string | undefined {
  const radar = (l: LayerId) => typeof l === "number" && p.layers[l].type === "sentinel1";
  if (radar(p.activeLayer) || radar(p.compareLayer)) return t("layers.blockedRadar");
  if (p.activeLayer === "base" || p.compareLayer === "base") return t("layers.blockedBase");
  const empty = (l: LayerId) => typeof l === "number" && noYears(p.layers[l], p.end);
  if (empty(p.activeLayer) || empty(p.compareLayer)) return t("layers.noYears");
  if (!tileSide(p, "left") || !tileSide(p, "right")) return t("err.noScene");
  if (sameImage(p)) return t("layers.blockedSame");
  // Sentinel-2 and Landsat NDVI differ systematically, so a cross-sensor difference shows a false change everywhere.
  const sensor = (l: LayerId, scene?: Scene) => (typeof l === "number" ? p.layers[l].type : scene?.sensor);
  if (sensor(p.activeLayer, p.scene) !== sensor(p.compareLayer, p.compareScene)) return t("layers.blockedSensor");
}

/** Fetches the NDVI change from the left side to the right; enable it only while `differenceBlocked` is undefined (both sides then have an image). */
export function useDifferenceTiles(options?: ApiOptions) {
  const p = usePlot();
  const { plot, start, end } = p;
  const left = tileSide(p, "left");
  const right = tileSide(p, "right");
  return useApi<TileResponse>(
    (signal) => postApi("tiles/difference", { plot, start, end, left, right }, signal),
    [JSON.stringify([left, right]), plot],
    options,
  );
}
