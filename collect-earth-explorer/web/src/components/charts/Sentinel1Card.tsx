import { useFold, type CardProps } from "../../lib/folds";
import ChartCard from "../ChartCard";
import SeriesChart from "./SeriesChart";
import { useApi } from "../../hooks/useApi";
import { postApi } from "../../lib/api";
import { usePlot } from "../../state/PlotContext";
import type { Point } from "../../lib/csv";
import { chartRequest, withYears } from "../../lib/config";
import { t } from "../../lib/i18n";

/** Backscatter in dB: most land lies between -25 and -5. */
const DB_RANGE: [number, number] = [-30, 0];

/** Sentinel-1 backscatter per acquisition; no scene click, as a radar scene cannot be shown on the map yet. */
export default function Sentinel1Card(props: CardProps) {
  const { params } = props;
  const { plot, start, end } = usePlot();
  const band = params.band as string;
  const fold = useFold("sentinel1-series", props);
  const { path, body } = chartRequest({ type: "sentinel1-series", params }, { plot, start, end });
  const state = useApi<{ points: Point[] }>((s) => postApi(path, body, s), [plot, start, end, band], { enabled: fold.live });
  return (
    <ChartCard
      title={withYears(`Sentinel-1 ${band} (dB)`, params)}
      tooltip={t("s1.tooltip")}
      state={state}
      open={fold.open}
      onToggle={fold.toggle}
    >
      {(d) => <SeriesChart points={d.points} name={`Sentinel-1 ${band}`} analyses={params} color="#6a4c93" yRange={DB_RANGE} />}
    </ChartCard>
  );
}
