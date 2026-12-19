import type { ActivityPage, DailyRow, DecisionRow, DifferenceRow, LogItem, LogKind } from "./api";
import { ApiError, asStatus } from "./api";
import { csvText } from "./csv";
import { formatNumber } from "./format";
import { isoWeekOf, weekMonday } from "./isoWeek";
import type { MessageKey, Translate } from "./i18n";
import type { AnswerOptions } from "./api";

// The Activity tab's words, pure: a sentence for each row of the log, the filters' names,
// the weeks of the weekly summary (in the browser's time zone) and the downloads' CSV.

/** The log's kinds, as the filter names them. */
export const LOG_KIND_LABELS: Record<LogKind, MessageKey> = {
  all: "activity.kind.all",
  records: "activity.kind.records",
  submitted: "activity.kind.submitted",
  resubmitted: "activity.kind.resubmitted",
  draft: "activity.kind.draft",
  unsubmitted: "activity.kind.unsubmitted",
  deleted: "activity.kind.deleted",
  coordinators: "activity.kind.coordinators",
  decisions: "activity.kind.decisions",
  people: "activity.kind.people",
  files: "activity.kind.files",
  settings: "activity.kind.settings",
  downloads: "activity.kind.downloads",
};

/** Kinds that are Collect Earth's saves (shown under one heading in the menu), the others the coordinators'. */
export const RECORD_LOG_KINDS: readonly LogKind[] = ["records", "submitted", "resubmitted", "draft", "unsubmitted", "deleted"];
export const COORDINATOR_LOG_KINDS: readonly LogKind[] = ["coordinators", "decisions", "people", "files", "settings", "downloads"];

const RECORD_KEYS = {
  created: "activity.record.created",
  updated: "activity.record.updated",
  submitted: "activity.record.submitted",
  resubmitted: "activity.record.resubmitted",
  unsubmitted: "activity.record.unsubmitted",
  deleted: "activity.record.deleted",
} as const satisfies Record<string, MessageKey>;

/** The local mode's (one person): "You submitted plot 17". */
const RECORD_KEYS_LOCAL = {
  created: "activity.recordLocal.created",
  updated: "activity.recordLocal.updated",
  submitted: "activity.recordLocal.submitted",
  resubmitted: "activity.recordLocal.resubmitted",
  unsubmitted: "activity.recordLocal.unsubmitted",
  deleted: "activity.recordLocal.deleted",
} as const satisfies Record<keyof typeof RECORD_KEYS, MessageKey>;

/** The same for a quality check (its own sentences: in es, fr and pt a check and a plot differ in gender). */
const CHECK_KEYS = {
  created: "activity.check.created",
  updated: "activity.check.updated",
  submitted: "activity.check.submitted",
  resubmitted: "activity.check.resubmitted",
  unsubmitted: "activity.check.unsubmitted",
  deleted: "activity.check.deleted",
} as const satisfies Record<string, MessageKey>;

const DECISION_KEYS = {
  first: "quality.decision.first",
  check: "quality.decision.check",
  recheck: "quality.decision.recheck",
  correct: "quality.decision.correct",
} as const satisfies Record<string, MessageKey>;

const SETTING_KEYS: Record<string, MessageKey> = {
  quality: "activity.setting.quality",
  round: "activity.setting.round",
  ai: "activity.setting.ai",
  name: "activity.setting.name",
  progress: "activity.setting.progress",
  sampling: "activity.setting.sampling",
  plotLayout: "activity.setting.plotLayout",
  imagery: "activity.setting.imagery",
};

const EXPORT_KEYS: Record<string, MessageKey> = {
  people: "activity.export.people",
  daily: "activity.export.daily",
  decisions: "activity.export.decisions",
  differences: "activity.export.differences",
  "collect-backup": "activity.export.collectBackup",
  ipcc: "ipcc.logged",
  analysis: "activity.export.analysis",
  standalone: "activity.export.standalone",
  samplingDesign: "activity.export.samplingDesign",
  training_scores: "activity.export.trainingScores",
  training_answers: "activity.export.trainingAnswers",
};

/** What was downloaded: the stand-alone analysis file says whether without the plots' locations. */
function exportKey(d: Record<string, unknown>): MessageKey {
  if (d.kind === "analysis" && d.coordinates === false) return "activity.export.analysisNoPositions";
  if (d.kind === "collect-backup" && d.format === "collect") return "backup.collect.inLog";
  return EXPORT_KEYS[d.kind as string];
}

/** Who did it: their name, "(no longer in the project)" after it, or someone without a name. */
function who(t: Translate, name: string | null): string {
  return name ?? t("activity.someone");
}

/** A person named in an entry's details, by their name now. */
function personOf(t: Translate, page: Pick<ActivityPage, "people">, id: unknown): string {
  if (typeof id !== "string") return t("activity.someone");
  const p = page.people[id];
  if (!p || p.name === null) return t("activity.removedPerson");
  return p.removed ? t("activity.removedNamed", { name: p.name }) : p.name;
}

/** A person named in an entry's details by their name now, whether or not they are in the project (null: an account deleted). */
function nameOf(t: Translate, page: Pick<ActivityPage, "people">, id: unknown): string {
  return (typeof id === "string" ? page.people[id]?.name : null) ?? t("activity.removedPerson");
}

function fileOf(t: Translate, page: Pick<ActivityPage, "files">, id: unknown): string {
  const name = typeof id === "string" ? page.files[id] : undefined;
  return name ?? t("activity.removedFile");
}

const num = (v: unknown, language: string) => formatNumber(typeof v === "number" ? v : Number(v) || 0, language);
/** The singular key when the count is 1, else the plural one. */
const byCount = (v: unknown, one: MessageKey, many: MessageKey): MessageKey => (Number(v) === 1 ? one : many);
/** A rename's new name, when the log has it (older entries do not). */
const newName = (d: Record<string, unknown>): string | null => (d.setting === "name" && typeof d.name === "string" && d.name ? d.name : null);

/** The weekly summary refused for the viewer's role (it is the coordinators'): trying again cannot help. */
export function weeklyNotForRole(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403;
}

/**
 * What a row of the log says, without its time: "maria submitted plot 17". `local`: the local mode
 * (one person, on their own computer), where everything was done by you or sent by your Collect
 * Earth: "You submitted plot 17", "Plot file plots.csv loaded (120 plots)".
 */
/**
 * A row's sentence split around its plot, so the plot itself can be the link to its page; `plot: null` when the
 * sentence names no plot.
 */
export function logSentenceParts(
  t: Translate,
  item: LogItem,
  page: Pick<ActivityPage, "people" | "files">,
  language: string,
  options: { local?: boolean } = {},
): { before: string; plot: string | null; after: string } {
  const OPEN = "\u0001";
  const CLOSE = "\u0002";
  const marking: Translate = (key, params) => t(key, params && typeof params.plot === "string" ? { ...params, plot: `${OPEN}${params.plot}${CLOSE}` } : params);
  const text = logSentence(marking, item, page, language, options);
  const start = text.indexOf(OPEN);
  const end = text.lastIndexOf(CLOSE);
  const clean = (part: string) => part.replaceAll(OPEN, "").replaceAll(CLOSE, "");
  if (start < 0 || end < start) return { before: clean(text), plot: null, after: "" };
  return { before: clean(text.slice(0, start)), plot: clean(text.slice(start + 1, end)), after: clean(text.slice(end + 1)) };
}

/**
 * The plot a row of the log opens (its page), or null when the row is about none: a record's plot, and the plot an
 * action names (a decision, a correction). Until 22 Nov 2026 only decisions were taken, and the row then showed the
 * sentence up to the plot: "rev-omar corrected plot" with neither the plot nor what follows it.
 */
export function logPlotOf(item: LogItem): string | null {
  if (item.type === "record") return item.plot;
  return typeof item.details.plot === "string" && item.details.plot !== "" ? item.details.plot : null;
}

export function logSentence(t: Translate, item: LogItem, page: Pick<ActivityPage, "people" | "files">, language: string, options: { local?: boolean } = {}): string {
  const local = options.local === true;
  if (item.type === "record") {
    // Coordinators see which records are checks (the log is theirs only).
    if (item.assessment === "check") return t(CHECK_KEYS[item.change], { person: item.person, plot: item.name });
    const plot = item.assessment === "other" ? t("activity.roundOf", { plot: item.name, round: item.round }) : item.name;
    return local ? t(RECORD_KEYS_LOCAL[item.change], { plot }) : t(RECORD_KEYS[item.change], { person: item.person, plot });
  }
  const d = item.details;
  const actor = who(t, item.person);
  const plot = item.plotName ?? (typeof d.plot === "string" ? d.plot : "");
  if (local) {
    const sentence = localAuditSentence(t, item.action, d, page, language);
    if (sentence !== null) return sentence;
  }
  switch (item.action) {
    case "invite.created":
      if (typeof d.forUserId === "string") return t("activity.audit.inviteFor", { actor, person: personOf(t, page, d.forUserId) });
      return t("activity.audit.invite", { actor, role: typeof d.role === "string" ? t(`role.${d.role === "admin" || d.role === "reviewer" ? d.role : "operator"}`) : t("role.operator") });
    case "invite.revoked":
      return t("activity.audit.inviteRevoked", { actor });
    // Someone added by name may never have joined: named as they are, not as a person who left
    case "offer.created":
      return t("activity.audit.offer", { actor, person: nameOf(t, page, d.userId), role: t(`role.${d.role === "admin" || d.role === "reviewer" ? d.role : "operator"}`) });
    case "offer.cancelled":
      return t("activity.audit.offerCancelled", { actor });
    case "offer.accepted":
      return t("activity.audit.offerAccepted", { actor });
    case "offer.declined":
      return t("activity.audit.offerDeclined", { actor });
    case "member.removed":
      return t("activity.audit.removed", { actor, person: personOf(t, page, d.userId) });
    case "member.signed_out":
      return t("activity.audit.signedOut", { actor, person: personOf(t, page, d.userId) });
    case "member.anonymized":
      return t(d.records === 1 ? "activity.audit.anonymizedOne" : "activity.audit.anonymized", { actor, count: num(d.records, language) });
    case "records.given":
      return t(byCount(d.records, "activity.audit.givenOne", "activity.audit.given"), { actor, count: num(d.records, language), person: personOf(t, page, d.userId) });
    case "member.role":
      return t("activity.audit.role", { actor, person: personOf(t, page, d.userId), role: t(`role.${d.role === "admin" || d.role === "reviewer" ? d.role : "operator"}`) });
    case "member.excluded":
      return t(d.excluded === false ? "activity.audit.included" : "activity.audit.excluded", { actor, person: personOf(t, page, d.userId) });
    case "cep.replaced":
      return t("activity.audit.cep", { actor });
    case "project.imported":
      if (d.source === "collect-earth") return t("activity.audit.collectImported", { actor, count: num(d.records, language) });
      return typeof d.ceoProjectId === "number"
        ? t("activity.audit.ceoImported", { actor, id: String(d.ceoProjectId) })
        : t("activity.audit.ceoImportedPlain", { actor });
    case "survey.replaced":
      return t("activity.audit.survey", { actor });
    case "survey.edited":
      return d.restored === true
        ? t("activity.audit.surveyRestored", { actor })
        : t("activity.audit.surveyEdited", { actor, count: num(d.changes, language) });
    case "csv.uploaded":
      return t(byCount(d.plots, "activity.audit.csvOne", "activity.audit.csv"), { actor, file: fileOf(t, page, d.csvFileId), count: num(d.plots, language) });
    case "assignments.set":
      return t("activity.audit.assignments", { actor });
    case "division.applied":
      // over the project's plots (every plot file, one set)
      if (d.scope === "project") return t(byCount(d.people, "activity.audit.dividedProjectOne", "activity.audit.dividedProject"), { actor, count: num(d.people, language) });
      if (d.mode === "whole") return t("activity.audit.whole", { actor, file: fileOf(t, page, d.csvFileId) });
      return t(byCount(d.people, "activity.audit.dividedOne", "activity.audit.divided"), { actor, file: fileOf(t, page, d.csvFileId), count: num(d.people, language) });
    case "plots.moved":
      if (d.scope === "project")
        return t(d.moved === 1 ? "activity.audit.movedProjectOne" : "activity.audit.movedProject", { actor, count: num(d.moved, language), from: personOf(t, page, d.fromUserId), to: personOf(t, page, d.toUserId) });
      return t(d.moved === 1 ? "activity.audit.movedOne" : "activity.audit.moved", { actor, count: num(d.moved, language), file: fileOf(t, page, d.csvFileId), from: personOf(t, page, d.fromUserId), to: personOf(t, page, d.toUserId) });
    case "plots.taken":
      if (d.toUserId) return t(d.count === 1 ? "activity.audit.gaveProjectOne" : "activity.audit.gaveProject", { actor, count: num(d.count, language), to: personOf(t, page, d.toUserId) });
      // a coordinator taking plots of the project to assess themselves
      return t(d.count === 1 ? "activity.audit.takenOne" : "activity.audit.taken", { actor, count: num(d.count, language) });
    case "plots.rebalanced":
      // "Share again what is left" on a plot file's page: how many people shared the plots left, how many moved.
      return t("activity.audit.moved.rebalanced", { actor, count: num(d.people, language), file: fileOf(t, page, d.csvFileId), moved: num(d.moved, language) });
    case "decision.set":
      return t("activity.audit.decided", { actor, plot, decision: t(DECISION_KEYS[d.decision === "first" || d.decision === "check" || d.decision === "correct" ? d.decision : "recheck"]) });
    case "corrections.assigned":
      return t("activity.audit.correctionsAssigned", { actor, count: num(d.count, language) });
    case "correction.saved":
      return t("activity.audit.correctionSaved", { actor, plot });
    case "decision.deleted":
      return t("activity.audit.undone", { actor, plot });
    case "decision.bulk":
    // One decision for plots picked in the review list (decisions:apply): said as the bulk rules are
    case "decision.applied":
      return t(d.count === 1 ? "activity.audit.bulkOne" : "activity.audit.bulk", { actor, count: num(d.count, language), decision: t(DECISION_KEYS[d.decision === "first" || d.decision === "check" || d.decision === "correct" ? d.decision : "recheck"]) });
    case "settings.changed":
      if (d.setting === "ai") return t(d.enabled === true ? "activity.audit.aiOn" : "activity.audit.aiOff", { actor });
      if (d.setting === "name") {
        const name = newName(d);
        return name !== null ? t("activity.audit.renamed", { actor, name }) : t("activity.audit.renamedPlain", { actor });
      }
      if (d.setting === "copy") return t("activity.audit.copied", { actor, name: typeof d.from === "string" ? d.from : "" });
      if (d.setting === "status") return t("activity.audit.status", { actor, status: t(`project.status.${asStatus(d.status)}`).toLocaleLowerCase(language) });
      return t("activity.audit.settings", { actor, what: t(SETTING_KEYS[String(d.setting)] ?? "activity.setting.other") });
    case "sampling.drawn":
      if (d.automatic === true) return t(byCount(d.drawn, "activity.audit.sampledAutoOne", "activity.audit.sampledAuto"), { count: num(d.drawn, language) });
      return t(byCount(d.drawn, "activity.audit.sampledOne", "activity.audit.sampled"), { actor, count: num(d.drawn, language) });
    case "reference.changed":
      // Reference answers from a file: uploaded (how many plots) or deleted.
      if (d.external === "deleted") return t("activity.audit.referenceAnswersDeleted", { actor });
      if (d.external === "uploaded") return t("activity.audit.referenceAnswers", { actor, count: num(d.plots, language) });
      if (Number(d.removed) > 0 && !(Number(d.added) > 0)) return t(byCount(d.removed, "activity.audit.referenceRemovedOne", "activity.audit.referenceRemoved"), { actor, count: num(d.removed, language) });
      return t(byCount(d.added, "activity.audit.referenceAddedOne", "activity.audit.referenceAdded"), { actor, count: num(d.added, language), file: fileOf(t, page, d.csvFileId) });
    case "training.synced":
      return t(Number(d.records) === 1 ? "activity.audit.trainingSyncedOne" : "activity.audit.trainingSynced", { actor, count: num(d.records, language) });
    case "training.changed": {
      const change = typeof d.change === "string" && ["created", "changed", "deleted", "members", "golden", "attempts", "finished"].includes(d.change) ? d.change : "changed";
      return t(`activity.audit.training.${change}` as "activity.audit.training.changed", { actor, name: typeof d.name === "string" ? d.name : "" });
    }
    case "export.downloaded":
      if (typeof d.kind === "string" && EXPORT_KEYS[d.kind]) {
        // an IPCC export is named by its file (five of them read the same in a row)
        const what = d.kind === "ipcc" && typeof d.name === "string" && d.name !== "" ? t("ipcc.loggedFile", { file: d.name }) : t(exportKey(d));
        return t(d.completed === false ? "activity.audit.downloadStopped" : "activity.audit.download", { actor, what });
      }
      if (d.coordinates === false) return t("activity.audit.downloadDataNoPositions", { actor, count: num(d.records, language) });
      return t(byCount(d.records, "activity.audit.downloadDataOne", "activity.audit.downloadData"), { actor, count: num(d.records, language) });
    case "link.created":
    case "link.revoked": {
      // A progress link for funders (Task 18): its note, when it has one.
      const label = typeof d.label === "string" && d.label ? d.label : null;
      const created = item.action === "link.created";
      if (label) return t(created ? "activity.audit.linkCreated" : "activity.audit.linkRevoked", { actor, label });
      return t(created ? "activity.audit.linkCreatedPlain" : "activity.audit.linkRevokedPlain", { actor });
    }
    default:
      return t("activity.audit.other", { actor, action: item.action });
  }
}

/** The local mode's sentences for what happens alone: the files Collect Earth sends, your settings and downloads (null: another action). */
function localAuditSentence(t: Translate, action: string, d: Record<string, unknown>, page: Pick<ActivityPage, "files">, language: string): string | null {
  switch (action) {
    case "cep.replaced":
      return t("activity.auditLocal.cep");
    case "survey.replaced":
      return t("activity.auditLocal.survey");
    case "csv.uploaded":
      return t(byCount(d.plots, "activity.auditLocal.csvOne", "activity.auditLocal.csv"), { file: fileOf(t, page, d.csvFileId), count: num(d.plots, language) });
    case "settings.changed":
      if (d.setting === "name") {
        const name = newName(d);
        return name !== null ? t("activity.auditLocal.renamed", { name }) : t("activity.auditLocal.renamedPlain");
      }
      return t("activity.auditLocal.settings", { what: t(SETTING_KEYS[String(d.setting)] ?? "activity.setting.other") });
    case "export.downloaded":
      if (typeof d.kind === "string" && EXPORT_KEYS[d.kind]) {
        return t(d.completed === false ? "activity.auditLocal.downloadStopped" : "activity.auditLocal.download", { what: t(exportKey(d)) });
      }
      if (d.coordinates === false) return t("activity.auditLocal.downloadDataNoPositions", { count: num(d.records, language) });
      return t(byCount(d.records, "activity.auditLocal.downloadDataOne", "activity.auditLocal.downloadData"), { count: num(d.records, language) });
    default:
      return null;
  }
}

// --- weeks, in the browser's time zone ------------------------------------------------------

export { isIsoWeek, isoWeekOf, weekMonday } from "./isoWeek";

const pad = (n: number) => String(n).padStart(2, "0");

/** A calendar day written YYYY-MM-DD, in the browser's time zone. */
export function localDay(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** An ISO week as a range of days in the language: "Oct 26 – Nov 1, 2026" (en), "26 oct – 1 nov 2026" (fr). */
export function weekRangeText(week: string, language: string): string {
  const start = new Date(`${weekMonday(week)}T00:00:00Z`);
  const end = new Date(start.getTime() + 6 * 86_400_000);
  return new Intl.DateTimeFormat(language, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).formatRange(start, end);
}

/** The week `n` weeks after (before, when negative) the one given. */
export function shiftWeek(week: string, n: number): string {
  const monday = Date.parse(`${weekMonday(week)}T00:00:00Z`) + n * 7 * 86_400_000;
  return isoWeekOf(new Date(monday).toISOString().slice(0, 10));
}

/** The start of a calendar day in the browser's time zone (ms), for the log's date filter. */
export function dayStartMs(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
}

/** The start of the day after (the filter's end, not included). */
export function dayAfterMs(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d + 1).getTime();
}

// --- the downloads ----------------------------------------------------------------------------

/** Daily activity: per day and person, plots and checks first submitted and the other saves. */
export function dailyCsv(t: Translate, rows: readonly DailyRow[], language: string): string {
  const header: MessageKey[] = [
    "activity.csv.date",
    "activity.csv.person",
    "activity.csv.plots",
    "activity.csv.checks",
    "activity.csv.submittedAgain",
    "activity.csv.drafts",
    "activity.csv.reopened",
    "activity.csv.deleted",
  ];
  return csvText(
    header.map((k) => t(k)),
    rows.map((r) => [r.date, r.person, r.plots, r.checks, r.submittedAgain, r.drafts, r.reopened, r.deleted]),
    language,
  );
}

/** Review decisions: one row per decided plot, the newest first. */
export function decisionsCsv(t: Translate, rows: readonly DecisionRow[], formatTime: (ms: number) => string, language: string): string {
  const header: MessageKey[] = ["activity.csv.plot", "activity.csv.decision", "activity.csv.comment", "activity.csv.decidedBy", "activity.csv.decidedAt", "activity.csv.byAssessor", "activity.csv.bulk"];
  const yesNo = (v: boolean | null) => (v === null ? null : t(v ? "activity.csv.yes" : "activity.csv.no"));
  return csvText(
    header.map((k) => t(k)),
    rows.map((r) => [r.name, t(DECISION_KEYS[r.decision]), r.comment, r.decidedBy, formatTime(r.decidedAt), yesNo(r.byAssessor), yesNo(r.bulk)]),
    language,
  );
}

/** An answer as the survey labels it, with its code when it has a label ("Forest (F)"); several stay as given. */
export function answerLabel(options: AnswerOptions, key: string, value: string): string {
  const label = options[key]?.find((o) => o.code === value)?.label;
  return label && label !== value ? `${label} (${value})` : value;
}

/** Differences: one row per question that differs between a first assessment and its check. */
export function differencesCsv(
  t: Translate,
  data: { rows: readonly DifferenceRow[]; labels: Record<string, string>; options: AnswerOptions; numbers: readonly string[] },
  language: string,
): string {
  const numbers = new Set(data.numbers);
  // A number question's answer is written as a number (with the language's decimal), not as text.
  const answer = (key: string, value: string): string | number =>
    numbers.has(key) && /^-?\d+(\.\d+)?$/.test(value.trim()) ? Number(value.trim()) : answerLabel(data.options, key, value);
  const header: MessageKey[] = [
    "activity.csv.plot",
    "activity.csv.first",
    "activity.csv.check",
    "activity.csv.question",
    "activity.csv.firstAnswer",
    "activity.csv.checkAnswer",
    "activity.csv.decision",
  ];
  return csvText(
    header.map((k) => t(k)),
    data.rows.map((r) => [
      r.name,
      r.first,
      r.check,
      r.key === null ? t(r.status === "gone" ? "activity.csv.gone" : "activity.csv.changed") : (data.labels[r.key] ?? r.key),
      r.key === null || r.firstAnswer === null ? null : answer(r.key, r.firstAnswer),
      r.key === null || r.checkAnswer === null ? null : answer(r.key, r.checkAnswer),
      r.decision === null ? null : t(DECISION_KEYS[r.decision]),
    ]),
    language,
  );
}
