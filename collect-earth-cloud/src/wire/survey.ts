// The survey designer (docs/plans/2026-11-18-survey-designer.md): the survey of a project as the designer shows it.
// Read-only for now (stage 1): GET /v1/projects/:pid/survey/design.

/** A text in each language it has, by language code ("en", "es"); the survey's default language first */
export type Localized = Record<string, string>;

/** The kinds of question, as the designer names them */
export type QuestionType =
  | 'choice' // one answer from a list
  | 'choices' // several answers from a list
  | 'yesNo'
  | 'integer'
  | 'decimal'
  | 'text'
  | 'memo'
  | 'date'
  // Kept and shown, not offered by the designer
  | 'time'
  | 'range'
  | 'coordinate'
  | 'species'
  | 'file';

export type ConditionTest = 'is' | 'isNot' | 'lt' | 'lte' | 'gt' | 'gte' | 'answered' | 'notAnswered';

/** One row of a condition: a question, a test and a value (a code, a number, yes or no; null for answered) */
export interface ConditionPart {
  question: string;
  test: ConditionTest;
  value: string | number | boolean | null;
}

/**
 * When a question is shown or required, or a rule applies: rows joined by all (and) or any (or); never (Collect
 * Earth's hidden fields); or, for a condition the designer cannot show as rows, the expression as written
 */
export type DesignCondition =
  /** written: the expression as the survey has it, which the form's preview evaluates as Collect does (rows cannot say what "is not" gives on no answer) */
  | { kind: 'all' | 'any'; parts: ConditionPart[]; written?: string }
  | { kind: 'never' }
  | { kind: 'advanced'; text: string };

/** A condition as the designer's builder makes it: rows joined by all (and) or any (or) */
export interface ConditionRows {
  kind: 'all' | 'any';
  parts: ConditionPart[];
}

/** A limit of a number: a number, another question, or an expression as written */
export type RuleBound = { number: number } | { question: string } | { expression: string };

/** A rule (a check of Collect) on a question's answer */
export type DesignRule = {
  /** error: the answer cannot be saved as it is; warning: it can, after a look */
  flag: 'error' | 'warning';
  message: Localized;
  /** When the rule applies; null: always */
  when: DesignCondition | null;
} & (
  | { kind: 'range'; min: { bound: RuleBound; inclusive: boolean } | null; max: { bound: RuleBound; inclusive: boolean } | null }
  /** A text's number of characters, at least and at most */
  | { kind: 'length'; min: number | null; max: number | null }
  /** A table's column adds up to at least, at most or exactly a number (written on the column) */
  | { kind: 'total'; test: TotalTest; total: number }
  /** expression: the text is a check's expression (changed as text); else another of Collect's checks, as written */
  | { kind: 'advanced'; text: string; expression: boolean }
);

export type TotalTest = 'atLeast' | 'atMost' | 'exactly';

/** A limit of a number in a rule the builder makes: a number or another question */
export interface NewRuleLimit {
  bound: { number: number } | { question: string };
  inclusive: boolean;
}

/** A rule as the builder makes it: the server writes Collect's check from it */
export type NewRule = {
  flag: 'error' | 'warning';
  /** In the languages given; another language's message stays when the rule is changed */
  message: Localized;
  when: ConditionRows | null;
} & (
  | { kind: 'range'; min: NewRuleLimit | null; max: NewRuleLimit | null }
  | { kind: 'length'; min: number | null; max: number | null }
  | { kind: 'total'; test: TotalTest; total: number }
  /**
   * Written as an expression of Collect's language (stage 7): the answer passes when it is true; `whenText`, its
   * condition written so too (else `when`'s rows)
   */
  | { kind: 'expression'; text: string; whenText?: string | null }
);

/** One formula of a calculated value: its value, or its expression, when its condition holds */
export interface Formula {
  value: string | null;
  expression: string | null;
  when: string | null;
  /**
   * Its condition as the designer's rows (docs/plans/2026-12-11-calculated-and-plot-file-attributes.md, "cases"): rows
   * when they say it exactly, else advanced (the expression as written); null: always (no condition)
   */
  whenRows: DesignCondition | null;
  /** The expression only names another answer: its name (the value is that answer's) */
  sameAs: string | null;
}

export interface DesignQuestion {
  kind: 'question';
  /** Collect's id of the node */
  id: number;
  /** The internal name: the column of the exports, what conditions name */
  name: string;
  type: QuestionType;
  label: Localized;
  help: Localized;
  /** The answer list (choice, choices) */
  list: string | null;
  /** A sub-list: the question whose answer picks the items shown */
  parentQuestion: string | null;
  /** Buttons or a list to pick from (choice); null: the form decides */
  layout: 'buttons' | 'dropdown' | null;
  required: 'always' | 'never' | { when: DesignCondition };
  shownWhen: DesignCondition | null;
  rules: DesignRule[];
  /** A key of the plot's record */
  key: boolean;
  /** Filled from the plot file's column of that name */
  fromPlotFile: boolean;
  /** Not shown in the form */
  hidden: boolean;
  /** Filled by the form from other answers: its formulas, first that holds wins */
  formulas: Formula[] | null;
  /** The questions the formulas use */
  uses: string[];
  /** Left out of the exports */
  notExported: boolean;
  /** One of the fields Collect Earth or the server needs (the plot's keys, who and where, the round...): kept */
  fixed: boolean;
  /** A field of the plot: its page and its place among the plot's fields, also when it is not shown (src/survey/formModel.ts) */
  place?: Place;
  // What the form shows that the designer does not change, when the survey has it (src/survey/formModel.ts)
  /** Left off the form (ui:hide); `hidden` also counts a question never shown (relevant false()), which the form has */
  uiHide?: true;
  /** Several answers (a choice's are its type) */
  multiple?: true;
  /** A range of whole numbers (else of decimals) */
  integerRange?: true;
  /** A yes/no answered only yes (a box to tick) */
  affirmativeOnly?: true;
  /** The unit of a number: its default precision's */
  unit?: { label: Localized; abbreviation: Localized };
  /** From the plot file and shown read-only (collectearth:showreadonlyfield) */
  showReadOnly?: true;
  /** From the plot file and shown as a line of the form's header (collectearth:includeinheader) */
  inHeader?: true;
  /**
   * The defaults of an attribute that is asked (not calculated): while it is not answered, Collect fills it with the
   * first one whose condition holds (the form's preview does the same)
   */
  defaults?: Formula[];
  /**
   * The key of a row the person collecting adds, numbered as the row is added (a default idm:position($context)):
   * 1, 2, 3... filled by Collect, never asked, so the form leaves it out
   */
  rowNumber?: true;
}

/** Where a field or table of the plot is in the form: its page (tab) and its index among the plot's children */
export interface Place {
  page: string;
  index: number;
}

/** A group of questions asked once per item of a list (a table), or once in all (a group) */
export interface DesignTable {
  kind: 'table';
  id: number;
  name: string;
  label: Localized;
  help: Localized;
  /** The rows: one per item of this list; null: rows the interpreter adds (numbered when a column is a `rowNumber`) */
  rowsList: string | null;
  /** Laid out as a table, or as a block of questions per row */
  layout: 'table' | 'block' | 'group';
  shownWhen: DesignCondition | null;
  columns: DesignQuestion[];
  place?: Place;
}

export type DesignItem = DesignQuestion | DesignTable;

export interface DesignPage {
  name: string;
  label: Localized;
  items: DesignItem[];
}

export interface DesignListItem {
  /** Collect's id of the item (the form links a sub-list's items to their parent by it) */
  id?: number;
  code: string;
  /** Asks for a text with the code ("other: …") */
  qualifiable?: boolean;
  label: Localized;
  help: Localized;
  /** The second level (a sub-list's items) */
  items: DesignListItem[];
  /** The questions whose condition, rule or formula names this answer: it is deleted once they no longer do */
  usedBy: string[];
}

export interface DesignList {
  id: number;
  name: string;
  label: Localized;
  items: DesignListItem[];
  /** Its items come from a table of the server (Collect's lookup), not from the survey */
  external: boolean;
  /** The questions that use it */
  usedBy: string[];
  /** The names of its levels (Collect's hierarchy), when it has any: a code list file's columns are named after them */
  levels?: string[];
}

export interface SurveyDesign {
  /** The default first */
  languages: string[];
  title: Localized;
  /** The pages and what they ask, as the interpreter meets them */
  pages: DesignPage[];
  /** Values kept from the plot file's columns */
  fromPlotFile: DesignQuestion[];
  /** Hidden values the form fills itself */
  calculated: DesignQuestion[];
  /** The other hidden fields: the plot's keys, the ones Collect Earth fills, hidden questions and hidden tables' columns */
  hidden: DesignQuestion[];
  lists: DesignList[];
  counts: { formulas: number };
  /** Every page, in the order of the form, those with no question among them */
  pageOrder: string[];
  /** The pages nothing is on yet: shown while the survey is edited, to put questions on (or delete) */
  /** deletable: nothing names the page (no hidden field either); the others hold hidden fields and stay */
  emptyPages: Array<{ name: string; label: Localized; deletable: boolean }>;
}

/** What the survey check finds (src/survey/check.ts): Collect's checks of expressions, Collect Earth's survey rules */
/**
 * Why an expression cannot be read (a SurveyProblem of code `syntax`, its values `reason`, `at` — 1 from the start,
 * "" at the end — and `token`): the dashboard words it; `detail` holds it in English
 */
export type ExpressionSyntaxReason =
  | 'unclosedQuote'
  | 'dollarWithoutName'
  | 'unexpected'
  | 'tooDeep'
  | 'missing'
  | 'empty'
  | 'trailing'
  | 'expected'
  | 'notAxis'
  | 'nameExpected';

export type SurveyCheckCode =
  | 'syntax'
  | 'unknownFunction'
  | 'argumentCount'
  | 'unknownQuestion'
  | 'unknownField'
  | 'insideField'
  | 'insideQuestion'
  | 'aboveThePlot'
  | 'unknownVariable'
  | 'noPlot'
  | 'rootName'
  | 'missingField'
  | 'fieldKind'
  | 'noKey'
  | 'tooManyKeys'
  | 'listTwice'
  | 'codeTwice'
  | 'questionTwice'
  | 'badName'
  | 'nameSuffix'
  | 'longName'
  | 'nestedTable'
  | 'unknownList'
  /** Collect's survey schemas (idml3.xsd, idml3-ui.xsd) refuse it: `line` in the survey, libxml2's `message` */
  | 'schema';

/** Something Collect or Collect Earth would refuse in a survey */
export interface SurveyProblem {
  /** The node's path ("plot/land_use/lu"), or null for the survey as a whole */
  node: string | null;
  code: SurveyCheckCode;
  /** The names and numbers the problem's words take */
  values: Record<string, string>;
  /** The expression concerned, as written */
  expression: string | null;
  /** Collect's own check lets it through, but the form fails on it */
  beyondCollect: boolean;
}

/** What a text of the survey belongs to */
export type WordTarget =
  | { kind: 'title' }
  | { kind: 'page'; name: string }
  /** A question or a table, by its id */
  | { kind: 'node'; id: number }
  | { kind: 'list'; name: string }
  | { kind: 'item'; list: string; code: string }
  /** A rule's message: the rule's place among the node's rules */
  | { kind: 'rule'; node: number; index: number };

/** The kinds of question the designer adds */
export type NewQuestionType = 'choice' | 'choices' | 'yesNo' | 'integer' | 'decimal' | 'text' | 'memo' | 'date';

/** An answer of a list, as the designer adds it */
export interface NewItem {
  code: string;
  label: Localized;
}

/** An answer of a code list file (Collect's code list format), with the answers under it */
export interface ImportedItem {
  code: string;
  label: Localized;
  help: Localized;
  /** Asks for a text with the code; undefined: the file says nothing of it (the answer keeps what it had) */
  qualifiable?: boolean;
  items: ImportedItem[];
}

/** A change of the survey designer: its words (stage 2), its pages, questions and lists (stage 3), its logic (stage 4) */
export type SurveyOperation =
  /** A text in a language; "" takes it away (the form shows another language's) */
  | { op: 'setText'; target: WordTarget; part: 'label' | 'help' | 'message'; language: string; text: string }
  | { op: 'addLanguage'; language: string }
  /** A page, before another or last */
  /** `name`: the page's name in the survey (made by the server when not given) */
  | { op: 'addPage'; label: Localized; before?: string; name?: string }
  | { op: 'movePage'; name: string; before?: string }
  /** A page nothing is on */
  | { op: 'deletePage'; name: string }
  /**
   * A question on a page (of the plot), or a column of a table, before another question of the same page or table, or
   * last; its name made from its label when not given
   */
  | {
      op: 'addQuestion';
      type: NewQuestionType;
      label: Localized;
      name?: string;
      page?: string;
      table?: number;
      before?: number;
      /** For a choice: the answer list */
      list?: string;
      /** A sub-list: the choice of the same page or table whose answer's sub-answers it offers (its list is that one's) */
      parent?: string;
      required?: boolean;
      /**
       * Worked out by the form, not answered: its cases (docs/plans/2026-12-11-…, stage 1), the first that holds giving
       * its value; left off the form unless `shown` (then read only). A choice, yes/no, a number or a short text.
       */
      calculated?: { formulas: NewFormula[]; shown?: boolean };
    }
  /** A question moved before another of the same page or table, or last; to another page of the plot */
  | { op: 'moveQuestion'; id: number; page?: string; before?: number }
  /**
   * A question copied below itself, or before another question of its page or table: its kind, list, texts, required,
   * show-when, rules and formulas, under a name made from its own; never a key, nor a table
   */
  | { op: 'copyQuestion'; id: number; before?: number }
  /** A question nothing else uses (no condition, rule or formula names it) */
  | { op: 'deleteQuestion'; id: number }
  /**
   * A question's name changed, in the conditions, rules and formulas that name it too. Not a key, a field Collect
   * Earth fills, a value of the plot file, nor a table. The answers collected stay under the old name.
   */
  | { op: 'renameQuestion'; id: number; name: string }
  /**
   * A question's kind of answer changed, or a choice's list (`list`, needed for a choice; the same kind with another
   * list changes the list alone). Between a whole and a decimal number, a short and a long text, one and several
   * answers, it is the same question; any other change is refused while a condition, rule or formula of another
   * question names it, or it has rules of its own. Not a key, a calculated value, nor a sub-list.
   */
  | { op: 'setType'; id: number; type: NewQuestionType; list?: string }
  /** Required always (true), never (false), or when the rows hold */
  | { op: 'setRequired'; id: number; required: boolean | ConditionRows }
  /** When a question or table is shown: null, always */
  | { op: 'setShownWhen'; id: number; when: ConditionRows | null }
  /** A rule of a question, after its others */
  | { op: 'addRule'; id: number; rule: NewRule }
  /** A rule of a question replaced: its place among the question's rules */
  | { op: 'setRule'; id: number; index: number; rule: NewRule }
  | { op: 'deleteRule'; id: number; index: number }
  /** A question's or table's show-when, or a question's required-when, written as an expression (stage 7); null takes it away */
  | { op: 'setExpression'; id: number; part: 'shownWhen' | 'required'; text: string | null }
  /** A calculated value's formulas, the first that holds giving its value (stage 7) */
  | { op: 'setFormulas'; id: number; formulas: NewFormula[] }
  /**
   * An attribute filled from the plot file (docs/plans/2026-12-11-…, stage 2): after the survey's last one, so that it
   * takes the plot file's next column (Collect Earth reads them by their order); a choice takes a list of the column's values
   */
  | { op: 'addPlotFileAttribute'; label: Localized; name: string; type: 'integer' | 'decimal' | 'text' | 'choice'; list?: string }
  /** Whether the form shows an attribute filled from the plot file, read only (Collect Earth's showReadOnlyField) */
  | { op: 'setShowReadOnly'; id: number; shown: boolean }
  /** Whether the form's header shows an attribute filled from the plot file, as a line (collectearth:includeinheader) */
  | { op: 'setInHeader'; id: number; shown: boolean }
  /** Whether a question or calculated value is left off the form (ui:hide); its answers stay */
  | { op: 'setHidden'; id: number; hidden: boolean }
  /** A new answer list, its name made from its label when not given */
  | { op: 'addList'; name?: string; label: Localized; items: NewItem[] }
  /** A list no question uses */
  | { op: 'deleteList'; name: string }
  /** An answer, last of the list's first level or of the answers under another (`under`), or before one of its level */
  | { op: 'addItem'; list: string; item: NewItem; before?: string; under?: string }
  /**
   * A table on a page: one row per answer of the list `rows`, which is the row's key; its columns are added after,
   * as questions of the table
   */
  /**
   * An entity of several rows. `rows`: one row per item of that list; without it, the person collecting adds the rows,
   * which are numbered automatically (the key, labelled `keyLabel`, else after the entity)
   */
  | { op: 'addTable'; label: Localized; page: string; rows?: string; keyLabel?: Localized; name?: string; before?: number }
  /** A table nothing outside it uses, with its columns */
  | { op: 'deleteTable'; id: number }
  | { op: 'moveItem'; list: string; code: string; before?: string }
  | { op: 'deleteItem'; list: string; code: string }
  /**
   * A list's answers replaced by those of a code list file, in its order (Collect's code list import): an answer of
   * the same code keeps its place in the survey (its id), one the file has not is deleted (refused while a condition,
   * rule or formula names it). Its labels and descriptions in the file's languages (`labelLanguages`, `helpLanguages`)
   * are the file's, an empty cell taking the text away; those of the other languages are kept. `levels`: the names of
   * the file's levels, for a list of several
   */
  | { op: 'setListItems'; list: string; items: ImportedItem[]; labelLanguages: string[]; helpLanguages: string[]; levels?: string[] };

/** What a change does to the plots already collected (POST /v1/projects/:pid/survey/design/impact) */
export type SurveyEffect =
  /** Questions added: the plots collected have no answer to them, and are not reopened by themselves */
  | { kind: 'newQuestions'; count: number }
  /** A question deleted: its answers leave the form, the exports and the analysis, and Collect Earth drops them from a plot the next time it is saved */
  | { kind: 'questionDeleted'; question: string; answered: number }
  /**
   * A question renamed (`name`: its new name), or its kind of answer changed so that its answers are kept under another
   * key (`name` absent): the plots with an answer, which stays in their records under the old name and leaves the
   * exports and the analysis. Always said for a rename, also with no answer yet: what names the question outside the
   * survey (quality margins, saved analysis views) is not renamed.
   */
  | { kind: 'answersLeft'; question: string; name?: string; answered: number }
  /** A choice given another list: the plots whose answer has a code the new list lacks */
  | { kind: 'codesUnmatched'; question: string; list: string; chosen: number }
  /** A table deleted: the plots with an answer in one of its rows */
  | { kind: 'tableDeleted'; table: string; answered: number }
  /** An answer deleted: the plots that chose it keep a code that matches nothing */
  | { kind: 'itemDeleted'; list: string; code: string; chosen: number }
  /** A question made required: the plots that have no answer to it are flagged when they are opened again */
  | { kind: 'nowRequired'; question: string; unanswered: number }
  /**
   * A rule added or changed, tried on the plots collected: those it would flag (the first of them in examples), of
   * those where it applies (an answer, the question shown, the rule's condition holding)
   */
  | { kind: 'ruleFlags'; question: string; flagged: number; checked: number; examples: string[] }
  /** A question or table shown under a new condition: plots with an answer to it where it would now be hidden */
  | { kind: 'hiddenAnswers'; question: string; answered: number };

export interface SurveyImpactAnswer {
  /** The plots collected so far */
  plots: number;
  effects: SurveyEffect[];
}

/** POST /v1/projects/:pid/survey/design */
export interface SurveyChangeInput {
  /** The revision the changes were made on (SurveyDesignAnswer.revision): another one is 409 */
  revision: string;
  operations: SurveyOperation[];
}

/** POST /v1/projects/:pid/survey/versions/:id/restore */
export interface SurveyRestoreInput {
  revision: string;
}

/**
 * Why the designer refused a change, for the dashboard to word in each language (`reason` says it in English); its
 * `values` name what it is about:
 * - `gone`: what the change names is not in the survey (any more): `what` (question, page, list, answer, rule), `name`
 * - `inUse`: a condition, rule or formula uses it: `name`, `users` (names, comma-separated)
 * - `nameTaken`: `what` (question, page, list, answer), `name`
 * - `noLanguage`: `language`
 * - `cycle`: show-whens that would go round in a circle: `cycle` (names, " → ")
 * - `formulaCode` (`index`, `code`), `formulaNumber` (`index`, `value`), `formulaYesNo` (`index`): a formula's value
 * - `expression`: an expression Collect would refuse: `problem` (a SurveyCheckCode) and that problem's values
 * - `lastAnswer` (`code`), `emptyList`, `pageName`, `subListLevel` (`question`): what Collect refuses in a survey
 * - `tooMany`: too many changes to try on the plots at once
 * - `fixedField`: a field Collect Earth fills itself, or a value of the plot file, which is not copied: `name`
 */
export type SurveyRefusalCode =
  | 'gone'
  | 'inUse'
  | 'nameTaken'
  | 'noLanguage'
  | 'cycle'
  | 'formulaCode'
  | 'formulaNumber'
  | 'formulaYesNo'
  | 'expression'
  | 'lastAnswer'
  | 'emptyList'
  | 'pageName'
  | 'subListLevel'
  | 'tooMany'
  | 'fixedField'
  /** Another question has the same name: the expressions naming it cannot be told apart (values: name) */
  | 'sameName'
  /** Its rules were written for its kind of answer: deleted first (values: name) */
  | 'hasRules'
  /** A calculated value, or a sub-list: its kind stays (values: name) */
  | 'typeStays';

/** Why a change was refused (400): the operation, or what the survey check found */
export interface SurveyChangeRefusal {
  error: 'bad_request' | 'survey_problems' | 'stale';
  reason: string;
  /** The refusal, worded by the dashboard (reason as it is otherwise) */
  code?: SurveyRefusalCode;
  values?: Record<string, string>;
  /** The problems the changes would bring (survey_problems) */
  problems?: SurveyProblem[];
}

/** A version of the survey kept before a change, newest first */
export interface SurveyVersionView {
  id: string;
  /** When the survey stopped being this one */
  createdAt: number;
  /** Who changed it then (null: a deleted account) */
  by: string | null;
  changes: number;
  /** The change was a restore */
  restore: boolean;
}

/**
 * GET /v1/projects/:pid/survey/undo: whether the last change can be undone, and what that does to the plots collected.
 * `version` is the survey kept before the last change, while that change is the one the survey is at (`revision`);
 * null once another change, an upload or a forgotten history came after it. Undone by restoring it.
 */
export interface SurveyUndoAnswer {
  version: string | null;
  revision: string | null;
  /** The last change was itself a restore (an undo): undoing it is a redo */
  restore: boolean;
  plots: number;
  effects: SurveyEffect[];
}

export interface SurveyVersionsAnswer {
  versions: SurveyVersionView[];
}

/**
 * GET /v1/projects/:pid/survey/older: the plots last saved with an earlier version of the survey, whose answers follow
 * the survey of then. Collect Earth 2.0 says which survey a record was made with; a record that does not say (an
 * older Collect Earth, an import) counts when it answers a question the survey no longer has.
 */
export interface SurveyOlderAnswer {
  plots: number;
  /** Of them, the ones Collect Earth said so of (the rest found by their answers) */
  byRevision: number;
}

export interface SurveyDesignAnswer {
  /** null: no project file yet, or a survey the server cannot read (unreadable) */
  design: SurveyDesign | null;
  unreadable: boolean;
  /** The served survey's revision, which a change names; null without a project file */
  revision: string | null;
  /**
   * The coordinator can change the survey here (not in the dashboard inside Collect Earth); without a project file,
   * start one from a template (POST /v1/projects/:pid/survey/new)
   */
  editable: boolean;
  /** People who have the project file already: Collect Earth 2.0 offers them a change within ten minutes */
  peopleWithFile: number;
  /**
   * Who wrote the survey served: `designer`, a save (or a version brought back) in the designer; `file`, a project file
   * uploaded (or the server, adding a field it needs); null without a project file. A page editing the survey that
   * sees a new revision tells another coordinator's save from a survey replaced under it
   */
  writtenBy: 'designer' | 'file' | null;
  /** What Collect or Collect Earth would refuse in the survey: none for a survey that opens */
  problems: SurveyProblem[];
}

/**
 * POST /v1/projects/:pid/survey/help: the AI assistant's help with the survey's rules (stage 4b). `language`: the
 * dashboard's, for the explanations; `surveyLanguage`: the survey's language the messages are written in.
 */
export type SurveyHelpInput =
  /** A rule of a question described in the coordinator's words */
  | { task: 'describe'; question: number; text: string; language: string; surveyLanguage: string }
  /** Rules the survey lacks */
  | { task: 'suggest'; language: string; surveyLanguage: string }
  /** A text of the survey (a rule's message) in other languages of the survey */
  | { task: 'translate'; text: string; from: string; to: string[]; language: string }
  /**
   * Several texts of the survey (labels, descriptions, messages) from one of its languages into another, which may be
   * one added and not saved yet: at most MAX_TEXTS_PER_CALL of them, MAX_TEXTS_CHARS characters in all; `id` is the
   * dashboard's own name for each, given back with its translation
   */
  | { task: 'translateTexts'; texts: Array<{ id: string; text: string }>; from: string; to: string; language: string }
  /** A question's advanced condition (shown when, required when), rule or formula, in plain words */
  | { task: 'explain'; question: number; which: 'shownWhen' | 'required' | 'rule' | 'formula'; index?: number; language: string }
  /** When a question or table (by its id) is shown, described in the coordinator's words (added 4 December 2026) */
  | { task: 'describeRelevance'; question: number; text: string; language: string; surveyLanguage: string }
  /** Questions always shown that look as if they should be shown only sometimes */
  | { task: 'suggestRelevance'; language: string; surveyLanguage: string }
  /** Items for a list (`under`: the item whose own items they are), from the survey and what the coordinator asks (`text`) */
  | { task: 'suggestItems'; list: string; under?: string; text?: string; language: string; surveyLanguage: string }
  /** A list's overlapping or ambiguous items, a missing catch-all, inconsistent codes: in words, nothing changed */
  | { task: 'reviewList'; list: string; language: string; surveyLanguage: string }
  /** A question's description (help text) drafted in the survey language */
  | { task: 'writeDescription'; question: number; language: string; surveyLanguage: string }
  /** A description drafted for each item of a list that has none in the survey language */
  | { task: 'describeItems'; list: string; language: string; surveyLanguage: string }
  /**
   * A calculated attribute's cases written from the coordinator's words (`text`): of the one `question` names (its type
   * and list stay), or of a new one at the plot (`page`, the card it goes on) or in a `table`, the assistant choosing its
   * label, type and list (docs/plans/2026-12-11-calculated-and-plot-file-attributes.md, stage 4)
   */
  | { task: 'writeCalculated'; text: string; question?: number; page?: string; table?: number; language: string; surveyLanguage: string }
  /**
   * New attributes written from the coordinator's words: one (`scope` "attribute") or a section of the form ("section",
   * several, with a table of rows when they repeat), on the card `page`, or as columns of the existing `table`, before
   * the question `before` of the same place or last. `newCard` (a section): on a new card, after `page` when it is given,
   * else the form's last
   */
  | { task: 'writeQuestions'; scope: 'attribute' | 'section'; text: string; page?: string; newCard?: boolean; table?: number; before?: number; language: string; surveyLanguage: string };

/** A rule the assistant proposes, checked as a coordinator's and tried on the plots collected */
export interface SuggestedRule {
  question: number;
  questionName: string;
  rule: NewRule;
  why: string;
  /** The plots collected it would flag, of those where it applies */
  flagged: number;
  checked: number;
}

export type SurveyHelpAnswer =
  /** rule null: the request cannot be said with the designer's rules, or the assistant's rule did not pass the checks */
  | { task: 'describe'; rule: NewRule | null; why: string; flagged: number; checked: number }
  | { task: 'suggest'; suggestions: SuggestedRule[] }
  | { task: 'translate'; translations: Record<string, string> }
  /** By the id of each text; one the model left out or gave back empty is absent */
  | { task: 'translateTexts'; translations: Record<string, string> }
  | { task: 'explain'; text: string }
  /** when null: it cannot be said with the builder's rows, or did not pass the checks; `hidden` as SuggestedRelevance's */
  | { task: 'describeRelevance'; when: ConditionRows | null; why: string; hidden: number }
  | { task: 'suggestRelevance'; suggestions: SuggestedRelevance[] }
  /** Each item's code valid and new in the list, its label new too (in the survey language); why: when there is none */
  | { task: 'suggestItems'; items: SuggestedItem[]; why: string }
  /** Each finding names the codes of the items concerned (none for an item missing) */
  | { task: 'reviewList'; findings: Array<{ text: string; codes: string[] }> }
  /** In the survey language; "" when the assistant wrote none */
  | { task: 'writeDescription'; text: string }
  /** By item code, in the survey language; one the model left out is absent */
  | { task: 'describeItems'; descriptions: Record<string, string> }
  /** proposal null: it cannot be worked out from the survey's answers, or no case passed the checks (`why` says) */
  | { task: 'writeCalculated'; why: string; proposal: CalculatedProposal | null }
  /** proposal null: nothing the survey can take, or nothing passed the checks (`why` says) */
  | { task: 'writeQuestions'; why: string; proposal: QuestionsProposal | null };

/** New attributes the assistant wrote, checked as a coordinator's changes and not saved */
export interface QuestionsProposal {
  /**
   * The survey's revision they were written on: their changes name the ids the new table and attributes take on it, so
   * they are saved only on that revision (else written again)
   */
  revision: string;
  /** The new attributes as they would be once saved, in the form's order (a new table's columns among them) */
  questions: DesignQuestion[];
  /** The new card they go on (its name and label in the survey language); null: an existing one */
  card: { name: string; label: string } | null;
  /** The new table, as it would be (its columns are among `questions` too); null: none */
  table: DesignTable | null;
  /** The new lists, as they would be */
  lists: DesignList[];
  /** The changes that save them */
  operations: SurveyOperation[];
  /** What the assistant wrote and the checks refused: the attribute (its label), the part, and why */
  dropped: Array<{ label: string; part: 'attribute' | 'shownWhen' | 'rule' | 'total' | 'help' | 'table' | 'list'; reason: string }>;
}

/** A calculated attribute the assistant wrote, checked as a coordinator's change and not saved */
export interface CalculatedProposal {
  /** The attribute as it would be once saved, its cases (formulas) read as the designer reads them */
  question: DesignQuestion;
  /** The new list it would add (a choice's), as it would be; null: none */
  list: DesignList | null;
  /** The changes that save it: setFormulas, or addList (when it has a new list) and addQuestion */
  operations: SurveyOperation[];
  /** The assistant's cases left out, by their place in its answer (from 1), each with why */
  dropped: Array<{ case: number; reason: string }>;
  /** Answers to try the cases on, by question name (a choice's by its code), and the rows of a table the cases read by the table's name */
  examples: Array<Record<string, string | number | boolean | Array<Record<string, string | number | boolean>>>>;
}

/** When a question should be shown, as the assistant proposes it, checked as a coordinator's */
export interface SuggestedRelevance {
  question: number;
  questionName: string;
  when: ConditionRows;
  why: string;
  /** The plots collected with an answer to it the condition would hide */
  hidden: number;
}

/** An item of a list the assistant proposes */
export interface SuggestedItem {
  code: string;
  label: string;
  description?: string;
}

/** The surveys a new project can start from: Collect's Collect Earth templates, or a blank one */
export type SurveyTemplate = 'blank' | 'basic' | 'multipurpose' | 'ipcc';

/** POST /v1/projects/:pid/survey/new: a project without a project file starts from a template */
export interface SurveyNewInput {
  template: SurveyTemplate;
  title: string;
  /** The language the coordinator writes the survey in */
  language: string;
  /** multipurpose and ipcc: the list of years, from the first to the last */
  years?: { first: number; last: number };
}

/**
 * GET /v1/projects/:pid/survey/revision (any member): the served survey's revision, the one a change names; Collect
 * Earth compares it with the survey it opened. null without a project file.
 */
export interface SurveyRevisionAnswer {
  revision: string | null;
}

/** A formula of a calculated value: its value (a code, a number, a text) or expression, when its condition holds */
export interface NewFormula {
  /** An expression of Collect's language giving the value; `value`, a value as it is; or `sameAs`, another answer's */
  expression?: string;
  value?: string;
  sameAs?: string;
  /** The condition, written as an expression, or as the designer's rows (`whenRows`); none: always */
  when?: string;
  whenRows?: ConditionRows;
}

/** POST /v1/projects/:pid/survey/check: an expression typed in the designer, checked as Collect checks it */
export interface ExpressionCheckInput {
  /** The question or table it belongs to (its place decides which questions it reaches) */
  id: number;
  /** boolean: a condition or a rule; value: a formula */
  kind: 'boolean' | 'value';
  text: string;
}

export type ExpressionCheckAnswer = { ok: true } | { ok: false; code: SurveyCheckCode; values: Record<string, string>; beyondCollect: boolean };

/** What a finding of the AI review is about (src/ai/surveyReview.ts) */
export type ReviewAbout =
  | { kind: 'survey' }
  | { kind: 'page'; name: string }
  /** A question or a table, by its id */
  | { kind: 'node'; id: number; name: string }
  /** A rule (a check) of a question: its place among the question's rules, from 0 */
  | { kind: 'rule'; id: number; name: string; index: number }
  | { kind: 'list'; name: string }
  | { kind: 'item'; list: string; code: string };

export type ReviewCategory = 'mistake' | 'wording' | 'translation' | 'check' | 'relevance' | 'structure';

/**
 * A change a finding proposes: the designer's operations, checked on the survey reviewed (each finding's alone) as a
 * coordinator's change is, and what they would do to the plots collected. `text`: a text of the survey (`before` and
 * `after` in `language`); `rule`, `shownWhen`, `required`: of the question or table the finding is about; `item`: an
 * item added to a list (with its description when the model wrote one).
 */
export interface ReviewChange {
  kind: 'text' | 'rule' | 'shownWhen' | 'required' | 'item';
  operations: SurveyOperation[];
  effects: SurveyEffect[];
  language?: string;
  before?: string;
  after?: string;
}

export interface ReviewFinding {
  /** Its own within the review: f1, f2… */
  id: string;
  about: ReviewAbout;
  category: ReviewCategory;
  importance: 'high' | 'medium' | 'low';
  /** What is wrong and why, in the dashboard's language */
  text: string;
  /** null: advice only (deleting, renaming, a change the model did not or could not write) */
  change: ReviewChange | null;
  /** The change the model proposed and the survey check refused: why (the finding stays, as advice) */
  refused?: string;
}

/**
 * POST /v1/projects/:pid/survey/review (`language`: the dashboard's, for the findings; `surveyLanguage`: the language
 * new messages and items are written in); GET gives the last one. One run of the AI assistant, counted once.
 */
export interface SurveyReviewAnswer {
  /** The revision of the survey reviewed: a change applies to it, and a newer survey needs a new review */
  revision: string;
  reviewedAt: number;
  surveyLanguage: string;
  /** What the survey holds, in a few sentences in the dashboard's language; null when that call failed (absent: a review stored before it was asked) */
  summary?: string | null;
  /** The most important first; at most MAX_FINDINGS */
  findings: ReviewFinding[];
  /**
   * How many parts the survey was sent in, how many of them got no answer (in a review interrupted, the parts it had
   * not reviewed yet too), and how many were too many to send
   */
  parts: number;
  failedParts: number;
  leftParts: number;
  /** A review on its way: the parts not reviewed yet (absent: none) */
  pendingParts?: number;
  /**
   * The parts not asked again: unchanged since the review before (or answered by the review it finished), their
   * findings that review's, checked again on the survey as it is. Absent: none.
   */
  reusedParts?: number;
  /**
   * Why each part that got no answer failed, by its number (from 1): the server's code ("ai_timeout", "blocked",
   * "invalid_answer", "interrupted" for a review stopped before it…), the model's HTTP status, or why it stopped
   * ("MAX_TOKENS"); never the model's words. Absent: a review stored before it was kept.
   */
  partFailures?: Array<{ part: number; failed: string; status?: number; stopped?: string }>;
}

/**
 * GET /v1/projects/:pid/survey/review, and POST (202: a review started, which goes on in the background): the review
 * on its way, with its findings so far, else the project's last review (one interrupted kept, with what it had
 * reviewed); and whether the survey is still the one reviewed. The page asks again every 2 s while one is running:
 * those requests are what give the server the CPU to go on with it (DEPLOY.md, "Cloud Run billing").
 */
export interface SurveyLastReviewAnswer {
  review: SurveyReviewAnswer | null;
  current: boolean;
  /** A review on its way: when it started, who started it (null: an account deleted), its parts reviewed of all */
  running: SurveyReviewRunning | null;
  /**
   * The newest review failed with nothing reviewed (every part failed): why, as a refusal of the model says it, and
   * when. `review` is then an earlier one, or none.
   */
  failed: { code: string; reason: string; modelStatus?: number; at: number } | null;
}

export interface SurveyReviewRunning {
  startedAt: number;
  startedBy: string | null;
  parts: number;
  done: number;
}

/**
 * POST /v1/projects/:pid/survey/ask (`text`: what the coordinator asks, in their words; `language`, `surveyLanguage` as
 * the review's): the changes the AI assistant proposes, checked as the review's findings. Nothing is saved.
 */
export interface SurveyAskAnswer {
  /** The revision of the survey the changes were made on */
  revision: string;
  request: string;
  /** What the assistant proposes, or why it proposes nothing, in the dashboard's language */
  reply: string;
  /** Their ids a1, a2…; a finding whose change the survey check refused stays as advice */
  findings: ReviewFinding[];
  /** The survey was too large to send whole: the assistant saw part of it */
  partial: boolean;
}

/** A column of a plot file, summed up: its header, how many plots have no value, its values (few) or its range (numbers) */
export interface PlotFileColumnSummary {
  /** The column's place in the file, from 0 */
  column: number;
  header: string | null;
  empty: number;
  distinct: number;
  /** Each value with its plots when there are at most 200 values (by value); null otherwise */
  values: Array<{ value: string; count: number }> | null;
  /** Every value given is a number: the smallest and the largest */
  range: { min: number; max: number } | null;
}

/**
 * GET /v1/projects/:pid/survey/plot-file-columns: the attributes filled from the plot file and the columns that fill
 * them in each of the project's plot files (docs/plans/2026-12-11-calculated-and-plot-file-attributes.md, stage 2).
 * Collect Earth reads them by their order: after the plot's keys and its two coordinates (`leading` columns), the first
 * column fills the first attribute, and so on, whatever the columns are called.
 */
export interface PlotFileColumnsAnswer {
  leading: number;
  /**
   * In the order they are filled: the column of each in the files as uploaded, from 0; null for the coordinator's note,
   * which the server fills itself (its column is added to the rows it serves, the files' next ones moving one right)
   */
  attributes: Array<{ name: string; column: number | null }>;
  files: Array<{
    id: string;
    filename: string;
    plots: number;
    hasHeader: boolean;
    /** Its widest row, in columns */
    columns: number;
    /**
     * Each attribute's column in this file; null when the file has no such column (the attribute stays empty), or for
     * the note the server fills (`byServer`)
     */
    attributes: Array<{ name: string; summary: PlotFileColumnSummary | null; sameName: boolean | null; byServer?: true }>;
    /** Its columns after the last attribute's: none of the survey's attributes takes them */
    extra: PlotFileColumnSummary[];
  }>;
}
