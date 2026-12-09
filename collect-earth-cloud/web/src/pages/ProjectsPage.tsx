import Alert from "@mui/material/Alert";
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
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import MenuItem from "@mui/material/MenuItem";
import FormControlLabel from "@mui/material/FormControlLabel";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Add from "@mui/icons-material/Add";
import ContentCopy from "@mui/icons-material/ContentCopy";
import DesignServices from "@mui/icons-material/DesignServices";
import Description from "@mui/icons-material/Description";
import FolderOpen from "@mui/icons-material/FolderOpen";
import Public from "@mui/icons-material/Public";
import Unarchive from "@mui/icons-material/Unarchive";
import { useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { copyProject, createProject, listProjects, startSurvey, type Membership, type SurveyNewInput } from "../api";
import { cepSurveyName, fileBaseName, handOverProjectFile } from "../newProjectView";
import { NewSurvey } from "../project/SurveyNew";
import { languageNames } from "../project/surveyDesignView";
import { queryClient } from "../queryClient";
import { FileDrop } from "../components/FileDrop";
import { useApp } from "../appContext";
import { AppShell } from "../components/AppShell";
import { EmptyState } from "../components/EmptyState";
import { OffersCard } from "../components/OffersCard";
import { BackupImportDialog } from "./BackupImportDialog";
import { CeoImportDialog } from "./CeoImportDialog";
import { ErrorAlert } from "../components/ErrorAlert";
import { Loading } from "../components/Loading";
import { RoleChip } from "../components/Roles";
import { useT } from "../i18n";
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
            onMade={async (answer) => {
              const projectId = made.current!;
              queryClient.setQueryData(["project", projectId, "getSurveyDesign"], answer);
              await refreshMe();
              // Setup › Survey form, the new survey open in the designer
              navigate(pathFor({ name: "project", projectId, tab: "setup", view: "survey" }) + "?survey=edit");
            }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("common.cancel")}</Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * New project › Import a survey: the project file (.cep) first; the project is named as its survey (which can be
 * changed), and the file is uploaded by Setup › Survey form, as when it is dropped there.
 */
function ImportSurveyDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { language, refreshMe } = useApp();
  const [file, setFile] = useState<File | null>(null);
  const [wrongType, setWrongType] = useState(false);
  const [name, setName] = useState("");
  const [fromSurvey, setFromSurvey] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const choose = async ([chosen]: File[]) => {
    setError(null);
    const isCep = chosen.name.toLowerCase().endsWith(".cep");
    setWrongType(!isCep);
    if (!isCep) return;
    setFile(chosen);
    const surveyName = await cepSurveyName(chosen, language);
    setFromSurvey(surveyName !== null);
    setName(surveyName ?? fileBaseName(chosen.name));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!file || !name.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const created = await createProject(name.trim());
      handOverProjectFile(created.projectId, file);
      await refreshMe();
      navigate(pathFor({ name: "project", projectId: created.projectId, tab: "setup", view: "survey" }) + "?survey=import");
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit} noValidate>
        <DialogTitle>{t("projects.fromCep")}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography color="text.secondary">{t("projects.fromCep.dialog")}</Typography>
            <FileDrop label={t("file.drop")} buttonLabel={t("file.choose")} accept=".cep" disabled={busy} onFiles={(files) => void choose(files)} />
            {wrongType && <Alert severity="warning" role="alert">{t("file.wrongType")}</Alert>}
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
          <Button type="submit" variant="contained" disabled={busy || !file || !name.trim()}>
            {t("projects.create")}
          </Button>
        </DialogActions>
      </form>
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

export function ProjectsPage() {
  const t = useT();
  const { me, info } = useApp();
  const projects = useLoad(["app", "listProjects"], listProjects);
  const [choosing, setChoosing] = useState(false);
  const [start, setStart] = useState<Start | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const archived = projects.data?.filter((p) => p.status === "archived").length ?? 0;
  const shown = projects.data?.filter((p) => showArchived || p.status !== "archived");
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
        <Grid container spacing={2}>
          {shown?.map((p) => (
            <Grid key={p.projectId} size={{ xs: 12, sm: 6 }}>
              <Card variant="outlined" sx={{ height: "100%", display: "flex", flexDirection: "column" }}>
                <CardActionArea {...linkProps(pathFor({ name: "project", projectId: p.projectId, tab: "progress" }))} sx={{ flex: 1 }}>
                  <CardContent>
                    <Typography variant="h3" component="h2" gutterBottom sx={{ wordBreak: "break-word" }}>
                      {p.projectName}
                    </Typography>
                    <Chip
                      size="small"
                      variant="outlined"
                      color={p.status === "active" ? "success" : "default"}
                      label={t(`project.status.${p.status}`)}
                    />
                  </CardContent>
                </CardActionArea>
                {/* The role chip opens what the role means (and the table of every role's rights), so it sits out of the
                    card's link. Collectors and reviewers also get their work and how their own plots fared in the checks. */}
                <CardActions disableSpacing sx={{ pt: 0, px: 2, pb: 2, flexWrap: "wrap", gap: 1 }}>
                  <RoleChip role={p.role} />
                  {p.role !== "admin" && (
                    <>
                      <Button size="small" {...linkProps(pathFor({ name: "myWork", projectId: p.projectId }))}>
                        {t("myWork.link")}
                      </Button>
                      <Button size="small" {...linkProps(pathFor({ name: "myQuality", projectId: p.projectId }))}>
                        {t("myQuality.link")}
                      </Button>
                    </>
                  )}
                </CardActions>
              </Card>
            </Grid>
          ))}
        </Grid>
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
