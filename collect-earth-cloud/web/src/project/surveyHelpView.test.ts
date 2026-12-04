import { describe, expect, it } from "vitest";
import type { DesignListItem } from "../api";
import { itemDescriptionOps, itemsWithoutDescription, suggestedItemOps } from "./surveyHelpView";

const item = (code: string, help: Record<string, string>, items: DesignListItem[] = []): DesignListItem => ({ code, label: { en: code }, help, items, usedBy: [] });

describe("the assistant's items and descriptions as the designer's changes", () => {
  it("adds each item ticked, its description after it, under an item when asked", () => {
    expect(suggestedItemOps("land_use", [{ code: "FL", label: "Forest land", description: "Trees." }, { code: "CL", label: "Cropland" }], "es", "F")).toEqual([
      { op: "addItem", list: "land_use", item: { code: "FL", label: { es: "Forest land" } }, under: "F" },
      { op: "setText", target: { kind: "item", list: "land_use", code: "FL" }, part: "help", language: "es", text: "Trees." },
      { op: "addItem", list: "land_use", item: { code: "CL", label: { es: "Cropland" } }, under: "F" },
    ]);
    expect(suggestedItemOps("l", [{ code: "A", label: "A" }], "en")[0]).not.toHaveProperty("under");
  });

  it("keeps the descriptions not emptied, trimmed", () => {
    expect(itemDescriptionOps("l", { A: " Trees. ", B: "  " }, "fr")).toEqual([{ op: "setText", target: { kind: "item", list: "l", code: "A" }, part: "help", language: "fr", text: "Trees." }]);
  });

  it("finds the items with no description in the language, at every level", () => {
    const items = [item("A", { en: "x" }, [item("A1", { es: "y" })]), item("B", { en: " " })];
    expect(itemsWithoutDescription(items, "en").map((i) => i.code)).toEqual(["A1", "B"]);
  });
});
