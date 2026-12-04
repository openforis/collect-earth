// The survey's preview (docs/plans/2026-12-04-same-form-in-preview-design.md): Collect Earth's own form (shared/form),
// drawn from the design as it is in the designer, saved or not, so that what a coordinator sees is what people collecting
// get. Its server is in the browser (previewFormServer.ts): nothing is saved.

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import ScopedCssBaseline from "@mui/material/ScopedCssBaseline";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { ThemeProvider, createTheme, type Theme } from "@mui/material/styles";
import EditOutlined from "@mui/icons-material/EditOutlined";
import { useId, useMemo, useState } from "react";
import { useApp } from "../appContext";
import { FormApp } from "../shared/form/FormApp";
import { formThemeOptions } from "../shared/form/formTheme";
import { I18nContext as FormI18n, translator as formTranslator } from "../shared/form/i18n";
import { HANDS_FOCUS } from "../shared/form/shortcuts";
import { FormStore } from "../shared/form/store";
import { PREVIEW_PLOT, nodesByParameter, notTried, previewFormServer } from "./previewFormServer";
import { languageNames, textIn, words, type Words } from "./surveyDesignView";

/**
 * The form's own theme, its CSS variables under a name of their own and without the page's colour scheme: those it puts
 * on the page's root while open then change nothing of the dashboard around it, and go with it
 */
export const previewTheme = createTheme({
  ...formThemeOptions,
  cssVariables: { colorSchemeSelector: "media", cssVarPrefix: "ce-form", disableCssColorScheme: true },
});

/** The form has no cloud save to tell of here */
const noSync = () => ({ cloud: null, sync: null });

export function SurveyPreview({ w, onClose, onOpen }: {
  w: Words;
  onClose: () => void;
  /** An attribute or entity opened in the designer (by its id): the preview closes */
  onOpen?: (id: number) => void;
}) {
  const { t, design } = w;
  const { language: uiLanguage } = useApp();
  const titleId = useId();
  const phone = useMediaQuery((theme: Theme) => theme.breakpoints.down("sm"));
  const [language, setLanguage] = useState(w.language);
  /** Cleared so many times: a new plot each time */
  const [cleared, setCleared] = useState(0);
  const names = useMemo(() => languageNames(uiLanguage), [uiLanguage]);
  // a new plot when the answers are cleared
  const store = useMemo(() => new FormStore(previewFormServer(words(design, language, t)), PREVIEW_PLOT), [design, language, t, cleared]);
  const untried = useMemo(() => notTried(design).map((i) => textIn(i.label, language, design.languages) || i.name), [design, language]);
  const nodeOf = useMemo(() => nodesByParameter(design), [design]);
  const pencil = onOpen && ((name: string) => {
    const item = nodeOf(name)?.item;
    if (!item) return null;
    const title = t("survey.preview.edit", { label: textIn(item.label, language, design.languages) || item.name });
    return (
      <Tooltip title={title}>
        <IconButton size="small" onClick={() => onOpen(item.id)} aria-label={title} sx={{ ml: 0.5, p: 0.25, color: "text.secondary", verticalAlign: "middle" }}>
          <EditOutlined sx={{ fontSize: 16 }} />
        </IconButton>
      </Tooltip>
    );
  });
  return (
    // The form takes the keyboard when it opens, as when a plot opens in Collect Earth (shortcuts.ts mayTakeFocus)
    <Dialog open onClose={onClose} aria-labelledby={titleId} maxWidth="md" fullWidth fullScreen={phone} {...{ [HANDS_FOCUS]: "" }}
      slotProps={{ paper: { sx: phone ? {} : { height: "100%" } } }}>
      <DialogTitle id={titleId} sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
        {t("survey.preview.title")}
        {design.languages.length > 1 && (
          <ToggleButtonGroup exclusive size="small" value={language} onChange={(_, v: string | null) => v && setLanguage(v)} aria-label={t("survey.language")} sx={{ flexWrap: "wrap" }}>
            {design.languages.map((l) => (
              <ToggleButton key={l} value={l} lang={l} sx={{ py: 0.25 }}>
                {names(l)}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        )}
      </DialogTitle>
      <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
        <Typography variant="body2" color="text.secondary">
          {t("survey.preview.note")}
          {onOpen && ` ${t("survey.preview.editHint")}`}
        </Typography>
        {untried.length > 0 && (
          <Alert severity="info" sx={{ py: 0 }}>
            {t("survey.preview.notTried", { names: untried.join(", ") })}
          </Alert>
        )}
        {/* positioned: what the form places absolutely (its words for screen readers) stays inside, as in its own page */}
        <Box sx={{ flex: 1, minHeight: { xs: 480, sm: 0 }, border: 1, borderColor: "divider", borderRadius: 1, overflow: "hidden", position: "relative" }}>
          <ThemeProvider theme={previewTheme}>
            <ScopedCssBaseline sx={{ height: "100%" }}>
              {/* The form's own words in the dashboard's language; the survey's in the language previewed */}
              <FormI18n.Provider value={formTranslator(uiLanguage)}>
                <FormApp key={`${language}-${cleared}`} store={store} useRecordSync={noSync} height="100%" labelExtra={pencil} />
              </FormI18n.Provider>
            </ScopedCssBaseline>
          </ThemeProvider>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => setCleared((c) => c + 1)}>{t("survey.preview.reset")}</Button>
        <Button variant="contained" onClick={onClose}>
          {t("common.close")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
