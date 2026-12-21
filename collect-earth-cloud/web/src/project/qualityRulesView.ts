// Setup › Quality rules opens with a short guide (QualityRulesGuide): the three tools the section sets, what each is
// for, and whether it is on. This is what each one's state reads, from the answers the cards below load anyway.
import type { MessageKey } from "../i18n";
import type { QualitySettingsAnswer, ReferenceSet, SamplingView } from "../api";

/** A line of the guide's state: a text key and its values (numbers formatted by the page). */
export interface StatePart {
  key: MessageKey;
  values?: Record<string, number>;
}

/** Whether a tool is in use (the guide shows it on or off), and what it does now. */
export interface ToolState {
  on: boolean;
  parts: StatePart[];
}

/**
 * Automatic checks: off, or the project's rule (the first plots of each person, a share of them), and the plot files
 * with a rule of their own (on: the server's `active`). Nothing can be drawn before a plot file is divided between people.
 */
export function checksState(view: SamplingView): ToolState {
  if (view.files.length === 0) return { on: false, parts: [{ key: "rules.state.needDivided" }] };
  const rule = view.rule;
  const parts: StatePart[] = [];
  if (rule?.firstN != null) parts.push({ key: "rules.state.firstN", values: { n: rule.firstN } });
  if (rule?.percent != null) parts.push({ key: "rules.state.percent", values: { percent: rule.percent } });
  const own = Object.values(rule?.files ?? {}).filter((f) => f.use === "own" && (f.firstN != null || f.percent != null)).length;
  if (own > 0) parts.push({ key: "rules.state.ownFiles", values: { count: own } });
  return view.active ? { on: true, parts } : { on: false, parts: [{ key: "rules.state.off" }] };
}

/** Reference plots: those marked in the plot files, and the answers uploaded from a file. */
export function referenceState(set: Pick<ReferenceSet, "count"> & Partial<Pick<ReferenceSet, "external">>): ToolState {
  const parts: StatePart[] = [];
  if (set.count > 0) parts.push({ key: "rules.state.reference", values: { count: set.count } });
  // (a reviewer's answer has no uploaded answers: the guide is a coordinator's)
  if (set.external && set.external.count > 0) parts.push({ key: "rules.state.referenceFile", values: { count: set.external.count } });
  return parts.length ? { on: true, parts } : { on: false, parts: [{ key: "rules.state.referenceNone" }] };
}

/** The warnings: always on, with the accuracy target (it needs reference plots) and the very fast plots. */
export function warningsState(settings: Pick<QualitySettingsAnswer, "fastSeconds" | "accuracyTarget">, reference: ToolState | null): ToolState {
  const parts: StatePart[] = [{ key: "rules.state.fast", values: { seconds: settings.fastSeconds } }];
  // The target judges the answers to the reference plots: without any, it waits for them
  parts.unshift({ key: reference && !reference.on ? "rules.state.targetWaiting" : "rules.state.target", values: { target: settings.accuracyTarget } });
  return { on: true, parts };
}
