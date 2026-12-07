import { describe, it, expect } from "vitest";
import { foldsKey } from "./folds";
import { viewKey } from "../state/view";

describe("foldsKey and viewKey", () => {
  it("keep their key when an entry gains a default-valued parameter, and change it when a value changes", () => {
    expect(foldsKey([{ type: "modis", params: { trend: true } }])).toBe(foldsKey([{ type: "modis", params: {} }]));
    expect(foldsKey([{ type: "modis", params: { trend: false } }])).not.toBe(foldsKey([{ type: "modis", params: {} }]));
    expect(viewKey([{ type: "landsat", params: { bands: "false-colour", maxCloud: 50 } }])).toBe(viewKey([{ type: "landsat", params: {} }]));
    expect(viewKey([{ type: "landsat", params: { maxCloud: 30 } }])).not.toBe(viewKey([{ type: "landsat", params: {} }]));
  });
});
