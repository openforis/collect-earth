import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiFailure } from "./api";
import { isIgnored, loadSentry, MOST_WAITING, reportError, resetErrorReports, rootErrorOptions, scrubEvent, scrubUrl, settingsOf, waitingCount } from "./errorReports";

afterEach(() => {
  resetErrorReports();
  vi.restoreAllMocks();
});

describe("the Explorer's error reports", () => {
  it("never say where the plot is", () => {
    expect(scrubUrl("https://explorer.collectearth.org/?geoJson=%7B%22type%22&plot_id=12#x")).toBe("https://explorer.collectearth.org/");
    const event = scrubEvent({ user: { id: "1" }, request: { url: "https://e.org/?geoJson=1", headers: { a: 1 }, data: "{}" }, breadcrumbs: [{ data: { url: "https://api/x?plot=1", to: "/?geoJson=2" } }] });
    expect(event).toEqual({ request: { url: "https://e.org/" }, breadcrumbs: [{ data: { url: "https://api/x", to: "/" } }] });
  });

  it("are on only where the build gives a DSN", () => {
    expect(settingsOf({}, "abc1234")).toEqual({ dsn: null, environment: "production", release: "collect-earth-explorer@abc1234" });
    expect(settingsOf({ VITE_SENTRY_DSN: " off " }, "x").dsn).toBeNull();
    expect(settingsOf({ VITE_SENTRY_DSN: "https://k@sentry.io/1", VITE_SENTRY_ENVIRONMENT: "preview" }, "x")).toMatchObject({ dsn: "https://k@sentry.io/1", environment: "preview" });
  });

  it("leave out the API's answers, the network gone and the browser's own notices", () => {
    expect(isIgnored(new ApiFailure({ code: "ee_error", message: "x", retryable: true }, 502))).toBe(true);
    expect(isIgnored(new TypeError("Failed to fetch"))).toBe(true);
    expect(isIgnored(Object.assign(new Error("x"), { name: "AbortError" }))).toBe(true);
    expect(isIgnored(new Error("ResizeObserver loop completed with undelivered notifications."))).toBe(true);
    expect(isIgnored(Object.assign(new Error("x"), { stack: "Error: x\n    at f (moz-extension://abc/c.js:1:1)" }))).toBe(true);
    expect(isIgnored(new RangeError("Invalid time value"))).toBe(false);
  });

  it("keep the first errors while Sentry loads, and drop them when there is no DSN", async () => {
    for (let i = 0; i < 20; i++) reportError(new Error(`early ${i}`), "uncaught");
    reportError(new TypeError("Failed to fetch"), "rejection");
    expect(waitingCount()).toBe(MOST_WAITING);
    await loadSentry(settingsOf({}, "x"), "viewer");
    expect(waitingCount()).toBe(0);
    reportError(new Error("later"), "uncaught");
    expect(waitingCount()).toBe(0);
  });

  it("send what React caught, with where it was drawing", () => {
    const sent: { message: string; tags: Record<string, string>; context: unknown }[] = [];
    const scope = { tags: {} as Record<string, string>, context: undefined as unknown };
    const sentry = {
      withScope: (fn: (s: unknown) => void) => {
        scope.tags = {};
        scope.context = undefined;
        fn({ setTag: (k: string, v: string) => (scope.tags[k] = v), setContext: (_: string, c: unknown) => (scope.context = c) });
      },
      captureException: (error: Error) => sent.push({ message: error.message, tags: { ...scope.tags }, context: scope.context }),
    };
    resetErrorReports(sentry as unknown as typeof import("@sentry/react"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    rootErrorOptions.onCaughtError?.(new Error("chart failed"), { componentStack: "\n    at ChartCard", errorBoundary: undefined });
    rootErrorOptions.onUncaughtError?.(new Error("viewer failed"), { componentStack: "\n    at Viewer" });
    expect(sent).toEqual([
      { message: "chart failed", tags: { "explorer.error": "render" }, context: { componentStack: "\n    at ChartCard" } },
      { message: "viewer failed", tags: { "explorer.error": "render" }, context: { componentStack: "\n    at Viewer" } },
    ]);
  });
});
