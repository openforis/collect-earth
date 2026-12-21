import { apiGet, apiPost } from "./apiClient";
import type { AnalysisFlags, DeleteCheck, DivideCsvRequest } from "./tools";

/** The calls of the Tools and Utilities menus (ToolsController, ActionsController, FilesController). */

export const analysisFlags = (signal?: AbortSignal) => apiGet<AnalysisFlags>("tools/analysis", signal);

const started = (p: Promise<{ id: string }>) => p.then((r) => r.id);

export const startIpccPrepare = (refresh: boolean) => started(apiPost("jobs/ipccPrepare", { refresh }));

export const startIpccOutputs = (answers: unknown) => started(apiPost("jobs/ipccOutputs", answers));

/** The plot files the project file brought (Project > Switch plot file), and the switch to one of them */
export interface ProjectPlotFile { name: string; path: string; rows: number; current: boolean }
export const listPlotFiles = (signal?: AbortSignal) => apiGet<{ current: string; files: ProjectPlotFile[] }>("project/plotFiles", signal);
export const choosePlotFile = (path: string) => apiPost<{ path: string; changed: boolean }>("project/plotFile", { path });
export const loadKml = (kml: string, csv: string) => apiPost<{ restart: boolean; plots: number; csv: string }>("tools/loadKml", { kml, csv });

export const startMissingPlots = (files: string[]) => started(apiPost("jobs/missingPlots", { files }));

export const divideCsvColumns = (signal?: AbortSignal) => apiGet<{ columns: string[] }>("tools/divideCsv/columns", signal).then((r) => r.columns);

export const startDivideCsv = (request: DivideCsvRequest) => started(apiPost("jobs/divideCsv", request));

export const deletePlotsCheck = (path: string, signal?: AbortSignal) => apiPost<DeleteCheck>("tools/deletePlots/check", { path }, signal);

export const startDeletePlots = (path: string) => started(apiPost("jobs/deletePlots", { path }));

/** A file the server wrote saved where the user chooses in the save dialog, which the server shows: the path, or null when cancelled */
export const saveFileAs = (from: string, suggested: string) =>
  apiPost<{ path?: string; cancelled?: boolean }>("files/copy", { from, suggested }).then((r) => (r.cancelled || !r.path ? null : r.path));

export const runAction = (name: string) => apiPost<void>("actions/" + name);
