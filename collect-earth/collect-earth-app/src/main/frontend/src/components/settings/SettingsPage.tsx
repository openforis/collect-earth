import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import LinearProgress from "@mui/material/LinearProgress";
import ListSubheader from "@mui/material/ListSubheader";
import Paper from "@mui/material/Paper";
import Snackbar from "@mui/material/Snackbar";
import Stack from "@mui/material/Stack";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import CloseIcon from "@mui/icons-material/Close";
import SearchIcon from "@mui/icons-material/Search";
import { ApiError } from "../../apiClient";
import { errorText } from "../../appBar";
import { useT } from "../../i18n";
import {
  changeCount, changes, defaultsOf, formatText, IMAGERY_SECTION, isChanged, isVisible, lockedFields, PLOT_FILE, PLOT_SECTION, plotFileLocked, proposeReferenceDistance, restartNeeded, sectionsMatching,
  type Field, type SampleFileCheck, type Section, type Settings, type Validation, type Values,
} from "../../settings";
import {
  checkSampleFile, debounced, latestOnly, loadSettings, openBackupFolder, saveSettings, testCloud, testDatabase, validateSettings,
  type ConnectionTest,
} from "../../settingsApi";
import { serverText, type Texts } from "../../serverTexts";
import { PlotPreview } from "./PlotPreview";
import { CloudAccountsCard } from "./CloudAccountsCard";
import { CloudPlotsCard } from "./CloudPlotsCard";
import { ProjectsCard } from "./ProjectsCard";
import { CloudLoginDialog } from "../project/CloudLoginDialog";
import { cloudToken } from "../../projectApi";
import { RestartingOverlay } from "./RestartingOverlay";
import { SampleFileCard } from "./SampleFileCard";
import { SettingField } from "./SettingField";

/** The fields shown two by two: a from and a to, and Planet's key with the imagery it shows (the other fields go across) */
const SIDE_BY_SIDE = new Set(["geeapp_date_from", "geeapp_date_to", "planet_maps_key", "planet_maps_use_tfo", "planet_tfo_date_from", "planet_tfo_date_to"]);

/** How long after the last keystroke the values are sent for validation, and the plots file for its check */
const VALIDATE_AFTER_MILLIS = 300;
const CHECK_FILE_AFTER_MILLIS = 500;

interface Props {
  texts: Texts | null;
  /** A narrow window: the search field is narrower (the dialog fills the window only when smaller still, see fullScreen) */
  compact: boolean;
  /**
   * The width of the window (App): the layout follows it rather than media queries, as in Google Earth Web's panel it
   * stays the panel's while a dialog widens the frame (panelDialogs.ts), and the page behind the dialog is not laid out anew
   */
  width: number;
  onClose: () => void;
  /** The settings were applied without a restart: the app bar reads /api/app again (the project may have changed) */
  onApplied: () => void;
  /**
   * Opens a plot of the plots map for assessment, closing the settings (a click on the plot file's map); false when the
   * plots map has no such plot open (a training or correction file in its place)
   */
  onAssess: (id: string) => boolean;
}

/**
 * The settings page, which replaces the Swing properties dialog: the sections (SettingsModel) on the left, the open
 * one on the right, a search over every setting, and at the bottom the changes not applied with Apply and Discard.
 * The values are validated by the server as they change; the plot section draws its preview, the project section
 * checks the plots file and lists the projects. Applying saves the changes, and restarts Collect Earth when one of
 * them needs it.
 */
export function SettingsPage({ texts, compact, width, onClose, onApplied, onAssess }: Props) {
  const t = useT();
  const breakpoints = useTheme().breakpoints.values;
  const wide = width >= breakpoints.md;
  const s = (key: string) => serverText(texts, key);
  const [data, setData] = useState<Settings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [stored, setStored] = useState<Values>({});
  const [values, setValues] = useState<Values>({});
  const [validation, setValidation] = useState<Validation | null>(null);
  /** The errors of a refused Apply, shown until the next validation */
  const [refused, setRefused] = useState<Record<string, string>>({});
  const [sectionId, setSectionId] = useState<string>("project");
  const [query, setQuery] = useState("");
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [restarting, setRestarting] = useState(false);
  const [closing, setClosing] = useState(false);
  const [fileCheck, setFileCheck] = useState<SampleFileCheck | null>(null);
  const [checkingFile, setCheckingFile] = useState(false);
  const [fileCheckError, setFileCheckError] = useState<string | null>(null);
  /** Set when the reference area shape changed: the next validation proposes a distance (the Swing panel did) */
  const propose = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError(null);
    loadSettings(controller.signal).then((settings) => {
      if (controller.signal.aborted) return;
      setData(settings);
      setStored(settings.values);
      setValues(settings.values);
    }, (e) => { if (!controller.signal.aborted) setLoadError(errorText(e, t("appBar.unreachable"))); });
    return () => controller.abort();
  }, [loadAttempt, t]);

  const validate = useMemo(() => latestOnly((signal: AbortSignal, v: Values) => validateSettings(v, signal)), []);
  // The values the validation shown is of
  const validated = useRef<Values | null>(null);
  const validateSoon = useMemo(() => debounced((v: Values) => {
    validate(v).then((r) => { if (r) { validated.current = v; setValidation(r); setRefused({}); } }, () => { /* the next change tries again */ });
  }, VALIDATE_AFTER_MILLIS), [validate]);
  const checkFile = useMemo(() => latestOnly((signal: AbortSignal, path: string) => checkSampleFile(path, signal)), []);
  const checkFileSoon = useMemo(() => debounced((path: string) => {
    setCheckingFile(true);
    checkFile(path).then((r) => {
      if (r === undefined) return;
      setFileCheck(r);
      setFileCheckError(null);
      setCheckingFile(false);
    }, (e) => { setFileCheckError(errorText(e, t("appBar.unreachable"))); setCheckingFile(false); });
  }, CHECK_FILE_AFTER_MILLIS), [checkFile, t]);
  useEffect(() => () => { validateSoon.cancel(); checkFileSoon.cancel(); }, [validateSoon, checkFileSoon]);

  // The first validation and file check, once the settings are in
  useEffect(() => {
    if (!data) return;
    validateSoon(data.values);
    if (data.values.csv) checkFileSoon(data.values.csv);
  }, [data, validateSoon, checkFileSoon]);

  const change = useCallback((key: string, value: string) => {
    setValues((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "buffer_shape") propose.current = true;
      if (key === "csv") checkFileSoon(value);
      validateSoon(next);
      return next;
    });
  }, [validateSoon, checkFileSoon]);

  useEffect(() => {
    // the old shape's validation, still shown, must not use up the proposal for the new one
    if (!propose.current || !validation || validated.current?.buffer_shape !== values.buffer_shape) return;
    propose.current = false;
    const distance = proposeReferenceDistance(values, validation.plot);
    if (distance != null) change("distance_to_buffers", String(distance));
  }, [validation, values, change]);

  const sections = data?.sections ?? [];
  const fields = useMemo(() => sections.flatMap((sec) => sec.fields), [sections]);
  const changed = useMemo(() => changes(stored, values, fields), [stored, values, fields]);
  const count = changeCount(changed);
  const errors = useMemo(() => ({ ...(validation?.errors ?? {}), ...refused }), [validation, refused]);
  const visibleErrors = fields.some((f) => isVisible(f, values) && errors[f.key] !== undefined);
  const fileBlocked = fileCheck !== null && !!values.csv && fileCheck.problems.some((p) => p.blocking);
  const restart = restartNeeded(fields, changed);
  const matching = useMemo(() => sectionsMatching(sections, texts, query, values), [sections, texts, query, values]);
  const searching = query.trim() !== "";

  const apply = () => {
    setApplying(true);
    setApplyError(null);
    saveSettings(changed).then((r) => {
      if (r.restart) {
        setRestarting(true);
        return;
      }
      setStored((prev) => ({ ...prev, ...changed }));
      setNotice(s("PropertiesDialog.settingsApplied"));
      onApplied();
    }, (e) => {
      if (e instanceof ApiError && e.code === "settings.invalid" && e.body && typeof e.body.errors === "object" && e.body.errors) {
        setRefused(e.body.errors as Record<string, string>);
      }
      setApplyError(errorText(e, t("appBar.unreachable")));
    }).finally(() => setApplying(false));
  };
  const discard = () => { setValues(stored); setRefused({}); validateSoon(stored); if (stored.csv !== values.csv) checkFileSoon(stored.csv ?? ""); };
  const close = () => { if (count > 0) setClosing(true); else onClose(); };

  // In a cloud project the plots file is one of the assigned ones and the plot design is the coordinator's: only shown
  const plotDesignLocked = plotFileLocked(data?.info, values);
  const locked = new Set(sections.flatMap((sec) => lockedFields(sec, data?.info, values)));
  const renderField = (field: Field): ReactNode => {
    const props = {
      field, value: values[field.key] ?? "", values, texts, error: errors[field.key], warning: validation?.warnings[field.key],
      changed: isChanged(stored, values, field.key), onChange: (v: string) => change(field.key, v),
      readOnly: locked.has(field.key),
      // The first plot of the plots file, for the preview of the Explorer window's editor
      explorerUrl: data?.info.explorerUrl, previewPoint: fileCheck?.points[0],
    };
    if (field.key === PLOT_FILE) {
      // A plot of the map is assessed in the plots map, which has the file applied: not one typed here, nor with changes pending
      const assess = isChanged(stored, values, PLOT_FILE) ? "notThisFile" as const : count > 0 ? "applyFirst" as const
        : (id: string) => { if (!onAssess(id)) setNotice(t("plotMap.notOpen")); };
      const card = <SampleFileCard key={field.key} {...props} check={fileCheck} checking={checkingFile} checkError={fileCheckError} assess={assess} />;
      // In cloud mode the server assigns the plot files: they are offered first, as the Swing Sample data tab did
      if (!data?.info.cloudMode) return card;
      return (
        <Stack key={field.key} spacing={1.5}>
          <CloudPlotsCard texts={texts} onChosen={(path) => change(PLOT_FILE, path)} />
          {props.readOnly && <Typography variant="body2" color="text.secondary" data-testid="plot-file-assigned">{s("SettingsPage.sampleFile.cloudHint")}</Typography>}
          {card}
        </Stack>
      );
    }
    return <SettingField key={field.key} {...props} />;
  };

  const renderSection = (section: Section, withTitle: boolean) => {
    const visible = section.fields.filter((f) => isVisible(f, values));
    return (
      <Stack key={section.id} spacing={2} data-testid={"section-" + section.id}>
        {withTitle && <Typography variant="h6" component="h2">{s(section.label)}</Typography>}
        {section.hint && !searching && <Typography variant="body2" color="text.secondary">{s(section.hint)}</Typography>}
        {plotDesignLocked && section.id === PLOT_SECTION && (
          <Alert severity="info" data-testid="plot-design-locked">{s("SettingsPage.plot.cloudLocked")}</Alert>
        )}
        {plotDesignLocked && section.id === IMAGERY_SECTION && (
          <Alert severity="info" data-testid="imagery-locked">{s("SettingsPage.imagery.cloudLocked")}</Alert>
        )}
        {section.id === "plot" && !searching ? (
          // The fields two by two (the shape across), the preview beside them, staying in view while they scroll
          <Stack direction={wide ? "row" : "column"} spacing={3} sx={{ alignItems: "flex-start" }}>
            <Box sx={{ flex: 1, minWidth: 0, width: "100%", display: "grid", gap: 2, gridTemplateColumns: width >= breakpoints.sm ? "repeat(2, minmax(0, 1fr))" : "1fr" }}>
              {visible.map((f) => <Box key={f.key} sx={{ gridColumn: f.key === "sample_shape" ? "1 / -1" : undefined }}>{renderField(f)}</Box>)}
            </Box>
            <Box sx={{ width: wide ? 260 : "100%", flexShrink: 0, position: wide ? "sticky" : undefined, top: 0 }}>
              <PlotPreview values={values} plot={validation?.plot ?? null} texts={texts} />
            </Box>
          </Stack>
        ) : (
          // A pair of dates (from, to) side by side; every other field across
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: width >= breakpoints.sm ? "repeat(2, minmax(0, 1fr))" : "1fr" }}>
            {visible.map((f) => <Box key={f.key} sx={{ gridColumn: SIDE_BY_SIDE.has(f.key) ? undefined : "1 / -1" }}>{renderField(f)}</Box>)}
          </Box>
        )}
        {!searching && <SectionExtras section={section} values={values} data={data} texts={texts} onChange={change}
          onRestarting={() => setRestarting(true)} onMessage={setNotice} />}
      </Stack>
    );
  };

  if (restarting) return <RestartingOverlay text={s("SettingsPage.restarting")} />;

  // The sections as tabs over the fields, as in the Swing properties dialog; scrolled when they do not all fit
  // Restore defaults of the open section at the end of the tabs' row, rather than on a row of its own over the fields
  const openSection = sections.find((sec) => sec.id === sectionId);
  const nav = (
    <Stack direction="row" sx={{ alignItems: "center", borderBottom: 1, borderColor: "divider", px: 1, flexShrink: 0 }}>
      <Tabs value={sectionId} onChange={(_, id: string) => setSectionId(id)} variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile
        aria-label={s("SettingsPage.title")} sx={{ flex: 1, minWidth: 0 }}>
        {sections.map((sec) => <Tab key={sec.id} value={sec.id} label={s(sec.label)} sx={{ textTransform: "none", minWidth: 0 }} />)}
      </Tabs>
      {openSection && !(plotDesignLocked && openSection.id === PLOT_SECTION) && (
        <Button size="small" sx={{ flexShrink: 0, mr: 1 }} onClick={() => {
          for (const [k, v] of Object.entries(defaultsOf(openSection, values, lockedFields(openSection, data?.info, values)))) change(k, v);
        }}>
          {s("SettingsPage.restoreDefaults")}
        </Button>
      )}
    </Stack>
  );
  // A dialog over the page, its backdrop around it; the whole window only when too small to leave a margin
  const fullScreen = width < breakpoints.sm;

  return (
    <Dialog open onClose={close} fullScreen={fullScreen} fullWidth maxWidth="md" data-testid="settings-overlay" aria-labelledby="settings-title"
      slotProps={{ paper: { elevation: 24, sx: fullScreen ? undefined : { height: "min(820px, calc(100% - 48px))", m: 3, width: "calc(100% - 48px)", borderRadius: 2 } } }}>
    <Box sx={{ height: "100%", display: "flex", flexDirection: "column" }} data-testid="settings-page">
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", px: 3, py: 1.5 }}>
        <Typography id="settings-title" variant="h5" component="h1" sx={{ fontWeight: 600, flexShrink: 0 }}>{s("SettingsPage.title")}</Typography>
        <Box sx={{ flex: 1 }} />
        <TextField size="small" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={s("SettingsPage.search")}
          aria-label={s("SettingsPage.search")} sx={{ width: compact ? 160 : 260 }}
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }} />
        <IconButton onClick={close} aria-label={s("SettingsPage.close")}><CloseIcon /></IconButton>
      </Stack>
      {loadError && (
        <Alert severity="error" sx={{ mx: 2 }} action={<Button color="inherit" size="small" onClick={() => setLoadAttempt((n) => n + 1)}>{s("SettingsPage.retry")}</Button>}>
          {formatText(s("SettingsPage.loadError"), loadError)}
        </Alert>
      )}
      {!data && !loadError && <LinearProgress sx={{ mx: 2 }} />}
      {data && (
        <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
          {!searching && nav}
          <Box sx={{ flex: 1, minWidth: 0, overflow: "auto", px: 3, py: 2 }}>
            <Box>
              {searching ? (
                matching.length === 0
                  ? <Typography color="text.secondary">{formatText(s("SettingsPage.search.none"), query.trim())}</Typography>
                  : (
                    <Stack spacing={3}>
                      {matching.map((sec) => (
                        <Box key={sec.id}>
                          <ListSubheader disableSticky sx={{ px: 0 }}>{s(sec.label)}</ListSubheader>
                          {renderSection(sec, false)}
                        </Box>
                      ))}
                    </Stack>
                  )
              ) : sections.filter((sec) => sec.id === sectionId).map((sec) => renderSection(sec, false))}
            </Box>
          </Box>
        </Box>
      )}
      <Paper square elevation={3} sx={{ px: 2, py: 1, display: "flex", gap: 1.5, alignItems: "center", flexWrap: "wrap" }} data-testid="apply-bar">
        <Typography variant="body2" color={count ? "text.primary" : "text.secondary"} sx={{ fontWeight: count ? 600 : 400 }}>
          {count === 0 ? s("SettingsPage.noChanges") : count === 1 ? s("SettingsPage.oneChange") : formatText(s("SettingsPage.changes"), count)}
        </Typography>
        {count > 0 && restart && <Typography variant="body2" color="warning.main">{s("SettingsPage.restartNote")}</Typography>}
        {(visibleErrors || fileBlocked) && count > 0 && <Typography variant="body2" color="error">{s("SettingsPage.applyBlocked")}</Typography>}
        {applyError && <Typography variant="body2" color="error">{applyError}</Typography>}
        <Box sx={{ flex: 1 }} />
        <Button onClick={discard} disabled={count === 0 || applying}>{s("SettingsPage.discard")}</Button>
        <Button variant="contained" onClick={apply} disabled={count === 0 || applying || visibleErrors || fileBlocked}>
          {applying ? s("PropertiesDialog.applyingChanges") : s("SettingsPage.apply")}
        </Button>
      </Paper>
      <Dialog open={closing} onClose={() => setClosing(false)} maxWidth="xs">
        <DialogTitle>{s("SettingsPage.title")}</DialogTitle>
        <DialogContent><DialogContentText>{s("SettingsPage.unsavedChanges")}</DialogContentText></DialogContent>
        <DialogActions>
          <Button onClick={() => setClosing(false)} autoFocus>{s("SettingsPage.keepEditing")}</Button>
          <Button color="error" onClick={() => { setClosing(false); onClose(); }}>{s("SettingsPage.discard")}</Button>
        </DialogActions>
      </Dialog>
      <Snackbar open={notice !== null} autoHideDuration={4000} onClose={() => setNotice(null)} message={notice} />
    </Box>
    </Dialog>
  );
}

/** What a section shows besides its fields: the projects, the connection tests, the backup folder. */
function SectionExtras({ section, values, data, texts, onChange, onRestarting, onMessage }: {
  section: Section; values: Values; data: Settings | null; texts: Texts | null; onChange: (key: string, value: string) => void;
  onRestarting: () => void; onMessage: (m: string) => void;
}) {
  const s = (key: string) => serverText(texts, key);
  if (section.id === "project") return <ProjectsCard texts={texts} onRestarting={onRestarting} onMessage={onMessage} />;
  if (section.id === "storage") {
    const postgres = values.db_driver === "POSTGRESQL";
    // The cloud project's fields show only for a cloud project (SettingsModel.CLOUD_PROJECT), and their buttons with them;
    // the accounts signed in, always
    const cloud = values.db_driver === "CLOUD";
    return (
      <Stack spacing={2.5}>
        {postgres && (
          <ConnectionTestButton label={s("OptionWizard.135")} testing={s("SettingsPage.testing")} test={() => testDatabase({
            host: values.db_host ?? "", port: values.db_port ?? "", name: values.db_name ?? "", username: values.db_username ?? "", password: values.db_password ?? "",
          })} />
        )}
        {/* What the other computers type as the host of a PostgreSQL database on this one: nothing to do with the other choices */}
        {postgres && <Typography variant="body2" color="text.secondary">{s("OptionWizard.4")} {data?.info.computerIp}</Typography>}
        {cloud && (
          <Stack spacing={1.5}>
            <CloudTokenLogin url={values.cloud_sync_url ?? ""} texts={texts} onToken={(token) => onChange("cloud_sync_token", token)} />
            <ConnectionTestButton label={s("DatabaseServerPanel.cloudTestButton")} testing={s("SettingsPage.testing")} test={() => testCloud({
              url: values.cloud_sync_url ?? "", projectId: values.cloud_project_id ?? "", token: values.cloud_sync_token ?? "",
            })} />
          </Stack>
        )}
        {!postgres && (
          <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", flexWrap: "wrap" }}>
            <Button variant="outlined" size="small" onClick={() => openBackupFolder().catch(() => { /* the folder may not exist yet */ })}>
              {s("OptionWizard.10")}
            </Button>
            <Typography variant="caption" color="text.secondary">{data?.info.backupFolder}</Typography>
          </Stack>
        )}
        <CloudAccountsCard />
      </Stack>
    );
  }
  return null;
}

/**
 * Log in... of the Swing DatabaseServerPanel: the login of the cloud server typed above, which puts the token into its
 * field; Apply saves it with the rest. A server is needed first.
 */
function CloudTokenLogin({ url, texts, onToken }: { url: string; texts: Texts | null; onToken: (token: string) => void }) {
  const s = (key: string) => serverText(texts, key);
  const [open, setOpen] = useState(false);
  const [missingUrl, setMissingUrl] = useState(false);
  useEffect(() => { if (url.trim()) setMissingUrl(false); }, [url]);
  return (
    <Stack spacing={1} sx={{ alignItems: "flex-start" }}>
      <Button variant="outlined" size="small" data-testid="cloud-token-login"
        onClick={() => (url.trim() ? setOpen(true) : setMissingUrl(true))}>
        {s("DatabaseServerPanel.cloudLoginButton")}
      </Button>
      {missingUrl && <Typography variant="body2" color="error">{s("DatabaseServerPanel.cloudUrlRequired")}</Typography>}
      <CloudLoginDialog open={open} texts={texts} onCancel={() => setOpen(false)}
        onSubmit={(c) => cloudToken(url.trim(), c.username, c.password, c.code).then((r) => { onToken(r.token); setOpen(false); })} />
    </Stack>
  );
}

/** A Test connection button with the answer under it, as the dialogs of the Swing panels. */
function ConnectionTestButton({ label, testing, test }: { label: string; testing: string; test: () => Promise<ConnectionTest> }) {
  const t = useT();
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ConnectionTest | null>(null);
  const run = () => {
    setRunning(true);
    setResult(null);
    test().then(setResult, (e) => setResult({ ok: false, message: errorText(e, t("appBar.unreachable")) })).finally(() => setRunning(false));
  };
  return (
    <Stack spacing={1} sx={{ alignItems: "flex-start" }}>
      <Button variant="outlined" size="small" onClick={run} disabled={running}>{running ? testing : label}</Button>
      {result && <Alert severity={result.ok ? "success" : "error"} sx={{ whiteSpace: "pre-line" }}>{result.message}</Alert>}
    </Stack>
  );
}
