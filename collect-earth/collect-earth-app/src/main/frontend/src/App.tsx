import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Box from "@mui/material/Box";
import Snackbar from "@mui/material/Snackbar";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import CloseIcon from "@mui/icons-material/Close";
import type { MapController } from "./controller";
import { plotLabel } from "./plots";
import { I18nContext, translator } from "./i18n";
import { FormPanel } from "./components/FormPanel";
import { PlotSidebar } from "./components/PlotSidebar";
import { currentScale, useUiScale } from "./uiScale";
import { expandForDialogs, frozenLayout, subscribeFrozenLayout } from "./panelDialogs";
import { usePlotAway } from "./plotAway";
import { useAppInfo } from "./appInfo";
import { windowTitle } from "./appBar";
import { serverText } from "./serverTexts";
import { AppBar } from "./components/AppBar";
import { useServerTexts } from "./serverTexts";
import { formWindow, imageryKey, imageryNumber, isFormMessage, keyOfMessage, type PanelKey } from "@shared/form/shortcuts";
import { SettingsPage } from "./components/settings/SettingsPage";
import { Intro, type IntroAsk } from "./components/intro/Intro";
import { operatorRequired } from "./appBar";
import { saveIntro } from "./projectApi";
import { withTips, type IntroInfo } from "./intro";

/** Narrower than this, the settings page is laid out for a narrow window (the panel is, until a dialog widens it). */
const COMPACT_BAR_WIDTH = 760;
/** How long the toast of a submitted plot stays. */
const TOAST_MILLIS = 3000;
/** How long the notice of a plot left no longer submitted stays: it has a button, and a decision to make */
const UNSUBMITTED_MILLIS = 10000;

export function App({ controller }: { controller: MapController }) {
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const width = useWindowWidth();
  const scale = useUiScale();
  const formOpen = state.formUrl != null;
  const unsubmittedKey = state.unsubmitted?.key;
  // In Google Earth Web's panel (javascript_plots_map_panel.fmt), Google Earth Web being the map, one pane: the form, or
  // the plot list when there is no form or the user asked for it until a plot is chosen, the one open included: a click
  // on it in the list brings its form back
  const [listShown, setListShown] = useState(false);
  useEffect(() => setListShown(false), [state.activeId, state.selected]);
  const listPane = !formOpen || listShown;
  // The dialogs show over the whole page of Google Earth Web, not squeezed into the panel
  useEffect(() => expandForDialogs(window, currentScale), []);
  // Here, not in the form, so that what the panel tells as the page loads is not missed
  const plotAway = usePlotAway(state.activeId);
  useEffect(() => { controller.start(); }, [controller]);
  // The settings page over the list and the form: the controller keeps its state
  const [page, setPage] = useState<"main" | "settings">("main");
  // the same function from one render to the next, so that the shortcuts' listeners are not added again on every render
  const showList = useCallback(() => setListShown(true), []);
  useShortcuts(controller, showList, page === "main");
  const t = useMemo(() => translator(state.language), [state.language]);
  useEffect(() => { document.documentElement.lang = state.language; }, [state.language]);
  const [info, reloadInfo] = useAppInfo();
  // "Same as previous plot" offers the answers of the plot before to the operator who gave them only
  useEffect(() => { if (info) controller.setOperator(info.operator); }, [info, controller]);
  const texts = useServerTexts(state.language);
  // The introduction to the interface (intro.ts): what the server remembers of it, then what is shown here since
  const [intro, setIntro] = useState<IntroInfo | null>(null);
  useEffect(() => { if (info?.intro) setIntro((now) => now ?? info.intro!); }, [info]);
  const [introAsk, setIntroAsk] = useState<IntroAsk | null>(null);
  const onIntroAsk = useCallback((ask: "showAround" | "whatChanged" | "tips") => {
    if (ask !== "tips") { setIntroAsk((before) => ({ what: ask, key: (before?.key ?? 0) + 1 })); return; }
    setIntro((now) => {
      if (!now) return now;
      saveIntro({ tips: !now.tips }).catch(() => { /* switched in this session all the same */ });
      return withTips(now, !now.tips);
    });
  }, []);
  // The title of the window, as the Swing window set it
  useEffect(() => {
    if (!texts) return;
    document.title = windowTitle(info, { app: serverText(texts, "CollectEarthWindow.19"), noSurvey: " - No survey loaded", cloud: serverText(texts, "CollectEarthWindow.cloudTitleSuffix") });
  }, [info, texts]);

  return (
    <I18nContext.Provider value={t}>
    <Box sx={{ display: "flex", flexDirection: "column", height: "100vh", bgcolor: "background.default" }}>
    {/* Once /api/app and the texts are read: until then the bar would have no project or operator, and no labels */}
    {info && texts && <AppBar info={info} texts={texts} reload={reloadInfo} onSettings={() => setPage("settings")}
      tips={intro?.tips ?? false} onIntro={onIntroAsk} closeForm={controller.closeForm} />}
    {/* Once the page is the user's: a project, a name (or the sign-in of a cloud project), the plots' page */}
    <Intro intro={intro} onIntro={setIntro} pane={listPane ? "list" : "form"} state={state} cloud={info?.cloud ?? false} ask={introAsk}
      usable={info != null && texts != null && info.project != null && !operatorRequired(info) && !info.cloudLoginNeeded && page === "main"} />
    <Box sx={{ flex: 1, minHeight: 0, position: "relative" }}>
    {/* A modal dialog in the middle of the page, over the list and the form (the whole window when narrow) */}
    {page === "settings" && (
      <SettingsPage texts={texts} compact={width < COMPACT_BAR_WIDTH * scale} width={width} onClose={() => setPage("main")} onApplied={reloadInfo}
        onAssess={(id) => {
          // The plot of the settings' map opened in the form, as a click in the list opens it
          if (!controller.getSnapshot().order.includes(id)) return false;
          setPage("main");
          controller.selectPlot(id);
          return true;
        }} />
    )}
    <Box sx={{ display: "flex", height: "100%", overflow: "hidden" }}>
      {listPane && <PlotSidebar controller={controller} state={state} onHide={formOpen ? () => setListShown(false) : undefined} />}
      {formOpen && <FormPanel controller={controller} state={state} hidden={listPane} plotAway={plotAway} onShowList={() => setListShown(true)} />}
      {state.submitted && (
        <Snackbar key={state.submitted.key} open autoHideDuration={TOAST_MILLIS} onClose={(_, reason) => {
          if (reason !== "clickaway") controller.dismissSubmitted();
        }} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
          <Alert severity="success" variant="filled" onClose={controller.dismissSubmitted} data-testid="submitted-toast"
            sx={{ position: "relative", overflow: "hidden" }}>
            {state.submitted.training
              ? t("toast.submittedTraining", { id: plotLabel(state.labels, state.submitted.plotId) })
              : state.submitted.next
              ? t("toast.submitted", { id: plotLabel(state.labels, state.submitted.plotId),
                next: plotLabel(state.labels, state.submitted.next) })
              : t(state.submitted.correction ? "toast.submittedLastCorrection" : "toast.submittedLast", { id: plotLabel(state.labels, state.submitted.plotId) })}
            {/* The time left before it goes, shrinking to nothing */}
            <Box aria-hidden sx={{
              position: "absolute", left: 0, bottom: 0, height: 3, width: "100%", bgcolor: "common.white", opacity: 0.7,
              transformOrigin: "left", "@keyframes ce-toast-time": { from: { transform: "scaleX(1)" }, to: { transform: "scaleX(0)" } },
              animation: `ce-toast-time ${TOAST_MILLIS}ms linear forwards`,
            }} />
          </Alert>
        </Snackbar>
      )}
      {/* After the submitted toast in the page, so that it shows over it; the navigation went on, this only tells */}
      {state.unsubmitted && (
        <Snackbar key={state.unsubmitted.key} open autoHideDuration={UNSUBMITTED_MILLIS} onClose={(_, reason) => {
          // Esc is the plots map's key (it closes the form), not this notice's
          if (reason === "timeout") controller.dismissUnsubmitted(unsubmittedKey);
        }} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
          <Alert severity="warning" variant="filled" data-testid="unsubmitted-notice"
            action={<>
              <Button color="inherit" size="small" onClick={controller.backToUnsubmitted} data-testid="unsubmitted-back">
                {t("toast.backToPlot")}
              </Button>
              <IconButton color="inherit" size="small" aria-label={t("toast.close")} onClick={() => controller.dismissUnsubmitted(unsubmittedKey)}>
                <CloseIcon fontSize="small" />
              </IconButton>
            </>}>
            {t("toast.unsubmitted", { id: plotLabel(state.labels, state.unsubmitted.plotId) })}
          </Alert>
        </Snackbar>
      )}
    </Box>
    </Box>
    </Box>
    </I18nContext.Provider>
  );
}

/**
 * "/" search, "N" next unfinished, "Esc" close the form (ignored while typing), Alt+1, Alt+2... the imagery sources.
 * Pressed in the form, which has the focus while a plot is open, they come from it as messages (see panelKey).
 */
function useShortcuts(controller: MapController, showList: () => void, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const run = (key: PanelKey) => {
      const source = imageryNumber(key);
      if (source != null) {
        controller.showImageryNumber(source);
      } else if (key === "/") {
        showList();
        // the search field may only now be mounted
        requestAnimationFrame(() => (document.getElementById("plot-search") as HTMLInputElement | null)?.focus());
      } else if (key === "n" || key === "N") {
        controller.goToNextUnfinished();
      } else {
        controller.closeForm();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      // Nor in a dialog of the app bar, whose keys are its own
      if (target?.closest?.("[role=\"dialog\"]")) return;
      // Alt and a digit, in the plot search too, as it types nothing
      const imagery = imageryKey(e);
      if (imagery) {
        e.preventDefault();
        run(imagery);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        if (e.key === "Escape") target.blur();
        return;
      }
      if (e.key === "/") e.preventDefault();
      if (e.key === "/" || e.key === "n" || e.key === "N" || e.key === "Escape") run(e.key);
    };
    // Messages from the form of the plot open, as the controller takes its others
    const onMessage = (e: MessageEvent) => {
      if (!isFormMessage(e, window.location.origin, formWindow())) return;
      const key = keyOfMessage(e.data, controller.getSnapshot().activeId);
      if (key) run(key);
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener("message", onMessage);
    return () => { document.removeEventListener("keydown", onKey); window.removeEventListener("message", onMessage); };
  }, [controller, showList, enabled]);
}

function subscribeToResize(onChange: () => void) {
  window.addEventListener("resize", onChange);
  const unsubscribe = subscribeFrozenLayout(onChange);
  return () => { window.removeEventListener("resize", onChange); unsubscribe(); };
}

/** The width of the window; while a dialog of Google Earth Web's panel widens its frame, the panel's (panelDialogs.ts). */
function useWindowWidth(): number {
  return useSyncExternalStore(subscribeToResize, () => frozenLayout()?.width ?? window.innerWidth);
}
