// A plot file's columns filled from Earth Engine before it is uploaded (the Explorer's server, through this server: the
// grid routes). Only the columns named as the Explorer's, only their empty or 0 cells; every other character stays.

import { ApiError, type GridColumns } from "../api";
import { csvCell } from "../csv";

/** The plot-file column names (any case) each Explorer column fills; adm1nm/adm2nm as SIGRID writes them, ADMn_NAME as the Earth Engine app did. */
const FILLS: Record<string, string> = {
  elevation: "elevation",
  slope: "slope",
  aspect: "aspect",
  climate: "climate",
  soil: "soil",
  gez: "gez",
  kapos: "kapos",
  country: "country",
  adm0nm: "country",
  adm0_name: "country",
  province: "province",
  adm1nm: "province",
  adm1_name: "province",
  district: "district",
  adm2nm: "district",
  adm2_name: "district",
};

/** Points per call (the Explorer's most), and calls at once. */
export const BATCH_POINTS = 2000;
const AT_ONCE = 3;
const RETRY_AFTER_MS = [2000, 5000];

/** As the server reads a plot file (src/plots.ts): the separators tried in order, a number, a header with none. */
const SEPARATORS = [",", ";", "\t", "|"];
const NUMBER_RE = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;
const EMPTY_OR_ZERO = /^([-+]?0+(\.0*)?)?$/;

/** Each header cell that can be filled: its index and the Explorer's column. */
export function fillableColumns(header: readonly string[]): { index: number; column: string }[] {
  return header.flatMap((name, index) => (FILLS[name.trim().toLowerCase()] ? [{ index, column: FILLS[name.trim().toLowerCase()] }] : []));
}

/** Whether sending the same request again may work: the Explorer was busy or late, or the network failed. */
export const retryable = (error: unknown) => error instanceof ApiError && (error.status === 0 || error.details.retryable === true);

interface Cell {
  value: string;
  start: number;
  end: number;
}

/** A line's cells (unquoted, trimmed) with where each is; null when a quote is left open (a cell over several lines). */
function cellsOf(line: string, separator: string): Cell[] | null {
  const cells: Cell[] = [];
  for (let start = 0; ; ) {
    let quoted = false;
    let i = start;
    for (; i < line.length && (quoted || line[i] !== separator); i++) if (line[i] === '"') quoted = !quoted;
    if (quoted) return null;
    const raw = line.slice(start, i).trim();
    cells.push({ value: raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1).replace(/""/g, '"').trim() : raw, start, end: i });
    if (i >= line.length) return cells;
    start = i + 1;
  }
}

/** A latitude or longitude as the server reads one (a decimal comma too), null when not a number within ±limit. */
function coordinate(value: string | undefined, limit: number): number | null {
  const text = (value ?? "").replace(",", ".");
  return NUMBER_RE.test(text) && Math.abs(Number(text)) <= limit ? Number(text) : null;
}

interface Plan {
  bom: string;
  separator: string;
  /** The text's lines and their line breaks, joined back as they were. */
  lines: { text: string; end: string }[];
  /** The header's names of the columns to fill. */
  names: string[];
  fill: { index: number; column: string }[];
  /** The Explorer's columns asked for, each once. */
  columns: string[];
  rows: { line: number; cells: Cell[]; point: [number, number] }[];
}

/**
 * What a plot file has to fill: the rows with a fillable cell empty or 0 whose latitude and longitude (the columns after
 * the `keyCount` key columns, where Collect Earth and the server read them) are numbers in range. null: nothing.
 */
function planOf(csv: string, keyCount: number): Plan | null {
  const bom = csv.startsWith("﻿") ? "﻿" : "";
  const parts = csv.slice(bom.length).split(/(\r\n|\n|\r)/);
  const lines: Plan["lines"] = [];
  for (let i = 0; i < parts.length; i += 2) lines.push({ text: parts[i], end: parts[i + 1] ?? "" });
  const first = lines.findIndex((l) => l.text.trim() !== "");
  if (first < 0) return null;
  const separator = SEPARATORS.find((s) => (cellsOf(lines[first].text, s)?.length ?? 0) >= 3) ?? ",";
  const header = cellsOf(lines[first].text, separator);
  // A header has no number in it (src/plots.ts); a file without one has no names to go by.
  if (!header || header.some((c) => NUMBER_RE.test(c.value))) return null;
  const fill = fillableColumns(header.map((c) => c.value)).filter((f) => f.index > keyCount + 1);
  if (fill.length === 0) return null;
  const rows: Plan["rows"] = [];
  for (let line = first + 1; line < lines.length; line++) {
    const cells = cellsOf(lines[line].text, separator);
    if (!cells || !fill.some((f) => f.index < cells.length && EMPTY_OR_ZERO.test(cells[f.index].value))) continue;
    const lat = coordinate(cells[keyCount]?.value, 90);
    const lon = coordinate(cells[keyCount + 1]?.value, 180);
    if (lat !== null && lon !== null) rows.push({ line, cells, point: [lat, lon] });
  }
  if (rows.length === 0) return null;
  return { bom, separator, lines, names: fill.map((f) => header[f.index].value), fill, columns: [...new Set(fill.map((f) => f.column))], rows };
}

/** What filling would do: the header's names of the columns, and the plots with something to fill; null: nothing to fill. */
export function plotsToFill(csv: string, keyCount: number): { columns: string[]; plots: number } | null {
  const plan = planOf(csv, keyCount);
  return plan && { columns: plan.names, plots: plan.rows.length };
}

export interface FillOptions {
  /** The plot file's key columns (the latitude and longitude come after them). */
  keyCount: number;
  onProgress?: (plotsDone: number, plotsTotal: number) => void;
  signal?: AbortSignal;
  /** The batches already answered, by number: kept by the caller so that trying again sends only the others. */
  done?: Map<number, GridColumns>;
}

/**
 * The plot file with its fillable cells filled, batch by batch (BATCH_POINTS points, AT_ONCE calls at once). A batch the
 * Explorer could not answer now (retryable) is sent again after 2 s, then 5 s; then, or on any other error, the fill
 * rejects with that error (`retryable` says whether trying again makes sense). The file as it was when nothing is to fill.
 */
export async function fillPlotFile(
  csv: string,
  fetchBatch: (points: [number, number][], columns: string[]) => Promise<GridColumns>,
  { keyCount, onProgress, signal, done = new Map() }: FillOptions,
): Promise<string> {
  const plan = planOf(csv, keyCount);
  if (!plan) return csv;
  const batches = Array.from({ length: Math.ceil(plan.rows.length / BATCH_POINTS) }, (_, i) => plan.rows.slice(i * BATCH_POINTS, (i + 1) * BATCH_POINTS));
  const plotsDone = () => [...done.keys()].reduce((sum, i) => sum + batches[i].length, 0);
  onProgress?.(plotsDone(), plan.rows.length);
  const waiting = batches.map((_, i) => i).filter((i) => !done.has(i));
  let failure: { error: unknown } | null = null;
  const send = async (i: number) => {
    for (let attempt = 0; ; attempt++) {
      try {
        const answer = await fetchBatch(batches[i].map((r) => r.point), plan.columns);
        if (answer.rows.length !== batches[i].length) throw new Error("The answer does not hold every plot.");
        return answer;
      } catch (error) {
        if (!retryable(error) || attempt >= RETRY_AFTER_MS.length || signal?.aborted) throw error;
        await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS[attempt]));
      }
    }
  };
  const worker = async () => {
    while (waiting.length > 0 && !failure && !signal?.aborted) {
      const i = waiting.shift()!;
      try {
        done.set(i, await send(i));
        onProgress?.(plotsDone(), plan.rows.length);
      } catch (error) {
        failure ??= { error };
      }
    }
  };
  // Stopped at once: the calls on their way still put their answers in `done`, for a next try.
  const stopped = new Promise<never>((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason), { once: true }));
  await Promise.race([Promise.all(Array.from({ length: AT_ONCE }, worker)), stopped]);
  signal?.throwIfAborted();
  if (failure) throw (failure as { error: unknown }).error;

  for (const [i, answer] of done) {
    batches[i].forEach((row, n) => {
      const value = (column: string) => answer.rows[n][answer.columns.indexOf(column)];
      let text = plan.lines[row.line].text;
      // From the right, so the places of the cells to its left stay.
      for (const f of [...plan.fill].reverse()) {
        const cell = row.cells[f.index];
        const v = value(f.column);
        if (!cell || !EMPTY_OR_ZERO.test(cell.value) || v === undefined) continue;
        text = text.slice(0, cell.start) + csvCell(v, { separator: plan.separator, decimal: "." }) + text.slice(cell.end);
      }
      plan.lines[row.line].text = text;
    });
  }
  return plan.bom + plan.lines.map((l) => l.text + l.end).join("");
}
