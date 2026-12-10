// The survey review in the background (docs/plans/2026-12-08-survey-review.md, "In the background"): the project's
// review as the page knows it, one load and one copy for the project page and the designer's Review panel, asked again
// every 2 s while one runs. Under Cloud Run's request-based billing those requests are what give the server the CPU to
// go on with it (DEPLOY.md, "Cloud Run billing"): a review goes on while the project is open in a tab, on any page.

import { useEffect } from "react";
import { getSurveyReview, type SurveyLastReviewAnswer } from "../api";
import { navigate, pathFor } from "../router";
import { useLoad, type Loaded } from "../useLoad";

/** How often the page asks how a review is going while one runs */
export const REVIEW_POLL_MS = 2000;

export const surveyReviewKey = (projectId: string) => ["project", projectId, "surveyReview"] as const;

/** The project's survey review (null: none asked, no project), asked again every REVIEW_POLL_MS while one runs */
export function useSurveyReviewWatch(projectId: string | null): Loaded<SurveyLastReviewAnswer | null> {
  return useLoad<SurveyLastReviewAnswer | null>(surveyReviewKey(projectId ?? ""), () => (projectId ? getSurveyReview(projectId) : Promise.resolve(null)), {
    pollEvery: (data) => (data?.running ? REVIEW_POLL_MS : false),
  });
}

/** The Review panels shown, by project: a review ending there needs no notice elsewhere */
const shownPanels = new Map<string, number>();

/** Counts this Review panel as shown while it is */
export function useReviewPanelShown(projectId: string | null): void {
  useEffect(() => {
    if (!projectId) return;
    shownPanels.set(projectId, (shownPanels.get(projectId) ?? 0) + 1);
    return () => {
      const n = (shownPanels.get(projectId) ?? 1) - 1;
      if (n > 0) shownPanels.set(projectId, n);
      else shownPanels.delete(projectId);
    };
  }, [projectId]);
}

export const reviewPanelShown = (projectId: string): boolean => (shownPanels.get(projectId) ?? 0) > 0;

/** Said to the Survey form page when it is the page shown: open the designer on its Review panel (detail: the project) */
export const OPEN_REVIEW_EVENT = "ce:open-survey-review";

/**
 * The designer's Review panel opened: on the Survey form page shown, at once; from another page, that page opens on it
 * ("?survey=edit&review=open").
 */
export function openSurveyReview(projectId: string): void {
  const path = pathFor({ name: "project", projectId, tab: "setup", view: "survey" });
  if (window.location.pathname === path) {
    window.dispatchEvent(new CustomEvent(OPEN_REVIEW_EVENT, { detail: projectId }));
    return;
  }
  navigate(`${path}?survey=edit&review=open`);
}
