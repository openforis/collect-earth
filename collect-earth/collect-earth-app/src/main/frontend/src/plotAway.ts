import { useEffect, useState } from "react";
import { PANEL_MESSAGE } from "./panelDialogs";

/**
 * Whether Google Earth Web shows the plot, as the page of the panel tells it (javascript_plots_map_panel.fmt, from
 * javascript_google_earth_web.fmt): the form is covered while it does not, with the way back to the plot.
 */

/** Asks the page of the panel to take Google Earth Web back to the plot. */
export const BACK_TO_PLOT = { type: PANEL_MESSAGE, backToPlot: true } as const;

/** Whether the plot is out of view, from a message of the panel's page only; null for any other message. */
export function plotAwayOf(e: { source: unknown; data: unknown }, parent: unknown): boolean | null {
  const data = e.data as { type?: unknown; plotAway?: unknown } | null;
  return e.source === parent && data != null && data.type === PANEL_MESSAGE && typeof data.plotAway === "boolean" ? data.plotAway : null;
}

/** Whether the plot is out of view in Google Earth Web; false again when another plot is opened, and without the panel. */
export function usePlotAway(plotId: string | null): boolean {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const now = plotAwayOf(e, window.parent);
      if (now !== null) setAway(now);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  useEffect(() => setAway(false), [plotId]);
  return away;
}
