import { describe, expect, it } from "vitest";
import { translator } from "./i18n";
import { saveView } from "./saveView";

const t = translator("en");

describe("the save message of the form", () => {
  const key = (...args: Parameters<typeof saveView>) => saveView(...args).key;

  it("says saved on this computer in a local project, or one not known", () => {
    expect(saveView("saved", false, false, null)).toEqual({ key: "entry.save.saved", icon: "saved", color: "success" });
    expect(key("saved", false, null, null)).toBe("entry.save.saved");
    // A local project's record is never said to be sent
    expect(key("saved", false, false, "sent")).toBe("entry.save.saved");
    expect(t("entry.save.saved")).toBe("Saved on this computer");
  });

  it("says sent in a cloud project only once the record is", () => {
    expect(key("saved", false, true, null)).toBe("entry.save.saved");
    expect(saveView("saved", false, true, "pending")).toEqual({ key: "entry.save.waiting", icon: "waiting", color: "default" });
    expect(key("saved", false, true, "local")).toBe("entry.save.waiting");
    expect(saveView("saved", false, true, "sent")).toEqual({ key: "entry.save.sent", icon: "sent", color: "success" });
    expect(saveView("saved", false, true, "failed")).toEqual({ key: "entry.save.notSent", icon: "notSent", color: "warning" });
    expect([t("entry.save.waiting"), t("entry.save.sent"), t("entry.save.notSent")])
      .toEqual(["Saved on this computer · waiting to send", "Saved and sent to the cloud", "Saved on this computer · not sent yet"]);
  });

  it("keeps the states before the save, whatever the sending", () => {
    expect(key("unsaved", false, true, "sent")).toBe("entry.save.unsaved");
    expect(key("saving", false, true, "sent")).toBe("entry.save.saving");
    expect(key("idle", false, true, "sent")).toBe("entry.save.idle");
    expect(saveView("error", false, true, "sent")).toEqual({ key: "entry.save.error", icon: "error", color: "error" });
    expect(key("error", true, false, null)).toBe("entry.save.retrying");
  });
});
