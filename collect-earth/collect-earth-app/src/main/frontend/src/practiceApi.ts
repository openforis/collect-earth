import { apiGet, apiPost } from "./apiClient";
import type { PlotFeature } from "./types";

/** An answer given to a plot practised on, to start from (its XML stays with Collect Earth) */
export interface PracticeAnswer { operator: string; submitted: boolean; modifiedOn: number }

/**
 * A plot opened to show and practise on ("Jump to plot", PracticeController): its feature and outline, the answers given to
 * it, whether the person still has it to assess (then none are shown), and the answer its form starts from (-1: none)
 */
export interface PracticePlot {
  id: string;
  feature: PlotFeature;
  near: { id: string; outline: [number, number][] }[];
  answers: PracticeAnswer[];
  toDo: boolean;
  startedFrom: number;
}

export const openPracticePlot = (id: string) => apiGet<PracticePlot>("practice/open?id=" + encodeURIComponent(id));
export const startPracticeFrom = (answer: number) => apiPost<{ startedFrom: number }>("practice/start?answer=" + answer);

/**
 * Which of the person's plots (`order`, their ids; `labels`, what the list calls them) a typed id names: the id itself,
 * the name the list shows, or a plot id typed without its round when only one of their plots has it. null: none of
 * theirs, or several (then the server says which plot it is).
 */
export function ownPlotOf(typed: string, order: readonly string[], labels: Record<string, string>): string | null {
  const id = typed.trim();
  if (!id) return null;
  if (order.includes(id)) return id;
  const named = order.filter((p) => labels[p] === id);
  if (named.length === 1) return named[0];
  const byFirstKey = order.filter((p) => p.split(",")[0] === id);
  return byFirstKey.length === 1 ? byFirstKey[0] : null;
}
