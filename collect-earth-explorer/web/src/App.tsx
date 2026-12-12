import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import type { Map as MlMap } from "maplibre-gl";
import { PlotProvider, usePlot, type Side } from "./state/PlotContext";
import MapView from "./components/MapView";
import CompareMap from "./components/CompareMap";
import LayersPanel from "./components/LayersPanel";
import RedrawControl from "./components/RedrawControl";
import { differenceBlocked, sameImage, tileSide, useDifferenceTiles, useLayerTiles } from "./components/LayerSources";
import type { ApiState } from "./hooks/useApi";
import { errorText, isRetryable, tileLabel, whenIdle, type TileResponse } from "./lib/api";
import { warm } from "./lib/prewarm";
import { NO_PLOT, parsePlotUrl, sampleHref, type PlotParams } from "./lib/urlParams";
import { resolveConfig } from "./lib/config";
import type { CardProps } from "./lib/folds";
import Summary from "./components/Summary";
// Drawn with the page (it shows during a person's first sessions, and by Help): arriving later, it pushed the charts down.
import Guide from "./components/Guide";
import CcdcCard from "./components/charts/CcdcCard";
import ForestLossCard from "./components/charts/ForestLossCard";
import IndexSeriesCard from "./components/charts/IndexSeriesCard";
import ModisCard from "./components/charts/ModisCard";
import PrecipitationCard from "./components/charts/PrecipitationCard";
import Sentinel1Card from "./components/charts/Sentinel1Card";
import ErrorBoundary from "./components/ErrorBoundary";
import { t, type Key } from "./lib/i18n";
import { endForSession, sessionNumber, usePref } from "./lib/prefs";

// One component per catalogue chart type. The cards are small and part of the page's own chunk, so each asks for its
// data in the first render, with the map; only Plotly (about 1.2 MB), which draws the answers, is a chunk apart
// (components/Plot.tsx). As lazy chunks the cards came in waves and showed together: on a slow line their requests
// left about 3 s after the map's.
const CARDS: Record<string, ComponentType<CardProps>> = {
  ccdc: CcdcCard,
  "landsat-series": (p) => <IndexSeriesCard type="landsat-series" {...p} />,
  "sentinel2-series": (p) => <IndexSeriesCard type="sentinel2-series" {...p} />,
  "hls-series": (p) => <IndexSeriesCard type="hls-series" {...p} />,
  modis: ModisCard,
  "sentinel1-series": Sentinel1Card,
  precipitation: PrecipitationCard,
  "forest-loss": ForestLossCard,
};
// The landing page is rare: its typical land uses and help stay out of this chunk.
const ShowcasePlots = lazy(() => import("./components/ShowcasePlots"));
const WelcomeHelp = lazy(() => import("./components/WelcomeHelp"));
const GUIDE_KEY = "explorer.guide";
const GUIDE_SESSIONS = 3;

/**
 * One line of the map status box: `none` for a side without imagery, else loading / error (with Retry when retryable) /
 * `label` (a scene's, as the Layers panel names it), else the layer label.
 */
function TileStatus({ side, tiles, none, label }: { side?: string; tiles: ApiState<TileResponse>; none?: string; label?: string }) {
  const text =
    tiles.status === "loading"
      ? t("tile.loading")
      : tiles.status === "error"
        ? t("tile.failed", { error: errorText(tiles.error) })
        : tiles.data && (label ?? tileLabel(tiles.data.label));
  return (
    // A new element for a failure: screen readers announce an alert inserted with its text, not a role added later.
    <div key={tiles.status === "error" ? "error" : "status"} role={tiles.status === "error" ? "alert" : undefined}>
      {side && `${side} `}
      {none ?? text}
      {tiles.status === "error" && isRetryable(tiles.error) && <button onClick={tiles.retry}>{t("retry")}</button>}
    </div>
  );
}

function Viewer() {
  const p = usePlot();
  const { plot, plotId, start, end, compare, difference, charts, notices, home } = p;
  const showDifference = compare && difference && !differenceBlocked(p);
  // While the difference is shown the two sides' own tiles are not needed.
  const tiles = useLayerTiles("left", { enabled: !showDifference });
  const change = useDifferenceTiles({ enabled: showDifference });
  // Both sides the same image (the same request): the right shows the left tiles.
  const sameLayer = compare && sameImage(p);
  // Always mounted (hooks cannot be conditional) but only requested while
  // comparing a different image, so a plain page load costs one tile request, not two.
  const rightOwn = useLayerTiles("right", { enabled: compare && !sameLayer && !showDifference });
  const right = sameLayer ? tiles : rightOwn;
  // A side without imagery says why: the basemap alone, the scene layer waiting for a chart click, or no year in the plot's period.
  const none = (side: Side) => {
    if (tileSide(p, side)) return undefined;
    const layer = side === "left" ? p.activeLayer : p.compareLayer;
    return t(layer === "base" ? "layers.base" : layer === "scene" ? "layers.sceneNone" : "layers.noYears");
  };
  // The single map, once loaded: Redraw polygon is offered there only, not while comparing.
  const [map, setMap] = useState<MlMap | null>(null);
  // Read once per page load: counting the session is a side effect render must not repeat.
  const [guide, setGuide] = useState(() => sessionNumber(GUIDE_KEY) <= GUIDE_SESSIONS);
  const help = useRef<HTMLButtonElement>(null);
  const closeGuide = () => {
    endForSession(GUIDE_KEY);
    setGuide(false);
    help.current?.focus();
  };
  // The side pane folded away for a wider map, remembered between plots; the handle on the map's edge brings it back.
  const [pane, setPane] = usePref("explorer.sidePane", true);
  const title = t("plot.title", { id: plotId || t("plot.noId") });
  useEffect(() => {
    document.title = `${title} · Collect Earth Explorer`;
  }, [title]);
  return (
    <main className={pane ? "viewer" : "viewer pane-folded"}>
      <div className="map-pane">
        {showDifference ? (
          <MapView key="difference" plot={plot} home={home} tileUrl={change.data?.tileUrl} />
        ) : compare ? (
          <CompareMap key="compare" plot={plot} home={home} leftTileUrl={tiles.data?.tileUrl} rightTileUrl={right.data?.tileUrl} />
        ) : (
          <MapView key="single" plot={plot} home={home} tileUrl={tiles.data?.tileUrl} onMap={setMap} />
        )}
        <LayersPanel />
        <button className="pane-toggle" aria-expanded={pane} aria-controls="side-pane" aria-label={t(pane ? "pane.hide" : "pane.show")}
          title={t(pane ? "pane.hide" : "pane.show")} onClick={() => setPane(!pane)}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={pane ? "M6 3l5 5-5 5" : "M10 3L5 8l5 5"} />
          </svg>
        </button>
        {map && !compare && <RedrawControl map={map} />}
        <div className="map-status">
          {showDifference ? (
            <TileStatus tiles={change} />
          ) : (
            <>
              <TileStatus side={compare ? t("map.left") : undefined} tiles={tiles} none={none("left")} label={p.activeLayer === "scene" ? p.scene?.label : undefined} />
              {compare && <TileStatus side={t("map.right")} tiles={right} none={none("right")} label={p.compareLayer === "scene" ? p.compareScene?.label : undefined} />}
            </>
          )}
        </div>
      </div>
      <div className="side-pane" id="side-pane">
        {/* One row, so the pane's height goes to the charts: the emblem alone (the tab's icon) stands for the logo. */}
        <header className="brand">
          <a href="https://collectearth.org" target="_blank" rel="noreferrer">
            <img src="/favicon.svg" alt="Collect Earth · Open Foris" title="Collect Earth Explorer" width="28" height="28" />
          </a>
          <div className="plot-head">
            <h1>{title}</h1>
            <span className="dates">{t("plot.dates", { start, end })}</span>
          </div>
          <button ref={help} className="guide-toggle" aria-expanded={guide} onClick={guide ? closeGuide : () => setGuide(true)}>
            {t("guide.help")}
          </button>
        </header>
        {notices.length > 0 && (
          <p className="config-notice">{t("config.ignored", { notices: notices.join(" ") })}</p>
        )}
        {guide && <Guide onClose={closeGuide} />}
        <Summary />
        {charts.map((c, i) => {
          const Card = CARDS[c.type];
          return (
            Card && (
              <div key={i} id={`chart-${i}`} tabIndex={-1}>
                <ErrorBoundary fallback={<div className="chart-placeholder">{t("charts.failed")}</div>}>
                  <Card params={c.params} index={i} />
                </ErrorBoundary>
              </div>
            )
          );
        })}
      </div>
    </main>
  );
}

// Shown when the page is opened without a plot, so the app can be tried without Collect Earth.
const SAMPLE_PLOTS: [name: Key, lon: number, lat: number][] = [
  ["sample.belize", -88.75, 17.25],
  ["sample.rondonia", -63.0, -10.0],
  ["sample.kenya", 37.0, -0.4],
];

// The latest year a configuration may name; read when the page loads (not during render, which must stay pure).
const THIS_YEAR = new Date().getUTCFullYear();

/** The page without a plot, or with one that cannot be read or shown. */
function Welcome({ noPlot }: { noPlot: boolean }) {
  return (
    <main className="welcome">
      <div className="welcome-box">
        <img src="/logo.png" alt="Collect Earth · Open Foris" width="184" height="80" />
        <h1>Explorer</h1>
        <p>
          {t(noPlot ? "welcome.noPlot" : "welcome.badPlot")} {t("welcome.try")}
        </p>
        <ul>
          {SAMPLE_PLOTS.map(([key, lon, lat]) => (
            <li key={key}>
              <a href={sampleHref(t(key), lon, lat)}>{t(key)}</a>
            </li>
          ))}
        </ul>
        <Suspense fallback={null}>
          <ShowcasePlots />
          <WelcomeHelp />
        </Suspense>
      </div>
    </main>
  );
}

type Parsed =
  | { params: PlotParams; config: ReturnType<typeof resolveConfig>; error?: undefined }
  | { params?: undefined; error: string };

export default function App() {
  const search = window.location.search;
  const hash = window.location.hash;
  // Parsed once per URL: PlotProvider memoises on the params and config objects' identity.
  const parsed = useMemo<Parsed>(() => {
    try {
      const params = parsePlotUrl(search, undefined, hash);
      return { params, config: resolveConfig(params.configText, THIS_YEAR) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [search, hash]);
  // Once this plot's own requests have settled, warm the server's store for the next plot.
  useEffect(() => {
    if (parsed.error !== undefined || !parsed.params.next) return;
    const { params, config } = parsed;
    const next = parsed.params.next;
    whenIdle(() => {
      const pane = document.querySelector(".map-pane")?.getBoundingClientRect();
      void warm(next, params, config, pane?.width ?? 0, pane?.height ?? 0);
    });
  }, [parsed]);
  if (parsed.error !== undefined) return <Welcome noPlot={parsed.error === NO_PLOT} />;
  return (
    <ErrorBoundary fallback={<Welcome noPlot={false} />}>
      <PlotProvider params={parsed.params} config={parsed.config}>
        <Viewer />
      </PlotProvider>
    </ErrorBoundary>
  );
}
