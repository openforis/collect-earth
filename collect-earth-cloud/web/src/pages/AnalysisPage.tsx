import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Dialog from "@mui/material/Dialog";
import IconButton from "@mui/material/IconButton";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import LinearProgress from "@mui/material/LinearProgress";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import ArrowBack from "@mui/icons-material/ArrowBack";
import Calculate from "@mui/icons-material/Calculate";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { wheelHint } from "../project/leaflet";
import { wheelZoomOnlyWithCtrl } from "../shared/wheelZoom";
import { ApiError, getAnalysis, getProject, getProjectAi, proposeAnalysisViews, type AnalysisAnswer, type ProposedView } from "../api";
import { useApp } from "../appContext";
import { AppShell } from "../components/AppShell";
import { EmptyState } from "../components/EmptyState";
import { ErrorAlert } from "../components/ErrorAlert";
import { Explain, MoreInfo } from "../components/Explain";
import { Loading } from "../components/Loading";
import { formatNumber } from "../format";
import { loadLanguage, translator, useT } from "../i18n";
import ListSubheader from "@mui/material/ListSubheader";
import Snackbar from "@mui/material/Snackbar";
import Tooltip from "@mui/material/Tooltip";
import Delete from "@mui/icons-material/Delete";
import Download from "@mui/icons-material/Download";
import Fullscreen from "@mui/icons-material/Fullscreen";
import FullscreenExit from "@mui/icons-material/FullscreenExit";
import Groups from "@mui/icons-material/Groups";
import LinkIcon from "@mui/icons-material/Link";
import Save from "@mui/icons-material/Save";
import Tune from "@mui/icons-material/Tune";
import { useCallback } from "react";
import { deleteSharedAnalysisView, downloadAnalysisStandalone, getSharedAnalysisViews, shareAnalysisView, type Role } from "../api";
import CircularProgress from "@mui/material/CircularProgress";
import OfflineShare from "@mui/icons-material/OfflineShare";
import { useLocalMode } from "../appContext";
import AutoAwesome from "@mui/icons-material/AutoAwesome";
import ListItemText from "@mui/material/ListItemText";
import { decodeView, drillColumns, drillCountSql, encodeView, questionOf, topValuesSql, valuesSql, withOnly, type Filter, type Measure, type Question } from "../analysisQuestion";
import { chartStyle, seriesOfPaths, takesOut, TREES } from "../analysisColors";
import { answeredSql, modeOfProposal, resolveMatches, templateFields, templatesOf, unansweredTemplates, viewOfProposal, viewTitle, type Template } from "../analysisSuggest";
import { startErrorText } from "../aiView";
import { cubeOf, defaultView, fitToCube, numberRangeQueries, parseSavedViews, rangesOfRow, tableChoices, translateView, withSavedView, type Cube, type NumberRanges, type SavedView, type ViewConfig } from "../analysisView";
import type { AnalysisEngine, Step, Viewer } from "../analysisEngine";
import Breadcrumbs from "@mui/material/Breadcrumbs";
import Collapse from "@mui/material/Collapse";
import useMediaQuery from "@mui/material/useMediaQuery";
import type { Theme } from "@mui/material/styles";
import ExpandLess from "@mui/icons-material/ExpandLess";
import ExpandMore from "@mui/icons-material/ExpandMore";
import Link from "@mui/material/Link";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import AltRoute from "@mui/icons-material/AltRoute";
import FormatListBulleted from "@mui/icons-material/FormatListBulleted";
import MapIcon from "@mui/icons-material/Map";
import Public from "@mui/icons-material/Public";
import TableChart from "@mui/icons-material/TableChart";
import { changeFields, drillDown, quickFilterFields } from "../analysisInsights";
import { AnalysisMap } from "../components/analysis/AnalysisMap";
import { MapExplorer } from "../components/analysis/MapExplorer";
import type { Region } from "../analysisMapView";
import { pivotTable, type ReportItem } from "../analysisReport";
import { ReportDialog } from "../components/analysis/ReportDialog";
import { filterText } from "../components/analysis/FilterBar";
import Article from "@mui/icons-material/Article";
import PostAdd from "@mui/icons-material/PostAdd";
import { ChangeFlows } from "../components/analysis/ChangeFlows";
import { DrillDialog } from "../components/analysis/DrillDialog";
import { TeamSummary } from "../components/analysis/TeamSummary";
import { FilterBar } from "../components/analysis/FilterBar";
import { CountedBar, CountedWarning } from "../components/analysis/CountedBar";
import { applyCounted, countedColumns, countedOf, hasCounted, measureSets, measuresFor, summaryOf, summarySql, withCounted, type Counted, type CountedSummary, type MeasureSets } from "../analysisCounted";
import { QuestionBar, RECENT_FIELDS } from "../components/analysis/QuestionBar";
import { MarginsDialog } from "../components/analysis/MarginsDialog";
import { surveyRoles } from "../analysisSuggest";
import Image from "@mui/icons-material/Image";
import Percent from "@mui/icons-material/Percent";
import { revealLinkProps } from "../reveal";
import { linkProps, pathFor } from "../router";
import { csvBlob } from "../csv";
import { saveBlob } from "../saveBlob";
import { getAnalysisRecent, getAnalysisViews, storeAnalysisRecent, storeAnalysisViews } from "../storage";
import { useLoad } from "../useLoad";

type EngineModule = typeof import("../analysisEngine");

/**
 * One of the analysis's actions: its icon and, where the screen is wide enough, its name beside it (five icons in a row
 * said nothing to someone new to the page); the tip keeps the longer explanation.
 */
function ToolAction({ label, icon, active, ...rest }: { label: string; icon: ReactNode; active?: boolean; "aria-label"?: string; onClick: () => void; disabled?: boolean }) {
  return (
    <Button
      size="small"
      color={active ? "primary" : "inherit"}
      startIcon={icon}
      aria-label={rest["aria-label"] ?? label}
      onClick={rest.onClick}
      disabled={rest.disabled}
      sx={{ minWidth: 0, px: 1, textTransform: "none", color: active ? undefined : "text.secondary", "& .MuiButton-startIcon": { mr: { xs: 0, lg: 0.75 }, ml: 0 }, "& .MuiButton-startIcon > *:nth-of-type(1)": { fontSize: 22 } }}
    >
      <Box component="span" sx={{ display: { xs: "none", lg: "inline" } }}>
        {label}
      </Box>
    </Button>
  );
}

/** The way to the uncertainty of the land areas, for those who have it */
function UncertaintyButton({ projectId, role }: { projectId: string; role: Role | undefined }) {
  const t = useT();
  if (role !== "admin" && role !== "reviewer") return null;
  return (
    <Button variant="outlined" startIcon={<Calculate />} {...linkProps(pathFor({ name: "uncertainty", projectId }))}>
      {t("uncertainty.open")}
    </Button>
  );
}

/** The analysis on a page of its own: for collectors and reviewers, who have no Data tab, and for shared links to a view. */
export function AnalysisPage({ projectId }: { projectId: string }) {
  const t = useT();
  const project = useLoad(["project", projectId, "getProject"], () => getProject(projectId));
  const back =
    project.data?.role === "admin" ? pathFor({ name: "project", projectId, tab: "data" }) : pathFor({ name: "myWork", projectId });
  return (
    <AppShell wide>
      <Box sx={{ mb: 2, display: "flex", gap: 2, alignItems: "center", flexWrap: "wrap" }}>
        <Button startIcon={<ArrowBack />} {...linkProps(back)}>
          {project.data?.name ?? t("analysis.back")}
        </Button>
        <UncertaintyButton projectId={projectId} role={project.data?.role} />
      </Box>
      <Typography variant="h1" sx={{ mb: 1 }}>
        {t("analysis.title")}
      </Typography>
      <Analysis projectId={projectId} />
    </AppShell>
  );
}

/** The analysis in the project's Data tab (coordinators), beside the project's menu. */
export function AnalysisSection({ projectId }: { projectId: string }) {
  const t = useT();
  const project = useLoad(["project", projectId, "getProject"], () => getProject(projectId));
  return (
    <Box data-setting="data-analysis">
      <Box sx={{ mb: 2, display: "flex", gap: 2, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
        <Typography variant="h2">
          {t("analysis.title")}
          <MoreInfo text={t("analysis.cardText")} />
        </Typography>
        <UncertaintyButton projectId={projectId} role={project.data?.role} />
      </Box>
      <Analysis projectId={projectId} />
    </Box>
  );
}

/** The analysis of the collected data: a pivot table and charts over the survey's own tables (what replaces Saiku). */
function Analysis({ projectId }: { projectId: string }) {
  const t = useT();
  const { language } = useApp();
  const project = useLoad(["project", projectId, "getProject"], () => getProject(projectId));
  // A reviewer gets the project's figures counted on the server (TeamSummary), never its rows: nothing to load here
  const reviewer = project.data?.role === "reviewer";
  const data = useLoad(["project", projectId, "getAnalysis", project.data?.role ?? null], () => (project.data && !reviewer ? getAnalysis(projectId) : Promise.resolve(null)), {
    // The page builds its tables from this once: loaded again behind its back, it would drop the view being made
    refetchOnReconnect: false,
  });

  return (
    <>
      {!project.data && project.error ? (
        <ErrorAlert error={project.error} onRetry={project.reload} />
      ) : reviewer ? (
        <TeamSummary projectId={projectId} language={language} />
      ) : (data.loading && !data.data) || (!project.data && !project.error) ? (
        <Loading />
      ) : data.error ? (
        data.error instanceof ApiError && data.error.status === 404 ? (
          <Paper variant="outlined">
            <EmptyState heading title={t("analysis.noProjectFile")} />
          </Paper>
        ) : (
          <ErrorAlert error={data.error} onRetry={data.reload} />
        )
      ) : data.data && data.data.tables.find((x) => x.name === "plot")?.rows === 0 ? (
        <Paper variant="outlined">
          <EmptyState heading title={t(data.data.scope === "own" ? "analysis.emptyOwn" : "analysis.empty")} />
        </Paper>
      ) : data.data ? (
        <Pivot projectId={projectId} projectName={project.data?.name ?? ""} role={project.data?.role ?? "operator"} data={data.data} language={language} />
      ) : null}
    </>
  );
}

/** What is shown: the cube, its measures and ready-made views, and the language its names are in. */
interface Shown {
  cube: Cube;
  /** The measures when each plot is counted once (what the ready-made views are made with) */
  measures: Measure[];
  /** The measures by what is counted: "plots" for the results, "assessments" when a plot can be counted twice */
  sets: MeasureSets;
  templates: Template[];
  language: string;
}

/** The chosen view in the views list: a ready-made one, one the AI assistant proposed, one shared with the team, or one of the person's own. */
type ViewKey = `tpl:${string}` | `ai:${string}` | `team:${string}` | `mine:${string}` | "";
/** The views list's action that asks the AI assistant for views (not a view). */
const ASK_AI = "ask-ai";

/** The AI assistant's proposals as views of the cube shown (those naming a field it has not are left out). */
function aiTemplates(proposals: { table: string; views: ProposedView[] } | null, s: Shown | null, t: ReturnType<typeof useT>): Template[] {
  if (!proposals || !s || proposals.table !== s.cube.table) return [];
  return proposals.views.flatMap((p, i) => {
    const question = viewOfProposal(p, s.cube, s.measures, t);
    return question ? [{ id: `${i}`, label: p.title, why: p.why, question, show: p.show }] : [];
  });
}

/** A configuration as it is kept: without the table's and title's names, which the page gives when it opens it. */
function keepable(config: ViewConfig): ViewConfig {
  const { table: _table, title: _title, ...rest } = config;
  return rest;
}

/** The measures a view of the cube shown goes with: by what its filters count (analysisCounted.ts). */
const measuresOfView = (s: Shown, filters: readonly Filter[] | undefined) => measuresFor(s.cube, s.sets, filters ?? []);

/**
 * The pivot and its bars. `standalone`: in the stand-alone file (src/standalone.tsx), with no server: no team views, no
 * links to share or to the plots' pages, and no stand-alone download of itself.
 */
export function Pivot({ projectId, projectName, role, data, language, standalone = false }: { projectId: string; projectName: string; role: Role; data: AnalysisAnswer; language: string; standalone?: boolean }) {
  const t = useT();
  const local = useLocalMode() || standalone;
  const coordinator = role === "admin";
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<AnalysisEngine | null>(null);
  const engineModule = useRef<EngineModule | null>(null);
  const viewer = useRef<Viewer | null>(null);
  const shownRef = useRef<Shown | null>(null);
  /** One change at a time: the engine's calls follow each other. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  /** A repaint after a change in Perspective's panel is under way. */
  const painting = useRef(false);
  /** The smallest and largest value of each number column, read once: the cube's ranges of numbers are made from them. */
  const ranges = useRef<NumberRanges>({});
  /** The language of the code tables' labels in DuckDB. */
  const codesLanguage = useRef(language);
  const [step, setStep] = useState<Step | "ready">("database");
  const [error, setError] = useState<unknown>(null);
  const [rows, setRows] = useState<number | null>(null);
  // on a phone: the view's controls (Show, By, filters…) folded until asked for
  const narrow = useMediaQuery((theme: Theme) => theme.breakpoints.down("sm"));
  const [viewOpen, setViewOpen] = useState(false);
  const [table, setTable] = useState("plot");
  const [shown, setShown] = useState<Shown | null>(null);
  const [config, setConfig] = useState<ViewConfig | null>(null);
  const [mine, setMine] = useState<SavedView[]>(() => parseSavedViews(getAnalysisViews(projectId)));
  const team = useLoad(["project", projectId, "AnalysisPage.team", local], () => (local ? Promise.resolve([]) : getSharedAnalysisViews(projectId)));
  const [selected, setSelected] = useState<ViewKey>("tpl:default");
  const [changed, setChanged] = useState(false);
  const [saving, setSaving] = useState<"mine" | "team" | null>(null);
  // A share refused: said in the dialog, which stays open over the page (the name typed is kept)
  const [saveError, setSaveError] = useState<unknown>(null);
  const [drill, setDrill] = useState<Filter[] | null>(null);
  const [marginsOpen, setMarginsOpen] = useState(false);
  /** The report: what was pinned (kept as it was then), its title, and whether it is open */
  const [report, setReport] = useState<ReportItem[]>([]);
  const [reportTitle, setReportTitle] = useState("");
  const [reportOpen, setReportOpen] = useState(false);
  /** The map's own way to give its picture, while the map is shown */
  const mapPicture = useRef<(() => Promise<Blob | null>) | null>(null);
  /** The chart area, to find the land use change's drawing in */
  const stage = useRef<HTMLDivElement>(null);
  /** The regions of the boundaries file chosen on the map: kept here, so they stay while the page is open */
  const [regions, setRegions] = useState<Region[] | null>(null);
  /** The fields put in the rows and columns lately, the latest first */
  const [recent, setRecent] = useState<string[]>(() => getAnalysisRecent(projectId));
  const [fullScreen, setFullScreen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** What the chart area shows: the pivot, the land use change flows, or the plots on a map. */
  const [mode, setMode] = useState<"pivot" | "flows" | "map">("pivot");
  const [showMap, setShowMap] = useState(false);
  /** The views a click went down from (the breadcrumbs), each with what was clicked. */
  const [trail, setTrail] = useState<{ question: Question; label: string }[]>([]);
  // The wheel over a chart zooms it only with Ctrl held (scrolling the page over one zoomed it); the table still scrolls
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    return wheelZoomOnlyWithCtrl(element, wheelHint, { hintOn: stage.current ?? element, over: (e) => e.localName.startsWith("perspective-viewer-charts-") });
  }, []);
  const tables = useMemo(() => tableChoices(data.model, language, t), [data, language, t]);
  /** What the project's records are (plots, answers, checks, reference plots): counted once the tables are loaded */
  const [summary, setSummary] = useState<CountedSummary | null>(null);
  /** The ready-made views one of whose questions has no answer in any record: offered greyed */
  const [noAnswers, setNoAnswers] = useState<Set<string>>(new Set());
  /** The records the view counts, once its filters (and what is counted) are applied */
  const [countedRows, setCountedRows] = useState<number | null>(null);
  // The AI assistant's views: for coordinators of a project where it is on (never in the local mode, which has none)
  const ai = useLoad(["project", projectId, "AnalysisPage.ai", coordinator, local], () => (coordinator && !local ? getProjectAi(projectId).catch(() => null) : Promise.resolve(null)));
  const canAskAi = !!ai.data?.enabled && !!ai.data.available;
  const [proposals, setProposals] = useState<{ table: string; views: ProposedView[] } | null>(null);
  const proposalsRef = useRef(proposals);
  proposalsRef.current = proposals;
  const [asking, setAsking] = useState(false);
  /** What the coordinator types for the AI assistant to show. */
  const [wish, setWish] = useState("");
  /** Words of the request found in no value (a place): the view opened lacks their filter, said until another view is chosen. */
  const [unmatchedWords, setUnmatchedWords] = useState<string | null>(null);
  /** The chosen view, for the title the chart is given after a change (the state is a render late). */
  const selectedRef = useRef<ViewKey>("tpl:default");
  selectedRef.current = selected;
  /** The view was changed since it was chosen: its title is then the table's, not the view's. */
  const changedRef = useRef(false);
  changedRef.current = changed;

  /** How many changes are under way: the pivot shows a progress line and the bars wait meanwhile. */
  const [working, setWorking] = useState(0);
  const run = (task: () => Promise<void>) => {
    setWorking((n) => n + 1);
    queue.current = queue.current
      .then(task)
      .catch((e: unknown) => {
        console.error("analysis", e);
        setError(e);
      })
      .finally(() => setWorking((n) => n - 1));
    return queue.current;
  };

  /** Another view of the table shown (the same language): only the view is replaced, the table stays. */
  const restyle = (make: (s: Shown, current: ViewConfig) => ViewConfig) =>
    run(async () => {
      const v = viewer.current;
      const s = shownRef.current;
      if (!v || !s) return;
      const current = await v.save();
      await v.restore({ ...fitToCube(make(s, current), s.cube), table: current.table, title: current.title });
      await paint(v, s);
      setConfig(await v.save());
    });

  /**
   * The chart's colours (each category its own, in every chart: analysisColors.ts) and its title, once the view is
   * shown: Perspective takes the colours in the order of the view's series, which only the view knows.
   */
  const paint = async (v: Viewer, s: Shown) => {
    const e = engine.current;
    if (!e) return;
    const config = await v.save();
    const plugin = config.plugin ?? "Datagrid";
    const colour = TREES.has(plugin) ? (config.group_by?.[0] ?? null) : null;
    const order = plugin === "Datagrid" ? { paths: [], colourValues: null } : await e.chartOrder(v, colour);
    const style = chartStyle(config, s.cube, data.model, seriesOfPaths(order.paths, (config.split_by ?? []).length), order.colourValues);
    const title = titleOf(s, config);
    // Perspective adds the colours restored to those it has: a colour no longer wanted is cleared first
    if (style && takesOut(config.columns_config, style.columns_config)) await v.restore({ columns_config: null });
    if (style || title !== config.title) await v.restore({ ...(style ?? {}), title });
  };

  // the panel's listener, set once, paints with what this render knows (the language, the AI's views)
  const paintRef = useRef(paint);
  paintRef.current = paint;

  /** A ready-made or proposed view's title (a change matrix says which axis is which), else the table's name. */
  const titleOf = (s: Shown, config: ViewConfig): string => {
    const tableLabel = tables.find((x) => x.name === s.cube.table)?.label ?? s.cube.table;
    if (changedRef.current) return tableLabel;
    const [kind, ...rest] = selectedRef.current.split(":");
    const id = rest.join(":");
    const tpl = kind === "tpl" ? s.templates.find((x) => x.id === id) : kind === "ai" ? aiTemplates(proposalsRef.current, s, t).find((x) => x.id === id) : undefined;
    if (tpl) return viewTitle(tpl, questionOf(config, measuresOfView(s, config.filter)), t);
    return kind === "team" || kind === "mine" ? id : tableLabel;
  };

  /** Shows a table with the view `make` gives for its cube (from the cube shown before, for a translation). */
  const show = (nextTable: string, make: (next: Shown, before: Shown | null, current: ViewConfig | null) => ViewConfig) =>
    run(async () => {
      const e = engine.current;
      const v = viewer.current;
      if (!e || !v) return;
      const cube = cubeOf(data, nextTable, language, t, ranges.current);
      const sets = measureSets(cube, t);
      const measures = sets.once;
      const next: Shown = { cube, measures, sets, templates: templatesOf(data, cube, measures, t), language };
      const before = shownRef.current;
      const current = before ? await v.save() : null;
      const viewConfig = fitToCube(make(next, before, current), cube);
      if (codesLanguage.current !== language) {
        await e.setLanguage(data, language);
        codesLanguage.current = language;
      }
      setRows(await e.show(v, cube, viewConfig, tables.find((x) => x.name === nextTable)?.label ?? nextTable));
      shownRef.current = next;
      await paint(v, next);
      setShown(next);
      setTable(nextTable);
      setConfig(await v.save());
      // Which ready-made views have something to show: asked beside, the page does not wait for it
      const fields = templateFields(next.templates);
      void e.rows(answeredSql(cube, fields, t("analysis.noAnswer"))).then((r) => shownRef.current === next && setNoAnswers(unansweredTemplates(next.templates, fields, r[0])), () => undefined);
    });

  const savedConfig = (view: { table: string; language: string; config: ViewConfig }, next: Shown) => {
    if (view.language === next.language) return view.config;
    const fromCube = cubeOf(data, view.table, view.language, translator(view.language), ranges.current);
    const sets = measureSets(fromCube, translator(view.language));
    return translateView(view.config, fromCube, next.cube, [{ from: sets.once, to: next.sets.once }, { from: sets.many, to: next.sets.many }]);
  };
  const templateConfig = (id: string, next: Shown, current: ViewConfig | null, from: Template[] = next.templates) => {
    const tpl = from.find((x) => x.id === id) ?? next.templates[0];
    const base = current ? { ...keepable(current), expressions: {}, aggregates: {}, columns_config: {} } : keepable(defaultView(data, next.cube, t));
    return applyCounted(base, tpl.question, next.cube, next.sets);
  };

  /** A click in the pivot (the listener, set once, calls what this render knows): down a level, else the plots. */
  const clickRef = useRef<(clicked: Filter[]) => void>(() => {});
  clickRef.current = (clicked) => {
    const s = shownRef.current;
    const q = s && config ? questionOf(config, measuresOfView(s, config.filter)) : null;
    const step = s && q ? drillDown(data.model, s.cube, q, clicked) : null;
    if (!step || !q) return setDrill(clicked);
    setTrail((tr) => [...tr, { question: q, label: `${step.field}: ${String(step.value)}` }]);
    void ask(step.question);
  };
  /** Back up the breadcrumbs to the view of step `k` (0: before the first click). */
  const backTo = (k: number) => {
    const target = trail[k];
    if (!target) return;
    setTrail(trail.slice(0, k));
    void ask(target.question);
  };

  // DuckDB and Perspective start with the page (their code is loaded only now); a link may bring a view (#view=…)
  useEffect(() => {
    let closed = false;
    let counterWatch: MutationObserver | null = null;
    (async () => {
      try {
        const mod = await import("../analysisEngine");
        engineModule.current = mod;
        mod.setViewerLanguage(language);
        const e = await mod.AnalysisEngine.open(data, language, (s) => !closed && setStep(s));
        if (closed) return void e.close();
        engine.current = e;
        // The ranges a number can be counted by are cut from its smallest and largest value
        for (const q of numberRangeQueries(data.model)) Object.assign(ranges.current, rangesOfRow(q.keys, (await e.rows(q.sql).catch(() => []))[0]));
        setStep("pivot");
        const v = mod.createViewer();
        v.style.height = "100%";
        v.style.width = "100%";
        host.current?.appendChild(v);
        viewer.current = v;
        // Perspective's own counter above the table ("6 (3,350) / 6 (273)": rows and columns shown, and in all) says
        // nothing to someone new to it; the page says the records in words. It lives in the tab's shadow root.
        const quiet = () => {
          for (const tab of v.querySelectorAll("perspective-viewer-tab")) {
            const root = tab.shadowRoot;
            if (!root || root.querySelector("style[data-collect-earth]")) continue;
            const style = document.createElement("style");
            style.dataset.collectEarth = "1";
            style.textContent = "#rows { display: none !important; }";
            root.appendChild(style);
          }
        };
        counterWatch = new MutationObserver(quiet);
        counterWatch.observe(v, { childList: true, subtree: true });
        quiet();
        // Perspective's panel and the bars are one view: what changes in the panel shows in the bars
        v.addEventListener("perspective-config-update", () => {
          void v.save().then((c) => setConfig(c));
          // A change made in Perspective's own panel gets its colours too; paint restores only what differs, so the
          // change it makes asks for nothing more
          if (painting.current) return;
          painting.current = true;
          void run(async () => {
            const s = shownRef.current;
            if (s && viewer.current) await paintRef.current(viewer.current, s);
          }).finally(() => (painting.current = false));
        });
        // A click on a bar or a row goes down into it; at the bottom, it lists its plots (the drill-through)
        v.addEventListener("perspective-click", (event) => {
          const detail = (event as CustomEvent<{ config?: { filter?: Filter[] } }>).detail;
          clickRef.current(detail?.config?.filter ?? []);
        });
        const linked = window.location.hash.startsWith("#view=") ? decodeView(window.location.hash.slice(6)) : null;
        const linkedTable = linked && data.model.tables.some((x) => x.name === linked.table) ? linked.table : "plot";
        if (linked) await loadLanguage(linked.language);
        await show(linkedTable, (next) => (linked ? savedConfig(linked, next) : templateConfig("default", next, null)));
        if (linked) setSelected("");
        // A coordinator's tables say which rows are answers, checks and reference plots: counted for the strip
        if (data.scope === "project") {
          const hasReference = data.tables.find((x) => x.name === "plot")?.columns.some(([n]) => n === "_reference") ?? false;
          void e.rows(summarySql(hasReference)).then((r) => !closed && setSummary(summaryOf(r[0])), () => undefined);
        }
        if (!closed) setStep("ready");
      } catch (e) {
        if (!closed) setError(e);
      }
    })();
    return () => {
      closed = true;
      counterWatch?.disconnect();
      const v = viewer.current;
      viewer.current = null;
      void v?.delete().catch(() => {});
      v?.remove();
      void engine.current?.close();
      engine.current = null;
    };
    // the data is loaded once per page; the language is followed below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // Another language: the labels and the column names change, the view stays
  useEffect(() => {
    engineModule.current?.setViewerLanguage(language);
    const before = shownRef.current;
    if (before && before.language !== language) void show(before.cube.table, (next, b, current) => (current && b ? translateView(current, b.cube, next.cube, [{ from: b.sets.once, to: next.sets.once }, { from: b.sets.many, to: next.sets.many }]) : templateConfig("default", next, null)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);

  // Esc leaves the full screen
  useEffect(() => {
    if (!fullScreen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFullScreen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullScreen]);

  const question = shown && config ? questionOf(config, measuresOfView(shown, config.filter)) : null;
  /** What the view counts: each plot once (the results), or something else, said in amber */
  const counted: Counted = shown && question ? countedOf(shown.cube, question.filters) : "results";
  const scoped = !!shown && hasCounted(shown.cube);
  const shownMeasures = shown && question ? measuresOfView(shown, question.filters) : [];

  /** The fields of a question are remembered as used lately (those just put in first). */
  const remember = (q: Question) => {
    const used = [...q.rows, ...q.columns];
    if (used.length === 0 || used.every((f, i) => recent[i] === f)) return;
    const next = [...new Set([...used, ...recent])].slice(0, RECENT_FIELDS);
    setRecent(next);
    storeAnalysisRecent(projectId, next);
  };
  /** Keeps the answers of the first row field with the most plots; null lets them all back. */
  const keepTop = async (count: number | null) => {
    const s = shownRef.current;
    const e = engine.current;
    const field = question?.rows[0];
    if (!s || !e || !question || !field) return;
    if (count === null) return void ask({ ...question, filters: question.filters.filter(([c]) => c !== field) });
    const rows = await e.rows(topValuesSql(s.cube, field, question.filters, count, t("analysis.noAnswer")));
    if (rows.length) void ask(withOnly(question, field, rows.map((r) => r.value)));
  };
  const dataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error ?? new Error("read"));
      reader.readAsDataURL(blob);
    });
  /** What is shown (the table, the chart, the change or the map) pinned to the report, as it is now. */
  const addToReport = () =>
    run(async () => {
      const v = viewer.current;
      const e = engine.current;
      const s = shownRef.current;
      if (!v || !e || !s || !question) return;
      const base = selectedLabel() || tables.find((x) => x.name === s.cube.table)?.label || t("analysis.title");
      const hiddenFilters = new Set(countedColumns(s.cube));
      const filterFields = [...new Set(question.filters.map(([c]) => c).filter((c) => !hiddenFilters.has(c)))];
      const note = [hasCounted(s.cube) ? t(`analysis.counted.${counted}`) : null, ...filterFields.map((c) => filterText(c, question.filters, t))].filter((x): x is string => !!x).join(" · ");
      const id = `${Date.now()}-${report.length}`;
      try {
        let item: ReportItem | null = null;
        if (mapping) {
          const blob = await mapPicture.current?.();
          if (blob) item = { id, kind: "image", title: `${base} · ${t("analysis.mode.map")}`, note, src: await dataUrl(blob) };
        } else if (flowing) {
          // the drawing of the change, not an icon of its controls
          const svg = stage.current?.querySelector('svg[role="img"][viewBox]');
          if (svg) {
            const copy = svg.cloneNode(true) as SVGElement;
            const box = svg.getBoundingClientRect();
            copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
            copy.setAttribute("width", String(Math.round(box.width)));
            copy.setAttribute("height", String(Math.round(box.height)));
            copy.setAttribute("font-family", "Poppins, 'Segoe UI', sans-serif");
            copy.setAttribute("font-size", "13");
            item = { id, kind: "image", title: `${base} · ${t("analysis.mode.flows")}`, note, src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}` };
          }
        } else if (question.chart === "Datagrid") {
          const { columns, schema, groupBy } = await e.viewColumns(v);
          item = { id, kind: "table", title: base, note, ...pivotTable(columns, schema, groupBy, t("analysis.report.total")) };
        } else {
          const picture = await v.export({ method: "plugin" });
          if (picture instanceof Blob) item = { id, kind: "image", title: base, note, src: await dataUrl(picture) };
        }
        if (!item) return setNotice(t("analysis.report.failed"));
        const added = item;
        setReport((items) => [...items, added]);
        setNotice(t("analysis.report.added"));
      } catch {
        setNotice(t("analysis.report.failed"));
      }
    });
  /** The chart as a picture, as Perspective's plugin draws it. */
  const downloadPicture = () =>
    run(async () => {
      const v = viewer.current;
      if (!v) return;
      try {
        const picture = await v.export({ method: "plugin" });
        const blob = picture instanceof Blob ? picture : picture instanceof ArrayBuffer ? new Blob([picture], { type: "image/png" }) : null;
        if (!blob) return setNotice(t("analysis.pictureFailed"));
        saveBlob(blob, `${fileBase()}.png`);
      } catch {
        setNotice(t("analysis.pictureFailed"));
      }
    });

  /** The bars' changes: the view shown with the question asked, its other settings kept. */
  const ask = (q: Question) =>
    run(async () => {
      const v = viewer.current;
      const s = shownRef.current;
      if (!v || !s) return;
      const next = applyCounted(await v.save(), q, s.cube, s.sets);
      setConfig(next);
      setChanged(true);
      changedRef.current = true;
      await v.restore(next);
      await paint(v, s);
      setConfig(await v.save());
    });

  const loadValues = useCallback(async (column: string, filters: Filter[], limit: number | null = 1000) => {
    const e = engine.current;
    const s = shownRef.current;
    if (!e || !s) return [];
    return (await e.rows(valuesSql(s.cube, column, filters, limit))).map((r) => ({ value: r.value, n: Number(r.n) }));
  }, []);
  const query = useCallback(async (sql: string) => (engine.current ? engine.current.rows(sql) : []), []);

  const chooseTable = (name: string) => {
    setTrail([]);
    setSelected("tpl:default");
    selectedRef.current = "tpl:default";
    setChanged(false);
    changedRef.current = false;
    void show(name, (next, _b, current) => templateConfig("default", next, current));
  };
  const chooseView = (key: ViewKey | typeof ASK_AI) => {
    if (key === ASK_AI) return void askAi();
    setUnmatchedWords(null);
    setTrail([]);
    setSelected(key);
    selectedRef.current = key;
    setChanged(false);
    changedRef.current = false;
    const [kind, ...rest] = key.split(":");
    const name = rest.join(":");
    const same = shownRef.current?.cube.table === table && shownRef.current.language === language;
    if (kind === "tpl") {
      if (same) void restyle((s, current) => templateConfig(name, s, current));
      else void show(table, (next, _b, current) => templateConfig(name, next, current));
      return;
    }
    if (kind === "ai") {
      if (same) return restyle((s, current) => templateConfig(name, s, current, aiTemplates(proposalsRef.current, s, t)));
      return show(table, (next, _b, current) => templateConfig(name, next, current, aiTemplates(proposalsRef.current, next, t)));
    }
    const view = (kind === "team" ? (team.data ?? []).find((v) => v.name === name && v.table === table) : mine.find((v) => v.name === name && v.table === table)) as
      | { table: string; language: string; config: ViewConfig }
      | undefined;
    if (!view) return;
    // A view saved in another language is read with that language's words: downloaded first
    void loadLanguage(view.language).then(() => (same ? restyle((s) => savedConfig(view, s)) : show(view.table, (next) => savedConfig(view, next))));
  };
  /**
   * Asks the AI assistant for views of the table shown; they join the list's suggestions. With `request` (what the
   * coordinator typed), the first of them is opened at once, on the map or as change flows when it asks.
   */
  const askAi = async (request?: string) => {
    setAsking(true);
    try {
      const answer = await proposeAnalysisViews(projectId, table, language, request);
      // Words naming a place (a province) are found here among the column's values: the model never sees them
      const s = shownRef.current;
      const values: Record<string, string[]> = {};
      for (const id of new Set(answer.flatMap((v) => v.filters.filter((f) => f.op === "matches").map((f) => f.column)))) {
        const c = s?.cube.columns.find((x) => x.id === id);
        // every value, not the 1,000 most common: a small place would be missed and a longer name containing it taken
        if (c) values[id] = (await loadValues(c.name, [], null)).map((r) => String(r.value));
      }
      // A view whose place was found in no value would be titled by a place its numbers are not kept to: left out,
      // but the request's first answer, which is opened without that filter and says so
      const resolved = (s ? answer.map((v) => resolveMatches([v], s.cube, values)) : []).filter((r, i) => (!!request && i === 0) || r.unmatched.length === 0);
      const next = { table, views: resolved.map((r) => r.views[0]) };
      setProposals(next);
      proposalsRef.current = next;
      const usable = aiTemplates(next, s, t);
      if (!request) return void setNotice(usable.length ? t("analysis.ai.got", { count: usable.length }) : t("analysis.ai.none"));
      const first = usable[0];
      if (!first) return void setNotice(t("analysis.ai.noView"));
      // the map, mounted again once the view is applied, is coloured by the view's first field
      setMode("pivot");
      await chooseView(`ai:${first.id}`);
      setMode(modeOfProposal(first.show, { map: canMap, flows: canFlow }));
      // Not a passing notice: the view's title may still name the place its numbers are not kept to
      const unmatched = first.id === "0" ? resolved[0].unmatched : [];
      setUnmatchedWords(unmatched.length ? unmatched.map((u) => t("analysis.ai.noMatch", u)).join(" ") : null);
    } catch (e) {
      setNotice(startErrorText(t, e, language) ?? t("analysis.ai.failed"));
    } finally {
      setAsking(false);
    }
  };
  const keepMine = (next: SavedView[]) => {
    setMine(next);
    storeAnalysisViews(projectId, next.length ? JSON.stringify(next) : null);
  };
  const save = async (name: string) => {
    const v = viewer.current;
    if (!v) return;
    const kept = keepable(await v.save());
    setSaveError(null);
    try {
      if (saving === "team") {
        team.setData(await shareAnalysisView(projectId, { name, table, language, config: kept }));
        setSelected(`team:${name}`);
        setNotice(t("analysis.sharedDone"));
      } else {
        keepMine(withSavedView(mine, { name, table, language, config: kept }));
        setSelected(`mine:${name}`);
      }
      setChanged(false);
      setSaving(null);
    } catch (e) {
      setSaveError(e);
    }
  };
  const remove = async () => {
    const [kind, ...rest] = selected.split(":");
    const name = rest.join(":");
    try {
      if (kind === "team") team.setData(await deleteSharedAnalysisView(projectId, name, table));
      else keepMine(mine.filter((v) => !(v.name === name && v.table === table)));
      chooseView("tpl:default");
    } catch (e) {
      setError(e);
    }
  };
  const copyLink = async () => {
    const v = viewer.current;
    if (!v) return;
    // The analysis's own page, which every member can open (the Data tab is the coordinators')
    const url = `${window.location.origin}${pathFor({ name: "analysis", projectId })}#view=${encodeView({ table, language, config: keepable(await v.save()) })}`;
    try {
      await navigator.clipboard.writeText(url);
      setNotice(t("analysis.linkCopied"));
    } catch {
      window.prompt(t("analysis.linkCopy"), url);
    }
  };
  const [packing, setPacking] = useState(false);
  // The stand-alone file is easy to pass around: what it holds is said first, and the places of the plots can be left out
  const [packOpen, setPackOpen] = useState(false);
  const [packNoPositions, setPackNoPositions] = useState(false);
  const downloadStandalone = async () => {
    setPackOpen(false);
    setPacking(true);
    try {
      const { blob, filename } = await downloadAnalysisStandalone(projectId, packNoPositions);
      saveBlob(blob, filename);
    } catch (e) {
      setError(e);
    } finally {
      setPacking(false);
    }
  };
  const download = () =>
    run(async () => {
      const e = engine.current;
      const v = viewer.current;
      if (!e || !v) return;
      saveBlob(csvBlob(await e.viewCsv(v, language)), `${fileBase()}.csv`);
    });
  const fileBase = () => {
    const label = selectedLabel() || t("analysis.title");
    return `${projectName} - ${label}`.replace(/[\\/:*?"<>|]+/g, "_").slice(0, 120);
  };
  const selectedLabel = () => {
    const [kind, ...rest] = selected.split(":");
    const name = rest.join(":");
    if (kind === "tpl") return shown?.templates.find((x) => x.id === name)?.label ?? "";
    if (kind === "ai") return aiTemplates(proposals, shown, t).find((x) => x.id === name)?.label ?? "";
    return name;
  };
  const togglePanel = () =>
    run(async () => {
      await viewer.current?.toggleConfig();
    });

  const ready = step === "ready" && working === 0;
  const teamViews = (team.data ?? []).filter((v) => v.table === table);
  const myViews = mine.filter((v) => v.table === table);
  const myAi = aiTemplates(proposals, shown, t);
  const canDelete = selected.startsWith("mine:") || (selected.startsWith("team:") && coordinator);
  const plotRows = data.tables.find((x) => x.name === "plot")?.rows ?? 0;
  const drillCols = shown && question ? drillColumns(shown.cube, question, shownMeasures) : [];
  // What is counted is chosen above the filters, not among them
  const scopeColumns = useMemo(() => (shown ? countedColumns(shown.cube) : []), [shown]);
  const suggested = useMemo(() => (shown ? quickFilterFields(data.model, shown.cube).filter((f) => !scopeColumns.includes(f)) : []), [data.model, shown, scopeColumns]);
  const canFlow = useMemo(() => !!shown && changeFields(data.model, shown.cube).length >= 2, [data.model, shown]);
  const canMap = !standalone && role !== "operator" && !!shown?.cube.columns.some((c) => c.id === "_plot");
  const areaColumn = shown?.cube.columns.find((c) => c.id === "expansion_factor")?.name ?? null;
  const flowMeasure = areaColumn && counted === "results" && question?.measures.some((m) => m.startsWith("area")) ? areaColumn : null;
  // The margins of error are of the results (each plot once), of the project's sample: not of a collector's own plots
  const marginFields = useMemo(() => {
    if (!shown || !question) return [];
    const main = surveyRoles(data.model).main?.name;
    const mainName = shown.cube.columns.find((c) => c.id === main)?.name;
    const words = new Set(shown.cube.columns.filter((c) => c.kind === "text" && c.id !== "_plot").map((c) => c.name));
    return [...new Set([...question.rows, ...question.columns, ...(mainName ? [mainName] : [])])].filter((f) => words.has(f) && !scopeColumns.includes(f));
  }, [shown, question, data.model, scopeColumns]);
  const canMargins = data.scope === "project" && shown?.cube.table === "plot" && counted === "results" && marginFields.length > 0;
  const flowing = mode === "flows" && canFlow;
  const mapping = mode === "map" && canMap;
  // How many records the view counts: asked again whenever its filters change
  const filtersKey = question ? JSON.stringify(question.filters) : "";
  useEffect(() => {
    const s = shownRef.current;
    const e = engine.current;
    if (!s || !e || !question) return;
    let live = true;
    e.rows(drillCountSql(s.cube, question.filters)).then((r) => live && setCountedRows(Number(r[0]?.n ?? 0)), () => live && setCountedRows(null));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, filtersKey]);

  const toolbar = (
    <Stack spacing={1.5}>
      <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap", alignItems: "center" }}>
        <TextField select size="small" label={t("analysis.table")} value={table} onChange={(e) => chooseTable(e.target.value)} disabled={!ready} sx={{ width: { xs: "100%", sm: 200 } }}>
          {tables.map((x) => (
            <MenuItem key={x.name} value={x.name}>
              {x.label}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          size="small"
          label={t("analysis.view")}
          value={selected}
          onChange={(e) => chooseView(e.target.value as ViewKey | typeof ASK_AI)}
          disabled={!ready}
          sx={{ width: { xs: "100%", sm: 340 } }}
          slotProps={{ select: { displayEmpty: true, renderValue: () => (selected ? selectedLabel() : t("analysis.custom")) + (changed ? ` · ${t("analysis.changed")}` : "") }, inputLabel: { shrink: true } }}
        >
          <ListSubheader>{t("analysis.views.ready")}</ListSubheader>
          {(shown?.templates ?? []).map((x) => (
            // A view whose question nobody answered yet would show one "No answer" block: said, not opened
            <MenuItem key={x.id} value={`tpl:${x.id}`} disabled={noAnswers.has(x.id)}>
              <ListItemText primary={x.label} secondary={noAnswers.has(x.id) ? t("analysis.views.noAnswers") : undefined} slotProps={{ secondary: { variant: "caption" } }} sx={{ my: 0 }} />
            </MenuItem>
          ))}
          {myAi.length > 0 && <ListSubheader>{t("analysis.ai.group")}</ListSubheader>}
          {myAi.map((x) => (
            <MenuItem key={`ai:${x.id}`} value={`ai:${x.id}`} sx={{ whiteSpace: "normal", maxWidth: 520 }}>
              <ListItemText primary={x.label} secondary={x.why} slotProps={{ secondary: { variant: "caption" } }} sx={{ my: 0 }} />
            </MenuItem>
          ))}
          {canAskAi && (
            <MenuItem value={ASK_AI} disabled={asking} sx={{ color: "primary.main", whiteSpace: "normal", maxWidth: 520 }}>
              <AutoAwesome fontSize="small" sx={{ mr: 1 }} />
              <ListItemText primary={t(asking ? "analysis.ai.asking" : "analysis.ai.ask")} secondary={t("analysis.ai.privacy")} slotProps={{ secondary: { variant: "caption" } }} sx={{ my: 0 }} />
            </MenuItem>
          )}
          {!local && <ListSubheader>{t("analysis.views.team")}</ListSubheader>}
          {!local && teamViews.length === 0 && (
            <MenuItem disabled value="none-team">
              {t(coordinator ? "analysis.views.teamNoneCoordinator" : "analysis.views.teamNone")}
            </MenuItem>
          )}
          {teamViews.map((v) => (
            <MenuItem key={`team:${v.name}`} value={`team:${v.name}`}>
              <Groups fontSize="small" sx={{ mr: 1, color: "text.secondary" }} />
              {v.name}
              <Typography component="span" variant="body2" color="text.secondary" sx={{ ml: 1 }}>
                {v.savedBy}
              </Typography>
            </MenuItem>
          ))}
          <ListSubheader>{t("analysis.views.mine")}</ListSubheader>
          {myViews.length === 0 && (
            <MenuItem disabled value="none-mine">
              {t("analysis.views.mineNone")}
            </MenuItem>
          )}
          {myViews.map((v) => (
            <MenuItem key={`mine:${v.name}`} value={`mine:${v.name}`}>
              {v.name}
            </MenuItem>
          ))}
        </TextField>
        <Button size="small" variant="outlined" startIcon={<Save />} onClick={() => setSaving("mine")} disabled={!ready}>
          {t("analysis.saveView")}
        </Button>
        {coordinator && !local && (
          <Button size="small" variant="outlined" startIcon={<Groups />} onClick={() => setSaving("team")} disabled={!ready}>
            {t("analysis.shareView")}
          </Button>
        )}
        {canDelete && (
          <Tooltip title={t("analysis.deleteView")}>
            <IconButton aria-label={t("analysis.deleteView")} onClick={() => void remove()} disabled={!ready} color="error">
              <Delete />
            </IconButton>
          </Tooltip>
        )}
        <Box sx={{ flex: 1 }} />
        {(canFlow || canMap) && (
          <ToggleButtonGroup size="small" exclusive value={flowing ? "flows" : mapping ? "map" : "pivot"} onChange={(_, v: "pivot" | "flows" | "map" | null) => v && setMode(v)} aria-label={t("analysis.mode.label")}>
            <ToggleButton value="pivot" sx={{ gap: 0.75, px: 1.5 }}>
              <TableChart fontSize="small" />
              {t("analysis.mode.pivot")}
            </ToggleButton>
            {canFlow && (
              <ToggleButton value="flows" sx={{ gap: 0.75, px: 1.5 }}>
                <AltRoute fontSize="small" />
                {t("analysis.mode.flows")}
              </ToggleButton>
            )}
            {canMap && (
              <ToggleButton value="map" sx={{ gap: 0.75, px: 1.5 }}>
                <Public fontSize="small" />
                {t("analysis.mode.map")}
              </ToggleButton>
            )}
          </ToggleButtonGroup>
        )}
        {canMap && !mapping && (
          <Tooltip title={t(showMap ? "analysis.map.hide" : "analysis.map.show")}>
            <span>
              <IconButton aria-label={t("analysis.map.show")} aria-pressed={showMap} onClick={() => setShowMap((m) => !m)} disabled={!ready} color={showMap ? "primary" : "default"}>
                <MapIcon />
              </IconButton>
            </span>
          </Tooltip>
        )}
        <Tooltip title={t("analysis.download")}>
          <span>
            <ToolAction label={t("analysis.btn.download")} aria-label={t("analysis.download")} onClick={() => void download()} disabled={!ready} icon={<Download />} />
          </span>
        </Tooltip>
        {!flowing && !mapping && question && question.chart !== "Datagrid" && (
          <Tooltip title={t("analysis.picture")}>
            <span>
              <ToolAction label={t("analysis.btn.picture")} aria-label={t("analysis.picture")} onClick={() => void downloadPicture()} disabled={!ready} icon={<Image />} />
            </span>
          </Tooltip>
        )}
        <Tooltip title={t("analysis.addReport")}>
          <span>
            <ToolAction label={t("analysis.btn.addReport")} aria-label={t("analysis.addReport")} onClick={() => void addToReport()} disabled={!ready} icon={<PostAdd />} />
          </span>
        </Tooltip>
        {report.length > 0 && (
          <Tooltip title={t("analysis.report.open")}>
            <span>
              <ToolAction label={t("analysis.btn.report", { count: report.length })} aria-label={t("analysis.report.open")} onClick={() => setReportOpen(true)} active icon={<Article />} />
            </span>
          </Tooltip>
        )}
        {canMargins && (
          <Tooltip title={t("analysis.margins")}>
            <span>
              <ToolAction label={t("analysis.btn.margins")} aria-label={t("analysis.margins")} onClick={() => setMarginsOpen(true)} disabled={!ready} icon={<Percent />} />
            </span>
          </Tooltip>
        )}
        {/* The file to take away is the coordinators' (and a collector's, of their own plots): the server refuses a reviewer */}
        {!standalone && role !== "reviewer" && (
          <Tooltip title={t("analysis.standalone")}>
            <span>
              <ToolAction label={t("analysis.btn.standalone")} aria-label={t("analysis.standalone")} onClick={() => setPackOpen(true)} disabled={packing} icon={packing ? <CircularProgress size={20} /> : <OfflineShare />} />
            </span>
          </Tooltip>
        )}
        {!local && (
          <Tooltip title={t("analysis.linkCopy")}>
            <span>
              <ToolAction label={t("analysis.btn.link")} aria-label={t("analysis.linkCopy")} onClick={() => void copyLink()} disabled={!ready} icon={<LinkIcon />} />
            </span>
          </Tooltip>
        )}
        <Tooltip title={t(config?.settings ? "analysis.panelHide" : "analysis.panelShow")}>
          <span>
            <ToolAction label={t("analysis.btn.options")} aria-label={t("analysis.panelShow")} onClick={() => void togglePanel()} disabled={!ready} active={Boolean(config?.settings)} icon={<Tune />} />
          </span>
        </Tooltip>
        <Tooltip title={t(fullScreen ? "analysis.fullScreenExit" : "analysis.fullScreen")}>
          <ToolAction label={t(fullScreen ? "analysis.fullScreenExit" : "analysis.fullScreen")} onClick={() => setFullScreen((f) => !f)} icon={fullScreen ? <FullscreenExit /> : <Fullscreen />} />
        </Tooltip>
      </Box>
      {canAskAi && (
        <Box
          component="form"
          onSubmit={(e) => {
            e.preventDefault();
            if (wish.trim()) void askAi(wish.trim());
          }}
          sx={{ display: "flex", gap: 1, alignItems: "flex-start", flexWrap: "wrap" }}
        >
          <TextField
            size="small"
            label={t("analysis.ai.wish")}
            placeholder={t("analysis.ai.wishExample")}
            value={wish}
            onChange={(e) => setWish(e.target.value)}
            helperText={t("analysis.ai.wishPrivacy")}
            slotProps={{ htmlInput: { maxLength: 500 }, inputLabel: { shrink: true } }}
            sx={{ flex: "1 1 320px", maxWidth: 720 }}
          />
          <Button type="submit" variant="outlined" startIcon={asking ? <CircularProgress size={16} /> : <AutoAwesome />} disabled={!ready || asking || !wish.trim()} sx={{ mt: 0.25 }}>
            {t(asking ? "analysis.ai.showing" : "analysis.ai.show")}
          </Button>
        </Box>
      )}
      {unmatchedWords && (
        <Alert severity="warning" onClose={() => setUnmatchedWords(null)}>
          {unmatchedWords}
        </Alert>
      )}
      {shown && question && narrow && (
        <Box>
          <Button size="small" variant="outlined" onClick={() => setViewOpen((o) => !o)} aria-expanded={viewOpen} aria-controls="analysis-view-controls" endIcon={viewOpen ? <ExpandLess /> : <ExpandMore />}>
            {t("analysis.changeView")}
          </Button>
        </Box>
      )}
      {shown && question && (
        // On a phone the view's controls are folded, so the chart comes first
        <Collapse in={!narrow || viewOpen} id="analysis-view-controls">
          <Stack spacing={1.5}>
            {scoped && <CountedBar cube={shown.cube} counted={counted} summary={summary} onChange={(c) => void ask({ ...question, filters: withCounted(shown.cube, question.filters, c) })} disabled={!ready} />}
            {/* The change flows have their own two fields (From, To), the map its own choices: the pivot's Show and By do not apply to them */}
            {!flowing && !mapping && (
              <QuestionBar
                cube={shown.cube}
                measures={shownMeasures}
                question={question}
                onChange={(q) => {
                  remember(q);
                  void ask(q);
                }}
                disabled={!ready}
                recent={recent}
                onTop={(count) => void keepTop(count)}
                totals={config?.group_rollup_mode === "rollup"}
                onTotals={(on) => void restyle((_s, current) => ({ ...current, group_rollup_mode: on ? "rollup" : "flat" }))}
              />
            )}
            <FilterBar cube={shown.cube} filters={question.filters} onChange={(filters) => void ask({ ...question, filters })} loadValues={loadValues} disabled={!ready} suggested={suggested} hidden={scopeColumns} />
          </Stack>
        </Collapse>
      )}
    </Stack>
  );

  // the areas' source in words: a file of the project file, or the strata set on the Plot files tab
  const areasName = data.areas?.source === "strata" || data.areas?.source === "total" ? t("analysis.areasSetting") : (data.areas?.source ?? "");
  return (
    <Stack spacing={2}>
      {data.scope === "own" ? (
        <Typography color="text.secondary">{t("analysis.explainOwn", { count: formatNumber(plotRows, language) })}</Typography>
      ) : (
        <Explain text={t("analysis.explain.short", { count: formatNumber(plotRows, language) })} more={t("analysis.explain", { count: formatNumber(plotRows, language) })} />
      )}
      {!data.areas && data.scope === "project" && (
        <Alert
          severity="info"
          action={
            standalone ? undefined : (
              <Button color="inherit" size="small" {...revealLinkProps(pathFor({ name: "project", projectId, tab: "setup", view: "plots" }), "setup-areas")}>
                {t("areas.title")}
              </Button>
            )
          }
        >
          {t("analysis.noAreas.short")}
          <MoreInfo text={t("analysis.noAreas")} />
        </Alert>
      )}
      {data.areas && data.areas.unmatched > 0 && <Alert severity="warning">{t("analysis.areasUnmatched", { file: areasName, count: data.areas.unmatched })}</Alert>}
      {data.areas && (data.areas.unknownColumns?.length ?? 0) > 0 && (
        <Alert severity="warning">{t("analysis.areasUnknownColumns", { file: areasName, columns: data.areas.unknownColumns!.join(", ") })}</Alert>
      )}
      {data.areas && (data.areas.noStratum?.plots ?? 0) > 0 && (
        <Alert severity="warning">
          {t("analysis.areasNoStratum", {
            file: areasName,
            count: formatNumber(data.areas.noStratum!.plots, language),
            examples: data.areas.noStratum!.examples.map((e) => `${e.stratum || "—"} (${formatNumber(e.plots, language)})`).join(", "),
          })}
        </Alert>
      )}
      <ErrorAlert error={error} />
      {step !== "ready" && !error && (
        <Box role="status">
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            {t(`analysis.step.${step}`)}
          </Typography>
          <LinearProgress />
        </Box>
      )}
      <Box
        sx={
          fullScreen
            ? { position: "fixed", inset: 0, zIndex: 1200, bgcolor: "background.default", p: 2, display: "flex", flexDirection: "column", gap: 1.5, overflow: "auto" }
            : { display: "flex", flexDirection: "column", gap: 1.5 }
        }
      >
        <Paper variant="outlined" sx={{ p: 2 }}>
          {toolbar}
        </Paper>
        {scoped && question && shown && (
          <CountedWarning counted={counted} onBack={() => void ask({ ...question, filters: withCounted(shown.cube, question.filters, "results") })} disabled={!ready} />
        )}
        {trail.length > 0 && question && (
          <Paper variant="outlined" sx={{ px: 2, py: 0.75, display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
            <Breadcrumbs aria-label={t("analysis.drill.label")} sx={{ flex: "1 1 auto" }}>
              {[t("analysis.drill.all"), ...trail.map((s) => s.label)].map((label, k) =>
                k < trail.length ? (
                  <Link key={k} component="button" underline="hover" onClick={() => backTo(k)} disabled={!ready} sx={{ fontSize: 14 }}>
                    {label}
                  </Link>
                ) : (
                  <Typography key={k} sx={{ fontSize: 14, fontWeight: 600 }} color="text.primary">
                    {label}
                  </Typography>
                ),
              )}
            </Breadcrumbs>
            <Button size="small" startIcon={<FormatListBulleted />} onClick={() => setDrill(question.filters)} disabled={!ready}>
              {t("analysis.drill.plots")}
            </Button>
          </Paper>
        )}
        <Box sx={{ display: "flex", flexDirection: { xs: "column", md: "row" }, gap: 1.5, flex: fullScreen ? "1 1 auto" : undefined, height: fullScreen ? undefined : { md: "calc(100vh - 220px)" }, minHeight: 440 }}>
          <Paper ref={stage} variant="outlined" sx={{ position: "relative", flex: "1 1 0", minWidth: 0, height: { xs: "70vh", md: "auto" }, minHeight: 440, overflow: "hidden" }}>
            {step === "ready" && working > 0 && <LinearProgress sx={{ position: "absolute", top: 0, left: 0, right: 0, zIndex: 2 }} aria-label={t("analysis.working")} />}
            {/* Under the change flows or the map the pivot keeps its place, out of sight: taken out of the page, Perspective has no view to
                give when the filters change there */}
            <Box
              ref={host}
              sx={flowing || mapping ? { position: "absolute", inset: 0, visibility: "hidden", pointerEvents: "none" } : { height: "100%", width: "100%" }}
              aria-hidden={flowing || mapping ? true : undefined}
              data-testid="analysis-pivot"
            />
            {/* keyed: its fields are column names, which another table or language does not have */}
            {flowing && shown && question && <ChangeFlows key={`${shown.cube.table}\u0000${shown.language}`} model={data.model} cube={shown.cube} filters={question.filters} measure={flowMeasure} query={query} onPick={setDrill} />}
            {mapping && shown && question && (
              <MapExplorer
                key={`${shown.cube.table}\u0000${shown.language}`}
                projectId={projectId}
                model={data.model}
                cube={shown.cube}
                filters={question.filters}
                question={question}
                query={query}
                plotLinks
                fileBase={fileBase()}
                onKeep={(filters) => void ask({ ...question, filters })}
                onList={setDrill}
                regions={regions}
                onRegions={setRegions}
                pictureRef={mapPicture}
              />
            )}
          </Paper>
          {showMap && canMap && !mapping && shown && question && (
            <Paper variant="outlined" sx={{ flex: { md: "0 0 40%" }, height: { xs: "60vh", md: "auto" }, minHeight: 320, overflow: "hidden" }}>
              <AnalysisMap projectId={projectId} model={data.model} cube={shown.cube} filters={question.filters} colour={question.rows[0] ?? null} query={query} plotLinks />
            </Paper>
          )}
        </Box>
        <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap" }}>
          {rows !== null && (
            <Typography variant="body2" color="text.secondary">
              {countedRows !== null && countedRows !== rows
                ? t("analysis.rowsCounted", { counted: formatNumber(countedRows, language), count: formatNumber(rows, language) })
                : t("analysis.rows", { count: formatNumber(rows, language) })}
            </Typography>
          )}
          <Explain variant="body2" text={t("analysis.help.short")} more={t("analysis.help")} />
        </Box>
      </Box>
      <SaveDialog
        open={saving !== null}
        team={saving === "team"}
        initial={selected.startsWith(saving === "team" ? "team:" : "mine:") || selected.startsWith("ai:") ? selectedLabel() : ""}
        taken={(name) => (saving === "team" ? teamViews : myViews).some((v) => v.name === name)}
        error={saveError}
        onCancel={() => {
          setSaving(null);
          setSaveError(null);
        }}
        onSave={(name) => void save(name)}
      />
      {drill && shown && (
        <DrillDialog
          projectId={projectId}
          cube={shown.cube}
          filters={drill}
          columns={drillCols}
          query={query}
          plotLinks={!standalone && role !== "operator"}
          fileName={`${fileBase()} - ${t("analysis.d.file")}`}
          onClose={() => setDrill(null)}
        />
      )}
      {marginsOpen && shown && question && canMargins && (
        <MarginsDialog cube={shown.cube} fields={marginFields} filters={question.filters} query={query} fileName={`${fileBase()} - ${t("analysis.me.file")}`} onClose={() => setMarginsOpen(false)} />
      )}
      {reportOpen && <ReportDialog projectName={projectName} title={reportTitle} onTitle={setReportTitle} items={report} onItems={setReport} onClose={() => setReportOpen(false)} />}
      <Dialog open={packOpen} onClose={() => setPackOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>{t("analysis.standaloneTitle")}</DialogTitle>
        <DialogContent>
          <Explain color="text.primary" sx={{ mb: 2 }} text={t("analysis.standaloneText.short")} more={t("analysis.standaloneText")} />
          <FormControlLabel control={<Checkbox checked={packNoPositions} onChange={(e) => setPackNoPositions(e.target.checked)} />} label={t("data.noPositions")} />
          <Typography variant="body2" color="text.secondary">
            {t("data.noPositionsHelp")}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPackOpen(false)}>{t("common.cancel")}</Button>
          <Button variant="contained" onClick={() => void downloadStandalone()}>
            {t("analysis.standaloneDownload")}
          </Button>
        </DialogActions>
      </Dialog>
      <Snackbar open={notice !== null} autoHideDuration={4000} onClose={() => setNotice(null)} message={notice ?? ""} />
    </Stack>
  );
}

function SaveDialog({ open, team, initial, taken, error, onCancel, onSave }: { open: boolean; team: boolean; initial: string; taken: (name: string) => boolean; error: unknown; onCancel: () => void; onSave: (name: string) => void }) {
  const t = useT();
  const [name, setName] = useState(initial);
  useEffect(() => setName(initial), [initial, open]);
  const trimmed = name.trim();
  return (
    <Dialog open={open} onClose={onCancel} fullWidth maxWidth="xs">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (trimmed) onSave(trimmed);
        }}
      >
        <DialogTitle>{t(team ? "analysis.shareTitle" : "analysis.saveTitle")}</DialogTitle>
        <DialogContent>
          {team ? (
            <Explain sx={{ mb: 2 }} text={t("analysis.shareExplain.short")} more={t("analysis.shareExplain")} />
          ) : (
            <Typography color="text.secondary" sx={{ mb: 2 }}>
              {t("analysis.saveExplain")}
            </Typography>
          )}
          <TextField autoFocus fullWidth label={t("analysis.viewName")} value={name} onChange={(e) => setName(e.target.value)} helperText={trimmed && taken(trimmed) ? t("analysis.replaces") : " "} slotProps={{ htmlInput: { maxLength: 80 } }} />
          <ErrorAlert error={error} />
        </DialogContent>
        <DialogActions>
          <Button onClick={onCancel}>{t("common.cancel")}</Button>
          <Button type="submit" variant="contained" disabled={!trimmed}>
            {t(team ? "analysis.shareDo" : "common.save")}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
