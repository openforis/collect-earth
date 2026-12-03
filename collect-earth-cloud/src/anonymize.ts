// Anonymising a former member's work: once someone has left a project, a coordinator can replace their username, on
// everything they collected, by "former-member-N" (N per project). Their username is part of each record's identity (the
// records' key is the plot and the operator), of the summaries and of the record XML Collect Earth sent (<operator>
// <value>…</value></operator>), of the record history, of the training records and of the quality decisions' "seen";
// all of it is renamed at once, so the figures (who agreed with whom, the time per plot, the work per week) stay as
// they were, without the name. Accounts are left alone: deleting one is the person's or the administrator's decision.

export const PSEUDONYM_PREFIX = 'former-member-';

/** The summary key Collect Earth puts the operator under (EarthConstants.OPERATOR_PARAMETER). */
export const OPERATOR_SUMMARY_KEY = 'collect_text_operator';

/** The records of a CEO collector given no account at the import: ceo-collector-1, -2... (routes/ceoImport.ts) */
export const CEO_PSEUDONYM_PREFIX = 'ceo-collector-';

const hasNumberedPrefix = (name: string, prefix: string) => name.startsWith(prefix) && /^\d+$/.test(name.slice(prefix.length));

export const isPseudonym = (operator: string) => hasNumberedPrefix(operator, PSEUDONYM_PREFIX);

/** Whether a name is one the server made for records that belong to no account (a former member's, a CEO collector's). */
export const isServerMadeName = (name: string) => isPseudonym(name) || hasNumberedPrefix(name, CEO_PSEUDONYM_PREFIX);

/** The next free pseudonym of a project, given the operators its records have. */
export function nextPseudonym(operators: Iterable<string>): string {
  let max = 0;
  for (const o of operators) if (isPseudonym(o)) max = Math.max(max, Number(o.slice(PSEUDONYM_PREFIX.length)));
  return `${PSEUDONYM_PREFIX}${max + 1}`;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Every spelling XML allows for its special characters: `R&D` is also found as `R&amp;D` or `R&#38;D`
const XML_SPELLINGS: Record<string, string> = { '&': 'amp|#38|#x26', '<': 'lt|#60|#x3[cC]', '>': 'gt|#62|#x3[eE]', '"': 'quot|#34|#x22', "'": 'apos|#39|#x27' };
const xmlTextPattern = (text: string) =>
  [...text].map((ch) => (XML_SPELLINGS[ch] ? `(?:${escapeRegExp(ch)}|&(?:${XML_SPELLINGS[ch]});)` : escapeRegExp(ch))).join('');

/** A text as XML element content. */
export const xmlText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The pattern of the operator's value in a record's XML (for JavaScript, and for PostgreSQL's regexp_replace). */
export function operatorXmlPattern(username: string): string {
  return `(<operator>\\s*<value>)${xmlTextPattern(username)}(</value>)`;
}

/** A record's XML with the operator's value renamed (nothing else in it: an answer that happens to equal the name stays). */
export function renameOperatorInXml(xml: string | null, from: string, to: string): string | null {
  if (xml === null) return null;
  return xml.replace(new RegExp(operatorXmlPattern(from), 'g'), (_m, open: string, close: string) => `${open}${xmlText(to)}${close}`);
}

/** A summary with the operator renamed, when it has the operator's key with that value. */
export function renameOperatorInSummary<T extends Record<string, string> | null>(summary: T, from: string, to: string): T {
  if (!summary || summary[OPERATOR_SUMMARY_KEY] !== from) return summary;
  return { ...summary, [OPERATOR_SUMMARY_KEY]: to } as T;
}
