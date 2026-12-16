import Alert from "@mui/material/Alert";
import { CeoShapes } from "../project/CeoShapes";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Link from "@mui/material/Link";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Tab from "@mui/material/Tab";
import { SurveyGuideButton } from "../project/SurveyGuideCard";
import Tabs from "@mui/material/Tabs";
import Typography from "@mui/material/Typography";
import ChevronLeft from "@mui/icons-material/ChevronLeft";
import Forest from "@mui/icons-material/Forest";
import { lazy, Suspense, useEffect, useMemo, useRef } from "react";
import { SurveyReviewNotice } from "../project/SurveyReviewNotice";
import { ApiError, getProject, type ProjectStatus, type Role } from "../api";
import { useApp, useLocalMode } from "../appContext";
import { AppShell } from "../components/AppShell";
import { EmptyState } from "../components/EmptyState";
import { ErrorAlert } from "../components/ErrorAlert";
import { Explain, MoreInfo } from "../components/Explain";
import { Loading } from "../components/Loading";
import { SettingsSearchBox } from "../components/SettingsSearchBox";
import type { SearchContext } from "../settingsSearch";
import { ProjectNav } from "../components/ProjectNav";
import { RoleChip } from "../components/Roles";
import { useT } from "../i18n";
import { AttentionBell } from "../components/AttentionBell";
import { projectTabs, setupSectionOf } from "../localMode";
import { linkProps, navigate, pathFor, viewOf, type ProjectTab } from "../router";
import { useLoad } from "../useLoad";

// Each tab is loaded when first opened (the map and the charts are most of the code).
const TrainingFigures = lazy(() => import("../components/TrainingFigures").then((m) => ({ default: m.TrainingFigures })));

const TrainingTab = lazy(() => import("../project/TrainingTab").then((m) => ({ default: m.TrainingTab })));
const ActivityTab = lazy(() => import("../project/ActivityTab").then((m) => ({ default: m.ActivityTab })));
const DataTab = lazy(() => import("../project/DataTab").then((m) => ({ default: m.DataTab })));
const MapTab = lazy(() => import("../project/MapTab").then((m) => ({ default: m.MapTab })));
const PeopleTab = lazy(() => import("../project/PeopleTab").then((m) => ({ default: m.PeopleTab })));
const PersonPage = lazy(() => import("./PersonPage").then((m) => ({ default: m.PersonPage })));
const PlotFilePage = lazy(() => import("../project/PlotFilePage").then((m) => ({ default: m.PlotFilePage })));
const PlotPage = lazy(() => import("./PlotPage").then((m) => ({ default: m.PlotPage })));
const SetupTab = lazy(() => import("../project/SetupTab").then((m) => ({ default: m.SetupTab })));
const ProgressTab = lazy(() => import("../project/ProgressTab").then((m) => ({ default: m.ProgressTab })));
const QualityAnswers = lazy(() => import("../project/QualityAnswers").then((m) => ({ default: m.QualityAnswers })));
const QualityFlags = lazy(() => import("../project/QualityFlags").then((m) => ({ default: m.QualityFlags })));
const QualitySurvey = lazy(() => import("../project/QualitySurvey").then((m) => ({ default: m.QualitySurvey })));
const QualityReference = lazy(() => import("../project/QualityReference").then((m) => ({ default: m.QualityReference })));
const QualityTab = lazy(() => import("../project/QualityTab").then((m) => ({ default: m.QualityTab })));
const ReviewQueue = lazy(() => import("../project/ReviewQueue").then((m) => ({ default: m.ReviewQueue })));

const TAB_LABELS = {
  progress: "tab.progress",
  map: "tab.map",
  people: "tab.people",
  quality: "tab.quality",
  training: "tab.training",
  data: "tab.data",
  activity: "tab.activity",
  setup: "tab.setup",
} as const;

/** The tabs a reviewer has. */
const REVIEWER_TABS = ["training", "progress", "map", "quality"] as const satisfies readonly ProjectTab[];

/**
 * The project's name, under a link back to the projects and the person's role (neither in the local mode, which has one
 * project and no roles), with the settings search beside it (coordinators and reviewers), and the bell (coordinators).
 */
function Header({ projectId, name, role, bell = false }: { projectId: string; name: string; role: Role; bell?: boolean }) {
  const t = useT();
  const local = useLocalMode();
  const ai = useApp().info.aiAvailable;
  const searchContext = useMemo<SearchContext>(() => ({ role: role === "reviewer" ? "reviewer" : "admin", local, ai }), [role, local, ai]);
  return (
    // The bell and the settings search stay on the name's line, however long it is; without the sidebar's room, they go under a long one.
    <Box sx={{ mb: 2, display: "flex", gap: 2, flexWrap: { xs: "wrap", md: "nowrap" }, alignItems: "flex-end", justifyContent: "space-between" }}>
      <Box sx={{ minWidth: 0 }}>
        {!local && (
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap", mb: 0.5 }}>
            <Link {...linkProps("/")} variant="body2" color="text.secondary" underline="hover" sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}>
              <ChevronLeft fontSize="small" aria-hidden />
              {t("nav.projects")}
            </Link>
            <RoleChip role={role} />
          </Box>
        )}
        <Typography
          variant="h1"
          title={name}
          // On a phone a long name takes at most two lines, a little smaller.
          sx={{
            wordBreak: "break-word",
            minWidth: 0,
            fontSize: { xs: "1.5rem", sm: undefined },
            display: { xs: "-webkit-box", sm: "block" },
            WebkitLineClamp: { xs: 2, sm: "unset" },
            WebkitBoxOrient: "vertical",
            overflow: { xs: "hidden", sm: "visible" },
          }}
        >
          {name}
        </Typography>
      </Box>
      {/* On a phone the bell and the settings search share a row of their own, all its width. */}
      <Box sx={{ display: "flex", gap: 1, alignItems: "center", flex: { xs: "1 1 100%", sm: "0 0 auto" }, "& > .search": { flex: { xs: "1 1 0", sm: "0 1 auto" }, minWidth: 0 } }}>
        {bell && <AttentionBell projectId={projectId} />}
        {(role === "admin" || role === "reviewer") && (
          <Box className="search">
            <SettingsSearchBox projectId={projectId} context={searchContext} />
          </Box>
        )}
      </Box>
    </Box>
  );
}

/** Says when the project is not active: a draft takes no records yet, a closed or archived one is read-only. */
function StatusNote({ status }: { status: ProjectStatus }) {
  const t = useT();
  if (status === "active") return null;
  return (
    <Alert severity={status === "draft" ? "info" : "warning"} sx={{ mb: 2 }}>
      <strong>{t(`project.status.${status}`)}</strong> · {t(status === "draft" ? "status.note.draft" : "status.note.closed")}
    </Alert>
  );
}

/**
 * fileId: one plot file's page, shown in Setup's Plots section; personId: one person's page, under
 * the People tab; plot: one plot's page, under the Quality tab.
 */
export function ProjectPage({
  projectId,
  tab,
  fileId,
  personId,
  plot,
  trainingSetId,
  view,
}: {
  projectId: string;
  tab: ProjectTab;
  /** A view of a tab split into views (router.ts, PROJECT_VIEWS) */
  view?: string;
  fileId?: string;
  personId?: string;
  plot?: string;
  /** One training set, under the Training tab (coordinators). */
  trainingSetId?: string;
}) {
  const t = useT();
  // The local mode (one person, on their own computer): no People, Plot files, Setup or project
  // file tabs, no bell (its cards are about other people) and no plot files' pages.
  const local = useLocalMode();
  const project = useLoad(["project", projectId, "getProject"], () => getProject(projectId));
  const tabsRef = useRef<HTMLDivElement>(null);
  const loaded = project.data !== null && project.data !== undefined;
  // The selected tab in sight: a scrollable row of tabs shows only its first ones on a phone,
  // and MUI does not scroll to a tab selected before the row had its width.
  useEffect(() => {
    const row = tabsRef.current;
    const selected = row?.querySelector<HTMLElement>(`#tab-${tab}`);
    const scroller = selected?.closest<HTMLElement>(".MuiTabs-scroller");
    if (!selected || !scroller) return;
    const tabBox = selected.getBoundingClientRect();
    const box = scroller.getBoundingClientRect();
    if (tabBox.left < box.left || tabBox.right > box.right) {
      scroller.scrollLeft += tabBox.left - box.left - (box.width - tabBox.width) / 2;
    }
  }, [tab, loaded]);

  if (project.loading && !project.data) {
    return (
      <AppShell>
        <Loading />
      </AppShell>
    );
  }
  if (project.error || !project.data) {
    const missing = project.error instanceof ApiError && (project.error.status === 404 || project.error.status === 403);
    return (
      <AppShell>
        {missing ? (
          <Paper variant="outlined">
            <EmptyState
              heading
              title={t("project.notFound")}
              action={
                <Button variant="contained" {...linkProps("/")}>
                  {t("notFound.home")}
                </Button>
              }
            />
          </Paper>
        ) : (
          <ErrorAlert error={project.error} onRetry={project.reload} />
        )}
      </AppShell>
    );
  }

  const info = project.data;
  const go = (next: ProjectTab, nextView?: string) => navigate(pathFor({ name: "project", projectId, tab: next, view: nextView }));
  // A reviewer follows the progress (without the cards that name people), the map (without who
  // holds each plot) and the answers per person (the Quality tab's Answers section); the other
  // tabs are the coordinators'.
  if (info.role === "reviewer" && (REVIEWER_TABS as readonly ProjectTab[]).includes(tab)) {
    return (
      // The same frame as a coordinator's (the side menu, with a reviewer's sections): a reviewer who becomes a
      // coordinator, or works beside one, finds the same page
      <AppShell wide>
       <Box sx={{ display: "flex", gap: 4 }}>
        <ProjectNav projectId={projectId} tab={tab} view={undefined} tabs={REVIEWER_TABS} labels={TAB_LABELS} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
        <Header projectId={projectId} name={info.name} role={info.role} />
        <StatusNote status={info.status} />
        <Box sx={{ mb: 3, display: "flex", gap: 1, flexWrap: "wrap" }}>
          <Button variant="outlined" {...linkProps(pathFor({ name: "myWork", projectId }))}>
            {t("myWork.link")}
          </Button>
          <Button variant="outlined" {...linkProps(pathFor({ name: "myQuality", projectId }))}>
            {t("myQuality.link")}
          </Button>
          <Button variant="outlined" {...linkProps(pathFor({ name: "analysis", projectId }))}>
            {t("analysis.title")}
          </Button>
          <SurveyGuideButton projectId={projectId} />
        </Box>
        <Tabs value={tab} onChange={(_, value: ProjectTab) => go(value)} variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile aria-label={t("project.sections")} sx={{ mb: 3, borderBottom: 1, borderColor: "divider", display: { md: "none" } }}>
          {REVIEWER_TABS.map((id) => (
            <Tab key={id} value={id} label={t(TAB_LABELS[id])} id={`tab-${id}`} aria-controls={`panel-${id}`} onClick={plot && id === tab ? () => go(id) : undefined} />
          ))}
        </Tabs>
        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
          {tab === "progress" ? (
            <Stack spacing={2}>
              {/* A reviewer's own part is the review queue: one click from where they land */}
              <Alert severity="info" action={<Button onClick={() => go("quality")}>{t("progress.goQueue")}</Button>}>
                {t("roles.reviewerProgress")}
              </Alert>
              <ProgressTab projectId={projectId} onGo={go} />
            </Stack>
          ) : tab === "map" ? (
            <Stack spacing={2}>
              <Explain text={t("roles.reviewerMap")} />
              <MapTab projectId={projectId} coordinator={false} />
            </Stack>
          ) : tab === "training" ? (
            <TrainingFigures projectId={projectId} />
          ) : plot ? (
            <PlotPage key={plot} projectId={projectId} plot={plot} canOpenFiles={false} />
          ) : (
            <Stack spacing={2}>
              <Explain text={t("quality.reviewerNote.short")} more={t("quality.reviewerNote")} />
              <ReviewQueue projectId={projectId} canBulk={false} />
              <QualityFlags projectId={projectId} canEdit={false} />
              <QualityAnswers projectId={projectId} teamOnly />
              <QualitySurvey projectId={projectId} />
              <QualityReference projectId={projectId} canEdit={false} />
            </Stack>
          )}
        </div>
        </Box>
       </Box>
      </AppShell>
    );
  }
  if (info.role !== "admin") {
    return (
      <AppShell>
        <StatusNote status={info.status} />
        <Paper variant="outlined">
          <EmptyState heading icon={<Forest color="primary" />} title={info.name} action={<RoleChip role={info.role} />}>
            <span style={{ display: "block", marginBottom: 12 }}>
              {t("member.text.short", { role: t(`role.${info.role}`) })}
              <MoreInfo text={t("member.text", { role: t(`role.${info.role}`) })} />
            </span>
            <span style={{ display: "block" }}>{t("member.notThere")}</span>
          </EmptyState>
          <Box sx={{ pb: 4, display: "flex", gap: 1, flexWrap: "wrap", justifyContent: "center" }}>
            <Button variant="contained" {...linkProps(pathFor({ name: "myWork", projectId }))}>
              {t("myWork.link")}
            </Button>
            <Button variant="outlined" {...linkProps(pathFor({ name: "myQuality", projectId }))}>
              {t("myQuality.link")}
            </Button>
            <Button variant="outlined" {...linkProps(pathFor({ name: "analysis", projectId }))}>
              {t("analysis.title")}
            </Button>
            <SurveyGuideButton projectId={projectId} />
          </Box>
        </Paper>
      </AppShell>
    );
  }

  const content = {
    progress: <ProgressTab projectId={projectId} onGo={go} />,
    setup: <SetupTab projectId={projectId} name={info.name} status={info.status} section={setupSectionOf(view, local)} fileId={fileId} onGo={go} />,
    people: personId ? <PersonPage key={personId} projectId={projectId} userId={personId} onGo={go} /> : fileId ? <PlotFilePage key={fileId} projectId={projectId} fileId={null} onGo={go} /> : <PeopleTab projectId={projectId} view={viewOf("people", view)} />,
    map: <MapTab projectId={projectId} coordinator={!local} />,
    data: <DataTab projectId={projectId} view={viewOf("data", view)} />,
    quality: plot ? <PlotPage key={plot} projectId={projectId} plot={plot} canOpenFiles={!local} /> : <QualityTab projectId={projectId} view={viewOf("quality", view)} />,
    training: <TrainingTab key={trainingSetId ?? "list"} projectId={projectId} setId={trainingSetId} />,
    activity: <ActivityTab projectId={projectId} />,
  }[tab];

  return (
    <AppShell wide>
      {/* On a desktop the sections are a sidebar (ProjectNav); on smaller screens, the row of tabs */}
      <Box sx={{ display: "flex", gap: 4 }}>
        <ProjectNav projectId={projectId} tab={tab} view={view} tabs={projectTabs(local)} labels={TAB_LABELS} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Header projectId={projectId} name={info.name} role={info.role} bell={!local} />
          <StatusNote status={info.status} />
          {!local && <CeoShapes projectId={projectId} />}
          {/* A survey review going on in the background: kept on its way from every page, and said when it ends */}
          {!local && <SurveyReviewNotice projectId={projectId} />}
          <Tabs
            ref={tabsRef}
            value={tab}
            onChange={(_, value: ProjectTab) => go(value)}
            variant="scrollable"
            scrollButtons="auto"
            allowScrollButtonsMobile
            aria-label={t("project.sections")}
            sx={{ mb: 3, borderBottom: 1, borderColor: "divider", display: { md: "none" } }}
          >
            {projectTabs(local).map((id) => (
              <Tab
                key={id}
                value={id}
                label={t(TAB_LABELS[id])}
                id={`tab-${id}`}
                aria-controls={`panel-${id}`}
                // On a plot file's page the Plot files tab is already selected: clicking it goes back to the list.
                onClick={(fileId || personId || plot || trainingSetId) && id === tab ? () => go(id) : undefined}
              />
            ))}
          </Tabs>
          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
            <Suspense fallback={<Loading />}>{content}</Suspense>
          </div>
        </Box>
      </Box>
    </AppShell>
  );
}
