import { describe, expect, it } from "vitest";
import type { AttentionItem, JudgedPerson, Reading, ReferenceAnswer, ReferenceFiguresAnswer, Verdict } from "./api";
import { translator } from "./i18n";
import { earlyWarning, guideExamples, marginText, rangeText, tallyText } from "./warningsView";

const t = translator("en");

const judged = (compared: number, agreeing: number, verdict: Verdict | null) => ({ compared, agreeing, low: compared ? 0.1 : null, high: compared ? 0.9 : null, verdict });
const rate = (compared: number, agreeing: number) => ({ compared, agreeing, rate: null });
const split = (compared: number, agreeing: number) => ({ recent: { compared, agreeing }, earlier: null });

function person(username: string, verdict: Verdict | null, landUse: [number, number, Verdict | null], canopy: [number, number, Verdict | null] = [0, 0, null], trend: JudgedPerson["trend"] = null): JudgedPerson {
  const questions = [
    { key: "land_use", label: "Land use", ...rate(landUse[0], landUse[1]), ...split(landUse[0], landUse[1]), ...judged(...landUse) },
    ...(canopy[0] > 0 ? [{ key: "canopy", label: "Canopy", ...rate(canopy[0], canopy[1]), ...split(canopy[0], canopy[1]), ...judged(...canopy) }] : []),
  ];
  const compared = landUse[0] + canopy[0];
  const agreeing = landUse[1] + canopy[1];
  return { username, plots: rate(landUse[0], landUse[1]), answers: judged(compared, agreeing, verdict), recent: { compared, agreeing }, earlier: null, questions, verdict, trend };
}

function figures(over: Partial<ReferenceFiguresAnswer> = {}): ReferenceFiguresAnswer {
  return { plots: 10, assessed: 10, checks: 30, target: 80, questions: [], setAside: [], among: [], doubtfulTotal: 0, doubtful: [], byPlot: [], people: [], computedAt: 1, stale: false, ...over };
}

function coordinator(f: ReferenceFiguresAnswer, people: { username: string; copies: number; checked: number }[] = []): ReferenceAnswer {
  return {
    coordinator: true,
    figures: f,
    max: 500,
    count: f.plots,
    plots: [],
    files: [],
    wholeFiles: [],
    assessors: [],
    collectors: people.length,
    people: people.map((p) => ({ userId: `u-${p.username}`, ...p })),
    external: { count: 0, uploadedAt: null },
    asOf: null,
  };
}

const question = (key: string, label: string, kind: "choice" | "number", compared: number, agreeing: number, verdict: Verdict | null, reading: Reading | null = null, who: string[] = []) => ({
  key,
  label,
  kind,
  ...rate(compared, agreeing),
  ...judged(compared, agreeing, verdict),
  reading,
  who,
});

describe("earlyWarning: the layers and where to start", () => {
  it("says nothing is in use without reference plots, and still shows what Progress says of the data coming in", () => {
    const attention: AttentionItem[] = [
      { kind: "neverDownloaded", count: 2, people: [{ username: "ana" }, { username: "ben" }] },
      { kind: "differencesWaiting", count: 4 },
      { kind: "worthALook", count: 7 },
    ];
    const w = earlyWarning(coordinator(figures({ plots: 0, assessed: 0, checks: 0 })), attention);
    expect(w.inUse).toBe(false);
    expect(w.arriving?.map((i) => i.kind)).toEqual(["neverDownloaded"]);
    expect(w.levels).toEqual({ arriving: "look", reference: "none", questions: "none", people: "none", plots: "look" });
    expect(w.plots?.worthALook).toBe(7);
    expect(w.first).toBe("arriving");
  });

  it("a reviewer gets the questions and the number in doubt: no people, no plots, no Progress cards", () => {
    const answer: ReferenceAnswer = {
      coordinator: false,
      count: 10,
      max: 500,
      figures: { plots: 10, assessed: 10, checks: 30, target: 80, questions: [question("land_use", "Land use", "choice", 30, 12, "below")], setAside: [], among: [], doubtfulTotal: 2, computedAt: 1, stale: false },
    };
    const w = earlyWarning(answer, null);
    expect(w.arriving).toBeNull();
    expect(w.people).toBeNull();
    expect(w.plots).toBeNull();
    expect(w.reference).toMatchObject({ doubtful: [], doubtfulTotal: 2 });
    expect(w.levels).toEqual({ arriving: "none", reference: "problem", questions: "problem", people: "none", plots: "none" });
    // The reference comes before the questions: it explains them.
    expect(w.first).toBe("reference");
  });

  it("the reference: in doubt is a problem; checks waiting for the assessor is something to look at; nothing assessed is early", () => {
    const doubt = { plot: "7", assessor: "elena", key: "land_use", label: "Land use", reference: "Forest", majority: "Grassland", count: 4, of: 5 };
    expect(earlyWarning(coordinator(figures({ doubtful: [doubt], doubtfulTotal: 1 })), []).levels.reference).toBe("problem");
    const waiting = earlyWarning(coordinator(figures({ assessed: 8, byPlot: [{ plot: "1", assessor: "elena", assessed: false, checks: 3, agreeing: 0 }, { plot: "2", assessor: "elena", assessed: false, checks: 0, agreeing: 0 }] })), []);
    expect(waiting.reference).toMatchObject({ unassessed: 2, waiting: 1 });
    expect(waiting.levels.reference).toBe("look");
    // Not assessed, and nobody has checked those plots yet: nothing waits on the assessor.
    expect(earlyWarning(coordinator(figures({ assessed: 8, byPlot: [{ plot: "2", assessor: "elena", assessed: false, checks: 0, agreeing: 0 }] })), []).levels.reference).toBe("ok");
    expect(earlyWarning(coordinator(figures({ assessed: 0, checks: 0 })), []).levels.reference).toBe("early");
  });

  it("the people: the most worrying first, with their weak questions, what they have done, and who has not begun", () => {
    const f = figures({
      people: [
        person("ana", "ok", [8, 8, "ok"]),
        person("ben", "below", [10, 2, "below"], [10, 9, "ok"], "worse"),
        person("cleo", "watch", [6, 4, "watch"]),
        person("dan", "early", [2, 2, "early"]),
      ],
    });
    const w = earlyWarning(
      coordinator(f, [
        { username: "ana", copies: 10, checked: 8 },
        { username: "ben", copies: 10, checked: 10 },
        { username: "cleo", copies: 10, checked: 6 },
        { username: "dan", copies: 10, checked: 2 },
        { username: "eva", copies: 10, checked: 0 },
        { username: "fay", copies: 0, checked: 0 },
      ]),
      [],
    );
    expect(w.people!.rows.map((r) => r.username)).toEqual(["ben", "cleo", "dan", "ana"]);
    expect(w.people!.rows[0]).toMatchObject({ userId: "u-ben", trend: "worse", done: { checked: 10, copies: 10 }, weak: [{ key: "land_use", compared: 10, agreeing: 2, verdict: "below" }] });
    expect(w.people!.counts).toEqual({ below: 1, watch: 1, ok: 1, early: 1 });
    // eva holds copies and has submitted none; fay holds none (nothing to begin).
    expect(w.people!.notStarted).toEqual(["eva"]);
    expect(w.levels.people).toBe("problem");
    expect(w.so).toMatchObject({ collectors: 4, judged: 3 });
    expect(w.first).toBe("people");
  });

  it("says where a person's verdict comes from when all their answers together look better than it", () => {
    // ana: 4 of 19 land uses, all 19 canopies: 23 of 38 answers together, only to watch; below for her land use
    const ana = { ...person("ana", "below", [19, 4, "below"], [19, 19, "ok"]), answers: judged(38, 23, "watch") };
    // ben: below on land use and on all his answers together: nothing to explain
    const ben = person("ben", "below", [19, 4, "below"], [19, 10, "below"]);
    const w = earlyWarning(coordinator(figures({ people: [ana, ben] })), []);
    expect(w.people!.rows.map((r) => [r.username, r.verdictFrom])).toEqual([
      ["ben", []],
      ["ana", ["Land use"]],
    ]);
  });

  it("the people are something to look at when all are on target but someone has not begun", () => {
    const w = earlyWarning(coordinator(figures({ people: [person("ana", "ok", [8, 8, "ok"])] }), [{ username: "ana", copies: 10, checked: 8 }, { username: "eva", copies: 10, checked: 0 }]), []);
    expect(w.levels.people).toBe("look");
  });

  it("the plots: those fewer than half of at least three collectors get right, the worst first, marked when their reference is in doubt", () => {
    const row = (plot: string, checks: number, agreeing: number, assessed = true) => ({ plot, assessor: "elena", assessed, checks, agreeing });
    const f = figures({
      byPlot: [row("1", 4, 4), row("2", 4, 1), row("3", 5, 0), row("4", 2, 0), row("5", 4, 2), row("6", 6, 0, false)],
      doubtful: [{ plot: "3", assessor: "elena", key: "land_use", label: "Land use", reference: "Forest", majority: "Grassland", count: 5, of: 5 }],
      doubtfulTotal: 1,
    });
    const w = earlyWarning(coordinator(f), []);
    // 4: two collectors only. 5: half get it right. 6: no reference yet.
    expect(w.plots!.rows).toEqual([
      { plot: "3", assessor: "elena", checks: 5, agreeing: 0, doubt: true },
      { plot: "2", assessor: "elena", checks: 4, agreeing: 1, doubt: false },
    ]);
    expect(w.levels.plots).toBe("look");
    expect(earlyWarning(coordinator(figures({ byPlot: [row("1", 4, 4)] })), []).levels.plots).toBe("ok");
    expect(earlyWarning(coordinator(figures({ byPlot: [row("1", 2, 0)] })), []).levels.plots).toBe("early");
  });
});

describe("earlyWarning: the questions put down to the question", () => {
  it("shows where each question's wrong answers come from, as the server read it; the most worrying question first", () => {
    const f = figures({
      questions: [question("land_use", "Land use", "choice", 40, 38, "ok"), question("canopy", "Canopy", "number", 40, 10, "below", "number"), question("slope", "Slope", "choice", 40, 28, "watch", "few", ["ben"])],
      among: [{ key: "land_use", label: "Land use", plots: 10, compared: 60, agreeing: 58, kappa: 0.9 }],
      setAside: ["canopy"],
    });
    const w = earlyWarning(coordinator(f), []);
    expect(w.questions.map((q) => [q.key, q.reading, q.who, q.setAside])).toEqual([
      ["canopy", "number", [], true],
      ["slope", "few", ["ben"], false],
      ["land_use", null, [], false],
    ]);
    expect(w.questions[2].among).toMatchObject({ compared: 60, agreeing: 58 });
    expect(w.setAside).toEqual([{ key: "canopy", label: "Canopy" }]);
    expect(w.levels.questions).toBe("problem");
  });

  it("a person's weak questions leave out those set aside; their verdict is the server's, without them", () => {
    const f = figures({
      questions: [question("land_use", "Land use", "choice", 20, 10, "below", "unclear"), question("canopy", "Canopy", "number", 20, 18, "ok")],
      setAside: ["land_use"],
      // ben's land use is below the target, as everyone's: not his. His canopy is to watch.
      people: [person("ben", "watch", [10, 5, "below"], [10, 7, "watch"])],
    });
    const w = earlyWarning(coordinator(f, [{ username: "ben", copies: 10, checked: 10 }]), []);
    expect(w.people!.rows[0]).toMatchObject({ verdict: "watch", weak: [{ key: "canopy", verdict: "watch" }] });
    expect(w.levels.people).toBe("look");
  });
});

describe("guideExamples: the bars of \"How to read this page\"", () => {
  it("one below target, one to watch and one on target, against the project's own target", () => {
    for (const target of [50, 60, 70, 80, 90, 95]) {
      const [below, watch, ok] = guideExamples(target);
      expect([below.verdict, watch.verdict, ok.verdict], `target ${target}`).toEqual(["below", "watch", "ok"]);
      // Below: the whole band left of the line. Watch: the band crosses it. On target: the dot at or right of it.
      expect(below.high).toBeLessThan(target / 100);
      expect(watch.low).toBeLessThan(target / 100);
      expect(watch.high).toBeGreaterThanOrEqual(target / 100);
      expect(ok.agreeing / ok.compared).toBeGreaterThanOrEqual(target / 100);
    }
    expect(guideExamples(80).map((e) => `${e.agreeing} of ${e.compared}`)).toEqual(["11 of 20", "7 of 10", "17 of 20"]);
    // Near 100%: any miss in 10 answers is under the line with all its band, so there is no bar to watch to draw
    expect(guideExamples(99).map((e) => e.verdict)).toEqual(["below", "ok"]);
    expect(guideExamples(100).map((e) => [e.verdict, `${e.agreeing} of ${e.compared}`])).toEqual([
      ["below", "15 of 20"],
      ["ok", "20 of 20"],
    ]);
  });
});

describe("the words of a share", () => {
  it("says the count, the margin and the target", () => {
    expect(tallyText(t, { compared: 8, agreeing: 3 })).toBe("3 of 8");
    expect(marginText(t, { compared: 8, agreeing: 3, low: 0.137, high: 0.694 }, 80, "en")).toBe("38% (3 of 8). With this many, the true share is likely between 14% and 69%. Target: 80%.");
    expect(marginText(t, { compared: 0, agreeing: 0, low: null, high: null }, 80, "en")).toBe("Nothing compared yet.");
    expect(rangeText({ low: 0.137, high: 0.694 }, "en")).toBe("14–69%");
    expect(rangeText({ low: 0.996, high: 1 }, "en")).toBe("100%");
    expect(rangeText({ low: null, high: null }, "en")).toBe("");
  });
});
