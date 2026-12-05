import type { ErrorInfo, RootOptions } from "react-dom/client";
import { API_BASE, ApiFailure } from "./api";

// The Explorer's error reports (Sentry): an error nobody caught, a promise nobody waited for, a part of the page that
// failed to draw (React's hooks of the root, which also see what the page's error boundaries caught). Sentry is loaded
// a moment after the page, in its own chunk, so the window Collect Earth opens for every plot stays quick; the errors
// of that moment wait for it. On only where the build sets VITE_SENTRY_DSN (web/.env.production): never in the
// development server, the emulators or the tests. Nothing that says where the plot is: the address's query and
// fragment (its geoJson, its id) are taken out of every address, no request body is sent, and requests to anything but
// the Explorer's own API are left out of the report, because a map tile's address says where the plot is.

/** An address without its query and fragment: they hold the plot's place and id. */
export function scrubUrl(url: string): string {
  return url.split(/[?#]/)[0];
}

interface SentryEventLike {
  request?: { url?: string; headers?: unknown; cookies?: unknown; data?: unknown; query_string?: unknown };
  user?: unknown;
  breadcrumbs?: { data?: Record<string, unknown>; message?: string; category?: string }[];
}

export function scrubEvent<E extends SentryEventLike>(event: E): E {
  delete event.user;
  if (event.request) event.request = { url: event.request.url ? scrubUrl(event.request.url) : undefined };
  for (const crumb of event.breadcrumbs ?? []) {
    for (const key of ["url", "to", "from"]) {
      if (crumb.data && typeof crumb.data[key] === "string") crumb.data[key] = scrubUrl(crumb.data[key] as string);
    }
  }
  return event;
}

/** Whether a breadcrumb may go in a report: no console message (it can hold anything the page logged), and a request only when it goes to the Explorer's own API. */
export function keepCrumb(crumb: { category?: string; data?: Record<string, unknown> }, base: string = API_BASE): boolean {
  if (crumb.category === "console") return false;
  if (crumb.category !== "fetch" && crumb.category !== "xhr") return true;
  const url = crumb.data?.url;
  if (typeof url !== "string") return false;
  try {
    return new URL(url, location.href).href.startsWith(new URL(`${base}/api/`, location.href).href);
  } catch {
    return false;
  }
}

/**
 * Errors that are no fault of the page: an answer of the API (ApiFailure: the page says it, and the function logs its
 * own failures), the network gone, a call given up on, the browser's "ResizeObserver loop" notices, and a script of a
 * browser extension.
 */
export function isIgnored(error: unknown): boolean {
  if (error instanceof ApiFailure) return true;
  if (error instanceof Error && error.name === "AbortError") return true;
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  if (/^ResizeObserver loop/.test(message)) return true;
  if (error instanceof TypeError && /^(Failed to fetch|NetworkError when attempting to fetch resource|Load failed)/.test(message)) return true;
  const stack = error instanceof Error && typeof error.stack === "string" ? error.stack : "";
  const firstFrame = stack.split("\n").find((l) => /:\d+:\d+/.test(l)) ?? "";
  return /(chrome|moz|safari-web)-extension:\/\//.test(firstFrame);
}

export type ErrorKind = "uncaught" | "rejection" | "render";
type ReportState = "waiting" | "on" | "off";
let state: ReportState = "waiting";
let sentry: typeof import("@sentry/react") | null = null;
/** The most errors kept while Sentry loads */
export const MOST_WAITING = 10;
const waiting: { error: unknown; kind: ErrorKind; componentStack?: string }[] = [];

function send(error: unknown, kind: ErrorKind, componentStack?: string) {
  const s = sentry;
  if (!s) return;
  s.withScope((scope) => {
    scope.setTag("explorer.error", kind);
    if (componentStack) scope.setContext("react", { componentStack });
    s.captureException(error, { mechanism: { type: `explorer.${kind}`, handled: kind === "render" } });
  });
}

/** Reports an error of the page: sent when reports are on, kept a moment while Sentry loads, else dropped. */
export function reportError(error: unknown, kind: ErrorKind, componentStack?: string): void {
  try {
    if (error === undefined || isIgnored(error) || state === "off") return;
    if (state === "waiting") {
      if (waiting.length < MOST_WAITING) waiting.push({ error, kind, componentStack });
      return;
    }
    send(error, kind, componentStack);
  } catch {
    // reporting must never break the page
  }
}

/** React's hooks of the root: what an error boundary caught, and what nothing caught. Each error is sent once. */
export const rootErrorOptions: RootOptions = {
  onCaughtError: (error: unknown, info: ErrorInfo) => {
    console.error(error);
    reportError(error, "render", info.componentStack ?? undefined);
  },
  onUncaughtError: (error: unknown, info: ErrorInfo) => {
    console.error(error);
    reportError(error, "render", info.componentStack ?? undefined);
  },
};

/** The build's settings: the DSN (none: off), the environment, the release (the commit the build was made from). */
export interface ReportSettings {
  dsn: string | null;
  environment: string;
  release: string;
}

export function settingsOf(env: Record<string, unknown>, release: string): ReportSettings {
  const text = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
  const dsn = text(env.VITE_SENTRY_DSN);
  return { dsn: dsn && dsn.toLowerCase() !== "off" ? dsn : null, environment: text(env.VITE_SENTRY_ENVIRONMENT) ?? "production", release: `collect-earth-explorer@${release}` };
}

/** Loads Sentry and sends what waited; without a DSN nothing is ever sent. Never fails the page. */
export async function loadSentry(settings: ReportSettings, page: "viewer" | "configure"): Promise<void> {
  if (state !== "waiting") return;
  if (!settings.dsn) {
    state = "off";
    waiting.length = 0;
    return;
  }
  try {
    const Sentry = await import("@sentry/react");
    if (state !== "waiting") return;
    Sentry.init({
      dsn: settings.dsn,
      release: settings.release,
      environment: settings.environment,
      sendDefaultPii: false,
      tracesSampleRate: 0,
      beforeBreadcrumb: (crumb) => (keepCrumb(crumb) ? crumb : null),
      beforeSend: (event, hint) => (isIgnored(hint?.originalException) ? null : scrubEvent(event)),
    });
    Sentry.setTag("app", "explorer");
    Sentry.setTag("explorer.page", page);
    sentry = Sentry;
    state = "on";
    for (const w of waiting.splice(0)) send(w.error, w.kind, w.componentStack);
  } catch {
    state = "off";
    waiting.length = 0;
  }
}

/**
 * Starts the reports: the window's errors from now (until Sentry is loaded, when its own handlers take them), and
 * Sentry once the page has loaded and the browser is idle.
 */
export function startErrorReports(settings: ReportSettings, page: "viewer" | "configure"): void {
  if (!settings.dsn) {
    state = "off";
    return;
  }
  window.addEventListener("error", (event: ErrorEvent) => {
    if (state !== "waiting" || (event.error === undefined && !event.message)) return;
    reportError(event.error ?? new Error(event.message), "uncaught");
  });
  window.addEventListener("unhandledrejection", (event: PromiseRejectionEvent) => {
    if (state === "waiting") reportError(event.reason, "rejection");
  });
  const load = () => void loadSentry(settings, page);
  const idle = () => (typeof window.requestIdleCallback === "function" ? window.requestIdleCallback(load, { timeout: 5000 }) : window.setTimeout(load, 1500));
  if (document.readyState === "complete") idle();
  else window.addEventListener("load", idle, { once: true });
}

/** For the tests: back to the start, or on with a stand-in for Sentry. */
export function resetErrorReports(loaded: typeof import("@sentry/react") | null = null): void {
  state = loaded ? "on" : "waiting";
  sentry = loaded;
  waiting.length = 0;
}

/** For the tests. */
export const waitingCount = () => waiting.length;
