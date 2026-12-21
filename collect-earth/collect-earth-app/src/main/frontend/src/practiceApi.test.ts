import { describe, expect, it } from "vitest";
import { ownPlotOf } from "./practiceApi";

describe("a plot jumped to that is the person's own", () => {
  const order = ["3,1", "4,1", "7,1", "7,2"];
  const labels = { "4,1": "north-4" };
  it("is found by its id, by the name the list shows, or by its plot id when it has one round only", () => {
    expect(ownPlotOf(" 3,1 ", order, labels)).toBe("3,1");
    expect(ownPlotOf("north-4", order, labels)).toBe("4,1");
    expect(ownPlotOf("3", order, labels)).toBe("3,1");
  });
  it("is none for a plot not theirs, or a plot id with several of their rounds (the server says which)", () => {
    expect(ownPlotOf("9", order, labels)).toBeNull();
    expect(ownPlotOf("7", order, labels)).toBeNull();
    expect(ownPlotOf("", order, labels)).toBeNull();
  });
});
