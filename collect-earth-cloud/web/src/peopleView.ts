import type { PeopleInvite, PersonRow, PersonStatus } from "./api";
import { csvText } from "./csv";
import { formatNumber } from "./format";
import type { MessageKey, Translate } from "./i18n";

// The People tab's words and numbers, pure: the status chips, how late a last sync is,
// the table's sorting, filtering and CSV, the activity calendar's weeks and shades, and
// the speed estimate's words.

const DAY_MS = 86_400_000;

export type ChipColor = "default" | "success" | "warning" | "error" | "primary" | "info";

/** A status chip's words and colour. Quiet is amber from the project's quiet days on, red from twice that. */
export function statusChip(t: Translate, status: PersonStatus): { label: string; color: ChipColor } {
  switch (status.kind) {
    case "noPlots":
      return { label: t("peopleTable.statusNoPlots"), color: "default" };
    case "finished":
      return { label: t("peopleTable.statusFinished"), color: "success" };
    case "neverStarted":
      return { label: t("peopleTable.statusNeverStarted"), color: "info" };
    case "quiet": {
      const days = status.days;
      return { label: t(days === 1 ? "peopleTable.statusQuietOne" : "peopleTable.statusQuiet", { n: days }), color: status.level === "red" ? "error" : "warning" };
    }
    case "working":
      return { label: t("peopleTable.statusWorking"), color: "primary" };
    case "disabled":
      return { label: t("peopleTable.statusDisabled"), color: "default" };
  }
}

/**
 * The warning next to a last sync: it follows the status, so it means the same as the
 * chip: quiet (neither a sync nor a plot download for the quiet days; red after twice
 * that). Finished people, people without plots or who never started get none.
 */
export function statusSyncLevel(status: PersonStatus): "amber" | "red" | null {
  return status.kind === "quiet" ? status.level : null;
}

/** "just now", "3 hours ago", "2 days ago" (how long ago a time was, in plain words). */
export function agoText(t: Translate, ms: number | null, now: number): string {
  if (ms === null) return t("peopleTable.never");
  const minutes = Math.max(0, Math.floor((now - ms) / 60_000));
  if (minutes < 1) return t("peopleTable.agoNow");
  if (minutes < 60) return t(minutes === 1 ? "peopleTable.agoMinute" : "peopleTable.agoMinutes", { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t(hours === 1 ? "peopleTable.agoHour" : "peopleTable.agoHours", { n: hours });
  const days = Math.floor(hours / 24);
  return t(days === 1 ? "peopleTable.agoDay" : "peopleTable.agoDays", { n: days });
}

/**
 * The people after one was just given `count` plots: the server's figures may be up to half a minute old after a change
 * (asOf), so the row is changed here rather than read again.
 */
export function withPlotsGiven(rows: readonly PersonRow[], userId: string, count: number): PersonRow[] {
  return rows.map((r) => {
    if (r.userId !== userId || count === 0) return r;
    const assigned = r.plots.assigned + count;
    const remaining = r.plots.remaining + count;
    const status: PersonStatus =
      r.status.kind === "noPlots" || r.status.kind === "finished" ? { kind: r.plots.submitted + r.plots.started > 0 ? "working" : "neverStarted" } : r.status;
    return { ...r, plots: { ...r.plots, assigned, remaining, done: (assigned - remaining) / assigned }, status };
  });
}

// --- sorting and filtering ----------------------------------------------------------

export type SortKey = "username" | "role" | "status" | "assigned" | "submitted" | "remaining" | "done" | "last7" | "pace" | "lastSync" | "lastSubmitted" | "agreement";

const STATUS_ORDER: Record<PersonStatus["kind"], number> = { quiet: 0, neverStarted: 1, disabled: 2, working: 3, finished: 4, noPlots: 5 };

function sortValue(row: PersonRow, key: SortKey): string | number | null {
  switch (key) {
    case "username":
      return row.username.toLowerCase();
    case "role":
      return row.role;
    case "status":
      // The most worrying first: red quiet, amber quiet (the longest first), never started…
      return STATUS_ORDER[row.status.kind] * 100_000 - (row.status.kind === "quiet" ? row.status.days : 0);
    case "assigned":
      return row.plots.assigned;
    case "submitted":
      return row.plots.submitted;
    case "remaining":
      return row.plots.remaining;
    case "done":
      return row.plots.done;
    case "last7":
      return row.submittedLast7;
    case "pace":
      return row.medianPerDay;
    case "lastSync":
      return row.lastSyncAt;
    case "lastSubmitted":
      return row.lastSubmittedAt;
    case "agreement":
      return row.agreement?.rate ?? null;
  }
}

/** The rows sorted by a column; empty values (never synced, no agreement yet) last either way; ties by name. */
export function sortPeople(rows: readonly PersonRow[], key: SortKey, direction: "asc" | "desc"): PersonRow[] {
  const sign = direction === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = sortValue(a, key);
    const vb = sortValue(b, key);
    if (va === null && vb !== null) return 1;
    if (vb === null && va !== null) return -1;
    if (va !== null && vb !== null && va !== vb) return (va < vb ? -1 : 1) * sign;
    // Agreement under the minimum of checks has no rate: then by how many checks there are so far.
    if (key === "agreement" && va === null && vb === null) {
      const ca = a.agreement?.compared ?? 0;
      const cb = b.agreement?.compared ?? 0;
      if (ca !== cb) return (ca < cb ? -1 : 1) * sign;
    }
    return a.username.localeCompare(b.username);
  });
}

/** A status to filter on, or "invited": only the invitation links nobody has used yet. */
export type StatusFilter = "all" | PersonStatus["kind"] | "invited";

/** The open links shown under the table's people: all of them with no filter, only the invitations (not the links for a new project file) with "invited". */
export function invitesShown<T extends Pick<PeopleInvite, "forUsername">>(invites: readonly T[], text: string, status: StatusFilter): T[] {
  if (text.trim()) return [];
  if (status === "all") return [...invites];
  if (status === "invited") return invites.filter((i) => i.forUsername === null);
  return [];
}

/** An open link in the list of links: its role and uses, and whom it is for when made on a person's page. */
export function inviteRowText(t: Translate, invite: Pick<PeopleInvite, "role" | "usedCount" | "maxUses" | "forUsername">): string {
  const used = { used: invite.usedCount, max: invite.maxUses };
  if (invite.forUsername !== null) return t("people.inviteRowFor", { person: invite.forUsername, ...used });
  return t("people.inviteRow", { role: t(`role.${invite.role}`), ...used });
}

/** The rows whose name holds the text (any case) and, unless "all", with that status. */
export function filterPeople(rows: readonly PersonRow[], text: string, status: StatusFilter): PersonRow[] {
  const needle = text.trim().toLowerCase();
  // "invited" holds no people: only the links nobody used yet (invitesShown).
  return rows.filter((r) => (status === "all" || r.status.kind === status) && (!needle || r.username.toLowerCase().includes(needle)));
}


/** The people table as CSV in the person's language (a header row, then one row per person). */
export function peopleCsv(t: Translate, rows: readonly PersonRow[], formatTime: (ms: number) => string, language = "en"): string {
  const header: MessageKey[] = [
    "peopleTable.name",
    "peopleTable.role",
    "peopleTable.status",
    "peopleTable.assigned",
    "peopleTable.submitted",
    "peopleTable.started",
    "peopleTable.remaining",
    "peopleTable.donePercent",
    "peopleTable.checksAssigned",
    "peopleTable.checksSubmitted",
    "peopleTable.last7",
    "peopleTable.pace",
    "peopleTable.lastSync",
    "peopleTable.lastSubmitted",
    "peopleTable.agreementPercent",
    "peopleTable.agreementCompared",
  ];
  const percent = (v: number | null) => (v === null ? null : Math.round(v * 1000) / 10);
  return csvText(
    header.map((k) => t(k)),
    rows.map((r) => [
      r.username,
      t(`role.${r.role}`),
      statusChip(t, r.status).label,
      r.plots.assigned,
      r.plots.submitted,
      r.plots.started,
      r.plots.remaining,
      percent(r.plots.done),
      r.checks?.assigned ?? null,
      r.checks?.submitted ?? null,
      r.submittedLast7,
      r.medianPerDay,
      r.lastSyncAt === null ? null : formatTime(r.lastSyncAt),
      r.lastSubmittedAt === null ? null : formatTime(r.lastSubmittedAt),
      percent(r.agreement?.rate ?? null),
      r.agreement?.compared ?? null,
    ]),
    language,
  );
}

// --- the activity calendar ------------------------------------------------------------

export interface CalendarCell {
  date: string;
  plots: number;
  checks: number;
  count: number;
}

export interface CalendarWeeks {
  /** Columns of 7 days, Monday first; null for days outside the span. */
  weeks: (CalendarCell | null)[][];
  /** The busiest day's count (at least 1). */
  max: number;
  from: string;
  to: string;
}

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
/** 0 = Monday … 6 = Sunday. */
const weekday = (date: string) => (new Date(Date.parse(`${date}T00:00:00Z`)).getUTCDay() + 6) % 7;

/**
 * The calendar from the first day with a submission (at most `maxWeeks` weeks back) to
 * today, as week columns. Without any submission: the last 4 weeks.
 */
export function calendarWeeks(days: readonly { date: string; plots: number; checks?: number }[], today: string, maxWeeks = 53): CalendarWeeks {
  const earliest = addDays(today, -(maxWeeks * 7 - 1));
  const first = days.length > 0 ? days[0].date : addDays(today, -27);
  const from = first < earliest ? earliest : first;
  const byDate = new Map(days.map((d) => [d.date, d]));
  const start = addDays(from, -weekday(from));
  const weeks: (CalendarCell | null)[][] = [];
  let max = 1;
  for (let day = start; day <= today; day = addDays(day, 7)) {
    const column: (CalendarCell | null)[] = [];
    for (let i = 0; i < 7; i++) {
      const date = addDays(day, i);
      if (date < from || date > today) {
        column.push(null);
        continue;
      }
      const d = byDate.get(date);
      const cell = { date, plots: d?.plots ?? 0, checks: d?.checks ?? 0, count: (d?.plots ?? 0) + (d?.checks ?? 0) };
      if (cell.count > max) max = cell.count;
      column.push(cell);
    }
    weeks.push(column);
  }
  return { weeks, max, from, to: today };
}

/** A day's shade, 0 (nothing) to 4 (the busiest days), in even steps of the busiest day. */
export function heatLevel(count: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  return Math.min(4, Math.max(1, Math.ceil((count / Math.max(1, max)) * 4))) as 1 | 2 | 3 | 4;
}

// --- speed ------------------------------------------------------------------------------

/** "8 s", "1 min 30 s", "12 min". */
export function durationText(t: Translate, ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return t("person.seconds", { n: seconds });
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 || minutes >= 10 ? t("person.minutes", { n: minutes }) : t("person.minutesSeconds", { m: minutes, s: rest });
}

/** The usual time between two submissions: "under 1 s" rather than "0 s" when it rounds to nothing. */
export function medianGapText(t: Translate, ms: number): string {
  return Math.round(ms / 1000) === 0 ? t("person.under", { d: durationText(t, 1000) }) : durationText(t, ms);
}

/** A speed bin's words: "under 15 s", "15 s to 30 s", … */
export function bucketLabel(t: Translate, buckets: readonly { upToMs: number }[], index: number): string {
  const upTo = durationText(t, buckets[index].upToMs);
  if (index === 0) return t("person.under", { d: upTo });
  return t("person.between", { from: durationText(t, buckets[index - 1].upToMs), to: upTo });
}

/** "3 submissions came less than 20 s after the one before…": the project's own threshold (fastSeconds). */
export function veryFastText(t: Translate, speed: { veryFast: number; veryFastSeconds: number }, language: string): string {
  return t(speed.veryFast === 1 ? "person.veryFastOne" : "person.veryFastMany", {
    n: formatNumber(speed.veryFast, language),
    d: durationText(t, speed.veryFastSeconds * 1000),
  });
}

/** Plots a day, with one decimal when under 10. */
export function perDayText(value: number | null, language: string): string {
  if (value === null) return "—";
  try {
    return new Intl.NumberFormat(language, { maximumFractionDigits: value < 10 ? 1 : 0 }).format(value);
  } catch {
    return String(Math.round(value * 10) / 10);
  }
}

/** What the remove dialog says removing someone leaves behind (removeMember drops their plots and copies). */
export function removalText(t: Translate, removal: { plots: number; copies: number } | undefined, language: string): string[] {
  if (!removal) return [];
  const out: string[] = [];
  const n = (v: number) => formatNumber(v, language);
  if (removal.plots > 0) out.push(t(removal.plots === 1 ? "person.removePlotsOne" : "person.removePlots", { n: n(removal.plots) }));
  if (removal.copies > 0) out.push(t(removal.copies === 1 ? "person.removeCopiesOne" : "person.removeCopies", { n: n(removal.copies) }));
  return out;
}

// --- the workload board -------------------------------------------------------------------

/** The days the pace is taken over: the plots submitted in them, divided by them (days off count). */
export const PACE_DAYS = 7;

/** One person's line on the workload board: what is left, their recent pace and when they would finish. */
export interface Workload {
  userId: string;
  username: string;
  /** Plots still to assess, over all their plot files (copies to compare not counted). */
  left: number;
  /** Their plots done, of `assigned`. */
  done: number;
  assigned: number;
  checksLeft: number;
  /** Plots a day over the last PACE_DAYS days; null when they submitted nothing in them. */
  pace: number | null;
  /** Days from today to finish at that pace; 0 when nothing is left; null without a pace. */
  daysLeft: number | null;
  /** The day they would finish (YYYY-MM-DD); null without a pace or plots. */
  finish: string | null;
}

/** The estimate for `left` plots at `pace` plots a day from `today`. */
export function finishOf(left: number, pace: number | null, today: string): { daysLeft: number | null; finish: string | null } {
  if (left <= 0) return { daysLeft: 0, finish: null };
  if (pace === null || pace <= 0) return { daysLeft: null, finish: null };
  const daysLeft = Math.ceil(left / pace);
  return { daysLeft, finish: addDays(today, daysLeft) };
}

/** A person's workload line; `left` replaces what they have left (to show the result of a move). */
export function workloadOf(row: PersonRow, today: string, left = row.plots.remaining): Workload {
  const pace = row.submittedLast7 > 0 ? row.submittedLast7 / PACE_DAYS : null;
  return {
    userId: row.userId,
    username: row.username,
    left,
    done: row.plots.assigned - row.plots.remaining,
    assigned: row.plots.assigned,
    checksLeft: row.checks?.remaining ?? 0,
    pace,
    ...finishOf(left, pace, today),
  };
}

/** The board's people: those who hold plots, and the collectors who hold none yet (they can be given some). */
export function workloadRows(rows: readonly PersonRow[], today: string): Workload[] {
  return rows.filter((r) => r.plots.assigned > 0 || (r.role === "operator" && r.status.kind !== "disabled")).map((r) => workloadOf(r, today));
}

export type WorkloadSortKey = "username" | "left" | "done" | "pace" | "finish";

/** How late someone finishes: nothing left first, then by days, then plots left without a pace (they would never finish). */
function finishRank(w: Workload): number {
  if (w.left <= 0) return -1;
  return w.daysLeft ?? Number.POSITIVE_INFINITY;
}

/** The board sorted by a column; ties by plots left (most first), then by name. Without a pace, last ascending. */
export function sortWorkload(rows: readonly Workload[], key: WorkloadSortKey, direction: "asc" | "desc"): Workload[] {
  const sign = direction === "asc" ? 1 : -1;
  const value = (w: Workload): string | number => {
    switch (key) {
      case "username":
        return w.username.toLowerCase();
      case "left":
        return w.left;
      case "done":
        return w.assigned > 0 ? w.done / w.assigned : -1;
      case "pace":
        return w.pace ?? -1;
      case "finish":
        return finishRank(w);
    }
  };
  return [...rows].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va !== vb) return (va < vb ? -1 : 1) * sign;
    return b.left - a.left || a.username.localeCompare(b.username);
  });
}

/** Who would finish last, and the day everyone would be done; null when someone with plots left has no pace, or nobody has any left. */
export function lastToFinish(rows: readonly Workload[]): { last: Workload; date: string } | null {
  const busy = rows.filter((w) => w.left > 0);
  if (busy.length === 0 || busy.some((w) => w.finish === null)) return null;
  const last = sortWorkload(busy, "finish", "desc")[0];
  return { last, date: last.finish as string };
}

/** The people with plots left and no pace (nothing submitted in the last PACE_DAYS days). */
export function withoutPace(rows: readonly Workload[]): number {
  return rows.filter((w) => w.left > 0 && w.pace === null).length;
}

/** The finish cell: "today", "tomorrow", "in 12 days"; "Finished" with nothing left; "—" without a pace. */
export function finishWhen(t: Translate, w: Pick<Workload, "left" | "daysLeft">, language: string): string {
  if (w.left <= 0) return w.daysLeft === 0 ? t("peopleTable.title.workloadFinished") : "—";
  if (w.daysLeft === null) return "—";
  if (w.daysLeft <= 0) return t("peopleTable.title.workloadToday");
  if (w.daysLeft === 1) return t("peopleTable.title.workloadTomorrow");
  return t("peopleTable.title.workloadInDays", { n: formatNumber(w.daysLeft, language) });
}

/** One person's workload in a line, for narrow screens: "27 left to do · 0.7 a day · about 22 Dec 2026". */
export function workloadLine(t: Translate, w: Workload, language: string, dayText: (date: string) => string): string {
  const parts = [t("peopleTable.leftCount", { n: formatNumber(w.left, language) })];
  if (w.left > 0) {
    parts.push(w.pace === null ? t("peopleTable.title.workloadNoPaceTip") : t("peopleTable.title.workloadPerDay", { n: perDayText(w.pace, language) }));
    if (w.finish !== null) parts.push(t("peopleTable.title.workloadAbout", { date: dayText(w.finish) }));
  } else if (w.daysLeft === 0) {
    parts.push(t("peopleTable.title.workloadFinished"));
  }
  return parts.join(" · ");
}

/** Under the plots left: "and 3 copies to compare", "and 1 copy to compare". */
export function checksLeftText(t: Translate, checksLeft: number, language: string): string {
  return t(checksLeft === 1 ? "peopleTable.title.workloadChecksOne" : "peopleTable.title.workloadChecks", { n: formatNumber(checksLeft, language) });
}

/** In a sentence: "finishing about 3 Dec 2026", "nothing submitted in the last 7 days", "nothing left to assess". */
export function finishPhrase(t: Translate, w: Pick<Workload, "left" | "finish">, dayText: (date: string) => string): string {
  if (w.left <= 0) return t("divide.moveButton.finishDone");
  if (w.finish === null) return t("divide.moveButton.finishNoPace");
  return t("divide.moveButton.finishAbout", { date: dayText(w.finish) });
}

/** A plot file in the "Move plots" dialog: the plots the person still has to assess there (started or not). */
export function fileLeft(file: { plots: { started: number; notStarted: number } }): number {
  return file.plots.started + file.plots.notStarted;
}

/** The number typed in the "Move plots" dialog: a whole number from 1 to `max`, or null. */
export function moveCount(text: string, max: number): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return n >= 1 && n <= max ? n : null;
}
