// The places of a project's pages the settings search finds (settingsSearch.ts): each section and card, with what
// its page calls it and says of it, where it is, and who has it. A place is marked on its page by an element whose
// data-setting (or id) is the place's `id`; reveal.ts shows it. settingsIndex.test.ts checks each is marked somewhere.
// A new card or setting of the project's pages gets a line here, and its anchor there.

import type { SettingPlace } from "./settingsSearch";

const BOTH = ["admin", "reviewer"] as const;

export const SETTING_PLACES: readonly SettingPlace[] = [
  // ---- Progress ----
  { id: "progress-attention", tab: "progress", title: "progress.attentionTitle", notLocal: true },
  { id: "progress-forecast", tab: "progress", title: "progress.forecastTitle", roles: BOTH },
  { id: "progress-chart", tab: "progress", title: "progress.chartTitle", words: ["progress.chartExplain.short"], roles: BOTH },

  // ---- Map ----
  { id: "map-heading", tab: "map", title: "map.heading", words: ["map.intro.short", "map.file", "map.person"], roles: BOTH },
  { id: "map-select", tab: "map", title: "map.heading.select", words: ["map.heading.selectTitle"], notLocal: true },
  { id: "map-legend", tab: "map", title: "map.legend", words: ["map.legendHelp"], roles: BOTH },

  // ---- People ----
  { id: "people-list", tab: "people", view: "members", title: "people.list", words: ["people.givePlots"], notLocal: true },
  { id: "project-plots-title", tab: "people", view: "members", title: "projectPlots.title", words: ["projectPlots.open", "projectPlots.take.title"], notLocal: true },
  { id: "people-invite", tab: "people", view: "members", title: "people.inviteTitle", words: ["people.inviteIntro"], notLocal: true },
  { id: "people-offers", tab: "people", view: "members", title: "offers.title", words: ["offers.waitingIntro"], notLocal: true },
  { id: "typed-names", tab: "people", view: "members", title: "typed.title", words: ["typed.explain.short"], notLocal: true },
  { id: "former-members", tab: "people", view: "members", title: "former.title", words: ["former.explain.short"], notLocal: true },
  { id: "people-week", tab: "people", view: "team", title: "peopleWeek.title", notLocal: true },
  { id: "people-workload", tab: "people", view: "team", title: "peopleTable.title.workload", words: ["peopleTable.title.workloadShort"], notLocal: true },
  { id: "people-table", tab: "people", view: "team", title: "peopleTable.title", words: ["peopleTable.explain.short"], notLocal: true },
  { id: "time-spent", tab: "people", view: "team", title: "timeSpent.title", words: ["timeSpent.explain.short"], notLocal: true },

  // ---- Quality ----
  { id: "queue-title", tab: "quality", view: "review", title: "queue.title", words: ["queue.explain.short"], roles: BOTH, notLocal: true },
  { id: "queue-bulk", tab: "quality", view: "review", title: "queue.bulkTitle", words: ["queue.bulkExplain.short"], notLocal: true },
  { id: "quality-corrections", tab: "quality", view: "review", title: "corrections.title", words: ["corrections.explain.short"], notLocal: true },
  { id: "quality-differences", tab: "quality", view: "review", title: "quality.differencesTitle", words: ["quality.differencesExplain.short"], notLocal: true },
  { id: "quality-flags", tab: "quality", view: "review", title: "flags.title", words: ["flags.explain.short", "flags.byPerson"], roles: BOTH },
  { id: "warnings-title", tab: "quality", view: "warnings", title: "warn.title", words: ["warn.explain.short"], notLocal: true },
  { id: "reference-title", tab: "quality", view: "checks", title: "reference.title", words: ["reference.explain.short", "reference.accuracyTitle"], roles: BOTH, notLocal: true },
  { id: "quality-figures-overview", tab: "quality", view: "figures", title: "quality.title", words: ["quality.explain.short", "quality.questionsTitle", "quality.marginsTitle"], notLocal: true },
  { id: "quality-figures-confusions", tab: "quality", view: "figures", title: "quality.confusionsTitle", words: ["quality.confusionsExplain"], notLocal: true },
  { id: "quality-figures-people", tab: "quality", view: "figures", title: "quality.peopleTitle", words: ["quality.peopleExplain.short"], notLocal: true },
  { id: "quality-figures-weeks", tab: "quality", view: "figures", title: "quality.weeksTitle", words: ["quality.weeksExplain.short"], notLocal: true },
  { id: "quality-figures-answers", tab: "quality", view: "figures", title: "answers.title", words: ["answers.explain.short"], notLocal: true },
  { id: "quality-figures-health", tab: "quality", view: "figures", title: "health.title", words: ["health.explain.short"], notLocal: true },
  { id: "answers-title", tab: "quality", title: "answers.titleLocal", localOnly: true },
  { id: "health-title", tab: "quality", title: "health.title", words: ["health.explain.short"], localOnly: true },
  { id: "quality-notes", tab: "quality", view: "notes", title: "quality.notesTitle", words: ["quality.notesExplain.short"], notLocal: true },
  { id: "ai-title", tab: "quality", view: "notes", title: "ai.title", words: ["ai.explain.short"], notLocal: true, needsAi: true },

  // ---- Training ----
  { id: "training-sets", tab: "training", title: "training.title", words: ["training.explain.short", "training.newTitle"], notLocal: true },

  // ---- Data ----
  { id: "data-analysis", tab: "data", view: "analysis", title: "analysis.title", words: ["analysis.cardText.short", "uncertainty.open"] },
  { id: "data-change", tab: "data", view: "analysis", title: "change.titleShort", words: ["change.intro.short"], notLocal: true },
  { id: "data-reports", tab: "data", view: "reports", title: "view.data.reports", words: ["reports.explain.short", "reports.new"], notLocal: true },
  { id: "data-export", tab: "data", view: "export", title: "data.title", words: ["data.explain", "data.format", "data.labels"] },
  { id: "data-ipcc", tab: "data", view: "export", title: "ipcc.title", words: ["ipcc.explain.short"], notLocal: true },
  { id: "data-backup", tab: "data", view: "export", title: "backup.title", words: ["backup.explain.short"], notLocal: true },
  { id: "data-import", tab: "data", view: "import", title: "import.title", words: ["import.explain.short"], notLocal: true },

  // ---- Activity ----
  { id: "activity-log", tab: "activity", title: "activity.logTitle", words: ["activity.logHelp"] },
  { id: "activity-downloads", tab: "activity", title: "activity.downloadsTitle", words: ["activity.weeklyOpen", "activity.weeklyHelp"] },

  // ---- Setup ----
  { id: "setup-start", tab: "setup", view: "overview", title: "overview.checklistTitle", words: ["summary.title"], notLocal: true },
  { id: "survey-design-title", tab: "setup", view: "survey", title: "survey.title", words: ["survey.explain.short", "survey.edit.start", "survey.preview.open"], notLocal: true },
  { id: "survey-lists", tab: "setup", view: "survey", title: "survey.lists.title", words: ["survey.list.download", "survey.list.upload"], notLocal: true },
  { id: "survey-versions", tab: "setup", view: "survey", title: "survey.versions.title", words: ["survey.versions.explain"], notLocal: true },
  { id: "project-file", tab: "setup", view: "survey", title: "file.title", words: ["file.explain.short"], notLocal: true },
  { id: "project-round", tab: "setup", view: "survey", title: "file.round.title", notLocal: true },
  { id: "survey-guide", tab: "setup", view: "survey", title: "guide.title", words: ["guide.explain.short"], notLocal: true },
  { id: "plot-files-title", tab: "setup", view: "plots", title: "plots.title", words: ["plots.explain"], notLocal: true },
  { id: "plots-design", tab: "setup", view: "plots", title: "design.title", words: ["design.explain.short"], notLocal: true },
  { id: "setup-areas", tab: "setup", view: "plots", title: "areas.title", words: ["areas.explain.short"], notLocal: true },
  { id: "plots-standalone", tab: "setup", view: "plots", title: "projectPlots.standalone.title", words: ["projectPlots.standalone.help"], notLocal: true },
  { id: "setup-layout", tab: "setup", view: "layout", title: "file.layout.title", words: ["file.layout.explain"], notLocal: true },
  { id: "setup-imagery", tab: "setup", view: "layout", title: "file.imagery.title", words: ["file.imagery.explain", "file.imagery.open_gee_app", "file.imagery.open_earth_map", "file.imagery.open_esri_wayback", "file.imagery.open_planet_maps"], notLocal: true },
  { id: "setup-explorer", tab: "setup", view: "layout", title: "file.explorer.title", words: ["file.explorer.explain"], notLocal: true },
  { id: "setup-checks", tab: "setup", view: "quality", title: "checks.title", words: ["checks.explain.short", "checks.checkers"], notLocal: true },
  { id: "reference-title", tab: "setup", view: "quality", title: "reference.addTitle", words: ["reference.explain.short", "reference.title"], notLocal: true },
  { id: "setup-accuracy", tab: "setup", view: "quality", title: "setup.accuracyTitle", words: ["setup.accuracyExplain.short", "accuracy.targetLabel"], notLocal: true },
  { id: "setup-fast", tab: "setup", view: "quality", title: "setup.fastTitle", words: ["flags.fastLabel"] },
  { id: "settings-progress", tab: "setup", view: "advanced", title: "progressSettings.title", words: ["progressSettings.intro", "progressSettings.deadline", "progressSettings.target", "progressSettings.quietDays"] },
  { id: "setup-share-links", tab: "setup", view: "advanced", title: "shareLinks.title", words: ["shareLinks.intro.short"], notLocal: true },
  { id: "setup-ai", tab: "setup", view: "advanced", title: "settings.aiTitle", words: ["settings.aiIntro.short", "settings.aiSwitch"], notLocal: true, needsAi: true },
  { id: "setup-repeat", tab: "setup", view: "advanced", title: "repeat.cardTitle", words: ["repeat.intro.short"], notLocal: true },
  { id: "setup-name", tab: "setup", view: "project", title: "settings.title", words: ["settings.nameLabel", "settings.nameHelp"], notLocal: true },
  { id: "settings-status", tab: "setup", view: "project", title: "status.title", notLocal: true },
  { id: "setup-copy", tab: "setup", view: "project", title: "copy.title", words: ["copy.intro.short"], notLocal: true },
  { id: "setup-delete", tab: "setup", view: "project", title: "settings.deleteTitle", words: ["settings.deleteText"], notLocal: true },
];
