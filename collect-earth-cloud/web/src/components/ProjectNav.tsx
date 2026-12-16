import Box from "@mui/material/Box";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import ListSubheader from "@mui/material/ListSubheader";
import { alpha } from "@mui/material/styles";
import Assignment from "@mui/icons-material/AssignmentOutlined";
import Checklist from "@mui/icons-material/Checklist";
import FactCheck from "@mui/icons-material/FactCheckOutlined";
import GridOn from "@mui/icons-material/GridOnOutlined";
import Groups from "@mui/icons-material/GroupsOutlined";
import History from "@mui/icons-material/History";
import Insights from "@mui/icons-material/Insights";
import Map from "@mui/icons-material/MapOutlined";
import Rule from "@mui/icons-material/Rule";
import Satellite from "@mui/icons-material/SatelliteAltOutlined";
import School from "@mui/icons-material/SchoolOutlined";
import Settings from "@mui/icons-material/SettingsOutlined";
import TableChart from "@mui/icons-material/TableChartOutlined";
import Tune from "@mui/icons-material/Tune";
import CheckCircle from "@mui/icons-material/CheckCircle";
import type { ReactElement } from "react";
import { useLocalMode } from "../appContext";
import { STEP_PLACE } from "../checklist";
import { setupSectionOf, setupSections } from "../localMode";
import { stepsOf, useSetupOverview } from "../project/OverviewTab";
import { useT, type MessageKey } from "../i18n";
import { linkProps, pathFor, type ProjectTab, type ProjectView } from "../router";

/** The sections of a project, grouped as a coordinator works through them; Setup is shown as its own sections. */
const GROUPS: { label: MessageKey; tabs: ProjectTab[] }[] = [
  { label: "nav.group.project", tabs: ["setup"] },
  { label: "nav.group.team", tabs: ["people", "training"] },
  { label: "nav.group.monitor", tabs: ["progress", "map", "quality", "activity"] },
  { label: "nav.group.results", tabs: ["data"] },
];

const ICONS: Record<Exclude<ProjectTab, "setup">, ReactElement> = {
  progress: <Insights />,
  map: <Map />,
  quality: <FactCheck />,
  activity: <History />,
  people: <Groups />,
  training: <School />,
  data: <TableChart />,
};

const SETUP_ICONS: Record<ProjectView<"setup">, ReactElement> = {
  overview: <Checklist />,
  survey: <Assignment />,
  plots: <GridOn />,
  layout: <Satellite />,
  quality: <Rule />,
  advanced: <Tune />,
  project: <Settings />,
};

/** Setup's sections done once their checklist steps are (the others have no step). */
function useDoneSections(projectId: string): Set<string> {
  const overview = useSetupOverview(projectId);
  const done = new Set<string>();
  if (!overview.data) return done;
  const steps = stepsOf(overview.data);
  // The ticks guide the first set-up; once every step is done they go (two ticked sections of ten read as eight not done)
  if (steps.every((s) => s.done)) return done;
  for (const section of new Set(steps.map((s) => STEP_PLACE[s.id].view).filter((v): v is string => !!v))) {
    if (steps.every((s) => STEP_PLACE[s.id].view !== section || s.done)) done.add(section);
  }
  return done;
}

/** One line of the menu. */
function NavItem({ path, icon, label, selected, done = false }: { path: string; icon: ReactElement; label: string; selected: boolean; done?: boolean }) {
  const t = useT();
  return (
    <ListItemButton
      component="a"
      {...linkProps(path)}
      selected={selected}
      aria-current={selected ? "page" : undefined}
      sx={{
        borderRadius: 2,
        px: 1.5,
        py: 0.25,
        color: "text.primary",
        "& .MuiListItemIcon-root": { minWidth: 34, color: selected ? "primary.main" : "text.secondary" },
        // the selected section in a light tint of Collect Earth's green, as a hover is; its text dark green, 4.9:1 on the tint
        "&.Mui-selected, &.Mui-selected:hover": { bgcolor: (theme) => alpha(theme.palette.primary.main, 0.09), color: "primary.dark", fontWeight: 600 },
      }}
    >
      <ListItemIcon>{icon}</ListItemIcon>
      <ListItemText primary={label} slotProps={{ primary: { sx: { fontWeight: "inherit", fontSize: "0.9rem" } } }} />
      {done && <CheckCircle color="success" sx={{ fontSize: 16 }} aria-label={t("step.done")} />}
    </ListItemButton>
  );
}

/** In the cloud: with a tick on the sections whose getting-started steps are done. */
function CloudSetupSections({ projectId, current }: { projectId: string; current: string | null }) {
  return <SetupSections projectId={projectId} current={current} local={false} done={useDoneSections(projectId)} />;
}

/** Setup's sections, each a line of the Project group; `current`: the one open, null on another tab. */
function SetupSections({ projectId, current, local, done }: { projectId: string; current: string | null; local: boolean; done?: Set<string> }) {
  const t = useT();
  return setupSections(local).map((section) => (
    <NavItem
      key={section}
      path={pathFor({ name: "project", projectId, tab: "setup", view: section })}
      icon={SETUP_ICONS[section]}
      label={t(`view.setup.${section}`)}
      selected={section === current}
      done={done?.has(section)}
    />
  ));
}

/**
 * A project's sections as a sidebar, on screens wide enough for one (ProjectPage keeps the row of tabs on smaller
 * ones). `tabs`: the sections this person has, in any order; `labels`: their names.
 */
export function ProjectNav({ projectId, tab, view, tabs, labels }: {
  projectId: string;
  tab: ProjectTab;
  view?: string;
  tabs: readonly ProjectTab[];
  labels: Record<ProjectTab, MessageKey>;
}) {
  const t = useT();
  const local = useLocalMode();
  const section = tab === "setup" ? setupSectionOf(view, local) : null;
  const groups = GROUPS.map((g) => ({ ...g, tabs: g.tabs.filter((id) => tabs.includes(id)) })).filter((g) => g.tabs.length > 0);
  return (
    <Box
      component="nav"
      aria-label={t("project.sections")}
      className="no-print"
      sx={{ display: { xs: "none", md: "block" }, width: 216, flexShrink: 0, position: "sticky", top: 72, alignSelf: "flex-start", maxHeight: "calc(100vh - 72px)", overflowY: "auto", scrollbarWidth: "thin" }}
    >
      {groups.map((group) => (
        <List
          key={group.label}
          dense
          disablePadding
          sx={{ mb: 1.5 }}
          subheader={
            <ListSubheader disableSticky sx={{ bgcolor: "transparent", lineHeight: 2.5, px: 1.5, fontSize: "0.75rem", fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase" }}>
              {t(group.label)}
            </ListSubheader>
          }
        >
          {group.tabs.map((id) =>
            id !== "setup" ? (
              <NavItem key={id} path={pathFor({ name: "project", projectId, tab: id })} icon={ICONS[id]} label={t(labels[id])} selected={id === tab} />
            ) : local ? (
              <SetupSections key={id} projectId={projectId} current={section} local />
            ) : (
              <CloudSetupSections key={id} projectId={projectId} current={section} />
            ),
          )}
        </List>
      ))}
    </Box>
  );
}
