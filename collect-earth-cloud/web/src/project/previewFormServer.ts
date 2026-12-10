// The server of the form in the survey designer's preview (docs/plans/2026-12-04-same-form-in-preview-design.md, stage
// 3): Collect Earth's own form (shared/form) asks it what it asks Collect Earth, and it answers in the browser, in the
// shapes Collect Earth's server answers, from a design that may not be saved yet. What is shown, required or broken
// comes from the record settled as Collect settles it (previewRecord.ts): relevance, calculated values, defaults and
// checks, the hand-written ones evaluated as Collect does. What it cannot evaluate (an expression using what it does not
// know) counts as shown and passed, and notTried names it. The answers stay in memory: nothing is sent or stored.

import { formModel, type FormModel } from "../../../src/survey/formModel";
import { canEvaluate } from "../../../src/survey/evaluate";
import type { DesignCondition, DesignItem, DesignListItem, DesignTable, Formula, SurveyDesign } from "../api";
import { ACTIVELY_SAVED, type Field, type FieldInfo, type LoadResult, itemFields, parseCodes } from "../shared/form/model";
import type { FormServer } from "../shared/form/store";
import { allQuestions, ruleWords, textIn, type Words } from "./surveyDesignView";
import { newRecordState, settleRecord } from "./previewRecord";
import { brokenRules, isRequired, optionsOf, typesOf, type Place } from "./surveyPreviewView";

/** The invented plot of the preview: its id is its key's value, as a plot id is in Collect Earth */
export const PREVIEW_PLOT = "preview";

// The balloon's prefixes (formModel.ts PREFIX), the ranges' before the numbers' that they start like
const PARAMETER = /^(integer_range_|real_range_|code_|boolean_|coord_|date_|time_|integer_|real_|text_)(.+)$/;
const ENTITY = /^collect_entity_([^.[]+)(?:\[([^\]]*)\])?\.(.+)$/;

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

/** A hand-written condition the preview cannot evaluate (a function or a path it does not know) */
const unknown = (c: DesignCondition | null | undefined) => c?.kind === "advanced" && !canEvaluate(c.text);
const unknownFormulas = (formulas: Formula[] | null | undefined) =>
  (formulas ?? []).some((f) => (f.when !== null && f.when.trim() !== "" && !canEvaluate(f.when)) || ((f.value === null || f.value.trim() === "") && f.expression !== null && !canEvaluate(f.expression)));

/**
 * What the preview does not evaluate: a condition, check or formula that uses what it does not know (a lookup in the
 * server's tables, dates, geometry), or one of Collect's other checks written out. It counts as shown and passed.
 */
function untried(item: DesignItem): boolean {
  if (unknown(item.shownWhen)) return true;
  if (item.kind === "table") return false;
  if (item.required !== "always" && item.required !== "never" && unknown(item.required.when)) return true;
  if (unknownFormulas(item.formulas) || unknownFormulas(item.defaults)) return true;
  return item.rules.some((r) => (r.kind === "advanced" && !(r.expression && canEvaluate(r.text))) || unknown(r.when)
    || (r.kind === "range" && [r.min, r.max].some((l) => l && "expression" in l.bound && !canEvaluate(l.bound.expression))));
}

/** The attributes the form shows and tables whose behaviour the preview does not try, for the note that names them */
export function notTried(design: SurveyDesign): DesignItem[] {
  const tables = design.pages.flatMap((p) => p.items).filter((i): i is DesignTable => i.kind === "table");
  return [...tables, ...allQuestions(design).filter((q) => !q.hidden)].filter(untried);
}

/**
 * The form's server for `w.design` in `w.language` (the survey's texts; `w.t` words the checks without a message and the
 * required answers the form leaves to the server, as Collect does in the interface's language)
 */
export function previewFormServer(w: Words): FormServer {
  const { design } = w;
  const model: FormModel = formModel(design, w.language, PREVIEW_PLOT);
  const typeOf = typesOf(design);
  /** The answers typed, the values the defaults gave and the rows added: the record settles from them at each request */
  const state = newRecordState();
  const { values, counts } = state;
  let saved = false;
  let activelySaved = false;
  const nodeOf = nodesByParameter(design);

  /** The fields the form has now: those of the multiple entities as many times as rows were added */
  const fields = (): Field[] => model.tabs.flatMap((tab) => tab.items.flatMap((item) =>
    itemFields(item, item.kind === "multiple" ? counts.get(item.entity) ?? 0 : 0)));

  /** The list item a code names, at any level: its id is how the form finds a sub-list's items */
  const itemOf = (list: string | null, code: string): DesignListItem | undefined => {
    const find = (items: readonly DesignListItem[]): DesignListItem | undefined => {
      for (const i of items) {
        if (i.code === code) return i;
        const inner = find(i.items);
        if (inner) return inner;
      }
      return undefined;
    };
    return find(w.lists.get(list ?? "")?.items ?? []);
  };

  /**
   * What Collect Earth answers with: every attribute of the record, the hidden and calculated ones too (the form reads
   * a sub-list's parent from them, and counts an entity's rows by their names), as the record is once settled
   */
  const infos = (): Record<string, FieldInfo> => {
    const record = settleRecord(design, w.lists, state, typeOf);
    const given = record.answers;
    const result: Record<string, FieldInfo> = {};
    const byName = new Map(fields().map((f) => [f.name, f]));
    /** The model's item of the code chosen, under the item chosen in its parent's field */
    const itemId = (field: Field | undefined): number | null => {
      if (!field?.code) return null;
      const code = parseCodes(record.value(field.name))[0]?.code;
      const items = field.code.items.filter((i) => i.code === code);
      if (items.length < 2) return items[0]?.id ?? null;
      const parent = itemId(field.code.parent ? byName.get(field.code.parent) : undefined);
      return items.find((i) => i.parentId === parent)?.id ?? null;
    };
    for (const { q, place, name } of record.instances) {
      const field = byName.get(name);
      const value = record.value(name);
      const info: FieldInfo = { value, visible: record.shown(q, place), inError: false, errorMessage: null };
      if (!field) {
        // not a field of the form: its value, and for a code its item (a calculated parent of a sub-list)
        if ((q.type === "choice" || q.type === "choices") && value !== "") info.codeItemId = itemOf(q.list, parseCodes(value)[0]?.code ?? "")?.id ?? null;
        result[name] = info;
        continue;
      }
      if (field.code) {
        const options = optionsOf(q, w.lists.get(q.list ?? "")?.items ?? [], given, place);
        // Collect Earth hides a list with no answer to offer (a sub-list before its parent is answered)
        if (!options.length) info.visible = false;
        info.codeItemId = itemId(field);
        info.possibleCodedItems = options.map((o) => ({ code: o.code, label: textIn(o.label, w.language, design.languages) || o.code }));
      }
      // Collect reports the errors only, those of what is shown (RecordValidationReportGenerator, BalloonInputFieldsUtils)
      if (info.visible && !q.fromPlotFile && !q.formulas) {
        const broken = brokenRules(q, given, place, typeOf, record.expressions).filter((r) => r.flag === "error");
        const message = value.trim() === "" && isRequired(q, given, place, typeOf, record.expressions) ? w.t("survey.preview.required")
          : broken.length ? textIn(broken[0].message, w.language, design.languages) || ruleWords(w, broken[0], q) : null;
        if (message !== null) Object.assign(info, { inError: true, errorMessage: message });
      }
      result[name] = info;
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
          // Collect Earth applies a save's answers one after the other, the record settling after each: an answer
          // before the sub-list answers under it, which a changed parent empties
          const changes = [...sent].filter(([name, value]) => name !== ACTIVELY_SAVED && (values.get(name) ?? state.defaulted.get(name) ?? "") !== value);
          const underAnother = (name: string) => {
            const node = nodeOf(name);
            return node?.item.kind === "question" && node.item.parentQuestion !== null ? 1 : 0;
          };
          changes.sort((a, b) => underAnother(a[0]) - underAnother(b[0]));
          for (const [name, value] of changes) {
            if (value === "") {
              // emptied: the default it may have had goes too (Collect looks again at what depends on it, not at itself)
              values.delete(name);
              state.defaulted.delete(name);
            } else values.set(name, value);
            settleRecord(design, w.lists, state, typeOf, new Set([name]));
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
          for (const kept of [values, state.defaulted]) {
            for (const name of [...kept.keys()]) if (name.startsWith(`collect_entity_${entity}[${count}].`)) kept.delete(name);
          }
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
