import { describe, expect, it } from "vitest";
import type { SamplingView } from "../api";
import { checksState, referenceState, warningsState } from "./qualityRulesView";

const sampling = (rule: Partial<SamplingView["rule"]> | null, files = 1, active = true) => ({
  active,
  rule: rule === null ? null : { checkers: null, firstN: null, percent: null, files: {}, seed: 1, ...rule },
  files: Array.from({ length: files }, (_, i) => ({ csvFileId: `f${i}`, filename: `f${i}.csv` })),
}) as unknown as SamplingView;

describe("the guide's automatic checks", () => {
  it("need a plot file divided between people first", () => {
    expect(checksState(sampling({ firstN: 5 }, 0))).toEqual({ on: false, parts: [{ key: "rules.state.needDivided" }] });
  });
  it("are off with no rule, or a rule with nothing switched on", () => {
    expect(checksState(sampling(null, 1, false)).on).toBe(false);
    expect(checksState(sampling({}, 1, false)).parts).toEqual([{ key: "rules.state.off" }]);
  });
  it("say what the project's rule draws, both parts", () => {
    expect(checksState(sampling({ firstN: 5, percent: 10 }))).toEqual({ on: true, parts: [
      { key: "rules.state.firstN", values: { n: 5 } },
      { key: "rules.state.percent", values: { percent: 10 } },
    ] });
  });
  it("are on when only a plot file has a rule of its own, which they count", () => {
    const view = sampling({ files: { f0: { use: "own", checkers: null, firstN: 3, percent: null }, f1: { use: "off" } } }, 2);
    expect(checksState(view)).toEqual({ on: true, parts: [{ key: "rules.state.ownFiles", values: { count: 1 } }] });
  });
});

describe("the guide's reference plots", () => {
  it("are none until plots are marked or answers uploaded", () => {
    expect(referenceState({ count: 0, external: { count: 0, uploadedAt: null } })).toEqual({ on: false, parts: [{ key: "rules.state.referenceNone" }] });
  });
  it("count the plots marked and the plots of the file uploaded", () => {
    expect(referenceState({ count: 20, external: { count: 7, uploadedAt: 1 } }).parts).toEqual([
      { key: "rules.state.reference", values: { count: 20 } },
      { key: "rules.state.referenceFile", values: { count: 7 } },
    ]);
  });
});

describe("the guide's warnings", () => {
  const settings = { accuracyTarget: 80, fastSeconds: 15 };
  it("give the target and the very fast plots", () => {
    expect(warningsState(settings, { on: true, parts: [] }).parts).toEqual([
      { key: "rules.state.target", values: { target: 80 } },
      { key: "rules.state.fast", values: { seconds: 15 } },
    ]);
  });
  it("say the target waits for reference plots when there are none", () => {
    expect(warningsState(settings, { on: false, parts: [] }).parts[0].key).toBe("rules.state.targetWaiting");
  });
});
