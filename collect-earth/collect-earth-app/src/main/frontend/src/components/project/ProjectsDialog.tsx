import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import Divider from "@mui/material/Divider";
import FormControl from "@mui/material/FormControl";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormLabel from "@mui/material/FormLabel";
import Radio from "@mui/material/Radio";
import RadioGroup from "@mui/material/RadioGroup";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Tooltip from "@mui/material/Tooltip";
import CloudOutlinedIcon from "@mui/icons-material/CloudOutlined";
import ComputerOutlinedIcon from "@mui/icons-material/ComputerOutlined";
import PersonIcon from "@mui/icons-material/Person";
import { ApiError } from "../../apiClient";
import { errorText } from "../../appBar";
import { cloudProjectServers, roleOf } from "../../cloud";
import { useT } from "../../i18n";
import { cloudProjects, cloudSignIn, openCloudProject, type CloudProject } from "../../projectApi";
import { serverText, type Texts } from "../../serverTexts";
import { formatText } from "../../settings";
import { ProjectsCard } from "../settings/ProjectsCard";
import { CloudLoginDialog } from "./CloudLoginDialog";

/** A server's host name ("cloud.collectearth.org" of its address); null when it is no address */
function hostOf(server: string | null | undefined): string | null {
  try {
    return server ? new URL(server).host : null;
  } catch {
    return null;
  }
}

interface Props {
  open: boolean;
  texts: Texts | null;
  onClose: () => void;
  /** A project loaded: Collect Earth restarts with it */
  onRestarting: () => void;
  /** Opened to sign in (Project > Sign in to Collect Earth Cloud, or the join's "no link"): the sign-in shows at once */
  signIn?: boolean;
  /** The cloud server the sign-in offers (the cloud state's defaultServer) */
  defaultServer?: string | null;
}

/**
 * Project > Switch project: the projects loaded on this computer, as the Settings page lists them (each marked on this
 * computer or cloud), and the cloud projects of the user signed in here, with your role, their server when they are on
 * several, and those already on this computer; each opened with a click.
 */
export function ProjectsDialog({ open, texts, onClose, onRestarting, signIn = false, defaultServer }: Props) {
  const s = (key: string) => serverText(texts, key);
  const [message, setMessage] = useState<string | null>(null);
  // The sign-in with the account's user name and password (no invitation): someone who collects in the office signs in
  // on their own computer and opens their project from the list, with their plots as they left them
  const [signingIn, setSigningIn] = useState(false);
  // The cloud server: Open Foris's free one, or another, whose address is typed
  const [other, setOther] = useState(false);
  const [server, setServer] = useState("");
  const [signedIn, setSignedIn] = useState<{ projects: number } | null>(null);
  const [listed, setListed] = useState(0);
  useEffect(() => {
    if (open) { setMessage(null); setSignedIn(null); setOther(false); setServer(""); setSigningIn(signIn); }
  }, [open, signIn, defaultServer]);

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth data-testid="projects-dialog">
      <DialogContent>
        {message && <Alert severity="info" sx={{ mb: 1.5 }}>{message}</Alert>}
        {/* Mounted only while open, so the lists are fresh each time */}
        {/* Opened to sign in: the account's cloud projects first, the projects of this computer after them */}
        {open && !signIn && <ProjectsCard texts={texts} onRestarting={onRestarting} onMessage={setMessage} />}
        {open && <CloudProjects key={listed} texts={texts} onRestarting={onRestarting} first={signIn} />}
        {signedIn?.projects === 0 && <Alert severity="info" sx={{ mt: 2 }} data-testid="cloud-sign-in-none">{s("CloudSignIn.none")}</Alert>}
        <Stack sx={{ mt: 2, mb: signIn ? 2 : 0, alignItems: "flex-start" }}>
          <Button variant="outlined" size="small" startIcon={<CloudOutlinedIcon />} onClick={() => setSigningIn(true)} data-testid="cloud-sign-in">
            {s("CloudSignIn.button")}
          </Button>
        </Stack>
        {open && signIn && <ProjectsCard texts={texts} onRestarting={onRestarting} onMessage={setMessage} />}
        <CloudLoginDialog open={open && signingIn} texts={texts} title={s("CloudSignIn.title")} intro={s("CloudSignIn.intro")} onCancel={() => setSigningIn(false)}
          before={
            // The server: Open Foris's free one unless another is chosen, whose address is then typed
            <FormControl>
              <FormLabel id="cloud-sign-in-server-label">{s("CloudSignIn.server")}</FormLabel>
              <RadioGroup aria-labelledby="cloud-sign-in-server-label" value={other ? "other" : "default"} onChange={(e) => setOther(e.target.value === "other")}>
                <FormControlLabel value="default" control={<Radio size="small" />} data-testid="cloud-sign-in-default"
                  label={formatText(s("CloudSignIn.serverDefault"), hostOf(defaultServer) ?? "cloud.collectearth.org")} />
                <FormControlLabel value="other" control={<Radio size="small" />} label={s("CloudSignIn.serverOther")} data-testid="cloud-sign-in-other" />
              </RadioGroup>
              {other && (
                <TextField autoFocus label={s("CloudSignIn.serverAddress")} helperText={s("CloudSignIn.serverHelp")} value={server} onChange={(e) => setServer(e.target.value)}
                  size="small" sx={{ mt: 1 }} slotProps={{ htmlInput: { spellCheck: false, "data-testid": "cloud-sign-in-server" } }} />
              )}
            </FormControl>
          }
          onSubmit={(c) => (other && !server.trim()
            // Another server, and none typed: said before anything is sent (an empty address would mean the free one)
            ? Promise.reject(new Error(s("CloudSignIn.serverInvalid")))
            : cloudSignIn(other ? server.trim() : "", c.username, c.password, c.code)).then((projects) => {
            setSigningIn(false);
            setSignedIn({ projects: projects.length });
            setListed((n) => n + 1);
          })} />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{s("OptionWizard.24")}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** The cloud projects of the user signed in here; nothing at all when nobody is, or they have none. */
function CloudProjects({ texts, onRestarting, first = false }: { texts: Texts | null; onRestarting: () => void; /** Nothing is above it: no line over it */ first?: boolean }) {
  const t = useT();
  const s = (key: string) => serverText(texts, key);
  const [projects, setProjects] = useState<CloudProject[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  // This computer has plots of the project's survey saved under other people's names: asked before opening it
  const [others, setOthers] = useState<{ project: CloudProject; message: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    cloudProjects(controller.signal).then(setProjects, (e) => { if (!controller.signal.aborted) setError(errorText(e, t("appBar.unreachable"))); });
    return () => controller.abort();
  }, [t]);

  const openProject = (p: CloudProject, othersConfirmed = false) => {
    setOpening(p.projectId);
    setError(null);
    setOthers(null);
    openCloudProject(p.projectId, p.server, othersConfirmed).then((r) => { if (r.restart) onRestarting(); },
      (e) => {
        if (e instanceof ApiError && e.code === "cloud.othersRecords") setOthers({ project: p, message: e.message });
        else setError(errorText(e, t("appBar.unreachable")));
        setOpening(null);
      });
  };

  if (!error && projects.length === 0) return null;
  // The server once for the list, or by each project when they are on several (cloud.ts)
  const servers = cloudProjectServers(projects);
  const serverMark = (server: string) => (
    <Chip size="small" variant="outlined" icon={<CloudOutlinedIcon />} label={t("cloud.cloud", { server })} data-testid="cloud-project-server" />
  );
  return (
    <Stack spacing={1.5} sx={{ mt: first ? 0 : 2 }} data-testid="cloud-projects">
      {!first && <Divider />}
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 0.5 }}>
        <Typography variant="subtitle2">{s("CloudProjects.title")}</Typography>
        {servers.list && serverMark(servers.list)}
      </Stack>
      {error && <Alert severity="warning">{error}</Alert>}
      {others && (
        <Alert severity="warning" sx={{ whiteSpace: "pre-line" }} data-testid="open-others-records"
          action={<Stack spacing={1}>
            <Button color="warning" variant="contained" size="small" onClick={() => openProject(others.project, true)}>{t("cloud.others.open")}</Button>
            <Button color="inherit" size="small" onClick={() => setOthers(null)}>{s("OptionWizard.24")}</Button>
          </Stack>}>
          {others.message}
        </Alert>
      )}
      {projects.map((p, i) => {
        const role = roleOf(p.role, t);
        const server = servers.each[i];
        return (
        <Paper key={p.projectId} variant="outlined" sx={{ p: 1.5, display: "flex", gap: 1.5, alignItems: "center", flexWrap: "wrap" }}>
          <CloudOutlinedIcon fontSize="small" color="action" />
          <Stack direction="row" spacing={1} sx={{ flex: "1 1 200px", minWidth: 0, alignItems: "center", flexWrap: "wrap", rowGap: 0.5 }}>
            <Typography variant="body1" sx={{ fontWeight: 600 }} noWrap title={p.projectName}>{p.projectName}</Typography>
            {p.active && <Chip label={s("SettingsPage.project.active")} color="success" size="small" />}
            {/* Your role there, by the dashboard's name, what it does on hover */}
            {role && (
              <Tooltip title={role.help} describeChild>
                <Chip size="small" variant="outlined" icon={<PersonIcon />} label={role.name} data-testid="cloud-project-role" />
              </Tooltip>
            )}
            {server && serverMark(server)}
            {p.onThisComputer && !p.active && (
              <Chip size="small" variant="outlined" icon={<ComputerOutlinedIcon />} label={t("cloud.alreadyHere")} data-testid="cloud-project-here" />
            )}
          </Stack>
          <Button variant={p.active ? "outlined" : "contained"} size="small" disabled={opening !== null || p.active} onClick={() => openProject(p)}>
            {opening === p.projectId ? s("SettingsPage.project.loading") : s("OptionWizard.56")}
          </Button>
        </Paper>
        );
      })}
    </Stack>
  );
}
