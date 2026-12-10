// The survey review in the background, as logic (docs/plans/2026-12-08-survey-review.md, "In the background"): when a
// review the page watched has ended, and a failure as the refusal the page showed. Light: the project page loads it.

import { ApiError, type SurveyLastReviewAnswer } from "../api";

/**
 * A review that was running and is not any more, as a notice says it: how many suggestions, and parts not reviewed; or
 * that it failed (nothing reviewed). Null when none ended between the two answers (none was running, or it still is).
 */
export function reviewEnded(
  before: SurveyLastReviewAnswer | null,
  after: SurveyLastReviewAnswer | null,
): { kind: "done"; count: number; failedParts: number } | { kind: "failed" } | null {
  if (!before?.running || !after || after.running) return null;
  // The newest review failed with nothing reviewed: the one that was running (the review shown is then an earlier one).
  // Its time is not compared: the review is dated when it was asked for, a moment before its run started.
  if (after.failed || !after.review) return { kind: "failed" };
  return { kind: "done", count: after.review.findings.length, failedParts: after.review.failedParts };
}

/** The newest review's failure, as the refusal the page showed when a review was waited for (HelpError words it) */
export function reviewFailure(failed: SurveyLastReviewAnswer["failed"]): ApiError | null {
  if (!failed) return null;
  return new ApiError(502, "ai_failed", failed.reason, { code: failed.code, ...(failed.modelStatus !== undefined ? { modelStatus: failed.modelStatus } : {}) });
}
