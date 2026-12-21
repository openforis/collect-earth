import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import type { DesignList, DesignListItem, SurveyDesign } from "../../../src/wire/survey";
import { translator } from "../i18n";
import { codeListChanges, codeListRows, codeListXlsx, levelNames, readCodeListFile, readCodeListRows, setListItemsOp, xlsxRows } from "./codeListFile";
import { changeWords, rebaseChange } from "./surveyEditView";

const item = (code: string, en: string, more: Partial<DesignListItem> = {}): DesignListItem => ({ code, label: { en }, help: {}, items: [], usedBy: [], ...more });
const list = (items: DesignListItem[], more: Partial<DesignList> = {}): DesignList => ({ id: 1, name: "land_use", label: { en: "Land use" }, items, external: false, usedBy: [], ...more });

const flat = list([
  item("F", "Forest", { label: { en: "Forest", es: "Bosque" }, help: { en: "Trees over 5 m" } }),
  item("C", "Cropland", { qualifiable: true }),
  item("O", "Other, with \"quotes\" & <signs>"),
]);
const regions = list(
  [
    item("N", "North", { items: [item("N1", "Lakes"), item("N2", "Hills", { label: { en: "Hills", es: "Colinas" } })] }),
    item("S", "South", { items: [item("S1", "Coast")] }),
  ],
  { name: "regions", levels: ["province", "district"] },
);
const languages = ["en", "es"];

describe("a code list as Collect's designer writes it", () => {
  it("names the columns by level and language, one row per item, those above it repeated", () => {
    expect(levelNames(flat)).toEqual(["item"]);
    const { header, rows } = codeListRows(flat, languages);
    expect(header).toEqual(["item_code", "item_label_en", "item_label_es", "item_description_en", "item_description_es", "item_qualifiable"]);
    expect(rows[0]).toEqual(["F", "Forest", "Bosque", "Trees over 5 m", "", "false"]);
    expect(rows[1].at(-1)).toBe("true");
    const sub = codeListRows(regions, languages);
    expect(sub.header).toEqual([
      "province_code", "province_label_en", "province_label_es", "province_description_en", "province_description_es",
      "district_code", "district_label_en", "district_label_es", "district_description_en", "district_description_es",
    ]);
    expect(sub.rows.map((r) => [r[0], r[5]])).toEqual([["N", ""], ["N", "N1"], ["N", "N2"], ["S", ""], ["S", "S1"]]);
    // A list of several levels the designer made without naming them
    expect(levelNames({ ...regions, levels: undefined })).toEqual(["level1", "level2"]);
  });

  it("reads back what it writes, as Excel", () => {
    for (const l of [flat, regions]) {
      const read = readCodeListFile(codeListXlsx(l, languages), "list.xlsx", languages);
      expect(read.problems).toEqual([]);
      expect(codeListChanges(l, read)).toMatchObject({ added: [], changed: [], removed: [] });
      expect(read.labelLanguages).toEqual(languages);
    }
    const read = readCodeListFile(codeListXlsx(regions, languages), "regions.xlsx", languages);
    expect(read.levels).toEqual(["province", "district"]);
    expect(setListItemsOp(regions, read)).toMatchObject({ op: "setListItems", list: "regions", levels: ["province", "district"] });
    expect(read.items[0].items.map((i) => i.code)).toEqual(["N1", "N2"]);
    const other = readCodeListFile(codeListXlsx(flat, languages), "flat.xlsx", languages);
    expect(other.items[2].label.en).toBe('Other, with "quotes" & <signs>');
    expect(other.items.map((i) => i.qualifiable)).toEqual([false, true, false]);
  });
});

describe("a code list file read as Collect reads one", () => {
  it("takes a label column without a language as the survey's first, and the items below their parents without rows of their own", () => {
    const read = readCodeListRows(
      [
        ["Province_code", "province_label", "district_code", "district_label_es", "district_description_en"],
        ["N", "North", "N1", "Lagos", "Many lakes"],
        ["N", "North", "N2", "Colinas", ""],
        ["S", "South", "", "", ""],
      ],
      languages,
    );
    expect(read.problems).toEqual([]);
    expect(read.labelLanguages).toEqual(["en", "es"]);
    expect(read.helpLanguages).toEqual(["en"]);
    expect(read.items).toEqual([
      { code: "N", label: { en: "North" }, help: {}, items: [
        { code: "N1", label: { es: "Lagos" }, help: { en: "Many lakes" }, items: [] },
        { code: "N2", label: { es: "Colinas" }, help: {}, items: [] },
      ] },
      { code: "S", label: { en: "South" }, help: {}, items: [] },
    ]);
  });

  it("reads a CSV with semicolons, in Windows-1252, and a sheet with shared texts and numbers", () => {
    const csv = Uint8Array.from([..."item_code;item_label_es\r\n1;Año\r\n".split("").map((c) => (c === "ñ" ? 0xf1 : c.charCodeAt(0)))]);
    const read = readCodeListFile(csv, "list.csv", languages);
    expect(read.windows).toBe(true);
    expect(read.items).toEqual([{ code: "1", label: { es: "Año" }, help: {}, items: [] }]);
    // As Excel saves one: texts shared, a code typed as a number, a namespace prefix, an empty row at the end
    const sheet = `<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData>
      <x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1" t="s"><x:v>1</x:v></x:c></x:row>
      <x:row r="2"><x:c r="A2"><x:v>10</x:v></x:c><x:c r="B2" t="s"><x:v>2</x:v></x:c></x:row>
      <x:row r="4"><x:c r="A4" t="s"><x:v>3</x:v></x:c><x:c r="B4" t="s"><x:v>4</x:v></x:c></x:row>
      <x:row r="5"/></x:sheetData></x:worksheet>`;
    const shared = `<sst><si><t>item_code</t></si><si><t>item_label_en</t></si><si><r><t>Ten </t></r><r><t>&amp; more</t></r><rPh><t>x</t></rPh></si><si><t>B</t></si><si><t>Bee</t></si></sst>`;
    const xlsx = zipSync({
      "xl/workbook.xml": strToU8(`<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="L" sheetId="1" r:id="rId3"/></sheets></workbook>`),
      "xl/_rels/workbook.xml.rels": strToU8(`<Relationships><Relationship Id="rId3" Target="worksheets/data.xml"/></Relationships>`),
      "xl/worksheets/data.xml": strToU8(sheet),
      "xl/sharedStrings.xml": strToU8(shared),
    });
    // Each row at its place in the sheet, blank ones kept, so a problem's row number is the sheet's
    expect(xlsxRows(xlsx)).toEqual([["item_code", "item_label_en"], ["10", "Ten & more"], [], ["B", "Bee"], []]);
    expect(readCodeListFile(xlsx, "list.xlsx", languages).items.map((i) => i.code)).toEqual(["10", "B"]);
  });

  it("says what is wrong, by row", () => {
    const problems = (table: string[][]) => readCodeListRows(table, languages).problems;
    expect(problems([["item_code", "item_label_en", "colour"]])).toEqual([{ kind: "unknownColumn", column: "colour" }]);
    expect(problems([["item_code", "item_label_en", "item_label_de"]])).toEqual([{ kind: "unknownLanguage", column: "item_label_de", language: "de" }]);
    expect(problems([["code", "label"]])).toEqual([{ kind: "noCodeColumn" }]);
    expect(problems([["item_code", "item_description_en"]])).toEqual([{ kind: "noLabelColumn", level: "item" }]);
    expect(problems([["item_code", "item_label_en"]])).toEqual([{ kind: "empty" }]);
    expect(
      problems([
        ["l1_code", "l1_label_en", "l2_code", "l2_label_en"],
        ["A", "Ay", "", ""],
        ["A", "Other", "A1", "One"],
        ["", "", "B1", "Bee"],
        ["B", "Bee", "A", "Again"],
        ["C", "", "", ""],
        ["D d", "Dee", "", ""],
        ["A", "Ay", "", ""],
      ]),
    ).toEqual([
      { kind: "differentLabel", row: 3, code: "A" },
      { kind: "emptyCode", row: 4, level: "l1" },
      { kind: "codeTwice", row: 5, code: "A" },
      { kind: "missingLabel", row: 6, code: "C" },
      { kind: "badCode", row: 7, code: "D d" },
      { kind: "codeTwice", row: 8, code: "A" },
    ]);
    expect(readCodeListFile(strToU8("PK not a zip"), "list.xlsx", languages).problems).toEqual([{ kind: "unreadable" }]);
  });

  it("numbers the rows as the file does, blank rows counted", () => {
    const csv = strToU8("\nitem_code,item_label_en\nA,Ay\n\n,,\nB b,Bee\n");
    expect(readCodeListFile(csv, "list.csv", languages).problems).toEqual([{ kind: "badCode", row: 6, code: "B b" }]);
  });

  it("refuses what the server would: more than 20,000 items, more than 10 levels, a level name over 63 characters", () => {
    const problems = (table: string[][]) => readCodeListRows(table, languages).problems;
    const many = [["item_code", "item_label_en"], ...Array.from({ length: 20_001 }, (_, i) => [`c${i}`, `C ${i}`])];
    expect(problems(many)).toEqual([{ kind: "tooManyItems", count: 20_001, max: 20_000 }]);
    expect(problems(many.slice(0, 20_001))).toEqual([]);
    const levels = (n: number, name = (i: number) => `l${i}`) => [Array.from({ length: n }, (_, i) => [`${name(i)}_code`, `${name(i)}_label_en`]).flat(), Array.from({ length: n }, (_, i) => [`c${i}`, "C"]).flat()];
    expect(problems(levels(11))).toEqual([{ kind: "tooManyLevels", count: 11, max: 10 }]);
    expect(problems(levels(10))).toEqual([]);
    const long = "l".repeat(64);
    expect(problems(levels(2, (i) => (i === 0 ? long : "l2")))).toEqual([{ kind: "levelName", level: long, max: 63 }]);
  });
});

describe("what a file changes in the code list", () => {
  it("counts the items new, changed and deleted, and those the survey uses", () => {
    const used = list([item("F", "Forest", { usedBy: ["lu_change"] }), item("C", "Cropland"), item("G", "Grassland")]);
    const read = readCodeListRows([["item_code", "item_label_en"], ["C", "Crops"], ["W", "Wetland"], ["G", "Grassland"]], languages);
    expect(codeListChanges(used, read)).toEqual({
      count: 3,
      added: ["W"],
      // G is still after C: an item deleted or added beside it is no move
      changed: ["C"],
      removed: ["F"],
      removedInUse: [{ code: "F", usedBy: ["lu_change"] }],
    });
    const moved = readCodeListRows([["item_code", "item_label_en"], ["G", "Grassland"], ["F", "Forest"], ["C", "Cropland"]], languages);
    expect(codeListChanges(used, moved).changed).toEqual(["G", "F"]);
  });

  it("is named for Undo, and not made again over a list someone else changed meanwhile", () => {
    const design = { languages: ["en"], lists: [flat], pages: [], emptyPages: [], hidden: [], fromPlotFile: [], calculated: [], pageOrder: [] } as unknown as SurveyDesign;
    const op = setListItemsOp(flat, readCodeListRows([["item_code", "item_label_en"], ["F", "Forest"]], ["en"]));
    expect(changeWords(translator("en"), design, "en", [op])).toBe("Replaced the items of “Land use” from a file");
    expect(rebaseChange([op], design, design)).toEqual([op]);
    const changed = { ...design, lists: [{ ...flat, items: [...flat.items, item("X", "Ex")] }] } as SurveyDesign;
    expect(rebaseChange([op], design, changed)).toBeNull();
  });
});
