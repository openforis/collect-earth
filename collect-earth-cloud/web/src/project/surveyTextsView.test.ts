import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { surveyDesign } from "../../../src/survey/design";
import type { DesignQuestion } from "../api";
import { translator } from "../i18n";
import { decodeTexts, importTexts, missingTexts, parseCsv, textRows, textsCsv, translationBatches } from "./surveyTextsView";

const basic = surveyDesign(readFileSync(new URL("../../../templates/collect_earth.idm.xml", import.meta.url)));

describe("the survey's texts as a spreadsheet", () => {
  it("lists every text people read, a column per language", () => {
    const rows = textRows(basic);
    expect(rows[0]).toMatchObject({ key: "title:label", target: { kind: "title" } });
    expect(rows.map((r) => r.key)).toEqual(expect.arrayContaining(["page:plot_tab:label", "list:demo_codelist:label", "item:demo_codelist:A:label"]));
    // Not the hidden fields, nor the calculated values
    expect(rows.some((r) => r.what.includes("operator") || r.what.includes("calculated_"))).toBe(false);
    const csv = textsCsv(basic);
    expect(csv.split("\r\n")[0]).toBe("key,what,en,es,fr,pt,rule");
    expect(parseCsv(csv).length).toBe(rows.length + 1);
  });

  it("reads back what a spreadsheet changed, in a language added or not, a cell with quotes and lines", () => {
    const csv = [
      "key;what;en;es;sw",
      'title:label;Survey title;Forest survey;;"Utafiti wa ""misitu"""',
      "page:plot_tab:label;Page;First tab with questions CHANGE!;Primera;",
      "item:demo_codelist:A:label;Answer;'-A minus;;",
      'gone:1:label;Removed;x;;',
      "",
    ].join("\r\n");
    const result = importTexts(basic, `﻿${csv}`);
    expect(result.newLanguages).toEqual(["sw"]);
    expect(result.unknown).toBe(1);
    expect(result.changes.map((c) => [c.target.kind, c.language, c.text])).toEqual([
      ["title", "en", "Forest survey"],
      ["title", "sw", 'Utafiti wa "misitu"'],
      ["page", "es", "Primera"],
      ["item", "en", "-A minus"],
    ]);
    // An empty cell, or the same text, changes nothing
    expect(importTexts(basic, textsCsv(basic)).changes).toEqual([]);
    expect(importTexts(basic, "not,a,texts,file\r\n1,2,3,4").changes).toEqual([]);
  });

  it("reads quoted cells with line breaks", () => {
    expect(parseCsv('a,b\r\n"one\nline",2\r\n')).toEqual([["a", "b"], ["one\nline", "2"]]);
  });
});

describe("the texts' spreadsheet in the dashboard's language", () => {
  it("says what each text is in it, and is read back by its keys alone", () => {
    const csv = textsCsv(basic, translator("es"));
    expect(csv.split("\r\n")[0]).toBe("key,qué es,en,es,fr,pt,rule");
    expect(textRows(basic, translator("es"))[0].what).toBe("Título de la encuesta");
    expect(importTexts(basic, csv).changes).toEqual([]);
    const changed = csv.replace(/^("?title:label"?,[^,]*,)[^,\r\n]*/m, "$1New title");
    expect(importTexts(basic, changed).changes).toMatchObject([{ target: { kind: "title" }, language: "en", text: "New title" }]);
  });
});

describe("a spreadsheet saved by Excel (review 3)", () => {
  it("reads UTF-8, else Windows-1252, and refuses a file whose letters were lost", () => {
    const utf8 = new TextEncoder().encode("key,what,es\r\ntitle:label,x,Año forestal\r\n");
    expect(decodeTexts(utf8)).toEqual({ text: "key,what,es\r\ntitle:label,x,Año forestal\r\n", encoding: "utf-8" });
    // Excel's plain CSV: ñ is one byte, 0xF1, which is no UTF-8
    const cp1252 = Uint8Array.from([..."title:label;x;A"].map((c) => c.charCodeAt(0)).concat([0xf1, 0x6f, 0x20, 0x80]));
    expect(decodeTexts(cp1252)).toEqual({ text: "title:label;x;Año €", encoding: "windows-1252" });
    expect(decodeTexts(new TextEncoder().encode("key,what,es\r\ntitle:label,x,A\uFFFDo\r\n"))).toBeNull();
  });

  it("finds a rule's message by the rule it was for", () => {
    const q = basic.pages[0].items.find((i) => i.kind === "question" && i.rules.length > 0)!;
    const row = textRows(basic).find((r) => r.target.kind === "rule" && r.target.node === q.id)!;
    expect(row.anchor).toBeDefined();
    const csv = `key,what,en\r\n${row.key},x,New message\r\n`;
    expect(importTexts(basic, csv).changes[0].anchor).toBe(row.anchor);
  });

  it("puts a message on no other rule when the rules moved since the file was made", () => {
    const q = basic.pages[0].items.find((i) => i.kind === "question" && i.rules.length > 0)! as DesignQuestion;
    const key = `rule:${q.id}:0:message`;
    const line = textsCsv(basic).split("\r\n").find((l) => l.startsWith(key))!;
    const tag = parseCsv(line)[0].at(-1)!;
    expect(tag).toMatch(/^r[0-9a-z]+$/);
    const csv = `key,what,en,rule\r\n${key},x,New message,${tag}\r\n`;
    expect(importTexts(basic, csv).changes).toHaveLength(1);
    // Another rule now first in its place: the message is not written on it
    const moved = structuredClone(basic);
    const first = moved.pages[0].items.find((i) => i.id === q.id)! as DesignQuestion;
    first.rules = [{ ...first.rules[0], flag: first.rules[0].flag === "error" ? "warning" : "error" }, ...first.rules.slice(1)];
    expect(importTexts(moved, csv)).toMatchObject({ changes: [], unknown: 1 });
  });

  it("reads a help text the file has though the survey's is empty in every language", () => {
    const design = structuredClone(basic);
    const q = design.pages.flatMap((p) => p.items).find((i) => i.kind === "question" && !i.hidden && !i.formulas && !i.fixed)!;
    q.help = {};
    expect(textRows(design).some((r) => r.key === `node:${q.id}:help`)).toBe(false);
    expect(importTexts(design, `key,what,en\r\nnode:${q.id}:help,x,Some help\r\n`)).toMatchObject({ changes: [{ part: "help", text: "Some help" }], unknown: 0 });
  });
});

describe("what is left to translate", () => {
  it("lists the texts another language has and the one chosen lacks, with the text to translate", () => {
    // What the template lacks in a language of its own is written in another of them
    for (const r of missingTexts(basic, "es")) expect([r.texts.es ?? "", r.from === "es", r.source === ""]).toEqual(["", false, false]);
    // A language just added has none of them: every text written in some language, from the survey's first when it has it
    const added = { ...basic, languages: [...basic.languages, "it"] };
    const italian = missingTexts(added, "it");
    expect(italian.length).toBe(textRows(basic).filter((r) => Object.values(r.texts).some((v) => v.trim() !== "")).length);
    expect(italian[0]).toMatchObject({ key: "title:label", from: "en", source: basic.title.en });
    expect(italian.every((r) => r.source !== "" && r.source === r.texts[r.from].trim())).toBe(true);
    expect(italian.filter((r) => (r.texts.en ?? "").trim() !== "").every((r) => r.from === "en")).toBe(true);
    // A text written only in Spanish is translated from Spanish; one written nowhere is not missing
    const partial = { ...basic, title: { es: "Encuesta" }, pages: basic.pages.map((p, i) => (i === 0 ? { ...p, label: {} } : p)) };
    const english = missingTexts(partial, "en");
    expect(english).toEqual([expect.objectContaining({ key: "title:label", from: "es", source: "Encuesta" })]);
  });

  it("sends them in turns of one source language, within the server's limits", () => {
    const row = (source: string, from = "en") => ({ source, from });
    expect(translationBatches([row("a"), row("b"), row("c")], 2, 100).map((b) => b.map((r) => r.source))).toEqual([["a", "b"], ["c"]]);
    expect(translationBatches([row("aaaa"), row("bbbb"), row("cc")], 10, 6).map((b) => b.map((r) => r.source))).toEqual([["aaaa"], ["bbbb", "cc"]]);
    // Another source language starts a turn; a text longer than a whole turn is left to be translated by hand
    expect(translationBatches([row("a"), row("b", "es"), row("x".repeat(20)), row("c", "es")], 10, 10).map((b) => b.map((r) => r.source))).toEqual([["a"], ["b", "c"]]);
    expect(translationBatches([])).toEqual([]);
  });
});
