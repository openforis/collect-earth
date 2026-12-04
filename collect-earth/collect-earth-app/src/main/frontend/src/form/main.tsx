import { startErrorReports } from "../errorReports";
import { PageCrash } from "../components/PageCrash";
import "@fontsource/poppins/400.css";
import "@fontsource/poppins/500.css";
import "@fontsource/poppins/600.css";
import "@fontsource/poppins/700.css";
import "../favicon";
import { StrictMode } from "react";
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

// Its errors go to Collect Earth, and from there to Sentry: from now on
const rootOptions = startErrorReports("form");

// The form (collect-earth-cloud/web/src/shared/form) loads and saves through Collect Earth's server
const server: FormServer = {
  fetch: (path, init) => fetch(earthBase() + path, init),
  sendBeacon: (path, body) => navigator.sendBeacon(earthBase() + path, body),
};

// /earth/form?id=<placemark id>&lang=<UI language>[&training=1][&correction=1]: the plots map opens it in its panel, in Google Earth Web
const params = new URLSearchParams(window.location.search);
const language = params.get("lang") ?? "en";
document.documentElement.lang = language;
const store = new FormStore(server, params.get("id") ?? "", params.get("training") === "1", params.get("correction") === "1");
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
        <FormApp store={store} useRecordSync={useRecordSync} />
      </I18nContext.Provider>
    </ThemeProvider>
    </PageCrash>
  </StrictMode>,
);
