import type { ErrorInfo, RootOptions } from "react-dom/client";
import { earthBase } from "./api";
import { ApiError } from "./apiClient";

// The errors of Collect Earth's own pages (the plots map, the form, the waiting page), sent to Collect Earth, which
// sends them to Sentry with the rest of its errors (PageErrorReporter): an error nobody caught, a promise nobody waited
// for, a part of a page that failed to draw (React's hooks of the root, which also see the errors an error boundary
// caught). A page sends each error once, and a few dozen at most: Collect Earth limits them again.

export type PageName = "map" | "form" | "waiting";
export type ErrorKind = "error" | "rejection" | "render";

/** What the page sends: PageErrorReporter.PageError. */
export interface PageErrorReport {
  page: PageName;
  kind: ErrorKind;
  name: string;
  message: string;
  stack: string;
  componentStack?: string;
  path: string;
}

/** The most errors a page sends in its life: Collect Earth keeps to its own limit too. */
export const MOST_SENT = 20;

/**
 * Errors that are no fault of the page: Collect Earth gone (after Quit, or while it restarts) or a call the page gave
 * up on; the browser's own "ResizeObserver loop" notices; and a script of a browser extension.
 */
export function isIgnored(error: unknown, stack = ""): boolean {
  if (error instanceof ApiError && (error.code === "network" || error.status === 0)) return true;
  if (error instanceof Error && error.name === "AbortError") return true;
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (/^ResizeObserver loop/.test(message)) return true;
  // A fetch the browser could not make at all: the same as Collect Earth gone
  if (error instanceof TypeError && /^(Failed to fetch|NetworkError when attempting to fetch resource|Load failed)/.test(message)) return true;
  const firstFrame = stack.split("\n").find((l) => /:\d+:\d+/.test(l)) ?? "";
  return /(chrome|moz|safari-web)-extension:\/\//.test(firstFrame);
}

/** The report of an error, or null for one that is not worth sending. A thrown value that is not an Error is said as text. */
export function reportOf(page: PageName, kind: ErrorKind, error: unknown, componentStack?: string): PageErrorReport | null {
  const stack = error instanceof Error && typeof error.stack === "string" ? error.stack : "";
  if (error === undefined || isIgnored(error, stack)) return null;
  const name = error instanceof Error ? error.name || "Error" : kind === "rejection" ? "UnhandledRejection" : "Error";
  let message: string;
  if (error instanceof Error) message = error.message;
  else if (typeof error === "string") message = error;
  else {
    try {
      message = JSON.stringify(error) ?? String(error);
    } catch {
      message = String(error);
    }
  }
  return { page, kind, name, message: message.slice(0, 1000), stack: stack.slice(0, 16000), ...(componentStack ? { componentStack: componentStack.slice(0, 16000) } : {}), path: window.location.pathname };
}

/** The key that says two reports are the same error: once each. */
export const reportKey = (r: PageErrorReport) => `${r.kind}|${r.name}|${r.message}|${r.stack.split("\n")[1] ?? ""}`;

/** Sends to Collect Earth: a failure is not an error of the page (that would report itself). */
function post(report: PageErrorReport): void {
  void fetch(earthBase() + "api/page-errors", {
    method: "POST",
    headers: { "X-Collect-Earth": "1", "Content-Type": "application/json" },
    body: JSON.stringify(report),
    keepalive: true,
  }).catch(() => undefined);
}

/** A page's reporter: what it sent, and the way it sends (the tests give theirs). */
export function pageReporter(page: PageName, send: (r: PageErrorReport) => void = post) {
  const seen = new Set<string>();
  const report = (kind: ErrorKind, error: unknown, componentStack?: string) => {
    try {
      const r = reportOf(page, kind, error, componentStack);
      if (!r || seen.size >= MOST_SENT) return;
      const key = reportKey(r);
      if (seen.has(key)) return;
      seen.add(key);
      send(r);
    } catch {
      // reporting must never break the page
    }
  };
  /** React's hooks of the root: what an error boundary caught, and what nothing caught (the page would go blank). */
  const rootOptions: RootOptions = {
    onCaughtError: (error: unknown, info: ErrorInfo) => {
      console.error(error);
      report("render", error, info.componentStack ?? undefined);
    },
    onUncaughtError: (error: unknown, info: ErrorInfo) => {
      console.error(error);
      report("render", error, info.componentStack ?? undefined);
    },
  };
  return { report, rootOptions, sent: () => seen.size };
}

/** Starts the page's error reports: the window's errors and promises nobody waited for. Returns React's root options. */
export function startErrorReports(page: PageName): RootOptions {
  const reporter = pageReporter(page);
  window.addEventListener("error", (event: ErrorEvent) => {
    // An image or a script that did not load is an event of its element, without an error: not a fault of the code
    if (event.error === undefined && !event.message) return;
    reporter.report("error", event.error ?? new Error(event.message));
  });
  window.addEventListener("unhandledrejection", (event: PromiseRejectionEvent) => reporter.report("rejection", event.reason));
  return reporter.rootOptions;
}
