import { NO_ANSWER_COLOUR, PALETTE } from "./analysisColors";

// The sampling design on a map (Setup › Plots): each plot a dot in the colour of its plot file.

/** Files in the legend at most; the others are still drawn in their colours. */
export const LEGEND_FILES = 8;

/** The colour of a plot file by its index in the map's files; -1 (a plot in several files) is grey. */
export function fileColour(index: number): string {
  return index < 0 ? NO_ANSWER_COLOUR : PALETTE[index % PALETTE.length];
}

/** The legend's rows: each file's index (-1 for several files) with its plots on the map, most plots first. */
export function fileLegend(file: ArrayLike<number>): { index: number; count: number }[] {
  const counts = new Map<number, number>();
  for (let i = 0; i < file.length; i++) counts.set(file[i], (counts.get(file[i]) ?? 0) + 1);
  return [...counts]
    .map(([index, count]) => ({ index, count }))
    .sort((a, b) => b.count - a.count || a.index - b.index)
    .slice(0, LEGEND_FILES);
}
