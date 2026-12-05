import { describe, expect, it } from "vitest";
import { NO_ANSWER_COLOUR, PALETTE } from "./analysisColors";
import { fileColour, fileLegend } from "./samplingMapView";

describe("fileColour", () => {
  it("gives each file a chart colour, again after the palette's end, and grey to a plot in several files", () => {
    expect(fileColour(0)).toBe(PALETTE[0]);
    expect(fileColour(PALETTE.length + 1)).toBe(PALETTE[1]);
    expect(fileColour(-1)).toBe(NO_ANSWER_COLOUR);
  });
});

describe("fileLegend", () => {
  it("counts the plots of each file, most first, several files included", () => {
    expect(fileLegend(Int32Array.from([1, 0, 1, -1, 1, 0]))).toEqual([
      { index: 1, count: 3 },
      { index: 0, count: 2 },
      { index: -1, count: 1 },
    ]);
  });

  it("keeps eight files at most", () => {
    const file = Int32Array.from({ length: 10 }, (_, i) => i);
    expect(fileLegend(file).map((r) => r.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it("has no rows without plots", () => {
    expect(fileLegend(new Int32Array(0))).toEqual([]);
  });
});
