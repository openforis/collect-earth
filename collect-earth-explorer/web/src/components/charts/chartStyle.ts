import type { Config, Data, Layout } from "plotly.js";
import type { Point } from "../../lib/csv";
import { lang, t } from "../../lib/i18n";

/** What SeriesChart and CcdcChart share: the Plotly config, the base layout and the site colours. */

const FONT = "Poppins, sans-serif";
const TICK = "#8a857b";

export const CONFIG: Partial<Config> = {
  displaylogo: false,
  responsive: true,
  displayModeBar: "hover",
  modeBarButtonsToRemove: ["toImage", "sendChartToCloud", "lasso2d","select2d", "zoomIn2d", "zoomOut2d", "autoScale2d"],
  // Registered in Plot.tsx: month and day names on the axes and in hovers, the toolbar's tooltips.
  locale: lang,
};

/** Plotly treats a JS Date as local time; an ISO string is unambiguous UTC. */
export const iso = (ms: number) => new Date(ms).toISOString();

/**
 * A fresh layout per call: Plotly writes the user's zoom into the layout it is given,
 * so two charts must never share the axis objects.
 */
export function baseLayout(height: number, yRange: [number, number], rangeButtons = true, xEnd?: number): Partial<Layout> {
  const layout: Partial<Layout> = {
    height,
    // The top margin leaves room for the range buttons and the toolbar above the plot.
    margin: { l: 40, r: 10, t: 36, b: 40 },
    paper_bgcolor: "rgba(0,0,0,0)",
    plot_bgcolor: "rgba(0,0,0,0)",
    font: { family: FONT, size: 11, color: "#626262" },
    xaxis: {
      showgrid: false,
      showline: false,
      zeroline: false,
      ticks: "",
      tickfont: { color: TICK },
      showspikes: true,
      spikemode: "across",
      spikesnap: "data",
      spikethickness: 1,
      spikecolor: "#b9b3a6",
      spikedash: "solid",
      rangeselector: {
        buttons: [
          { count: 1, step: "year", stepmode: "backward", label: t("range.1y") },
          { count: 5, step: "year", stepmode: "backward", label: t("range.5y") },
          { step: "all", label: t("range.all") },
        ],
        x: 0,
        xanchor: "left",
        y: 1.02,
        yanchor: "bottom",
        font: { size: 10 },
        bgcolor: "#f4f1eb",
        activecolor: "#dfe9d3",
        borderwidth: 0,
      },
    },
    yaxis: {
      range: yRange,
      showgrid: true,
      gridcolor: "#eeebe5",
      zeroline: true,
      zerolinecolor: "#d8d2c6",
      zerolinewidth: 1,
      showline: false,
      ticks: "",
      tickfont: { color: TICK },
    },
    hoverlabel: { bgcolor: "#161922", bordercolor: "#161922", font: { family: FONT, size: 11, color: "#fff" } },
    modebar: { bgcolor: "rgba(0,0,0,0)", color: "#a09a8e", activecolor: "#161922" },
    legend: { orientation: "h", y: -0.25, font: { size: 10 } },
    hovermode: "closest",
    uirevision: "keep",
  };
  if (!rangeButtons) delete layout.xaxis!.rangeselector;
  // Plotly pads a marker axis by a share of its span: years of empty future on a 40-year series, which is what the
  // range buttons (counted back from the axis end) then showed. End the axis two weeks after the last date instead.
  if (xEnd !== undefined) (layout.xaxis as Record<string, unknown>).autorangeoptions = { clipmax: iso(xEnd + 14 * 86400000) };
  return layout;
}

/**
 * A ring on each point dated exactly `left` or `right` (the scenes on the map), or nothing; with `sides` (comparing)
 * each ring carries its side's mark above it.
 */
export function selectedRing(points: Point[], left: number | undefined, right?: number, sides = false): Data[] {
  const ps = points.filter((q) => q.date === left || q.date === right);
  if (!ps.length) return [];
  const mark = (d: number) => [d === left && t("chart.leftMark"), d === right && t("chart.rightMark")].filter(Boolean).join(" ");
  return [
    {
      x: ps.map((p) => iso(p.date)),
      y: ps.map((p) => p.value),
      type: "scatter",
      mode: sides ? "markers+text" : "markers",
      marker: { symbol: "circle-open", size: 13, color: "#161922", line: { width: 2, color: "#161922" } },
      ...(sides && {
        text: ps.map((p) => mark(p.date)),
        textposition: "top center",
        // Bold on a white halo (stacked, to be solid): it must read over the series' own points.
        textfont: { size: 12, weight: 700, color: "#161922", shadow: "0 0 2px #fff, 0 0 2px #fff, 0 0 2px #fff, 0 0 2px #fff" },
        // A mark at the plot's edge is drawn in the margin, not cut.
        cliponaxis: false,
      }),
      hoverinfo: "skip",
      showlegend: false,
    },
  ];
}
