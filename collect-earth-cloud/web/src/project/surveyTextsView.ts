// The survey's texts as a spreadsheet (docs/plans/2026-11-18-survey-designer.md, stage 7, "labels as a spreadsheet"):
// every text people read, one row each, a column per language, for translators to fill in a spreadsheet and send back.
// The file read back changes the texts as typing them would (pending until saved). A row is named by a key of what the
// text belongs to, so rows can be sorted, removed or left empty: an empty cell changes nothing.

import type { DesignListItem, DesignQuestion, Localized, SurveyDesign, WordTarget } from "../api";
import { csvCell } from "../csv";
import { translator, type Translate } from "../i18n";
import { ruleAnchor, type PendingText, type WordPart } from "./surveyEditView";

export interface TextRow {
  /** "node:1303:label", "item:land_uses:F:help"... */
  key: string;
  /** What it is, for the translator, in the dashboard's language: "Question short_text_demo", "Answer F of land_uses" */
  what: string;
  target: WordTarget;
  part: WordPart;
  texts: Localized;
  /** A rule's message: the rule (ruleAnchor) */
  anchor?: string;
}

/**
 * Every text people read in the form: the title, pages, questions, tables, rules' messages, answers of lists in use.
 * `t` writes the "what" column (read back by nothing: a row is found by its key). `allHelp`: the empty help texts too.
 */
export function textRows(design: SurveyDesign, t: Translate = translator("en"), allHelp = false): TextRow[] {
  const rows: TextRow[] = [];
  const add = (key: string, what: string, target: WordTarget, part: WordPart, texts: Localized, anchor?: string) =>
    rows.push({ key, what, target, part, texts, ...(anchor !== undefined ? { anchor } : {}) });
  add("title:label", t("survey.texts.what.title"), { kind: "title" }, "label", design.title);
  const question = (q: DesignQuestion) => {
    if (q.hidden || q.formulas || q.fixed) return;
    add(`node:${q.id}:label`, t("survey.texts.what.question", { name: q.name }), { kind: "node", id: q.id }, "label", q.label);
    add(`node:${q.id}:help`, t("survey.texts.what.help", { name: q.name }), { kind: "node", id: q.id }, "help", q.help);
    q.rules.forEach((r, i) => add(`rule:${q.id}:${i}:message`, t("survey.texts.what.rule", { index: i + 1, name: q.name }), { kind: "rule", node: q.id, index: i }, "message", r.message, ruleAnchor(r)));
  };
  const pages = [...design.pages, ...design.emptyPages.map((p) => ({ ...p, items: [] }))];
  const order = new Map(design.pageOrder.map((name, i) => [name, i]));
  pages.sort((a, b) => (order.get(a.name) ?? 0) - (order.get(b.name) ?? 0));
  for (const page of pages) {
    add(`page:${page.name}:label`, t("survey.texts.what.page", { name: page.name }), { kind: "page", name: page.name }, "label", page.label);
    for (const item of page.items) {
      if (item.kind === "table") {
        add(`node:${item.id}:label`, t("survey.texts.what.table", { name: item.name }), { kind: "node", id: item.id }, "label", item.label);
        add(`node:${item.id}:help`, t("survey.texts.what.help", { name: item.name }), { kind: "node", id: item.id }, "help", item.help);
        item.columns.forEach(question);
      } else {
        question(item);
      }
    }
  }
  const used = new Set([...design.pages.flatMap((p) => p.items.flatMap((i) => (i.kind === "table" ? [i.rowsList, ...i.columns.map((c) => c.list)] : [i.list])))].filter(Boolean));
  for (const list of design.lists) {
    if (!used.has(list.name) || list.external) continue;
    add(`list:${list.name}:label`, t("survey.texts.what.list", { name: list.name }), { kind: "list", name: list.name }, "label", list.label);
    const items = (all: readonly DesignListItem[]) => {
      for (const i of all) {
        add(`item:${list.name}:${i.code}:label`, t("survey.texts.what.answer", { code: i.code, list: list.name }), { kind: "item", list: list.name, code: i.code }, "label", i.label);
        add(`item:${list.name}:${i.code}:help`, t("survey.texts.what.answerHelp", { code: i.code, list: list.name }), { kind: "item", list: list.name, code: i.code }, "help", i.help);
        items(i.items);
      }
    };
    items(list.items);
  }
  // A help text that is empty in every language is left out: nobody would write one from the spreadsheet
  return allHelp ? rows : rows.filter((r) => r.part !== "help" || Object.values(r.texts).some((v) => v.trim() !== ""));
}

/** A rule's anchor, short for the file's "rule" column (FNV-1a); the leading letter keeps a spreadsheet from reading it as a number */
function ruleTag(anchor: string): string {
  let h = 2166136261;
  for (let i = 0; i < anchor.length; i++) h = Math.imul(h ^ anchor.charCodeAt(i), 16777619);
  return `r${(h >>> 0).toString(36)}`;
}

/**
 * The texts as CSV for a spreadsheet: key, what, then a column per language (the survey's, and those asked for). Comma
 * separated, every cell quoted when it needs to be; a text a spreadsheet would run as a formula gets a ' before it
 * (taken away again on the way back).
 */
export function textsCsv(design: SurveyDesign, t: Translate = translator("en"), languages: readonly string[] = design.languages): string {
  const line = (cells: readonly string[]) => cells.map((c) => csvCell(c)).join(",");
  // "key" stays as it is in every language: the file is read back by it
  // "rule": which rule a message was for, as rules are keyed by their place, which changes when one is removed or moved
  const out = [line(["key", t("survey.texts.what"), ...languages, "rule"])];
  for (const r of textRows(design, t)) out.push(line([r.key, r.what, ...languages.map((l) => r.texts[l] ?? ""), r.anchor !== undefined ? ruleTag(r.anchor) : ""]));
  return `${out.join("\r\n")}\r\n`;
}

/** The rows of a CSV, blank ones kept (a row's place is its number in the file): a comma or a semicolon between cells (whichever the header has more of), quotes and line breaks in cells */
export function parseCsv(text: string): string[][] {
  const body = text.replace(/^﻿/, "");
  const firstLine = body.slice(0, body.search(/\r?\n|$/));
  const separator = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (quoted) {
      if (c === '"' && body[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === separator) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && body[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** A cell as the text it holds: the ' a spreadsheet's formula guard put before =, +, -, @ taken away */
const cellText = (cell: string) => (/^'[=+\-@\t\r]/.test(cell) ? cell.slice(1) : cell);

export interface TextsImport {
  /** The texts that change, as typing them would */
  changes: PendingText[];
  /** Language columns the survey does not have yet: added with the texts */
  newLanguages: string[];
  /** Rows whose key is not a text of the survey (the survey changed since the file was made) */
  unknown: number;
}

const LANGUAGE = /^[a-z]{2,3}(_[A-Z]{2})?$/;

/** What a spreadsheet of texts changes: each non-empty cell different from the survey's text */
export function importTexts(design: SurveyDesign, csv: string): TextsImport {
  const [header, ...lines] = parseCsv(csv).filter((r) => r.some((c) => c.trim() !== ""));
  if (!header || header[0]?.trim() !== "key") return { changes: [], newLanguages: [], unknown: 0 };
  const columns = header.map((h) => h.trim());
  const languages = columns.map((c, i) => (i >= 2 && LANGUAGE.test(c) ? c : null));
  const rows = new Map(textRows(design, undefined, true).map((r) => [r.key, r]));
  const ruleColumn = columns.indexOf("rule");
  // The texts a survey has but the spreadsheet's rows leave out (an empty help) are found by key too
  const changes: PendingText[] = [];
  const newLanguages = new Set<string>();
  let unknown = 0;
  for (const cells of lines) {
    const key = cells[0]?.trim() ?? "";
    const row = rows.get(key);
    // A file without the column (made before it) finds a rule's message by its place alone
    if (!row || (row.anchor !== undefined && ruleColumn >= 0 && (cells[ruleColumn] ?? "").trim() !== ruleTag(row.anchor))) {
      if (key !== "") unknown++;
      continue;
    }
    cells.forEach((raw, i) => {
      const language = languages[i];
      if (!language) return;
      const text = cellText(raw).trim();
      const current = row.texts[language] ?? "";
      if (text === "" || text === current.trim()) return;
      if (!design.languages.includes(language)) newLanguages.add(language);
      changes.push({ target: row.target, part: row.part, language, text, current, ...(row.anchor !== undefined ? { anchor: row.anchor } : {}) });
    });
  }
  return { changes, newLanguages: [...newLanguages], unknown };
}

/**
 * A spreadsheet file's text: UTF-8 (what the download is, and Excel's "CSV UTF-8"), else Windows-1252 (Excel's plain
 * "CSV", in western languages); null when its letters cannot be read (a file already holding replacement marks, ...)
 */
export function decodeTexts(bytes: Uint8Array): { text: string; encoding: "utf-8" | "windows-1252" } | null {
  let text: string;
  let encoding: "utf-8" | "windows-1252" = "utf-8";
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder("windows-1252").decode(bytes);
    encoding = "windows-1252";
  }
  return text.includes("\uFFFD") ? null : { text, encoding };
}

// --- what is left to translate ----------------------------------------------------------------------------------

/** A text written in another language of the survey and not in the one chosen: where it is read from */
export interface MissingText extends TextRow {
  /** The text to translate, and its language: the survey's first language when it has it, else the first that does */
  source: string;
  from: string;
}

/**
 * The texts people read that are not written in `language` yet though another language has them, in the form's order:
 * what the Translations panel lists, and what automatic translation is asked for.
 */
export function missingTexts(design: SurveyDesign, language: string, t: Translate = translator("en")): MissingText[] {
  const out: MissingText[] = [];
  for (const row of textRows(design, t)) {
    if ((row.texts[language] ?? "").trim() !== "") continue;
    const from = design.languages.find((l) => l !== language && (row.texts[l] ?? "").trim() !== "");
    if (from !== undefined) out.push({ ...row, source: row.texts[from].trim(), from });
  }
  return out;
}

/** The most texts the server translates in one call, and the most characters they have together (its own limits) */
export const TEXTS_PER_CALL = 80;
export const CHARS_PER_CALL = 8000;

/**
 * The texts in turns for the server, each turn of one source language, at most `maxTexts` texts and `maxChars`
 * characters; a text longer than a whole turn is left out (it is translated by hand).
 */
export function translationBatches<T extends { source: string; from: string }>(rows: readonly T[], maxTexts = TEXTS_PER_CALL, maxChars = CHARS_PER_CALL): T[][] {
  const batches: T[][] = [];
  let batch: T[] = [];
  let size = 0;
  for (const row of rows) {
    if (row.source.length > maxChars) continue;
    if (batch.length > 0 && (batch.length >= maxTexts || size + row.source.length > maxChars || batch[0].from !== row.from)) {
      batches.push(batch);
      batch = [];
      size = 0;
    }
    batch.push(row);
    size += row.source.length;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}
