import { describe, expect, it } from "vitest";
import { ApiError } from "./apiClient";
import { actionOf, comingSoon, errorText, operatorRequired, quitServer, windowTitle } from "./appBar";
import type { AppInfo } from "./appInfo";
import { appMenus } from "./menus";

const info = (operator: string | null, cloud = false): AppInfo =>
  ({ project: "p", operator, language: "en", version: "2.0.0", cloud, cloudLoginNeeded: false, errorsShown: false, surveyGuide: false, manual: false, build: null, java: null, languages: [], client: false });

describe("app bar", () => {
  it("shows every entry that does nothing yet as coming soon", () => {
    const items = appMenus({ surveyGuide: true }).flatMap((m) => m.items);
    // Every entry of the Swing menu bar is built now: nothing is coming soon. One disabled with a reason (the cloud
    // sync status of a local project, sending records outside a cloud project) is not coming soon either: it says why instead
    expect(items.filter((i) => comingSoon(i) && !i.disabledReason).map((i) => i.id)).toEqual([]);
    expect(items.filter((i) => i.disabledReason).map((i) => i.id)).toEqual(["cloudStatus", "sendToCloud"]);
    expect(items.filter((i) => !comingSoon(i)).map((i) => i.id)).toEqual([
      "importCep", "projects", "plotFiles", "switchPerson", "cloudSignIn", "joinCloud", "language", "quit", "export", "import",
      "analyse", "lulucf", "loadKml", "dataFolder", "myDashboard", "missingPlots", "divideCsv", "deletePlots", "properties",
      "surveyGuide", "showAround", "whatChanged", "manual", "support", "log", "showExceptions", "tips", "updates", "disclaimer", "about"]);
    // An entry menus.ts does not enable, or this file has no action for, is not offered
    expect(comingSoon({ id: "fly", label: "x", enabled: true })).toBe(true);
    expect(comingSoon({ id: "quit", label: "x", enabled: false })).toBe(true);
  });

  it("dispatches an entry to its action, and nothing for the others", () => {
    expect(actionOf({ id: "quit", label: "x", enabled: true })).toBe("quit");
    expect(actionOf({ id: "properties", label: "x", enabled: true })).toBe("settings");
    expect(actionOf({ id: "export", label: "x", enabled: true })).toBe("export");
    expect(actionOf({ id: "about", label: "x", enabled: false })).toBeNull();
    // Not a property of every object
    expect(actionOf({ id: "constructor", label: "x", enabled: true })).toBeNull();
  });

  it("asks for the operator, without a way out, only once the app is known to have none", () => {
    expect(operatorRequired(null)).toBe(false);
    expect(operatorRequired(info("Jane Doe"))).toBe(false);
    expect(operatorRequired(info(null))).toBe(true);
    expect(operatorRequired(info(""))).toBe(true);
    expect(operatorRequired(info("   "))).toBe(true);
    // In cloud mode the operator is the user logged in: the cloud login is asked for instead (cloudLoginNeeded)
    expect(operatorRequired(info(null, true))).toBe(false);
  });

  it("titles the window as the Swing window did", () => {
    const texts = { app: "Collect Earth", noSurvey: " - No survey loaded", cloud: " [Cloud project]" };
    expect(windowTitle(null, texts)).toBe("Collect Earth");
    expect(windowTitle(info("x"), texts)).toBe("Collect Earth - p");
    expect(windowTitle(info("x", true), texts)).toBe("Collect Earth - p [Cloud project]");
    expect(windowTitle({ ...info("x"), project: null }, texts)).toBe("Collect Earth - No survey loaded");
  });

  it("takes a server gone before it answered for a server that quit", async () => {
    await expect(quitServer(() => Promise.resolve(undefined))).resolves.toBeUndefined();
    await expect(quitServer(() => Promise.reject(new ApiError("network", "Failed to fetch", 0)))).resolves.toBeUndefined();
    await expect(quitServer(() => Promise.reject(new ApiError("http.500", "Boom", 500)))).rejects.toThrow("Boom");
  });
});

describe("errorText", () => {
  it("says the server could not be reached, rather than the browser's words", () => {
    expect(errorText(new ApiError("network", "Failed to fetch", 0), "Unreachable")).toBe("Unreachable");
    expect(errorText(new ApiError("operator.length", "Too short", 400), "Unreachable")).toBe("Too short");
    expect(errorText(new Error("Boom"), "Unreachable")).toBe("Boom");
  });
});
