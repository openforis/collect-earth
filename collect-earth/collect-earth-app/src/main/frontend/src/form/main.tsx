import { startErrorReports } from "../errorReports";
import { PageCrash } from "../components/PageCrash";
import "@fontsource/poppins/400.css";
import "@fontsource/poppins/500.css";
import "@fontsource/poppins/600.css";
import "@fontsource/poppins/700.css";
import "../favicon";
import { StrictMode } from "react";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import { createRoot } from "react-dom/client";
import CssBaseline from "@mui/material/CssBaseline";
import GlobalStyles from "@mui/material/GlobalStyles";
import { ThemeProvider } from "@mui/material/styles";
import { I18nContext, translator } from "@shared/form/i18n";
import { formTheme } from "@shared/form/formTheme";
import { FormApp } from "@shared/form/FormApp";
import { type FormServer, FormStore } from "@shared/form/store";
import { earthBase } from "../api";
import { useRecordSync } from "../cloud";
import { uiScaleStyles } from "../uiScale";
import { translator as pagesTranslator } from "../i18n";
import { guardedServer, type PlotOwner, PlotOwnership } from "./ownership";
import { noRecordSync, practiceServer } from "./practice";

// Its errors go to Collect Earth, and from there to Sentry: from now on
const rootOptions = startErrorReports("form");

// The form (collect-earth-cloud/web/src/shared/form) loads and saves through Collect Earth's server
const direct: FormServer = {
  fetch: (path, init) => fetch(earthBase() + path, init),
  sendBeacon: (path, body) => navigator.sendBeacon(earthBase() + path, body),
};

// /earth/form?id=<placemark id>&lang=<UI language>[&training=1][&correction=1]: the plots map opens it in its panel, in Google Earth Web
const params = new URLSearchParams(window.location.search);
const language = params.get("lang") ?? "en";
document.documentElement.lang = language;
const placemarkId = params.get("id") ?? "";
const pagesT = pagesTranslator(language);

/** Asked before the first change of a plot another person saved on this computer: yes makes it the person's */
function askTakeOver(name: string): Promise<boolean> {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const answer = (yes: boolean) => { root.unmount(); host.remove(); resolve(yes); };
    root.render(
      <ThemeProvider theme={formTheme}>
        <Dialog open maxWidth="xs" data-testid="take-over">
          <DialogTitle>{pagesT("savedBy.title", { name })}</DialogTitle>
          <DialogContent><DialogContentText>{pagesT("savedBy.text", { name })}</DialogContentText></DialogContent>
          <DialogActions>
            <Button onClick={() => answer(false)}>{pagesT("savedBy.keep")}</Button>
            <Button variant="contained" onClick={() => answer(true)}>{pagesT("savedBy.take")}</Button>
          </DialogActions>
        </Dialog>
      </ThemeProvider>,
    );
  });
}

// A plot another person saved here: its first change waits for a yes (not a correction's, nor a training plot's, which
// save apart); a no loads the plot again as it is
const ownership = new PlotOwnership(
  () => params.get("correction") === "1" || params.get("training") === "1" || !placemarkId
    ? Promise.resolve(null)
    : fetch(earthBase() + "api/plot-owner?id=" + encodeURIComponent(placemarkId), { headers: { Accept: "application/json", "X-Collect-Earth": "1" } })
      .then((r) => (r.ok ? (r.json() as Promise<PlotOwner>) : null)),
  askTakeOver,
  () => window.location.reload(),
);
// "Jump to plot" (practice=1): a plot opened to show and practise on, whose answers Collect Earth keeps in memory only
// (PracticePlotService): its own calls, no time counted, nobody's plot to take over, no cloud to send to
const practicing = params.get("practice") === "1";
const server = practicing ? practiceServer(direct) : guardedServer(direct, ownership, pagesT("savedBy.notSaved"));
const store = new FormStore(server, placemarkId, params.get("training") === "1", params.get("correction") === "1");
window.addEventListener("pagehide", store.saveOnLeave);
// the plots map tells the form the answers of the plot submitted before
window.addEventListener("message", store.receive);
// a save that failed is tried again at once when the network is back, or the operator back to the window
window.addEventListener("online", () => void store.retryOnEvent());
window.addEventListener("focus", () => void store.retryOnEvent());

createRoot(document.getElementById("root")!, rootOptions).render(
  <StrictMode>
    <PageCrash>
    <ThemeProvider theme={formTheme}>
      <CssBaseline />
      <GlobalStyles styles={uiScaleStyles} />
      <I18nContext.Provider value={translator(language)}>
        <FormApp store={store} useRecordSync={practicing ? noRecordSync : useRecordSync} practice={practicing} />
      </I18nContext.Provider>
    </ThemeProvider>
    </PageCrash>
  </StrictMode>,
);
