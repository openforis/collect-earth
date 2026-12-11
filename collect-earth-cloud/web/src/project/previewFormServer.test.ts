import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { surveyDesign } from "../../../src/survey/design";
import { formModel } from "../../../src/survey/formModel";
import type { DesignQuestion, SurveyDesign } from "../api";
import { translator } from "../i18n";
import { FormStore } from "../shared/form/store";
import { PREVIEW_PLOT, nodesByParameter, notTried, previewFormServer } from "./previewFormServer";
import { ruleWords, words } from "./surveyDesignView";

const survey = (name: string) =>
  surveyDesign(readFileSync(new URL(`../../../../collect-earth/collect-earth-app/src/test/resources/designer/${name}.idm.xml`, import.meta.url)));
const tables = survey("tables");
const logic = survey("logic");

/** The form's store on the preview's server, loaded: what the form shows once it opens */
async function open(design: SurveyDesign, language = "en") {
  const server = previewFormServer(words(design, language, translator("en")));
  const store = new FormStore(server, PREVIEW_PLOT);
  await store.load();
  return { server, store, info: (name: string) => store.getState().infos[name] };
}

/** An answer given, and the server's answer to it in */
async function answer(store: FormStore, name: string, value: string) {
  store.setValue(name, value);
  await store.flush();
}

beforeEach(() => {
  // The form tells the page around it of its plot only when it is in a frame: here it is the page
  const page: Record<string, unknown> = { location: { origin: "http://localhost" } };
  page.parent = page;
  vi.stubGlobal("window", page);
  vi.stubGlobal("fetch", () => { throw new Error("the preview sends nothing"); });
});

afterEach(() => vi.unstubAllGlobals());

describe("the preview's form server", () => {
  it("serves the design's model in the language previewed, and an invented plot", async () => {
    const { server, store } = await open(tables, "es");
    expect(store.getState().phase).toBe("ready");
    expect(store.getState().model).toEqual(formModel(tables, "es", PREVIEW_PLOT));
    const plot = await (await server.fetch(`surveyForm/plot?id=${PREVIEW_PLOT}`)).json();
    expect(plot).toEqual({ id: PREVIEW_PLOT, values: { [formModel(tables, "en", "").keys[0]]: PREVIEW_PLOT } });
    // The time spent and the cloud's answers have no place in a preview
    expect((await server.fetch(`plot-activity?id=${PREVIEW_PLOT}`, { method: "POST" })).status).toBe(404);
    expect((await server.fetch("api/cloud/plot-periods?plot=preview")).status).toBe(404);
    expect(server.sendBeacon("save-data-expanded", new URLSearchParams())).toBe(true);
  });

  it("shows and requires by the design's conditions, as the answers come", async () => {
    const { store, info } = await open(tables);
    expect(info("collect_text_memo_text_demo")?.visible).toBe(false);
    expect(store.isRequired("collect_code_code_demo")).toBe(true);
    expect(store.isRequired("collect_text_short_text_demo")).toBe(false);
    await answer(store, "collect_boolean_yes_no_demo", "true");
    expect(info("collect_text_memo_text_demo")).toMatchObject({ visible: true, inError: true });
    expect(store.isRequired("collect_text_memo_text_demo")).toBe(true);
    // required only when code_demo is B
    expect(info("collect_date_demo_date")?.inError).toBe(false);
    await answer(store, "collect_code_code_demo", "B");
    expect(info("collect_date_demo_date")?.inError).toBe(true);
  });

  it("says the check an answer fails, in the check's words", async () => {
    const { store, info } = await open(tables);
    await answer(store, "collect_integer_integer_demo", "25");
    const rule = (tables.pages[0].items.find((q) => q.name === "integer_demo") as DesignQuestion).rules[0];
    const expected = rule.message.en || ruleWords(words(tables, "en", translator("en")), rule);
    expect(info("collect_integer_integer_demo")).toMatchObject({ inError: true, errorMessage: expected, value: "25" });
    await answer(store, "collect_integer_integer_demo", "12");
    expect(info("collect_integer_integer_demo")).toMatchObject({ inError: false, errorMessage: null });
  });

  it("offers a sub-list once its parent is answered, and says the item chosen", async () => {
    const { store, info } = await open(tables);
    expect(info("collect_code_subdivision")?.visible).toBe(false);
    await answer(store, "collect_code_land_use", "F");
    const sub = info("collect_code_subdivision")!;
    expect(sub.visible).toBe(true);
    const forest = store.fieldsByName()["collect_code_land_use"].code!.items.find((i) => i.code === "F")!.id;
    expect(info("collect_code_land_use")?.codeItemId).toBe(forest);
    const under = store.fieldsByName()["collect_code_subdivision"].code!.items.filter((i) => i.parentId === forest).map((i) => i.code);
    expect(sub.possibleCodedItems?.map((i) => i.code)).toEqual(under);
  });

  it("works out a table's cells row by row, and the column's total check when its condition holds", async () => {
    const { store, info } = await open(tables);
    const cell = (row: string, column: string) => `collect_entity_cover[${row}].${column}`;
    const [first, second] = store.getState().model!.tabs.flatMap((t) => t.items).flatMap((i) => (i.kind === "table" ? i.rows.map((r) => r.code) : []));
    await answer(store, cell(first, "integer_share"), "70");
    await answer(store, cell(second, "integer_share"), "50");
    expect(info(cell(first, "integer_share"))?.inError).toBe(false);
    // the check is "sum = 100 if kind = 'A'", on the row's own kind
    await answer(store, cell(first, "code_kind"), "A");
    await answer(store, cell(second, "integer_share"), "50");
    expect(info(cell(first, "integer_share"))?.inError).toBe(true);
    await answer(store, cell(second, "integer_share"), "30");
    expect(info(cell(first, "integer_share"))?.inError).toBe(false);
  });

  it("adds and deletes the rows of a multiple entity", async () => {
    const { store, info } = await open(logic);
    expect(info("collect_entity_change[1].integer_change_num")).toBeUndefined();
    await store.addEntity("change");
    // the key numbers the rows, as Collect fills it: never a field of the form, and never in error
    expect(info("collect_entity_change[1].integer_change_num")).toMatchObject({ value: "1", inError: false });
    expect(store.getState().model?.tabs.flatMap((tab) => tab.items).find((i) => i.kind === "multiple")?.fields.map((f) => f.name))
      .not.toContain("collect_entity_change[$index].integer_change_num");
    await answer(store, "collect_entity_change[1].code_lu_change_type", "lu_change");
    expect(info("collect_entity_change[1].code_from_lu")?.visible).toBe(true);
    await store.addEntity("change");
    expect(info("collect_entity_change[2].integer_change_num")?.value).toBe("2");
    await store.deleteEntity("change");
    expect(info("collect_entity_change[2].integer_change_num")).toBeUndefined();
    await store.deleteEntity("change");
    expect(info("collect_entity_change[1].integer_change_num")).toBeUndefined();
  });

  it("submits only with nothing in error", async () => {
    const { store } = await open(tables);
    expect(await store.submit()).toBe(false);
    for (const [name, value] of [["collect_code_code_demo", "A"], ["collect_boolean_yes_no_demo", "false"], ["collect_integer_integer_demo", "10"]]) {
      await answer(store, name, value);
    }
    const left = store.getState().submitErrors?.filter((e) => store.getState().infos[e.field.name]?.inError) ?? [];
    for (const e of left) await answer(store, e.field.name, e.field.code?.items[0].code ?? "1");
    expect(await store.submit()).toBe(true);
    expect(store.getState().submitted).toBe(true);
  });

  it("finds the attribute or table a name of the form stands for, for the pencil that opens it", () => {
    const node = nodesByParameter(logic);
    expect(node("collect_code_lu_t2")?.item.name).toBe("lu_t2");
    expect(node("collect_entity_change")?.item).toMatchObject({ kind: "table", name: "change" });
    expect(node("collect_entity_change[2].code_from_lu")).toMatchObject({ item: { name: "from_lu" }, place: { row: "2" } });
    expect(node("collect_entity_land_use[F].integer_percentage")?.item.name).toBe("percentage");
    expect(node("collect_text_nothing_of_the_kind")).toBeNull();
  });

  it("gives a calculated value the builder says, and names what it does not try", async () => {
    const constant: DesignQuestion = { ...(tables.pages[0].items[0] as DesignQuestion), formulas: [{ value: "fixed", expression: null, when: null, whenRows: null, sameAs: null }] };
    const design: SurveyDesign = { ...tables, pages: [{ ...tables.pages[0], items: [constant, ...tables.pages[0].items.slice(1)] }, ...tables.pages.slice(1)] };
    const { info } = await open(design);
    expect(info(`collect_text_${constant.name}`)?.value).toBe("fixed");
    // hand-written expressions are evaluated as Collect does: nothing of this survey is left untried
    expect(notTried(logic).map((i) => i.name)).toEqual([]);
    expect(notTried(design).map((i) => i.name)).not.toContain(constant.name);
    // but for what the preview does not know (a lookup in the server's tables, a check of Collect's other kinds)
    const lookup: DesignQuestion = { ...constant, name: "looked_up", formulas: [{ value: null, expression: "idm:lookup('sampling_design', 'region', 'plot', id)", when: null, whenRows: null, sameAs: null }], hidden: false };
    const compared: DesignQuestion = { ...constant, name: "compared", formulas: null, rules: [{ kind: "advanced", text: "compare lt=10", expression: false, flag: "error", message: {}, when: null }] };
    const unknown: SurveyDesign = { ...tables, pages: [{ ...tables.pages[0], items: [lookup, compared, ...tables.pages[0].items] }, ...tables.pages.slice(1)] };
    expect(notTried(unknown).map((i) => i.name)).toEqual(["looked_up", "compared"]);
  });

  it("works out hand-written expressions as Collect does, in the rows added too", async () => {
    const { store, info } = await open(logic);
    await answer(store, "collect_code_lu_t2", "F");
    await answer(store, "collect_code_sub_t2", "Forest_type1");
    await store.addEntity("change");
    const row = (n: number, name: string) => info(`collect_entity_change[${n}].${name}`);
    // calculated from the plot: the land use and subdivision of the recent year, and their words
    expect(row(1, "code_to_lu")?.value).toBe("F");
    expect(row(1, "code_to_sub")?.value).toBe("Forest_type1");
    expect(row(1, "code_previous_label")?.value).toBe("Forest: type I");
    // a comparison with no answer is false in Collect, "is not" too: nothing of a land use change is asked yet
    expect(row(1, "code_from_lu")?.visible).toBe(false);
    expect(row(1, "code_how_long_was_non_forest_before")?.visible).toBe(false);
    await answer(store, "collect_entity_change[1].code_lu_change_type", "lu_change");
    await answer(store, "collect_entity_change[1].code_from_lu", "C");
    // the sub-list hangs under a calculated land use, which the form never shows: its items are offered all the same
    expect(row(1, "code_from_lu_actual")?.value).toBe("C");
    expect(row(1, "code_from_sub")).toMatchObject({ visible: true, possibleCodedItems: [{ code: "Annual_crop" }, { code: "Perennial_crop" }] });
    await answer(store, "collect_entity_change[1].code_from_sub", "Annual_crop");
    // the next change starts from what the one before changed from, and a check between the two rows holds it
    await store.addEntity("change");
    expect(row(2, "code_previous_label")?.value).toBe("Cropland: Annual Crop");
    await answer(store, "collect_entity_change[1].code_change_yr", "2015");
    await answer(store, "collect_entity_change[2].code_change_yr", "2020");
    expect(row(2, "code_change_yr")).toMatchObject({ inError: true, errorMessage: expect.stringMatching(/less than the year of the\s+previous one/) });
    // the same subdivision as the recent year's is refused
    await answer(store, "collect_entity_change[2].code_lu_change_type", "lu_change");
    await answer(store, "collect_entity_change[2].code_from_lu", "C");
    await answer(store, "collect_entity_change[2].code_from_sub", "Annual_crop");
    expect(row(2, "code_from_sub")?.inError).toBe(true);
    // the first change answered otherwise: the second follows, and what hung under the old answer is emptied
    await answer(store, "collect_entity_change[1].code_from_lu", "G");
    expect(row(1, "code_from_sub")?.value).toBe("");
    expect(row(2, "code_to_lu")?.value).toBe("G");
  });
});
