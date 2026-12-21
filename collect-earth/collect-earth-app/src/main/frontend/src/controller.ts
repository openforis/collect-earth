import { fetchGewStatus, fetchImageryStatus, fetchMapConfig, fetchPlotDetail, fetchPlots, fetchStatuses, formUrl, gewMoveCamera,
  openAuxiliaryWindows, postGewContext, showImagerySource } from "./api";
import { byId, changedAfterSubmit, type FormMessage, indexPlots, leftUnsubmitted, neighbour, nextUnfinished, normalizeStatus, surveyView,
  periodAnswer, type PeriodView, previousMessage, previousPlot, previousStands, type PreviousPlot, visibleIds } from "./plots";
import { imageryForNumber, reconcileImagery, sameImageryStatus, type ImageryExpectation } from "./imagery";
import { loadPrefs, savePrefs, type Prefs } from "./prefs";
import { closeCorrections, openCorrections } from "./settingsApi";
import { openPracticePlot, ownPlotOf, startPracticeFrom, type PracticeAnswer } from "./practiceApi";
import { formWindow, isFormMessage } from "@shared/form/shortcuts";
import type { ImagerySource, ImageryStatus, LatLng, ListFilter, MapConfig, PeriodAnswer, PeriodFilter, PlotFeature, PlotStatus } from "./types";

const POLL_MILLIS = 5000;
/** Google Earth Web's state, read until it is ready to be moved over the survey area. */
const GEW_POLL_MILLIS = 700;
/** How often, and how long apart, the plot opened is asked for again when its details did not come */
const DETAIL_TRIES = 3;
const DETAIL_RETRY_MILLIS = 1000;
/** The tabs of the imagery window: the user opens and closes them, so they are read now and then. */
const IMAGERY_POLL_MILLIS = 2000;
/** How long a source the user picked is shown pressed before the server's answer wins (it shows it in ~1 s). */
const IMAGERY_EXPECT_MILLIS = 5000;

export interface UiState {
  order: string[];
  /**
   * What each plot is called on the screen, by id: the keys the collector may see (see plotLabel). Everything shown names
   * a plot by its label, everything else (the map, the form, the records, the statuses) by its id.
   */
  labels: Record<string, string>;
  /** Changed in place (a copy of 500k plots took ~0.5 s, a few times a plot): statusesVersion tells it changed */
  statuses: Record<string, PlotStatus>;
  /** Bumped on every change of statuses: what the memos of the statuses depend on */
  statusesVersion: number;
  loaded: boolean;
  /** The plot file is a training set's: its name (the list says so); null otherwise */
  training: string | null;
  /** The plot file is the person's plots to correct (others answered them): their forms save them apart */
  corrections: boolean;
  /** How many plots the person has left to correct, in a cloud project (0 otherwise) */
  toCorrect: number;
  activeId: string | null;
  /** Counts the plots selected, the one open selected again included: the one-pane layout then shows its form again */
  selected: number;
  formUrl: string | null;
  filter: ListFilter;
  query: string;
  /** Whether the project is a repeat survey: its plots have a period status, which the list can filter by */
  repeat: boolean;
  /**
   * Who saved each plot when it is someone other than the person collecting now, by id: on a computer several people
   * collect on (docs/plans/2026-12-14-several-people-one-computer.md); a plot of theirs or of nobody has none
   */
  savedBy: Record<string, string>;
  /** What the collector said of each plot against the earlier period, by id (a plot not answered has none) */
  periods: Record<string, PeriodAnswer>;
  /** The plots the list shows by that answer (a repeat survey's only) */
  periodFilter: PeriodFilter;
  /** Collect Earth UI language (catalogues in i18n.ts; others fall back to English) */
  language: string;
  /** The tabs of the imagery window and the one shown: the source buttons. */
  imagery: ImageryStatus;
  /** The plot just submitted and the one the list moved to (null: none left), for a toast; key tells two apart. */
  submitted: { key: number; plotId: string; next: string | null; training?: boolean; correction?: boolean } | null;
  /** A plot changed after it was submitted, and left without submitting it again, for a notice; key tells two apart. */
  unsubmitted: { key: number; plotId: string } | null;
  /**
   * The plot open is one opened with "Jump to plot", to show and practise on: its form stores and sends nothing
   * (PracticePlotService). Its id (any plot of the project, maybe not in the list), the answers given to it, the one its
   * form starts from (-1: none), and whether the person still has it to assess (then no answers are shown).
   */
  practice: { id: string; answers: PracticeAnswer[]; startedFrom: number; toDo: boolean } | null;
}

/**
 * A plot as the list knows it: its place. What it is drawn and filled with (its geometry, every column of its row) is
 * asked for when it is opened (fetchPlotDetail): a plot file of many thousand plots is a few bytes a plot here.
 */
interface Plot { center: LatLng }

/** The feature of a plot as far as its id and place go: what the generated form and the imagery windows need. */
function placeFeature(id: string, [lat, lng]: LatLng): PlotFeature {
  return { type: "Feature", geometry: { type: "GeometryCollection", geometries: [] }, properties: { id, latitude: String(lat), longitude: String(lng) } };
}

/**
 * Owns the plots, their statuses and the selection of the plots map in Google Earth Web's panel
 * (javascript_plots_map_panel.fmt), where Google Earth Web is the map; React subscribes to it through
 * useSyncExternalStore. Geometry lives outside the React state (it never changes after loading), so status polls only
 * copy the small id->status map.
 */
export class MapController {
  private state: UiState;
  private listeners = new Set<() => void>();
  /** Keyed by plot id, without a prototype (see byId), like every other dictionary of plots here. */
  private plots: Record<string, Plot> = byId();
  private prefs: Prefs = loadPrefs();
  private started = false;
  /** "generated" (the form built from the survey) or "balloon" (the CEP's HTML) */
  private webForm = "generated";
  private lastStatusPoll: number | null = null;
  /** The person collecting as the last poll said: another one, and every plot is asked for again (whose is each) */
  private statusOperator: string | null = null;
  /** Whether the statuses are polled: started by the first load that succeeds, and only once. */
  private statusPolling = false;
  /** The plot file of the plots loaded (see fetchPlots), and whether they are being loaded again */
  private plotsVersion: string | undefined;
  private loadingPlots = false;
  /** The plot open, when it was changed after it had been submitted: no longer submitted until it is again */
  private changedAfterSubmit: string | null = null;
  /** The answers of the plot submitted last in this session, for "Same as previous plot" in the form of the next ones */
  private previous: PreviousPlot | null = null;
  /** The operator working, as /api/app says (see setOperator) */
  private operator: string | null = null;

  constructor() {
    this.state = {
      order: [], labels: byId(), statuses: byId(), statusesVersion: 0, loaded: false, training: null, corrections: false, toCorrect: 0, activeId: null, selected: 0, formUrl: null,
      filter: this.prefs.filter ?? "all", query: "", repeat: false, periods: byId(), savedBy: byId(), periodFilter: this.prefs.periodFilter ?? "all", language: "en",
      imagery: { sources: [], visible: null }, submitted: null, unsubmitted: null, practice: null,
    };
  }

  // ---------- store ----------
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getSnapshot = (): UiState => this.state;

  private set(patch: Partial<UiState>): void {
    // A plot practised on is left when another plot is opened, or the form closed
    const practice = this.state.practice;
    if (practice && !("practice" in patch) && (("activeId" in patch && patch.activeId !== practice.id) || patch.formUrl === null)) {
      patch = { ...patch, practice: null };
    }
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  private savePref<K extends keyof Prefs>(key: K, value: Prefs[K]): void {
    this.prefs = { ...this.prefs, [key]: value };
    savePrefs(this.prefs);
  }

  // ---------- start-up ----------
  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    window.addEventListener("message", this.onFormMessage);
    let config: MapConfig;
    try { config = await fetchMapConfig(); } catch {
      config = {}; // collection must still work
    }
    this.webForm = config.webForm ?? "generated";
    this.set({ language: config.language ?? "en" });
    this.pollGew();
    this.pollImagery();
    this.loadPlots();
  }

  private async loadPlots(): Promise<void> {
    this.loadingPlots = true;
    try {
      const index = await fetchPlots();
      const fileChanged = index.plots !== this.plotsVersion;
      if (fileChanged) {
        // Another plot file: the statuses of its plots are asked for from the start, a poll under way left out
        this.plotsVersion = index.plots;
        this.lastStatusPoll = null;
      }
      // None (e.g. no survey loaded): the list says so; the statuses tell when there is a plot file to load
      if (!index.ids || index.ids.length === 0) {
        this.plots = byId();
        this.set({ order: [], labels: byId(), statuses: byId(), statusesVersion: this.state.statusesVersion + 1, loaded: true, training: null, corrections: false, ...(this.state.activeId !== null ? { activeId: null, formUrl: null } : {}) });
        this.startStatusPolling();
        return;
      }
      // From this answer alone, and put in place at once: a load tried again after one that failed half-way (below)
      // would otherwise find its plots there already, and leave them out of the list
      const entries = index.ids.map((id, i) => ({
        properties: { id, visibleId: index.labels[i] ?? null }, center: [index.latitudes[i], index.longitudes[i]] as LatLng,
      }));
      const { order, plots, labels } = indexPlots(entries, (entry): Plot => ({ center: entry.center }));
      this.plots = plots;
      const statuses = byId<PlotStatus>();
      // Those known already are kept: the polls ask only for the changes since the last one. Another file's are not
      // its plots' (the same ids, a correction's plots): the poll from the start (lastStatusPoll null) tells them
      for (const id of order) statuses[id] = (fileChanged ? undefined : this.state.statuses[id]) ?? "empty";
      const training = index.training ?? null;
      const corrections = index.corrections === true;
      // The plot open is closed if it is gone, nothing could be done with it, or if its form was opened for the other
      // mode (training=1, a correction): the same id may be in both files
      // (a plot practised on is of no plot file here: it stays)
      const activeGone = this.state.activeId !== null && this.state.practice === null
        && (!(this.state.activeId in plots) || training !== this.state.training || corrections !== this.state.corrections);
      // nothing to go back to
      if (this.changedAfterSubmit != null && !(this.changedAfterSubmit in plots)) this.changedAfterSubmit = null;
      this.set({ order, labels, statuses, statusesVersion: this.state.statusesVersion + 1, loaded: true, training, corrections, ...(activeGone ? { activeId: null, formUrl: null } : {}) });
      this.startStatusPolling();
    } catch {
      window.setTimeout(() => this.loadPlots(), 5000);
    } finally {
      this.loadingPlots = false;
    }
  }

  /** Each poll schedules the next: a second start would poll twice as often, for good */
  private startStatusPolling(): void {
    if (this.statusPolling) return;
    this.statusPolling = true;
    this.pollStatuses();
  }

  private allCenters(): LatLng[] {
    return this.state.order.map((id) => this.plots[id].center);
  }

  // ---------- statuses ----------
  /** The next poll starts once this one is answered: on a slow server, polls on a timer piled up. */
  private async pollStatuses(): Promise<void> {
    await this.refreshStatuses();
    window.setTimeout(() => this.pollStatuses(), POLL_MILLIS);
  }

  /** The statuses asked for once (the polls, and at once after the list switched to another plot file) */
  private async refreshStatuses(): Promise<void> {
    const version = this.plotsVersion;
    try {
      const data = await fetchStatuses(this.lastStatusPoll);
      // The plots were loaded again meanwhile: the answer is of the plot file before
      if (version !== this.plotsVersion) throw new Error("stale");
      // Another plot file (the settings applied, a plot file dropped, the cloud project's assigned file): the list
      // loads it, as nothing reloads this page in Google Earth Web's panel
      if (data.plots !== undefined && data.plots !== version && !this.loadingPlots) void this.loadPlots();
      if (data.operator !== undefined && this.statusOperator !== null && data.operator !== this.statusOperator && this.lastStatusPoll !== null) {
        // Another person collects now (Switch person): the next poll asks for every plot, whose they are
        this.statusOperator = data.operator;
        this.lastStatusPoll = null;
        void this.refreshStatuses();
        return;
      }
      if (data.operator !== undefined) this.statusOperator = data.operator;
      this.lastStatusPoll = data.now;
      const updates = byId<PlotStatus>();
      // Every plot's status (the person's saves on another computer brought here, an import): one not in it is not done,
      // as a plot deleted on the other computer
      if (data.full) for (const id of Object.keys(this.state.statuses)) if (!(id in data.statuses) && id in this.plots) updates[id] = "empty";
      for (const [id, status] of Object.entries(data.statuses)) {
        if (id in this.plots) updates[id] = normalizeStatus(status);
      }
      if ((data.toCorrect ?? 0) !== this.state.toCorrect) this.set({ toCorrect: data.toCorrect ?? 0 });
      if (data.savedBy) this.applySavedBy(data.savedBy, data.full === true);
      if (data.periods) this.applyPeriods(data.periods);
      else if (this.state.repeat) this.set({ repeat: false, periods: byId() });
      this.applyStatuses(updates);
    } catch { /* transient - the next poll retries */ }
  }

  private applyStatuses(updates: Record<string, PlotStatus>): void {
    const changed = Object.keys(updates).filter((id) => this.state.statuses[id] !== updates[id]);
    if (!changed.length) return;
    for (const id of changed) this.state.statuses[id] = updates[id];
    this.set({ statusesVersion: this.state.statusesVersion + 1 });
  }

  /** Who saved the plots of the poll, when someone else ("" for the person collecting now, or nobody) */
  private applySavedBy(received: Record<string, string>, full = false): void {
    const savedBy = Object.assign(byId<string>(), this.state.savedBy);
    let changed = false;
    // Every plot's: a plot no longer saved is no one's
    if (full) for (const id of Object.keys(savedBy)) if (!(id in received)) { delete savedBy[id]; changed = true; }
    for (const [id, name] of Object.entries(received)) {
      if (!(id in this.plots) || (savedBy[id] ?? "") === name) continue;
      if (name) savedBy[id] = name;
      else delete savedBy[id];
      changed = true;
    }
    if (changed) this.set({ savedBy });
  }

  /** A repeat survey's period statuses of the plots saved since the last poll ("" for a plot not answered). */
  private applyPeriods(received: Record<string, string>): void {
    const periods = Object.assign(byId<PeriodAnswer>(), this.state.periods);
    let changed = false;
    for (const [id, value] of Object.entries(received)) {
      if (!(id in this.plots)) continue;
      const answer = periodAnswer(value);
      if ((periods[id] ?? null) === answer) continue;
      if (answer === null) delete periods[id];
      else periods[id] = answer;
      changed = true;
    }
    if (this.state.repeat && !changed) return;
    this.set({ repeat: true, periods });
  }

  /** The filter by the earlier period, for a repeat survey only: null for any other project, whatever was chosen */
  periodView(): PeriodView | null {
    return this.state.repeat ? { periods: this.state.periods, filter: this.state.periodFilter } : null;
  }

  // Same-origin messages from the web form in the iframe, and from its window only
  private onFormMessage = (event: MessageEvent): void => {
    if (!isFormMessage(event, window.location.origin, formWindow())) return;
    // A plot practised on changes nothing: not its status, not the answers "Same as previous plot" offers, no next plot
    if (this.state.practice) return;
    const data = event.data as FormMessage | null;
    // ignore anything but the active plot (stale iframe race)
    if (!data?.type || data.plotId == null || data.plotId !== this.state.activeId || !(data.plotId in this.plots)) return;
    this.changedAfterSubmit = changedAfterSubmit(this.changedAfterSubmit, data);
    this.previous = previousPlot(this.previous, data, this.operator);
    if (data.type === "ce:ready") {
      // the form of the plot open asks for the answers of the plot submitted before: forgotten when they are of another
      // survey (another project opened) or another operator
      if (this.previous && !previousStands(this.previous, data.survey, this.operator)) this.previous = null;
      const reply = previousMessage(this.previous, data.plotId, data.survey, this.operator);
      if (reply) (event.source as Window | null)?.postMessage(reply, window.location.origin);
    } else if (data.type === "ce:saved") {
      this.applyStatuses({ [data.plotId]: "saved" });
      // A training plot stays open: its form shows how the answers compare with the golden ones
      const training = this.state.training != null;
      const next = training ? null : this.goToNextUnfinished();
      this.set({ submitted: { key: Date.now(), plotId: data.plotId, next, training, correction: this.state.corrections } });
    } else if (data.type === "ce:dirty") {
      this.applyStatuses({ [data.plotId]: "partial" });
    }
  };

  /** The operator working changed (or is first known): the answers another one submitted are not offered to this one */
  setOperator = (operator: string | null): void => {
    if (operator === this.operator) return;
    this.operator = operator;
    this.previous = null;
  };

  // ---------- selection ----------
  selectPlot = (id: string): void => {
    const plot = this.plots[id];
    if (!plot) return;
    if (this.state.formUrl != null) this.noticeIfUnsubmitted(id);
    const place = placeFeature(id, plot.center);
    // The generated form goes by the plot's id alone and opens at once; the project's own balloon is filled with every
    // column of the plot's row, which comes with its details
    // A plot to correct always has the generated form, which keeps it apart from the local database
    const balloon = this.webForm === "balloon" && !this.state.corrections;
    this.set({ activeId: id, selected: this.state.selected + 1, formUrl: balloon ? null : formUrl(place, this.webForm, this.state.language, this.state.training != null, this.state.corrections) });
    openAuxiliaryWindows(place);
    void this.openDetail(id, this.state.selected, DETAIL_TRIES);
  };

  /**
   * The details of the plot just opened: the balloon's form, and the plots around it for Google Earth Web to draw with
   * their statuses. Left when another plot was opened meanwhile; asked for again a few times when they did not come.
   */
  private async openDetail(id: string, selected: number, tries: number): Promise<void> {
    const current = () => this.state.activeId === id && this.state.selected === selected;
    try {
      const detail = await fetchPlotDetail(id);
      if (!current()) return;
      if (this.webForm === "balloon" && !this.state.corrections) this.set({ formUrl: formUrl(detail.feature, this.webForm, this.state.language) });
      postGewContext(id, detail.near.map((p) => ({
        id: p.id,
        status: this.state.statuses[p.id] ?? "empty",
        // outline only; neighbours' sample points would just add clutter
        rings: [p.outline],
      })));
    } catch {
      if (!current()) return;
      if (tries > 1) {
        window.setTimeout(() => void this.openDetail(id, selected, tries - 1), DETAIL_RETRY_MILLIS);
      } else if (this.webForm === "balloon" && !this.state.corrections) {
        // The balloon with what the list knows of the plot rather than no form at all
        this.set({ formUrl: formUrl(placeFeature(id, this.plots[id].center), this.webForm, this.state.language) });
      }
    }
  }

  /** Selects the next plot not completed; returns it, null when there is none. */
  // ---------- plots to correct ----------
  /**
   * The person's plots to correct made the list (or back to their own plots): Collect Earth switches the plots file, and
   * the list loads it at once rather than at the next poll. The plot open is closed: it is of the other list.
   */
  showCorrections = async (show: boolean): Promise<void> => {
    await (show ? openCorrections() : closeCorrections());
    if (this.state.activeId !== null) this.set({ activeId: null, formUrl: null });
    if (!this.loadingPlots) await this.loadPlots();
    // their statuses now, not at the next poll: the plots corrected would show "not started" meanwhile
    await this.refreshStatuses();
  };

  goToNextUnfinished = (): string | null => {
    const id = nextUnfinished(this.state.order, this.state.statuses, this.state.activeId);
    if (id) this.selectPlot(id);
    return id;
  };

  dismissSubmitted = (): void => {
    if (this.state.submitted) this.set({ submitted: null });
  };

  /**
   * The form leaves the plot open, for plot `going` or for none: if it was changed after it had been submitted, a notice
   * says it is no longer submitted, with the way back to it. Navigation goes on: it is only told.
   */
  private noticeIfUnsubmitted(going: string | null): void {
    const plotId = leftUnsubmitted(this.changedAfterSubmit, this.state.activeId, going);
    if (!plotId) return;
    this.changedAfterSubmit = null;
    this.set({ unsubmitted: { key: Date.now(), plotId } });
  }

  /** key: the notice's, so that the end of an older one never dismisses a newer one */
  dismissUnsubmitted = (key?: number): void => {
    if (this.state.unsubmitted && (key == null || this.state.unsubmitted.key === key)) this.set({ unsubmitted: null });
  };

  /** Back to the plot the notice is about, which closes it */
  backToUnsubmitted = (): void => {
    const plotId = this.state.unsubmitted?.plotId;
    this.set({ unsubmitted: null });
    if (plotId && plotId in this.plots) this.selectPlot(plotId);
  };

  /** Previous/next plot among those currently shown in the list (all plots if none). */
  neighbourOf(id: string | null, step: 1 | -1): string | null {
    const { order, labels, statuses, filter, query } = this.state;
    const visible = visibleIds(order, statuses, filter, query, labels, this.periodView());
    return neighbour(visible.length ? visible : order, id, step);
  }

  step = (step: 1 | -1): void => {
    const id = this.neighbourOf(this.state.activeId, step);
    if (id) this.selectPlot(id);
  };

  // ---------- "Jump to plot" ----------
  /**
   * Opens a plot of the project to show and practise on (any plot: one of the person's, someone else's in a cloud project),
   * in Google Earth Web and a form that stores and sends nothing. Throws the server's refusal (ApiError: not found, the
   * cloud project not reached) for the page to say.
   */
  openPractice = async (typed: string): Promise<"own" | "practice"> => {
    // One of the person's own plots opens as from the list: theirs to assess, and saved
    const own = this.ownPlotOf(typed.trim());
    if (own) {
      this.selectPlot(own);
      return "own";
    }
    const plot = await openPracticePlot(typed.trim());
    // the id as the server names it (a plot of an own round, typed without its round)
    if (plot.id in this.plots) {
      this.selectPlot(plot.id);
      return "own";
    }
    if (this.state.formUrl != null) this.noticeIfUnsubmitted(null);
    this.set({
      activeId: plot.id, selected: this.state.selected + 1, practice: { id: plot.id, answers: plot.answers, startedFrom: plot.startedFrom, toDo: plot.toDo },
      formUrl: formUrl(plot.feature, "generated", this.state.language, false, false, true) + "&v=" + this.state.selected,
    });
    openAuxiliaryWindows(plot.feature);
    postGewContext(plot.id, plot.near.map((p) => ({ id: p.id, status: "empty", rings: [p.outline] })));
    return "practice";
  };

  /** The person's own plot a typed id names (ownPlotOf), null when it is none of theirs */
  ownPlotOf(typed: string): string | null {
    return ownPlotOf(typed, this.state.order, this.state.labels);
  }

  /** The form of the plot practised on starts again from another answer given to it (its index), or empty (-1) */
  practiceFrom = async (answer: number): Promise<void> => {
    const practice = this.state.practice;
    if (!practice) return;
    await startPracticeFrom(answer);
    if (this.state.practice?.id !== practice.id || this.state.formUrl == null) return;
    // another address, so the form is loaded again (its frame is one per address)
    const formAddress = this.state.formUrl.replace(/&v=\d+$/, "") + "&v=" + (this.state.selected + 1);
    this.set({ practice: { ...practice, startedFrom: answer }, selected: this.state.selected + 1, formUrl: formAddress });
  };

  closeForm = (): void => {
    if (this.state.formUrl == null) return;
    this.noticeIfUnsubmitted(null);
    this.set({ formUrl: null });
  };

  // ---------- Google Earth Web ----------
  /**
   * Before any plot: Google Earth Web was opened without knowing where the plots are, so the panel moves it over the
   * survey area once it is ready. Read until then, or until a plot is selected, which moves it to that plot.
   */
  private pollGew = async (): Promise<void> => {
    if (this.state.activeId) return;
    try {
      const gew = await fetchGewStatus();
      if (gew.state === "READY" && this.state.order.length && !this.state.activeId) {
        gewMoveCamera(surveyView(this.allCenters()));
        return;
      }
    } catch { /* server busy or restarting - retry */ }
    window.setTimeout(this.pollGew, GEW_POLL_MILLIS);
  };

  // ---------- the imagery window: a tab per source ----------
  private imageryTimer = 0;
  /** Bumped on every click on a source: a poll answer sent before it predates the click. */
  private imageryEpoch = 0;
  /** The source the user picked, kept as the one shown until the server shows it too: see reconcileImagery. */
  private imageryExpected: ImageryExpectation | null = null;

  /** The next poll starts once this one is answered, as for the statuses. */
  private pollImagery = async (): Promise<void> => {
    window.clearTimeout(this.imageryTimer);
    const epoch = this.imageryEpoch;
    try {
      const server = await fetchImageryStatus();
      if (epoch === this.imageryEpoch) {
        const { status, expected } = reconcileImagery(server, this.imageryExpected, Date.now());
        this.imageryExpected = expected;
        if (!sameImageryStatus(status, this.state.imagery)) this.set({ imagery: status });
      }
    } catch { /* server busy or restarting - retry */ }
    // Also after a stale answer: a click starts no poll of its own
    this.imageryTimer = window.setTimeout(this.pollImagery, IMAGERY_POLL_MILLIS);
  };

  /** Brings the tab of the source to the front; its button is shown pressed at once. */
  showImagery = (source: ImagerySource): void => {
    showImagerySource(source);
    this.imageryEpoch++;
    this.imageryExpected = { source, until: Date.now() + IMAGERY_EXPECT_MILLIS };
    this.set({ imagery: { ...this.state.imagery, visible: source } });
  };

  /** The source of key Alt+`n` (see imageryNumberOf), when it has a button */
  showImageryNumber = (n: number): void => {
    const source = imageryForNumber(this.state.imagery, n);
    if (source) this.showImagery(source);
  };

  // ---------- list ----------
  setFilter = (filter: ListFilter): void => { this.set({ filter }); this.savePref("filter", filter); };
  setQuery = (query: string): void => this.set({ query });
  /** The plots the list shows by what the collector said against the earlier period */
  setPeriodFilter = (periodFilter: PeriodFilter): void => { this.set({ periodFilter }); this.savePref("periodFilter", periodFilter); };
}
