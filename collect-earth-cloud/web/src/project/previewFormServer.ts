// The server of the form in the survey designer's preview (docs/plans/2026-12-04-same-form-in-preview-design.md, stage
// 3): Collect Earth's own form (shared/form) asks it what it asks Collect Earth, and it answers in the browser, in the
// shapes Collect Earth's server answers, from a design that may not be saved yet. What is shown, required or broken
// comes from the preview's evaluation (surveyPreviewView.ts); what it cannot evaluate (an advanced expression) counts as
// shown and passed, and notTried names it. The answers stay in memory: nothing is sent anywhere or stored.

import { formModel, type FormModel } from "../../../src/survey/formModel";
import type { DesignItem, DesignQuestion, DesignTable, SurveyDesign } from "../api";
import { ACTIVELY_SAVED, type Field, type FieldInfo, type LoadResult, itemFields, parseCodes } from "../shared/form/model";
import type { FormServer } from "../shared/form/store";
import { allQuestions, ruleWords, textIn, type Words } from "./surveyDesignView";
import { brokenRules, isRequired, isShown, optionsOf, typesOf, type Answer, type Answers, type Place } from "./surveyPreviewView";

/** The invented plot of the preview: its id is its key's value, as a plot id is in Collect Earth */
export const PREVIEW_PLOT = "preview";

// The balloon's prefixes (formModel.ts PREFIX), the ranges' before the numbers' that they start like
const PARAMETER = /^(integer_range_|real_range_|code_|boolean_|coord_|date_|time_|integer_|real_|text_)(.+)$/;
const ENTITY = /^collect_entity_([^.[]+)(?:\[([^\]]*)\])?\.(.+)$/;

/** The question a parameter of the form names, and where it is read from */
interface Target { q: DesignQuestion; place: Place }

/**
 * The design's attribute or table a name of the form stands for (a field's parameter name, or "collect_entity_<table>":
 * see LabelExtra), with where an attribute is read from; null for what the design does not have
 */
export function nodesByParameter(design: SurveyDesign): (name: string) => { item: DesignItem; place: Place } | null {
  const tables = new Map(design.pages.flatMap((p) => p.items).filter((i): i is DesignTable => i.kind === "table").map((t) => [t.name, t]));
  const columns = new Set([...tables.values()].flatMap((t) => t.columns));
  const plot = new Map(allQuestions(design).filter((q) => !columns.has(q)).map((q) => [q.name, q]));
  return (name) => {
    const table = tables.get(/^collect_entity_([^.[]+)$/.exec(name)?.[1] ?? "");
    if (table) return { item: table, place: {} };
    const entity = ENTITY.exec(name);
    if (entity) {
      const table = tables.get(entity[1]);
      const column = PARAMETER.exec(entity[3])?.[2];
      const q = table?.columns.find((c) => c.name === column);
      return table && q ? { item: q, place: { table, row: entity[2] ?? "" } } : null;
    }
    const q = plot.get(PARAMETER.exec(name.replace(/^collect_/, ""))?.[2] ?? "");
    return q ? { item: q, place: {} } : null;
  };
}

/** A calculated value the builder can say: its first formula a value, always */
function constantOf(q: DesignQuestion): string | null {
  const first = q.formulas?.[0];
  return first && first.value !== null && first.expression === null && !first.when ? first.value : null;
}

const advanced = (c: { kind: string } | null | undefined) => c?.kind === "advanced";

/** What the preview does not evaluate: a hand-written condition, check or formula (it counts as shown and passed) */
function untried(item: DesignItem): boolean {
  if (advanced(item.shownWhen)) return true;
  if (item.kind === "table") return false;
  if (item.required !== "always" && item.required !== "never" && advanced(item.required.when)) return true;
  if (item.formulas && constantOf(item) === null) return true;
  return item.rules.some((r) => r.kind === "advanced" || advanced(r.when)
    || (r.kind === "range" && [r.min, r.max].some((l) => l && "expression" in l.bound)));
}

/** The attributes the form shows and tables whose behaviour the preview does not try, for the note that names them */
export function notTried(design: SurveyDesign): DesignItem[] {
  const tables = design.pages.flatMap((p) => p.items).filter((i): i is DesignTable => i.kind === "table");
  return [...tables, ...allQuestions(design).filter((q) => !q.hidden)].filter(untried);
}

/** The answer of a question as the evaluation holds it, from the value the form sends */
function answerOf(q: DesignQuestion, value: string): Answer {
  if (q.type !== "choice" && q.type !== "choices") return value;
  const codes = parseCodes(value).map((c) => c.code);
  return q.type === "choices" || q.multiple ? codes : (codes[0] ?? "");
}

/**
 * The form's server for `w.design` in `w.language` (the survey's texts; `w.t` words the checks without a message and the
 * required answers the form leaves to the server, as Collect does in the interface's language)
 */
export function previewFormServer(w: Words): FormServer {
  const { design } = w;
  const model: FormModel = formModel(design, w.language, PREVIEW_PLOT);
  const typeOf = typesOf(design);
  const tables = design.pages.flatMap((p) => p.items).filter((i): i is DesignTable => i.kind === "table");
  const plotQuestions = allQuestions(design).filter((q) => !tables.some((t) => t.columns.includes(q)));
  /** The answers given, by parameter name, as the form sent them */
  const values = new Map<string, string>();
  /** The rows added to each multiple entity */
  const counts = new Map<string, number>();
  let saved = false;
  let activelySaved = false;

  const nodeOf = nodesByParameter(design);
  const targetOf = (name: string): Target | null => {
    const node = nodeOf(name);
    return node?.item.kind === "question" ? { q: node.item, place: node.place } : null;
  };

  /** The fields the form has now: those of the multiple entities as many times as rows were added */
  const fields = (): Field[] => model.tabs.flatMap((tab) => tab.items.flatMap((item) =>
    itemFields(item, item.kind === "multiple" ? counts.get(item.entity) ?? 0 : 0)));

  const valueOf = (name: string, q: DesignQuestion): string => constantOf(q) ?? values.get(name) ?? "";

  const answers = (): Answers => {
    const all: Answers = { plot: {}, rows: {} };
    const names = new Set([...values.keys(), ...fields().map((f) => f.name)]);
    for (const name of names) {
      const target = targetOf(name);
      if (!target) continue;
      const answer = answerOf(target.q, valueOf(name, target.q));
      const { table, row } = target.place;
      if (!table) all.plot[target.q.name] = answer;
      else ((all.rows[table.name] ??= {})[row ?? ""] ??= {})[target.q.name] = answer;
    }
    for (const q of plotQuestions) if (!(q.name in all.plot) && constantOf(q) !== null) all.plot[q.name] = constantOf(q)!;
    // A table's row holds its item's code in its key column, as Collect fills it
    for (const table of tables) {
      const key = table.columns.find((c) => c.key && c.list === table.rowsList);
      for (const item of key ? w.lists.get(table.rowsList!)?.items ?? [] : []) ((all.rows[table.name] ??= {})[item.code] ??= {})[key!.name] = item.code;
      // and a row added, its number in the key that numbers the rows
      for (const [row, number] of rowNumbers(table)) ((all.rows[table.name] ??= {})[row] ??= {})[number.name] = row;
    }
    return all;
  };

  /** The rows added to an entity whose key numbers them ("1", "2"...), with that key */
  const rowNumbers = (table: DesignTable): Array<[string, DesignQuestion]> => {
    const number = table.columns.find((c) => c.rowNumber);
    return number ? Array.from({ length: counts.get(table.name) ?? 0 }, (_, i) => [String(i + 1), number]) : [];
  };

  const infos = (): Record<string, FieldInfo> => {
    const given = answers();
    const result: Record<string, FieldInfo> = {};
    const byName = new Map(fields().map((f) => [f.name, f]));
    /** The model's item of the code chosen, under the item chosen in its parent's field */
    const itemId = (field: Field | undefined): number | null => {
      if (!field?.code) return null;
      const code = parseCodes(values.get(field.name))[0]?.code;
      const items = field.code.items.filter((i) => i.code === code);
      if (items.length < 2) return items[0]?.id ?? null;
      const parent = itemId(field.code.parent ? byName.get(field.code.parent) : undefined);
      return items.find((i) => i.parentId === parent)?.id ?? null;
    };
    for (const field of byName.values()) {
      const target = targetOf(field.name);
      if (!target) continue;
      const { q, place } = target;
      const value = valueOf(field.name, q);
      const info: FieldInfo = {
        value,
        visible: (!place.table || isShown(place.table, given, {}, typeOf)) && isShown(q, given, place, typeOf),
        inError: false,
        errorMessage: null,
      };
      if (field.code) {
        const options = optionsOf(q, w.lists.get(q.list ?? "")?.items ?? [], given, place);
        // Collect Earth hides a list with no answer to offer (a sub-list before its parent is answered)
        if (!options.length) info.visible = false;
        info.codeItemId = itemId(field);
        info.possibleCodedItems = options.map((o) => ({ code: o.code, label: textIn(o.label, w.language, design.languages) || o.code }));
      }
      // Collect reports the errors only, those of what is shown (RecordValidationReportGenerator, BalloonInputFieldsUtils)
      if (info.visible && !q.fromPlotFile && !q.formulas) {
        const broken = brokenRules(q, given, place, typeOf).filter((r) => r.flag === "error");
        const message = value.trim() === "" && isRequired(q, given, place, typeOf) ? w.t("survey.preview.required")
          : broken.length ? textIn(broken[0].message, w.language, design.languages) || ruleWords(w, broken[0], q) : null;
        if (message !== null) Object.assign(info, { inError: true, errorMessage: message });
      }
      result[field.name] = info;
    }
    // A row's number is no field of the form, and Collect Earth answers with it all the same: the form counts the rows by it
    for (const table of tables) {
      for (const [row, number] of rowNumbers(table)) {
        result[`collect_entity_${table.name}[${row}].integer_${number.name}`] = { value: row, visible: true, inError: false, errorMessage: null };
      }
    }
    return result;
  };

  const loaded = (extra: Partial<LoadResult> = {}): LoadResult => ({ success: true, activelySaved, inputFieldInfoByParameterName: infos(), ...extra });

  const answer = (body: unknown, status = 200) =>
    Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));

  /** The values a save or an entity request carries (saveBody), by parameter name */
  const read = (body: URLSearchParams) => {
    const sent = new Map<string, string>();
    for (const [key, value] of body) {
      const name = /^values\[(.*)\]$/.exec(key)?.[1];
      if (name !== undefined) sent.set(decodeURIComponent(name), value);
    }
    return sent;
  };

  return {
    fetch(path, init) {
      const url = new URL(path, "http://preview/");
      const body = new URLSearchParams(typeof init?.body === "string" ? init.body : "");
      switch (url.pathname.slice(1)) {
        case "surveyForm": return answer(model);
        case "surveyForm/plot": {
          const keys = (url.searchParams.get("id") ?? "").split(",");
          return answer({ id: url.searchParams.get("id"), values: Object.fromEntries(model.keys.slice(0, keys.length).map((k, i) => [k, keys[i]])) });
        }
        // No record yet: the form makes one with its first save, as in Collect Earth
        case "placemark-info-expanded": return answer(saved ? loaded() : { success: false, message: null });
        case "save-data-expanded": {
          const sent = read(body);
          for (const [name, value] of sent) {
            if (name === ACTIVELY_SAVED) continue;
            if (value === "") values.delete(name);
            else values.set(name, value);
          }
          saved = true;
          const result = loaded({ activelySaved: false });
          // Kept only when nothing is in error, as Collect Earth keeps it (AbstractEarthSurveyService)
          activelySaved = sent.get(ACTIVELY_SAVED) === "true"
            && !Object.values(result.inputFieldInfoByParameterName ?? {}).some((i) => i.visible && i.inError);
          return answer({ ...result, activelySaved });
        }
        case "create-entity": {
          const entity = body.get("entityName") ?? "";
          counts.set(entity, (counts.get(entity) ?? 0) + 1);
          activelySaved = false;
          return answer(loaded());
        }
        case "delete-entity": {
          const entity = body.get("entityName") ?? "";
          const count = counts.get(entity) ?? 0;
          if (count === 0) return answer({ success: false, message: "No entity found to delete" });
          for (const name of [...values.keys()]) if (name.startsWith(`collect_entity_${entity}[${count}].`)) values.delete(name);
          counts.set(entity, count - 1);
          activelySaved = false;
          return answer(loaded({ deletedEntityDefName: entity }));
        }
        // The time spent on a plot, and the cloud's answers (training, earlier period, corrections): none in a preview
        default: return answer({ error: "Not in the preview" }, 404);
      }
    },
    // The form leaves: nothing to keep
    sendBeacon: () => true,
  };
}
