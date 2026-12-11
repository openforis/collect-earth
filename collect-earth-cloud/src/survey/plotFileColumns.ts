// The attributes filled from the plot file and the columns that fill them in each plot file
// (docs/plans/2026-12-11-calculated-and-plot-file-attributes.md, stage 2). Collect Earth reads a plot file's row as the
// plot's keys, its latitude and longitude, then one column for each attribute of the plot file in the survey's order
// (KmlGenerator: extraColumns from keys + 2), whatever the columns are called.

import { columnValues, MAX_LISTED_VALUES } from '../plotColumns.js';
import type { PlotFile } from '../plots.js';
import type { PlotFileColumnsAnswer, PlotFileColumnSummary, SurveyDesign } from '../wire/survey.js';
import { plotFileFields } from './formModel.js';

const NUMBER = /^-?\d+(?:[.,]\d+)?$/;

export function columnSummary(file: PlotFile, column: number): PlotFileColumnSummary {
  const values = columnValues(file, column);
  const counts = new Map<string, number>();
  let empty = 0;
  let min = Infinity;
  let max = -Infinity;
  let numeric = true;
  for (const raw of values) {
    const v = raw.trim();
    if (v === '') {
      empty++;
      continue;
    }
    counts.set(v, (counts.get(v) ?? 0) + 1);
    if (numeric && NUMBER.test(v)) {
      const n = Number(v.replace(',', '.'));
      if (n < min) min = n;
      if (n > max) max = n;
    } else numeric = false;
  }
  return {
    column,
    header: file.header ? (file.header.fields[column] ?? '').trim() || null : null,
    empty,
    distinct: counts.size,
    values:
      counts.size <= MAX_LISTED_VALUES
        ? [...counts.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => a.value.localeCompare(b.value, undefined, { numeric: true }))
        : null,
    range: numeric && counts.size > 0 ? { min, max } : null,
  };
}

/**
 * `keyCount`: the plot's key columns in the plot files (the id, and the round where the files have it). `noteColumn`:
 * the coordinator's note's place among the extra columns when the server fills it (NoteInfo, state added): the files as
 * uploaded have no column for it (an upload with one is refused), so the attributes after it read one column further left
 */
export function plotFileColumns(
  design: SurveyDesign,
  keyCount: number,
  files: ReadonlyArray<{ id: string; filename: string; plotFile: PlotFile }>,
  noteColumn: number | null = null,
): PlotFileColumnsAnswer {
  const leading = keyCount + 2;
  const attributes = plotFileFields(design).map((q, i) => ({
    name: q.name,
    column: noteColumn === null || i < noteColumn ? leading + i : i === noteColumn ? null : leading + i - 1,
  }));
  const after = leading + attributes.filter((a) => a.column !== null).length;
  return {
    leading,
    attributes,
    files: files.map(({ id, filename, plotFile }) => ({
      id,
      filename,
      plots: plotFile.plotIds.length,
      hasHeader: plotFile.header !== null,
      columns: plotFile.columnCount,
      attributes: attributes.map((a) => {
        if (a.column === null) return { name: a.name, summary: null, sameName: null, byServer: true as const };
        if (a.column >= plotFile.columnCount) return { name: a.name, summary: null, sameName: null };
        const summary = columnSummary(plotFile, a.column);
        return { name: a.name, summary, sameName: summary.header === null ? null : summary.header.toLowerCase() === a.name.toLowerCase() };
      }),
      extra: Array.from({ length: Math.max(0, plotFile.columnCount - after) }, (_, i) => columnSummary(plotFile, after + i)),
    })),
  };
}
