// New attributes the AI assistant wrote from the coordinator's words (one, or a section of the form with a table of
// rows), turned into the designer's changes: new lists, the table, the attributes, then when each is shown, its check
// and its help text. Each change is tried as a coordinator's on the survey as the ones before it left it (SurveyEdit,
// then Collect's checks): one refused is left out with why, and what needs it (a column of a table that could not be
// added) with it. Nothing is saved here: the dashboard saves the changes on the revision they were written on, where
// the new nodes take the same ids.
import {
  newListsOfModel,
  renamedRows,
  typedRows,
  writtenQuestionOfModel,
  conditionOfText,
  MAX_NEW_QUESTIONS,
  type WrittenQuestion,
} from '../ai/surveyHelp.js';
import { checkSurvey, newProblems } from './check.js';
import { surveyDesign } from './design.js';
import { slugName, SurveyEdit, SurveyEditError, uniqueName } from './edit.js';
import type { DesignQuestion, DesignTable, NewRule, QuestionType, QuestionsProposal, SurveyDesign, SurveyOperation } from '../wire/survey.js';

export interface QuestionsPlace {
  scope: 'attribute' | 'section';
  /** The card they go on; with `newCard`, the one the new card follows (null: the new card is the form's last) */
  page: string | null;
  newCard?: boolean;
  /** An existing table the attributes are columns of */
  table: DesignTable | null;
  /** A question of the same place they go before */
  before?: number;
}

type Dropped = QuestionsProposal['dropped'][number];

const tablesOf = (design: SurveyDesign) => design.pages.flatMap((p) => p.items).filter((i): i is DesignTable => i.kind === 'table');

function allQuestionsOf(design: SurveyDesign): DesignQuestion[] {
  return [
    ...design.pages.flatMap((p) => p.items.flatMap((i) => (i.kind === 'table' ? i.columns : [i]))),
    ...design.fromPlotFile,
    ...design.calculated,
    ...design.hidden,
  ];
}

/**
 * The assistant's answer (`json`, WRITE_QUESTIONS_SCHEMA) as changes of the survey, each checked; `why` says what was
 * refused when nothing is left
 */
export function proposeQuestions(survey: Buffer, json: unknown, place: QuestionsPlace, language: string, revision: string): { proposal: QuestionsProposal | null; why: string } {
  const design = surveyDesign(survey);
  const answer = (json ?? {}) as Record<string, unknown>;
  const existingLists = new Set(design.lists.filter((l) => !l.external).map((l) => l.name));
  const newLists = newListsOfModel(answer.lists, answer.answers);
  let written = (Array.isArray(answer.attributes) ? answer.attributes : []).map(writtenQuestionOfModel).filter((q): q is WrittenQuestion => q !== null);
  written = written.slice(0, place.scope === 'attribute' ? 1 : MAX_NEW_QUESTIONS);
  if (place.table) written = written.map((q) => ({ ...q, inTable: true }));
  const tableLabel = place.scope === 'section' && !place.table && typeof answer.tableLabel === 'string' ? answer.tableLabel.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  // Columns with no table to go in are questions of the plot
  if (!place.table && !tableLabel) written = written.map((q) => ({ ...q, inTable: false }));
  if (written.length === 0) return { proposal: null, why: 'The assistant gave no attribute the designer can add.' };

  // A new card is named from its label, as a page of Collect is (tab_…), so that the changes after it can name it
  const cardLabel = place.newCard
    ? [answer.cardLabel, answer.tableLabel, written[0].label].map((v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 200) : '')).find(Boolean)!
    : '';
  const taken = new Set([...allQuestionsOf(design).map((q) => q.name), ...tablesOf(design).map((t) => t.name), ...design.lists.map((l) => l.name), ...design.pages.map((p) => p.name)]);
  const before = checkSurvey(survey);
  let edit = new SurveyEdit(survey);
  const operations: SurveyOperation[] = [];
  const dropped: Dropped[] = [];
  /** The change applied when the checks take it; else why */
  const tryOp = (op: SurveyOperation): string | null => {
    try {
      const trial = new SurveyEdit(edit.bytes());
      trial.apply(op);
      if (newProblems(before, trial.problems()).length > 0) return 'The survey check refuses it.';
      edit = trial;
      operations.push(op);
      return null;
    } catch (err) {
      if (err instanceof SurveyEditError) return err.message;
      throw err;
    }
  };
  const now = () => surveyDesign(edit.bytes());

  let pageName = place.page ?? '';
  let card: QuestionsProposal['card'] = null;
  if (place.newCard) {
    const name = uniqueName(`tab_${slugName(cardLabel, 'card')}`.slice(0, 40), taken);
    const order = design.pageOrder;
    const at = place.page ? order.indexOf(place.page) : -1;
    const next = at >= 0 ? order[at + 1] : undefined;
    const refused = tryOp({ op: 'addPage', label: { [language]: cardLabel }, name, ...(next ? { before: next } : {}) });
    if (refused) return { proposal: null, why: `The new card could not be added: ${refused}` };
    taken.add(name);
    pageName = name;
    card = { name, label: cardLabel };
  }
  // A question of the card it was asked from goes nowhere on a new one
  const beforeId = place.newCard ? undefined : place.before;

  // A new list is added when an attribute (or the table's rows) first uses it
  const listNames = new Map<string, string>();
  const addedLists: string[] = [];
  const listFor = (key: string): string | null => {
    if (listNames.has(key)) return listNames.get(key)!;
    const l = newLists.get(key);
    if (!l) return existingLists.has(key) ? key : null;
    const name = uniqueName(slugName(l.label, 'list'), taken);
    const refused = tryOp({ op: 'addList', name, label: { [language]: l.label }, items: l.items.filter((i) => !i.under).map((i) => ({ code: i.code, label: { [language]: i.label } })) });
    if (refused) return null;
    taken.add(name);
    // The answers under answers, each after the one it is under (an answer left out takes those under it with it)
    const placed = new Set(l.items.filter((i) => !i.under).map((i) => i.code));
    for (const i of l.items.filter((x) => x.under)) {
      if (!placed.has(i.under)) continue;
      const no = tryOp({ op: 'addItem', list: name, item: { code: i.code, label: { [language]: i.label } }, under: i.under });
      if (no) dropped.push({ label: l.label, part: 'list', reason: `${i.label} (${i.code}): ${no}` });
      else placed.add(i.code);
    }
    listNames.set(key, name);
    addedLists.push(name);
    return name;
  };

  // The new table, added where its first column comes
  let tableId: number | null = place.table?.id ?? null;
  let tableName: string | null = null;
  let tableFailed = false;
  const ensureTable = (): number | null => {
    if (tableId !== null || tableFailed) return tableId;
    const name = uniqueName(slugName(tableLabel, 'table'), taken);
    const rowsKey = typeof answer.tableRows === 'string' ? answer.tableRows.trim() : '';
    const rows = rowsKey ? listFor(rowsKey) : null;
    const refused = tryOp({ op: 'addTable', label: { [language]: tableLabel }, page: pageName, name, ...(rows ? { rows } : {}), ...(beforeId !== undefined ? { before: beforeId } : {}) });
    if (refused) {
      tableFailed = true;
      dropped.push({ label: tableLabel, part: 'table', reason: refused });
      return null;
    }
    taken.add(name);
    tableName = name;
    tableId = tablesOf(now()).find((t) => t.name === name)?.id ?? null;
    return tableId;
  };

  // The attributes first (a condition can name one written after it), then what each says of itself
  const added: Array<{ q: WrittenQuestion; name: string; id: number }> = [];
  const names = new Map<string, string>();
  for (const q of written) {
    const name = uniqueName(slugName(q.name || q.label, 'question'), taken);
    let list: string | null = null;
    // A sub-list: the answers under the one given to another choice of the same place (its list is that one's)
    const parent = q.type === 'choice' && q.subListOf ? (names.get(q.subListOf) ?? q.subListOf) : null;
    if ((q.type === 'choice' || q.type === 'choices') && !parent) {
      list = q.list ? listFor(q.list) : null;
      if (!list) {
        dropped.push({ label: q.label, part: 'attribute', reason: 'It has no list of answers.' });
        continue;
      }
    }
    const table = q.inTable ? ensureTable() : null;
    if (q.inTable && table === null) {
      dropped.push({ label: q.label, part: 'attribute', reason: 'Its table could not be added.' });
      continue;
    }
    // Before a question of the same place: the plot's for an attribute of the plot, the table's for a column of it
    const beforeHere = beforeId !== undefined && (q.inTable ? !!place.table : !place.table) ? { before: beforeId } : {};
    const refused = tryOp({
      op: 'addQuestion',
      type: q.type,
      label: { [language]: q.label },
      name,
      ...(table !== null ? { table } : { page: pageName }),
      ...beforeHere,
      ...(list ? { list } : {}),
      ...(parent ? { parent } : {}),
      ...(q.required ? { required: true } : {}),
    });
    if (refused) {
      dropped.push({ label: q.label, part: 'attribute', reason: refused });
      continue;
    }
    taken.add(name);
    if (q.name) names.set(q.name, name);
    const id = allQuestionsOf(now()).find((x) => x.name === name)?.id;
    if (id !== undefined) added.push({ q, name, id });
  }
  if (added.length === 0) {
    return { proposal: null, why: `No attribute the assistant wrote passed the checks (${dropped.slice(0, 3).map((d) => `${d.label}: ${d.reason}`).join(' ')})` };
  }

  const types = new Map<string, QuestionType>([...allQuestionsOf(now()).map((x) => [x.name, x.type] as const)]);
  const typeOf = (n: string) => types.get(n);
  for (const { q, id } of added) {
    if (q.badCondition) dropped.push({ label: q.label, part: 'shownWhen', reason: 'Its condition cannot be read.' });
    else if (q.shownWhen) {
      const refused = tryOp({ op: 'setShownWhen', id, when: typedRows(renamedRows(q.shownWhen, names), typeOf) });
      if (refused) dropped.push({ label: q.label, part: 'shownWhen', reason: refused });
    }
    const numeric = q.type === 'integer' || q.type === 'decimal';
    const message = q.message ? { [language]: q.message } : {};
    if (numeric && (q.lowest !== null || q.highest !== null)) {
      const rule: NewRule = {
        kind: 'range',
        flag: 'error',
        message,
        when: null,
        min: q.lowest !== null ? { bound: { number: q.lowest }, inclusive: true } : null,
        max: q.highest !== null ? { bound: { number: q.highest }, inclusive: true } : null,
      };
      const refused = tryOp({ op: 'addRule', id, rule });
      if (refused) dropped.push({ label: q.label, part: 'rule', reason: refused });
    }
    if (numeric && q.inTable && q.total) {
      const refused = tryOp({ op: 'addRule', id, rule: { kind: 'total', flag: 'error', message, when: null, test: q.total.test, total: q.total.total } });
      if (refused) dropped.push({ label: q.label, part: 'total', reason: refused });
    }
    if (q.help) {
      const refused = tryOp({ op: 'setText', target: { kind: 'node', id }, part: 'help', language, text: q.help });
      if (refused) dropped.push({ label: q.label, part: 'help', reason: refused });
    }
  }
  if (tableName && tableId !== null && typeof answer.tableShownWhen === 'string' && answer.tableShownWhen.trim() && answer.tableShownWhen.trim() !== '{}') {
    const rows = conditionOfText(answer.tableShownWhen.trim());
    const refused = rows ? tryOp({ op: 'setShownWhen', id: tableId, when: typedRows(renamedRows(rows, names), typeOf) }) : 'Its condition cannot be read.';
    if (refused) dropped.push({ label: tableLabel, part: 'table', reason: refused });
  }

  const after = now();
  const byName = new Map(allQuestionsOf(after).map((x) => [x.name, x]));
  return {
    why: '',
    proposal: {
      revision,
      card,
      questions: added.map((a) => byName.get(a.name)).filter((x): x is DesignQuestion => x !== undefined),
      table: tableName ? (tablesOf(after).find((t) => t.name === tableName) ?? null) : null,
      lists: after.lists.filter((l) => addedLists.includes(l.name)),
      operations,
      dropped,
    },
  };
}
