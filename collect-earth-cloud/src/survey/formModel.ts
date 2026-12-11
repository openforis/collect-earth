// The web form's model of a survey design: what the desktop's SurveyFormModelBuilder.java serves at /surveyForm, built
// in the browser from the design the survey designer holds (docs/plans/2026-12-04-same-form-in-preview-design.md,
// stage 2). test/formModel.test.ts ties the two: for the designer's test surveys the Java side writes its model to
// files and this one must give the same. Runs in the browser too (the dashboard's build compiles src/survey): no Node.
//
// What the design does not hold, so the preview differs from Collect Earth (none of the test surveys has it): a table
// never shown (relevant false() without ui:hide), which the desktop lists and its server then hides, is left out; a
// table's nested entity is not reported unsupported; a check whose condition is true() counts for a column's total;
// the model version is ignored.

import type { DesignCondition, DesignItem, DesignListItem, DesignQuestion, DesignTable, Localized, QuestionType, SurveyDesign } from '../wire/survey.js';

// The model's types, as the form declares them (Collect Earth's src/main/frontend/src/form/model.ts): kept the same.

export type FieldType = "boolean" | "code" | "coordinate" | "date" | "time" | "integer" | "real" | "integerRange" | "realRange"
  | "text" | "memo" | "unsupported";

export interface CodeItem {
  id: number;
  code: string;
  label: string;
  description?: string;
  /** Item of the parent code field this one belongs to (hierarchical lists) */
  parentId?: number;
  qualifiable?: boolean;
}

export interface Field {
  kind: "field";
  /** Balloon parameter name, e.g. collect_code_land_use or collect_entity_cover[trees].code_coverage */
  name: string;
  type: FieldType;
  label: string;
  description?: string;
  multiple?: boolean;
  readOnly?: boolean;
  calculated?: boolean;
  affirmativeOnly?: boolean;
  unit?: string;
  code?: { layout: "buttons" | "dropdown"; parent?: string; items: CodeItem[] };
}

export interface InfoItem { kind: "info"; name: string; label: string }
export interface GroupItem { kind: "group"; label: string; description?: string; fields: Field[] }
export interface TableItem {
  kind: "table";
  label: string;
  description?: string;
  columns: { label: string; description?: string }[];
  rows: { code: string; label: string; description?: string; fields: Field[] }[];
  /** columns a check of the survey adds up, shown as a total under the table */
  totals?: TableTotal[];
}

/** What a check asks of a column's sum, e.g. sum(parent()/land_cover/percentage) >= 90 */
export interface TotalRule { op: ">=" | "<=" | ">" | "<" | "=" | "!="; value: number; flag: "error" | "warning" }

/** A column of a table that a check of the survey adds up: its value in each row and the rules on the sum */
export interface TableTotal {
  label: string;
  /** not a column of the table (a percentage calculated from a coverage class) */
  hidden?: boolean;
  /** worked out by the server: up to date once a save has answered */
  calculated?: boolean;
  unit?: string;
  fields: string[];
  rules: TotalRule[];
}
/** Entities the operator adds: field names hold "$index" (1, 2, ...) */
export interface MultipleItem { kind: "multiple"; entity: string; label: string; description?: string; fields: Field[] }
export type Item = Field | InfoItem | GroupItem | TableItem | MultipleItem;

export interface Tab { id: string; label: string; items: Item[] }

export interface FormModel {
  survey: string;
  language: string;
  keys: string[];
  csvFields: string[];
  tabs: Tab[];
  unsupported: { name: string; reason: string }[];
}

/** Root attributes that Collect Earth fills itself and the form never shows */
const BUILT_IN = new Set(['operator', 'location', 'plot_file', 'actively_saved', 'actively_saved_on']);

/** The balloon's parameter prefix of each kind (BalloonInputFieldsUtils' handlers); none: the form cannot save it */
const PREFIX: Partial<Record<QuestionType, string>> = {
  choice: 'code_', choices: 'code_', yesNo: 'boolean_', coordinate: 'coord_', date: 'date_', time: 'time_',
  integer: 'integer_', decimal: 'real_', text: 'text_', memo: 'text_',
};

const FIELD_TYPE: Partial<Record<QuestionType, FieldType>> = {
  choice: 'code', choices: 'code', yesNo: 'boolean', coordinate: 'coordinate', date: 'date', time: 'time',
  integer: 'integer', decimal: 'real', text: 'text', memo: 'memo',
};

/** The prefix of a question's parameter name (collect_<prefix><name>, or <prefix><name> in a table's row); undefined for a kind the form cannot save */
export const parameterPrefix = (q: DesignQuestion): string | undefined => prefixOf(q);

/**
 * The attributes filled from the plot file, in the order Collect Earth reads its columns after the plot's keys and
 * coordinates (CollectSurvey.getExtendedDataFields): the plot's, a table's columns after the table; the first takes the
 * first column after the coordinates, and so on, whatever the columns' names
 */
export function plotFileFields(design: SurveyDesign): DesignQuestion[] {
  const placed = [...design.pages.flatMap((p) => p.items), ...design.calculated, ...design.fromPlotFile, ...design.hidden]
    .filter((i) => i.place !== undefined)
    .sort((a, b) => a.place!.index - b.place!.index);
  return placed.flatMap((n) => (n.kind === 'table' ? n.columns : [n])).filter((q) => q.fromPlotFile && !q.key && prefixOf(q) !== undefined);
}
const prefixOf = (q: DesignQuestion) => (q.type === 'range' ? (q.integerRange ? 'integer_range_' : 'real_range_') : PREFIX[q.type]);
const fieldTypeOf = (q: DesignQuestion) => (q.type === 'range' ? (q.integerRange ? 'integerRange' : 'realRange') : FIELD_TYPE[q.type]);

/**
 * The form's model of a design, in a language (else the survey's first). `survey` is the survey's name, which the
 * form sends back with its answers: Collect gives it when it imports a survey, the idm.xml does not hold it.
 */
export function formModel(design: SurveyDesign, language: string, survey: string): FormModel {
  return new Builder(design, language).build(survey);
}

class Builder {
  private readonly language: string;
  private readonly fallback: string;
  private readonly unsupported: { name: string; reason: string }[] = [];
  private readonly lists: Map<string, DesignListItem[]>;
  /** Ids for the list items added since the design was read, which have none yet: below 0, so none is Collect's */
  private readonly newIds = new Map<DesignListItem, number>();
  /** Every field and table of the plot, in the order of the survey */
  private readonly rootNodes: DesignItem[];

  constructor(private readonly design: SurveyDesign, language: string) {
    this.fallback = design.languages[0] ?? 'en';
    this.language = language.trim() === '' ? this.fallback : language.toLowerCase();
    this.lists = new Map(design.lists.map((l) => [l.name, l.external ? [] : l.items]));
    const placed = [...design.pages.flatMap((p) => p.items), ...design.calculated, ...design.fromPlotFile, ...design.hidden]
      .filter((i) => i.place !== undefined);
    this.rootNodes = placed.sort((a, b) => a.place!.index - b.place!.index);
  }

  build(survey: string): FormModel {
    const keys = this.rootNodes.filter((q) => q.kind === 'question' && q.key).map((q) => this.parameterName(q as DesignQuestion)!);
    // In the order Collect lists them (CollectSurvey.getExtendedDataFields): the plot's, a table's columns after the table
    const csvFields = plotFileFields(this.design).map((q) => this.parameterName(q)!);
    const tabs: Tab[] = [];
    for (const name of this.design.pageOrder) {
      const items: Item[] = [];
      for (const node of this.pageNodes(name)) {
        if (node.kind === 'table') this.addEntityItem(node, items);
        else {
          const item = this.rootAttributeItem(node);
          if (item) items.push(item);
        }
      }
      const own = this.design.pages.find((p) => p.name === name)?.label ?? this.design.emptyPages.find((p) => p.name === name)?.label ?? {};
      // Collect's own id of the tab is a number the form only keys its tabs with: the page's name is as unique
      if (items.length > 0) tabs.push({ id: `tab_${name}`, label: this.text(own) || `Tab ${tabs.length + 1}`, items });
    }
    return { survey, language: this.language, keys, csvFields, tabs, unsupported: this.unsupported };
  }

  /**
   * What a page holds in the form, shown by the designer or not (the plot file's values, the calculated and hidden
   * fields), in the order of the survey; a question added since the design was read comes where the designer shows it
   */
  private pageNodes(page: string): DesignItem[] {
    const shown = this.design.pages.find((p) => p.name === page)?.items ?? [];
    const onPages = new Set(this.design.pages.flatMap((p) => p.items));
    const off = this.rootNodes.filter((n) => n.place!.page === page && !onPages.has(n));
    const out: DesignItem[] = [];
    for (const item of shown) {
      while (off.length > 0 && item.place && off[0].place!.index < item.place.index) out.push(off.shift()!);
      out.push(item);
    }
    return [...out, ...off];
  }

  /** A field of the plot, an "info" line for header data, or null when the form does not show it */
  private rootAttributeItem(q: DesignQuestion): Item | null {
    if (q.uiHide) return null;
    const showReadOnly = q.fromPlotFile && q.showReadOnly;
    if (BUILT_IN.has(q.name) || q.key || (q.fromPlotFile && !showReadOnly)) {
      const name = this.parameterName(q);
      return q.inHeader && name !== undefined ? { kind: 'info', name, label: this.label(q) } : null;
    }
    const field = this.field(q, this.parameterName(q));
    if (field && showReadOnly) field.readOnly = true;
    return field;
  }

  private addEntityItem(table: DesignTable, items: Item[]): void {
    const prefix = `collect_entity_${table.name}`;
    if (table.layout === 'group') {
      items.push({ kind: 'group', label: this.label(table), ...this.description(table.help), fields: this.childFields(table, `${prefix}.`) });
      return;
    }
    const enumerator = table.rowsList === null ? undefined : table.columns.find((c) => c.key && c.list === table.rowsList);
    if (!enumerator) {
      items.push({ kind: 'multiple', entity: table.name, label: this.label(table), ...this.description(table.help), fields: this.childFields(table, `${prefix}[$index].`) });
      return;
    }
    const columns = table.columns.filter((c) => !c.uiHide && c !== enumerator && !c.rowNumber);
    const rowItems = this.lists.get(table.rowsList!) ?? [];
    const out: TableItem = {
      kind: 'table',
      label: this.label(table),
      ...this.description(table.help),
      columns: columns.map((c) => ({ label: this.label(c), ...this.description(c.help) })),
      rows: rowItems.map((item) => {
        const rowPrefix = `${prefix}[${item.code}].`;
        return {
          code: item.code,
          label: this.itemLabel(item),
          ...this.description(item.help),
          // a column without a control keeps the table aligned
          fields: columns.map((c) => this.field(c, rowPrefix + this.childPrefix(c), table.columns) ?? this.unsupportedField(c, rowPrefix + c.name)),
        };
      }),
    };
    const totals = this.columnTotals(table, rowItems, prefix);
    if (totals.length > 0) out.totals = totals;
    items.push(out);
  }

  /** The number columns a check of the survey adds up (SurveyFormModelBuilder.columnTotals) */
  private columnTotals(table: DesignTable, rowItems: DesignListItem[], prefix: string): TableTotal[] {
    const totals: TableTotal[] = [];
    for (const column of table.columns) {
      if (column.type !== 'integer' && column.type !== 'decimal') continue;
      const rules: TotalRule[] = [];
      for (const check of this.checks()) {
        if (check.when !== null) continue;
        for (const rule of sumRules(check.expression, table.name, column.name)) {
          const full = { ...rule, flag: check.flag };
          if (!rules.some((r) => r.op === full.op && r.value === full.value && r.flag === full.flag)) rules.push(full);
        }
      }
      if (rules.length === 0) continue;
      totals.push({
        label: this.label(column),
        ...(column.uiHide ? { hidden: true } : {}),
        ...(column.formulas ? { calculated: true } : {}),
        ...(this.unit(column) ? { unit: this.unit(column) } : {}),
        fields: rowItems.map((item) => `${prefix}[${item.code}].${this.childPrefix(column)}`),
        rules,
      });
    }
    return totals;
  }

  private allChecks: Array<{ expression: string; when: DesignCondition | null; flag: 'error' | 'warning' }> | undefined;

  /** Every check of the survey as an expression: a column's total as the designer writes it, the others as written */
  private checks() {
    if (!this.allChecks) {
      this.allChecks = [];
      const items = [...this.design.pages.flatMap((p) => p.items), ...this.design.calculated, ...this.design.fromPlotFile, ...this.design.hidden];
      for (const { q, table } of items.flatMap((i) => (i.kind === 'table' ? i.columns.map((q) => ({ q, table: i.name })) : [{ q: i, table: '' }]))) {
        for (const r of q.rules) {
          if (r.kind === 'total') {
            const op = r.test === 'atLeast' ? '>=' : r.test === 'atMost' ? '<=' : '=';
            this.allChecks.push({ expression: `sum(parent()/${table}/${q.name}) ${op} ${r.total}`, when: r.when, flag: r.flag });
          } else if (r.kind === 'advanced' && r.expression) this.allChecks.push({ expression: r.text, when: r.when, flag: r.flag });
        }
      }
    }
    return this.allChecks;
  }

  private childFields(table: DesignTable, prefix: string): Field[] {
    const fields: Field[] = [];
    // a row's number is Collect's to fill: not asked
    for (const c of table.columns.filter((c) => !c.uiHide && !c.rowNumber)) {
      const field = this.field(c, prefix + this.childPrefix(c), table.columns);
      if (field) fields.push(field);
    }
    return fields;
  }

  private field(q: DesignQuestion, name: string | undefined, siblings: DesignQuestion[] = []): Field | null {
    const type = fieldTypeOf(q);
    if (!type || name === undefined) {
      this.unsupported.push({ name: q.name, reason: 'attribute type' });
      return null;
    }
    const field: Field = { kind: 'field', name, type, label: this.label(q), ...this.description(q.help) };
    if (q.type === 'choices' || q.multiple) field.multiple = true;
    if (q.formulas) {
      field.readOnly = true;
      field.calculated = true;
    }
    if (q.affirmativeOnly) field.affirmativeOnly = true;
    const unit = this.unit(q);
    if (unit) field.unit = unit;
    if (type === 'code') field.code = this.codeModel(q, name, siblings);
    return field;
  }

  private codeModel(q: DesignQuestion, name: string, siblings: DesignQuestion[]): NonNullable<Field['code']> {
    const code: NonNullable<Field['code']> = { layout: q.layout === 'dropdown' ? 'dropdown' : 'buttons', items: [] };
    // The parent code field sits next to its child: in the same row of a table, or on the plot
    const parent = q.parentQuestion === null ? undefined : (siblings.find((s) => s.name === q.parentQuestion) ?? this.rootQuestion(q.parentQuestion));
    if (q.parentQuestion !== null) {
      const parentName = `code_${q.parentQuestion}`;
      code.parent = parent && siblings.includes(parent) ? name.slice(0, name.lastIndexOf('.') + 1) + parentName : `collect_${parentName}`;
    }
    const list = this.design.lists.find((l) => l.name === q.list);
    if (!list || list.external) {
      this.unsupported.push({ name: q.name, reason: 'external code list' });
      return code;
    }
    // Every item of the question's level: the form shows the children of the parent's selection
    let level: Array<{ item: DesignListItem; parent?: DesignListItem }> = list.items.map((item) => ({ item }));
    for (let depth = this.levelIndex(q, siblings); depth > 0; depth--) {
      level = level.flatMap(({ item }) => item.items.map((child) => ({ item: child, parent: item })));
    }
    code.items = level.map(({ item, parent: up }) => {
      const entry: CodeItem = { id: this.itemId(item), code: item.code, label: this.itemLabel(item), ...this.description(item.help) };
      if (up) entry.parentId = this.itemId(up);
      if (item.qualifiable) entry.qualifiable = true;
      return entry;
    });
    return code;
  }

  /** How many parent code fields are above this one */
  private levelIndex(q: DesignQuestion, siblings: DesignQuestion[]): number {
    let depth = 0;
    for (let at: DesignQuestion | undefined = q; at?.parentQuestion && depth < 10; depth++) {
      const name: string = at.parentQuestion;
      at = siblings.find((s) => s.name === name) ?? this.rootQuestion(name);
    }
    return depth;
  }

  private itemId(item: DesignListItem): number {
    if (item.id !== undefined) return item.id;
    if (!this.newIds.has(item)) this.newIds.set(item, -1 - this.newIds.size);
    return this.newIds.get(item)!;
  }

  private rootQuestion(name: string): DesignQuestion | undefined {
    return this.rootNodes.find((n): n is DesignQuestion => n.kind === 'question' && n.name === name);
  }

  /** collect_<prefix><name>, as the balloon names it; undefined for a kind the form cannot save */
  private parameterName(q: DesignQuestion): string | undefined {
    const prefix = prefixOf(q);
    return prefix === undefined ? undefined : `collect_${prefix}${q.name}`;
  }

  /** <prefix><name> of a table's column, after "collect_entity_x[...]." */
  private childPrefix(q: DesignQuestion): string {
    const prefix = prefixOf(q);
    return prefix === undefined ? q.name : prefix + q.name;
  }

  private unsupportedField(q: DesignQuestion, name: string): Field {
    return { kind: 'field', name, type: 'unsupported', label: this.label(q) };
  }

  /** A text in the language, else in the survey's first; its line breaks as an XML parser gives them */
  private text(t: Localized): string {
    return (t[this.language]?.trim() || t[this.fallback]?.trim() || '').replace(/\r\n?/g, '\n');
  }

  private label(node: DesignQuestion | DesignTable): string {
    return this.text(node.label) || node.name;
  }

  /** A number's unit: its abbreviation, else its name */
  private unit(q: DesignQuestion): string {
    return q.unit ? this.text(q.unit.abbreviation) || this.text(q.unit.label) : '';
  }

  private itemLabel(item: DesignListItem): string {
    return this.text(item.label) || item.code;
  }

  private description(help: Localized): { description?: string } {
    const text = this.text(help);
    return text ? { description: text } : {};
  }
}

// What a check asks of a column's sum (SurveyFormModelBuilder.sumRules): only the plain forms, a number on either side;
// an expression with "or" or "not(" gives none, since a broken rule could then still be met
const SUM = /sum\s*\(([^()[\]]*(?:\(\)[^()[\]]*)*)\)/g;
const OPERATOR = '(>=|<=|!=|==|=|>|<)';
const NUMBER = '(-?\\d+(?:\\.\\d+)?)';
const OPENS = '(?:^|\\band|\\()\\s*';
const CLOSES = '(?=\\s*(?:$|and\\b|\\)))';
const AFTER = new RegExp(`^\\s*${OPERATOR}\\s*${NUMBER}${CLOSES}`);
const BEFORE = new RegExp(`${OPENS}${NUMBER}\\s*${OPERATOR}\\s*$`);
const OPENED = new RegExp(`${OPENS}$`);
const CLOSED = new RegExp(`^${CLOSES}`);
const EITHER = /\bor\b|\bnot\s*\(/;
const FLIP: Record<string, string> = { '>=': '<=', '<=': '>=', '>': '<', '<': '>' };

export function sumRules(expression: string, entity: string, attribute: string): Array<{ op: TotalRule['op']; value: number }> {
  const rules: Array<{ op: TotalRule['op']; value: number }> = [];
  if (expression.trim() === '' || EITHER.test(expression)) return rules;
  const path = `${entity}/${attribute}`;
  const rule = (op: string, value: string) => ({ op: (op === '==' ? '=' : op) as TotalRule['op'], value: Number(value) });
  for (const sum of expression.matchAll(SUM)) {
    const inner = sum[1].replace(/\s+/g, '');
    if (inner !== path && !inner.endsWith(`/${path}`)) continue;
    const end = sum.index! + sum[0].length;
    const rest = expression.slice(end);
    const start = expression.slice(0, sum.index);
    const after = AFTER.exec(rest);
    const before = BEFORE.exec(start);
    if (after && OPENED.test(start)) rules.push(rule(after[1], after[2]));
    else if (before && CLOSED.test(rest)) rules.push(rule(FLIP[before[2]] ?? before[2], before[1]));
  }
  return rules;
}
