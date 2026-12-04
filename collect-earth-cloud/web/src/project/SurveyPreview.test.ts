import { describe, expect, it } from "vitest";
import { formTheme } from "../shared/form/formTheme";
import { previewTheme } from "./SurveyPreview";

const sheets = (theme: object) => JSON.stringify((theme as { generateStyleSheets(): object[] }).generateStyleSheets());

describe("the preview's theme", () => {
  it("is the form's, its CSS variables apart from the page's and without its colour scheme", () => {
    expect(sheets(formTheme)).toContain('"--mui-palette-balloon-panel":"#eeeeee"');
    expect(sheets(formTheme)).toContain('"colorScheme":"dark"');
    const preview = sheets(previewTheme);
    expect(preview).toContain('"--ce-form-palette-balloon-panel":"#eeeeee"');
    expect(preview).not.toContain("--mui-");
    expect(preview).not.toContain("colorScheme");
    expect(previewTheme.palette.balloon).toEqual(formTheme.palette.balloon);
  });
});
