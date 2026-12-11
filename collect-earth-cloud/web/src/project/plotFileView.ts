// The attributes filled from the plot file, as logic (docs/plans/2026-12-11-calculated-and-plot-file-attributes.md,
// stage 2): a column summed up in words, the type a column's values suggest, and the plot files' columns no attribute
// takes, which can be added in their order (Collect Earth reads the columns by their place).

import type { PlotFileColumnsAnswer, PlotFileColumnSummary } from "../api";

/** The values shown of a column of few values */
export const VALUES_SHOWN = 6;

/** A code Collect takes as it is: a value of the plot file becomes the answer's code */
const CODE = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

/** What a column's values suggest: a number (whole or not), one of a few answers (its values the codes), or a text */
export function guessType(s: PlotFileColumnSummary): { type: "integer" | "decimal" | "choice" | "text"; codes: string[] } {
  if (s.range) {
    const whole = (s.values ?? []).every((v) => /^-?\d+$/.test(v.value)) && s.values !== null;
    return { type: whole ? "integer" : "decimal", codes: [] };
  }
  const values = s.values ?? [];
  if (values.length > 0 && values.length <= 30 && values.every((v) => CODE.test(v.value))) return { type: "choice", codes: values.map((v) => v.value) };
  return { type: "text", codes: [] };
}

/** A name for a column's attribute: its header made a name, else "column_8" (8: its place from 1) */
export function nameOfColumn(s: PlotFileColumnSummary, taken: ReadonlySet<string>): string {
  const base = (s.header ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^(\d)/, "c_$1")
    .slice(0, 40);
  const start = base || `column_${s.column + 1}`;
  let name = start;
  for (let i = 2; taken.has(name); i++) name = `${start}_${i}`;
  return name;
}

/**
 * The plot files' columns no attribute takes, in their order, from the plot file that has the most of them: they can
 * only be added in that order (the first, then the next…), since each new attribute takes the next column
 */
export function columnsToAdd(answer: PlotFileColumnsAnswer): { filename: string; columns: PlotFileColumnSummary[] } | null {
  const file = [...answer.files].sort((a, b) => b.extra.length - a.extra.length)[0];
  return file && file.extra.length > 0 ? { filename: file.filename, columns: file.extra } : null;
}
