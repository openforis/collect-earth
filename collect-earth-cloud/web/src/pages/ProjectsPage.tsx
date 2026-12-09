import Alert from "@mui/material/Alert";
import AlertTitle from "@mui/material/AlertTitle";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardActionArea from "@mui/material/CardActionArea";
import CardActions from "@mui/material/CardActions";
import CardContent from "@mui/material/CardContent";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Grid from "@mui/material/Grid";
import Link from "@mui/material/Link";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import MenuItem from "@mui/material/MenuItem";
import FormControlLabel from "@mui/material/FormControlLabel";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Add from "@mui/icons-material/Add";
import ContentCopy from "@mui/icons-material/ContentCopy";
import DesignServices from "@mui/icons-material/DesignServices";
import Description from "@mui/icons-material/Description";
import FolderOpen from "@mui/icons-material/FolderOpen";
import Public from "@mui/icons-material/Public";
import Unarchive from "@mui/icons-material/Unarchive";
import ViewList from "@mui/icons-material/ViewList";
import ViewModule from "@mui/icons-material/ViewModule";
import { useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { copyProject, createProject, listProjects, startSurvey, surveyMatches, type Membership, type SurveyMatch, type SurveyNewInput } from "../api";
import { cepSurvey, fileBaseName, freeName, handOverProjectFile } from "../newProjectView";
import { NewSurvey } from "../project/SurveyNew";
import { languageNames } from "../project/surveyDesignView";
import { queryClient } from "../queryClient";
import { FileDrop } from "../components/FileDrop";
import { useAiOptIn } from "../components/AiOptIn";
import { useApp } from "../appContext";
import { AppShell } from "../components/AppShell";
import { EmptyState } from "../components/EmptyState";
import { OffersCard } from "../components/OffersCard";
import { BackupImportDialog } from "./BackupImportDialog";
import { CeoImportDialog } from "./CeoImportDialog";
import { ErrorAlert } from "../components/ErrorAlert";
import { Loading } from "../components/Loading";
import { RoleChip } from "../components/Roles";
import { formatDay } from "../format";
import { useT } from "../i18n";
import { keepProjectsView, projectDate, projectDateKind, PROJECTS_SORTS, readProjectsView, sortProjects, type ProjectsLayout, type ProjectsSort } from "../projectsView";
import { linkProps, navigate, pathFor } from "../router";
import { useLoad } from "../useLoad";

/**
 * New project › New survey: the survey is made here (a template or blank, its name, its language) and the project
 * takes its name. The project is made first, then its survey; when the survey fails the project made is used again.
 */
function NewSurveyDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { language, refreshMe } = useApp();
  const names = useMemo(() => languageNames(language), [language]);
  const made = useRef<string | null>(null);
  // The AI assistant, asked here when the server offers it: switched on once the survey is made
  const ai = useAiOptIn();

  const make = async (input: SurveyNewInput) => {
    made.current ??= (await createProject(input.title)).projectId;
    return startSurvey(made.current, input);
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t("projects.fromDesigner")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography color="text.secondary">{t("projects.fromDesigner.dialog")}</Typography>
          <NewSurvey
            bare
            make={make}
            language={language}
            names={names}
            blocked={ai.blocking}
            extra={ai.field}
            onMade={async (answer) => {
              const projectId = made.current!;
              queryClient.setQueryData(["project", projectId, "getSurveyDesign"], answer);
              await refreshMe();
              // The survey is made whatever the AI says: when its test fails, the dialog says so before the survey opens
              await ai.switchOn(projectId, () =>
                navigate(pathFor({ name: "project", projectId, tab: "setup", view: "survey" }) + "?survey=edit"),
              );
            }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("common.cancel")}</Button>
      </DialogActions>
      {ai.dialog}
    </Dialog>
  );
}

/**
 * New project › Import a survey: the project file (.cep) first; the project is named as its survey (which can be
 * changed), and the file is uploaded by Setup › Survey form, as when it is dropped there. When the person already has
 * a project with the same survey (its URI, as Collect tells surveys apart), it is said first: open it, overwrite its
 * survey (its coordinators only, after a warning), or make a separate project anyway.
 */
function ImportSurveyDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { language, refreshMe } = useApp();
  const [file, setFile] = useState<File | null>(null);
  const [wrongType, setWrongType] = useState(false);
  const [name, setName] = useState("");
  const [fromSurvey, setFromSurvey] = useState(false);
  const [uri, setUri] = useState<string | null>(null);
  const [matches, setMatches] = useState<SurveyMatch[]>([]);
  const [overwriting, setOverwriting] = useState<SurveyMatch | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const ai = useAiOptIn();

  const choose = async ([chosen]: File[]) => {
    setError(null);
    setMatches([]);
    setOverwriting(null);
    const isCep = chosen.name.toLowerCase().endsWith(".cep");
    setWrongType(!isCep);
    if (!isCep) return;
    setFile(chosen);
    const survey = await cepSurvey(chosen, language);
    setFromSurvey(survey?.name != null);
    setUri(survey?.uri ?? null);
    const surveyName = survey?.name ?? fileBaseName(chosen.name);
    let found: SurveyMatch[] = [];
    if (survey?.uri) {
      try {
        found = (await surveyMatches(survey.uri)).matches;
      } catch (err) {
        // Not knowing is no reason to stop: the project is made as asked
        setError(err);
      }
    }
    setMatches(found);
    setName(freeName(surveyName, found.map((m) => m.projectName)));
  };

  const open = (projectId: string, query: string) => navigate(pathFor({ name: "project", projectId, tab: "setup", view: "survey" }) + query);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!file || !name.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const created = await createProject(name.trim());
      handOverProjectFile(created.projectId, file);
      await refreshMe();
      // With the AI switched on, Survey form offers its review once the file is in
      await ai.switchOn(created.projectId, (on) => open(created.projectId, on ? "?survey=import&offerReview=1" : "?survey=import"));
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  // The coordinator confirmed: the file goes to that project's Survey form, which uploads it (and says why when refused)
  const overwrite = (match: SurveyMatch) => {
    handOverProjectFile(match.projectId, file!);
    open(match.projectId, "?survey=import");
  };

  if (overwriting && file) {
    return (
      <Dialog open onClose={() => setOverwriting(null)} fullWidth maxWidth="sm">
        <DialogTitle>{t("import.overwrite.title", { project: overwriting.projectName })}</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            <Typography>{t("import.overwrite.text", { project: overwriting.projectName, file: file.name })}</Typography>
            <Alert severity="warning">{t(overwriting.hasRecords ? "import.overwrite.data" : "import.overwrite.noData")}</Alert>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOverwriting(null)}>{t("common.cancel")}</Button>
          <Button variant="contained" color="warning" onClick={() => overwrite(overwriting)}>
            {t("import.overwrite.confirm")}
          </Button>
        </DialogActions>
      </Dialog>
    );
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit} noValidate>
        <DialogTitle>{t("projects.fromCep")}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography color="text.secondary">{t("projects.fromCep.dialog")}</Typography>
            <FileDrop label={t("file.drop")} buttonLabel={t("file.choose")} accept=".cep" disabled={busy} onFiles={(files) => void choose(files)} />
            {wrongType && <Alert severity="warning" role="alert">{t("file.wrongType")}</Alert>}
            {file && matches.length > 0 && (
              <Alert severity="info" role="status">
                <AlertTitle>{t("import.matches.title")}</AlertTitle>
                <Typography variant="body2" sx={{ mb: 1 }}>{t("import.matches.text", { uri: uri ?? "" })}</Typography>
                <Stack spacing={1}>
                  {matches.map((m) => (
                    <Stack key={m.projectId} direction="row" spacing={1} useFlexGap sx={{ alignItems: "center", flexWrap: "wrap" }}>
                      <Typography sx={{ fontWeight: 500, mr: 1 }}>{m.projectName}</Typography>
                      <RoleChip role={m.role} />
                      {m.hasRecords && <Chip size="small" label={t("import.matches.hasData")} />}
                      <Box sx={{ flex: 1 }} />
                      <Button size="small" onClick={() => open(m.projectId, "")}>{t("import.matches.open")}</Button>
                      {m.role === "admin" && m.status !== "archived" && (
                        <Button size="small" color="warning" onClick={() => setOverwriting(m)}>{t("import.matches.overwrite")}</Button>
                      )}
                    </Stack>
                  ))}
                </Stack>
                <Typography variant="body2" sx={{ mt: 1 }}>{t("import.matches.separate")}</Typography>
              </Alert>
            )}
            {file && ai.field}
            {file && (
              <TextField
                label={t("projects.nameLabel")}
                helperText={!name.trim() ? t("error.required") : t(fromSurvey ? "projects.nameFromSurvey" : "projects.nameFromFile", { file: file.name })}
                error={!name.trim()}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                slotProps={{ htmlInput: { maxLength: 200 } }}
              />
            )}
            <ErrorAlert error={error} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="contained" disabled={busy || !file || !name.trim() || ai.blocking}>
            {t(matches.length > 0 ? "import.matches.create" : "projects.create")}
          </Button>
        </DialogActions>
      </form>
      {ai.dialog}
    </Dialog>
  );
}

type Start = "cep" | "designer" | "backup" | "ceo" | "copy";

/** The New project button's question: how the new project starts. */
function StartDialog({ canCopy, onChoose, onClose }: { canCopy: boolean; onChoose: (start: Start) => void; onClose: () => void }) {
  const t = useT();
  const starts: { start: Start; icon: ReactNode; title: string; help: string }[] = [
    { start: "designer", icon: <DesignServices />, title: t("projects.fromDesigner"), help: t("projects.fromDesigner.help") },
    { start: "cep", icon: <Description />, title: t("projects.fromCep"), help: t("projects.fromCep.help") },
    { start: "backup", icon: <Unarchive />, title: t("projects.fromBackup"), help: t("projects.fromBackup.help") },
    { start: "ceo", icon: <Public />, title: t("projects.fromCeo"), help: t("projects.fromCeo.help") },
    ...(canCopy ? [{ start: "copy" as const, icon: <ContentCopy />, title: t("projects.fromCopy"), help: t("projects.fromCopy.help") }] : []),
  ];
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t("projects.startTitle")}</DialogTitle>
      <DialogContent sx={{ px: 1 }}>
        <List>
          {starts.map((s) => (
            <ListItemButton key={s.start} onClick={() => onChoose(s.start)} sx={{ borderRadius: 1 }}>
              <ListItemIcon sx={{ color: "primary.main" }}>{s.icon}</ListItemIcon>
              <ListItemText primary={s.title} secondary={s.help} />
            </ListItemButton>
          ))}
        </List>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("common.cancel")}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** A new draft project from one the user coordinates: the same request as Settings › Copy this project. */
function CopyDialog({ projects, onClose }: { projects: Membership[]; onClose: () => void }) {
  const t = useT();
  const { refreshMe } = useApp();
  const [sourceId, setSourceId] = useState(projects[0].projectId);
  const sourceName = projects.find((p) => p.projectId === sourceId)?.projectName ?? "";
  // null until typed: the default name follows the project chosen.
  const [name, setName] = useState<string | null>(null);
  const value = name ?? t("copy.defaultName", { name: sourceName });
  const [members, setMembers] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!value.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const copy = await copyProject(sourceId, value.trim(), members);
      await refreshMe();
      navigate(pathFor({ name: "project", projectId: copy.projectId, tab: "setup" }));
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit} noValidate>
        <DialogTitle>{t("projects.fromCopy")}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography color="text.secondary">{t("projects.fromCopy.help")}</Typography>
            <TextField select label={t("projects.copyFrom")} value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
              {projects.map((p) => (
                <MenuItem key={p.projectId} value={p.projectId}>
                  {p.projectName}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label={t("copy.nameLabel")}
              value={value}
              onChange={(e) => setName(e.target.value)}
              error={value.trim() === ""}
              helperText={value.trim() === "" ? t("error.required") : undefined}
              required
              slotProps={{ htmlInput: { maxLength: 200 } }}
            />
            <FormControlLabel control={<Checkbox checked={members} onChange={(e) => setMembers(e.target.checked)} />} label={t("copy.members")} />
            <ErrorAlert error={error} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="contained" disabled={busy || value.trim() === ""}>
            {t("copy.submit")}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/** The browser's storage, or none where it is refused (a private window) */
function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function ProjectsPage() {
  const t = useT();
  const { me, info, language } = useApp();
  const projects = useLoad(["app", "listProjects"], listProjects);
  const [choosing, setChoosing] = useState(false);
  const [start, setStart] = useState<Start | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  // As cards or as a list, by date or by name: the choice of last time in this browser
  const [view, setView] = useState(() => readProjectsView(browserStorage()));
  const choose = (change: Partial<typeof view>) => {
    const next = { ...view, ...change };
    setView(next);
    keepProjectsView(browserStorage(), next);
  };
  const archived = projects.data?.filter((p) => p.status === "archived").length ?? 0;
  const shown = projects.data ? sortProjects(projects.data.filter((p) => showArchived || p.status !== "archived"), view.sort, language) : undefined;
  /** "Created 3 Dec 2026" for a project they coordinate, "Joined ..." for the others */
  const dated = (p: Membership) => t(projectDateKind(p) === "created" ? "projects.created" : "projects.joined", { date: formatDay(projectDate(p), language) });
  /** A collector's or reviewer's own pages of a project */
  const ownLinks = (p: Membership) =>
    p.role !== "admin" && (
      <>
        <Button size="small" {...linkProps(pathFor({ name: "myWork", projectId: p.projectId }))}>
          {t("myWork.link")}
        </Button>
        <Button size="small" {...linkProps(pathFor({ name: "myQuality", projectId: p.projectId }))}>
          {t("myQuality.link")}
        </Button>
      </>
    );
  const statusChip = (p: Membership) => <Chip size="small" variant="outlined" color={p.status === "active" ? "success" : "default"} label={t(`project.status.${p.status}`)} />;
  const canCreate = me?.isPlatformAdmin === true || info.projectCreation === "anyone";
  const coordinated = projects.data?.filter((p) => p.role === "admin") ?? [];

  return (
    <AppShell>
      <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", mb: 3, gap: 2, flexWrap: "wrap" }}>
        <Typography variant="h1">{t("projects.title")}</Typography>
        {canCreate && (
          <Button variant="contained" startIcon={<Add />} onClick={() => setChoosing(true)}>
            {t("projects.new")}
          </Button>
        )}
      </Stack>
      {/* Projects a coordinator added this person to, waiting for their answer (none in the local mode) */}
      {!info.localMode && <OffersCard onJoined={projects.reload} />}
      {archived > 0 && (
        <FormControlLabel
          sx={{ mb: 2 }}
          control={<Switch checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />}
          label={`${t("projects.showArchived")} (${archived})`}
        />
      )}
      {projects.loading && !projects.data ? (
        <Loading />
      ) : projects.error ? (
        <ErrorAlert error={projects.error} onRetry={projects.reload} />
      ) : projects.data && projects.data.length === 0 ? (
        <Paper variant="outlined">
          <EmptyState icon={<FolderOpen />} title={t("projects.empty.title")}>
            {canCreate ? t("projects.empty.create") : t("projects.empty.ask")}
          </EmptyState>
        </Paper>
      ) : shown && shown.length === 0 ? (
        <Typography color="text.secondary">{t("projects.onlyArchived")}</Typography>
      ) : (
        <>
          <Stack direction="row" spacing={2} useFlexGap sx={{ alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap", mb: 2 }}>
            <TextField select size="small" fullWidth={false} label={t("projects.sort")} value={view.sort} onChange={(e) => choose({ sort: e.target.value as ProjectsSort })} sx={{ width: 240 }}>
              {PROJECTS_SORTS.map((sort) => (
                <MenuItem key={sort} value={sort}>
                  {t(`projects.sort.${sort}`)}
                </MenuItem>
              ))}
            </TextField>
            <ToggleButtonGroup size="small" exclusive value={view.layout} onChange={(_, layout: ProjectsLayout | null) => layout && choose({ layout })} aria-label={t("projects.layout")}>
              <ToggleButton value="cards" aria-label={t("projects.layout.cards")} title={t("projects.layout.cards")}>
                <ViewModule fontSize="small" />
              </ToggleButton>
              <ToggleButton value="list" aria-label={t("projects.layout.list")} title={t("projects.layout.list")}>
                <ViewList fontSize="small" />
              </ToggleButton>
            </ToggleButtonGroup>
          </Stack>
          {view.layout === "list" ? (
            <TableContainer component={Paper} variant="outlined">
              <Table size="small" aria-label={t("projects.title")}>
                <TableHead>
                  <TableRow>
                    <TableCell>{t("projects.column.name")}</TableCell>
                    <TableCell>{t("projects.column.status")}</TableCell>
                    <TableCell>{t("projects.column.role")}</TableCell>
                    <TableCell>{t("projects.column.date")}</TableCell>
                    <TableCell />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {shown?.map((p) => (
                    <TableRow key={p.projectId} hover>
                      <TableCell sx={{ wordBreak: "break-word", minWidth: 180 }}>
                        <Link {...linkProps(pathFor({ name: "project", projectId: p.projectId, tab: "progress" }))} underline="hover" sx={{ fontWeight: 600 }}>
                          {p.projectName}
                        </Link>
                      </TableCell>
                      <TableCell>{statusChip(p)}</TableCell>
                      <TableCell>
                        <RoleChip role={p.role} />
                      </TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>{dated(p)}</TableCell>
                      <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                        {ownLinks(p)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          ) : (
            <Grid container spacing={2}>
              {shown?.map((p) => (
                <Grid key={p.projectId} size={{ xs: 12, sm: 6 }}>
                  <Card variant="outlined" sx={{ height: "100%", display: "flex", flexDirection: "column" }}>
                    <CardActionArea {...linkProps(pathFor({ name: "project", projectId: p.projectId, tab: "progress" }))} sx={{ flex: 1 }}>
                      <CardContent>
                        <Typography variant="h3" component="h2" gutterBottom sx={{ wordBreak: "break-word" }}>
                          {p.projectName}
                        </Typography>
                        <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: "center", flexWrap: "wrap" }}>
                          {statusChip(p)}
                          <Typography variant="body2" color="text.secondary">
                            {dated(p)}
                          </Typography>
                        </Stack>
                      </CardContent>
                    </CardActionArea>
                    {/* The role chip opens what the role means (and the table of every role's rights), so it sits out of the
                        card's link. Collectors and reviewers also get their work and how their own plots fared in the checks. */}
                    <CardActions disableSpacing sx={{ pt: 0, px: 2, pb: 2, flexWrap: "wrap", gap: 1 }}>
                      <RoleChip role={p.role} />
                      {ownLinks(p)}
                    </CardActions>
                  </Card>
                </Grid>
              ))}
            </Grid>
          )}
        </>
      )}
      {choosing && (
        <StartDialog
          canCopy={coordinated.length > 0}
          onClose={() => setChoosing(false)}
          onChoose={(chosen) => {
            setChoosing(false);
            setStart(chosen);
          }}
        />
      )}
      {start === "designer" && <NewSurveyDialog onClose={() => setStart(null)} />}
      {start === "cep" && <ImportSurveyDialog onClose={() => setStart(null)} />}
      {/* A project collected in Collect Earth, from a backup of its data (docs/plans/2026-11-11-backup-import.md) */}
      {start === "backup" && <BackupImportDialog onClose={() => setStart(null)} />}
      {/* For organizations moving from Collect Earth Online: its survey and rules (docs/plans/2026-11-09-ceo-bridge.md) */}
      {start === "ceo" && <CeoImportDialog onClose={() => setStart(null)} />}
      {start === "copy" && coordinated.length > 0 && <CopyDialog projects={coordinated} onClose={() => setStart(null)} />}
    </AppShell>
  );
}
