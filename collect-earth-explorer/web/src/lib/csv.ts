/** One observation; `cloud` is the scene's cloud cover in percent (Landsat and Sentinel-2 series only). */
export interface Point { date: number; value: number; cloud?: number; [k: string]: unknown }

export function pointsToCsv(points: Point[], extraCols: string[] = []): string {
  const header = ["date", "value", ...extraCols].join(",");
  const rows = points.map((p) => [new Date(p.date).toISOString().slice(0, 10), p.value, ...extraCols.map((c) => p[c] ?? "")].join(","));
  return header + "\n" + rows.join("\n") + "\n";
}

export function downloadText(filename: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  a.download = filename;
  a.click();
  // Revoked once the click has been handled: at once, older Safari and some WebViews cancel the download.
  setTimeout(() => URL.revokeObjectURL(a.href));
}
