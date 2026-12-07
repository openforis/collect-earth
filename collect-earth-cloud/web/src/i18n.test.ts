import { describe, expect, it } from "vitest";
import { LANGUAGES, pickLanguage, translator, type MessageKey } from "./i18n";
import { CATALOGUES } from "./i18n/all";

const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join(",");

describe("translations", () => {
  const english = Object.keys(CATALOGUES.en).sort();

  it.each(LANGUAGES)("%s has exactly the English keys, none empty", (language) => {
    const catalogue = CATALOGUES[language];
    expect(Object.keys(catalogue).sort()).toEqual(english);
    for (const key of english) expect(catalogue[key as MessageKey].trim(), `${language} ${key}`).not.toBe("");
  });

  it.each(LANGUAGES)("%s keeps the English placeholders", (language) => {
    for (const [key, text] of Object.entries(CATALOGUES.en)) {
      expect(placeholders(CATALOGUES[language][key as MessageKey]), `${language} ${key}`).toBe(placeholders(text));
    }
  });

  it.each(LANGUAGES)("%s tells collectors what coordinators see, on the join page and My work alike", (language) => {
    const catalogue = CATALOGUES[language];
    const join = catalogue["join.coordinatorsSee"];
    const myWork = catalogue["myWork.coordinatorsSee"];
    // The join page names the My work page as the dashboard calls it.
    expect(join).toContain(`"${catalogue["myWork.link"]}"`);
    // Both start with the same sentence about what coordinators see.
    const first = (text: string) => text.slice(0, text.indexOf(".") + 1);
    expect(first(join).length).toBeGreaterThan(20);
    expect(first(myWork)).toBe(first(join));
    // Reviewers (who also collect) see answers too: both texts say so.
    for (const text of [join, myWork]) expect(text).toContain(catalogue["role.reviewer"].toLowerCase().slice(0, 6));
  });

  // The desktop's own labels (collect-earth-app Messages*.properties), as its settings page shows them: the
  // Settings menu (CollectEarthWindow.15, the page's title SettingsPage.title), the "Project" section (SettingsPage.section.project), "Apply"
  // (SettingsPage.apply), and the assigned plot files card's button (SampleDataPanel.refreshAssignments).
  const desktop = {
    en: ["Settings → “Project”", "“Apply”"],
    es: ["Ajustes → «Proyecto»", "«Aplicar»"],
    fr: ["Paramètres → « Projet »", "« Appliquer »"],
    pt: ["Configurações → “Projeto”", "“Aplicar”"],
    tr: ["Ayarlar → “Proje”", "“Uygula”"],
  } as const;
  const refresh = { en: "Refresh assignments", es: "Actualizar asignaciones", fr: "Actualiser les attributions", pt: "Atualizar atribuições", tr: "Atamaları yenile" } as const;
  it.each(LANGUAGES)("%s names the desktop's real path to a new plot file", (language) => {
    const catalogue = CATALOGUES[language];
    for (const key of ["plots.assignSaved", "checks.explain", "person.sentBackFile", "divide.applied", "divide.moved", "reference.added", "reference.blind"] as const) {
      const text = catalogue[key];
      expect(text, `${language} ${key}`).toContain(refresh[language]);
      for (const label of desktop[language]) expect(text, `${language} ${key}`).toContain(label);
    }
    expect(catalogue["reference.collectors"]).toContain(refresh[language]);
    // The card's labels are the desktop's in each language: no English left in the others
    if (language !== "en") for (const [key, text] of Object.entries(catalogue)) expect(text, `${language} ${key}`).not.toMatch(/Refresh assignments|Assigned plot file/);
    // No text names the Swing screens the settings page replaced, nor a plain "Refresh" in "the plot settings".
    for (const [key, text] of Object.entries(catalogue)) expect(text, `${language} ${key}`).not.toMatch(/Sample data|Datos de muestra|Points d'échantillonnage|Dados de amostra|Save & Apply|Assigned plot file:/);
    for (const [key, text] of Object.entries(catalogue)) expect(text, `${language} ${key}`).not.toMatch(/plot settings|ajustes de parcelas|configuración de parcelas|réglages des parcelles|configurações de parcelas/);
  });

  // The desktop's menus (collect-earth-app menus.ts) and their labels in Messages*.properties: File (CollectEarthWindow.10) →
  // Join cloud project... (CollectEarthMenu.joinCloudProject), its "Log in" (CloudLoginDialog.loginButton); the top-level Data
  // Import/Export menu (CollectEarthWindow.44) → Export data (CollectEarthWindow.13), Import data (DataPage.import.menu),
  // Send this computer's records (CloudSend.menu).
  const menus = {
    en: ["File", "Join cloud project...", "“Log in”", "Data Import/Export", "Export data", "Import data (ZIP or CSV)", "Send this computer's records to the cloud project"],
    es: ["Archivo", "Unirse a un proyecto en la nube...", "«Iniciar sesión»", "Importar/Exportar datos", "Exportar datos", "Importar datos (ZIP o CSV)", "Enviar los registros de este equipo al proyecto en la nube"],
    fr: ["Fichier", "Rejoindre un projet cloud...", "« Se connecter »", "Importer/Exporter les données", "Exporter les données", "Importer des données (ZIP ou CSV)", "Envoyer les enregistrements de cet ordinateur au projet cloud"],
    pt: ["Arquivo", "Entrar em um projeto na nuvem...", "“Entrar”", "Importar/Exportar", "Exportar dados", "Importar dados (ZIP ou CSV)", "Enviar os registros deste computador para o projeto na nuvem"],
    tr: ["Dosya", "Bulut projesine katıl...", "“Oturum aç”", "Veri İçe/Dışa Aktarma", "Verileri dışa aktar", "Veri içe aktar (ZIP veya CSV)", "Bu bilgisayardaki kayıtları bulut projesine gönder"],
  } as const;
  it.each(LANGUAGES)("%s names the desktop's menus as the desktop shows them", (language) => {
    const catalogue = CATALOGUES[language];
    const [file, join, logIn, data, exportData, importData, send] = menus[language];
    expect(catalogue["join.menuFile"]).toBe(file);
    expect(catalogue["join.menuJoin"]).toBe(join);
    for (const key of ["attention.oldFile", "attention.oldFileOne", "file.uploaded", "person.oldFile", "person.oldFileSelf", "person.newLinkHelp"] as const) {
      expect(catalogue[key], `${language} ${key}`).toContain(`${file} → ${join}`);
    }
    for (const key of ["attention.oldFile", "file.uploaded", "person.oldFileSelf", "person.newLinkHelp", "person.newLinkReady", "person.newLinkSteps"] as const) {
      expect(catalogue[key], `${language} ${key}`).toContain(logIn);
    }
    for (const key of ["backup.howTo", "backup.howTo.short"] as const) expect(catalogue[key], `${language} ${key}`).toContain(`${data} → ${importData}`);
    expect(catalogue["import.explain"]).toContain(`${data} > ${exportData}`);
    expect(catalogue["import.desktop"]).toContain(`${data} > ${send}`);
    for (const [key, text] of Object.entries(catalogue)) {
      // Data Import/Export is a menu of its own, not under Tools
      expect(text, `${language} ${key}`).not.toMatch(/(Tools|Herramientas|Outils|Ferramentas|Araçlar) (→|>) (Data|Importar\/|Importer\/|Veri İçe)/);
      if (language !== "en") expect(text, `${language} ${key}`).not.toMatch(/Join cloud project|Log in|Register\b/);
    }
  });

  it.each(LANGUAGES)("%s: quiet means more than N days without a sync or a plot download", (language) => {
    const t = translator(language);
    const more = { en: "more than", es: "más de", fr: "plus de", pt: "mais de", tr: "fazla" }[language];
    for (const key of ["attention.quiet", "attention.quietOne", "attention.quietTitle", "progressSettings.quietDaysHelp"] as const) {
      expect(t(key, { count: 2, days: 3 }), `${language} ${key}`).toContain(more);
    }
    expect(t("attention.quiet", { count: 2, days: 3 })).not.toMatch(/(^|s)(or more|o más|ou plus|ou mais)/);
  });

  it.each(LANGUAGES)("%s: one day, one gap, one session are singular; the old project file's links are made on each person's page", (language) => {
    const t = translator(language);
    const day = { en: "a day", es: "un día", fr: "un jour", pt: "um dia", tr: "bir gün" }[language];
    for (const key of ["peopleTable.explainOneDay", "peopleTable.syncAmberOneDay", "person.syncAmberOneDay", "person.syncQuietSelfOneDay"] as const) {
      expect(t(key, { days: 1, zone: "UTC" }), `${language} ${key}`).toContain(day);
    }
    const median = t("person.speedMedian", { d: "1 min", gaps: t("person.gapsOne", { n: 1 }), sessions: t("person.sessionsOne", { n: 1 }) });
    expect(median, language).not.toMatch(/\{|1 (gaps|intervalos|intervalles|working sessions|sesiones|séances|sessões)/);
    const people = { en: "People page", es: "página Personas", fr: "page Personnes", pt: "página Pessoas", tr: "Kişiler sayfası" }[language];
    for (const key of ["attention.oldFile", "attention.oldFileOne"] as const) expect(t(key, { count: 2 }), `${language} ${key}`).not.toContain(people);
  });

  it("one term per language: parcelle, Avance, Andamento, usted, pesquisa, courriel", () => {
    const values = (language: keyof typeof CATALOGUES) => Object.values(CATALOGUES[language]).join("\n");
    expect(values("fr")).not.toMatch(/placette/i);
    expect(values("fr")).not.toMatch(/e-mail/i);
    expect(values("es")).not.toMatch(/pestaña Progreso/);
    expect(values("pt")).not.toMatch(/Progresso/);
    expect(values("pt")).not.toMatch(/questionário/);
    // Spanish uses "usted": no "tu", "tus", "tú" nor the imperatives the review found.
    expect(values("es")).not.toMatch(/(^|[^\p{L}])(tu|tus|tú|Abre|vuelve a descargar)(?![\p{L}])/u);
    // The desktop's menu has three dots.
    for (const language of LANGUAGES) expect(values(language)).not.toContain("Join cloud project…");
  });

  it("fills placeholders and falls back to English", () => {
    expect(translator("es")("overview.stepsDone", { done: 2, total: 5 })).toBe("2 de 5 pasos hechos");
    expect(translator("de")("nav.logout")).toBe("Log out");
    expect(translator("fr")("account.loggedInAs", { name: "ana" })).toBe("Connecté en tant que ana");
    expect(translator("pt")("people.inviteRow", { role: "Coletor", used: 1 })).toBe("Coletor · usado por 1 de {max}");
  });
});

describe("pickLanguage", () => {
  it("prefers the language chosen before", () => {
    expect(pickLanguage("pt", ["fr-FR"])).toBe("pt");
  });
  it("uses the first supported browser language", () => {
    expect(pickLanguage(null, ["de-DE", "es-419", "fr"])).toBe("es");
    expect(pickLanguage("xx", ["FR-ca"])).toBe("fr");
  });
  it("falls back to English", () => {
    expect(pickLanguage(null, ["de", "ja"])).toBe("en");
    expect(pickLanguage(null, [])).toBe("en");
  });
});
