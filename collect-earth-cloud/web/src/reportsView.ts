import type { AnalysisAnswer, AnalysisModel, AnalysisReportSection, ReportDraft, ReportTopic } from "./api";
import type { Translate } from "./i18n";
import { keepable } from "./analysisDraw";
import { applyCounted, measureSets } from "./analysisCounted";
import type { Filter, Question } from "./analysisQuestion";
import { changeTable, templatesOf, viewOfProposal, viewTitle } from "./analysisSuggest";
import { cubeOf, defaultView, labelIn, type Cube } from "./analysisView";

// Data > Reports: a report is a title, an introduction and sections, each a view of the analysis with a few words. What
// the wizard makes them of: the AI assistant's outline (the server's src/ai/analysisReports.ts), or the survey's
// ready-made views. Pure, and tested; the sections are drawn by components/analysis/useDrawings.ts.

type Data = Pick<AnalysisAnswer, "model" | "scope" | "areas">;

export interface Outline {
  title: string;
  text: string;
  sections: AnalysisReportSection[];
  /** The sections kept unless the person says otherwise (by their ids). */
  ticked: string[];
}

/** The questions a report can be asked to be about: those the AI assistant is told of (analysisStructure on the server). */
export function reportQuestions(model: AnalysisModel, language: string): { name: string; label: string }[] {
  const own = new Set(["id", "operator", "actively_saved", "actively_saved_on", "plot_file"]);
  return (model.tables.find((x) => x.name === "plot")?.columns ?? [])
    .filter((c) => !c.keyAttr && !own.has(c.name) && !c.multiple && c.type !== "time" && (c.type !== "text" || c.fromPlotFile))
    .map((c) => ({ name: c.name, label: labelIn(c.labels, language, model, c.name) }));
}

/** What a table's views are made with, in a language. */
function shelf(data: Data, table: string, language: string, t: Translate) {
  const cube = cubeOf(data, table, language, t);
  const sets = measureSets(cube, t);
  const base = keepable(defaultView(data, cube, t));
  const section = (id: string, title: string, text: string, question: Question): AnalysisReportSection => ({ id, title, text, table, language, config: applyCounted(base, question, cube, sets) });
  return { cube, sets, section };
}

/** The ready-made views of a table, as sections (their ids: the views'). */
export function readySections(data: Data, table: string, language: string, t: Translate): AnalysisReportSection[] {
  const { cube, sets, section } = shelf(data, table, language, t);
  return templatesOf(data, cube, sets.once, t).map((x) => section(x.id, viewTitle(x, x.question, t), "", x.question));
}

/** What a ready-made view of the plots is about, by its id (analysisSuggest.ts, templatesOf). */
const topicOf = (id: string): ReportTopic => (/^(byCollector|perWeek)$/.test(id) ? "work" : /^(change|year):/.test(id) ? "change" : "results");

/** An outline without the AI assistant: the ready-made views of the plots, and of its tables of changes, those of the topic ticked (the first one when none is). */
export function readyOutline(data: Data, topic: ReportTopic, title: string, language: string, t: Translate): Outline {
  const plots = readySections(data, "plot", language, t);
  // The changes listed in a table of their own, one row each: by their year and what drove them
  const listed = data.model.tables.filter((x) => changeTable(data.model, x.name)).flatMap((x) => readySections(data, x.name, language, t).filter((s) => /^(year|count):/.test(s.id)).map((s) => ({ ...s, id: `${x.name}/${s.id}` })));
  const sections = [...plots, ...listed];
  const ticked = [...plots.map((s) => s.id).filter((id) => topicOf(id) === topic), ...(topic === "change" ? listed.map((s) => s.id) : [])];
  return { title, text: "", sections, ticked: ticked.length ? ticked : sections.slice(0, 1).map((s) => s.id) };
}

/** The AI assistant's outline: each section's view as one of this survey's; one naming a field its table has not is left out. */
export function outlineOfDraft(draft: ReportDraft, data: Data, language: string, t: Translate): Outline {
  const shelves = new Map<string, ReturnType<typeof shelf>>();
  const sections = draft.sections.flatMap((s, i) => {
    if (!data.model.tables.some((x) => x.name === s.table)) return [];
    const { cube, sets, section } = shelves.get(s.table) ?? shelf(data, s.table, language, t);
    shelves.set(s.table, { cube, sets, section });
    const question = viewOfProposal(s.view, cube, sets.once, t);
    return question ? [section(`ai-${i}`, s.view.title, s.text, question)] : [];
  });
  return { title: draft.title, text: draft.text, sections, ticked: sections.map((s) => s.id) };
}

/**
 * The filters keeping the records that have something to show in a view: an answer to each of its questions, and a
 * number in the question it averages or adds up. No record with them: the section says so, instead of an empty chart.
 */
export function shownRecords(cube: Cube, q: Pick<Question, "rows" | "columns" | "measures" | "filters">, none: string): Filter[] {
  const words = new Set(cube.columns.filter((c) => c.kind === "text" || c.kind === "boolean").map((c) => c.name));
  const answered = [...q.rows, ...q.columns].filter((f) => words.has(f)).map((f): Filter => [f, "!=", none]);
  // Only of a view with one figure: with two, either may have something to show
  const read = q.measures.length === 1 ? cube.columns.find((c) => c.kind === "number" && c.id === q.measures[0].replace(/^(avg|sum|min|max):/, "")) : undefined;
  return [...q.filters, ...answered, ...(read ? [[read.name, "is not null", null] as Filter] : [])];
}

/** More categories than this in a chart are not read one by one: its picture grows no more. */
export const MAX_LINES = 50;
/** The height (px) of a chart's picture with so many categories in its legend or up its side, its axis under them. */
export const pictureHeight = (categories: number) => Math.max(440, 170 + 22 * Math.min(categories, MAX_LINES));
