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
