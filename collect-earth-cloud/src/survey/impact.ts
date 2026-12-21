// What a change of the survey designer does to the plots already collected (docs/plans/2026-11-18-survey-designer.md,
// "Changing a survey that is in use", and stage 4's "Tried on the data already collected"): counted from the records'
// summaries, where the desktop gives each answer under a key of its question ("collect_code_land_use",
// "collect_entity_land_cover[trees].integer_percentage"). The dashboard shows it before saving, and asks to confirm
// what touches answers already given. The conditions and rules made by the designer's builder are evaluated here on
// those answers; an advanced condition is not (a question under one counts as shown).

import { isBlankAnswer } from '../quality.js';
import { QUALIFIER_SEPARATOR, SUMMARY_VALUES_SEPARATOR } from '../surveyOutline.js';
import type { ConditionPart, ConditionRows, DesignCondition, ImportedItem, NewRule, SurveyEffect, SurveyImpactAnswer, SurveyOperation } from '../wire/survey.js';
import { readCondition } from './condition.js';
import { ATTRIBUTE_TAGS, questionType } from './logic.js';
import { attrValue, childElements, descendants, readXml, textValue, type XmlDocument, type XmlElement } from './xmlTree.js';

const NODE_TAGS = new Set(['entity', ...ATTRIBUTE_TAGS]);
/** The plots a rule's effect names */
const EXAMPLES = 20;

/** A record as the impact reads it: its plot and its answers */
export interface ImpactRecord {
  recordKey: string;
  summary: Record<string, string>;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The prefix of a question's summary key, as the desktop's handlers give it (surveyOutline.ts prefixOf) */
function prefixOf(doc: XmlDocument, e: XmlElement): string {
  const integer = attrValue(doc, e, 'type') === 'integer';
  switch (e.name) {
    case 'coordinate':
      return 'coord_';
    case 'number':
      return integer ? 'integer_' : 'real_';
    case 'range':
      return integer ? 'integer_range_' : 'real_range_';
    default:
      return `${e.name}_`;
  }
}

/** The codes of an answer ("F", "F===C", "other::Eucalyptus") */
const codesOf = (text: string) =>
  text
    .split(SUMMARY_VALUES_SEPARATOR)
    .map((v) => v.split(QUALIFIER_SEPARATOR)[0].trim())
    .filter((v) => v !== '' && v !== 'null');

/** A survey's questions as the summaries name them */
class Survey {
  readonly doc: XmlDocument;
  readonly plot: XmlElement;
  readonly byId = new Map<number, XmlElement>();

  constructor(bytes: Uint8Array) {
    this.doc = readXml(bytes);
    let plot: XmlElement | undefined;
    for (const e of descendants(this.doc.root)) {
      if (!NODE_TAGS.has(e.name)) continue;
      if (!plot && e.name === 'entity') plot = e;
      const id = Number(attrValue(this.doc, e, 'id'));
      if (Number.isFinite(id)) this.byId.set(id, e);
    }
    this.plot = plot ?? this.doc.root;
  }

  name(e: XmlElement): string {
    return attrValue(this.doc, e, 'name') ?? '';
  }

  /** The codes of a list, at every level */
  codesOfList(name: string): Set<string> {
    const codes = new Set<string>();
    for (const list of descendants(this.doc.root)) {
      if (list.name !== 'list' || attrValue(this.doc, list, 'name') !== name) continue;
      for (const item of descendants(list)) {
        if (item.name !== 'item') continue;
        const code = childElements(item).find((c) => c.name === 'code');
        if (code) codes.add(textValue(this.doc, code).trim());
      }
    }
    return codes;
  }

  /** The table (or group) a question is in; null on the plot */
  tableOf(e: XmlElement): XmlElement | null {
    return e.parent && e.parent !== this.plot && e.parent.name === 'entity' ? e.parent : null;
  }

  /** The summary keys of a question: of the plot, or of each row of its table */
  keyPattern(e: XmlElement): RegExp {
    const table = this.tableOf(e);
    const own = `${escape(prefixOf(this.doc, e))}${escape(this.name(e))}`;
    if (table) return new RegExp(`^collect_entity_${escape(this.name(table))}(\\[[^\\]]*\\])?\\.${own}$`);
    return new RegExp(`^collect_${own}$`);
  }

  // Read once: the impact of a change reads them for every record, row and condition
  private readonly keys = new Map<XmlElement, { own: string; base: string | null }>();
  private readonly byName = new Map<XmlElement, Map<string, XmlElement>>();
  private readonly conditions = new Map<XmlElement, DesignCondition | null>();
  private readonly rowsOf = new WeakMap<ImpactRecord, Map<XmlElement, Array<string | null>>>();

  private keyOf(e: XmlElement): { own: string; base: string | null } {
    let k = this.keys.get(e);
    if (!k) {
      const table = this.tableOf(e);
      k = { own: `${prefixOf(this.doc, e)}${this.name(e)}`, base: table ? `collect_entity_${this.name(table)}` : null };
      this.keys.set(e, k);
    }
    return k;
  }

  /** A question's answer in a record, on the plot or in a row ("" when none) */
  answer(r: ImpactRecord, e: XmlElement, row: string | null): string {
    const { own, base } = this.keyOf(e);
    if (base === null) return r.summary[`collect_${own}`] ?? '';
    return r.summary[row === null ? `${base}.${own}` : `${base}[${row}].${own}`] ?? '';
  }

  /** The rows of a table a record has answers in: null for a group (one row, no index) */
  rows(r: ImpactRecord, table: XmlElement): Array<string | null> {
    if (attrValue(this.doc, table, 'multiple') !== 'true') return [null];
    let byTable = this.rowsOf.get(r);
    if (!byTable) {
      byTable = new Map();
      this.rowsOf.set(r, byTable);
    }
    const known = byTable.get(table);
    if (known) return known;
    const prefix = `collect_entity_${this.name(table)}[`;
    const found = new Set<string>();
    for (const k of Object.keys(r.summary)) {
      if (k.startsWith(prefix)) found.add(k.slice(prefix.length, k.indexOf(']', prefix.length)));
    }
    const rows = [...found];
    byTable.set(table, rows);
    return rows;
  }

  /** A question named from a node's place, as Collect resolves it: its own entity's first, then the plot's */
  named(from: XmlElement, name: string): XmlElement | undefined {
    const context = from.parent ?? this.plot;
    const find = (entity: XmlElement) => {
      let names = this.byName.get(entity);
      if (!names) {
        names = new Map();
        for (const c of childElements(entity)) if (ATTRIBUTE_TAGS.has(c.name) && !names.has(this.name(c))) names.set(this.name(c), c);
        this.byName.set(entity, names);
      }
      return names.get(name);
    };
    return find(context) ?? (context !== this.plot ? find(this.plot) : undefined);
  }

  /** A node's show-when as rows, read once; null when it has none */
  private conditionOf(x: XmlElement): DesignCondition | null {
    if (this.conditions.has(x)) return this.conditions.get(x)!;
    const relevant = attrValue(this.doc, x, 'relevant')?.trim();
    const read = relevant
      ? readCondition(relevant, (n) => {
          const q = this.named(x, n);
          return q ? { yesNo: q.name === 'boolean', multiple: attrValue(this.doc, q, 'multiple') === 'true' } : undefined;
        })
      : null;
    this.conditions.set(x, read);
    return read;
  }

  /** Whether a row of a condition holds for a record (and row) */
  holds(r: ImpactRecord, from: XmlElement, row: string | null, part: ConditionPart): boolean {
    const q = this.named(from, part.question);
    if (!q) return false;
    const text = this.answer(r, q, this.tableOf(q) ? row : null);
    const blank = isBlankAnswer(text);
    if (part.test === 'answered') return !blank;
    if (part.test === 'notAnswered') return blank;
    const type = questionType(this.doc, q);
    if (type === 'choice' || type === 'choices') {
      const has = codesOf(text).includes(String(part.value));
      return part.test === 'is' ? has : part.test === 'isNot' ? !has : false;
    }
    if (type === 'yesNo') {
      const same = !blank && (text.trim() === 'true') === part.value;
      return part.test === 'is' ? same : part.test === 'isNot' ? !same : false;
    }
    if (type === 'integer' || type === 'decimal') {
      const n = blank ? NaN : Number(text);
      const v = Number(part.value);
      switch (part.test) {
        case 'is': return n === v;
        case 'isNot': return n !== v;
        case 'lt': return n < v;
        case 'lte': return n <= v;
        case 'gt': return n > v;
        case 'gte': return n >= v;
      }
      return false;
    }
    const same = text === part.value;
    return part.test === 'is' ? same : part.test === 'isNot' ? !same : false;
  }

  conditionHolds(r: ImpactRecord, from: XmlElement, row: string | null, rows: ConditionRows): boolean {
    const results = rows.parts.map((p) => this.holds(r, from, row, p));
    return rows.kind === 'all' ? results.every(Boolean) : results.some(Boolean);
  }

  /** Whether a question (or table) is shown for a record: its condition, and its table's, when they are rows */
  shown(r: ImpactRecord, e: XmlElement, row: string | null, replace?: { node: XmlElement; when: ConditionRows | null }): boolean {
    for (let x: XmlElement | null = e; x && x !== this.plot; x = x.parent) {
      let rows: ConditionRows | null;
      if (replace && x === replace.node) rows = replace.when;
      else {
        const read = this.conditionOf(x);
        if (!read) continue;
        if (read.kind === 'never') return false;
        // An advanced condition is not evaluated here: the question counts as shown
        if (read.kind === 'advanced') continue;
        rows = read;
      }
      if (rows && !this.conditionHolds(r, x, x === e ? row : null, rows)) return false;
    }
    return true;
  }

  /** Whether a rule from the builder lets an answer through; undefined when it does not apply */
  passes(r: ImpactRecord, e: XmlElement, row: string | null, rule: NewRule): boolean | undefined {
    const text = this.answer(r, e, row);
    if (isBlankAnswer(text)) return undefined;
    if (rule.when && !this.conditionHolds(r, e, row, rule.when)) return undefined;
    switch (rule.kind) {
      case 'range': {
        const n = Number(text);
        if (!Number.isFinite(n)) return undefined;
        const limit = (l: typeof rule.min): number | undefined => {
          if (!l) return undefined;
          if ('number' in l.bound) return l.bound.number;
          const other = this.named(e, l.bound.question);
          const t = other ? this.answer(r, other, this.tableOf(other) ? row : null) : '';
          return isBlankAnswer(t) ? undefined : Number(t);
        };
        const lo = limit(rule.min);
        const hi = limit(rule.max);
        if (lo !== undefined && !(rule.min!.inclusive ? n >= lo : n > lo)) return false;
        if (hi !== undefined && !(rule.max!.inclusive ? n <= hi : n < hi)) return false;
        return true;
      }
      case 'length':
        return (rule.min === null || text.length >= rule.min) && (rule.max === null || text.length <= rule.max);
      case 'total': {
        const table = this.tableOf(e);
        if (!table) return undefined;
        let sum = 0;
        for (const k of this.rows(r, table)) {
          const v = Number(this.answer(r, e, k));
          if (Number.isFinite(v)) sum += v;
        }
        return rule.test === 'atLeast' ? sum >= rule.total : rule.test === 'atMost' ? sum <= rule.total : sum === rule.total;
      }
      default:
        // A rule written as an expression is not evaluated here: Collect Earth checks it when the plot is opened
        return undefined;
    }
  }
}

/**
 * How the operations touch the records: none for words, moves and new lists. `after` is the survey with the
 * operations made, where the conditions and rules are evaluated; the deletions are looked up in the survey before.
 */
export function surveyImpact(
  survey: Uint8Array,
  operations: readonly SurveyOperation[],
  records: readonly ImpactRecord[],
  after: Uint8Array = survey,
): SurveyImpactAnswer {
  const before = new Survey(survey);
  const next = after === survey ? before : new Survey(after);
  const plots = new Set(records.map((r) => r.recordKey)).size;
  /** The plots with an answer under one of the keys, as a test of it says */
  const count = (pattern: RegExp, test: (value: string) => boolean) => {
    const found = new Set<string>();
    for (const r of records) {
      for (const [key, value] of Object.entries(r.summary)) {
        if (pattern.test(key) && test(value)) {
          found.add(r.recordKey);
          break;
        }
      }
    }
    return found.size;
  };
  /** The places a question is answered in a record: the plot, or each row of its table */
  const places = (s: Survey, r: ImpactRecord, e: XmlElement): Array<string | null> => {
    const table = s.tableOf(e);
    return table ? s.rows(r, table) : [null];
  };
  const effects: SurveyEffect[] = [];
  const added = operations.filter((o) => o.op === 'addQuestion' || o.op === 'copyQuestion').length;
  if (added > 0 && plots > 0) effects.push({ kind: 'newQuestions', count: added });
  for (const op of operations) {
    if (op.op === 'deleteQuestion') {
      const node = before.byId.get(op.id);
      if (!node || node.name === 'entity') continue;
      const answered = count(before.keyPattern(node), (v) => !isBlankAnswer(v));
      if (answered > 0) effects.push({ kind: 'questionDeleted', question: before.name(node), answered });
    } else if (op.op === 'renameQuestion') {
      const node = before.byId.get(op.id);
      if (!node || node.name === 'entity' || before.name(node) === op.name) continue;
      // Said also with no answer yet: what names the question outside the survey is not renamed
      effects.push({ kind: 'answersLeft', question: before.name(node), name: op.name, answered: count(before.keyPattern(node), (v) => !isBlankAnswer(v)) });
    } else if (op.op === 'setType') {
      const node = before.byId.get(op.id);
      const now = next.byId.get(op.id);
      if (!node || !now || node.name === 'entity') continue;
      const pattern = before.keyPattern(node);
      if (pattern.source !== next.keyPattern(now).source) {
        // Its answers are kept under a key of its old kind (collect_integer_x, then collect_real_x)
        const answered = count(pattern, (v) => !isBlankAnswer(v));
        if (answered > 0) effects.push({ kind: 'answersLeft', question: before.name(node), answered });
      } else if (now.name === 'code') {
        const list = attrValue(next.doc, now, 'list') ?? '';
        if (list !== (attrValue(before.doc, node, 'list') ?? '')) {
          const codes = next.codesOfList(list);
          const chosen = count(pattern, (v) => codesOf(v).some((c) => !codes.has(c)));
          if (chosen > 0) effects.push({ kind: 'codesUnmatched', question: before.name(node), list, chosen });
        }
      }
    } else if (op.op === 'deleteTable') {
      const table = before.byId.get(op.id);
      if (!table || table.name !== 'entity') continue;
      const rows = new RegExp(`^collect_entity_${escape(before.name(table))}(\\[[^\\]]*\\])?\\.`);
      // The row's key comes with the row: an answer is another column's
      const keys = new Set(childElements(table).filter((c) => attrValue(before.doc, c, 'key') === 'true').map((c) => `${prefixOf(before.doc, c)}${before.name(c)}`));
      const found = new Set<string>();
      for (const r of records) {
        if (Object.entries(r.summary).some(([k, v]) => rows.test(k) && !keys.has(k.slice(k.lastIndexOf('.') + 1)) && !isBlankAnswer(v))) found.add(r.recordKey);
      }
      if (found.size > 0) effects.push({ kind: 'tableDeleted', table: before.name(table), answered: found.size });
    } else if (op.op === 'deleteItem') {
      itemsDeleted(before, records, op.list, [op.code], effects);
    } else if (op.op === 'setListItems') {
      // The codes the file has not: deleted
      const inFile = new Set<string>();
      const walk = (items: readonly ImportedItem[]) => {
        for (const i of items) {
          inFile.add(i.code);
          walk(i.items);
        }
      };
      walk(op.items);
      itemsDeleted(before, records, op.list, [...before.codesOfList(op.list)].filter((code) => !inFile.has(code)), effects);
    } else if (op.op === 'setRequired' && op.required !== false) {
      const node = next.byId.get(op.id);
      const was = before.byId.get(op.id);
      if (!node || node.name === 'entity' || (was && attrValue(before.doc, was, 'required') === 'true')) continue;
      // A table's empty answers are not in the summaries: only the plot's questions are counted
      if (next.tableOf(node)) continue;
      // A plot counts when any of its records (one per person who assessed it) would be flagged, as the other effects
      // count it, whatever the records' order
      const unanswered = new Set<string>();
      for (const r of records) {
        if (!isBlankAnswer(next.answer(r, node, null))) continue;
        if (!next.shown(r, node, null)) continue;
        if (op.required !== true && !next.conditionHolds(r, node, null, op.required)) continue;
        unanswered.add(r.recordKey);
      }
      if (unanswered.size > 0) effects.push({ kind: 'nowRequired', question: next.name(node), unanswered: unanswered.size });
    } else if (op.op === 'setShownWhen' && op.when !== null) {
      const node = next.byId.get(op.id);
      if (!node) continue;
      const questions = node.name === 'entity' ? childElements(node).filter((c) => ATTRIBUTE_TAGS.has(c.name)) : [node];
      const hidden = new Set<string>();
      const replace = { node, when: op.when };
      for (const r of records) {
        // A table is shown or not as a whole: its condition read once per record
        if (node.name === 'entity') {
          if (next.shown(r, node, null, replace)) continue;
          if (questions.some((q) => places(next, r, q).some((row) => !isBlankAnswer(next.answer(r, q, row))))) hidden.add(r.recordKey);
          continue;
        }
        if (places(next, r, node).some((row) => !isBlankAnswer(next.answer(r, node, row)) && !next.shown(r, node, row, replace))) hidden.add(r.recordKey);
      }
      if (hidden.size > 0) effects.push({ kind: 'hiddenAnswers', question: next.name(node), answered: hidden.size });
    } else if ((op.op === 'addRule' || op.op === 'setRule') && plots > 0) {
      const node = next.byId.get(op.id);
      if (!node) continue;
      const checked = new Set<string>();
      const flagged = new Set<string>();
      const examples: string[] = [];
      for (const r of records) {
        for (const row of places(next, r, node)) {
          if (!next.shown(r, node, row)) continue;
          const pass = next.passes(r, node, row, op.rule);
          if (pass === undefined) continue;
          checked.add(r.recordKey);
          if (!pass && !flagged.has(r.recordKey)) {
            flagged.add(r.recordKey);
            if (examples.length < EXAMPLES) examples.push(r.recordKey);
          }
        }
      }
      effects.push({ kind: 'ruleFlags', question: next.name(node), flagged: flagged.size, checked: checked.size, examples });
    }
  }
  return { plots, effects };
}


/**
 * What bringing back an earlier survey does to the plots collected (the designer's Undo): the two surveys compared,
 * not the changes between them, which are not kept. An attribute or entity it does not have, or has under another
 * key (another name or type), leaves the answers given to it; an item its code list does not have leaves the plots
 * that chose it; a code attribute given another list, the codes that list lacks. Counted as the other effects are.
 */
export function restoreImpact(current: Uint8Array, restored: Uint8Array, records: readonly ImpactRecord[]): SurveyImpactAnswer {
  const now = new Survey(current);
  const then = new Survey(restored);
  const plots = new Set(records.map((r) => r.recordKey)).size;
  const count = (pattern: RegExp, test: (value: string) => boolean) => {
    const found = new Set<string>();
    for (const r of records) {
      for (const [key, value] of Object.entries(r.summary)) {
        if (pattern.test(key) && test(value)) {
          found.add(r.recordKey);
          break;
        }
      }
    }
    return found.size;
  };
  const answered = (v: string) => !isBlankAnswer(v);
  const effects: SurveyEffect[] = [];
  const tablesGone = new Set<XmlElement>();
  for (const [id, node] of now.byId) {
    if (node.name !== 'entity' || node === now.plot) continue;
    const was = then.byId.get(id);
    if (was && was.name === 'entity' && then.name(was) === now.name(node)) continue;
    tablesGone.add(node);
    const rows = new RegExp(`^collect_entity_${escape(now.name(node))}(\\[[^\\]]*\\])?\\.`);
    // The row's key comes with the row: an answer is another column's
    const keys = new Set(childElements(node).filter((c) => attrValue(now.doc, c, 'key') === 'true').map((c) => `${prefixOf(now.doc, c)}${now.name(c)}`));
    const found = new Set<string>();
    for (const r of records) {
      if (Object.entries(r.summary).some(([k, v]) => rows.test(k) && !keys.has(k.slice(k.lastIndexOf('.') + 1)) && answered(v))) found.add(r.recordKey);
    }
    if (found.size > 0) effects.push({ kind: 'tableDeleted', table: now.name(node), answered: found.size });
  }
  for (const [id, node] of now.byId) {
    if (node.name === 'entity') continue;
    const table = now.tableOf(node);
    if (table && tablesGone.has(table)) continue;
    const was = then.byId.get(id);
    const pattern = now.keyPattern(node);
    if (!was || was.name === 'entity') {
      const n = count(pattern, answered);
      if (n > 0) effects.push({ kind: 'questionDeleted', question: now.name(node), answered: n });
      continue;
    }
    if (pattern.source !== then.keyPattern(was).source) {
      const n = count(pattern, answered);
      const renamed = then.name(was) !== now.name(node);
      if (n > 0) effects.push({ kind: 'answersLeft', question: now.name(node), ...(renamed ? { name: then.name(was) } : {}), answered: n });
      continue;
    }
    if (node.name !== 'code') continue;
    const list = attrValue(now.doc, node, 'list') ?? '';
    const listThen = attrValue(then.doc, was, 'list') ?? '';
    if (list !== listThen) {
      const codes = then.codesOfList(listThen);
      const chosen = count(pattern, (v) => codesOf(v).some((c) => !codes.has(c)));
      if (chosen > 0) effects.push({ kind: 'codesUnmatched', question: now.name(node), list: listThen, chosen });
    }
  }
  // The items a list loses, counted over the attributes that keep that list
  const listsNow = new Set<string>();
  for (const e of descendants(now.doc.root)) if (e.name === 'list') listsNow.add(attrValue(now.doc, e, 'name') ?? '');
  for (const list of listsNow) {
    const codesThen = then.codesOfList(list);
    const lost = [...now.codesOfList(list)].filter((c) => !codesThen.has(c));
    if (lost.length === 0) continue;
    const users = [...now.byId.entries()].filter(([id, n]) => {
      const was = then.byId.get(id);
      return n.name === 'code' && attrValue(now.doc, n, 'list') === list && was && attrValue(then.doc, was, 'list') === list;
    });
    for (const code of lost) {
      const found = new Set<string>();
      for (const [, n] of users) {
        const pattern = now.keyPattern(n);
        for (const r of records) if (Object.entries(r.summary).some(([k, v]) => pattern.test(k) && codesOf(v).includes(code))) found.add(r.recordKey);
      }
      if (found.size > 0) effects.push({ kind: 'itemDeleted', list, code, chosen: found.size });
    }
  }
  return { plots, effects };
}

/**
 * The plots that chose an answer of a list (or a row of a table with a row per answer) that is deleted, per code: the
 * records read once for all the codes (a list replaced may lose hundreds)
 */
function itemsDeleted(before: Survey, records: readonly ImpactRecord[], list: string, codes: readonly string[], effects: SurveyEffect[]): void {
  if (codes.length === 0) return;
  const found = new Map(codes.map((code) => [code, new Set<string>()]));
  const patterns: RegExp[] = [];
  const tables: RegExp[] = [];
  for (const node of before.byId.values()) {
    if (node.name === 'code' && attrValue(before.doc, node, 'list') === list) patterns.push(before.keyPattern(node));
    // A table with a row per answer of the list: the row's answers
    if (node.name === 'entity' && node !== before.plot) {
      const key = childElements(node).find((c) => c.name === 'code' && attrValue(before.doc, c, 'key') === 'true' && attrValue(before.doc, c, 'list') === list);
      if (key) tables.push(new RegExp(`^collect_entity_${escape(before.name(node))}\\[([^\\]]*)\\]\\.`));
    }
  }
  if (patterns.length === 0 && tables.length === 0) return;
  for (const r of records) {
    for (const [k, v] of Object.entries(r.summary)) {
      if (patterns.some((p) => p.test(k))) for (const c of codesOf(v)) found.get(c)?.add(r.recordKey);
      for (const t of tables) {
        const row = t.exec(k)?.[1];
        if (row !== undefined && !isBlankAnswer(v)) found.get(row)?.add(r.recordKey);
      }
    }
  }
  for (const [code, plots] of found) if (plots.size > 0) effects.push({ kind: 'itemDeleted', list, code, chosen: plots.size });
}
