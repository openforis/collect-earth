// The analysis page (what replaces Saiku), its shared and proposed views, the uncertainty analysis, the strata and
// areas, and the IPCC exports' choices, as the server sends them. The rows of the analysis' tables come as CSV text,
// which the page reads into DuckDB. Types only: see README.md in this folder.

import type { ListItem } from './data.js';

export type { Estimate, ForestRow, IpccCategory, IpccExports, ListItem, UncertaintyAnswer, UncertaintyQuestion, UncertaintyResult, UncertaintySettings, UncertaintySettingsAnswer, UncertaintySetup } from './data.js';
export type { AreaSettings, AreasData as AreasAnswer, AreasSaved as AreaSettingsAnswer, StrataAreas } from './plotFiles.js';

/** A label per language: the survey's languages, "" for a label without xml:lang. */
export type Labels = Record<string, string>;

export type ColumnType = 'code' | 'boolean' | 'integer' | 'real' | 'text' | 'date' | 'time';

export interface AnalysisColumn {
  /** The column's name in its table (the attribute's name; an attribute of a single entity: entity_attribute). */
  name: string;
  /** The summary key it is read from (for a multiple entity, the part after `[key].`). */
  key: string;
  labels: Labels;
  type: ColumnType;
  /** For a code: its list. */
  list: string | null;
  calculated: boolean;
  /** Several values (the summary joins them with "==="): kept as text. */
  multiple: boolean;
  /** Filled from the plot file (collectearth:fromcsv): province, elevation… */
  fromPlotFile: boolean;
  /** A key attribute of the survey (the plot's id, the assessment round): what identifies a record, not an answer. */
  keyAttr: boolean;
  /** For a code: the column of the code it depends on (`parent` in the survey: a land use's subdivision), else null. */
  parent: string | null;
  /**
   * The yes/no column the question is asked after (its `relevant` expression starts with it: "change2", "change2 and
   * …"), else null: the analysis page counts such answers among the plots where it is yes (the year of a change…).
   */
  relevantIf: string | null;
  /** A repeat survey's earlier period the column holds the answers of ("2020"), absent for this period's columns */
  period?: string;
}

export interface AnalysisTable {
  /** "plot" for the root entity, else the multiple entity's name. */
  name: string;
  labels: Labels;
  /** For a multiple entity: the column holding the entity's key (the code or number in `[…]` of its summary keys). */
  keyColumn: string | null;
  columns: AnalysisColumn[];
}

export interface AnalysisModel {
  /** The survey's languages; the first is the default one (labels without xml:lang). */
  languages: string[];
  tables: AnalysisTable[];
  lists: Record<string, ListItem[]>;
}

/** A table's rows, as CSV text with a header (RFC 4180), and their count. */
export interface TableData {
  name: string;
  /** Column name → DuckDB type, in order: the browser reads the CSV with these types. */
  columns: [string, string][];
  rows: number;
  csv: string;
}

/** Where the plots' areas come from: the project file's areas file, or the project's setting (its strata, or one total area). */
export type AreasSource = 'region_areas.csv' | 'areas_per_attribute.csv' | 'strata' | 'total';

/** GET /v1/projects/:pid/analysis (any member): the survey's model and the rows of its tables. */
export interface AnalysisAnswer {
  model: AnalysisModel;
  /**
   * "project": every record (coordinators); "own": the person's own, without rounds (collectors). Reviewers have the
   * summary (AnalysisSummary) instead.
   */
  scope: 'project' | 'own';
  /**
   * Where the areas come from, or null: no areas. `unmatched`: lines of the file that matched no plot, or whose area
   * could not be read; `unknownColumns`: the file's columns that are no question of the survey; `noStratum`: plots in no
   * line of the file, their values most plots first.
   */
  areas: {
    source: AreasSource;
    plots: number;
    unmatched: number;
    unknownColumns: string[];
    noStratum: { plots: number; examples: { stratum: string; plots: number }[] };
  } | null;
  tables: TableData[];
}

/** A question a reviewer's summary counts the plots by: a choice or a yes/no of the plot, never what identifies it. */
export interface SummaryQuestion {
  name: string;
  labels: Labels;
  type: 'code' | 'boolean';
  /** For a choice: its list, in `lists`. */
  list: string | null;
}

/**
 * GET /v1/projects/:pid/analysis/summary?row=&column= (reviewers and coordinators): the plots counted by one question,
 * or by two, worked out on the server. A reviewer analyses the project with this, and gets no row per plot: the first
 * assessment of each plot counts, reference plots left out.
 */
export interface AnalysisSummary {
  languages: string[];
  questions: SummaryQuestion[];
  lists: Record<string, ListItem[]>;
  row: string | null;
  column: string | null;
  /** One per combination of answers that has plots ("" = not answered); `column` null without a second question. */
  cells: { row: string; column: string | null; plots: number; area: number | null }[];
  /** The plots counted. */
  plots: number;
  /** The project has areas: each cell has its plots' area. */
  hasAreas: boolean;
}

/** What the stand-alone analysis file (GET …/analysis/standalone) holds besides the page's data: its project, and when it was made. */
export interface StandaloneAnalysis extends AnalysisAnswer {
  project: { id: string; name: string };
  /** ISO 8601. */
  made: string;
  /** The plots' locations were left out (?coordinates=none). */
  withoutPositions: boolean;
}

/**
 * A view of the analysis page a coordinator shared with the project's team (web/src/analysisView.ts): the table, the
 * language its column names are in, and Perspective's configuration (kept as given: the page reads it).
 */
export interface SharedAnalysisView {
  name: string;
  table: string;
  language: string;
  config: Record<string, unknown>;
  savedBy: string;
  savedAt: number;
}

/** GET, PUT and DELETE /v1/projects/:pid/analysis/views: every shared view of the project, after the change. */
export interface SharedAnalysisViewsAnswer {
  views: SharedAnalysisView[];
}

/** PUT /v1/projects/:pid/analysis/views (coordinators): a view to share, replacing one of the same name and table. */
export type SharedAnalysisViewInput = Pick<SharedAnalysisView, 'name' | 'table' | 'language' | 'config'>;

// --- views proposed by the AI assistant (POST /v1/projects/:pid/analysis/proposals; the server's src/ai/analysisViews.ts) ---

export type ViewChart = 'table' | 'bars' | 'hbars' | 'stacked' | 'lines' | 'areas' | 'heatmap' | 'treemap' | 'sunburst';
export type FilterOp = 'is' | 'isNot' | 'yes' | 'no' | 'answered' | 'notAnswered' | 'atLeast' | 'atMost' | 'matches';
export type ViewOrder = 'largest' | 'smallest' | 'name';
/** How a view is shown: the pivot (a table or chart), the plots on the map (coloured by its first row field), or the change flows. */
export type ViewShow = 'pivot' | 'map' | 'flows';

export interface ProposedFilter {
  column: string;
  op: FilterOp;
  /** For is / isNot: codes of the column's list. */
  codes?: string[];
  /** For atLeast / atMost: a number, or a date (yyyy-mm-dd). */
  value?: number | string;
  /**
   * For matches (a text column only: a province of the plot file): words the model never checked against the values,
   * which it never sees. The dashboard finds them among the column's values (analysisSuggest.ts, resolveMatches).
   */
  text?: string;
}

/** A view of the analysis page proposed from the survey's structure (and the coordinator's request, if any), by the cube's column ids. */
export interface ProposedView {
  title: string;
  why: string;
  rows: string[];
  columns: string[];
  measures: string[];
  chart: ViewChart;
  filters: ProposedFilter[];
  order: ViewOrder;
  /** Absent: the pivot. */
  show?: ViewShow;
}

export interface ProposedViewsAnswer {
  views: ProposedView[];
}

// --- reports: views of the analysis put together, with words, and saved in the project (coordinators) ---

/** One part of a report: its words and the view it draws (as a shared view is kept), from the data of the day it is opened. */
export interface AnalysisReportSection {
  id: string;
  title: string;
  text: string;
  table: string;
  language: string;
  config: Record<string, unknown>;
}

export interface AnalysisReport {
  id: string;
  title: string;
  /** The introduction, under the title. */
  text: string;
  sections: AnalysisReportSection[];
  savedBy: string;
  savedAt: number;
}

/** GET /v1/projects/:pid/analysis/reports, and DELETE …/reports/:rid: every report of the project, after the change. */
export interface AnalysisReportsAnswer {
  reports: AnalysisReport[];
}

/** POST …/analysis/reports and PUT …/reports/:rid answer with the report saved, among all of them. */
export interface AnalysisReportSaved extends AnalysisReportsAnswer {
  id: string;
}

/** What is saved: `basedOn` (PUT) is the savedAt of the report that was changed; saved by someone since, 409 `report_changed`. */
export interface AnalysisReportInput extends Pick<AnalysisReport, 'title' | 'text' | 'sections'> {
  basedOn?: number;
}

export type ReportTopic = 'results' | 'change' | 'work' | 'other';
export type ReportReaders = 'technical' | 'managers' | 'public';
export type ReportLength = 'short' | 'medium' | 'long';

/** POST …/analysis/reports/draft: what the wizard asked the coordinator. */
export interface ReportWish {
  topic: ReportTopic;
  readers: ReportReaders;
  length: ReportLength;
  /** Questions of the plots' table the report must be about, by their names in the model (none: the assistant chooses). */
  questions: string[];
  /** What else it must show, in the coordinator's words; needed for the topic "other". */
  request?: string;
  language: string;
}

/** A report outlined by the AI assistant from the survey's structure: it never saw the data, so its words state no figure. */
export interface ReportDraft {
  title: string;
  text: string;
  sections: { table: string; text: string; view: ProposedView }[];
}

// --- the uncertainty analysis, the areas and the IPCC exports: their types are in data.ts and plotFiles.ts ---
