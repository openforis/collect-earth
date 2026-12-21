import { describe, expect, it } from "vitest";
import type { PlotFileColumnsAnswer, PlotFileColumnSummary } from "../api";
import { columnsToAdd, guessType, nameOfColumn } from "./plotFileView";

const col = (over: Partial<PlotFileColumnSummary>): PlotFileColumnSummary => ({ column: 6, header: null, empty: 0, distinct: 0, values: null, range: null, ...over });

describe("the plot file's columns should", () => {
  it("suggest a type from their values: a whole number, a number, a few answers, a text", () => {
    expect(guessType(col({ range: { min: 1, max: 9 }, values: [{ value: "1", count: 1 }, { value: "9", count: 2 }] })).type).toBe("integer");
    expect(guessType(col({ range: { min: 0.5, max: 9 }, values: [{ value: "0.5", count: 1 }] })).type).toBe("decimal");
    // Too many values to list: a number all the same, not said whole
    expect(guessType(col({ range: { min: 1, max: 9000 }, values: null })).type).toBe("decimal");
    expect(guessType(col({ values: [{ value: "North", count: 2 }, { value: "South", count: 1 }] }))).toEqual({ type: "choice", codes: ["North", "South"] });
    // A value that cannot be a code, or many values: a text
    expect(guessType(col({ values: [{ value: "Lake Victoria", count: 1 }] })).type).toBe("text");
    expect(guessType(col({ values: null })).type).toBe("text");
  });

  it("name their attribute from the header, or by their place", () => {
    expect(nameOfColumn(col({ header: "Forest cover (%)" }), new Set())).toBe("forest_cover");
    expect(nameOfColumn(col({ header: "Région" }), new Set(["region"]))).toBe("region_b");
    expect(nameOfColumn(col({ header: "2020 cover" }), new Set())).toBe("column_2020_cover");
    expect(nameOfColumn(col({ header: null, column: 7 }), new Set())).toBe("column8");
    expect(nameOfColumn(col({ header: "NDVI 2020" }), new Set())).toBe("ndvi2020");
    expect(nameOfColumn(col({ header: "2020" }), new Set())).toBe("column2020");
    // Every name made is one the server's checkName takes
    for (const header of ["ndvi_2020", "a_1_2", "2020", "_", "x_", null, "Région", "é".repeat(50) + "_9"])
      for (const taken of [new Set<string>(), new Set(["region", "column7", "ndvi2020", "a12"])]) {
        const name = nameOfColumn(col({ header }), taken);
        expect(name).toMatch(/^[a-z][a-z0-9_]*$/);
        expect(name).not.toMatch(/_\d*$/);
      }
  });

  it("offer the columns no attribute takes, from the file that has the most", () => {
    const file = (filename: string, extra: PlotFileColumnSummary[]) => ({ id: filename, filename, plots: 1, hasHeader: true, columns: 7, attributes: [], extra });
    const answer: PlotFileColumnsAnswer = { leading: 3, attributes: [], files: [file("a.csv", []), file("b.csv", [col({ header: "region" })])] };
    expect(columnsToAdd(answer)).toMatchObject({ filename: "b.csv", columns: [{ header: "region" }] });
    expect(columnsToAdd({ ...answer, files: [file("a.csv", [])] })).toBeNull();
  });
});
