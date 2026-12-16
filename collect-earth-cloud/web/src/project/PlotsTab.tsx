import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormGroup from "@mui/material/FormGroup";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import Chip from "@mui/material/Chip";
import LinearProgress from "@mui/material/LinearProgress";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import ArrowForward from "@mui/icons-material/ArrowForward";
import CallSplit from "@mui/icons-material/CallSplit";
import Download from "@mui/icons-material/Download";
import Edit from "@mui/icons-material/EditOutlined";
import MapIcon from "@mui/icons-material/MapOutlined";
import visuallyHidden from "@mui/utils/visuallyHidden";
import { useMemo, useState } from "react";
import {
  ApiError,
  downloadStandaloneCep,
  getAreas,
  listAssignments,
  getDistribution,
  listCsvFiles,
  listMembers,
  replaceImpactOf,
  saveAreas,
  saveAssignments,
  uploadCsvFile,
  type AreaSettings,
  type ReplaceImpact,
  type ListedCsvFile,
  type Member,
} from "../api";
import { useApp } from "../appContext";
import { areaInAll, areasAfterDesign, type AreasAfterDesign } from "../areasView";
import { EmptyState } from "../components/EmptyState";
import { ErrorAlert } from "../components/ErrorAlert";
import { MoreInfo } from "../components/Explain";
import { FileDrop } from "../components/FileDrop";
import { Loading } from "../components/Loading";
import { formatNumber } from "../format";
import { type MessageKey, useT } from "../i18n";
import { linkProps, pathFor, PROJECT_PLOTS, type ProjectTab } from "../router";
import { useLoad } from "../useLoad";
import { fromPairs, pairKey } from "../assignmentGrid";
import { sortPeople } from "../division";
import { saveBlob } from "../saveBlob";
import { FillColumnsDialog, fillQuestionOf, type FillQuestion } from "./FillColumnsDialog";
import { PlotDesign } from "./PlotDesign";
import { SamplingDesignMap } from "./SamplingDesignMap";
import { StrataAreas } from "./StrataAreas";

interface UploadState {
  name: string;
  progress: number;
}

/** A same-name upload waiting for the coordinator to say yes or no. */
interface PendingReplace {
  name: string;
  impact: ReplaceImpact;
  answer: (replace: boolean) => void;
}

/** For each divided file (its plots shared out between people): how many people have plots. */
type Divided = Map<string, number>;

function dividedOf(files: ListedCsvFile[]): Divided {
  return new Map(files.filter((file) => file.divided).map((file) => [file.id, file.dividedPeople]));
}

async function loadPlots(projectId: string) {
  // Who holds the project's plots, and how many nobody holds (not where plots are not divided: the local mode)
  const [files, members, assignments, held] = await Promise.all([listCsvFiles(projectId), listMembers(projectId), listAssignments(projectId), getDistribution(projectId, null).catch(() => null)]);
  return { files, members, assignments, divided: dividedOf(files), held };
}


const filePath = (projectId: string, fileId: string) => pathFor({ name: "plotFile", projectId, fileId });

function DividedChip({ projectId, fileId, count }: { projectId: string; fileId: string; count: number }) {
  const t = useT();
  const label = count === 0 ? t("plots.dividedNone") : count === 1 ? t("plots.dividedOne") : t("plots.dividedChip", { count });
  return <Chip icon={<CallSplit />} label={label} clickable component="a" color="primary" variant="outlined" {...linkProps(filePath(projectId, fileId))} />;
}

/** Only the coordinator in the project: plots can go to them alone; the way to invite people. */
export function OnlyYou({ onGo }: { onGo: (tab: ProjectTab) => void }) {
  const t = useT();
  return (
    <Alert
      severity="info"
      action={
        <Button color="inherit" size="small" endIcon={<ArrowForward />} onClick={() => onGo("people")}>
          {t("step.invite.action")}
        </Button>
      }
    >
      {t("plots.onlyYou")}
    </Alert>
  );
}

/** Who collects one plot file: the people ticked get the whole file in Collect Earth. Saved at once. */
function WhoCollectsDialog({
  file,
  people,
  ticked,
  onClose,
  onSave,
  onGo,
}: {
  file: ListedCsvFile;
  people: Member[];
  ticked: ReadonlySet<string>;
  onClose: () => void;
  onSave: (userIds: Set<string>) => Promise<void>;
  onGo: (tab: ProjectTab) => void;
}) {
  const t = useT();
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(ticked));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const changed = chosen.size !== ticked.size || [...chosen].some((id) => !ticked.has(id));
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSave(chosen);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="xs" aria-labelledby="who-collects-title">
      <DialogTitle id="who-collects-title" sx={{ wordBreak: "break-word" }}>{t("plots.whoTitle", { file: file.filename })}</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5}>
          <DialogContentText variant="body2">{t("plots.whoHelp")}</DialogContentText>
          {people.length <= 1 && <OnlyYou onGo={(tab) => { onClose(); onGo(tab); }} />}
          <FormGroup>
            {people.map((person) => (
              <FormControlLabel
                key={person.userId}
                control={
                  <Checkbox
                    checked={chosen.has(person.userId)}
                    onChange={() => {
                      const next = new Set(chosen);
                      if (next.has(person.userId)) next.delete(person.userId);
                      else next.add(person.userId);
                      setChosen(next);
                    }}
                  />
                }
                label={person.username}
                sx={{ wordBreak: "break-word" }}
              />
            ))}
          </FormGroup>
          <ErrorAlert error={error} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{t("common.cancel")}</Button>
        <Button variant="contained" onClick={() => void save()} disabled={busy || !changed}>{t("plots.saveAssign")}</Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * The project file for working alone (stage 4 of docs/plans/2026-11-16-plots-from-the-server.md): with all the
 * project's plots or one person's, for someone going where there is no internet, or a project leaving the cloud.
 */
function StandaloneDownload({ projectId, members }: { projectId: string; members: Member[] }) {
  const t = useT();
  const [who, setWho] = useState("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      const { blob, filename } = await downloadStandaloneCep(projectId, who === "all" ? "all" : { userId: who });
      saveBlob(blob, filename);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Box sx={{ mt: 3 }} data-testid="standalone-cep">
      <Typography variant="h3" gutterBottom>
        {t("projectPlots.standalone.title")}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        {t("projectPlots.standalone.help")}
      </Typography>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ alignItems: { sm: "center" } }}>
        <TextField select size="small" label={t("projectPlots.standalone.with")} value={who} onChange={(e) => { setWho(e.target.value); setError(null); }} sx={{ minWidth: 240 }}>
          <MenuItem value="all">{t("projectPlots.standalone.all")}</MenuItem>
          {sortPeople(members).map((m) => (
            <MenuItem key={m.userId} value={m.userId}>
              {t("projectPlots.standalone.person", { person: m.username })}
            </MenuItem>
          ))}
        </TextField>
        <Button variant="outlined" startIcon={<Download />} onClick={download} disabled={busy} sx={{ flexShrink: 0, whiteSpace: "nowrap" }}>
          {t("projectPlots.standalone.download")}
        </Button>
      </Stack>
      {error instanceof ApiError && STANDALONE_REFUSALS[error.code] ? (
        <Alert severity="info" sx={{ mt: 1.5 }} data-testid="standalone-refusal">{t(STANDALONE_REFUSALS[error.code]!)}</Alert>
      ) : (
        <ErrorAlert error={error} />
      )}
    </Box>
  );
}

/** The refusals of the download said for it: the general messages of those codes are about uploads and backups */
const STANDALONE_REFUSALS: Partial<Record<string, MessageKey>> = {
  no_plots: "projectPlots.standalone.noPlots",
  no_project_file: "projectPlots.standalone.noProjectFile",
};

/** What a plot file of a project from before the rules of one set of plots breaks: other columns, plots of another file */
function FileFlags({ file }: { file: ListedCsvFile }) {
  const t = useT();
  const { language } = useApp();
  if (!file.columnsDiffer && file.sharedPlots === 0) return null;
  return (
    <Typography variant="body2" color="warning.main" sx={{ fontWeight: 400 }}>
      {file.columnsDiffer && <span>{t("projectPlots.columnsDiffer")} </span>}
      {file.sharedPlots > 0 && <span>{t("projectPlots.sharedPlots", { count: formatNumber(file.sharedPlots, language) })}</span>}
    </Typography>
  );
}

export function PlotsTab({ projectId, onGo }: { projectId: string; onGo: (tab: ProjectTab) => void }) {
  const t = useT();
  const { language, info } = useApp();
  const state = useLoad(["project", projectId, "loadPlots"], () => loadPlots(projectId));
  const [upload, setUpload] = useState<UploadState | null>(null);
  const [messages, setMessages] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<unknown>(null);

  const [pendingReplace, setPendingReplace] = useState<PendingReplace | null>(null);
  const [fillQuestion, setFillQuestion] = useState<FillQuestion | null>(null);
  const [editing, setEditing] = useState<ListedCsvFile | null>(null);
  const [savedNote, setSavedNote] = useState(false);
  const [showMap, setShowMap] = useState(false);
  // What became of the areas once a sampling design made here was added
  const [designAreas, setDesignAreas] = useState<AreasAfterDesign | null>(null);
  // The strata's plots and areas are read again when the plot files or the areas change
  const [areasVersion, setAreasVersion] = useState(0);

  const askReplace = (name: string, impact: ReplaceImpact) =>
    new Promise<boolean>((resolve) => {
      setPendingReplace({
        name,
        impact,
        answer: (replace) => {
          setPendingReplace(null);
          resolve(replace);
        },
      });
    });

  /** The files to send instead of some (their columns filled from Earth Engine), when they have some to fill and the coordinator says so. */
  const askToFill = async (files: File[]): Promise<Map<File, File>> => {
    const found = await fillQuestionOf(projectId, files);
    if (!found) return new Map();
    return new Promise((resolve) =>
      setFillQuestion({
        ...found,
        answer: (filled) => {
          setFillQuestion(null);
          resolve(filled);
        },
      }),
    );
  };

  /** Uploads the files; whether any went in. */
  const uploadFiles = async (files: File[]): Promise<boolean> => {
    setMessages([]);
    setDesignAreas(null);
    setError(null);
    const csv = files.filter((f) => f.name.toLowerCase().endsWith(".csv"));
    const notes: string[] = files.filter((f) => !csv.includes(f)).map((f) => t("plots.wrongType", { name: f.name }));
    setWarnings([...notes]);
    const warn = (text: string) => {
      notes.push(text);
      setWarnings([...notes]);
    };
    const done: string[] = [];
    let changed = false;
    try {
      // Several files dropped together: one question for all of them.
      const filled = info.gridColumns ? await askToFill(csv.filter((f) => f.size > 0)) : new Map<File, File>();
      for (const original of csv) {
        const file = filled.get(original) ?? original;
        if (file.size === 0) {
          warn(t("plots.emptyFile", { name: file.name }));
          continue;
        }
        const send = (confirm: boolean) =>
          uploadCsvFile(projectId, file, (progress) => setUpload({ name: file.name, progress }), confirm);
        setUpload({ name: file.name, progress: 0 });
        let meta;
        try {
          meta = await send(false);
        } catch (err) {
          const impact = replaceImpactOf(err);
          if (!impact) throw err;
          setUpload(null);
          if (!(await askReplace(file.name, impact))) {
            warn(t("plots.replaceSkipped", { name: file.name }));
            continue;
          }
          setUpload({ name: file.name, progress: 0 });
          meta = await send(true);
        }
        changed = true;
        const count = meta?.plotCount ?? 0;
        done.push(count === 1 ? t("plots.uploadedOne", { name: file.name }) : t("plots.uploaded", { name: file.name, count: formatNumber(count, language) }));
        const given = meta?.assignment;
        if (given) {
          done.push(t("plots.assignedFromFile", { name: file.name, count: formatNumber(given.assigned, language), checks: formatNumber(given.checks, language) }));
          if (given.unknown.length > 0) warn(t("plots.unknownNames", { name: file.name, names: given.unknown.join(", ") }));
          if (given.notAssigned > 0) warn(t("plots.notAssignedFromFile", { name: file.name, count: formatNumber(given.notAssigned, language) }));
        }
        setMessages([...done]);
        const w = meta?.warnings;
        if (w && (w.badIds ?? 0) > 0) {
          warn(t("plots.warnIds", { name: file.name, count: formatNumber(w.badIds ?? 0, language), examples: (w.badIdExamples ?? []).join(", ") }));
        }
        if (w && w.duplicateIds > 0) {
          warn(t("plots.warnDuplicates", { name: file.name, count: formatNumber(w.duplicateIds, language), examples: w.duplicateExamples.join(", ") }));
        }
        if (w && w.badCoordinates > 0) {
          warn(t("plots.warnCoordinates", { name: file.name, count: formatNumber(w.badCoordinates, language), examples: w.badCoordinateExamples.join(", ") }));
        }
      }
    } catch (err) {
      setError(err);
    } finally {
      setUpload(null);
      if (changed) {
        state.reload();
        setAreasVersion((v) => v + 1);
      }
    }
    return changed;
  };

  const fillAreas = async (settings: AreaSettings) => {
    await saveAreas(projectId, settings);
    setDesignAreas({ kind: "save", settings });
    setAreasVersion((v) => v + 1);
  };

  /** Adds a sampling design made here, then fills in the project's areas from it (a help: the file is in whatever comes of it). */
  const addDesign = async (file: File, areas: AreaSettings | null): Promise<boolean> => {
    if (!(await uploadFiles([file]))) return false;
    try {
      const [now, files] = await Promise.all([getAreas(projectId), listCsvFiles(projectId)]);
      const after = areasAfterDesign(now, areas, files.length === 1);
      if (after.kind === "save") await fillAreas(after.settings);
      else setDesignAreas(after);
    } catch {
      setDesignAreas({ kind: "check" });
    }
    return true;
  };

  const data = state.data;
  // Coordinators normally do not collect: collectors and reviewers first.
  const people = useMemo(() => (data ? sortPeople(data.members) : []), [data]);
  const holders = useMemo(() => {
    const byFile = new Map<string, Set<string>>();
    for (const a of data?.assignments ?? []) {
      if (!byFile.has(a.csvFileId)) byFile.set(a.csvFileId, new Set());
      byFile.get(a.csvFileId)!.add(a.userId);
    }
    return byFile;
  }, [data]);
  const nameOf = (userId: string) => data?.members.find((m) => m.userId === userId)?.username ?? "?";
  const sortedHolders = (fileId: string) => [...(holders.get(fileId) ?? [])].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));

  /** Saves who collects one file, the other files' people as they are. */
  const saveHolders = async (fileId: string, userIds: Set<string>) => {
    if (!data) return;
    const pairs = new Set<string>();
    for (const a of data.assignments) if (a.csvFileId !== fileId) pairs.add(pairKey(a.csvFileId, a.userId));
    for (const id of userIds) pairs.add(pairKey(fileId, id));
    await saveAssignments(projectId, fromPairs(pairs, data.files.filter((f) => !data.divided.has(f.id)), data.members));
    setEditing(null);
    setSavedNote(true);
    state.reload();
  };

  // The files that break the rules of one set of plots (a project from before them)
  const broken = (data?.files ?? []).filter((f) => f.columnsDiffer || f.sharedPlots > 0);
  const total = (data?.files ?? []).reduce((sum, f) => sum + f.plotCount, 0);

  return (
    <Stack spacing={3}>
      {/* The project's plots first: one set, divided once; the plot files below are where they came from */}
      {data && data.files.length > 0 && (
        <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }} component="section" aria-labelledby="project-plots-title" data-testid="project-plots">
          <Typography variant="h2" id="project-plots-title" gutterBottom>
            {t("projectPlots.title")}
          </Typography>
          <Typography color="text.secondary" sx={{ mb: 2 }}>
            {t(data.files.length === 1 ? "projectPlots.summaryOneFile" : "projectPlots.summary", { count: formatNumber(total, language), files: formatNumber(data.files.length, language) })}
          </Typography>
          {broken.length > 0 && (
            <Alert severity="warning" sx={{ mb: 2 }}>
              {t("projectPlots.notOneSet", { files: broken.map((f) => f.filename).join(", ") })}
            </Alert>
          )}
          {/* The sampling design changed after its plots were given out: the new plots are nobody's until they are given out */}
          {data.held && data.held.unassigned > 0 && data.held.people.some((p) => p.plots > 0) && (
            <Alert severity="warning" role="alert" sx={{ mb: 2 }}>
              {t("projectPlots.notGiven", { count: formatNumber(data.held.unassigned, language) })}
            </Alert>
          )}
          <Button variant="contained" startIcon={<CallSplit />} {...linkProps(pathFor({ name: "plotFile", projectId, fileId: PROJECT_PLOTS }))}>
            {t("projectPlots.open")}
          </Button>
          <StandaloneDownload projectId={projectId} members={data.members} />
        </Paper>
      )}
      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }} component="section" aria-labelledby="plot-files-title">
        <Typography variant="h2" id="plot-files-title" gutterBottom>
          {t("plots.title")}
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          {t("plots.explain")}
        </Typography>
        <Stack spacing={1.5}>
          <FileDrop label={t("plots.drop")} buttonLabel={t("plots.choose")} accept=".csv,text/csv" multiple disabled={upload !== null} onFiles={uploadFiles} />
          <Typography variant="body2" color="text.secondary">
            {t("plots.replaceHint")} {t("plots.userColumnHint.short")}
            <MoreInfo text={t("plots.userColumnHint")} />
          </Typography>
          {upload && (
            <div role="status">
              <Typography variant="body2" sx={{ mb: 0.5 }}>{t("plots.uploading", { name: upload.name, pct: Math.round(upload.progress * 100) })}</Typography>
              <LinearProgress variant="determinate" value={upload.progress * 100} aria-hidden />
            </div>
          )}
          {messages.length > 0 && (
            <Alert severity="success" role="status" onClose={() => setMessages([])}>
              {messages.map((m) => <div key={m}>{m}</div>)}
            </Alert>
          )}
          {designAreas?.kind === "save" && (
            <Alert severity="success" role="status" onClose={() => setDesignAreas(null)}>
              {designAreas.settings.mode === "strata"
                ? t("areas.design.strata", { strata: formatNumber(designAreas.settings.strata.length, language), area: formatNumber(Math.round(areaInAll(designAreas.settings)), language) })
                : t("areas.design.total", { area: formatNumber(Math.round(designAreas.settings.area), language) })}
            </Alert>
          )}
          {designAreas?.kind === "offer" && (
            <Alert
              severity="info"
              role="status"
              action={
                <Button color="inherit" size="small" onClick={() => void fillAreas(designAreas.settings).catch(setError)}>
                  {t("areas.design.use")}
                </Button>
              }
            >
              {t("areas.design.offer", { area: formatNumber(Math.round(areaInAll(designAreas.settings)), language) })}
            </Alert>
          )}
          {designAreas?.kind === "check" && (
            <Alert severity="info" role="status" onClose={() => setDesignAreas(null)}>
              {t("areas.design.check")}
            </Alert>
          )}
          {warnings.length > 0 && (
            <Alert severity="warning" role="alert" onClose={() => setWarnings([])}>
              {warnings.map((w) => <div key={w}>{w}</div>)}
            </Alert>
          )}
          <ErrorAlert error={error} />
        </Stack>

        <Box sx={{ mt: 3 }}>
          {state.loading && !data ? (
            <Loading />
          ) : state.error || !data ? (
            <ErrorAlert error={state.error} onRetry={state.reload} />
          ) : data.files.length === 0 ? (
            <EmptyState title={t("plots.none")} />
          ) : (
            <Stack spacing={1.5}>
              {savedNote && (
                <Alert severity="success" role="status" onClose={() => setSavedNote(false)}>
                  {t("plots.assignSaved.short")}
                  <MoreInfo text={t("plots.assignSaved")} />
                </Alert>
              )}
              {/* Phones: each file as a stacked row (a table's four columns do not fit) */}
              <Box component="ul" aria-label={t("plots.title")}
                sx={{ display: { xs: "block", sm: "none" }, listStyle: "none", m: 0, p: 0, border: 1, borderColor: "divider", borderRadius: 1 }}>
                {data.files.map((file, index) => {
                  const divided = data.divided.has(file.id);
                  const ids = sortedHolders(file.id);
                  const plots = file.plotCount === 1 ? t("plots.rowPlotsOne") : t("plots.rowPlots", { count: formatNumber(file.plotCount, language) });
                  const who = divided ? null : ids.length === 0 ? t("plots.nobody") : ids.map(nameOf).join(", ");
                  return (
                    <Box component="li" key={file.id} sx={{ p: 1.5, borderTop: index === 0 ? 0 : 1, borderColor: "divider" }}>
                      <Typography sx={{ wordBreak: "break-word", fontWeight: 500 }}>{file.filename}</Typography>
                      <FileFlags file={file} />
                      <Typography variant="body2" color="text.secondary" sx={{ wordBreak: "break-word" }}>
                        {who === null ? plots : `${plots} · ${who}`}
                      </Typography>
                      <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap", mt: 1 }}>
                        {divided ? (
                          <DividedChip projectId={projectId} fileId={file.id} count={data.divided.get(file.id) ?? 0} />
                        ) : (
                          <>
                            <Button size="small" variant="outlined" startIcon={<Edit fontSize="small" />} onClick={() => setEditing(file)}
                              aria-label={t("plots.changeLabel", { file: file.filename })}>
                              {t("plots.change")}
                            </Button>
                            <Button size="small" variant="outlined" startIcon={<CallSplit />} aria-label={t("plots.divideLabel", { file: file.filename })}
                              {...linkProps(filePath(projectId, file.id))}>
                              {t("plots.divide")}
                            </Button>
                          </>
                        )}
                      </Stack>
                    </Box>
                  );
                })}
              </Box>
              <TableContainer sx={{ display: { xs: "none", sm: "block" }, border: 1, borderColor: "divider", borderRadius: 1 }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>{t("plots.file")}</TableCell>
                      <TableCell align="right">{t("plots.count")}</TableCell>
                      <TableCell>{t("plots.whoCollects")}</TableCell>
                      <TableCell align="right"><Box component="span" sx={visuallyHidden}>{t("plots.divide")}</Box></TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {data.files.map((file) => {
                      const divided = data.divided.has(file.id);
                      const ids = sortedHolders(file.id);
                      return (
                        <TableRow key={file.id} hover>
                          <TableCell component="th" scope="row" sx={{ wordBreak: "break-word", fontWeight: 500 }}>
                            {file.filename}
                            <FileFlags file={file} />
                          </TableCell>
                          <TableCell align="right" sx={{ fontVariantNumeric: "tabular-nums" }}>{formatNumber(file.plotCount, language)}</TableCell>
                          <TableCell>
                            {divided ? (
                              <DividedChip projectId={projectId} fileId={file.id} count={data.divided.get(file.id) ?? 0} />
                            ) : (
                              <Stack direction="row" sx={{ gap: 0.75, flexWrap: "wrap", alignItems: "center" }}>
                                {ids.length === 0 ? (
                                  <Typography variant="body2" color="text.secondary">{t("plots.nobody")}</Typography>
                                ) : (
                                  ids.map((id) => <Chip key={id} size="small" label={nameOf(id)} />)
                                )}
                                <Button size="small" startIcon={<Edit fontSize="small" />} onClick={() => setEditing(file)}
                                  aria-label={t("plots.changeLabel", { file: file.filename })}>
                                  {t("plots.change")}
                                </Button>
                              </Stack>
                            )}
                          </TableCell>
                          <TableCell align="right">
                            {!divided && (
                              <Button size="small" startIcon={<CallSplit />} aria-label={t("plots.divideLabel", { file: file.filename })} sx={{ whiteSpace: "nowrap" }}
                                {...linkProps(filePath(projectId, file.id))}>
                                {t("plots.divide")}
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
              <Box>
                <Button variant="outlined" startIcon={<MapIcon />} onClick={() => setShowMap(true)}>
                  {t("plots.seeMap")}
                </Button>
              </Box>
              {showMap && <SamplingDesignMap projectId={projectId} onClose={() => setShowMap(false)} />}
              {editing && (
                <WhoCollectsDialog
                  file={editing}
                  people={people}
                  ticked={holders.get(editing.id) ?? new Set()}
                  onClose={() => setEditing(null)}
                  onSave={(ids) => saveHolders(editing.id, ids)}
                  onGo={onGo}
                />
              )}
            </Stack>
          )}
        </Box>
      </Paper>
      <Dialog open={pendingReplace !== null} onClose={() => pendingReplace?.answer(false)}>
        {pendingReplace && (
          <>
            <DialogTitle>{t("plots.replaceTitle", { name: pendingReplace.name })}</DialogTitle>
            <DialogContent>
              <DialogContentText>{t("plots.replaceText", { removed: formatNumber(pendingReplace.impact.removedPlots, language) })}</DialogContentText>
              <Box component="ul" sx={{ my: 1, color: "text.secondary" }}>
                {pendingReplace.impact.heldRemoved > 0 && <li>{t("plots.replaceHeld", { count: formatNumber(pendingReplace.impact.heldRemoved, language) })}</li>}
                {pendingReplace.impact.submittedRemoved > 0 && (
                  <li>{t("plots.replaceSubmitted", { count: formatNumber(pendingReplace.impact.submittedRemoved, language) })}</li>
                )}
              </Box>
              <DialogContentText>
                {t("plots.replaceKept", { kept: formatNumber(pendingReplace.impact.keptPlots, language), added: formatNumber(pendingReplace.impact.newPlots, language) })}
              </DialogContentText>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => pendingReplace.answer(false)} autoFocus>
                {t("common.cancel")}
              </Button>
              <Button variant="contained" color="error" onClick={() => pendingReplace.answer(true)}>
                {t("plots.replaceConfirm")}
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>
      <FillColumnsDialog projectId={projectId} question={fillQuestion} />

      {/* Designing plots is what a project without plot files needs first: open and above then, folded below once there are some */}
      {data && data.files.length === 0 && <PlotDesign key="open" projectId={projectId} busy={upload !== null} onFile={addDesign} defaultOpen />}
      {data && data.files.length > 0 && <PlotDesign key="folded" projectId={projectId} busy={upload !== null} onFile={addDesign} defaultOpen={false} />}
      <StrataAreas projectId={projectId} version={areasVersion} />
    </Stack>
  );
}
