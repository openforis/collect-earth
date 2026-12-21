// Plot files: the list and uploads, who collects which file, dividing a file between people, plot design, SIGRID.

import { unzipSync } from "fflate";

import type {
  Assignment,
  AssignmentDetail,
  AssignmentsAnswer,
  CsvColumns,
  CsvFilesAnswer,
  CsvUploadAnswer,
  DesignArea,
  DesignFacts,
  DesignPlan,
  DistributionSummary,
  DivisionBody,
  GridAreas,
  GridColumns,
  GridOutline,
  ListedCsvFile,
  MoveUnfinishedAnswer,
  PlotDesign,
  RebalanceAnswer,
  ReplaceImpact,
  SigridCountries,
  SigridFacts,
  TakePlotsAnswer,
} from "../../../src/wire/plotFiles";
import { csvText } from "../backupImportView";
import { attachmentName } from "./data";
import { ApiError, Progress, p, request, send, upload } from "./transport";

// --- plot files and assignments ----------------------------------------------------------

export async function listCsvFiles(projectId: string): Promise<ListedCsvFile[]> {
  return (await request<CsvFilesAnswer>("GET", `${p(projectId)}/csv-files`)).csvFiles;
}

/**
 * Uploads (or replaces) a plot file. A replacement that drops plots people hold or submitted
 * is refused with code "replace_needs_confirm" (its details: ReplaceImpact) unless `confirmReplace`.
 */
export function uploadCsvFile(projectId: string, file: File, onProgress?: Progress, confirmReplace = false): Promise<CsvUploadAnswer> {
  const query = confirmReplace ? "?confirm=replace" : "";
  return upload<CsvUploadAnswer>("PUT", `${p(projectId)}/csv-files/${encodeURIComponent(file.name)}${query}`, file, "text/csv", onProgress);
}

/** The plot files a project file brings in its grid folder (grid/*.csv, sub-folders left out). */
export const cepGridFiles = (cep: Blob) => zipCsvFiles(cep, "grid/");

/** The CSV files directly in a folder of a zip ("grid/" of a .cep, "files/ce_grid/" of Collect's .collect backup). */
export async function zipCsvFiles(zip: Blob, folder: string): Promise<File[]> {
  const isCsv = (name: string) => name.toLowerCase().startsWith(folder) && /^[^/]+\.csv$/i.test(name.slice(folder.length));
  const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()), { filter: (f) => isCsv(f.name) });
  return Object.entries(entries).map(([name, data]) => new File([data], name.slice(folder.length), { type: "text/csv" }));
}

/**
 * Plot files joined into one named `name`: those with the header most of them share become one UTF-8 file, its header
 * once and every file's rows after it (each file read as UTF-8, or Windows-1252 when it is not: the server reads UTF-8
 * only). The others are returned to add as they are.
 */
export async function mergeGridFiles(files: File[], name: string): Promise<{ merged: File | null; separate: File[] }> {
  const parts = await Promise.all(
    files.map(async (file) => {
      const text = csvText(new Uint8Array(await file.arrayBuffer())).replace(/^﻿/, "");
      const end = text.indexOf("\n");
      const head = end === -1 ? text : text.slice(0, end);
      const rows = end === -1 ? "" : text.slice(end + 1);
      // Quotes come off only names without a comma, so "a,b" stays one column; spaces inside a name count.
      const header = head.replace(/"([^",]*)"/g, "$1").replace(/\s*,\s*/g, ",").trim();
      return { file, head, rows, header };
    }),
  );
  const counts = new Map<string, number>();
  for (const p of parts) counts.set(p.header, (counts.get(p.header) ?? 0) + 1);
  const common = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  const same = parts.filter((p) => p.header === common);
  const separate = parts.filter((p) => p.header !== common).map((p) => p.file);
  if (same.length < 2) return { merged: null, separate: files };
  let out = same[0].head + "\n";
  for (const p of same) if (p.rows) out += p.rows.endsWith("\n") ? p.rows : p.rows + "\n";
  return { merged: new File([out], name, { type: "text/csv" }), separate };
}

export type { CsvUploadAnswer, DesignArea, DesignFacts, DesignPlan, DesignStratum, PlotDesign } from "../../../src/wire/plotFiles";

const designPath = (projectId: string) => `${p(projectId)}/plot-design`;

export const readDesignArea = (projectId: string, area: DesignArea) => request<DesignFacts>("POST", designPath(projectId), { json: area });

export const planPlotDesign = (projectId: string, area: DesignArea, design: PlotDesign, seed?: number) =>
  request<DesignPlan>("POST", designPath(projectId), { json: { ...area, design, seed } });

/** The plot file of a design (CSV text), to upload as any plot file with that `filename`. */
export async function generatePlotDesign(projectId: string, area: DesignArea, design: PlotDesign, seed: number, filename: string): Promise<string> {
  const response = await send("POST", designPath(projectId), { json: { ...area, design, seed, filename, generate: true } });
  return response.text();
}

export type { SigridCountries, SigridCountry, SigridFacts } from "../../../src/wire/plotFiles";

/** What a SIGRID choice is: the country, its provinces and districts (none: all of it), an area to clip to. */
export type SigridChoice = {
  country: string;
  spacingKm?: number;
  /** the plot file's name: one of that name is replaced */
  filename?: string;
  provinces: string[];
  districts: { province: string; district: string }[];
} & ({ geojson: string } | { shapefile: string } | object);

const sigridPath = (projectId: string) => `${p(projectId)}/sigrid`;

export const listSigridCountries = (projectId: string) => request<SigridCountries>("GET", `${sigridPath(projectId)}/countries`);

export const planSigrid = (projectId: string, choice: SigridChoice) => request<SigridFacts>("POST", sigridPath(projectId), { json: choice });

/** The plot file of a SIGRID choice (CSV text, its ids SIGRID's CE_ID), to upload as any plot file. */
export async function generateSigrid(projectId: string, choice: SigridChoice): Promise<string> {
  const response = await send("POST", sigridPath(projectId), { json: { ...choice, generate: true } });
  return response.text();
}

export type { GridAreas, GridColumns, GridOutline } from "../../../src/wire/plotFiles";

// The Explorer's areas by name and columns from Earth Engine, through this server (src/routes/grid.ts). A busy Explorer
// is an ApiError whose details say `retryable: true`.
const gridPath = (projectId: string, what: string) => `${p(projectId)}/grid/${what}`;

/** GAUL countries (level 0), the provinces of a country (1) or the districts of a province (2), by the parent's code. */
export const gridAreas = (projectId: string, level: 0 | 1 | 2, parent?: number) =>
  request<GridAreas>("POST", gridPath(projectId, "areas"), { json: parent === undefined ? { level } : { level, parent } });

export const gridOutline = (projectId: string, level: 0 | 1 | 2, code: number) => request<GridOutline>("POST", gridPath(projectId, "outline"), { json: { level, code } });

/** The values of `columns` at up to 2,000 [latitude, longitude] points, one row per point in the order sent. */
export const gridColumns = (projectId: string, points: [number, number][], columns: string[]) =>
  request<GridColumns>("POST", gridPath(projectId, "columns"), { json: { points, columns } });

export type { ReplaceImpact } from "../../../src/wire/plotFiles";

/** What replacing a plot file would take out of the project: the details of the 409 "replace_needs_confirm" error. */
export function replaceImpactOf(error: unknown): ReplaceImpact | null {
  return error instanceof ApiError && error.code === "replace_needs_confirm" ? (error.details as unknown as ReplaceImpact) : null;
}

export async function listAssignments(projectId: string): Promise<AssignmentDetail[]> {
  return (await request<AssignmentsAnswer>("GET", `${p(projectId)}/assignments`)).assignments;
}

export async function saveAssignments(projectId: string, assignments: Assignment[]): Promise<void> {
  await send("PUT", `${p(projectId)}/assignments`, { json: { assignments } });
}

// --- dividing a plot file between people ---------------------------------------------

const f = (projectId: string, csvFileId: string) => `${p(projectId)}/csv-files/${encodeURIComponent(csvFileId)}`;

/**
 * The calls below take a plot file's id, or null for the project's plots (all of its plot files, one set,
 * docs/plans/2026-11-16-plots-from-the-server.md): the same answers, over every file.
 */
const plots = (projectId: string) => `${p(projectId)}/plots`;

export function getCsvColumns(projectId: string, csvFileId: string | null): Promise<CsvColumns> {
  return request("GET", csvFileId === null ? `${plots(projectId)}/columns` : `${f(projectId, csvFileId)}/columns`);
}

export function getDistribution(projectId: string, csvFileId: string | null): Promise<DistributionSummary> {
  return request("GET", csvFileId === null ? `${plots(projectId)}/division` : `${f(projectId, csvFileId)}/distribution`);
}

/** Divides the file's plots, or the project's (or, with dryRun, only says what the result would be). */
export function saveDistribution(projectId: string, csvFileId: string | null, distribution: DivisionBody, dryRun = false): Promise<DistributionSummary> {
  const json: DivisionBody = dryRun ? { ...distribution, dryRun: true } : distribution;
  return request("PUT", csvFileId === null ? `${plots(projectId)}/division` : `${f(projectId, csvFileId)}/distribution`, { json });
}

/**
 * The coordinator takes `count` of the project's plots that nobody holds and nobody submitted (of those with `value` in
 * `column`, a column of getCsvColumns(projectId, null), when given), or gives them to the member `userId`.
 */
export function takePlots(projectId: string, count: number, filter?: { column: number; value: string }, userId?: string): Promise<TakePlotsAnswer> {
  return request("POST", `${plots(projectId)}/take`, { json: { count, ...(filter ?? {}), ...(userId ? { userId } : {}) } });
}

/**
 * Gives the plots `fromUserId` has not submitted to `toUserId`: all of them, or (`which`) `count` of the plots
 * they have to assess (the last of their list), or only `plots` (picked on the map).
 */
export function moveUnfinished(
  projectId: string,
  csvFileId: string | null,
  fromUserId: string,
  toUserId: string,
  which: { count?: number; plots?: string[] } = {},
): Promise<MoveUnfinishedAnswer> {
  return request("POST", csvFileId === null ? `${plots(projectId)}/move-unfinished` : `${f(projectId, csvFileId)}/move-unfinished`, { json: { fromUserId, toUserId, ...which } });
}

export type { MoveUnfinishedAnswer, RebalanceAnswer, RebalanceMove, RebalancePlan, TakePlotsAnswer } from "../../../src/wire/plotFiles";

/**
 * Shares again the plots still to assess of `people` by their weights (1 and 1: equally; 0: gives all away); what is
 * submitted stays. `dryRun`: the plan only, nothing saved. A file given whole has nothing to share (ApiError 409).
 */
export function rebalance(
  projectId: string,
  csvFileId: string,
  people: { userId: string; weight: number }[],
  dryRun: boolean,
): Promise<RebalanceAnswer> {
  return request("POST", `${f(projectId, csvFileId)}/rebalance`, { json: { people, dryRun } });
}

/**
 * The project file for working alone (docs/plans/2026-11-16-plots-from-the-server.md, stage 4): with all the project's
 * plots ("all"), one person's (their user id), or the caller's own ("mine").
 */
/**
 * The sampling design: every plot of the project's plot files in one CSV (coordinators). `leftOut`: the files whose
 * columns differ from the others', not in it.
 */
export async function downloadSamplingDesign(projectId: string): Promise<{ blob: Blob; filename: string; leftOut: string[] }> {
  const response = await send("GET", `${p(projectId)}/sampling-design.csv`);
  const leftOut = (response.headers.get("x-left-out") ?? "").split(",").filter((f) => f !== "").map(decodeURIComponent);
  return { blob: await response.blob(), filename: attachmentName(response, "sampling-design.csv"), leftOut };
}

export async function downloadStandaloneCep(projectId: string, who: "all" | "mine" | { userId: string }): Promise<{ blob: Blob; filename: string }> {
  const query = who === "all" ? "plots=all" : who === "mine" ? "plots=mine" : `userId=${encodeURIComponent(who.userId)}`;
  const response = await send("GET", `${p(projectId)}/cep/standalone?${query}`);
  return { blob: await response.blob(), filename: attachmentName(response, "project.cep") };
}
