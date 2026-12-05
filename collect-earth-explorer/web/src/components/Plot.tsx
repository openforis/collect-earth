import { lazy, Suspense } from "react";
import type { PlotParams } from "react-plotly.js";
import { t } from "../lib/i18n";

// Plotly (about 1.2 MB) downloads beside the chart cards, not before them: a card asks for its data meanwhile.
const plotly = import("./PlotlyPlot");
// A failed download shows when a chart draws (the card's ErrorBoundary), not as an unhandled rejection here.
plotly.catch(() => {});
const Lazy = lazy(() => plotly);

/** A Plotly chart; until Plotly is there, a box of the chart's own size, so nothing jumps when it draws. */
export default function Plot(props: PlotParams) {
  return (
    <Suspense fallback={<div className="chart-placeholder" style={props.style}>{t("charts.loading")}</div>}>
      <Lazy {...props} />
    </Suspense>
  );
}
