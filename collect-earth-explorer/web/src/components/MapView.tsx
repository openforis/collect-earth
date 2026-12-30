import { useEffect, useRef, type RefObject } from "react";
import {
  Map as MlMap,
  NavigationControl,
  ScaleControl,
  type StyleSpecification,
  type RasterTileSource,
  type GeoJSONSource,
  setWorkerUrl,
} from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { polygonBounds, type Polygon } from "../lib/urlParams";
import { MAP_LOCALE } from "../lib/i18n";

// MapLibre looks for its worker file next to its own module; bundled, that file does not exist and the plot
// outline (the only non-raster layer) silently never draws. Ship the worker as an asset and point at it.
setWorkerUrl(workerUrl);

export const BASE_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    esri: {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      attribution: "Esri, Maxar, Earthstar Geographics",
      maxzoom: 19,
    },
  },
  layers: [{ id: "esri", type: "raster", source: "esri" }],
};

export const IMAGERY_SOURCE = "imagery";
export const IMAGERY_ATTRIBUTION = "Google Earth Engine, Copernicus Sentinel-1/2, USGS Landsat";
const OUTLINE_LAYER = "plot-outline";

/**
 * Points the imagery raster layer at `tileUrl`, keeping the plot outline on top.
 * An existing source is updated in place (so the old tiles stay visible until the
 * new ones arrive); it is only removed when `tileUrl` is undefined and only added
 * when missing.
 */
export function setImagery(map: MlMap, tileUrl: string | undefined) {
  const existing = map.getSource<RasterTileSource>(IMAGERY_SOURCE);
  if (!tileUrl) {
    if (map.getLayer(IMAGERY_SOURCE)) map.removeLayer(IMAGERY_SOURCE);
    if (existing) map.removeSource(IMAGERY_SOURCE);
    return;
  }
  if (existing) {
    existing.setTiles([tileUrl]);
    return;
  }
  map.addSource(IMAGERY_SOURCE, {
    type: "raster",
    tiles: [tileUrl],
    tileSize: 256,
    // Deeper tiles add no detail to 10-30 m imagery but each is a fresh Earth Engine computation: overzoom z17 instead.
    // prewarm.ts plotTiles never asks for deeper ones.
    maxzoom: 17,
    attribution: IMAGERY_ATTRIBUTION,
  });
  map.addLayer({ id: IMAGERY_SOURCE, type: "raster", source: IMAGERY_SOURCE }, OUTLINE_LAYER);
}

/** How a map frames a plot: when it opens and on the R key, with fitIn's padding for its box. */
export const FIT = { padding: 80, maxZoom: 16 };

/** The room, in pixels, the plot keeps in a map box too small for FIT's padding. */
const MIN_ROOM = 40;

/**
 * FIT for the map box `el`. MapLibre (6.23) works out a NaN camera, and throws "Invalid LngLat object: (NaN, NaN)" from
 * `new Map`, when the padding leaves exactly no room: a box 160 px high or wide with 80 on each side (Sentry, the viewer).
 * A box too small for FIT gets less padding, still leaving MIN_ROOM for the plot; one smaller than that (hidden, being
 * laid out) gets padding that leaves less than none, which MapLibre takes as "cannot fit": the camera stays where it is,
 * at `plotCamera` when the map opens. A pixel either way from rounding the box's size never leaves exactly none.
 */
export function fitIn(el: HTMLElement | null) {
  const room = el ? Math.min(el.clientWidth, el.clientHeight) : 0;
  if (room >= 2 * FIT.padding + MIN_ROOM) return FIT;
  const padding = room > MIN_ROOM ? Math.floor((room - MIN_ROOM) / 2) : Math.ceil(room / 2) + 1;
  return { ...FIT, padding };
}

/** Where a map opens: framed on `plot` in its box `el`, or, when the box cannot hold it, at the plot's centre. */
export function plotCamera(plot: Polygon, el: HTMLElement | null) {
  const [[west, south], [east, north]] = polygonBounds(plot);
  return {
    center: [(west + east) / 2, (south + north) / 2] as [number, number],
    zoom: FIT.maxZoom,
    bounds: polygonBounds(plot),
    fitBoundsOptions: fitIn(el),
  };
}

/** The R key brings `mapRef`'s map back to `home`, as the page opened. Not with Ctrl/Alt/Meta (reload) or while typing or choosing in a list. */
export function useHomeKey(mapRef: RefObject<MlMap | null>, home: Polygon) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "r" || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLInputElement;
      if (el.isContentEditable || el.tagName === "SELECT" || el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !/^(radio|checkbox|range)$/.test(el.type))) return;
      const map = mapRef.current;
      map?.fitBounds(polygonBounds(home), fitIn(map.getContainer()));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mapRef, home]);
}

const outline = (plot: Polygon) => ({ type: "Feature" as const, geometry: plot, properties: {} });

export function addPlotOutline(map: MlMap, plot: Polygon) {
  map.addSource("plot", { type: "geojson", data: outline(plot) });
  // A dark line one pixel wider on each side, under the yellow one, so the outline shows on bright imagery.
  // It is the lower of the two, so it is the layer the imagery is inserted under.
  map.addLayer({ id: OUTLINE_LAYER, type: "line", source: "plot", paint: { "line-color": "#161922", "line-width": 4 } });
  map.addLayer({ id: OUTLINE_LAYER + "-line", type: "line", source: "plot", paint: { "line-color": "#ffeb3b", "line-width": 2 } });
}

interface Props {
  plot: Polygon;
  /** The plot the R key returns to; `plot` when left out. */
  home?: Polygon;
  tileUrl?: string;
  /** Called with the map once its style has loaded, and with null when it is removed. */
  onMap?: (m: MlMap | null) => void;
}

export default function MapView({ plot, home = plot, tileUrl, onMap }: Props) {
  const el = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MlMap | null>(null);
  // Latest tileUrl, read by the "style.load" handler so the first imagery layer is
  // whatever is current when the style finishes loading.
  const tileUrlRef = useRef(tileUrl);
  tileUrlRef.current = tileUrl;
  const plotRef = useRef(plot);
  plotRef.current = plot;

  // The map is created once per mount and does not follow a new `plot` (the outline does, below); `onMap` is read once.
  /* oxlint-disable react-hooks/exhaustive-deps */
  useEffect(() => {
    let disposed = false;
    const map = new MlMap({
      container: el.current!,
      style: BASE_STYLE,
      ...plotCamera(plot, el.current),
      locale: MAP_LOCALE,
    });
    map.addControl(new NavigationControl(), "top-right");
    map.addControl(new ScaleControl(), "bottom-right");
    // "load" would wait for every background tile in view; sources and layers only need the style.
    map.once("style.load", () => {
      // Under StrictMode the first map is removed before its style loads; a
      // late "style.load" must not touch the removed map or steal mapRef.
      if (disposed) return;
      addPlotOutline(map, plotRef.current);
      mapRef.current = map;
      onMap?.(map);
      setImagery(map, tileUrlRef.current);
    });
    return () => {
      disposed = true;
      mapRef.current = null;
      onMap?.(null);
      map.remove();
    };
  }, []);
  /* oxlint-enable react-hooks/exhaustive-deps */

  // mapRef is only set from the "style.load" handler, so a non-null map always has
  // its style loaded. Do not gate on isStyleLoaded(): in maplibre 6 it is false
  // whenever any source is still fetching tiles, which would drop the swap.
  useEffect(() => {
    if (mapRef.current) setImagery(mapRef.current, tileUrl);
  }, [tileUrl]);

  useHomeKey(mapRef, home);

  // A redrawn plot moves the outline; the view stays where the user is looking.
  useEffect(() => {
    mapRef.current?.getSource<GeoJSONSource>("plot")?.setData(outline(plot));
  }, [plot]);

  return <div ref={el} style={{ position: "absolute", inset: 0 }} />;
}
