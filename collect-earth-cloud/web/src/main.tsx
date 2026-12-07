import "@fontsource/poppins/400.css";
import "@fontsource/poppins/500.css";
import "@fontsource/poppins/600.css";
import "@fontsource/poppins/700.css";
import { StrictMode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { queryClient } from "./queryClient";
import { CrashPage } from "./components/CrashPage";
import { initialLanguage, loadLanguage } from "./i18n";
import { captureEarlyErrors, rootErrorOptions } from "./telemetry";

// Errors are reported from the first moment: they wait until the server says whether reports are on (App, server-info)
captureEarlyErrors();

// The texts of the language the page opens in come first (English is always here; another is its own download)
void loadLanguage(initialLanguage()).then(() =>
  createRoot(document.getElementById("root")!, rootErrorOptions).render(
    <StrictMode>
      <CrashPage>
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </CrashPage>
    </StrictMode>,
  ),
);
