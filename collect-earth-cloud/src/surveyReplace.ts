// Replacing a project's survey with another project file (PUT /cep: Setup › Survey form's new version, and New project's
// "Overwrite its survey"). A survey is the same survey when its URI is the same (Collect names a survey by the <uri> of
// its IDML, not by its label); once a project has records, a project file of another survey is refused, and so is one
// that would leave answers already collected without their question, of another kind, or without their option: those
// answers would no longer be shown, checked or exported.

import { elements, parseSurvey, readCep, textOf } from './cep.js';
import { isBlankAnswer } from './quality.js';
import { QUALIFIER_SEPARATOR, SUMMARY_VALUES_SEPARATOR, surveyOutline, type Question } from './surveyOutline.js';
import type { SurveyLoss } from './wire/projects.js';

/** The URI of a survey (IDML), trimmed; null when it has none. */
export function surveyUriOfIdml(idmXml: string): string | null {
  const uri = elements(parseSurvey(idmXml).surveyChildren, 'uri')[0];
  const text = uri ? textOf(uri).trim() : '';
  return text === '' ? null : text;
}

/** The survey (IDML) of a project file, as text. */
export function idmlOfCep(cep: Uint8Array): string {
  const files = readCep(cep);
  return new TextDecoder().decode(files.entries.get(files.surveyPath)!);
}

/** The URI of a project file's survey; null when it has none or cannot be read. */
export function surveyUriOfCep(cep: Uint8Array): string | null {
  try {
    return surveyUriOfIdml(idmlOfCep(cep));
  } catch {
    return null;
  }
}

/** The values of one answer in a summary: each of a multiple one, and a code without its qualifier. */
function valuesOf(answer: string, question: Question): string[] {
  const values = question.multiple ? answer.split(SUMMARY_VALUES_SEPARATOR) : [answer];
  return values.map((v) => (question.kind === 'choice' ? v.split(QUALIFIER_SEPARATOR)[0]! : v).trim()).filter((v) => v !== '');
}

/** The most losses listed (the count says how many there are). */
export const MAX_LOSSES = 20;

/**
 * What answers already collected the new survey would lose, by question: its question gone, its kind changed (a
 * choice now a number...), or an option of a choice gone (`option`). Only questions of the current survey are read;
 * a list with no known options (a lookup table) is not compared. Plots counted once per question (and option).
 */
export function surveyLosses(currentIdml: string, newIdml: string, summaries: Iterable<Record<string, string>>): SurveyLoss[] {
  const before = surveyOutline(currentIdml);
  const after = surveyOutline(newIdml);
  const losses = new Map<string, SurveyLoss>();
  const count = (question: Question, reason: SurveyLoss['reason'], option: string | null) => {
    const id = `${question.key}\u0000${reason}\u0000${option ?? ''}`;
    const loss = losses.get(id) ?? { question: question.key, label: question.label, reason, option, plots: 0 };
    loss.plots++;
    losses.set(id, loss);
  };
  for (const summary of summaries) {
    for (const [key, answer] of Object.entries(summary)) {
      const question = before.get(key);
      if (!question || question.excluded || isBlankAnswer(answer)) continue;
      const next = after.get(key);
      if (!next) {
        count(question, 'removed', null);
        continue;
      }
      if (next.kind !== question.kind || next.multiple !== question.multiple) {
        count(question, 'kind', null);
        continue;
      }
      if (next.kind !== 'choice' || !next.options || next.options.length === 0) continue;
      const codes = new Set(next.options.map((o) => o.code));
      for (const value of new Set(valuesOf(answer, question))) if (!codes.has(value)) count(question, 'option', value);
    }
  }
  return [...losses.values()].sort((a, b) => b.plots - a.plots || a.question.localeCompare(b.question));
}
