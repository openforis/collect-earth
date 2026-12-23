import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemText from "@mui/material/ListItemText";
import ListSubheader from "@mui/material/ListSubheader";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import Add from "@mui/icons-material/Add";
import ArrowBack from "@mui/icons-material/ArrowBack";
import ArrowDownward from "@mui/icons-material/ArrowDownward";
import ArrowUpward from "@mui/icons-material/ArrowUpward";
import Delete from "@mui/icons-material/Delete";
import Download from "@mui/icons-material/Download";
import Edit from "@mui/icons-material/Edit";
import OpenInNew from "@mui/icons-material/OpenInNew";
import Print from "@mui/icons-material/Print";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { encodeView } from "../analysisQuestion";
import { moveItem, reportHtml } from "../analysisReport";
import { tableChoices } from "../analysisView";
import {
  ApiError,
  deleteAnalysisReport,
  getAnalysis,
  getAnalysisReports,
  getProject,
  getProjectAi,
  getSharedAnalysisViews,
  saveAnalysisReport,
  type AnalysisAnswer,
  type AnalysisReport,
  type AnalysisReportSection,
} from "../api";
import { useApp } from "../appContext";
import { printHtml, ReportItemBody } from "../components/analysis/ReportDialog";
import { itemOf, useDrawings } from "../components/analysis/useDrawings";
import { EmptyState } from "../components/EmptyState";
import { ErrorAlert } from "../components/ErrorAlert";
import { Explain } from "../components/Explain";
import { Loading } from "../components/Loading";
import { formatDate, formatDay, formatNumber } from "../format";
import { useT } from "../i18n";
import { readySections } from "../reportsView";
import { navigate, pathFor, setLeaveGuard } from "../router";
import { saveBlob } from "../saveBlob";
import { useLoad } from "../useLoad";
import { ReportWizard } from "./ReportWizard";

/** Data > Reports (coordinators): the project's reports, a new one made step by step, and one of them open. */
export function Reports({ projectId }: { projectId: string }) {
  const t = useT();
  const { language } = useApp();
  const list = useLoad(["project", projectId, "getAnalysisReports"], () => getAnalysisReports(projectId));
  const ai = useLoad(["project", projectId, "getProjectAi"], () => getProjectAi(projectId));
  const [open, setOpen] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const report = list.data?.find((r) => r.id === open);

  if (report) {
    return (
      <WithAnalysis projectId={projectId} onClose={() => setOpen(null)}>
        {(data) => <OpenReport key={report.id} projectId={projectId} data={data} report={report} onReports={list.setData} onReload={list.reload} onBack={() => setOpen(null)} />}
      </WithAnalysis>
    );
  }
  return (
    <Box data-setting="data-reports">
      <Box sx={{ mb: 2, display: "flex", gap: 2, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
        <Typography variant="h2">{t("view.data.reports")}</Typography>
        <Button variant="contained" startIcon={<Add />} onClick={() => setMaking(true)} disabled={!list.data || (!ai.data && !ai.error)}>
          {t("reports.new")}
        </Button>
      </Box>
      <Explain sx={{ mb: 2 }} text={t("reports.explain.short")} more={t("reports.explain")} />
      <ErrorAlert error={list.error} onRetry={list.reload} />
      {!list.data && !list.error && <Loading />}
      {list.data && (
        <Paper variant="outlined">
          {list.data.length === 0 ? (
            <EmptyState title={t("reports.none")}>{t("reports.noneText")}</EmptyState>
          ) : (
            <List disablePadding>
              {list.data.map((r, i, all) => (
                <ListItemButton key={r.id} divider={i < all.length - 1} onClick={() => setOpen(r.id)}>
                  <ListItemText primary={r.title} secondary={`${t("reports.sections", { count: r.sections.length })} · ${t("reports.saved", { name: r.savedBy || "—", date: formatDate(r.savedAt, language) })}`} />
                </ListItemButton>
              ))}
            </List>
          )}
        </Paper>
      )}
      {making && (
        <WithAnalysis projectId={projectId} onClose={() => setMaking(false)}>
          {(data) => (
            <ReportWizard
              projectId={projectId}
              data={data}
              ai={!!ai.data?.enabled && ai.data.available}
              onClose={() => setMaking(false)}
              onMade={(saved) => {
                list.setData(saved.reports);
                setMaking(false);
                setOpen(saved.id);
              }}
            />
          )}
        </WithAnalysis>
      )}
    </Box>
  );
}

/** What is made from the project's data, once it is loaded (the analysis page's own answer: one copy for both). */
function WithAnalysis({ projectId, children, onClose }: { projectId: string; children: (data: AnalysisAnswer) => ReactNode; onClose: () => void }) {
  const t = useT();
  const data = useLoad(["project", projectId, "getAnalysis", "admin"], () => getAnalysis(projectId), { refetchOnReconnect: false });
  // The first answer since this opened: a later one would start the drawings again, and lose what is being written
  const [kept, setKept] = useState<AnalysisAnswer | null>(null);
  useEffect(() => {
    if (!kept && data.data && !data.loading) setKept(data.data);
  }, [kept, data.data, data.loading]);
  if (kept) return <>{children(kept)}</>;
  if (!data.error) return <Loading />;
  return data.error instanceof ApiError && data.error.status === 404 ? (
    <Alert severity="info" onClose={onClose} sx={{ mt: 2 }}>
      {t("analysis.noProjectFile")}
    </Alert>
  ) : (
    <ErrorAlert error={data.error} onRetry={data.reload} />
  );
}

type Words = Pick<AnalysisReport, "title" | "text" | "sections">;
const same = (a: Words, b: Words) => JSON.stringify([a.title, a.text, a.sections]) === JSON.stringify([b.title, b.text, b.sections]);

/** A report: read, printed and downloaded, its sections drawn from the data as it is now; or changed, and saved. */
function OpenReport({
  projectId,
  data,
  report,
  onReports,
  onReload,
  onBack,
}: {
  projectId: string;
  data: AnalysisAnswer;
  report: AnalysisReport;
  onReports: (reports: AnalysisReport[]) => void;
  onReload: () => void;
  onBack: () => void;
}) {
  const t = useT();
  const { language } = useApp();
  const project = useLoad(["project", projectId, "getProject"], () => getProject(projectId));
  /** What is being written, and the version it started from; null: the report is only read */
  const [draft, setDraft] = useState<(Words & { from: AnalysisReport }) | null>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  /** Leaving with changes not saved: where to (null: just out of the editing) */
  const [leaving, setLeaving] = useState<{ path: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const shown: Words = draft ?? report;
  const { host, drawingOf, error: engineError } = useDrawings(data, language, shown.sections);
  const items = shown.sections.map((s) => itemOf(s, drawingOf(s), t("reports.noPlots")));
  const drawn = shown.sections.every((s) => drawingOf(s) !== undefined);
  const changed = draft !== null && !same(draft, draft.from);

  // Changes not saved: the browser asks before closing or reloading, the app before moving elsewhere
  useEffect(() => {
    if (!changed) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    setLeaveGuard((path) => {
      setLeaving({ path });
      return false;
    });
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      setLeaveGuard(null);
    };
  }, [changed]);

  const made = t("analysis.report.made", { project: project.data?.name ?? "", date: formatDay(Date.now(), language) });
  const html = () => reportHtml(report.title, items, { made, intro: report.text, more: (count) => t("analysis.report.more", { count: formatNumber(count, language) }) }, language);
  const fileName = `${project.data?.name ?? ""} - ${report.title}`.replace(/[\\/:*?"<>|]+/g, "_").slice(0, 120);
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    run(async () => {
      if (!draft) return;
      const { title, text, sections, from } = draft;
      onReports((await saveAnalysisReport(projectId, report.id, { title, text, sections, basedOn: from.savedAt })).reports);
      setDraft(null);
    });
  const remove = () =>
    run(async () => {
      onReports(await deleteAnalysisReport(projectId, report.id));
      onBack();
    });
  const change = (patch: Partial<Words>) => setDraft((d) => d && { ...d, ...patch });
  const setSection = (id: string, patch: Partial<AnalysisReportSection>) => setDraft((d) => d && { ...d, sections: d.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const complete = !!draft?.title.trim() && draft.sections.length > 0 && draft.sections.every((s) => s.title.trim());

  return (
    <Stack spacing={2}>
      {draft ? (
        <Box sx={{ display: "flex", gap: 1, justifyContent: "flex-end" }}>
          <Button onClick={() => (changed ? setLeaving({ path: null }) : setDraft(null))} disabled={busy}>
            {t("common.cancel")}
          </Button>
          <Button variant="contained" onClick={() => void save()} disabled={busy || !changed || !complete}>
            {t("common.save")}
          </Button>
        </Box>
      ) : (
        <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
          <Button startIcon={<ArrowBack />} onClick={onBack} sx={{ mr: "auto" }}>
            {t("reports.all")}
          </Button>
          <Button color="error" startIcon={<Delete />} onClick={() => setDeleting(true)} disabled={busy}>
            {t("reports.delete")}
          </Button>
          <Button startIcon={<Edit />} onClick={() => setDraft({ title: report.title, text: report.text, sections: report.sections, from: report })}>
            {t("reports.edit")}
          </Button>
          <Button startIcon={<Download />} onClick={() => saveBlob(new Blob([html()], { type: "text/html;charset=utf-8" }), `${fileName}.html`)} disabled={!drawn}>
            {t("analysis.report.download")}
          </Button>
          <Button variant="contained" startIcon={<Print />} onClick={() => printHtml(html())} disabled={!drawn}>
            {t("analysis.report.print")}
          </Button>
        </Box>
      )}
      {error instanceof ApiError && error.code === "report_changed" ? (
        <Alert
          severity="warning"
          action={
            <Button
              color="inherit"
              size="small"
              onClick={() => {
                setDraft(null);
                setError(null);
                onReload();
              }}
            >
              {t("reports.changedReload")}
            </Button>
          }
        >
          {t("reports.changed")}
        </Alert>
      ) : (
        <ErrorAlert error={error} />
      )}
      <ErrorAlert error={engineError} />
      {draft ? (
        <>
          <TextField label={t("analysis.report.titleLabel")} value={draft.title} onChange={(e) => change({ title: e.target.value })} required slotProps={{ htmlInput: { maxLength: 120 } }} />
          <TextField label={t("reports.intro")} value={draft.text} onChange={(e) => change({ text: e.target.value })} multiline minRows={3} slotProps={{ htmlInput: { maxLength: 4000 } }} />
        </>
      ) : (
        <div>
          <Typography variant="h2">{report.title}</Typography>
          <Typography variant="body2" color="text.secondary">
            {made}
          </Typography>
          {report.text && <Typography sx={{ mt: 2, whiteSpace: "pre-line", maxWidth: "72ch" }}>{report.text}</Typography>}
        </div>
      )}
      {!drawn && !engineError && (
        <Box role="status">
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            {t("reports.drawing")}
          </Typography>
          <LinearProgress />
        </Box>
      )}
      {shown.sections.map((s, i) => (
        <Paper key={s.id} variant="outlined" sx={{ p: 2 }}>
          {draft ? (
            <Stack spacing={1.5} sx={{ mb: 2 }}>
              <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
                <TextField size="small" label={t("analysis.report.itemTitle")} value={s.title} onChange={(e) => setSection(s.id, { title: e.target.value })} required slotProps={{ htmlInput: { maxLength: 160 } }} sx={{ flex: 1 }} />
                <SectionButton label={t("analysis.report.up")} icon={<ArrowUpward />} disabled={i === 0} onClick={() => change({ sections: moveItem(draft.sections, i, -1) })} />
                <SectionButton label={t("analysis.report.down")} icon={<ArrowDownward />} disabled={i === draft.sections.length - 1} onClick={() => change({ sections: moveItem(draft.sections, i, 1) })} />
                <SectionButton label={t("analysis.report.remove")} icon={<Delete />} color="error" onClick={() => change({ sections: draft.sections.filter((x) => x.id !== s.id) })} />
              </Box>
              <TextField size="small" label={t("reports.words")} value={s.text} onChange={(e) => setSection(s.id, { text: e.target.value })} multiline minRows={2} slotProps={{ htmlInput: { maxLength: 4000 } }} />
            </Stack>
          ) : (
            <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start", justifyContent: "space-between" }}>
              <Typography variant="h3" sx={{ mb: 0.5 }}>
                {s.title}
              </Typography>
              <Button
                size="small"
                href={`${pathFor({ name: "analysis", projectId })}#view=${encodeView({ table: s.table, language: s.language, config: s.config })}`}
                target="_blank"
                rel="noopener"
                startIcon={<OpenInNew />}
                sx={{ flexShrink: 0 }}
              >
                {t("reports.openView")}
              </Button>
            </Box>
          )}
          {!draft && s.text && <Typography sx={{ mb: 1.5, whiteSpace: "pre-line", maxWidth: "72ch" }}>{s.text}</Typography>}
          {items[i].note && (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              {items[i].note}
            </Typography>
          )}
          {drawingOf(s) === "failed" && <Alert severity="warning">{t("reports.drawFailed")}</Alert>}
          <ReportItemBody item={items[i]} />
        </Paper>
      ))}
      {draft && (
        <Box>
          <Button variant="outlined" startIcon={<Add />} onClick={() => setAdding(true)}>
            {t("reports.add")}
          </Button>
        </Box>
      )}
      {/* Where the sections are drawn, out of sight: its width is the pictures' */}
      <Box ref={host} aria-hidden sx={{ position: "fixed", left: -10000, top: 0, width: 960, pointerEvents: "none" }} />
      {adding && draft && (
        <AddSection
          projectId={projectId}
          data={data}
          onClose={() => setAdding(false)}
          onAdd={(s) => {
            change({ sections: [...draft.sections, { ...s, id: `new-${Date.now()}` }] });
            setAdding(false);
          }}
        />
      )}
      <Dialog open={deleting} onClose={() => setDeleting(false)}>
        <DialogTitle>{t("reports.deleteTitle", { title: report.title })}</DialogTitle>
        <DialogContent>{t("reports.deleteText")}</DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleting(false)}>{t("common.cancel")}</Button>
          <Button
            color="error"
            variant="contained"
            onClick={() => {
              setDeleting(false);
              void remove();
            }}
          >
            {t("reports.delete")}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={leaving !== null} onClose={() => setLeaving(null)}>
        <DialogTitle>{t("server.leaveTitle")}</DialogTitle>
        <DialogContent>{t("server.leaveText", { groups: report.title })}</DialogContent>
        <DialogActions>
          <Button onClick={() => setLeaving(null)}>{t("server.leaveStay")}</Button>
          <Button
            color="error"
            onClick={() => {
              const path = leaving?.path ?? null;
              setLeaving(null);
              setDraft(null);
              setError(null);
              setLeaveGuard(null);
              if (path) navigate(path);
            }}
          >
            {t("server.leaveGo")}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

function SectionButton({ label, icon, ...rest }: { label: string; icon: ReactNode; onClick: () => void; disabled?: boolean; color?: "error" }) {
  return (
    <Tooltip title={label}>
      <span>
        <IconButton aria-label={label} {...rest}>
          {icon}
        </IconButton>
      </span>
    </Tooltip>
  );
}

/** A view to add to a report: those shared with the team, and the survey's ready-made ones, table by table. */
function AddSection({ projectId, data, onClose, onAdd }: { projectId: string; data: AnalysisAnswer; onClose: () => void; onAdd: (s: Omit<AnalysisReportSection, "id">) => void }) {
  const t = useT();
  const { language } = useApp();
  const team = useLoad(["project", projectId, "getSharedAnalysisViews"], () => getSharedAnalysisViews(projectId));
  const tables = useMemo(() => tableChoices(data.model, language, t).map((x) => ({ ...x, views: readySections(data, x.name, language, t) })), [data, language, t]);
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t("reports.add")}</DialogTitle>
      <DialogContent>
        <Typography color="text.secondary">{t("reports.addHelp")}</Typography>
        <ErrorAlert error={team.error} onRetry={team.reload} />
        <List dense subheader={<ListSubheader disableSticky>{t("analysis.views.team")}</ListSubheader>}>
          {team.data?.length === 0 && <ListItemText secondary={t("analysis.views.teamNone")} sx={{ px: 2 }} />}
          {(team.data ?? []).map((v) => (
            <ListItemButton key={`${v.table}/${v.name}`} onClick={() => onAdd({ title: v.name, text: "", table: v.table, language: v.language, config: v.config })}>
              <ListItemText primary={v.name} secondary={v.savedBy} />
            </ListItemButton>
          ))}
        </List>
        {tables.map((x) => (
          <List key={x.name} dense subheader={<ListSubheader disableSticky>{`${t("analysis.views.ready")} · ${x.label}`}</ListSubheader>}>
            {x.views.map((s) => (
              <ListItemButton key={s.id} onClick={() => onAdd(s)}>
                <ListItemText primary={s.title} />
              </ListItemButton>
            ))}
          </List>
        ))}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("common.cancel")}</Button>
      </DialogActions>
    </Dialog>
  );
}
