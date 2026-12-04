import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { isIgnored, MOST_WAITING, reportError, resetErrorReports, rootErrorOptions, scrubEvent, scrubUrl, startErrorReports, waitingCount } from "./telemetry";

describe("error reports", () => {
  it("never keep a link's token, a query, a user nor a request body", () => {
    expect(scrubUrl("https://c.org/join/abc123?x=1")).toBe("https://c.org/join/:token");
    expect(scrubUrl("/reset/t0k3n")).toBe("/reset/:token");
    expect(scrubUrl("/v1/collect-backup/t0k3n")).toBe("/v1/collect-backup/:token");
    expect(scrubUrl("/v1/projects/p1/exports/collect-backup/link")).toBe("/v1/projects/p1/exports/collect-backup/link");
    expect(scrubUrl("/projects/p1/training/s1/report#x")).toBe("/projects/p1/training/s1/report");
    const event = scrubEvent({ user: { username: "ana" }, request: { url: "https://c.org/p/tok?y", headers: { a: 1 }, data: "{}" }, breadcrumbs: [{ data: { url: "/join/abc", to: "/reset/x" } }] });
    expect(event).toEqual({ request: { url: "https://c.org/p/:token" }, breadcrumbs: [{ data: { url: "/join/:token", to: "/reset/:token" } }] });
  });
});

describe("what the dashboard reports", () => {
  const fakeSentry = () => {
    const sent: { error: unknown; tags: Record<string, string>; context?: unknown; mechanism?: unknown }[] = [];
    const sentry = {
      // the scope's tags and context, as captureException inside it sees them
      withScope: (fn: (scope: unknown) => void) => {
        const scope = { tags: {} as Record<string, string>, context: undefined as unknown };
        sentry.last = scope;
        fn({ setTag: (k: string, v: string) => (scope.tags[k] = v), setContext: (_: string, c: unknown) => (scope.context = c) });
      },
      captureException: (error: unknown, hint?: { mechanism?: unknown }) => sent.push({ error, tags: sentry.last.tags, context: sentry.last.context, mechanism: hint?.mechanism }),
      last: { tags: {} as Record<string, string>, context: undefined as unknown },
    };
    return { sentry: sentry as unknown as typeof import("@sentry/react"), sent };
  };

  afterEach(() => resetErrorReports());

  it("leaves out the server's answers, the network gone, and the browser's own notices", () => {
    expect(isIgnored(new ApiError(500, "internal"))).toBe(true);
    expect(isIgnored(new ApiError(403, "forbidden"))).toBe(true);
    expect(isIgnored(new TypeError("Failed to fetch"))).toBe(true);
    expect(isIgnored(Object.assign(new Error("x"), { name: "AbortError" }))).toBe(true);
    expect(isIgnored(new Error("ResizeObserver loop limit exceeded"))).toBe(true);
    expect(isIgnored(Object.assign(new Error("x"), { stack: "Error: x\n    at f (chrome-extension://abc/c.js:1:1)" }))).toBe(true);
    expect(isIgnored(new TypeError("Cannot read properties of undefined"))).toBe(false);
  });

  it("keeps the first errors until the server says, then sends them, or drops them when reports are off", async () => {
    reportError(new Error("early 1"), "uncaught");
    reportError(new ApiError(500, "internal"), "rejection");
    for (let i = 0; i < 20; i++) reportError(new Error(`early ${i + 2}`), "uncaught");
    expect(waitingCount()).toBe(MOST_WAITING);
    await startErrorReports(null);
    expect(waitingCount()).toBe(0);
    // off for good: nothing kept nor sent
    reportError(new Error("later"), "uncaught");
    expect(waitingCount()).toBe(0);
  });

  it("sends what React caught with where it was drawing, and what nothing caught", () => {
    const { sentry, sent } = fakeSentry();
    resetErrorReports(sentry);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    rootErrorOptions.onCaughtError?.(new Error("caught"), { componentStack: "\n    at AnalysisPage", errorBoundary: undefined });
    rootErrorOptions.onUncaughtError?.(new Error("uncaught"), { componentStack: "\n    at App" });
    reportError(new ApiError(404, "not_found"), "rejection");
    expect(sent.map((s) => [(s.error as Error).message, s.tags["dashboard.error"], (s.context as { componentStack: string }).componentStack])).toEqual([
      ["caught", "render", "\n    at AnalysisPage"],
      ["uncaught", "render", "\n    at App"],
    ]);
    expect(sent[0].mechanism).toEqual({ type: "dashboard.render", handled: true });
  });
});
