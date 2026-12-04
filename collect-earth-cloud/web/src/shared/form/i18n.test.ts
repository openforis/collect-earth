import { describe, expect, it } from "vitest";
import { CATALOGUES, translator, type MessageKey } from "./i18n";

const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join(",");

describe("the form's translations", () => {
  it("every language keeps the English placeholders", () => {
    for (const [language, catalogue] of Object.entries(CATALOGUES)) {
      for (const [key, english] of Object.entries(CATALOGUES.en)) {
        expect(placeholders(catalogue[key as MessageKey]), `${language} ${key}`).toBe(placeholders(english));
      }
    }
  });
  it("fills placeholders and falls back to English for other languages", () => {
    expect(translator("es")("entry.failed", { error: "x" })).toBe(translator("es")("entry.failed").replace("{error}", "x"));
    expect(translator("de")("entry.submit")).toBe(CATALOGUES.en["entry.submit"]);
  });
});
