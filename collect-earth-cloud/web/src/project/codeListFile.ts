// A code list as a file, in the layout of Collect's survey designer (its code list export and import), so a file
// written by either is read by the other: a column of codes for each level ("item" for a list of one level, else the
// names of the list's levels), then the labels and descriptions of that level in each language, and "qualifiable" when
// an answer of that level asks for a text; one row per answer, the answers above it repeated on its row.
import { strFromU8, unzipSync } from "fflate";
import type { DesignList, DesignListItem, ImportedItem, Localized, SurveyOperation } from "../../../src/wire/survey";
import { xlsxOf } from "../uncertaintyView";
import { decodeTexts, parseCsv } from "./surveyTextsView";

/** Collect's limits on a code list file's cells */
const MAX_CODE = 255;
const MAX_LABEL = 255;
const MAX_DESCRIPTION = 1023;
/** A code the designer writes (letters, digits, _ . -) */
const CODE = /^[A-Za-z0-9_.-]+$/;
/** The server's limits on a code list file (src/routes/surveyDesign.ts: MAX_IMPORTED_ITEMS, readImportedItems' depth, setListItems' level names) */
const MAX_ITEMS = 20_000;
const MAX_LEVELS = 10;
const MAX_LEVEL_NAME = 63;
/** The most problems listed: a file of another kind would give one per row */
const MAX_PROBLEMS = 20;

const depthOf = (items: readonly DesignListItem[]): number => items.reduce((d, i) => Math.max(d, 1 + depthOf(i.items)), 0);

/** The names of the file's levels: the list's own (all of them, as Collect writes them), else "item" for a list of one level */
export function levelNames(list: DesignList): string[] {
  const depth = Math.max(1, depthOf(list.items));
  const own = list.levels ?? [];
  if (own.length === 0 && depth === 1) return ["item"];
  return Array.from({ length: Math.max(depth, own.length) }, (_, i) => own[i] ?? `level${i + 1}`);
}

/** The list as the rows of a sheet: its header, then one row per answer, those above it first */
export function codeListRows(list: DesignList, languages: readonly string[]): { header: string[]; rows: string[][] } {
  const levels = levelNames(list);
  // "qualifiable" for a level only when an answer of it asks for a text (Collect writes it so)
  const qualifiable = levels.map(() => false);
  const mark = (items: readonly DesignListItem[], level: number) =>
    items.forEach((i) => {
      if (i.qualifiable) qualifiable[level] = true;
      mark(i.items, level + 1);
    });
  mark(list.items, 0);
  const header: string[] = [];
  levels.forEach((l, n) => {
    header.push(`${l}_code`, ...languages.map((lang) => `${l}_label_${lang}`), ...languages.map((lang) => `${l}_description_${lang}`));
    if (qualifiable[n]) header.push(`${l}_qualifiable`);
  });
  const rows: string[][] = [];
  const cellsOf = (i: DesignListItem, n: number) => [
    i.code,
    ...languages.map((lang) => i.label[lang] ?? ""),
    ...languages.map((lang) => i.help[lang] ?? ""),
    ...(qualifiable[n] ? [i.qualifiable ? "true" : "false"] : []),
  ];
  const walk = (items: readonly DesignListItem[], above: string[], n: number) => {
    for (const i of items) {
      const own = [...above, ...cellsOf(i, n)];
      rows.push(own);
      walk(i.items, own, n + 1);
    }
  };
  walk(list.items, [], 0);
  // Every row as long as the header: an answer of a level above has empty cells for the levels below
  for (const r of rows) while (r.length < header.length) r.push("");
  return { header, rows };
}

/** The list as an Excel file (.xlsx), its sheet named after the list */
export function codeListXlsx(list: DesignList, languages: readonly string[]): Uint8Array {
  const { header, rows } = codeListRows(list, languages);
  return xlsxOf([{ title: list.name, header, rows }]);
}

// --- reading ---------------------------------------------------------------------------------------------------------

/** What is wrong in a file: in a row (its number in the file, blank rows counted) or in the header */
export type CodeListProblem =
  | { kind: "unreadable" }
  | { kind: "empty" }
  | { kind: "noCodeColumn" }
  | { kind: "unknownColumn"; column: string }
  | { kind: "unknownLanguage"; column: string; language: string }
  | { kind: "noLabelColumn"; level: string }
  | { kind: "emptyCode"; row: number; level: string }
  | { kind: "badCode"; row: number; code: string }
  | { kind: "tooLong"; row: number; column: string; max: number }
  | { kind: "missingLabel"; row: number; code: string }
  | { kind: "differentLabel"; row: number; code: string }
  | { kind: "codeTwice"; row: number; code: string }
  | { kind: "tooManyLevels"; count: number; max: number }
  | { kind: "levelName"; level: string; max: number }
  | { kind: "tooManyItems"; count: number; max: number };

export interface CodeListRead {
  items: ImportedItem[];
  labelLanguages: string[];
  helpLanguages: string[];
  /** The names of the file's levels */
  levels: string[];
  problems: CodeListProblem[];
  /** More problems than listed */
  moreProblems: number;
  /** A CSV in Windows-1252 rather than UTF-8 (read as such) */
  windows: boolean;
}

interface Column {
  level: number;
  part: "code" | "label" | "help" | "qualifiable";
  language?: string;
  name: string;
}

/**
 * A code list file read as Collect's designer reads one: its header names its levels by their code columns
 * (`<level>_code`), and their labels (`<level>_label_<language>`, or `<level>_label`/`<level>` for the survey's first
 * language), descriptions (`<level>_description[_<language>]`) and `<level>_qualifiable`. An answer named on several rows
 * (those under it repeat it) takes its texts from the first; a different label on another is a mistake, as in Collect.
 */
export function readCodeListRows(table: readonly (readonly string[])[], surveyLanguages: readonly string[]): Omit<CodeListRead, "windows"> {
  const problems: CodeListProblem[] = [];
  let found = 0;
  const problem = (p: CodeListProblem) => {
    found++;
    if (problems.length < MAX_PROBLEMS) problems.push(p);
  };
  const done = (items: ImportedItem[] = [], labelLanguages: string[] = [], helpLanguages: string[] = [], levels: string[] = []) => ({
    items,
    labelLanguages,
    helpLanguages,
    levels,
    problems,
    moreProblems: found - problems.length,
  });
  // The header: the first row with something in it (blank rows stay in the table, so a row's number is its line's)
  const first = table.findIndex((r) => r.some((c) => c.trim() !== ""));
  if (first < 0) {
    problem({ kind: "empty" });
    return done();
  }
  const header = table[first].map((h) => h.trim());
  const levels: string[] = [];
  for (const h of header) {
    const m = /^([a-z]\w*)_code$/i.exec(h);
    if (m) levels.push(m[1].toLowerCase());
  }
  if (levels.length === 0) {
    problem({ kind: "noCodeColumn" });
    return done();
  }
  if (levels.length > MAX_LEVELS) problem({ kind: "tooManyLevels", count: levels.length, max: MAX_LEVELS });
  for (const l of levels) if (l.length > MAX_LEVEL_NAME) problem({ kind: "levelName", level: l, max: MAX_LEVEL_NAME });
  const fallback = surveyLanguages[0] ?? "en";
  const columns: (Column | null)[] = header.map((h) => {
    if (h === "") return null;
    const lower = h.toLowerCase();
    for (let n = 0; n < levels.length; n++) {
      const l = levels[n];
      if (lower === `${l}_code`) return { level: n, part: "code", name: h };
      if (lower === `${l}_qualifiable`) return { level: n, part: "qualifiable", name: h };
      if (lower === l) return { level: n, part: "label", language: fallback, name: h };
      const m = new RegExp(`^${l}_(label|description)(?:_([a-z]{2,3}(?:[_-][a-z0-9]+)?))?$`, "i").exec(h);
      if (m) {
        const language = m[2] ? surveyLanguages.find((s) => s.toLowerCase() === m[2].toLowerCase().replace("-", "_")) : fallback;
        if (!language) {
          problem({ kind: "unknownLanguage", column: h, language: m[2] });
          return null;
        }
        return { level: n, part: m[1].toLowerCase() === "label" ? "label" : "help", language, name: h };
      }
    }
    problem({ kind: "unknownColumn", column: h });
    return null;
  });
  levels.forEach((l, n) => {
    if (!columns.some((c) => c?.level === n && c.part === "label")) problem({ kind: "noLabelColumn", level: l });
  });
  if (problems.length > 0) return done();
  const labelLanguages = [...new Set(columns.flatMap((c) => (c?.part === "label" ? [c.language!] : [])))];
  const helpLanguages = [...new Set(columns.flatMap((c) => (c?.part === "help" ? [c.language!] : [])))];
  const hasQualifiable = levels.map((_, n) => columns.some((c) => c?.level === n && c.part === "qualifiable"));

  const top: ImportedItem[] = [];
  /** Every answer by its code (a code is once in the whole list); `ownRow`: a row of its own named it (not only one under it) */
  const byCode = new Map<string, { item: ImportedItem; parent: ImportedItem | null; ownRow: boolean }>();
  for (let r = first + 1; r < table.length; r++) {
    const row = table[r];
    const rowNumber = r + 1;
    const cell = (c: number) => (row[c] ?? "").trim();
    const codes = levels.map((_, n) => {
      const c = columns.findIndex((col) => col?.level === n && col.part === "code");
      return cell(c);
    });
    // The answer of the row: the last level with a code; none above it left empty
    let last = -1;
    codes.forEach((c, n) => {
      if (c !== "") last = n;
    });
    if (last < 0) {
      if (row.some((c) => c.trim() !== "")) problem({ kind: "emptyCode", row: rowNumber, level: levels[0] });
      continue;
    }
    const gap = codes.slice(0, last).findIndex((c) => c === "");
    if (gap >= 0) {
      problem({ kind: "emptyCode", row: rowNumber, level: levels[gap] });
      continue;
    }
    let parent: ImportedItem | null = null;
    let ok = true;
    for (let n = 0; n <= last && ok; n++) {
      const code = codes[n];
      if (code.length > MAX_CODE) {
        problem({ kind: "tooLong", row: rowNumber, column: `${levels[n]}_code`, max: MAX_CODE });
        ok = false;
        break;
      }
      if (!CODE.test(code)) {
        problem({ kind: "badCode", row: rowNumber, code });
        ok = false;
        break;
      }
      const label: Localized = {};
      const help: Localized = {};
      let qualifiable: boolean | undefined;
      columns.forEach((col, c) => {
        if (!col || col.level !== n) return;
        const v = cell(c);
        if (col.part === "label") {
          if (v.length > MAX_LABEL) {
            problem({ kind: "tooLong", row: rowNumber, column: col.name, max: MAX_LABEL });
            ok = false;
          }
          if (v !== "") label[col.language!] = v;
        } else if (col.part === "help") {
          if (v.length > MAX_DESCRIPTION) {
            problem({ kind: "tooLong", row: rowNumber, column: col.name, max: MAX_DESCRIPTION });
            ok = false;
          }
          if (v !== "") help[col.language!] = v;
        } else if (col.part === "qualifiable") {
          qualifiable = v.toLowerCase() === "true" || v === "1";
        }
      });
      if (!ok) break;
      const seen = byCode.get(code);
      if (seen) {
        // An answer of a row above: under the same one, with the same label (an empty cell says nothing), and the
        // answer of one row only
        if (seen.parent !== parent || (n === last && seen.ownRow)) {
          problem({ kind: "codeTwice", row: rowNumber, code });
          ok = false;
        } else if (Object.entries(label).some(([l, v]) => seen.item.label[l] !== undefined && seen.item.label[l] !== v)) {
          problem({ kind: "differentLabel", row: rowNumber, code });
          ok = false;
        } else {
          // What the rows above did not say of it
          seen.item.label = { ...label, ...seen.item.label };
          seen.item.help = { ...help, ...seen.item.help };
          if (n === last) {
            seen.ownRow = true;
            if (qualifiable !== undefined) seen.item.qualifiable = qualifiable;
          }
        }
        parent = seen.item;
        continue;
      }
      if (Object.keys(label).length === 0) {
        problem({ kind: "missingLabel", row: rowNumber, code });
        ok = false;
        break;
      }
      const item: ImportedItem = { code, label, help, ...(hasQualifiable[n] ? { qualifiable: qualifiable ?? false } : {}), items: [] };
      byCode.set(code, { item, parent, ownRow: n === last });
      (parent ? parent.items : top).push(item);
      parent = item;
    }
  }
  if (top.length === 0 && problems.length === 0) problem({ kind: "empty" });
  if (byCode.size > MAX_ITEMS) problem({ kind: "tooManyItems", count: byCode.size, max: MAX_ITEMS });
  return done(top, labelLanguages, helpLanguages, levels);
}

/** A code list file (.xlsx, or .csv in UTF-8 or Windows-1252) read: its answers, or what is wrong with it */
export function readCodeListFile(bytes: Uint8Array, fileName: string, surveyLanguages: readonly string[]): CodeListRead {
  const isXlsx = /\.xlsx$/i.test(fileName) || (bytes[0] === 0x50 && bytes[1] === 0x4b);
  if (isXlsx) {
    const table = xlsxRows(bytes);
    if (!table) return { ...unreadable(), windows: false };
    return { ...readCodeListRows(table, surveyLanguages), windows: false };
  }
  const decoded = decodeTexts(bytes);
  if (!decoded) return { ...unreadable(), windows: false };
  return { ...readCodeListRows(parseCsv(decoded.text), surveyLanguages), windows: decoded.encoding === "windows-1252" };
}

const unreadable = () => ({ items: [], labelLanguages: [], helpLanguages: [], levels: [], problems: [{ kind: "unreadable" } as const], moreProblems: 0 });

// --- an .xlsx's first sheet ------------------------------------------------------------------------------------------

const decodeXml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (_, e: string) => {
    const lower = e.toLowerCase();
    if (lower[0] === "#") return String.fromCodePoint(lower[1] === "x" ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10));
    return { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" }[lower] ?? "";
  });
/** The texts of the <t> elements in a run of XML (a rich text's runs), not its phonetic readings */
const textsOf = (xml: string) =>
  [...xml.replace(/<(\w+:)?rPh\b[\s\S]*?<\/(\w+:)?rPh>/g, "").matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => decodeXml(m[1])).join("");
const attr = (attrs: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1];
/** "B12" → 1 (the column, from 0) */
const columnIndex = (ref: string) => {
  const letters = /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() ?? "";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

/** The cells of an Excel file's first sheet, as texts; null when it is not one */
export function xlsxRows(bytes: Uint8Array): string[][] | null {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => f.name.startsWith("xl/") });
  } catch {
    return null;
  }
  const text = (path: string) => (files[path] ? strFromU8(files[path]) : undefined);
  const workbook = text("xl/workbook.xml");
  if (!workbook) return null;
  // The first sheet, by its relationship
  const firstSheet = /<(?:\w+:)?sheet\s([^>]*)\/?>/.exec(workbook);
  const relId = firstSheet ? (attr(firstSheet[1], "r:id") ?? /\s[\w]+:id="([^"]*)"/.exec(firstSheet[1])?.[1]) : undefined;
  let sheetPath = "xl/worksheets/sheet1.xml";
  const rels = text("xl/_rels/workbook.xml.rels");
  if (rels && relId) {
    for (const m of rels.matchAll(/<(?:\w+:)?Relationship\s([^>]*)\/?>/g)) {
      if (attr(m[1], "Id") !== relId) continue;
      const target = attr(m[1], "Target") ?? "";
      sheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
    }
  }
  const sheet = text(sheetPath);
  if (!sheet) return null;
  const shared = [...(text("xl/sharedStrings.xml") ?? "").matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => textsOf(m[1]));
  const rows: string[][] = [];
  for (const r of sheet.matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
    const rowNumber = Number(attr(r[1], "r")) || rows.length + 1;
    const cells: string[] = [];
    let next = 0;
    for (const c of (r[2] ?? "").matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const ref = attr(c[1], "r");
      const at = ref ? columnIndex(ref) : next;
      next = at + 1;
      const type = attr(c[1], "t");
      const inner = c[2] ?? "";
      const v = /<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/.exec(inner)?.[1];
      let value = "";
      if (type === "s") value = v !== undefined ? (shared[Number(v)] ?? "") : "";
      else if (type === "inlineStr") value = textsOf(inner);
      else if (type === "b") value = v === "1" ? "true" : "false";
      else if (v !== undefined) value = decodeXml(v);
      while (cells.length < at) cells.push("");
      cells[at] = value;
    }
    while (rows.length < rowNumber - 1) rows.push([]);
    rows[rowNumber - 1] = cells;
  }
  // Blank rows kept, each at its place in the sheet: a problem's row number is the sheet's
  return rows;
}

// --- what the file changes -------------------------------------------------------------------------------------------

export interface CodeListChanges {
  /** The answers of the file */
  count: number;
  added: string[];
  /** Answers whose label, description, place or "asks for a text" the file changes */
  changed: string[];
  removed: string[];
  /** Answers the file has not that the survey's logic uses: the file is refused while they are missing */
  removedInUse: { code: string; usedBy: string[] }[];
}

/** What replacing a list's answers by a file's does to them */
export function codeListChanges(list: DesignList, read: Pick<CodeListRead, "items" | "labelLanguages" | "helpLanguages">): CodeListChanges {
  const inFile = new Set<string>();
  const collect = (items: readonly ImportedItem[]) => items.forEach((i) => (inFile.add(i.code), collect(i.items)));
  collect(read.items);
  // An item's place: its parent and the item before it among those both the list and the file have (an item added
  // or deleted beside it moves none)
  const before = new Map<string, { item: DesignListItem; place: string }>();
  const walkBefore = (items: readonly DesignListItem[], parent: string) => {
    let previous = "";
    for (const i of items) {
      if (!before.has(i.code)) before.set(i.code, { item: i, place: `${parent}/${previous}` });
      if (inFile.has(i.code)) previous = i.code;
      walkBefore(i.items, i.code);
    }
  };
  walkBefore(list.items, "");
  const added: string[] = [];
  const changed: string[] = [];
  const walk = (items: readonly ImportedItem[], parent: string) => {
    let previous = "";
    for (const i of items) {
      const was = before.get(i.code);
      if (!was) added.push(i.code);
      else {
        const texts = (now: Localized, then: Localized, languages: readonly string[]) => languages.some((l) => (now[l] ?? "") !== (then[l] ?? "").trim());
        if (
          was.place !== `${parent}/${previous}` ||
          texts(i.label, was.item.label, read.labelLanguages) ||
          texts(i.help, was.item.help, read.helpLanguages) ||
          (i.qualifiable !== undefined && i.qualifiable !== (was.item.qualifiable ?? false))
        )
          changed.push(i.code);
        previous = i.code;
      }
      walk(i.items, i.code);
    }
  };
  walk(read.items, "");
  const removed = [...before.keys()].filter((c) => !inFile.has(c));
  return {
    count: inFile.size,
    added,
    changed,
    removed,
    removedInUse: removed.flatMap((code) => {
      const usedBy = before.get(code)!.item.usedBy;
      return usedBy.length > 0 ? [{ code, usedBy }] : [];
    }),
  };
}

/** The change that replaces the list's answers by the file's */
export function setListItemsOp(list: DesignList, read: Pick<CodeListRead, "items" | "labelLanguages" | "helpLanguages" | "levels">): SurveyOperation {
  return {
    op: "setListItems",
    list: list.name,
    items: read.items,
    labelLanguages: read.labelLanguages,
    helpLanguages: read.helpLanguages,
    ...(read.levels.length > 1 ? { levels: read.levels } : {}),
  };
}
