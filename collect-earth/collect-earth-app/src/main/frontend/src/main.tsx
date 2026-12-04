import { startErrorReports } from "./errorReports";
import { PageCrash } from "./components/PageCrash";
import "@fontsource/poppins/400.css";
import "@fontsource/poppins/500.css";
import "@fontsource/poppins/600.css";
import "@fontsource/poppins/700.css";
import "./favicon";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import CssBaseline from "@mui/material/CssBaseline";
import GlobalStyles from "@mui/material/GlobalStyles";
import { ThemeProvider } from "@mui/material/styles";
import { App } from "./App";
import { MapController } from "./controller";
import { theme } from "./theme";
import { uiScaleStyles } from "./uiScale";

// Its errors go to Collect Earth, and from there to Sentry: from now on
const rootOptions = startErrorReports("map");

const controller = new MapController();

createRoot(document.getElementById("root")!, rootOptions).render(
  <StrictMode>
    <PageCrash>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <GlobalStyles styles={uiScaleStyles} />
      <App controller={controller} />
    </ThemeProvider>
    </PageCrash>
  </StrictMode>,
);
