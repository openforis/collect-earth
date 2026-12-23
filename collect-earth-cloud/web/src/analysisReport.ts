import { csvTime } from "./csv";
import { escapeHtml } from "./mapView";
import type { ViewConfig } from "./analysisView";

// The analysis's report: what the person pinned while looking at the data (a table, a chart, the land use change, the
// map), each kept as it was when pinned, in the order they choose, with a title and what it counts. The report is one
// HTML file with everything inside it: printed (or saved as PDF) from the page, or downloaded to send. Pure, and tested.

/** The rows of a table kept in the report at most: a report is read, not searched. */
export const REPORT_ROWS = 200;

interface ItemBase {
  id: string;
  title: string;
  /** What it counts and its filters, in words */
  note: string;
  /** The person's words, above the picture or table */
  text?: string;
  /** The view it was taken from, to save it in Reports (none for a map or the change flows: they are no view) */
  view?: { table: string; language: string; config: ViewConfig };
}
/** Words alone: a saved report's part that nothing can be drawn for yet */
export interface WordsItem extends ItemBase {
  kind: "words";
}
export interface ImageItem extends ItemBase {
  kind: "image";
  /** The picture, as a data: URL (so the file holds it) */
  src: string;
}
export interface TableItem extends ItemBase {
  kind: "table";
  header: string[];
  rows: (string | number | null)[][];
  /** Rows left out beyond REPORT_ROWS */
  more: number;
}
export type ReportItem = ImageItem | TableItem | WordsItem;

/**
 * The pivot as the viewer shows it, as a table for the report: Perspective's to_columns (with __ROW_PATH__ when grouped,
 * split columns named "a|b|measure"), its schema and its group by. A total row (a path shorter than the levels) says
 * `total` in its first cell.
 */
export function pivotTable(columns: Record<string, unknown[]>, schema: Record<string, string>, groupBy: readonly string[], total: string): Pick<TableItem, "header" | "rows" | "more"> {
  const paths = columns.__ROW_PATH__ as unknown[][] | undefined;
  const names = Object.keys(columns).filter((k) => k !== "__ROW_PATH__");
  const levels = paths ? groupBy : [];
  const value = (v: unknown, type: string | undefined): string | number | null =>
    v === null || v === undefined ? null : type === "date" ? new Date(v as number).toISOString().slice(0, 10) : type === "datetime" ? csvTime(v as number) : typeof v === "number" ? v : String(v);
  const count = paths?.length ?? columns[names[0]]?.length ?? 0;
  const rows = Array.from({ length: Math.min(count, REPORT_ROWS) }, (_, i) => [
    ...levels.map((g, l) => (paths![i].length === 0 && l === 0 ? total : value(paths![i][l], schema[g]))),
    ...names.map((n) => value(columns[n][i], schema[n.split("|").pop()!])),
  ]);
  return { header: [...levels, ...names.map((n) => n.split("|").join(" / "))], rows, more: Math.max(0, count - REPORT_ROWS) };
}

/** An item moved one place up (-1) or down (1); as it was at either end. */
export function moveItem<T>(items: readonly T[], index: number, by: -1 | 1): T[] {
  const to = index + by;
  if (index < 0 || index >= items.length || to < 0 || to >= items.length) return [...items];
  const out = [...items];
  [out[index], out[to]] = [out[to], out[index]];
  return out;
}

/** A picture's address, only when it is a picture held in the page (never a link to elsewhere). */
const safeSrc = (src: string) => (/^data:image\/(png|jpeg|svg\+xml)[;,]/.test(src) ? src : "");

export interface ReportTexts {
  /** "{count} more rows not shown", with the count in */
  more: (count: number) => string;
  /** The line under the title: the project, when it was made */
  made: string;
  /** The introduction */
  intro?: string;
}

/** Words as HTML: a paragraph for each block of lines, the line breaks in it kept. */
const paragraphs = (text: string | undefined) =>
  (text ?? "")
    .split(/\n\s*\n/)
    .filter((p) => p.trim())
    .map((p) => `<p class="words">${escapeHtml(p.trim()).replace(/\n/g, "<br>")}</p>`)
    .join("");

/** The report as one HTML file: its title, then each item with its title, what it counts, and its picture or table. */
export function reportHtml(title: string, items: readonly ReportItem[], texts: ReportTexts, language: string): string {
  const number = (v: number) => {
    try {
      return new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format(v);
    } catch {
      return String(v);
    }
  };
  const cell = (v: string | number | null) => (v === null ? "" : typeof v === "number" ? number(v) : escapeHtml(v));
  const sections = items.map((item) => {
    const body =
      item.kind === "words"
        ? ""
        : item.kind === "image"
        ? `<img src="${safeSrc(item.src)}" alt="${escapeHtml(item.title)}">`
        : `<table><thead><tr>${item.header.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead><tbody>${item.rows
            .map((r) => `<tr>${r.map((v) => `<td${typeof v === "number" ? ' class="n"' : ""}>${cell(v)}</td>`).join("")}</tr>`)
            .join("")}</tbody></table>${item.more > 0 ? `<p class="note">${escapeHtml(texts.more(item.more))}</p>` : ""}`;
    return `<section><h2>${escapeHtml(item.title)}</h2>${paragraphs(item.text)}${item.note ? `<p class="note">${escapeHtml(item.note)}</p>` : ""}${body}</section>`;
  });
  const css =
    "body{font:14px/1.5 Poppins,'Segoe UI',Helvetica,Arial,sans-serif;color:#1f2933;margin:32px auto;max-width:980px;padding:0 24px}" +
    "h1{font-size:26px;margin:0 0 4px}h2{font-size:18px;margin:0 0 4px}.made{color:#616e7c;margin:0 0 28px}.note{color:#616e7c;margin:0 0 10px;font-size:13px}" +
    ".words{margin:0 0 12px;max-width:72ch}section{margin:0 0 36px;break-inside:avoid}img{max-width:100%;height:auto;border:1px solid #e4e7eb;border-radius:6px}" +
    "table{border-collapse:collapse;width:100%;font-size:13px}th,td{border-bottom:1px solid #e4e7eb;padding:4px 8px;text-align:left}th{border-bottom:2px solid #9aa5b1}td.n{text-align:right;font-variant-numeric:tabular-nums}" +
    "@media print{body{margin:0;max-width:none;padding:0}section{margin-bottom:24px}}";
  return `<!doctype html>\n<html lang="${escapeHtml(language)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title><style>${css}</style></head><body><h1>${escapeHtml(title)}</h1><p class="made">${escapeHtml(texts.made)}</p>${paragraphs(texts.intro)}${sections.join("")}</body></html>\n`;
}
