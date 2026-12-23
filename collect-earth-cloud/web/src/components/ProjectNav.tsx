import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Collapse from "@mui/material/Collapse";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import { alpha } from "@mui/material/styles";
import Article from "@mui/icons-material/ArticleOutlined";
import Assignment from "@mui/icons-material/AssignmentOutlined";
import Checklist from "@mui/icons-material/Checklist";
import ExpandMore from "@mui/icons-material/ExpandMore";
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
import PivotTableChart from "@mui/icons-material/PivotTableChart";
import Download from "@mui/icons-material/Download";
import Upload from "@mui/icons-material/Upload";
import Tune from "@mui/icons-material/Tune";
import CheckCircle from "@mui/icons-material/CheckCircle";
import { useId, useState, type ReactElement, type ReactNode } from "react";
import { useLocalMode } from "../appContext";
import { STEP_PLACE } from "../checklist";
import { dataViews, setupSectionOf, setupSections } from "../localMode";
import { stepsOf, useSetupOverview } from "../project/OverviewTab";
import { useT, type MessageKey } from "../i18n";
import { linkProps, pathFor, viewOf, type ProjectTab, type ProjectView } from "../router";
import { getNavFolded, storeNavFolded } from "../storage";

/** The sections of a project, grouped as a coordinator works through them; Setup and Data are shown as their own sections. */
const GROUPS: { label: MessageKey; tabs: ProjectTab[] }[] = [
  { label: "nav.group.project", tabs: ["setup"] },
  { label: "nav.group.team", tabs: ["people", "training"] },
  { label: "nav.group.monitor", tabs: ["progress", "map", "quality", "activity"] },
  { label: "tab.data", tabs: ["data"] },
];

const ICONS: Record<Exclude<ProjectTab, "setup" | "data">, ReactElement> = {
  progress: <Insights />,
  map: <Map />,
  quality: <FactCheck />,
  activity: <History />,
  people: <Groups />,
  training: <School />,
};

const DATA_ICONS: Record<ProjectView<"data">, ReactElement> = {
  analysis: <PivotTableChart />,
  reports: <Article />,
  export: <Download />,
  import: <Upload />,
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

/** A group of the menu, folded and opened by its title; `current`: the open page is one of its lines. */
function NavGroup({ label, current, children }: { label: MessageKey; current: boolean; children: ReactNode }) {
  const t = useT();
  const id = useId();
  const [open, setOpen] = useState(() => !getNavFolded().includes(label));
  const toggle = () => {
    const others = getNavFolded().filter((x) => x !== label);
    storeNavFolded(open ? [...others, label] : others);
    setOpen(!open);
  };
  return (
    <Box sx={{ mb: 1.5 }}>
      <ButtonBase
        id={`${id}-title`}
        onClick={toggle}
        aria-expanded={open}
        aria-controls={`${id}-lines`}
        sx={{
          width: "100%",
          justifyContent: "space-between",
          textAlign: "left",
          borderRadius: 2,
          px: 1.5,
          lineHeight: 2.5,
          fontFamily: "inherit",
          fontSize: "0.75rem",
          fontWeight: 600,
          letterSpacing: "0.04em",
          textTransform: "uppercase",
          // Folded over the open page, the title says where one is
          color: current && !open ? "primary.dark" : "text.secondary",
          "&:hover, &.Mui-focusVisible": { bgcolor: "action.hover" },
        }}
      >
        {t(label)}
        <ExpandMore aria-hidden sx={{ fontSize: 18, transition: "transform 150ms", transform: open ? "rotate(180deg)" : "none" }} />
      </ButtonBase>
      <Collapse in={open} id={`${id}-lines`}>
        <List dense disablePadding aria-labelledby={`${id}-title`}>
          {children}
        </List>
      </Collapse>
    </Box>
  );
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
        <NavGroup key={group.label} label={group.label} current={group.tabs.includes(tab)}>
          {group.tabs.map((id) =>
            id === "data" ? (
              dataViews(local).map((v) => (
                <NavItem key={v} path={pathFor({ name: "project", projectId, tab: id, view: v })} icon={DATA_ICONS[v]} label={t(`view.data.${v}`)} selected={id === tab && v === viewOf("data", view)} />
              ))
            ) : id !== "setup" ? (
              <NavItem key={id} path={pathFor({ name: "project", projectId, tab: id })} icon={ICONS[id]} label={t(labels[id])} selected={id === tab} />
            ) : local ? (
              <SetupSections key={id} projectId={projectId} current={section} local />
            ) : (
              <CloudSetupSections key={id} projectId={projectId} current={section} />
            ),
          )}
        </NavGroup>
      ))}
    </Box>
  );
}
