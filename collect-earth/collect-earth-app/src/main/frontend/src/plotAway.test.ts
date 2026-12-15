import { describe, expect, it } from "vitest";
import { BACK_TO_PLOT, plotAwayOf } from "./plotAway";

describe("plotAwayOf", () => {
  const parent = {};
  it("is whether the panel's page says the plot is out of view", () => {
    expect(plotAwayOf({ source: parent, data: { type: "collectEarthPanel", plotAway: true } }, parent)).toBe(true);
    expect(plotAwayOf({ source: parent, data: { type: "collectEarthPanel", plotAway: false } }, parent)).toBe(false);
  });
  it("is nothing from another page, nor another message", () => {
    expect(plotAwayOf({ source: {}, data: { type: "collectEarthPanel", plotAway: true } }, parent)).toBeNull();
    expect(plotAwayOf({ source: parent, data: { type: "other", plotAway: true } }, parent)).toBeNull();
    expect(plotAwayOf({ source: parent, data: { type: "collectEarthPanel", ask: true } }, parent)).toBeNull();
    expect(plotAwayOf({ source: parent, data: { type: "collectEarthPanel", plotAway: "true" } }, parent)).toBeNull();
    expect(plotAwayOf({ source: parent, data: null }, parent)).toBeNull();
  });
});

describe("BACK_TO_PLOT", () => {
  it("is the message the panel's page takes Google Earth Web back to the plot for", () => {
    expect(BACK_TO_PLOT).toEqual({ type: "collectEarthPanel", backToPlot: true });
  });
});
