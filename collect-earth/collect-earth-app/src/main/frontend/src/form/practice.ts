import type { FormServer } from "@shared/form/store";
import type { UseRecordSync } from "@shared/form/FormApp";

/** The form's calls of a plot practised on ("Jump to plot"), kept in memory only by Collect Earth (PracticePlotService) */
const PRACTICE_PATHS: Record<string, string> = {
  "placemark-info-expanded": "practice-info-expanded",
  "save-data-expanded": "practice-save-expanded",
  "create-entity": "practice-create-entity",
  "delete-entity": "practice-delete-entity",
};

/** A path of the form as the practice plot answers it: its own calls, and the plot's values from its own file */
export function practicePath(path: string): string {
  const at = path.search(/[?]/);
  const name = at < 0 ? path : path.slice(0, at);
  const rest = at < 0 ? "" : path.slice(at);
  if (PRACTICE_PATHS[name]) return PRACTICE_PATHS[name] + rest;
  if (name === "surveyForm/plot") return name + (rest ? rest + "&" : "?") + "practice=1";
  return path;
}

/** Whether the call says the person is still working on a plot (time counted): never for a plot practised on */
const isActivity = (path: string) => path === "plot-activity" || path.startsWith("plot-activity?");

/** The form's server for a plot practised on: the practice calls, and no time counted */
export function practiceServer(server: FormServer): FormServer {
  return {
    fetch: (path, init) => (isActivity(path) ? Promise.resolve(new Response(null, { status: 204 })) : server.fetch(practicePath(path), init)),
    sendBeacon: (path, body) => (isActivity(path) ? true : server.sendBeacon(practicePath(path), body)),
  };
}

/** Nothing of a plot practised on is sent to the cloud project: no sending to follow */
export const noRecordSync: UseRecordSync = () => ({ cloud: false, sync: null });
