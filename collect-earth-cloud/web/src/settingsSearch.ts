// The project page's search for its options and settings: what each section and card of the project is called and
// says, in the language chosen, matched against what is typed; choosing one opens its page and shows it (reveal.ts).
// The places are listed by hand in settingsIndex.ts, each named by the texts its page already shows, so a search finds
// what the page calls it, in every language, with no words of its own to translate.

import type { MessageKey } from "./i18n";
import type { ProjectTab } from "./router";

/** Who reaches a place: coordinators have every tab, reviewers some (ProjectPage's REVIEWER_TABS) */
export type SearchRole = "admin" | "reviewer";

/** What decides whether a place is there for this project and this server */
export interface SearchContext {
  role: SearchRole;
  /** Collect Earth's own dashboard (one person, on their computer): no people, plot files, sharing... */
  local: boolean;
  /** The server has the AI assistant set up (server-info's aiAvailable): without it, its cards are not there */
  ai: boolean;
}

export interface SettingPlace {
  /** The anchor the page marks it with (data-setting); unique on its tab and view (a card on two pages has it on both) */
  id: string;
  tab: ProjectTab;
  view?: string;
  /** What it is called on the page */
  title: MessageKey;
  /** Texts of the page about it (its introduction, its fields): searched, and the first shown under the title */
  words?: readonly MessageKey[];
  /** Default: coordinators only */
  roles?: readonly SearchRole[];
  /** Not in Collect Earth's own dashboard */
  notLocal?: boolean;
  /** Only in Collect Earth's own dashboard */
  localOnly?: boolean;
  /** Only where the server has the AI assistant */
  needsAi?: boolean;
}

export interface SettingMatch {
  place: SettingPlace;
  title: string;
  /** Where it is: "Project › Plots" */
  where: string;
  /** The text found, when not in the title: what to show under it */
  detail: string | null;
}

/** Lower case, without accents, spaces made one: "Clé" and "cle", "Parcelle" and "parcelle" match */
export function folded(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** The words of a search, each to be found (in any order) */
export function searchWords(query: string): string[] {
  return folded(query).split(/[\s,;:.·›/()"'«»“”-]+/).filter((w) => w.length > 0);
}

const startsWord = (text: string, word: string) => text.startsWith(word) || text.includes(` ${word}`) || new RegExp(`[^a-z0-9]${escape(word)}`).test(text);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether a place is there for this person and this project */
export function isReachable(place: SettingPlace, context: SearchContext): boolean {
  if (!(place.roles ?? ["admin"]).includes(context.role)) return false;
  if (context.local && place.notLocal) return false;
  if (!context.local && place.localOnly) return false;
  if (place.needsAi && !context.ai) return false;
  return true;
}

/**
 * The places that hold every word typed, in their title, their texts or where they are, best first: a title that
 * starts with the search, then one with a word starting so, then the others; at most `limit`
 */
export function searchSettings(
  places: readonly SettingPlace[],
  query: string,
  context: SearchContext,
  text: (key: MessageKey) => string,
  where: (place: SettingPlace) => string,
  limit = 12,
): SettingMatch[] {
  const words = searchWords(query);
  if (words.length === 0) return [];
  const whole = folded(query);
  const scored: Array<{ match: SettingMatch; score: number; order: number }> = [];
  places.forEach((place, order) => {
    if (!isReachable(place, context)) return;
    const title = text(place.title);
    const titleF = folded(title);
    const texts = (place.words ?? []).map((k) => text(k));
    const textsF = texts.map(folded);
    const whereText = where(place);
    const whereF = folded(whereText);
    let score = 0;
    for (const word of words) {
      if (titleF.startsWith(word)) score += 40;
      else if (startsWord(titleF, word)) score += 30;
      else if (titleF.includes(word)) score += 20;
      else if (textsF.some((t) => startsWord(t, word))) score += 10;
      else if (textsF.some((t) => t.includes(word))) score += 6;
      else if (startsWord(whereF, word)) score += 4;
      else return;
    }
    if (titleF.startsWith(whole)) score += 50;
    else if (titleF.includes(whole)) score += 25;
    // the text that holds the words, when the title does not: it says why this place came up
    const inTitle = words.every((w) => titleF.includes(w));
    const found = inTitle ? -1 : textsF.findIndex((t) => words.some((w) => t.includes(w)));
    const detail = found >= 0 ? excerpt(texts[found], words) : null;
    scored.push({ match: { place, title, where: whereText, detail }, score, order });
  });
  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return scored.slice(0, limit).map((s) => s.match);
}

/** Up to 90 characters of a text around the first word found, with … where it is cut */
export function excerpt(text: string, words: readonly string[], size = 90): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= size) return clean;
  const f = folded(clean);
  // folding keeps the length of letters with their accents taken off (NFD then removed): positions agree for
  // the usual texts; a text whose folding changes its length is shown from its start
  const found = f.length === clean.length ? words.map((w) => f.indexOf(w)).filter((i) => i >= 0) : [];
  const at = found.length ? Math.min(...found) : 0;
  const start = Math.max(0, Math.min(at - 25, clean.length - size));
  const cut = clean.slice(start, start + size).trim();
  return `${start > 0 ? "…" : ""}${cut}${start + size < clean.length ? "…" : ""}`;
}
