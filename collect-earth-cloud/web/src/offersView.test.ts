import { describe, expect, it } from "vitest";
import type { MyOffer, OfferRow } from "./api";
import { myOfferText, offerAddedText, offerRowText } from "./offersView";
import { translator } from "./i18n";

const t = translator("en");
const row: OfferRow = { id: "o1", userId: "u1", username: "ana", role: "reviewer", offeredBy: "maria", createdAt: 0 };
const mine: MyOffer = { id: "o1", projectId: "p1", projectName: "Forest 2026", role: "operator", offeredBy: "maria", createdAt: 0 };

describe("people added by name, waiting to accept", () => {
  it("are listed with their role and who added them, when that account is still there", () => {
    expect(offerRowText(t, row)).toBe("ana, as Reviewer, added by maria");
    expect(offerRowText(t, { ...row, offeredBy: null })).toBe("ana, as Reviewer");
  });

  it("say after adding whether an email went", () => {
    expect(offerAddedText(t, { offer: row, mailed: true })).toContain("ana was added and gets an email");
    expect(offerAddedText(t, { offer: row, mailed: false })).toMatch(/^ana was added\. They join once they accept/);
  });

  it("are asked of the person with the project, the role and who added them", () => {
    expect(myOfferText(t, mine)).toBe("maria added you to the project “Forest 2026” as Collector.");
    expect(myOfferText(t, { ...mine, offeredBy: null })).toBe("You were added to the project “Forest 2026” as Collector.");
  });
});
