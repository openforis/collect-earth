import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import MuiAppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import Snackbar from "@mui/material/Snackbar";
import Toolbar from "@mui/material/Toolbar";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import MenuBookOutlinedIcon from "@mui/icons-material/MenuBookOutlined";
import MenuIcon from "@mui/icons-material/Menu";
import CloudDoneOutlinedIcon from "@mui/icons-material/CloudDoneOutlined";
import CloudOffOutlinedIcon from "@mui/icons-material/CloudOffOutlined";
import CloudOutlinedIcon from "@mui/icons-material/CloudOutlined";
import CloudUploadOutlinedIcon from "@mui/icons-material/CloudUploadOutlined";
import ComputerOutlinedIcon from "@mui/icons-material/ComputerOutlined";
import LoginOutlinedIcon from "@mui/icons-material/LoginOutlined";
import PersonIcon from "@mui/icons-material/Person";
import PowerSettingsNewIcon from "@mui/icons-material/PowerSettingsNew";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import SyncProblemOutlinedIcon from "@mui/icons-material/SyncProblemOutlined";
import { Logo } from "@shared/Logo";
import type { AppInfo } from "../appInfo";
import { actionOf, errorText, operatorRequired, quitServer, type AppAction } from "../appBar";
import { droppedKind, droppedRefusal } from "../project";
import { cloudLogin, setErrorsShown as setErrorsShown_, uploadFile, whoConfirmed } from "../projectApi";
import { saveSettings } from "../settingsApi";
import { useT } from "../i18n";
import { CLOUD_DASHBOARD_NOTE, appMenus, type MenuItem as AppMenuItem } from "../menus";
import { type ChipIcon, type ProjectChip, cloudProjectOf, fallbackState, projectChip, serverOf, useCloudState, youChip } from "../cloud";
import { AppDrawer, DRAWER_ID } from "./AppDrawer";
import { serverText, type Texts } from "../serverTexts";
import { formatText } from "../settings";
import { ExportDialog } from "./data/ExportDialog";
import { ImportDialog } from "./data/ImportDialog";
import { runAction } from "../toolsApi";
import { DeletePlotsDialog } from "./tools/DeletePlotsDialog";
import { DivideCsvDialog } from "./tools/DivideCsvDialog";
import { IpccDialog } from "./tools/IpccDialog";
import { LoadKmlDialog } from "./tools/LoadKmlDialog";
import { PlotFilesDialog } from "./tools/PlotFilesDialog";
import { MissingPlotsDialog } from "./tools/MissingPlotsDialog";
import { NoticeDialog } from "./notices/NoticeDialog";
import { CloudLoginDialog } from "./project/CloudLoginDialog";
import { CloudStatusDialog } from "./project/CloudStatusDialog";
import { SignOutDialog } from "./project/SignOutDialog";
import { ImportCepDialog } from "./project/ImportCepDialog";
import { ProjectsDialog } from "./project/ProjectsDialog";
import { JoinCloudDialog } from "./project/JoinCloudDialog";
import { WhoDialog } from "./project/WhoDialog";
import { LanguageDialog } from "./project/LanguageDialog";
import { SendToCloudDialog } from "./project/SendToCloudDialog";
import { SEND_TO_CLOUD } from "../notices";
import { AboutDialog } from "./help/AboutDialog";
import { TextDialog } from "./help/TextDialog";
import { RestartingOverlay } from "./settings/RestartingOverlay";

interface Props {
  info: AppInfo;
  texts: Texts | null;
  /** Reads /api/app again, after the operator changed. */
  reload: () => void;
  /** Opens the settings page (the Settings menu). */
  onSettings: () => void;
  /** The introduction (App, intro.ts): its tips are on, and what Help asks of it */
  tips: boolean;
  onIntro: (ask: "showAround" | "whatChanged" | "tips") => void;
  /** Closes the plot open (MapController.closeForm): its last changes are saved as the person who opened it */
  closeForm: () => void;
}

/**
 * The bar over the page: the project and where it keeps its data (the project chip: this computer, or the cloud project
 * and its sending), the menus of the Swing window (menus.ts), you (your name, or the cloud account) and Quit. It asks for your name
 * when there is none, as the Swing window did at start-up, and once Collect Earth quits it covers the page, which can
 * do nothing more.
 */
export function AppBar({ info, texts, reload, onSettings, tips, onIntro, closeForm }: Props) {
  const t = useT();
  // Where the project keeps its data and how its sending goes; what /api/app knows until it is read
  const [cloudNow, refreshCloud] = useCloudState(info.cloud);
  const cloud = cloudNow ?? fallbackState(info.project, info.cloud);
  const server = serverOf(cloud.project);
  // The note of the cloud dashboard's entry names the server ({0}) in the drawer; none while the server is not known
  const barTexts = useMemo(() => (texts && info.cloud
    ? { ...texts, [CLOUD_DASHBOARD_NOTE]: server ? formatText(texts[CLOUD_DASHBOARD_NOTE] ?? "", server) : "" }
    : texts), [texts, info.cloud, server]);
  const s = (key: string) => serverText(barTexts, key);
  const menus = useMemo(() => appMenus({ surveyGuide: info.surveyGuide, client: info.client, cloud: info.cloud }), [info.surveyGuide, info.client, info.cloud]);
  // Whether the drawer of the menus is open
  const [open, setOpen] = useState(false);
  const [operatorOpen, setOperatorOpen] = useState(false);
  // The operator just saved, shown (and no longer missing) at once, until /api/app is read again
  const [savedOperator, setSavedOperator] = useState<string | null>(null);
  useEffect(() => setSavedOperator(null), [info]);
  const operator = savedOperator ?? info.operator;
  const [quitOpen, setQuitOpen] = useState(false);
  const [closed, setClosed] = useState(false);
  // The dialog of a menu that is open
  const [dialog, setDialog] = useState<Exclude<AppAction, "quit" | "settings" | "analyse" | "dataFolder" | "myDashboard" | "surveyGuide" | "manual" | "support" | "updates" | "showExceptions"> | null>(null);
  // What a quick action (open the data folder, the manual...) answered when it could not be done
  const [actionError, setActionError] = useState<string | null>(null);
  const forced = operatorRequired({ ...info, operator });
  // Help > Show exception errors: the setting, flipped here as the server is told
  const [errorsShown, setErrorsShown] = useState(info.errorsShown);
  useEffect(() => setErrorsShown(info.errorsShown), [info.errorsShown]);
  // Cloud mode with nobody logged in: the question, then the login (CollectEarthWindow.promptCloudLogin)
  const [cloudPrompt, setCloudPrompt] = useState<"ask" | "login" | "done">("ask");
  useEffect(() => { if (info.cloudLoginNeeded) setCloudPrompt("ask"); }, [info.cloudLoginNeeded]);
  // Switch person in a cloud project: the account signs out (asked about its plots not sent), then the next one signs in
  const [switching, setSwitching] = useState(false);
  // Who is collecting, asked at this start (Settings' "ask who is collecting at each start"): answered here at once
  const [whoAnswered, setWhoAnswered] = useState(false);
  // A file dropped on the page, once the server has it: a project to import, a KML to load, a plots file to use
  const [dropped, setDropped] = useState<{ kind: "cep" | "kml" | "plots"; path: string } | null>(null);
  const [restarting, setRestarting] = useState(false);
  // Read when the upload ends, after the drop's render: a dialog opened meanwhile (an export job, maybe) must stay
  const busy = useRef(false);
  busy.current = dialog !== null || dropped !== null;
  useDroppedFiles((file) => {
    if (busy.current) return;
    const kind = droppedKind(file.name);
    if (!kind) { setActionError(s("ProjectPage.drop.unknown")); return; }
    const refusal = droppedRefusal(kind, info.cloud, info.client);
    if (refusal) { setActionError(s(refusal)); return; }
    uploadFile(file).then((r) => {
      if (busy.current) return;
      setDropped({ kind, path: r.path });
      setDialog(kind === "cep" ? "importCep" : kind === "kml" ? "loadKml" : null);
    }, (e) => setActionError(errorText(e, t("appBar.unreachable"))));
  });
  const usePlotsFile = () => {
    if (!dropped) return;
    setDropped(null);
    saveSettings({ csv: dropped.path }).then((r) => { if (r.restart) setRestarting(true); else reload(); }, (e) => setActionError(errorText(e, t("appBar.unreachable"))));
  };

  // What each action does; typed by AppAction, so an action added to appBar.ts and not handled here does not compile
  const quick = (name: string) => () => runAction(name).catch((e) => setActionError(errorText(e, t("appBar.unreachable"))));
  const actions: Record<AppAction, () => void> = {
    quit: () => setQuitOpen(true), settings: onSettings,
    export: () => setDialog("export"), import: () => setDialog("import"),
    analyse: quick("openAnalysis"), lulucf: () => setDialog("lulucf"), loadKml: () => setDialog("loadKml"),
    dataFolder: quick("openDataFolder"), myDashboard: quick("openDashboard"),
    missingPlots: () => setDialog("missingPlots"), divideCsv: () => setDialog("divideCsv"), deletePlots: () => setDialog("deletePlots"),
    sendToCloud: () => setDialog("sendToCloud"),
    importCep: () => { setDropped(null); setDialog("importCep"); }, projects: () => setDialog("projects"), plotFiles: () => setDialog("plotFiles"),
    // Another person collects from now on (docs/plans/2026-12-14-several-people-one-computer.md): in a cloud project the
    // account signs out and the next one signs in; in a local one the name is changed. The plot open is closed first: its
    // form decided whose it is when it opened, and the next person would otherwise change it without being asked
    switchPerson: () => {
      closeForm();
      setDialog(null);
      if (!info.cloud) setOperatorOpen(true);
      else if (info.cloudLoginNeeded) setCloudPrompt("login");
      else setSwitching(true);
    }, cloudSignIn: () => setDialog("cloudSignIn"), joinCloud: () => setDialog("joinCloud"), cloudStatus: () => setDialog("cloudStatus"), language: () => setDialog("language"),
    surveyGuide: quick("openSurveyGuide"), manual: quick("openManual"), support: quick("openSupport"), updates: quick("runUpdater"),
    log: () => setDialog("log"), disclaimer: () => setDialog("disclaimer"), about: () => setDialog("about"),
    showAround: () => onIntro("showAround"), whatChanged: () => onIntro("whatChanged"), tips: () => onIntro("tips"),
    showExceptions: () => {
      const shown = !errorsShown;
      setErrorsShown(shown);
      setErrorsShown_(shown).catch((e) => { setErrorsShown(!shown); setActionError(errorText(e, t("appBar.unreachable"))); });
    },
  };
  const close = () => { setDialog(null); setDropped(null); };
  // The offer made after joining a cloud project, answered with Send (NoticeDialog)
  useEffect(() => {
    const openSend = () => setDialog("sendToCloud");
    window.addEventListener(SEND_TO_CLOUD, openSend);
    return () => window.removeEventListener(SEND_TO_CLOUD, openSend);
  }, []);
  const toggles: Record<string, boolean> = { showExceptions: errorsShown, tips };
  const run = (item: AppMenuItem) => {
    setOpen(false);
    const action = actionOf(item);
    if (action) actions[action]();
  };

  const chip = projectChip(cloud, t, (iso) => new Date(iso).toLocaleString(info.language));
  // You in a cloud project: the account and its role (a local project has none)
  const you = youChip(cloud.project, operator, formatText(s("User.cloudTip"), cloud.project.account ?? operator ?? ""), t);
  // The login names the server and the cloud project once they are known
  const signInTo = cloud.project.mode === "cloud" && server ? t("cloud.signInTo", { server, project: cloudProjectOf(cloud.project) }) : null;

  if (closed) return <ClosedOverlay text={t("appBar.closed")} />;
  if (restarting) return <RestartingOverlay text={s("SettingsPage.restarting")} />;

  return (
    <MuiAppBar position="static" color="default" elevation={1}>
      {/* No media query (the gutters of Toolbar have one): in Google Earth Web's panel the frame is the whole window while a
          dialog is open (panelDialogs.ts), and the bar behind it would move */}
      <Toolbar variant="dense" disableGutters sx={{ gap: 1, px: 1 }}>
        {/* A filled button that says "Menu": an icon alone (three lines, then three dots) was hard to find, as people told */}
        <Button variant="contained" size="small" startIcon={<MenuIcon />} id="app-menu-button-all" sx={{ flexShrink: 0 }}
          aria-controls={open ? DRAWER_ID : undefined} aria-expanded={open} onClick={() => setOpen(true)}>
          {t("appBar.menu")}
        </Button>
        {/* In a narrow panel the logo is what goes, whole, before your name is cut or Quit leaves the bar: this box shrinks
            first, and a logo that no longer fits beside its 1px neighbour wraps to a second line, which is not shown */}
        <Box sx={{ display: "flex", flexWrap: "wrap", height: 40, overflow: "hidden", minWidth: 0, flexShrink: 1000 }}>
          {/* as tall as the line, or the second line would start at the top and show */}
          <Box sx={{ width: "1px", height: 40 }} />
          <Logo sx={{ height: 40, flexShrink: 0 }} />
        </Box>
        {/* Where the project keeps its data, always in sight: this computer, or the cloud project and its sending */}
        {info.project && <ProjectChipView chip={chip} onStatus={() => setDialog("cloudStatus")} onSignIn={() => setCloudPrompt("login")} />}
        <Box sx={{ flex: 1 }} />
        {/* The survey's guide (how to interpret the plots), in sight beside the form: it was an entry of the Help menu only */}
        {info.surveyGuide && (
          <Tooltip title={s("CollectEarthWindow.70")}>
            <IconButton size="small" color="primary" aria-label={s("CollectEarthWindow.70")} onClick={actions.surveyGuide} data-testid="survey-guide-button">
              <MenuBookOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
        {/* The settings beside you, one click from the plot form, without going through the menus */}
        <Tooltip title={t("appBar.settingsTip")}>
          <IconButton size="small" aria-label={s("CollectEarthWindow.15")} onClick={onSettings} data-testid="settings-button">
            <SettingsOutlinedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        {/* You: in a cloud project the account signed in (its sync status on click; the project chip has the cloud's
            state), else the name you typed */}
        {info.cloud ? (
          info.cloudLoginNeeded ? (
            <Tooltip title={s("User.signInTip")}>
              <Chip icon={<LoginOutlinedIcon />} size="small" variant="outlined" onClick={() => setCloudPrompt("login")}
                label={s("User.signIn")} data-testid="user-chip" />
            </Tooltip>
          ) : (
            <Tooltip title={you.tip} describeChild>
              <Chip icon={<PersonIcon />} size="small" variant="outlined" onClick={() => setDialog("cloudStatus")}
                label={you.short} aria-label={you.name} sx={USER_CHIP_SX} data-testid="user-chip" />
            </Tooltip>
          )
        ) : (
          <Tooltip title={s("User.nameTip")}>
            <Chip icon={<PersonIcon />} size="small" variant="outlined" onClick={() => setOperatorOpen(true)}
              label={operator || s("User.name")} sx={USER_CHIP_SX} data-testid="user-chip" />
          </Tooltip>
        )}
        {/* Quit, always in sight and red, so it is not taken for anything else: closing the window only asks whether to quit, and the icon by the clock is easy to miss */}
        {/* No edge="end": its -12px margin is more than the bar's padding, and the button stood past the panel's edge, which
            then scrolled both ways (sideways, and down by the height of that scroll bar, the page being 100vh tall) */}
        <Tooltip title={t("appBar.quitTip")}>
          <IconButton color="error" aria-label={s("WindowClosed.quit")} onClick={() => setQuitOpen(true)} data-testid="quit-button">
            <PowerSettingsNewIcon />
          </IconButton>
        </Tooltip>
      </Toolbar>

      <AppDrawer open={open} onClose={() => setOpen(false)} menus={menus} project={info.project}
        texts={barTexts} toggles={toggles} onRun={run} />

      {/* Who is working: asked at the first start, and from the name in the bar. Hidden while one of its ways (the
          sign-in, the join) is open; it comes back if that is cancelled with nobody named yet */}
      <WhoDialog open={(forced || operatorOpen) && dialog === null && !quitOpen} forced={forced} operator={operator} texts={texts} accounts={cloud.accounts}
        onCancel={() => setOperatorOpen(false)}
        onSaved={(name) => { setSavedOperator(name); setOperatorOpen(false); reload(); }}
        onQuit={() => setQuitOpen(true)}
        onSignIn={() => { setOperatorOpen(false); setDialog("cloudSignIn"); }}
        onJoin={() => { setOperatorOpen(false); setDialog("joinCloud"); }}
        onProjects={() => { setOperatorOpen(false); setDialog("projects"); }} />
      <QuitDialog open={quitOpen} texts={texts} onKeepOpen={() => setQuitOpen(false)} onClosed={() => setClosed(true)} />
      <ExportDialog open={dialog === "export"} texts={texts} language={info.language} onClose={close} />
      <ImportDialog open={dialog === "import"} texts={texts} language={info.language} onClose={close} />
      <IpccDialog open={dialog === "lulucf"} texts={texts} onClose={close} />
      <PlotFilesDialog open={dialog === "plotFiles"} texts={texts} onClose={close} />
      <LoadKmlDialog open={dialog === "loadKml"} texts={texts} onClose={close} kml={dropped?.kind === "kml" ? dropped.path : null} />
      <MissingPlotsDialog open={dialog === "missingPlots"} texts={texts} onClose={close} />
      <DivideCsvDialog open={dialog === "divideCsv"} texts={texts} onClose={close} />
      <DeletePlotsDialog open={dialog === "deletePlots"} texts={texts} onClose={close} />
      <ImportCepDialog open={dialog === "importCep"} texts={texts} onClose={close} path={dropped?.kind === "cep" ? dropped.path : null} />
      <ProjectsDialog open={dialog === "projects" || dialog === "cloudSignIn"} signIn={dialog === "cloudSignIn"} defaultServer={cloudNow?.defaultServer}
        texts={texts} onClose={() => { close(); refreshCloud(); }} onRestarting={() => setRestarting(true)} />
      <JoinCloudDialog open={dialog === "joinCloud"} texts={texts} onClose={close} onSignIn={() => setDialog("cloudSignIn")} />
      <SendToCloudDialog open={dialog === "sendToCloud"} texts={texts} operator={operator} onClose={close} />
      <CloudStatusDialog open={dialog === "cloudStatus"} texts={texts} language={info.language} cloud={cloudNow}
        onClose={() => { close(); refreshCloud(); }} onSwitch={actions.switchPerson} />
      <SignOutDialog open={switching} switching server={cloud.project.server ?? ""} serverName={server}
        onClose={() => setSwitching(false)}
        onSignedOut={() => { setSwitching(false); setSavedOperator(""); setCloudPrompt("login"); reload(); refreshCloud(); }} />
      {/* A computer several people collect on: is the person named the one collecting? Asked once per start */}
      <Dialog open={info.askWho === true && !whoAnswered && dialog === null && !switching && !forced && !quitOpen && !info.cloudLoginNeeded}
        maxWidth="xs" data-testid="ask-who">
        <DialogTitle>{t("askWho.title")}</DialogTitle>
        <DialogContent><DialogContentText>{t(info.cloud ? "askWho.cloud" : "askWho.local", { name: (info.cloud ? cloud.project.account : null) ?? operator ?? "" })}</DialogContentText></DialogContent>
        <DialogActions>
          <Button onClick={() => { setWhoAnswered(true); whoConfirmed().catch(() => undefined); actions.switchPerson(); }}>{t("askWho.other")}</Button>
          <Button variant="contained" autoFocus onClick={() => { setWhoAnswered(true); whoConfirmed().catch(() => undefined); }}>{t("askWho.yes", { name: (info.cloud ? cloud.project.account : null) ?? operator ?? "" })}</Button>
        </DialogActions>
      </Dialog>
      <LanguageDialog open={dialog === "language"} texts={texts} languages={info.languages} current={info.language} onClose={close} />
      <AboutDialog open={dialog === "about"} texts={texts} info={info} onClose={close} />
      <TextDialog open={dialog === "disclaimer"} texts={texts} name="disclaimer" onClose={close} />
      <TextDialog open={dialog === "log"} texts={texts} name="log" onClose={close} />
      {/* Cloud mode with nobody logged in: the question, then the login; Cancel leaves it, as the Swing window did. The
          login is also the project chip's, when the server no longer takes the sign-in */}
      <Dialog open={info.cloudLoginNeeded && cloudPrompt === "ask"} maxWidth="xs" data-testid="cloud-prompt">
        <DialogTitle>{signInTo ?? s("CloudLoginDialog.title")}</DialogTitle>
        <DialogContent><DialogContentText>{s("CollectEarthWindow.cloudNotLoggedIn")}</DialogContentText></DialogContent>
        <DialogActions>
          <Button onClick={() => setCloudPrompt("done")}>{s("CloudLoginDialog.cancelButton")}</Button>
          <Button variant="contained" onClick={() => setCloudPrompt("login")} autoFocus>{s("CloudLoginDialog.loginButton")}</Button>
        </DialogActions>
      </Dialog>
      <CloudLoginDialog open={cloudPrompt === "login"} texts={texts} intro={signInTo} onCancel={() => setCloudPrompt("done")}
        onSubmit={(c) => cloudLogin(c.username, c.password, c.code).then((r) => { setSavedOperator(r.operator); setCloudPrompt("done"); reload(); refreshCloud(); })} />
      {/* A dropped plots file: use it as the project's plots file? */}
      <Dialog open={dropped?.kind === "plots" && dialog === null} maxWidth="sm" onClose={() => setDropped(null)} data-testid="drop-plots">
        <DialogTitle>{s("ProjectPage.drop.plotsTitle")}</DialogTitle>
        <DialogContent><DialogContentText sx={{ wordBreak: "break-all" }}>{formatText(s("ProjectPage.drop.plots"), dropped?.path ?? "")}</DialogContentText></DialogContent>
        <DialogActions>
          <Button onClick={() => setDropped(null)}>{t("appBar.cancel")}</Button>
          <Button variant="contained" onClick={usePlotsFile}>{s("ProjectPage.drop.use")}</Button>
        </DialogActions>
      </Dialog>
      <NoticeDialog />
      <Snackbar open={actionError !== null} autoHideDuration={6000} onClose={() => setActionError(null)} message={actionError} />
    </MuiAppBar>
  );
}

/** The Swing window's confirmation before quitting, which stops the server. */
function QuitDialog({ open, texts, onKeepOpen, onClosed }: {
  open: boolean; texts: Texts | null; onKeepOpen: () => void; onClosed: () => void;
}) {
  const s = (key: string) => serverText(texts, key);
  const [quitting, setQuitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (open) setError(null); }, [open]);

  const quit = () => {
    setQuitting(true);
    quitServer().then(onClosed, (e) => { setError(errorText(e, "")); setQuitting(false); });
  };

  return (
    <Dialog open={open} onClose={quitting ? undefined : onKeepOpen} maxWidth="xs">
      <DialogTitle>{s("CollectEarthWindow.23")}</DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ whiteSpace: "pre-line" }}>{s("CollectEarthWindow.22")}</DialogContentText>
        {error && <Typography color="error" variant="body2" sx={{ mt: 2 }}>{error}</Typography>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onKeepOpen} disabled={quitting} autoFocus>{s("CollectEarthWindow.37")}</Button>
        <Button color="error" variant="contained" onClick={quit} disabled={quitting}>{s("CollectEarthWindow.42")}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** Over everything once Collect Earth has quit: the page stays in the browser, but no call would be answered. */
function ClosedOverlay({ text }: { text: string }) {
  return (
    <Box role="alert" data-blocks-intro sx={{
      position: "fixed", inset: 0, zIndex: (theme) => theme.zIndex.modal + 1, bgcolor: "background.default",
      display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, p: 3, textAlign: "center",
    }}>
      <Logo sx={{ height: 64 }} />
      <Typography variant="h6">{text}</Typography>
    </Box>
  );
}

/**
 * A file dropped anywhere on the page, as the Swing window took one dropped on it (CollectEarthTransferHandler): one
 * file at a time. The browser would otherwise open the file in place of the page.
 */
function useDroppedFiles(onFile: (file: File) => void) {
  const handler = useRef(onFile);
  handler.current = onFile;
  useEffect(() => {
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } };
    const drop = (e: DragEvent) => {
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      e.preventDefault();
      handler.current(file);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => { window.removeEventListener("dragover", over); window.removeEventListener("drop", drop); };
  }, []);
}

/** The name chip is what gives way in a narrow panel (its name ends in "…"), so the bar never goes past its edge */
const USER_CHIP_SX = { maxWidth: 140, minWidth: 0 } as const;

const CHIP_ICONS: Record<ChipIcon, ReactElement> = {
  computer: <ComputerOutlinedIcon />, cloud: <CloudOutlinedIcon />, sent: <CloudDoneOutlinedIcon />, waiting: <CloudUploadOutlinedIcon />,
  offline: <CloudOffOutlinedIcon />, failed: <SyncProblemOutlinedIcon />, signIn: <LoginOutlinedIcon />,
};

/**
 * The project chip (cloud.ts, projectChip): only its icon shows, the whole of it is its name and the tooltip its
 * description. A click shows the sync status, or the login when the server wants one.
 */
function ProjectChipView({ chip, onStatus, onSignIn }: { chip: ProjectChip; onStatus: () => void; onSignIn: () => void }) {
  const onClick = chip.action === "status" ? onStatus : chip.action === "signIn" ? onSignIn : undefined;
  return (
    <Tooltip title={chip.tip} describeChild>
      {/* A local project's chip does nothing, but takes the focus, for its tooltip to be read */}
      <Chip icon={CHIP_ICONS[chip.icon]} size="small" variant="outlined" color={chip.color} onClick={onClick}
        label={chip.status ? chip.label + " · " + chip.status : chip.label} aria-label={chip.name}
        {...(onClick ? {} : { tabIndex: 0, role: "img" })} data-testid="project-chip" data-state={chip.icon}
        sx={{ flexShrink: 0, minWidth: 0, maxWidth: 320, "& .MuiChip-label": { display: "none" }, "& .MuiChip-icon": { mx: "4px !important" } }} />
    </Tooltip>
  );
}
