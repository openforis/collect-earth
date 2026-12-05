import Typography from "@mui/material/Typography";
import { useEffect, useMemo, useState } from "react";
import { getMapPlots, type AnalysisModel, type MapPlots } from "../../api";
import { mapPlotsSql } from "../../analysisInsights";
import type { Filter } from "../../analysisQuestion";
import { valueColour } from "../../analysisColors";
import type { Cube } from "../../analysisView";
import { useApp } from "../../appContext";
import { formatNumber } from "../../format";
import { useT } from "../../i18n";
import { navigate, pathFor } from "../../router";
import { DotMap, LegendRow, type Dot } from "../DotMap";

/** Values in the legend at most; the others are still drawn in their colours. */
const LEGEND = 8;

/**
 * The plots behind the view on a map, each a dot in the colour of its value of the view's first row field (the
 * chart's colours), a popup with the plot and a link to its page. The places come from the project's map
 * (GET /map/plots); the plots from DuckDB, with the view's filters.
 */
export function AnalysisMap({
  projectId,
  model,
  cube,
  filters,
  colour,
  query,
  plotLinks,
}: {
  projectId: string;
  model: AnalysisModel;
  cube: Cube;
  filters: Filter[];
  colour: string | null;
  query: (sql: string) => Promise<Record<string, unknown>[]>;
  plotLinks: boolean;
}) {
  const t = useT();
  const { language } = useApp();
  const [places, setPlaces] = useState<MapPlots | null>(null);
  const [rows, setRows] = useState<{ plot: string; value: string | null }[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  // the view's query has its own error, cleared at each new query, so a success does not hide a failure of the map
  const [queryError, setQueryError] = useState<unknown>(null);
  const filtersKey = JSON.stringify(filters);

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

  // the plots of the view
  useEffect(() => {
    setQueryError(null);
    const sql = mapPlotsSql(cube, colour, filters);
    if (!sql) return;
    let live = true;
    query(sql).then(
      (r) => live && setRows(r.map((x) => ({ plot: String(x.plot), value: x.value === null || x.value === undefined ? null : String(x.value) }))),
      (e: unknown) => live && setQueryError(e),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cube, colour, filtersKey, query]);

  const byName = useMemo(() => new Map(cube.columns.map((c) => [c.name, c])), [cube]);
  const field = colour ? byName.get(colour) : undefined;
  const indexOf = useMemo(() => new Map((places?.plots ?? []).map((p, i) => [p, i])), [places]);
  const placed = useMemo(() => (rows ?? []).map((r) => ({ ...r, i: indexOf.get(r.plot) })).filter((r): r is typeof r & { i: number } => r.i !== undefined), [rows, indexOf]);

  const popup = (plot: string, label: string, field: string | null, value: string | null) => {
    const root = document.createElement("div");
    root.style.font = "14px/1.4 Poppins, sans-serif";
    const title = document.createElement("strong");
    title.textContent = t("map.popupPlot", { plot: label });
    root.appendChild(title);
    if (field) {
      const line = document.createElement("div");
      line.textContent = `${field}: ${value ?? t("analysis.noAnswer")}`;
      root.appendChild(line);
    }
    if (plotLinks) {
      const link = document.createElement("a");
      const path = pathFor({ name: "plot", projectId, plot });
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

  // the dots (once the places and the plots of the view are both read)
  const dots = useMemo<Dot[] | null>(
    () =>
      places && rows
        ? placed.map((r) => ({
            at: [places.lat[r.i], places.lon[r.i]],
            fill: valueColour(field, r.value, model),
            popup: () => popup(r.plot, places.names?.[r.i] || r.plot, colour, r.value),
          }))
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [places, placed],
  );

  const legend = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of placed) counts.set(r.value ?? "", (counts.get(r.value ?? "") ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]).slice(0, LEGEND);
  }, [placed]);

  return (
    <DotMap dots={dots} label={t("analysis.map.label")} error={error ?? queryError}>
      <Typography variant="caption" sx={{ fontWeight: 700, display: "block" }}>
        {placed.length ? t("analysis.map.count", { count: formatNumber(placed.length, language) }) : t("analysis.map.none")}
      </Typography>
      {field && legend.map(([value, n]) => <LegendRow key={value} colour={valueColour(field, value || null, model)} label={value || t("analysis.noAnswer")} count={n} />)}
    </DotMap>
  );
}
