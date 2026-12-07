// What the questions say to the eye and to a screen reader, as first drawn (no DOM here: the markup of a render).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FieldView, type FieldProps } from "./fields";
import type { Field } from "./model";

const page = (field: Field, more: Partial<FieldProps> = {}) =>
  renderToStaticMarkup(createElement(FieldView, { field, value: "", info: undefined, items: field.code?.items ?? [], onChange: () => {}, ...more }));

describe("a box with no number in it", () => {
  const trees: Field = { kind: "field", name: "collect_integer_trees", type: "integer", label: "Trees" };
  const point: Field = { kind: "field", name: "collect_coord_point", type: "coordinate", label: "Point" };

  // While it is typed in, the message waits until the box is left (blur or Enter): "-" is no number yet
  it("says so once it is left (as when it is drawn again, another step shown)", () => {
    const html = page(trees, { draftText: "-" });
    expect(html).toContain('data-testid="entry-number-invalid"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="collect_integer_trees-helper-text"');
  });

  it("a coordinate of one number says so once both boxes are left", () => {
    const html = page(point, { draftText: "5\n" });
    expect(html).toContain('id="collect_coord_point-helper-text"');
  });

  it("says nothing of a number", () => {
    const html = page(trees, { value: "12" });
    expect(html).not.toContain("entry-number-invalid");
    expect(html).not.toContain("aria-invalid");
  });
});
