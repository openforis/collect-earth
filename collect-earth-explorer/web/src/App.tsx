import { lazy, Suspense, useEffect, useMemo, useState, type ComponentType } from "react";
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
import { NO_PLOT, parsePlotUrl, type PlotParams } from "./lib/urlParams";
import { resolveConfig } from "./lib/config";
import type { CardProps } from "./lib/folds";
import Summary from "./components/Summary";
import ErrorBoundary from "./components/ErrorBoundary";
import { t, type Key } from "./lib/i18n";
import { endForSession, sessionNumber } from "./lib/prefs";

// The chart cards pull in Plotly (several MB): loaded in a separate chunk after the
// map is up, so the first paint does not wait for it.
// One component per catalogue chart type.
const CARDS: Record<string, ComponentType<CardProps>> = {
  ccdc: lazy(() => import("./components/charts/CcdcCard")),
  "landsat-series": lazy(() => import("./components/charts/LandsatNdviCard")),
  "sentinel2-series": lazy(() => import("./components/charts/Sentinel2NdviCard")),
  "hls-series": lazy(() => import("./components/charts/HlsCard")),
  modis: lazy(() => import("./components/charts/ModisCard")),
  "sentinel1-series": lazy(() => import("./components/charts/Sentinel1Card")),
  precipitation: lazy(() => import("./components/charts/PrecipitationCard")),
  "forest-loss": lazy(() => import("./components/charts/ForestLossCard")),
};
// The landing page is rare: its help and texts stay out of this chunk.
const WelcomeHelp = lazy(() => import("./components/WelcomeHelp"));
// Likewise the "how to use" guide, shown during a person's first collection sessions and by the Help button.
const Guide = lazy(() => import("./components/Guide"));
const GUIDE_KEY = "explorer.guide";
const GUIDE_SESSIONS = 3;

/** One line of the map status box: `none` for a side without imagery, else loading / error (with Retry when retryable) / the layer label. */
function TileStatus({ side, tiles, none }: { side?: string; tiles: ApiState<TileResponse>; none?: string }) {
  const text =
    tiles.status === "loading"
      ? t("tile.loading")
      : tiles.status === "error"
        ? t("tile.failed", { error: errorText(tiles.error) })
        : tiles.data && tileLabel(tiles.data.label);
  return (
    <div>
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
  const closeGuide = () => {
    endForSession(GUIDE_KEY);
    setGuide(false);
  };
  return (
    <div className="viewer">
      <div className="map-pane">
        {showDifference ? (
          <MapView key="difference" plot={plot} home={home} tileUrl={change.data?.tileUrl} />
        ) : compare ? (
          <CompareMap key="compare" plot={plot} home={home} leftTileUrl={tiles.data?.tileUrl} rightTileUrl={right.data?.tileUrl} />
        ) : (
          <MapView key="single" plot={plot} home={home} tileUrl={tiles.data?.tileUrl} onMap={setMap} />
        )}
        <LayersPanel />
        {map && !compare && <RedrawControl map={map} />}
        <div className="map-status">
          {showDifference ? (
            <TileStatus tiles={change} />
          ) : (
            <>
              <TileStatus side={compare ? t("map.left") : undefined} tiles={tiles} none={none("left")} />
              {compare && <TileStatus side={t("map.right")} tiles={right} none={none("right")} />}
            </>
          )}
        </div>
      </div>
      <aside className="side-pane">
        {/* One row, so the pane's height goes to the charts: the emblem alone (the tab's icon) stands for the logo. */}
        <header className="brand">
          <a href="https://collectearth.org" target="_blank" rel="noreferrer">
            <img src="/favicon.svg" alt="Collect Earth · Open Foris" title="Collect Earth Explorer" width="28" height="28" />
          </a>
          <div className="plot-head">
            <h2>{t("plot.title", { id: plotId || t("plot.noId") })}</h2>
            <span className="dates">{t("plot.dates", { start, end })}</span>
          </div>
          <button className="guide-toggle" aria-expanded={guide} onClick={guide ? closeGuide : () => setGuide(true)}>
            {t("guide.help")}
          </button>
        </header>
        {notices.length > 0 && (
          <p className="config-notice">{t("config.ignored", { notices: notices.join(" ") })}</p>
        )}
        {guide && (
          <Suspense fallback={null}>
            <Guide onClose={closeGuide} />
          </Suspense>
        )}
        <Summary />
        <Suspense fallback={<div className="chart-placeholder">{t("charts.loading")}</div>}>
          {charts.map((c, i) => {
            const Card = CARDS[c.type];
            return (
              Card && (
                <div key={i} id={`chart-${i}`}>
                  <ErrorBoundary fallback={<div className="chart-placeholder">{t("charts.failed")}</div>}>
                    <Card params={c.params} index={i} />
                  </ErrorBoundary>
                </div>
              )
            );
          })}
        </Suspense>
      </aside>
    </div>
  );
}

// Shown when the page is opened without a plot, so the app can be tried without Collect Earth.
const SAMPLE_PLOTS: [name: Key, lon: number, lat: number][] = [
  ["sample.belize", -88.75, 17.25],
  ["sample.rondonia", -63.0, -10.0],
  ["sample.kenya", 37.0, -0.4],
];
const sampleHref = (name: string, lon: number, lat: number) =>
  `?geoJson=${encodeURIComponent(JSON.stringify({ type: "Point", coordinates: [lon, lat] }))}&plot_id=${encodeURIComponent(name)}`;

// The latest year a configuration may name; read when the page loads (not during render, which must stay pure).
const THIS_YEAR = new Date().getUTCFullYear();

/** The page without a plot, or with one that cannot be read or shown. */
function Welcome({ noPlot }: { noPlot: boolean }) {
  return (
    <div className="welcome">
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
          <WelcomeHelp />
        </Suspense>
      </div>
    </div>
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
