import type { ErrorInfo, RootOptions } from "react-dom/client";
import { ApiError, type DashboardTelemetry } from "./api";

/**
 * The dashboard's error reports (Sentry), when the server sends them (its TELEMETRY setting). The
 * Sentry SDK is loaded only then. Nothing personal: no user, no request bodies, the tokens of
 * links (invitations, resets, progress links, mail links) taken out of every address.
 */

/** An address without its query, and with the token of a link replaced. */
export function scrubUrl(url: string): string {
  const noQuery = url.split(/[?#]/)[0];
  return noQuery.replace(/\/(join|reset|p|progress|unsubscribe|confirm-email)\/[^/]+/g, "/$1/:token").replace(/\/v1\/collect-backup\/[^/]+/g, "/v1/collect-backup/:token");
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
    if (crumb.data && typeof crumb.data.url === "string") crumb.data.url = scrubUrl(crumb.data.url);
    if (crumb.data && typeof crumb.data.to === "string") crumb.data.to = scrubUrl(crumb.data.to);
    if (crumb.data && typeof crumb.data.from === "string") crumb.data.from = scrubUrl(crumb.data.from);
  }
  return event;
}

// --- what is reported ------------------------------------------------------------------------------------------------

/**
 * Errors that are no fault of the page: a refusal or a failure of the server (an ApiError: the page says it, and the
 * server reports its own failures), the network gone, a call given up on, the browser's "ResizeObserver loop" notices,
 * and a script of a browser extension.
 */
export function isIgnored(error: unknown): boolean {
  if (error instanceof ApiError) return true;
  if (error instanceof Error && error.name === "AbortError") return true;
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  if (/^ResizeObserver loop/.test(message)) return true;
  if (error instanceof TypeError && /^(Failed to fetch|NetworkError when attempting to fetch resource|Load failed)/.test(message)) return true;
  const stack = error instanceof Error && typeof error.stack === "string" ? error.stack : "";
  const firstFrame = stack.split("\n").find((l) => /:\d+:\d+/.test(l)) ?? "";
  return /(chrome|moz|safari-web)-extension:\/\//.test(firstFrame);
}

/**
 * Whether errors are sent: "waiting" until the server says (its server-info), then "on" with Sentry loaded, or "off".
 * The errors of the first moments, before the server answered, wait (a few of them) and go once Sentry is loaded.
 */
type ReportState = "waiting" | "on" | "off";
let state: ReportState = "waiting";
let sentry: typeof import("@sentry/react") | null = null;
/** The most errors kept while waiting */
export const MOST_WAITING = 10;
const waiting: { error: unknown; componentStack?: string; kind: ErrorKind }[] = [];

/** How an error reached the page's last guard: not caught at all, or caught by an error boundary while drawing. */
export type ErrorKind = "uncaught" | "rejection" | "render";

function send(error: unknown, kind: ErrorKind, componentStack?: string) {
  const s = sentry;
  if (!s) return;
  s.withScope((scope) => {
    scope.setTag("dashboard.error", kind);
    if (componentStack) scope.setContext("react", { componentStack });
    s.captureException(error, { mechanism: { type: `dashboard.${kind}`, handled: kind === "render" } });
  });
}

/** Reports an error of the page: sent when reports are on, kept a moment while the server has not said, else dropped. */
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

/**
 * React's hooks of the root: what an error boundary caught (the page's last guard, CrashPage, or a part's own) and what
 * nothing caught. React then reports nothing itself, so each error is sent once.
 */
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

/**
 * The window's errors and promises nobody waited for, from the page's first moment. Once Sentry is loaded its own
 * handlers take them, so these keep only those of the wait.
 */
export function captureEarlyErrors(): void {
  window.addEventListener("error", (event: ErrorEvent) => {
    if (state !== "waiting" || (event.error === undefined && !event.message)) return;
    reportError(event.error ?? new Error(event.message), "uncaught");
  });
  window.addEventListener("unhandledrejection", (event: PromiseRejectionEvent) => {
    if (state === "waiting") reportError(event.reason, "rejection");
  });
}

/** For the tests: back to the start. */
export function resetErrorReports(loaded: typeof import("@sentry/react") | null = null): void {
  state = loaded ? "on" : "waiting";
  sentry = loaded;
  waiting.length = 0;
}

/** For the tests. */
export const waitingCount = () => waiting.length;

/**
 * Starts Sentry once, when the server gives a DSN (in the local mode, Collect Earth's); without one, nothing is ever
 * sent and what waited is dropped. Never fails the page.
 */
export async function startErrorReports(config: DashboardTelemetry | null | undefined, local = false): Promise<void> {
  if (state !== "waiting") return;
  if (!config?.sentryDsn) {
    state = "off";
    waiting.length = 0;
    return;
  }
  try {
    const Sentry = await import("@sentry/react");
    if (state !== "waiting") return;
    Sentry.init({
      dsn: config.sentryDsn,
      release: config.release,
      environment: config.environment,
      sendDefaultPii: false,
      tracesSampleRate: 0,
      // Console messages can hold anything a page logged.
      beforeBreadcrumb: (crumb) => (crumb.category === "console" ? null : crumb),
      // What Sentry's own handlers catch, kept to what is a fault of the page
      beforeSend: (event, hint) => (isIgnored(hint?.originalException) ? null : scrubEvent(event)),
    });
    Sentry.setTag("app", "dashboard");
    Sentry.setTag("dashboard.mode", local ? "local" : "cloud");
    sentry = Sentry;
    state = "on";
    for (const w of waiting.splice(0)) send(w.error, w.kind, w.componentStack);
  } catch {
    state = "off";
    waiting.length = 0;
  }
}
