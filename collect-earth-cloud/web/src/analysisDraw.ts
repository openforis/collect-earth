import type { AnalysisEngine, Viewer } from "./analysisEngine";
import type { AnalysisAnswer, AnalysisModel } from "./api";
import { chartStyle, seriesOfPaths, takesOut, TREES } from "./analysisColors";
import { measureSets, type MeasureSets } from "./analysisCounted";
import { pivotTable, type ImageItem, type TableItem } from "./analysisReport";
import { cubeOf, translateView, type Cube, type NumberRanges, type ViewConfig } from "./analysisView";
import { translator } from "./i18n";

// Views drawn by Perspective, as the analysis page and the reports (Data > Reports) both do: a saved view read in the
// language shown, its colours, and what it shows taken as a table or a picture.

/** A configuration as it is kept: without the table's and title's names, which the page gives when it opens it. */
export function keepable(config: ViewConfig): ViewConfig {
  const { table: _table, title: _title, ...rest } = config;
  return rest;
}

/** A saved view's configuration in the language shown (its own language's words must be loaded: loadLanguage). */
export function configIn(
  data: Pick<AnalysisAnswer, "model" | "scope" | "areas">,
  view: { table: string; language: string; config: ViewConfig },
  to: { language: string; cube: Cube; sets: MeasureSets },
  ranges: NumberRanges,
): ViewConfig {
  if (view.language === to.language) return view.config;
  const t = translator(view.language);
  const from = cubeOf(data, view.table, view.language, t, ranges);
  const sets = measureSets(from, t);
  return translateView(view.config, from, to.cube, [{ from: sets.once, to: to.sets.once }, { from: sets.many, to: to.sets.many }]);
}

/**
 * The chart's colours (each category its own, in every chart: analysisColors.ts) and its title, once the view is
 * shown: Perspective takes the colours in the order of the view's series, which only the view knows.
 */
export async function paintView(e: AnalysisEngine, v: Viewer, cube: Cube, model: AnalysisModel, titleOf: (config: ViewConfig) => string): Promise<void> {
  const config = await v.save();
  const plugin = config.plugin ?? "Datagrid";
  const colour = TREES.has(plugin) ? (config.group_by?.[0] ?? null) : null;
  const order = plugin === "Datagrid" ? { paths: [], colourValues: null } : await e.chartOrder(v, colour);
  const style = chartStyle(config, cube, model, seriesOfPaths(order.paths, (config.split_by ?? []).length), order.colourValues);
  const title = titleOf(config);
  // Perspective adds the colours restored to those it has: a colour no longer wanted is cleared first
  if (style && takesOut(config.columns_config, style.columns_config)) await v.restore({ columns_config: null });
  if (style || title !== config.title) await v.restore({ ...(style ?? {}), title });
}

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("read"));
    reader.readAsDataURL(blob);
  });

export const pictureOf = async (blob: Blob): Promise<Pick<ImageItem, "kind" | "src">> => ({ kind: "image", src: await dataUrl(blob) });

/** What the viewer shows, for a report: the table's figures, or the chart's picture (null: it gave none). */
export async function takeView(e: AnalysisEngine, v: Viewer, total: string): Promise<Pick<TableItem, "kind" | "header" | "rows" | "more"> | Pick<ImageItem, "kind" | "src"> | null> {
  if (((await v.save()).plugin ?? "Datagrid") === "Datagrid") {
    const { columns, schema, groupBy } = await e.viewColumns(v);
    return { kind: "table", ...pivotTable(columns, schema, groupBy, total) };
  }
  const picture = await v.export({ method: "plugin" });
  return picture instanceof Blob ? pictureOf(picture) : null;
}
