import { describe, expect, it } from "vitest";
import type { ActivityPage, LogItem } from "./api";
import { answerLabel, dailyCsv, dayAfterMs, dayStartMs, decisionsCsv, differencesCsv, isIsoWeek, isoWeekOf, logPlotOf, logSentence, logSentenceParts, shiftWeek, weekMonday, weekRangeText, weeklyNotForRole } from "./activityView";
import { ApiError, errorMessageKey } from "./api";
import { csvText } from "./csv";
import { translator } from "./i18n";

const t = translator("en");
const fr = translator("fr");
const page: Pick<ActivityPage, "people" | "files"> = {
  people: { u1: { name: "ana", removed: false }, u2: { name: "ben", removed: true }, u3: { name: null, removed: true } },
  files: { f1: "north.csv", f2: null },
};
const record = (change: Extract<LogItem, { type: "record" }>["change"], assessment: "main" | "check" | "other" = "main"): LogItem => ({
  type: "record",
  id: "r1",
  at: 0,
  receivedAt: 0,
  person: "maria",
  change,
  plot: "17",
  name: "17",
  assessment,
  round: "2025",
});
const audit = (action: string, details: Record<string, string | number | boolean | null>, person: string | null = "ana"): LogItem => ({
  type: "audit",
  id: "a1",
  at: 0,
  person,
  action,
  details,
  ...(typeof details.plot === "string" ? { plotName: details.plot } : {}),
});

describe("the log's sentences", () => {
  it("split around the plot, which becomes the link", () => {
    expect(logSentenceParts(t, record("submitted"), page, "en")).toEqual({ before: "maria submitted plot ", plot: "17", after: "" });
    expect(logSentenceParts(t, record("created"), page, "en")).toEqual({ before: "maria started plot ", plot: "17", after: " (saved, not submitted)" });
    expect(logSentenceParts(t, audit("invite.revoked", {}), page, "en").plot).toBeNull();
  });
  it("someone added by name is named as they are, joined or not", () => {
    expect(logSentence(t, audit("offer.created", { userId: "u2", role: "reviewer" }), page, "en")).toBe("ana added ben as Reviewer, waiting for them to accept");
    expect(logSentence(t, audit("offer.created", { userId: "u3", role: "operator" }), page, "en")).toBe("ana added someone whose account was deleted as Collector, waiting for them to accept");
    expect(logSentence(t, audit("offer.accepted", { userId: "u1", role: "operator" }), page, "en")).toBe("ana accepted to join the project");
    expect(logSentence(t, audit("offer.declined", {}, "ben"), page, "en")).toBe("ben declined to join the project");
    expect(logSentence(t, audit("offer.cancelled", {}), page, "en")).toBe("ana took back adding someone");
  });
  it("an IPCC export is named by its file (an older entry, without the name, as before)", () => {
    expect(logSentence(t, audit("export.downloaded", { kind: "ipcc", file: "matrix", name: "LU_Matrixes.xlsx", plots: 2 }), page, "en")).toBe("ana downloaded the IPCC export LU_Matrixes.xlsx");
    expect(logSentence(t, audit("export.downloaded", { kind: "ipcc", file: "matrix", plots: 2 }), page, "en")).toBe("ana downloaded an IPCC export");
  });
  it("a correction names its plot and says where it was made, and opens the plot's page as a decision does", () => {
    const corrected = audit("correction.saved", { plot: "2968,1" }, "omar");
    expect(logSentenceParts(t, corrected, page, "en")).toEqual({ before: "omar corrected plot ", plot: "2968,1", after: " in Collect Earth" });
    expect(logPlotOf(corrected)).toBe("2968,1");
    expect(logPlotOf(audit("decision.set", { plot: "17", decision: "check" }))).toBe("17");
    expect(logPlotOf(record("submitted"))).toBe("17");
    expect(logPlotOf(audit("invite.revoked", {}))).toBeNull();
  });
  it("what Collect Earth did, with the id the collector sees; checks named for coordinators", () => {
    expect(logSentence(t, record("submitted"), page, "en")).toBe("maria submitted plot 17");
    expect(logSentence(t, record("resubmitted"), page, "en")).toBe("maria submitted plot 17 again");
    expect(logSentence(t, record("created"), page, "en")).toBe("maria started plot 17 (saved, not submitted)");
    expect(logSentence(t, record("updated"), page, "en")).toBe("maria saved plot 17 again, not submitted");
    expect(logSentence(t, record("unsubmitted"), page, "en")).toBe("maria changed plot 17 after submitting it (not submitted now)");
    expect(logSentence(t, record("deleted"), page, "en")).toBe("maria deleted plot 17");
    expect(logSentence(t, record("submitted", "check"), page, "en")).toBe("maria submitted the quality check of plot 17");
    expect(logSentence(t, record("submitted", "other"), page, "en")).toBe("maria submitted plot 17 (round 2025)");
  });

  it("what coordinators did, ids named as they are now; removed people and files say so", () => {
    expect(logSentence(t, audit("csv.uploaded", { csvFileId: "f1", plots: 1200 }), page, "en")).toBe("ana uploaded the plot file north.csv (1,200 plots)");
    expect(logSentence(t, audit("csv.uploaded", { csvFileId: "f2", plots: 3 }), page, "en")).toBe("ana uploaded the plot file a plot file since removed (3 plots)");
    expect(logSentence(t, audit("division.applied", { csvFileId: "f1", mode: "equal", people: 3, plots: 90 }), page, "en")).toBe("ana divided north.csv between 3 people");
    // over the project's plots (one set of plots): no file named
    expect(logSentence(t, audit("division.applied", { scope: "project", mode: "even", people: 4, plots: 900 }), page, "en")).toBe("ana divided the project’s plots between 4 people");
    expect(logSentence(t, audit("plots.moved", { scope: "project", fromUserId: "u1", toUserId: "u1", moved: 7 }), page, "en")).toBe("ana moved 7 of the project’s plots from ana to ana");
    expect(logSentence(t, audit("plots.taken", { count: 50 }), page, "en")).toBe("ana took 50 of the project’s plots to assess");
    expect(logSentence(t, audit("plots.taken", { count: 5, toUserId: "u1" }), page, "en")).toBe("ana gave 5 of the project’s plots to ana");
    expect(logSentence(fr, audit("plots.taken", { count: 1 }), page, "fr")).toBe("ana a pris 1 parcelle du projet à évaluer");
    expect(logSentence(t, audit("member.removed", { userId: "u2" }), page, "en")).toBe("ana removed ben (no longer in the project) from the project");
    expect(logSentence(t, audit("member.role", { userId: "u1", role: "reviewer" }), page, "en")).toBe("ana made ana a Reviewer");
    expect(logSentence(t, audit("member.signed_out", { userId: "u1" }), page, "en")).toBe("ana signed ana out everywhere");
    // the downloads that leave the plots' places out say so
    expect(logSentence(t, audit("export.downloaded", { records: 3, coordinates: false }), page, "en")).toBe("ana downloaded the data without the plots' locations (3 records)");
    expect(logSentence(t, audit("export.downloaded", { kind: "analysis", records: 3, coordinates: true }), page, "en")).toBe("ana downloaded the stand-alone analysis file");
    expect(logSentence(t, audit("export.downloaded", { kind: "analysis", records: 3, coordinates: false }), page, "en")).toBe("ana downloaded the stand-alone analysis file, without the plots' locations");
    // anonymising says how many records, never whose
    expect(logSentence(t, audit("member.anonymized", { records: 120 }), page, "en")).toBe("ana anonymised a former member (120 records)");
    expect(logSentence(t, audit("member.anonymized", { records: 1 }), page, "en")).toBe("ana anonymised a former member (1 record)");
    // giving a typed name's plots names the person, never the typed name
    expect(logSentence(t, audit("records.given", { records: 12, kept: 0, userId: "u1" }), page, "en")).toBe("ana gave 12 records under a typed name to ana");
    expect(logSentence(t, audit("records.given", { records: 1, kept: 0, userId: "u1" }), page, "en")).toBe("ana gave 1 record under a typed name to ana");
    expect(logSentence(t, audit("member.excluded", { userId: "u1", excluded: true }), page, "en")).toBe("ana left ana out of the results");
    expect(logSentence(t, audit("member.excluded", { userId: "u1", excluded: false }), page, "en")).toBe("ana put ana back in the results");
    expect(logSentence(t, audit("plots.moved", { csvFileId: "f1", fromUserId: "u3", toUserId: "u1", moved: 4 }), page, "en")).toBe(
      "ana moved 4 plots of north.csv from someone whose account was deleted to ana",
    );
    expect(logSentence(t, audit("plots.rebalanced", { csvFileId: "f1", people: 3, moved: 1250 }), page, "en")).toBe(
      "ana shared again the plots left of north.csv between 3 people (plots moved: 1,250)",
    );
    expect(logSentence(fr, audit("plots.rebalanced", { csvFileId: "f1", people: 2, moved: 0 }), page, "fr")).toBe(
      "ana a repartagé les parcelles restantes de north.csv entre 2 personnes (parcelles passées : 0)",
    );
    expect(logSentence(t, audit("decision.set", { plot: "17", decision: "check" }), page, "en")).toBe("ana decided plot 17: Check is right");
    expect(logSentence(t, audit("decision.bulk", { count: 12, decision: "first" }), page, "en")).toBe("ana decided 12 plots at once: First is right");
    expect(logSentence(t, audit("settings.changed", { setting: "ai", enabled: true }), page, "en")).toBe("ana turned the AI assistant on");
    expect(logSentence(t, audit("export.downloaded", { kind: "daily", rows: 3 }), page, "en")).toBe("ana downloaded the daily activity");
    expect(logSentence(t, audit("export.downloaded", { records: 50 }), page, "en")).toBe("ana downloaded the data (50 records)");
    expect(logSentence(t, audit("export.downloaded", { kind: "collect-backup", rows: 4, rounds: "all" }), page, "en")).toBe("ana downloaded the Collect Earth backup");
    expect(logSentence(t, audit("export.downloaded", { kind: "ipcc", file: "matrix", plots: 3 }), page, "en")).toBe("ana downloaded an IPCC export");
    expect(logSentence(t, audit("export.downloaded", { kind: "collect-backup", rows: 4, rounds: "all", completed: false }), page, "en")).toBe("ana's download of the Collect Earth backup stopped before the end");
    expect(logSentence(t, audit("export.downloaded", { kind: "collect-backup", rows: 4, rounds: "all", format: "collect" }), page, "en")).toBe("ana downloaded the OpenForis Collect backup");
    expect(logSentence(t, audit("cep.replaced", {}, null), page, "en")).toBe("Someone no longer in the project uploaded a new project file");
    expect(logSentence(t, audit("project.imported", { source: "ceo", ceoProjectId: 2616, questions: 29 }), page, "en")).toBe("ana made this project from Collect Earth Online project 2616");
    expect(logSentence(t, audit("project.imported", { source: "ceo", ceoProjectId: null }), page, "en")).toBe("ana made this project from a Collect Earth Online project");
    expect(logSentence(t, audit("project.imported", { source: "collect-earth", records: 12 }), page, "en")).toBe("ana imported records from Collect Earth (12)");
    expect(logSentence(t, audit("link.created", { linkId: "l1", label: "For the donor" }), page, "en")).toBe("ana made a progress link (For the donor)");
    expect(logSentence(t, audit("link.created", { linkId: "l1", label: "" }), page, "en")).toBe("ana made a progress link");
    expect(logSentence(t, audit("link.revoked", { linkId: "l1", label: "For the donor" }), page, "en")).toBe("ana revoked the progress link (For the donor)");
    expect(logSentence(t, audit("link.revoked", { linkId: "l1" }), page, "en")).toBe("ana revoked a progress link");    expect(logSentence(t, audit("sampling.drawn", { automatic: false, drawn: 1200 }), page, "en")).toBe("ana drew plots for checks (1,200 plots)");
    expect(logSentence(t, audit("sampling.drawn", { automatic: true, drawn: 3 }, null), page, "en")).toBe("Plots drawn automatically for checks (3 plots)");
    expect(logSentence(t, audit("settings.changed", { setting: "sampling" }), page, "en")).toBe("ana changed the automatic checks settings");
    expect(logSentence(t, audit("settings.changed", { setting: "plotLayout" }), page, "en")).toBe("ana changed the plot layout settings");
    expect(logSentence(t, audit("survey.edited", { changes: 3 }), page, "en")).toBe("ana changed the survey's words (changes: 3)");
    expect(logSentence(t, audit("survey.edited", { restored: true }), page, "en")).toBe("ana brought back an earlier version of the survey");
    expect(logSentence(t, audit("settings.changed", { setting: "imagery" }), page, "en")).toBe("ana changed the imagery window settings");
    expect(logSentence(t, audit("settings.changed", { setting: "status", from: "active", status: "closed" }), page, "en")).toBe("ana set the project's status to closed");
    expect(logSentence(t, audit("settings.changed", { setting: "copy", from: "Bolivia 2026" }), page, "en")).toBe("ana made this project as a copy of “Bolivia 2026”");
    expect(logSentence(t, audit("reference.changed", { csvFileId: "f1", added: 20, removed: 0 }), page, "en")).toBe("ana marked plots of north.csv as reference plots (20 plots)");
    expect(logSentence(t, audit("reference.changed", { csvFileId: null, added: 0, removed: 3 }), page, "en")).toBe("ana removed reference plots (3 plots)");
    expect(logSentence(t, audit("reference.changed", { external: "uploaded", plots: 120 }), page, "en")).toBe("ana uploaded reference answers for 120 plots");
    expect(logSentence(t, audit("reference.changed", { external: "deleted" }), page, "en")).toBe("ana deleted the reference answers");
  });

  it("a count of 1 is singular; a rename says the new name when the log has it", () => {
    expect(logSentence(t, audit("sampling.drawn", { automatic: false, drawn: 1 }), page, "en")).toBe("ana drew 1 plot for checks");
    expect(logSentence(t, audit("sampling.drawn", { automatic: true, drawn: 1 }, null), page, "en")).toBe("1 plot drawn automatically for checks");
    expect(logSentence(t, audit("csv.uploaded", { csvFileId: "f1", plots: 1 }), page, "en")).toBe("ana uploaded the plot file north.csv (1 plot)");
    expect(logSentence(t, audit("reference.changed", { csvFileId: "f1", added: 1, removed: 0 }), page, "en")).toBe("ana marked 1 plot of north.csv as a reference plot");
    expect(logSentence(t, audit("training.changed", { setId: "s1", change: "golden", name: "Week 1" }), page, "en")).toBe("ana set the expected answers of the training set Week 1");
    expect(logSentence(t, audit("training.synced", { records: 3 }), page, "en")).toBe("ana's Collect Earth sent training plots (3)");
    expect(logSentence(t, audit("export.downloaded", { kind: "training_scores", completed: true }), page, "en")).toBe("ana downloaded the scores of a training set");
    expect(logSentence(t, audit("training.changed", { setId: "s1", change: "odd", name: "Week 1" }), page, "en")).toBe("ana changed the training set Week 1");
    expect(logSentence(t, audit("training.changed", { setId: "s1", change: "finished", name: "Week 1", records: 40 }), page, "en")).toBe("ana finished the training Week 1: its answers were deleted");
    expect(logSentence(t, audit("reference.changed", { added: 0, removed: 1 }), page, "en")).toBe("ana removed 1 reference plot");
    expect(logSentence(t, audit("export.downloaded", { records: 1 }), page, "en")).toBe("ana downloaded the data (1 record)");
    expect(logSentence(t, audit("division.applied", { csvFileId: "f1", mode: "equal", people: 1 }), page, "en")).toBe("ana divided north.csv: all of it to one person");
    expect(logSentence(t, audit("csv.uploaded", { csvFileId: "f1", plots: 1 }), page, "en", { local: true })).toBe("Collect Earth sent the plot file north.csv (1 plot)");
    expect(logSentence(t, audit("settings.changed", { setting: "name", name: "Bolivia 2027" }), page, "en")).toBe("ana renamed the project “Bolivia 2027”");
    expect(logSentence(t, audit("settings.changed", { setting: "name" }), page, "en")).toBe("ana renamed the project");
    expect(logSentence(t, audit("settings.changed", { setting: "name", name: "Bolivia 2027" }), page, "en", { local: true })).toBe("You renamed the project “Bolivia 2027”");
    for (const lang of ["es", "fr", "pt", "tr"]) {
      expect(logSentence(translator(lang), audit("settings.changed", { setting: "name", name: "X" }), page, lang), lang).toContain("X");
      expect(logSentence(translator(lang), audit("sampling.drawn", { drawn: 1 }), page, lang), lang).not.toMatch(/parcel(a|le)s/);
    }
  });

  it("the weekly summary: a refusal for the role and a week that does not exist are said plainly", () => {
    expect(weeklyNotForRole(new ApiError(403, "forbidden", null))).toBe(true);
    expect(weeklyNotForRole(new ApiError(500, "server_error", null))).toBe(false);
    expect(weeklyNotForRole(new Error("x"))).toBe(false);
    expect(t("weekly.notForRole")).not.toMatch(/try again/i);
    expect(errorMessageKey(new ApiError(404, "no_such_week", null))).toBe("weekly.noSuchWeek");
  });

  it("es, fr and pt: a plot's sentence agrees with the plot, a check's with the check", () => {
    const es = translator("es");
    expect(logSentence(es, record("created"), page, "es")).toBe("maria empezó la parcela 17 (guardada, sin enviar)");
    expect(logSentence(es, record("created", "check"), page, "es")).toBe("maria empezó el control de calidad de la parcela 17 (guardado, sin enviar)");
    expect(logSentence(fr, record("unsubmitted", "check"), page, "fr")).toBe("maria a modifié le contrôle de qualité de la parcelle 17 après l'avoir envoyé (plus envoyé)");
    expect(logSentence(fr, record("unsubmitted"), page, "fr")).toBe("maria a modifié la parcelle 17 après l'avoir envoyée (plus envoyée)");
    expect(logSentence(translator("pt"), record("updated", "check"), page, "pt")).toBe("maria salvou de novo o controle de qualidade da parcela 17, sem enviá-lo");
    expect(logSentence(es, record("submitted", "other"), page, "es")).toBe("maria envió la parcela 17 (ronda 2025)");
  });

  it("every language has every sentence (no key shown as is)", () => {
    for (const lang of ["es", "fr", "pt", "tr"]) {
      const tr = translator(lang);
      for (const item of [record("submitted", "check"), audit("plots.moved", { csvFileId: "f1", fromUserId: "u2", toUserId: "u1", moved: 4 }), audit("settings.changed", { setting: "progress" }), audit("settings.changed", { setting: "sampling" }), audit("sampling.drawn", { automatic: true, drawn: 2 }), audit("sampling.drawn", { drawn: 2 }), audit("reference.changed", { csvFileId: "f1", added: 2 }), audit("reference.changed", { removed: 2 })]) {
        const s = logSentence(tr, item, page, lang);
        expect(s, lang).not.toMatch(/activity\.|\{/);
      }
    }
  });
});

describe("weeks in the browser's calendar", () => {
  it("ISO weeks, their Monday, the week before and after across years", () => {
    expect(isoWeekOf("2026-11-02")).toBe("2026-W45");
    expect(isoWeekOf("2027-01-01")).toBe("2026-W53");
    expect(weekMonday("2026-W45")).toBe("2026-11-02");
    expect(weekMonday("2025-W01")).toBe("2024-12-30");
    // A week as days in the viewer's language (the account page's "last sent").
    expect(weekRangeText("2026-W44", "en")).toMatch(/Oct 26\s*–\s*Nov 1, 2026/);
    expect(weekRangeText("2026-W44", "es")).toMatch(/26 oct.*1 nov.*2026/);
    expect(weekRangeText("2025-W01", "fr")).toMatch(/30 déc\. 2024\s*–\s*5 janv\. 2025/);
    expect(shiftWeek("2026-W53", 1)).toBe("2027-W01");
    expect(shiftWeek("2027-W01", -1)).toBe("2026-W53");
    expect(isIsoWeek("2026-W53")).toBe(true);
    expect(isIsoWeek("2025-W53")).toBe(false);
    expect(isIsoWeek("2026-W00")).toBe(false);
  });

  it("a day's bounds are local midnights", () => {
    const start = new Date(dayStartMs("2026-03-29"));
    expect([start.getFullYear(), start.getMonth(), start.getDate(), start.getHours()]).toEqual([2026, 2, 29, 0]);
    const end = new Date(dayAfterMs("2026-03-29"));
    expect([end.getMonth(), end.getDate(), end.getHours()]).toEqual([2, 30, 0]);
  });
});

describe("the downloads' CSV: one writer, formulas escaped, the person's separators", () => {
  it("text a spreadsheet would run as a formula gets a quote mark; Spanish uses ; and a decimal comma", () => {
    expect(csvText(["a", "b"], [["=cmd()", 1.5], ["+1", "@x"], ["-2", "a;b"]], "en")).toBe("a,b\r\n'=cmd(),1.5\r\n'+1,'@x\r\n'-2,a;b\r\n");
    expect(csvText(["a", "b"], [["=cmd()", 1.5], ["x,y", "a;b"]], "es")).toBe("a;b\r\n'=cmd();1,5\r\nx,y;\"a;b\"\r\n");
  });

  it("daily activity, decisions and differences", () => {
    expect(dailyCsv(t, [{ date: "2026-10-26", person: "=maria", plots: 2, checks: 0, submittedAgain: 1, drafts: 3, reopened: 0, deleted: 0 }], "en").split("\r\n")[1]).toBe(
      "2026-10-26,'=maria,2,0,1,3,0,0",
    );
    const decisions = decisionsCsv(fr, [{ plot: "17", name: "17", decision: "recheck", comment: "@look", decidedBy: "ana", decidedAt: 0, byAssessor: null, bulk: true }], () => "2026-11-01 10:00", "fr");
    expect(decisions.split("\r\n")[1]).toBe(`17;${fr("quality.decision.recheck")};'@look;ana;2026-11-01 10:00;;${fr("activity.csv.yes")}`);
    const options = { lu: [{ code: "F", label: "Forest" }] };
    expect(answerLabel(options, "lu", "F")).toBe("Forest (F)");
    expect(answerLabel(options, "lu", "X")).toBe("X");
    const diffs = differencesCsv(t, { rows: [{ plot: "1", name: "1", first: "maria", check: "ben", latest: true, decision: null, key: "lu", firstAnswer: "F", checkAnswer: "C", status: "differs" as const }], labels: { lu: "Land use" }, options, numbers: [] }, "en");
    expect(diffs.split("\r\n")[1]).toBe("1,maria,ben,Land use,Forest (F),C,");
    // A number question's answers are numbers (the language's decimal), text stays escaped text.
    const data = {
      rows: [
        { plot: "2", name: "2", first: "ana", check: "ben", latest: true, decision: null, key: "cover", firstAnswer: "12.5", checkAnswer: "-3", status: "differs" as const },
        { plot: "3", name: "3", first: "ana", check: "ben", latest: true, decision: null, key: "notes", firstAnswer: "-3", checkAnswer: "=x", status: "differs" as const },
        { plot: "4", name: "4", first: "ana", check: "ben", latest: true, decision: null, key: null, firstAnswer: null, checkAnswer: null, status: "gone" as const },
      ],
      labels: { cover: "Cover", notes: "Notes" },
      options: {},
      numbers: ["cover"],
    };
    const es = differencesCsv(translator("es"), data, "es").split("\r\n");
    expect(es[1]).toBe("2;ana;ben;Cover;12,5;-3;");
    expect(es[2]).toBe("3;ana;ben;Notes;'-3;'=x;");
    // A pair whose record is gone since the figures says so instead of being left out.
    expect(es[3]).toBe(`4;ana;ben;${translator("es")("activity.csv.gone")};;;`);
  });
});
