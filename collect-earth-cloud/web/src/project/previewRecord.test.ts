import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { surveyDesign } from "../../../src/survey/design";
import { translator } from "../i18n";
import type { FieldInfo, FormModel } from "../shared/form/model";
import { notTried, previewFormServer } from "./previewFormServer";
import { words } from "./surveyDesignView";

// The preview's record settles as the real Collect Earth's: designer/form-answers/multipurpose.json holds what Collect
// Earth 2.0 answered to each step on the Multipurpose template (scripts/record-form-answers.mts wrote it, from a
// running Collect Earth): the plot's land use, changes added, answered, switched and taken off again, whose logic reads
// the plot and the change before (to_lu, to_sub, the sub-lists under a calculated land use, the checks between rows).

const template = readFileSync(new URL("../../../templates/collect_earth_multipurpose.idm.xml", import.meta.url));
interface Step {
  say: string;
  op: "save" | "add" | "delete";
  values?: Record<string, string>;
  entity?: string;
  infos: Record<string, { value: string; visible: boolean; inError: boolean }>;
}
const steps: Step[] = JSON.parse(readFileSync(
  new URL("../../../../collect-earth/collect-earth-app/src/test/resources/designer/form-answers/multipurpose.json", import.meta.url), "utf8"));
const PATHS = { save: "save-data-expanded", add: "create-entity", delete: "delete-entity" };

/**
 * The one answer the preview gives otherwise. "Temporary land use" takes its default from a value that stops being
 * relevant in the same step (the change becomes a land use change again): Collect reads it before it is emptied, by
 * the order it happens to visit the attributes in (and "From land use", with the same default, after). The preview
 * reads the settled values for both.
 */
const VISITING_ORDER = /^collect_entity_change\[1\]\.boolean_temporary_lu$/;
/** Calculated from the plot file's elevation, which the preview's invented plot has not */
const FROM_PLOT_FILE = /^collect_code_calculated_elevation_range$/;

describe("the preview's record against the real Collect Earth", () => {
  const design = surveyDesign(template);
  const server = previewFormServer(words(design, "en", translator("en")));

  it("evaluates every expression of the template", () => {
    expect(notTried(design).map((i) => i.name)).toEqual([]);
  });

  it("answers each step of the scenario as Collect Earth did", async () => {
    const model = await (await server.fetch("surveyForm")).json() as FormModel;
    const fields = new Set<string>();
    for (const tab of model.tabs) {
      for (const item of tab.items) {
        if (item.kind === "field") fields.add(item.name);
        if (item.kind === "group" || item.kind === "multiple") item.fields.forEach((f) => fields.add(f.name));
        if (item.kind === "table") item.rows.forEach((r) => r.fields.forEach((f) => fields.add(f.name)));
      }
    }
    const isField = (name: string) => fields.has(name) || fields.has(name.replace(/\[\d+\]/, "[$index]"));
    let compared = 0;
    for (const step of steps) {
      const body = new URLSearchParams({ placemarkId: "preview", currentStep: "0", partialUpdate: "true" });
      for (const [k, v] of Object.entries(step.values ?? {})) body.append(`values[${encodeURIComponent(k)}]`, v);
      if (step.entity) body.append("entityName", step.entity);
      const answer = await (await server.fetch(PATHS[step.op], { method: "POST", body: body.toString() })).json() as { inputFieldInfoByParameterName: Record<string, FieldInfo> };
      const differences: string[] = [];
      for (const [name, real] of Object.entries(step.infos)) {
        const ours = answer.inputFieldInfoByParameterName[name];
        if (!ours || VISITING_ORDER.test(name) || FROM_PLOT_FILE.test(name)) continue;
        compared++;
        if ((ours.value ?? "") !== real.value) differences.push(`${name}: ${JSON.stringify(real.value)} in Collect Earth, ${JSON.stringify(ours.value ?? "")} here`);
        // what is shown and in error is the form's fields' to say: a hidden attribute has neither
        if (!isField(name)) continue;
        if (!!ours.visible !== real.visible) differences.push(`${name}: ${real.visible ? "shown" : "not shown"} in Collect Earth`);
        else if (real.visible && !!ours.inError !== real.inError) differences.push(`${name}: ${real.inError ? "in error" : "no error"} in Collect Earth`);
      }
      expect(differences, step.say).toEqual([]);
      // the rows the form draws: counted by the names answered
      if (step.entity) {
        const rows = new Set(Object.keys(step.infos).map((n) => /^collect_entity_change\[(\d+)\]/.exec(n)?.[1]).filter(Boolean));
        const ours = new Set(Object.keys(answer.inputFieldInfoByParameterName).map((n) => /^collect_entity_change\[(\d+)\]/.exec(n)?.[1]).filter(Boolean));
        expect([...ours].sort(), step.say).toEqual([...rows].sort());
      }
    }
    expect(compared).toBeGreaterThan(1500);
  });
});
