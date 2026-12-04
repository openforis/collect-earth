// What the page around the form may add to it (the designer's preview): nothing changes when it adds nothing, as in
// Collect Earth.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTheme } from "@mui/material/styles";
import { describe, expect, it } from "vitest";
import { FieldView, type FieldProps, LabelExtraContext } from "./fields";
import { formTheme, formThemeOptions } from "./formTheme";

const field: FieldProps["field"] = { kind: "field", name: "collect_code_land_use", type: "code", label: "Land use",
  code: { layout: "buttons", items: [{ id: 1, code: "F", label: "Forest" }] } };
const props: FieldProps = { field, value: "", info: undefined, items: field.code!.items, onChange: () => {} };
const page = (extra: ((name: string) => ReactNode) | null | undefined, more: Partial<FieldProps> = {}) => {
  const view = createElement(FieldView, { ...props, ...more });
  return renderToStaticMarkup(extra === undefined ? view : createElement(LabelExtraContext.Provider, { value: extra }, view));
};

describe("what the page adds beside a label", () => {
  it("changes nothing when it adds nothing", () => {
    expect(page(null)).toBe(page(undefined));
    expect(page(null, { field: { ...field, readOnly: true } })).toBe(page(undefined, { field: { ...field, readOnly: true } }));
  });

  it("is told the field's name and shown beside its label, a read-only one's too", () => {
    const pencil = (name: string) => createElement("button", { "data-pencil": name });
    expect(page(pencil)).toContain('<button data-pencil="collect_code_land_use"></button>');
    expect(page(pencil, { field: { ...field, readOnly: true } })).toContain('data-pencil="collect_code_land_use"');
    // a table's cell has no label: its column's header has the pencil
    expect(page(pencil, { dense: true })).not.toContain("data-pencil");
  });

  it("the form's theme is made of the options the preview makes its own of", () => {
    expect(createTheme(formThemeOptions).palette.balloon).toEqual(formTheme.palette.balloon);
    expect(createTheme(formThemeOptions).vars?.palette.balloon).toEqual(formTheme.vars?.palette.balloon);
  });
});
