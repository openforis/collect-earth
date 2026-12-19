import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import LinearProgress from "@mui/material/LinearProgress";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import L from "leaflet";
import { isMac, leafletWheelZoomOnlyWithCtrl } from "@shared/wheelZoom";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import { formatText, type SampleFileCheck } from "../../settings";
import { serverText } from "../../serverTexts";
import { translator, useT } from "../../i18n";
import { SettingField, type SettingFieldProps } from "./SettingField";

// The wheel zooms the map only with Ctrl held: scrolling the settings over the map zoomed it, which people did not expect
leafletWheelZoomOnlyWithCtrl(L, () => translator(document.documentElement.lang || "en")(isMac() ? "zoom.wheelHintMac" : "zoom.wheelHint"));

interface Props extends SettingFieldProps {
  /** What the server found in the file at the path, null while none was checked */
  check: SampleFileCheck | null;
  checking: boolean;
  /** The check itself failed (the server could not be reached) */
  checkError: string | null;
  /**
   * Opens a plot of the file for assessment (the plots map's form), or why it cannot now: the file shown is not the
   * one applied, or other settings are changed and not applied
   */
  assess: ((id: string) => void) | "notThisFile" | "applyFirst";
}

/**
 * The plots file of the project: its path, and what the server found in it (POST /api/settings/sampleFile): how
 * many plots, its columns against the survey's, the problems, the first rows and a map of where the plots are.
 */
export function SampleFileCard({ check, checking, checkError, assess, ...field }: Props) {
  const s = (key: string) => serverText(field.texts, key);
  const columns = check ? (check.foundColumns.length ? check.foundColumns : check.expectedColumns) : [];
  const width = Math.max(columns.length, ...(check?.rows.map((r) => r.length) ?? [0]));
  const wrongCells = new Set<string>();
  for (const problem of check?.problems ?? []) {
    if (Array.isArray(problem.details)) {
      for (const cell of problem.details as { row: number; column: number }[]) wrongCells.add(cell.row + ":" + cell.column);
    }
  }
  return (
    <Stack spacing={2} data-testid="sample-file">
      <SettingField {...field} />
      {/* Collect Earth takes no other coordinate system than WGS84 degrees, and converts none */}
      <Typography variant="caption" color="text.secondary" data-testid="sample-file-wgs84">{s("SettingsPage.sampleFile.wgs84")}</Typography>
      {checking && <LinearProgress aria-label={s("SettingsPage.sampleFile.checking")} />}
      {checkError && <Alert severity="warning">{formatText(s("SettingsPage.sampleFile.checkFailed"), checkError)}</Alert>}
      {check && !checking && (
        <Stack spacing={1.5}>
          {check.problems.map((p) => (
            <Alert key={p.code} severity={p.blocking ? "error" : "warning"} sx={{ whiteSpace: "pre-line" }}>{p.message}</Alert>
          ))}
          {check.exists && (
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
              <Chip label={formatText(s("SettingsPage.sampleFile.plots"), check.plots)} color="primary" variant="outlined" size="small" />
              {check.foundColumns.length === 0 && <Chip label={s("SettingsPage.sampleFile.noHeader")} size="small" />}
            </Stack>
          )}
          {check.exists && check.expectedColumns.length > 0 && (
            <Typography variant="caption" color="text.secondary">
              {s("SettingsPage.sampleFile.expected")}: {check.expectedColumns.join(", ")}
            </Typography>
          )}
          {check.rows.length > 0 && (
            <Paper variant="outlined" sx={{ overflow: "auto", maxHeight: 280 }}>
              <Table size="small" stickyHeader aria-label={s("SettingsPage.sampleFile.preview")}>
                <TableHead>
                  <TableRow>
                    {Array.from({ length: width }, (_, i) => <TableCell key={i}>{columns[i] ?? ""}</TableCell>)}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {check.rows.map((row, r) => (
                    <TableRow key={r}>
                      {Array.from({ length: width }, (_, c) => (
                        <TableCell key={c} sx={wrongCells.has((r + 1) + ":" + (c + 1)) ? { bgcolor: "error.main", color: "error.contrastText" } : undefined}>
                          {row[c] ?? ""}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Paper>
          )}
          {check.points.length > 0 && <DotMap points={check.points} ids={check.pointIds ?? []} label={s("SettingsPage.sampleFile.map")} assess={assess} />}
        </Stack>
      )}
    </Stack>
  );
}

/** The satellite base map: Esri's World Imagery, which needs no key */
const SATELLITE = {
  url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
  attribution: "Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community",
};

/** Esri's tiles go to zoom 19 in most places; the plots of a file are seldom closer together than that */
const MAX_ZOOM = 19;

/**
 * The plots as dots, framed on them, over the satellite images or a street map (the control at the top right). A click
 * on a plot says its id and offers to assess it in Collect Earth, when the file shown is the one the plots map has.
 */
function DotMap({ points, ids, label, assess }: { points: [number, number][]; ids: string[]; label: string; assess: Props["assess"] }) {
  const t = useT();
  const element = useRef<HTMLDivElement>(null);
  // The popup is built once per plot clicked, with what holds now: kept out of the map's own effect, which would draw
  // the map again
  const latest = useRef({ t, assess });
  latest.current = { t, assess };
  useEffect(() => {
    if (!element.current) return;
    const map = L.map(element.current, { preferCanvas: true, attributionControl: true });
    const satellite = L.tileLayer(SATELLITE.url, { maxZoom: MAX_ZOOM, attribution: SATELLITE.attribution }).addTo(map);
    const streets = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: MAX_ZOOM, attribution: "&copy; OpenStreetMap contributors" });
    L.control.layers({ [latest.current.t("plotMap.satellite")]: satellite, [latest.current.t("plotMap.map")]: streets }, undefined, { position: "topright" }).addTo(map);
    const renderer = L.canvas({ padding: 0.5, tolerance: 4 });
    // only points that are degrees: a file in another system would send the map to nowhere
    const placed: [number, number][] = [];
    points.forEach((p, i) => {
      const [lat, lon] = p;
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
      placed.push(p);
      const marker = L.circleMarker(p, { renderer, radius: 4, weight: 1, color: "#5d4a00", fillColor: "#fbc02d", fillOpacity: 0.9 }).addTo(map);
      const id = ids[i];
      if (id !== undefined) marker.bindPopup(() => popupOf(id, latest.current.t, latest.current.assess, () => map.closePopup()));
    });
    if (placed.length > 1) map.fitBounds(L.latLngBounds(placed), { padding: [16, 16], maxZoom: 15 });
    else if (placed.length === 1) map.setView(placed[0], 15);
    else map.setView([0, 0], 1);
    return () => void map.remove();
  }, [points, ids]);
  return (
    <Box>
      <Typography variant="caption" color="text.secondary">
        {label}{ids.length > 0 && ` · ${t("plotMap.hint")}`}
      </Typography>
      <Box ref={element} role="img" aria-label={label} data-testid="dot-map" sx={{ width: "100%", height: 440, borderRadius: 1, overflow: "hidden" }} />
    </Box>
  );
}

/**
 * The popup of a plot: its id, and "Assess this plot" or why not now. Built with the DOM, the id as text: it comes from
 * the user's file and is never read as HTML.
 */
function popupOf(id: string, t: ReturnType<typeof useT>, assess: Props["assess"], close: () => void): HTMLElement {
  const box = document.createElement("div");
  box.setAttribute("data-testid", "plot-popup");
  box.style.cssText = "display:flex;flex-direction:column;gap:8px;min-width:160px;font:inherit";
  const title = document.createElement("strong");
  title.textContent = t("plotMap.plot", { id });
  box.appendChild(title);
  if (typeof assess === "function") {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = t("plotMap.assess");
    button.setAttribute("data-testid", "plot-popup-assess");
    button.style.cssText = "cursor:pointer;border:0;border-radius:6px;padding:6px 10px;background:#587F2E;color:#fff;font:inherit;font-weight:600";
    button.addEventListener("click", () => { close(); assess(id); });
    box.appendChild(button);
  } else {
    const why = document.createElement("span");
    why.textContent = t(assess === "notThisFile" ? "plotMap.notThisFile" : "plotMap.applyFirst");
    why.style.cssText = "opacity:.75;font-size:12px";
    box.appendChild(why);
  }
  return box;
}
