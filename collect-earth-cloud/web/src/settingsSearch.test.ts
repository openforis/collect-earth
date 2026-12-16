import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CATALOGUES } from "./i18n/all";
import { translator, type MessageKey } from "./i18n";
import { PROJECT_VIEWS, type ProjectTab } from "./router";
import { SETTING_PLACES } from "./settingsIndex";
import { excerpt, folded, isReachable, searchSettings, searchWords, type SearchContext, type SettingPlace } from "./settingsSearch";

const en = translator("en");
const where = (place: SettingPlace) => `${place.tab}${place.view ? ` › ${place.view}` : ""}`;
const coordinator: SearchContext = { role: "admin", local: false, ai: true };
const find = (query: string, context = coordinator, language = "en") => {
  const t = translator(language);
  return searchSettings(SETTING_PLACES, query, context, (k) => t(k), where);
};
const ids = (query: string, context = coordinator, language = "en") => find(query, context, language).map((m) => m.place.id);

describe("the words of a search", () => {
  it("are found whatever their case and accents", () => {
    expect(folded("  Clé  de la Parcelle ")).toBe("cle de la parcelle");
    expect(searchWords("Plot layout, imagery")).toEqual(["plot", "layout", "imagery"]);
    expect(searchWords("   ")).toEqual([]);
  });

  it("show the text around what was found", () => {
    const text = "A long text that says a great many things before it talks about the imagery windows that open beside the plot, and more after.";
    const cut = excerpt(text, ["imagery"]);
    expect(cut).toContain("imagery windows");
    expect(cut.startsWith("…")).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(92);
    expect(excerpt("Short.", ["x"])).toBe("Short.");
  });
});

describe("the project's settings search", () => {
  it("finds a setting by its name, best match first", () => {
    expect(ids("imagery")[0]).toBe("setup-imagery");
    expect(ids("plot layout")[0]).toBe("setup-layout");
    expect(ids("deadline")[0]).toBe("settings-progress");
    expect(ids("ai assistant")).toEqual(expect.arrayContaining(["setup-ai", "ai-title"]));
    expect(ids("delete")).toContain("setup-delete");
    expect(ids("invite")[0]).toBe("people-invite");
  });

  it("finds a setting by what its card says of it, and shows that text", () => {
    // the Imagery card names Google Earth Engine; Planet is a switch of it
    const planet = find("planet");
    expect(planet.map((m) => m.place.id)).toContain("setup-imagery");
    expect(planet.find((m) => m.place.id === "setup-imagery")?.detail).toMatch(/planet/i);
    // all the words must be there: none is ignored
    expect(ids("imagery nothingofthekind")).toEqual([]);
  });

  it("says where each one is", () => {
    const t = (k: MessageKey) => en(k);
    const [first] = searchSettings(SETTING_PLACES, "imagery", coordinator, t, (p) => `${t(`tab.${p.tab}` as MessageKey)} › ${t(`view.${p.tab}.${p.view}` as MessageKey)}`);
    expect(first.where).toBe(`${en("tab.setup")} › ${en("view.setup.layout")}`);
  });

  it("finds in the language chosen", () => {
    expect(ids("imágenes", coordinator, "es")).toContain("setup-imagery");
    expect(ids("date limite", coordinator, "fr")).toContain("settings-progress");
    expect(ids("imagerie", coordinator, "fr")).toContain("setup-imagery");
    expect(ids("goruntu", coordinator, "tr")).toContain("setup-imagery");
  });

  it("finds each word of the field's example in every language", async () => {
    for (const language of Object.keys(CATALOGUES)) {
      const t = translator(language);
      for (const word of t("settingsSearch.placeholder").replace(/…$/, "").split(",")) {
        expect(ids(word.trim(), coordinator, language).length, `${language}: ${word}`).toBeGreaterThan(0);
      }
    }
  });

  it("offers a reviewer only their tabs, and Collect Earth's own dashboard only what it has", () => {
    const reviewer: SearchContext = { role: "reviewer", local: false, ai: true };
    for (const m of find("e", reviewer)) expect(["progress", "map", "quality", "training"]).toContain(m.place.tab);
    expect(ids("delete", reviewer)).toEqual([]);
    const local: SearchContext = { role: "admin", local: true, ai: false };
    expect(ids("invite", local)).toEqual([]);
    expect(ids("deadline", local)[0]).toBe("settings-progress");
    expect(ids("survey health", local)).toContain("health-title");
    expect(ids("survey health")).not.toContain("health-title");
  });

  it("offers the AI assistant's cards only where the server has it", () => {
    expect(ids("ai assistant", { ...coordinator, ai: false })).not.toEqual(expect.arrayContaining(["setup-ai"]));
    expect(ids("ai assistant", { ...coordinator, ai: false })).not.toEqual(expect.arrayContaining(["ai-title"]));
  });

  it("finds what moved where it is now", () => {
    expect(find("give plots")[0].place).toMatchObject({ id: "people-list", tab: "people" });
    expect(find("divide the project")[0].place).toMatchObject({ id: "project-plots-title", tab: "people" });
    expect(find("copy this project")[0].place).toMatchObject({ id: "setup-copy", view: "project" });
    expect(find("backup")[0].place).toMatchObject({ id: "data-backup", view: "export" });
    expect(find("working alone")[0].place).toMatchObject({ id: "plots-standalone", view: "plots" });
    expect(ids("uncertainty")).toContain("data-analysis");
  });

  it("gives nothing for nothing typed, and at most twelve", () => {
    expect(find("")).toEqual([]);
    expect(find("e").length).toBeLessThanOrEqual(12);
  });
});

describe("the places searched", () => {
  const src = fileURLToPath(new URL(".", import.meta.url));
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith(".tsx")) files.push(readFileSync(path, "utf8"));
    }
  };
  walk(src);
  const code = files.join("\n");

  it("are each marked on their page", () => {
    const missing = SETTING_PLACES.filter(({ id }) => {
      const figures = id.startsWith("quality-figures-") && code.includes("data-setting={`quality-figures-${id}`}");
      return !figures && !new RegExp(`(data-setting|anchor|id)(=|: )"${id}"`).test(code);
    });
    expect(missing.map((p) => p.id)).toEqual([]);
  });

  it("are on a tab and a view the project has, each one once", () => {
    const keys = new Set<string>();
    for (const place of SETTING_PLACES) {
      const views = (PROJECT_VIEWS as Partial<Record<ProjectTab, readonly string[]>>)[place.tab];
      if (place.view !== undefined) expect(views, `${place.id}: ${place.tab} has no views`).toContain(place.view);
      const key = `${place.tab}/${place.view ?? ""}/${place.id}`;
      expect(keys.has(key), key).toBe(false);
      keys.add(key);
      expect(isReachable(place, coordinator) || isReachable(place, { role: "admin", local: true, ai: false })).toBe(true);
    }
  });

  it("are named in every language", () => {
    for (const [language, catalogue] of Object.entries(CATALOGUES)) {
      for (const place of SETTING_PLACES) {
        for (const key of [place.title, ...(place.words ?? [])]) {
          expect((catalogue as Record<string, string>)[key], `${language}: ${key}`).toBeTruthy();
          // shown as it is in the results: no text with values to fill in
          expect((catalogue as Record<string, string>)[key], `${language}: ${key}`).not.toContain("{");
        }
      }
    }
  });
});
