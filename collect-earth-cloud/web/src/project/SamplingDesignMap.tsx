import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Typography from "@mui/material/Typography";
import { useEffect, useMemo, useState } from "react";
import { getMapPlots, type MapPlots } from "../api";
import { useApp } from "../appContext";
import { DotMap, LegendRow, type Dot } from "../components/DotMap";
import { formatNumber } from "../format";
import { useT } from "../i18n";
import { fileColour, fileLegend } from "../samplingMapView";
import { SamplingDesignDownload } from "./SamplingDesignDownload";

/** Every plot of the project on a map, each in the colour of its plot file; read when the dialog opens. */
export function SamplingDesignMap({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const t = useT();
  const { language } = useApp();
  const [data, setData] = useState<MapPlots | null>(null);
  const [loading, setLoading] = useState({ loaded: 0, total: 0 });
  const [error, setError] = useState<unknown>(null);
  const n = (x: number) => formatNumber(x, language);

  useEffect(() => {
    let stopped = false;
    getMapPlots(projectId, {}, (loaded, total) => !stopped && setLoading({ loaded, total }), () => stopped).then(
      (m) => !stopped && setData(m),
      (e: unknown) => !stopped && setError(e),
    );
    return () => {
      stopped = true;
    };
  }, [projectId]);

  const fileOf = (i: number) => data?.file?.[i] ?? -1;
  const fileName = (index: number) => (index < 0 ? t("plots.mapSeveral") : (data?.files[index]?.filename ?? ""));

  const dots = useMemo<Dot[] | null>(() => {
    if (!data) return null;
    return Array.from({ length: data.total }, (_, i) => ({
      at: [data.lat[i], data.lon[i]],
      fill: fileColour(fileOf(i)),
      popup: () => {
        const root = document.createElement("div");
        root.style.font = "14px/1.4 Poppins, sans-serif";
        const title = document.createElement("strong");
        title.textContent = t("map.popupPlot", { plot: data.names?.[i] || data.plots[i] });
        const line = document.createElement("div");
        line.textContent = `${t("plots.file")}: ${fileName(fileOf(i))}`;
        root.append(title, line);
        return root;
      },
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  const legend = useMemo(() => (data ? fileLegend(data.file ?? new Int32Array(data.total).fill(-1)) : []), [data]);

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="lg" aria-labelledby="sampling-map-title">
      <DialogTitle id="sampling-map-title">{t("plots.mapTitle")}</DialogTitle>
      <DialogContent>
        {!data && !error && (
          <Typography variant="body2" color="text.secondary" role="status" sx={{ mb: 1 }}>
            {loading.total > 0 ? t("map.loading", { loaded: n(loading.loaded), total: n(loading.total) }) : t("map.loadingStart")}
          </Typography>
        )}
        <Box sx={{ height: "65vh" }}>
          <DotMap dots={dots} label={t("map.label")} error={error} progress={loading.total > 0 ? (100 * loading.loaded) / loading.total : undefined}>
            <Typography variant="caption" sx={{ fontWeight: 700, display: "block" }}>
              {data && data.total ? t("analysis.map.count", { count: n(data.total) }) : t("analysis.map.none")}
            </Typography>
            {legend.map((row) => (
              <LegendRow key={row.index} colour={fileColour(row.index)} label={fileName(row.index)} count={row.count} />
            ))}
          </DotMap>
        </Box>
        {data?.unsupportedSrs !== undefined ? (
          <Typography variant="body2" sx={{ mt: 1.5 }}>{t("plots.mapUnsupportedSrs", { srs: data.unsupportedSrs })}</Typography>
        ) : data && data.notOnMap > 0 ? (
          <Typography variant="body2" sx={{ mt: 1.5 }}>{t("map.notOnMap", { n: n(data.notOnMap) })}</Typography>
        ) : null}
      </DialogContent>
      <DialogActions sx={{ justifyContent: "space-between" }}>
        <SamplingDesignDownload projectId={projectId} variant="text" />
        <Button onClick={onClose}>{t("common.close")}</Button>
      </DialogActions>
    </Dialog>
  );
}
