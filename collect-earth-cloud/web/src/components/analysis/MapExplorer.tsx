import Alert from "@mui/material/Alert";
import Autocomplete from "@mui/material/Autocomplete";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import ListItemText from "@mui/material/ListItemText";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Slider from "@mui/material/Slider";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import Download from "@mui/icons-material/Download";
import GridView from "@mui/icons-material/GridView";
import HighlightAlt from "@mui/icons-material/HighlightAlt";
import Pause from "@mui/icons-material/Pause";
import PlayArrow from "@mui/icons-material/PlayArrow";
import ScatterPlot from "@mui/icons-material/ScatterPlot";
import Layers from "@mui/icons-material/Layers";
import type * as Leaflet from "leaflet";
import { useEffect, useMemo, useRef, useState } from "react";
import { getMapPlots, type AnalysisModel, type MapPlots, type MapTiles } from "../../api";
import { NO_ANSWER_COLOUR, valueColour } from "../../analysisColors";
import {
  cellAnswers,
  changeYears,
  classOf,
  defaultMapColour,
  geojsonOf,
  gridCells,
  KEEP_AT_MOST,
  kmlOf,
  landUseAt,
  mapChange,
  mapColourFields,
  mapFields,
  mapRowsSql,
  mapValue,
  numberClasses,
  regionCells,
  regionsOfGeojson,
  rampColours,
  SHARE_BOUNDS,
  withPlots,
  yearOf,
  type GridCell,
  type MapFeature,
  type Region,
  type RegionCell,
} from "../../analysisMapView";
import { changeChoiceSql, changeFields, pickChange } from "../../analysisInsights";
import type { Filter, Question } from "../../analysisQuestion";
import type { Cube, CubeColumn } from "../../analysisView";
import { useApp } from "../../appContext";
import { formatNumber } from "../../format";
import { useT } from "../../i18n";
import { areaOf, inAreas, MARK_AT_MOST, type Area } from "../../mapSelectView";
import { attributionHtml, CLUSTER_FROM, escapeHtml } from "../../mapView";
import { clusterIcon, loadLeaflet, type LeafletModule } from "../../project/leaflet";
import { navigate, pathFor } from "../../router";
import { saveBlob } from "../../saveBlob";
import { ErrorAlert } from "../ErrorAlert";
import { GROUP_KEYS, GROUP_ORDER } from "./QuestionBar";

/** The choice "the land use, year by year" in the list of what to colour by (no field has this name). */
const CHANGE = "\u0000change";
/** The side of a cell of the grid, on the screen. */
const CELL_PX = 56;
/** Answers in the legend at most; the others are still drawn in their colours. */
const LEGEND = 10;
/** The year moves on by itself this often while playing. */
const PLAY_MS = 1100;
const NONE_SHARE = "#eeeeee";

interface Point {
  plot: string;
  /** Its index in the project's map (its place) */
  i: number;
  /** Its values of the fields read, in their order */
  v: (string | number | null)[];
}

/** A point as it is drawn: its value, its colour, and whether it has changed by the year looked at. */
interface Drawn extends Point {
  value: string | number | null;
  colour: string;
  changed: boolean;
}

interface LegendEntry {
  /** The answer it stands for ("" for none); null for a class of numbers or shares, which cannot be picked out */
  key: string | null;
  label: string;
  colour: string;
  n?: number;
}

/**
 * The analysis's Map tab: the plots of the view on a map, coloured by any question (words: a colour each, the charts';
 * numbers: classes from light to dark), as dots or as a grid of cells, on the street map or on satellite pictures;
 * the land use year by year where the survey asks when it changed; a box drawn on the map keeps only its plots in the
 * analysis; and the map as a picture, or its plots as a file for a GIS. The places come from the project's map
 * (GET /map/plots); the answers from DuckDB, with the view's filters.
 */
export function MapExplorer({
  projectId,
  model,
  cube,
  filters,
  question,
  query,
  plotLinks,
  fileBase,
  onKeep,
  onList,
  regions,
  onRegions,
  pictureRef,
}: {
  projectId: string;
  model: AnalysisModel;
  cube: Cube;
  filters: Filter[];
  question: Pick<Question, "rows" | "columns">;
  query: (sql: string) => Promise<Record<string, unknown>[]>;
  plotLinks: boolean;
  /** The start of the names of the files downloaded */
  fileBase: string;
  /** Keep only these plots in the analysis: the view's filters with them */
  onKeep: (filters: Filter[]) => void;
  /** List the plots these filters keep */
  onList: (filters: Filter[]) => void;
  /** The regions of the boundaries file chosen (kept by the page, so they stay when the tab is left), and the way to choose another */
  regions: Region[] | null;
  onRegions: (regions: Region[]) => void;
  /** Where the page finds the way to take the map's picture (for its report) */
  pictureRef?: { current: (() => Promise<Blob | null>) | null };
}) {
  const t = useT();
  const { info, language } = useApp();
  const element = useRef<HTMLDivElement>(null);
  const leaflet = useRef<{ L: LeafletModule; map: Leaflet.Map; layer: Leaflet.LayerGroup; renderer: Leaflet.Renderer; marks: Leaflet.Renderer; tiles: Leaflet.TileLayer | null } | null>(null);
  const [places, setPlaces] = useState<MapPlots | null>(null);
  /** The plots read, with the fields and filters they were read for: a choice just changed draws nothing until its plots are here */
  const [read, setRead] = useState<{ key: string; points: Point[] } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [ready, setReady] = useState(false);
  const [zoom, setZoom] = useState(2);
  const none = t("analysis.noAnswer");
  const n = (v: number) => formatNumber(v, language);

  // The land use before is the question the data says shows the change best (as the Land use change tab picks it)
  const [before, setBefore] = useState<string | null>(null);
  const change = useMemo(() => {
    const found = mapChange(model, cube);
    return found && before ? { ...found, from: before } : found;
  }, [model, cube, before]);
  const colourFields = useMemo(() => mapColourFields(cube).filter((c) => !c.id.endsWith("#code")).sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group)), [cube]);
  const byName = useMemo(() => new Map(cube.columns.map((c) => [c.name, c])), [cube]);
  const [colour, setColour] = useState<string | null>(() => defaultMapColour(model, cube, question));
  const [style, setStyle] = useState<"dots" | "grid" | "regions">("dots");
  const fileInput = useRef<HTMLInputElement>(null);
  const [base, setBase] = useState<"streets" | "satellite">("streets");
  const [focus, setFocus] = useState<string | null>(null);
  const [year, setYear] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [areas, setAreas] = useState<Area[]>([]);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const changing = colour === CHANGE && change !== null;
  const fields = useMemo(() => mapFields(model, cube, question, changing ? null : colour, changing ? change : null), [model, cube, question, colour, changing, change]);
  const fieldsKey = JSON.stringify(fields);
  const filtersKey = JSON.stringify(filters);
  const readKey = `${fieldsKey}\u0000${filtersKey}`;
  const points = read && read.key === readKey ? read.points : null;
  const field: CubeColumn | undefined = changing ? byName.get(change.to) : colour ? byName.get(colour) : undefined;
  const numeric = !changing && field?.kind === "number";
  const tiles: MapTiles = base === "satellite" && info.mapSatellite ? info.mapSatellite : info.mapTiles;

  // the plots' places, once
  useEffect(() => {
    let stopped = false;
    getMapPlots(projectId, {}, undefined, () => stopped).then(
      (m) => !stopped && setPlaces(m),
      (e: unknown) => !stopped && setError(e),
    );
    return () => {
      stopped = true;
    };
  }, [projectId]);

  // the plots of the view, with their answers
  useEffect(() => {
    const sql = mapRowsSql(cube, fields, filters);
    if (!sql) return;
    let live = true;
    query(sql).then(
      (r) => live && setRead({ key: readKey, points: r.map((x) => ({ plot: String(x.plot), i: -1, v: fields.map((_, k) => mapValue(x[`v${k}`])) })) }),
      (e: unknown) => live && setError(e),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cube, fieldsKey, filtersKey, query]);

  useEffect(() => {
    const found = mapChange(model, cube);
    if (!found) return;
    let live = true;
    const candidates = changeFields(model, cube)
      .map((f) => f.name)
      .filter((name) => name !== found.to);
    query(changeChoiceSql(cube, candidates, found.to, none, [])).then(
      (rows) => live && setBefore(pickChange(candidates, rows[0])),
      () => undefined,
    );
    return () => {
      live = false;
    };
    // chosen once per table
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cube]);

  // other filters: what was drawn on the map goes with the plots it was drawn round
  useEffect(() => {
    setAreas([]);
  }, [filtersKey]);

  // the map
  useEffect(() => {
    let gone = false;
    loadLeaflet().then(
      (L) => {
        if (gone || !element.current) return;
        const renderer = L.canvas({ padding: 0.5 });
        const map = L.map(element.current, { preferCanvas: true, renderer, worldCopyJump: true, minZoom: 1, maxZoom: 19, zoomControl: true });
        map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener noreferrer">Leaflet</a>');
        map.setView([0, 0], 2);
        // What is drawn round the chosen plots, above them, letting clicks through
        const pane = map.createPane("selection");
        pane.style.zIndex = "450";
        pane.style.pointerEvents = "none";
        const marks = L.canvas({ padding: 0.5, pane: "selection" });
        map.on("zoomend", () => setZoom(map.getZoom()));
        leaflet.current = { L, map, renderer, marks, layer: L.layerGroup().addTo(map), tiles: null };
        setReady(true);
      },
      (e: unknown) => !gone && setError(e),
    );
    return () => {
      gone = true;
      leaflet.current?.map.remove();
      leaflet.current = null;
      setReady(false);
    };
  }, []);

  // its background: the street map, or satellite pictures (fetched only once chosen)
  useEffect(() => {
    const lf = leaflet.current;
    if (!ready || !lf) return;
    lf.tiles?.remove();
    lf.map.setMaxZoom(tiles.maxZoom);
    lf.tiles = lf.L.tileLayer(tiles.url, { attribution: attributionHtml(tiles), maxZoom: tiles.maxZoom, referrerPolicy: "strict-origin-when-cross-origin", keepBuffer: 1 }).addTo(lf.map);
    lf.tiles.bringToBack();
  }, [ready, tiles]);

  const indexOf = useMemo(() => new Map((places?.plots ?? []).map((p, i) => [p, i])), [places]);
  const placed = useMemo(() => (points ?? []).map((r) => ({ ...r, i: indexOf.get(r.plot) ?? -1 })).filter((r) => r.i >= 0), [points, indexOf]);

  // the years of the changes, for the slider
  const at = (name: string | null | undefined) => (name ? fields.indexOf(name) : -1);
  const fromAt = changing ? at(change.from) : -1;
  const toAt = changing ? at(change.to) : -1;
  const yearAt = changing ? at(change.year) : -1;
  const text = (v: string | number | null | undefined) => (v === null || v === undefined ? null : String(v));
  const years = useMemo(() => {
    if (!changing || yearAt < 0) return [];
    return changeYears(placed.filter((p) => landUseAt(text(p.v[fromAt]), text(p.v[toAt]), null, null, none).changed).map((p) => yearOf(p.v[yearAt])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed, changing, fromAt, toAt, yearAt, none]);
  const shownYear = years.length ? Math.min(Math.max(year ?? years[years.length - 1], years[0]), years[years.length - 1]) : null;

  // the years go by themselves while playing, and stop at the last
  useEffect(() => {
    if (!playing || years.length === 0) return;
    const timer = window.setInterval(() => {
      setYear((y) => {
        const now = y ?? years[years.length - 1];
        if (now >= years[years.length - 1]) {
          setPlaying(false);
          return now;
        }
        return now + 1;
      });
    }, PLAY_MS);
    return () => window.clearInterval(timer);
  }, [playing, years]);

  // the classes of a field of numbers
  const bounds = useMemo(() => (numeric ? numberClasses(placed.map((p) => p.v[0]).filter((v): v is number => typeof v === "number")) : []), [numeric, placed]);
  const ramp = useMemo(() => rampColours(bounds.length), [bounds]);

  /** Each plot as it is drawn. */
  const drawn: Drawn[] = useMemo(() => {
    const out: Drawn[] = [];
    for (const p of placed) {
      if (changing) {
        const state = landUseAt(text(p.v[fromAt]), text(p.v[toAt]), yearAt >= 0 ? yearOf(p.v[yearAt]) : null, shownYear, none);
        if (onlyChanged && !state.changed) continue;
        out.push({ ...p, value: state.value, changed: state.changed, colour: valueColour(field, state.value, model) });
      } else if (numeric) {
        const v = typeof p.v[0] === "number" ? p.v[0] : null;
        out.push({ ...p, value: v, changed: false, colour: v === null ? NO_ANSWER_COLOUR : ramp[classOf(v, bounds)] });
      } else {
        const v = colour ? text(p.v[0]) : null;
        out.push({ ...p, value: v, changed: false, colour: colour ? valueColour(field, v, model) : "#1565c0" });
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed, changing, numeric, colour, field, model, fromAt, toAt, yearAt, shownYear, onlyChanged, bounds, ramp, none]);

  const keyOf = (v: string | number | null) => (v === null || v === none ? "" : String(v));
  // an answer picked out that the plots no longer have is let go
  const focused = !numeric && focus !== null && drawn.some((d) => keyOf(d.value) === focus) ? focus : null;
  const areal = style === "grid" || (style === "regions" && regions !== null);
  const sharing = areal && focused !== null;
  const shareRamp = useMemo(() => rampColours(SHARE_BOUNDS.length), []);

  const cellColour = (cell: GridCell): string => {
    if (numeric) return cell.numbers ? ramp[classOf(cell.sum / cell.numbers, bounds)] : NO_ANSWER_COLOUR;
    if (focused !== null) {
      const share = (cell.byValue.get(focused) ?? 0) / cell.n;
      return share === 0 ? NONE_SHARE : shareRamp[classOf(share, SHARE_BOUNDS)];
    }
    const top = cellAnswers(cell)[0]?.[0] ?? "";
    return colour ? valueColour(field, top || null, model) : "#1565c0";
  };

  // the plots chosen: those drawn inside the boxes
  const selected = useMemo(() => (places && areas.length ? drawn.filter((d) => inAreas(places.lat[d.i], places.lon[d.i], areas)) : []), [places, drawn, areas]);

  // the plots of each region of the boundaries file
  const byRegion = useMemo(
    () => (style === "regions" && regions && places ? regionCells(drawn.map((d) => ({ lat: places.lat[d.i], lon: places.lon[d.i], value: numeric ? d.value : keyOf(d.value) })), regions) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [style, regions, places, drawn, numeric],
  );
  /** A region's name on the map, with its figure: the share of the answer picked out, or the average of a number. */
  const regionLabel = (cell: RegionCell) => {
    if (!cell.n) return cell.region.name;
    if (numeric) return cell.numbers ? `${cell.region.name}: ${n(Math.round((cell.sum / cell.numbers) * 10) / 10)}` : cell.region.name;
    if (focused !== null) return `${cell.region.name}: ${Math.round(((cell.byValue.get(focused) ?? 0) / cell.n) * 100)}%`;
    return cell.region.name;
  };
  const regionShape = (cell: RegionCell) => cell.region.polygons.map((polygon) => polygon.map((ring) => ring.map(([lon, lat]) => [lat, lon] as [number, number])));

  /** A boundaries file chosen: its regions, or why it cannot be used. */
  const readRegions = async (file: File | undefined) => {
    if (!file) return;
    try {
      const found = regionsOfGeojson(JSON.parse(await file.text()));
      if (found.length === 0) return setNotice(t("analysis.map.regions.bad"));
      onRegions(found);
      setStyle("regions");
    } catch {
      setNotice(t("analysis.map.regions.bad"));
    }
  };

  const fitted = useRef<string | null>(null);
  // the dots, or the cells
  useEffect(() => {
    const lf = leaflet.current;
    if (!ready || !lf || !places || !points) return;
    lf.layer.clearLayers();
    if (fitted.current !== filtersKey && drawn.length) {
      fitted.current = filtersKey;
      lf.map.fitBounds(drawn.map((d) => [places.lat[d.i], places.lon[d.i]] as [number, number]), { padding: [36, 36], maxZoom: 14, animate: false });
    }
    if (byRegion) {
      for (const cell of byRegion.cells) {
        lf.L.polygon(regionShape(cell), { renderer: lf.renderer, weight: 1.5, color: "#37474f", opacity: 0.9, fillColor: cell.n ? cellColour(cell) : "#ffffff", fillOpacity: cell.n ? 0.72 : 0.05 })
          .bindPopup(() => cellPopup(cell))
          // Leaflet writes a text label as HTML, and the region's name comes from the boundaries file
          .bindTooltip(escapeHtml(regionLabel(cell)), { permanent: true, direction: "center", opacity: 0.92 })
          .addTo(lf.layer);
      }
      return;
    }
    if (style === "grid") {
      const cells = gridCells(drawn.map((d) => ({ lat: places.lat[d.i], lon: places.lon[d.i], value: numeric ? d.value : keyOf(d.value) })), lf.map.getZoom(), CELL_PX);
      for (const cell of cells) {
        lf.L.rectangle(
          [
            [cell.south, cell.west],
            [cell.north, cell.east],
          ],
          { renderer: lf.renderer, weight: 1, color: "#ffffff", opacity: 0.9, fillColor: cellColour(cell), fillOpacity: 0.78 },
        )
          .bindPopup(() => cellPopup(cell))
          .addTo(lf.layer);
      }
      return;
    }
    const dots = drawn.map((d) => {
      const faded = focused !== null && keyOf(d.value) !== focused;
      const dot = lf.L.circleMarker([places.lat[d.i], places.lon[d.i]], {
        renderer: lf.renderer,
        radius: d.changed ? 7 : changing ? 5 : 6,
        weight: d.changed ? 2.5 : 1.5,
        color: d.changed ? "#111111" : "#ffffff",
        opacity: faded ? 0.25 : 1,
        fillColor: d.colour,
        fillOpacity: faded ? 0.12 : 0.92,
      });
      return dot.bindPopup(() => plotPopup(d));
    });
    // Many plots are grouped, as on the project's map, and placed a little at a time so the page keeps answering
    if (dots.length >= CLUSTER_FROM) {
      lf.L.markerClusterGroup({
        chunkedLoading: true,
        showCoverageOnHover: false,
        spiderfyOnMaxZoom: false,
        disableClusteringAtZoom: 16,
        maxClusterRadius: 60,
        iconCreateFunction: (cluster) => clusterIcon(lf.L, cluster, language, t),
      })
        .addTo(lf.layer)
        .addLayers(dots);
    } else {
      for (const dot of dots) lf.layer.addLayer(dot);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, places, points, drawn, style, focused, byRegion, style === "grid" ? zoom : 0]);

  // "Select plots": a drag (mouse, pen or finger) draws a box; the map no longer moves with it
  const selectingNow = useRef(selecting);
  selectingNow.current = selecting;
  useEffect(() => {
    const lf = leaflet.current;
    const box = element.current;
    if (!ready || !lf || !box || !selecting) return;
    const { L, map, marks } = lf;
    map.dragging.disable();
    map.boxZoom.disable();
    map.closePopup();
    const cursor = box.style.cursor;
    const touch = box.style.touchAction;
    box.style.cursor = "crosshair";
    box.style.touchAction = "none";
    let drag: { id: number; from: Leaflet.LatLng; x: number; y: number; rect: Leaflet.Rectangle } | null = null;
    const down = (e: PointerEvent) => {
      if (drag || e.button !== 0 || (e.target instanceof Element && e.target.closest(".leaflet-control"))) return;
      e.preventDefault();
      const from = map.mouseEventToLatLng(e);
      const rect = L.rectangle(L.latLngBounds(from, from), { renderer: marks, color: "#000", weight: 2, dashArray: "6 4", fillOpacity: 0.08, interactive: false }).addTo(map);
      drag = { id: e.pointerId, from, x: e.clientX, y: e.clientY, rect };
      try {
        box.setPointerCapture(e.pointerId);
      } catch {
        // the drag still works while the pointer stays on the map
      }
    };
    const move = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      drag.rect.setBounds(L.latLngBounds(drag.from, map.mouseEventToLatLng(e)));
    };
    const end = (e: PointerEvent, cancelled: boolean) => {
      if (!drag || e.pointerId !== drag.id) return;
      const { from, x, y, rect } = drag;
      drag = null;
      rect.remove();
      // A click (barely moved) selects nothing
      if (cancelled || Math.hypot(e.clientX - x, e.clientY - y) < 5) return;
      const area = areaOf(from, map.mouseEventToLatLng(e));
      setAreas((before) => (e.ctrlKey || e.metaKey ? [...before, area] : [area]));
    };
    const up = (e: PointerEvent) => end(e, false);
    const cancel = (e: PointerEvent) => end(e, true);
    box.addEventListener("pointerdown", down);
    box.addEventListener("pointermove", move);
    box.addEventListener("pointerup", up);
    box.addEventListener("pointercancel", cancel);
    return () => {
      box.removeEventListener("pointerdown", down);
      box.removeEventListener("pointermove", move);
      box.removeEventListener("pointerup", up);
      box.removeEventListener("pointercancel", cancel);
      drag?.rect.remove();
      box.style.cursor = cursor;
      box.style.touchAction = touch;
      map.dragging.enable();
      map.boxZoom.enable();
    };
  }, [ready, selecting]);

  // the boxes drawn, and a ring round each plot chosen (up to MARK_AT_MOST: above that, the boxes say it)
  useEffect(() => {
    const lf = leaflet.current;
    if (!ready || !lf || !places || areas.length === 0) return;
    const { L, map, marks } = lf;
    const layers: Leaflet.Layer[] = areas.map((a) =>
      L.rectangle(
        [
          [a.south, a.west],
          [a.north, a.east],
        ],
        { renderer: marks, color: "#000", weight: 2, dashArray: "6 4", fillOpacity: 0.05, interactive: false },
      ),
    );
    if (style === "dots" && selected.length <= MARK_AT_MOST) {
      const ring: Leaflet.CircleMarkerOptions = { renderer: marks, radius: 10, color: "#000", weight: 3, fill: false, interactive: false };
      for (const d of selected) layers.push(L.circleMarker([places.lat[d.i], places.lon[d.i]], ring));
    }
    const group = L.layerGroup(layers).addTo(map);
    return () => {
      group.remove();
    };
  }, [ready, places, areas, selected, style]);

  const line = (root: HTMLElement, content: string, bold = false) => {
    const el = document.createElement(bold ? "strong" : "div");
    el.textContent = content;
    if (bold) el.style.display = "block";
    root.appendChild(el);
  };
  /** A plot's popup: its answers to the fields read, and the way to its page. */
  const plotPopup = (d: Drawn) => {
    const root = document.createElement("div");
    root.style.font = "14px/1.45 Poppins, sans-serif";
    if (selectingNow.current) return root;
    line(root, t("map.popupPlot", { plot: places?.names?.[d.i] || d.plot }), true);
    fields.forEach((f, k) => line(root, `${f}: ${d.v[k] === null ? none : typeof d.v[k] === "number" ? n(d.v[k] as number) : String(d.v[k])}`));
    if (plotLinks) {
      const link = document.createElement("a");
      const path = pathFor({ name: "plot", projectId, plot: d.plot });
      link.href = path;
      link.textContent = t("map.openPlot");
      link.addEventListener("click", (event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        navigate(path);
      });
      root.appendChild(link);
    }
    return root;
  };
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  /** A cell's popup: how many plots, and their answers (or the average of their numbers). */
  const cellPopup = (cell: GridCell) => {
    const root = document.createElement("div");
    root.style.font = "14px/1.45 Poppins, sans-serif";
    if (selectingNow.current) return root;
    line(root, "region" in cell ? t("analysis.map.region.plots", { name: (cell as RegionCell).region.name, count: n(cell.n) }) : t("analysis.map.cell.plots", { count: n(cell.n) }), true);
    if (numeric) {
      if (cell.numbers) line(root, t("analysis.map.cell.mean", { field: colour ?? "", value: n(Math.round((cell.sum / cell.numbers) * 100) / 100) }));
    } else if (colour) {
      for (const [value, count] of cellAnswers(cell).slice(0, 6)) line(root, `${value || none}: ${n(count)} (${percent(count / cell.n)})`);
    }
    return root;
  };

  // the legend: what each colour is, with how many plots
  const legend: { title: string; note: string | null; entries: LegendEntry[]; more: number } = useMemo(() => {
    const title = changing ? (shownYear !== null ? t("analysis.map.year", { year: shownYear }) : change.to) : (colour ?? "");
    if (numeric) {
      const counts = bounds.map(() => 0);
      for (const d of drawn) if (typeof d.value === "number") counts[classOf(d.value, bounds)]++;
      const low = drawn.reduce((m, d) => (typeof d.value === "number" && d.value < m ? d.value : m), Number.POSITIVE_INFINITY);
      const entries = bounds.map((b, i) => ({ key: null, label: i === 0 && low === b ? n(b) : `${i === 0 ? n(low) : `> ${n(bounds[i - 1])}`} – ${n(b)}`, colour: ramp[i], n: counts[i] }));
      const unanswered = drawn.length - counts.reduce((sum, c) => sum + c, 0);
      if (unanswered > 0) entries.push({ key: null, label: none, colour: NO_ANSWER_COLOUR, n: unanswered });
      return { title: areal ? t(style === "regions" ? "analysis.map.region.mean" : "analysis.map.grid.mean", { field: title }) : title, note: null, entries, more: 0 };
    }
    if (sharing) {
      const entries = [{ key: null, label: "0%", colour: NONE_SHARE }, ...SHARE_BOUNDS.map((b, i) => ({ key: null, label: `${i === 0 ? 1 : Math.round(SHARE_BOUNDS[i - 1] * 100) + 1}–${Math.round(b * 100)}%`, colour: shareRamp[i] }))];
      return { title: t(style === "regions" ? "analysis.map.region.share" : "analysis.map.grid.share", { value: focused || none }), note: null, entries, more: 0 };
    }
    const counts = new Map<string, number>();
    for (const d of drawn) counts.set(keyOf(d.value), (counts.get(keyOf(d.value)) ?? 0) + 1);
    const all = [...counts].sort((a, b) => b[1] - a[1]);
    const entries = all.slice(0, LEGEND).map(([value, count]) => ({ key: value, label: value || none, colour: valueColour(field, value || null, model), n: count }));
    const note = !colour ? null : areal ? t(style === "regions" ? "analysis.map.legend.regionHelp" : "analysis.map.legend.gridHelp") : t("analysis.map.legend.focusHelp");
    return { title: areal && colour ? t(style === "regions" ? "analysis.map.region.top" : "analysis.map.grid.top", { field: title }) : title, note, entries, more: Math.max(0, all.length - LEGEND) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawn, changing, shownYear, colour, numeric, sharing, focused, style, areal, bounds, ramp, field, model, none, language]);
  const changedCount = changing ? drawn.filter((d) => d.changed).length : 0;

  // --- what is taken away: the plots as a file, the map as a picture -------------------------------------------------

  const exported = selected.length ? selected : drawn;
  const features = (): MapFeature[] =>
    exported.map((d) => ({
      plot: d.plot,
      name: places?.names?.[d.i] || d.plot,
      lat: places!.lat[d.i],
      lon: places!.lon[d.i],
      properties: Object.fromEntries(fields.map((f, k) => [f, d.v[k]])),
      colour: d.colour,
    }));
  const fileName = `${fileBase} - ${t("analysis.map.file")}`;
  const savePlots = (kind: "geojson" | "kml") => {
    setMenu(null);
    if (kind === "geojson") saveBlob(new Blob([geojsonOf(features())], { type: "application/geo+json" }), `${fileName}.geojson`);
    else saveBlob(new Blob([kmlOf(fileName, features())], { type: "application/vnd.google-earth.kml+xml" }), `${fileName}.kml`);
  };

  /** The map as it is on the screen, as a picture: its background, its plots or cells, its legend and its credits. */
  const savePicture = async () => {
    setMenu(null);
    const blob = await makePicture();
    if (blob) saveBlob(blob, `${fileName}.png`);
  };
  const makePicture = async (): Promise<Blob | null> => {
    const lf = leaflet.current;
    const box = element.current;
    if (!lf || !box || !places) return null;
    setBusy(true);
    try {
      const size = lf.map.getSize();
      const scale = 2;
      const canvas = document.createElement("canvas");
      canvas.width = size.x * scale;
      canvas.height = size.y * scale;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.scale(scale, scale);
      ctx.fillStyle = "#e9ecef";
      ctx.fillRect(0, 0, size.x, size.y);
      // The background's tiles, asked again in a way a picture may hold them; one that is refused is left out
      const frame = box.getBoundingClientRect();
      const tileImages = [...box.querySelectorAll<HTMLImageElement>(".leaflet-tile-pane img.leaflet-tile-loaded")];
      let missing = 0;
      const loaded = await Promise.all(
        tileImages.map(
          (tile) =>
            new Promise<{ img: HTMLImageElement; at: DOMRect } | null>((resolve) => {
              const img = new Image();
              img.crossOrigin = "anonymous";
              img.referrerPolicy = "strict-origin-when-cross-origin";
              img.onload = () => resolve({ img, at: tile.getBoundingClientRect() });
              img.onerror = () => {
                missing++;
                resolve(null);
              };
              img.src = tile.src;
            }),
        ),
      );
      for (const tile of loaded) if (tile) ctx.drawImage(tile.img, tile.at.left - frame.left, tile.at.top - frame.top, tile.at.width, tile.at.height);
      const xy = (lat: number, lon: number) => lf.map.latLngToContainerPoint([lat, lon]);
      if (byRegion) {
        for (const cell of byRegion.cells) {
          ctx.beginPath();
          for (const polygon of cell.region.polygons) {
            for (const ring of polygon) {
              ring.forEach(([lon, lat], k) => {
                const at = xy(lat, lon);
                if (k === 0) ctx.moveTo(at.x, at.y);
                else ctx.lineTo(at.x, at.y);
              });
              ctx.closePath();
            }
          }
          if (cell.n) {
            ctx.globalAlpha = 0.72;
            ctx.fillStyle = cellColour(cell);
            ctx.fill("evenodd");
          }
          ctx.globalAlpha = 0.9;
          ctx.strokeStyle = "#37474f";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      } else if (style === "grid") {
        for (const cell of gridCells(drawn.map((d) => ({ lat: places.lat[d.i], lon: places.lon[d.i], value: numeric ? d.value : keyOf(d.value) })), lf.map.getZoom(), CELL_PX)) {
          const a = xy(cell.north, cell.west);
          const b = xy(cell.south, cell.east);
          ctx.globalAlpha = 0.78;
          ctx.fillStyle = cellColour(cell);
          ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
          ctx.globalAlpha = 0.9;
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1;
          ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
        }
      } else {
        for (const d of drawn) {
          const p = xy(places.lat[d.i], places.lon[d.i]);
          if (p.x < -10 || p.y < -10 || p.x > size.x + 10 || p.y > size.y + 10) continue;
          const faded = focused !== null && keyOf(d.value) !== focused;
          ctx.globalAlpha = faded ? 0.15 : 0.95;
          ctx.beginPath();
          ctx.arc(p.x, p.y, d.changed ? 6 : 5, 0, Math.PI * 2);
          ctx.fillStyle = d.colour;
          ctx.fill();
          ctx.lineWidth = d.changed ? 2.5 : 1.5;
          ctx.strokeStyle = d.changed ? "#111111" : "#ffffff";
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      // the legend
      const font = (weight: number, px: number) => `${weight} ${px}px Poppins, "Segoe UI", sans-serif`;
      const rowsOf = legend.entries.map((e) => `${e.label}${e.n !== undefined ? `  ${n(e.n)}` : ""}`);
      const head = [legend.title, t("analysis.map.count", { count: n(drawn.length) })].filter((x) => x);
      ctx.font = font(600, 13);
      const width = Math.min(size.x - 24, Math.max(...head.map((h) => ctx.measureText(h).width), ...rowsOf.map((r) => ctx.measureText(r).width + 22)) + 24);
      const height = 12 + head.length * 18 + rowsOf.length * 18 + 8;
      const top = size.y - height - 28;
      ctx.fillStyle = "rgba(255,255,255,0.94)";
      ctx.fillRect(12, top, width, height);
      ctx.fillStyle = "#1f2933";
      let y = top + 22;
      for (const h of head) {
        ctx.fillText(h, 24, y, width - 24);
        y += 18;
      }
      ctx.font = font(400, 12);
      legend.entries.forEach((e, i) => {
        ctx.fillStyle = e.colour;
        ctx.beginPath();
        ctx.arc(30, y - 4, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(0,0,0,0.25)";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = "#1f2933";
        ctx.fillText(rowsOf[i], 42, y, width - 54);
        y += 18;
      });
      // the credits the tile source asks for
      ctx.font = font(400, 10);
      const credit = tiles.attribution;
      const cw = ctx.measureText(credit).width + 10;
      ctx.fillStyle = "rgba(255,255,255,0.8)";
      ctx.fillRect(size.x - cw, size.y - 16, cw, 16);
      ctx.fillStyle = "#333333";
      ctx.fillText(credit, size.x - cw + 5, size.y - 5);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (missing > 0) setNotice(t("analysis.map.noTiles"));
      return blob;
    } catch (e) {
      setError(e);
      return null;
    } finally {
      setBusy(false);
    }
  };

  // the page's report asks for the picture of the map as it is now
  useEffect(() => {
    if (!pictureRef) return;
    pictureRef.current = makePicture;
    return () => {
      pictureRef.current = null;
    };
  });

  const keep = () => {
    const kept = withPlots(cube, filters, [...new Set(selected.map((d) => d.plot))]);
    if (kept) onKeep(kept);
    setSelecting(false);
  };
  const list = () => {
    const kept = withPlots(cube, filters, [...new Set(selected.map((d) => d.plot))]);
    if (kept) onList(kept);
  };

  const options = useMemo(() => [...(change ? [CHANGE] : []), ...colourFields.map((c) => c.name)], [change, colourFields]);
  const loading = (!places || !points) && !error;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 440 }}>
      <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap", alignItems: "center", p: 1.5, borderBottom: 1, borderColor: "divider" }}>
        <Autocomplete
          size="small"
          options={options}
          value={colour}
          onChange={(_, v) => {
            setColour(v);
            setFocus(null);
            setPlaying(false);
          }}
          getOptionLabel={(o) => (o === CHANGE ? t("analysis.map.change") : o)}
          groupBy={(o) => (o === CHANGE ? t("analysis.map.changeGroup") : t(GROUP_KEYS[byName.get(o)?.group ?? "survey"]))}
          renderInput={(params) => <TextField {...params} label={t("analysis.map.colourBy")} placeholder={t("analysis.map.noField")} />}
          sx={{ width: { xs: "100%", sm: 320 } }}
        />
        <input ref={fileInput} type="file" accept=".geojson,.json,application/geo+json,application/json" hidden onChange={(e) => { void readRegions(e.target.files?.[0]); e.target.value = ""; }} />
        <ToggleButtonGroup
          size="small"
          exclusive
          value={style === "regions" && !regions ? "dots" : style}
          onChange={(_, v: "dots" | "grid" | "regions" | null) => {
            // Regions need their boundaries: the file is asked for first
            if (v === "regions" && !regions) fileInput.current?.click();
            else if (v) setStyle(v);
          }}
          aria-label={t("analysis.map.style.label")}
        >
          <ToggleButton value="dots" sx={{ gap: 0.75, px: 1.25 }}>
            <ScatterPlot fontSize="small" />
            {t("analysis.map.style.dots")}
          </ToggleButton>
          <ToggleButton value="grid" sx={{ gap: 0.75, px: 1.25 }}>
            <GridView fontSize="small" />
            {t("analysis.map.style.grid")}
          </ToggleButton>
          <ToggleButton value="regions" sx={{ gap: 0.75, px: 1.25 }} title={t("analysis.map.regions.help")}>
            <Layers fontSize="small" />
            {t("analysis.map.style.regions")}
          </ToggleButton>
        </ToggleButtonGroup>
        {info.mapSatellite && (
          <ToggleButtonGroup size="small" exclusive value={base} onChange={(_, v: "streets" | "satellite" | null) => v && setBase(v)} aria-label={t("analysis.map.base.label")}>
            <ToggleButton value="streets" sx={{ px: 1.25 }}>
              {t("analysis.map.base.streets")}
            </ToggleButton>
            <ToggleButton value="satellite" sx={{ px: 1.25 }}>
              {t("analysis.map.base.satellite")}
            </ToggleButton>
          </ToggleButtonGroup>
        )}
        <Tooltip title={t("analysis.map.selectHelp")} describeChild>
          <ToggleButton size="small" value="select" selected={selecting} onChange={() => setSelecting((s) => !s)} sx={{ gap: 0.75, px: 1.25 }}>
            <HighlightAlt fontSize="small" />
            {t("analysis.map.select")}
          </ToggleButton>
        </Tooltip>
        <Box sx={{ flex: 1 }} />
        <Button size="small" startIcon={<Download />} onClick={(e) => setMenu(e.currentTarget)} disabled={loading || busy || drawn.length === 0} aria-haspopup="menu">
          {t("analysis.map.download")}
        </Button>
        <Menu anchorEl={menu} open={menu !== null} onClose={() => setMenu(null)}>
          <MenuItem onClick={() => void savePicture()}>
            <ListItemText primary={t("analysis.map.png")} />
          </MenuItem>
          <MenuItem onClick={() => savePlots("geojson")}>
            <ListItemText primary={t("analysis.map.geojson")} secondary={t(selected.length ? "analysis.map.selected" : "analysis.map.count", { count: n(exported.length) })} />
          </MenuItem>
          <MenuItem onClick={() => savePlots("kml")}>
            <ListItemText primary={t("analysis.map.kml")} secondary={t(selected.length ? "analysis.map.selected" : "analysis.map.count", { count: n(exported.length) })} />
          </MenuItem>
        </Menu>
      </Box>
      {notice && (
        <Alert severity="info" onClose={() => setNotice(null)} sx={{ borderRadius: 0 }}>
          {notice}
        </Alert>
      )}
      <Box sx={{ position: "relative", flex: "1 1 auto", minHeight: 360 }}>
        <Box ref={element} sx={{ position: "absolute", inset: 0 }} aria-label={t("analysis.map.label")} role="region" />
        {(loading || busy) && <LinearProgress sx={{ position: "absolute", top: 0, left: 0, right: 0, zIndex: 1000 }} />}
        {error ? (
          <Box sx={{ position: "absolute", inset: 0, p: 2, zIndex: 1000, bgcolor: "background.paper" }}>
            <ErrorAlert error={error} />
          </Box>
        ) : null}
        {/* the plots chosen, and what to do with them */}
        {(selecting || areas.length > 0) && (
          <Box sx={{ ...PANEL, top: 10, right: 10, maxWidth: 300 }} role="status">
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {areas.length ? t("analysis.map.selected", { count: n(selected.length) }) : t("analysis.map.selectHelp")}
            </Typography>
            {areas.length > 0 && (
              <>
                {selected.length > KEEP_AT_MOST && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                    {t("analysis.map.keepTooMany", { max: n(KEEP_AT_MOST) })}
                  </Typography>
                )}
                <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap", mt: 0.5 }}>
                  <Button size="small" variant="contained" onClick={keep} disabled={selected.length === 0 || selected.length > KEEP_AT_MOST}>
                    {t("analysis.map.keep")}
                  </Button>
                  <Button size="small" onClick={list} disabled={selected.length === 0 || selected.length > KEEP_AT_MOST}>
                    {t("analysis.map.list")}
                  </Button>
                  <Button size="small" color="inherit" onClick={() => setAreas([])}>
                    {t("analysis.map.clear")}
                  </Button>
                </Box>
              </>
            )}
          </Box>
        )}
        {/* the land use year by year: the year looked at */}
        {changing && places && points && (
          <Box sx={{ ...PANEL, left: "50%", transform: "translateX(-50%)", bottom: 24, width: { xs: "calc(100% - 20px)", sm: 460 }, maxWidth: "calc(100% - 20px)" }}>
            {years.length > 1 && shownYear !== null && (
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                <Tooltip title={t(playing ? "analysis.map.pause" : "analysis.map.play")}>
                  <IconButton
                    size="small"
                    aria-label={t(playing ? "analysis.map.pause" : "analysis.map.play")}
                    onClick={() => {
                      if (!playing && shownYear >= years[years.length - 1]) setYear(years[0]);
                      setPlaying((p) => !p);
                    }}
                  >
                    {playing ? <Pause /> : <PlayArrow />}
                  </IconButton>
                </Tooltip>
                <Slider
                  size="small"
                  min={years[0]}
                  max={years[years.length - 1]}
                  step={1}
                  value={shownYear}
                  onChange={(_, v) => {
                    setPlaying(false);
                    setYear(v as number);
                  }}
                  valueLabelDisplay="auto"
                  marks={[
                    { value: years[0], label: String(years[0]) },
                    { value: years[years.length - 1], label: String(years[years.length - 1]) },
                  ]}
                  aria-label={t("analysis.map.yearLabel")}
                  sx={{ mx: 1 }}
                />
                <Typography sx={{ fontWeight: 700, minWidth: 44, textAlign: "right" }}>{shownYear}</Typography>
              </Box>
            )}
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
              <Typography variant="body2" sx={{ flex: "1 1 auto" }}>
                {shownYear !== null ? t("analysis.map.changedBy", { count: n(changedCount), year: shownYear }) : t("analysis.map.changed", { count: n(changedCount) })}
              </Typography>
              <FormControlLabel
                control={<Checkbox size="small" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} />}
                label={<Typography variant="body2">{t("analysis.map.onlyChanged")}</Typography>}
                sx={{ mr: 0 }}
              />
            </Box>
          </Box>
        )}
        {places && points && (
          <Box sx={{ ...PANEL, left: 10, bottom: 24, maxWidth: 280, maxHeight: "70%", overflowY: "auto" }}>
            {legend.title && (
              <Typography variant="caption" sx={{ fontWeight: 700, display: "block" }}>
                {legend.title}
              </Typography>
            )}
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 0.25 }}>
              {drawn.length ? t("analysis.map.count", { count: n(drawn.length) }) : t("analysis.map.none")}
            </Typography>
            {(colour || changing) &&
              legend.entries.map((e, k) => {
                const pick = e.key !== null;
                const on = pick && focused === e.key;
                return (
                  <Box
                    key={e.key ?? `c${k}`}
                    component={pick ? "button" : "div"}
                    type={pick ? "button" : undefined}
                    onClick={pick ? () => setFocus(on ? null : e.key) : undefined}
                    aria-pressed={pick ? on : undefined}
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 1,
                      fontSize: 12,
                      width: "100%",
                      border: 0,
                      background: on ? "rgba(0,0,0,0.08)" : "none",
                      borderRadius: 1,
                      px: 0.5,
                      py: 0.125,
                      textAlign: "left",
                      font: "inherit",
                      color: "inherit",
                      cursor: pick ? "pointer" : "default",
                      opacity: pick && focused !== null && !on && !sharing ? 0.55 : 1,
                      "&:hover": pick ? { background: "rgba(0,0,0,0.06)" } : undefined,
                    }}
                  >
                    <Box sx={{ width: 11, height: 11, borderRadius: areal ? 0.25 : "50%", bgcolor: e.colour, border: "1px solid rgba(0,0,0,0.25)", flexShrink: 0 }} />
                    <Box sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, fontSize: 12 }}>{e.label}</Box>
                    {e.n !== undefined && <Box sx={{ color: "text.secondary", fontSize: 12 }}>{n(e.n)}</Box>}
                  </Box>
                );
              })}
            {byRegion && byRegion.outside > 0 && (
              <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                {t("analysis.map.regions.outside", { count: n(byRegion.outside) })}
              </Typography>
            )}
            {style === "regions" && regions && (
              <Button size="small" onClick={() => fileInput.current?.click()} sx={{ px: 0.5, minWidth: 0 }}>
                {t("analysis.map.regions.change")}
              </Button>
            )}
            {legend.more > 0 && (
              <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                {t("analysis.map.legend.more", { count: n(legend.more) })}
              </Typography>
            )}
            {changing && changedCount > 0 && (
              <Box sx={{ display: "flex", alignItems: "center", gap: 1, fontSize: 12, px: 0.5, mt: 0.25 }}>
                <Box sx={{ width: 11, height: 11, borderRadius: "50%", bgcolor: "#fff", border: "2.5px solid #111", flexShrink: 0 }} />
                <Box sx={{ fontSize: 12 }}>{t("analysis.map.changedMark")}</Box>
              </Box>
            )}
            {focused !== null ? (
              <Button size="small" onClick={() => setFocus(null)} sx={{ mt: 0.25, px: 0.5, minWidth: 0 }}>
                {t("analysis.map.showAll")}
              </Button>
            ) : (
              legend.note && (
                <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.25 }}>
                  {legend.note}
                </Typography>
              )
            )}
          </Box>
        )}
      </Box>
    </Box>
  );
}

/** A panel over the map. */
const PANEL = {
  position: "absolute",
  zIndex: 1000,
  bgcolor: "rgba(255,255,255,0.94)",
  backdropFilter: "blur(4px)",
  borderRadius: 2,
  boxShadow: "0 2px 10px rgba(0,0,0,0.14)",
  px: 1.5,
  py: 1,
} as const;
