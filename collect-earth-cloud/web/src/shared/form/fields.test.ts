// What the questions say to the eye and to a screen reader, as first drawn (no DOM here: the markup of a render).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FieldView, type FieldProps, VISUALLY_HIDDEN, errorAnnouncement } from "./fields";
import { translator } from "./i18n";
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

describe("the description of a question", () => {
  const height: Field = { kind: "field", name: "collect_real_height", type: "real", label: "Height", description: "Of the tallest tree" };
  const use: Field = { kind: "field", name: "collect_code_use", type: "code", label: "Use", description: "As seen in 2020",
    code: { layout: "buttons", items: [{ id: 1, code: "F", label: "Forest" }] } };

  it("describes its control, for a screen reader, which the info icon (hidden from it) does not", () => {
    const html = page(height);
    expect(html).toContain('id="collect_real_height-description"');
    expect(html).toContain(">Of the tallest tree</span>");
    expect(html).toMatch(/<input[^>]*aria-describedby="collect_real_height-description"/);
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"[^>]*data-testid="InfoOutlinedIcon"/);
  });

  it("describes a choice, after its error, and a table's cell", () => {
    expect(page(use, { info: { inError: true, errorMessage: "Wrong" } }))
      .toMatch(/role="radiogroup"[^>]*aria-describedby="collect_code_use-error collect_code_use-description"/);
    expect(page(height, { dense: true })).toMatch(/<input[^>]*aria-describedby="collect_real_height-description"/);
  });

  it("is not there when the question has none", () => {
    expect(page({ ...height, description: undefined })).not.toContain("-description");
  });
});

describe("the definition of the answer chosen", () => {
  const items = [
    { id: 1, code: "F", label: "Forest", description: "Trees over  10%\n\t of the land" },
    { id: 2, code: "C", label: "Cropland", description: "Cropland." },
    { id: 3, code: "O", label: "Other" },
  ];
  const use: Field = { kind: "field", name: "collect_code_use", type: "code", label: "Use", code: { layout: "buttons", items } };

  it("shows under the question, for the answer chosen only", () => {
    expect(page(use, { value: "F" })).toMatch(/data-testid="entry-definition"[^>]*>.*Trees over 10% of the land</);
    expect(page(use)).not.toContain("entry-definition");
  });

  it("is not there for an answer without one, or with only its label again", () => {
    expect(page(use, { value: "C" })).not.toContain("entry-definition");
    expect(page(use, { value: "O" })).not.toContain("entry-definition");
  });

  it("comes after its label where several answers are chosen, and not in a table", () => {
    expect(page({ ...use, multiple: true }, { value: "F===O" })).toMatch(/>Forest: <\/span>Trees over 10% of the land</);
    expect(page(use, { value: "F", dense: true })).not.toContain("entry-definition");
  });

  it("describes a list, whose answer does not say it", () => {
    const list: Field = { ...use, code: { layout: "dropdown", items: [...items, ...Array.from({ length: 30 }, (_, i) => ({ id: 10 + i, code: `x${i}`, label: `X${i}` }))] } };
    expect(page(list, { value: "F" })).toMatch(/aria-describedby="[^"]*collect_code_use-definition"/);
    expect(page(use, { value: "F" })).not.toMatch(/aria-describedby="[^"]*-definition"/);
  });
});

describe("a choice says whether it is required or in error", () => {
  const trees: Field = { kind: "field", name: "collect_boolean_trees", type: "boolean", label: "Trees" };
  const uses: Field = { kind: "field", name: "collect_code_uses", type: "code", label: "Uses", multiple: true,
    code: { layout: "buttons", items: [{ id: 1, code: "F", label: "Forest" }, { id: 2, code: "C", label: "Cropland" }] } };
  const inError = { info: { inError: true, errorMessage: "Wrong" }, required: true };

  it("Yes and No: a radio group of two radios, the one chosen checked", () => {
    const html = page(trees, { value: "true", ...inError });
    expect(html).toMatch(/role="radiogroup"[^>]*aria-describedby="collect_boolean_trees-error"[^>]*aria-required="true"[^>]*aria-invalid="true"/);
    expect(html.match(/role="radio"/g)).toHaveLength(2);
    expect(html).toContain('value="true" role="radio" aria-checked="true"');
    expect(html).toContain('value="false" role="radio" aria-checked="false"');
    expect(html).not.toContain("aria-pressed");
  });

  it("several answers: each check box is in error and described by it", () => {
    const html = page(uses, inError);
    const boxes = html.match(/<div[^>]*role="checkbox"[^>]*>/g) ?? [];
    expect(boxes).toHaveLength(2);
    for (const box of boxes) {
      expect(box).toContain('aria-invalid="true"');
      expect(box).toContain('aria-describedby="collect_code_uses-error"');
    }
    expect(page(uses).match(/role="checkbox"[^>]*aria-invalid/g)).toBeNull();
  });

  it("its label is no <label> of a button (a click on it would answer Yes): the group is named", () => {
    expect(page(trees)).not.toContain("<label");
    expect(page(uses)).not.toContain("<label");
    expect(page({ kind: "field", name: "collect_text_note", type: "text", label: "Note" })).toMatch(/<label[^>]*for="collect_text_note"/);
  });
});

describe("the error of a question just answered, said to a screen reader", () => {
  const t = translator("en");
  const height: Field = { kind: "field", name: "collect_real_height", type: "real", label: "Height" };
  it("names the question and says its error", () => {
    expect(errorAnnouncement(t, height, "120", { inError: true, errorMessage: "Enter a number under 100" })).toBe("Height: Enter a number under 100");
  });
  it("says nothing when it is not in error, or has nothing to say", () => {
    expect(errorAnnouncement(t, height, "12", { inError: false })).toBeNull();
    expect(errorAnnouncement(t, height, "12", undefined)).toBeNull();
    expect(errorAnnouncement(t, height, "12", { inError: true, errorMessage: "" })).toBeNull();
  });
});

describe("a text for screen readers only", () => {
  // MUI reads a width or height of 1 as 100%: each hidden text was as wide and tall as the form, which then scrolled both ways
  it("is one pixel, not the whole width and height of the form", () => {
    expect(VISUALLY_HIDDEN.width).toBe("1px");
    expect(VISUALLY_HIDDEN.height).toBe("1px");
  });
});
