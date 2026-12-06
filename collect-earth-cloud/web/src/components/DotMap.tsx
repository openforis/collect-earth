import Box from "@mui/material/Box";
import LinearProgress from "@mui/material/LinearProgress";
import type * as Leaflet from "leaflet";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useApp } from "../appContext";
import { formatNumber } from "../format";
import { useT } from "../i18n";
import { attributionHtml, CLUSTER_FROM } from "../mapView";
import { clusterIcon, loadLeaflet, type LeafletModule } from "../project/leaflet";
import { ErrorAlert } from "./ErrorAlert";

/** A plot on the map: its place, its colour and its popup. */
export interface Dot {
  at: [number, number];
  fill: string;
  popup: () => HTMLElement;
}

/**
 * Plots on a map as coloured dots (on a canvas, the server's tiles), grouped from CLUSTER_FROM plots and fitted to them,
 * with a legend box over the map (`children`) once they are placed. `dots` null: still loading (a bar, `progress` its
 * percent when known). `error` covers the map.
 */
export function DotMap({ dots, label, error, progress, children }: { dots: Dot[] | null; label: string; error?: unknown; progress?: number; children?: ReactNode }) {
  const t = useT();
  const { info, language } = useApp();
  const element = useRef<HTMLDivElement>(null);
  const leaflet = useRef<{ L: LeafletModule; map: Leaflet.Map; layer: Leaflet.LayerGroup; renderer: Leaflet.Renderer } | null>(null);
  const [leafletError, setLeafletError] = useState<unknown>(null);
  const [ready, setReady] = useState(false);
  const tiles = info.mapTiles;

  // the map
  useEffect(() => {
    let gone = false;
    loadLeaflet().then(
      (L) => {
        if (gone || !element.current) return;
        const renderer = L.canvas({ padding: 0.5 });
        const map = L.map(element.current, { preferCanvas: true, renderer, worldCopyJump: true, minZoom: 1, maxZoom: tiles.maxZoom, zoomControl: true });
        map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener noreferrer">Leaflet</a>');
        L.tileLayer(tiles.url, { attribution: attributionHtml(tiles), maxZoom: tiles.maxZoom, referrerPolicy: "strict-origin-when-cross-origin", keepBuffer: 1 }).addTo(map);
        map.setView([0, 0], 2);
        leaflet.current = { L, map, renderer, layer: L.layerGroup().addTo(map) };
        setReady(true);
      },
      (e: unknown) => !gone && setLeafletError(e),
    );
    return () => {
      gone = true;
      leaflet.current?.map.remove();
      leaflet.current = null;
      setReady(false);
    };
  }, [tiles]);

  // the dots
  useEffect(() => {
    const lf = leaflet.current;
    if (!ready || !lf || !dots) return;
    lf.layer.clearLayers();
    const markers = dots.map((d, i) => Object.assign(lf.L.circleMarker(d.at, { renderer: lf.renderer, radius: 6, weight: 1.5, color: "#ffffff", fillColor: d.fill, fillOpacity: 0.9 }), { dot: i }));
    let group: Leaflet.FeatureGroup;
    // Many plots are grouped, as on the project's map, and placed a little at a time so the page keeps answering
    if (markers.length >= CLUSTER_FROM) {
      group = lf.L.markerClusterGroup({
        chunkedLoading: true,
        showCoverageOnHover: false,
        spiderfyOnMaxZoom: false,
        disableClusteringAtZoom: 16,
        maxClusterRadius: 60,
        iconCreateFunction: (cluster) => clusterIcon(lf.L, cluster, language, t),
      })
        .addTo(lf.layer)
        .addLayers(markers);
    } else {
      group = lf.L.featureGroup(markers).addTo(lf.layer);
    }
    // One popup, made when a plot is clicked: a popup bound to each plot slowed the map's opening on large projects
    group.on("click", (event: Leaflet.LeafletMouseEvent) => {
      const marker = (event.propagatedFrom ?? event.layer) as { dot?: number } | undefined;
      if (typeof marker?.dot === "number") lf.L.popup().setLatLng(event.latlng).setContent(dots[marker.dot].popup()).openOn(lf.map);
    });
    if (dots.length) lf.map.fitBounds(dots.map((d) => d.at), { padding: [28, 28], maxZoom: 14, animate: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, dots]);

  const shownError = error ?? leafletError;
  return (
    <Box sx={{ position: "relative", height: "100%", minHeight: 320 }}>
      <Box ref={element} sx={{ position: "absolute", inset: 0 }} aria-label={label} role="region" />
      {!dots && !shownError && (
        <LinearProgress variant={progress === undefined ? "indeterminate" : "determinate"} value={progress} sx={{ position: "absolute", top: 0, left: 0, right: 0, zIndex: 1000 }} />
      )}
      {shownError ? (
        <Box sx={{ position: "absolute", inset: 0, p: 2, zIndex: 1000, bgcolor: "background.paper" }}>
          <ErrorAlert error={shownError} />
        </Box>
      ) : null}
      {dots && (
        <Box
          sx={{
            position: "absolute",
            left: 10,
            bottom: 24,
            zIndex: 1000,
            bgcolor: "rgba(255,255,255,0.92)",
            backdropFilter: "blur(4px)",
            borderRadius: 2,
            boxShadow: "0 2px 10px rgba(0,0,0,0.12)",
            px: 1.5,
            py: 1,
            maxWidth: 260,
          }}
        >
          {children}
        </Box>
      )}
    </Box>
  );
}

/** One row of a DotMap's legend: a colour, what it stands for, how many plots. */
export function LegendRow({ colour, label, count }: { colour: string; label: string; count: number }) {
  const { language } = useApp();
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, fontSize: 12 }}>
      <Box sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: colour, flexShrink: 0 }} />
      <Box sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>{label}</Box>
      <Box sx={{ color: "text.secondary" }}>{formatNumber(count, language)}</Box>
    </Box>
  );
}
