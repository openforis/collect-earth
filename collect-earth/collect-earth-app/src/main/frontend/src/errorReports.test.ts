import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./apiClient";
import { isIgnored, MOST_SENT, pageReporter, reportOf, type PageErrorReport } from "./errorReports";

vi.stubGlobal("window", { location: { pathname: "/earth/map" } });
afterEach(() => vi.restoreAllMocks());

describe("the error reports of the pages", () => {
  it("say what failed, where, with its stack", () => {
    const error = new TypeError("Cannot read properties of undefined (reading 'id')");
    error.stack = "TypeError: Cannot read…\n    at PlotList (http://127.0.0.1:8028/earth/map/assets/map-1.js:1:2)";
    expect(reportOf("map", "error", error)).toEqual({ page: "map", kind: "error", name: "TypeError", message: "Cannot read properties of undefined (reading 'id')", stack: error.stack, path: "/earth/map" });
    // what a part of the page was drawing
    expect(reportOf("form", "render", error, "\n    at Field")?.componentStack).toBe("\n    at Field");
    // a thrown value that is not an Error is said as text
    expect(reportOf("map", "rejection", "no plots")).toMatchObject({ name: "UnhandledRejection", message: "no plots", stack: "" });
    expect(reportOf("map", "rejection", { code: 3 })).toMatchObject({ message: '{"code":3}' });
    // long texts are cut
    expect(reportOf("map", "error", new Error("x".repeat(5000)))?.message).toHaveLength(1000);
  });

  it("leave out what is no fault of the page", () => {
    expect(isIgnored(new ApiError("network", "Failed to fetch", 0))).toBe(true);
    expect(isIgnored(new ApiError("settings.invalid", "Bad value", 400))).toBe(false);
    expect(isIgnored(Object.assign(new Error("aborted"), { name: "AbortError" }))).toBe(true);
    expect(isIgnored(new Error("ResizeObserver loop completed with undelivered notifications."))).toBe(true);
    expect(isIgnored(new TypeError("Failed to fetch"))).toBe(true);
    expect(isIgnored(new Error("boom"), "Error: boom\n    at x (chrome-extension://abc/content.js:1:2)")).toBe(true);
    expect(isIgnored(new Error("boom"), "Error: boom\n    at x (http://127.0.0.1:8028/earth/map/assets/map.js:1:2)")).toBe(false);
    expect(reportOf("map", "rejection", new ApiError("network", "gone", 0))).toBeNull();
    expect(reportOf("map", "rejection", undefined)).toBeNull();
  });

  it("send each error once, and a few dozen at most", () => {
    const sent: PageErrorReport[] = [];
    const reporter = pageReporter("map", (r) => sent.push(r));
    // the same error from the same place
    const boom = () => new Error("boom");
    reporter.report("error", boom());
    reporter.report("error", boom());
    reporter.report("rejection", boom());
    expect(sent.map((r) => r.kind)).toEqual(["error", "rejection"]);
    for (let i = 0; i < 50; i++) reporter.report("error", new Error(`boom ${i}`));
    expect(sent).toHaveLength(MOST_SENT);
  });

  it("report what React caught, and what nothing caught", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const sent: PageErrorReport[] = [];
    const { rootOptions } = pageReporter("form", (r) => sent.push(r));
    rootOptions.onCaughtError?.(new Error("caught"), { componentStack: "\n    at Field", errorBoundary: undefined });
    rootOptions.onUncaughtError?.(new Error("uncaught"), { componentStack: "\n    at Form" });
    expect(sent.map((r) => [r.kind, r.message, r.componentStack])).toEqual([
      ["render", "caught", "\n    at Field"],
      ["render", "uncaught", "\n    at Form"],
    ]);
  });

  it("never break the page when sending fails", () => {
    const reporter = pageReporter("waiting", () => {
      throw new Error("no server");
    });
    expect(() => reporter.report("error", new Error("boom"))).not.toThrow();
  });
});
