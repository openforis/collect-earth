// Browser storage, wrapped: localStorage can be missing or throw (private windows,
// blocked site data). The dashboard keeps working without it - the person just has
// to log in again after a reload.

const TOKEN_KEY = "collectEarthCloud.session";
const LANGUAGE_KEY = "collectEarthCloud.language";
const ANNOUNCEMENT_KEY = "collectEarthCloud.announcementDismissed";
const WARNINGS_GUIDE_KEY = "collectEarthCloud.warningsGuideClosed";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // ignore: storage unavailable
  }
}

let memoryToken: string | null = null;

export function getToken(): string | null {
  return memoryToken ?? read(TOKEN_KEY);
}

const tokenListeners = new Set<() => void>();

/** Told whenever the session changes, here or in another tab (the cached answers belong to the session before). */
export function onTokenChange(listener: () => void): () => void {
  tokenListeners.add(listener);
  return () => tokenListeners.delete(listener);
}

function tokenChanged(): void {
  for (const listener of tokenListeners) listener();
}

export function setToken(token: string | null): void {
  const before = getToken();
  memoryToken = token;
  write(TOKEN_KEY, token);
  if (token !== before) tokenChanged();
}

/**
 * Another tab of this browser logged out (null) or in (its token): `listener` is told, and this tab's copy of the
 * token follows. Returns the unsubscribe.
 */
export function onOtherTabToken(listener: (token: string | null) => void): () => void {
  const handle = (event: StorageEvent) => {
    // key null: the whole storage was cleared
    if (event.key !== TOKEN_KEY && event.key !== null) return;
    memoryToken = read(TOKEN_KEY);
    tokenChanged();
    listener(memoryToken);
  };
  window.addEventListener("storage", handle);
  return () => window.removeEventListener("storage", handle);
}

export function getStoredLanguage(): string | null {
  return read(LANGUAGE_KEY);
}

export function storeLanguage(language: string): void {
  write(LANGUAGE_KEY, language);
}

/** The announcement this browser dismissed (announcementKey), or null. */
export function getDismissedAnnouncement(): string | null {
  return read(ANNOUNCEMENT_KEY);
}

export function storeDismissedAnnouncement(key: string): void {
  write(ANNOUNCEMENT_KEY, key);
}

// The analysis page's saved views, per project, in this browser (src/analysisView.ts reads them).
const ANALYSIS_VIEWS_KEY = "collectEarthCloud.analysisViews.";

export function getAnalysisViews(projectId: string): string | null {
  return read(ANALYSIS_VIEWS_KEY + projectId);
}

export function storeAnalysisViews(projectId: string, text: string | null): void {
  write(ANALYSIS_VIEWS_KEY + projectId, text);
}

const ANALYSIS_RECENT_KEY = "collectEarthCloud.analysisRecent.";

/** The fields this person put in the analysis's rows and columns lately, in this project: offered first. */
export function getAnalysisRecent(projectId: string): string[] {
  try {
    const list: unknown = JSON.parse(read(ANALYSIS_RECENT_KEY + projectId) ?? "[]");
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function storeAnalysisRecent(projectId: string, fields: readonly string[]): void {
  write(ANALYSIS_RECENT_KEY + projectId, fields.length ? JSON.stringify(fields) : null);
}

/** Whether this browser closed Early warning's "How to read this page" (it opens until then). */
export function getWarningsGuideClosed(): boolean {
  return read(WARNINGS_GUIDE_KEY) === "1";
}

export function storeWarningsGuideClosed(closed: boolean): void {
  write(WARNINGS_GUIDE_KEY, closed ? "1" : null);
}

const NAV_FOLDED_KEY = "collectEarthCloud.navFolded";

/** The groups of the project menu this browser keeps folded, in every project. */
export function getNavFolded(): string[] {
  return (read(NAV_FOLDED_KEY) ?? "").split(",").filter(Boolean);
}

export function storeNavFolded(groups: readonly string[]): void {
  write(NAV_FOLDED_KEY, groups.join(",") || null);
}
