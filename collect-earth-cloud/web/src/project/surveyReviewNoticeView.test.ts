import { describe, expect, it } from "vitest";
import { ApiError, type ReviewFinding } from "../api";
import { reviewEnded, reviewFailure } from "./surveyReviewNoticeView";

const finding = (id: string): ReviewFinding => ({ id, about: { kind: "survey" }, category: "wording", importance: "low", text: "x", change: null });

describe("a review in the background should", () => {
  it("say when a review running ended, with its suggestions, or that it failed", () => {
    const review = { revision: "r", reviewedAt: 1000, surveyLanguage: "en", findings: [finding("f1"), finding("f2")], parts: 3, failedParts: 1, leftParts: 0 };
    const running = { review: { ...review, findings: [], pendingParts: 3 }, current: true, running: { startedAt: 1000, startedBy: "ana", parts: 3, done: 0 }, failed: null };
    expect(reviewEnded(null, running)).toBeNull();
    expect(reviewEnded(running, running)).toBeNull();
    expect(reviewEnded(running, { review, current: true, running: null, failed: null })).toEqual({ kind: "done", count: 2, failedParts: 1 });
    // Dated when asked for, a moment before its run started: still this one
    expect(reviewEnded(running, { review: { ...review, reviewedAt: 995 }, current: true, running: null, failed: null })).toEqual({ kind: "done", count: 2, failedParts: 1 });
    // Nothing reviewed: the review shown is an earlier one, or none
    const failed = { code: "blocked", reason: "No answer.", at: 2000 };
    expect(reviewEnded(running, { review: { ...review, reviewedAt: 10 }, current: true, running: null, failed })).toEqual({ kind: "failed" });
    expect(reviewEnded(running, { review: null, current: false, running: null, failed })).toEqual({ kind: "failed" });
    expect(reviewEnded(running, null)).toBeNull();
  });

  it("show a review's failure as the refusal it was when the page waited for it", () => {
    expect(reviewFailure(null)).toBeNull();
    const error = reviewFailure({ code: "ai_unavailable", reason: "The model failed.", modelStatus: 504, at: 1 })!;
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 502, code: "ai_failed", reason: "The model failed.", details: { code: "ai_unavailable", modelStatus: 504 } });
  });
});
