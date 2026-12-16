import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import CallSplit from "@mui/icons-material/CallSplit";
import { getDistribution, listCsvFiles } from "../api";
import { useApp } from "../appContext";
import { ErrorAlert } from "../components/ErrorAlert";
import { formatNumber } from "../format";
import { useT } from "../i18n";
import { linkProps, pathFor, PROJECT_PLOTS } from "../router";
import { useLoad } from "../useLoad";

/** The project's plots as one set, on the People page: how many, whether some are nobody's, and the way to divide them. */
export function ProjectPlotsCard({ projectId }: { projectId: string }) {
  const t = useT();
  const { language } = useApp();
  const files = useLoad(["project", projectId, "listCsvFiles"], () => listCsvFiles(projectId));
  const held = useLoad(["project", projectId, "getDistribution", null], () => getDistribution(projectId, null));
  if (files.error) return <ErrorAlert error={files.error} onRetry={files.reload} />;
  // Nothing to divide before the project has a sampling design (Setup › Plots)
  if (!files.data || files.data.length === 0) return null;
  // The files that break the rules of one set of plots (a project from before them)
  const broken = files.data.filter((f) => f.columnsDiffer || f.sharedPlots > 0);
  const total = files.data.reduce((sum, f) => sum + f.plotCount, 0);
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }} component="section" aria-labelledby="project-plots-title" data-testid="project-plots">
      <Typography variant="h2" id="project-plots-title" gutterBottom>
        {t("projectPlots.title")}
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 2 }}>
        {t(files.data.length === 1 ? "projectPlots.summaryOneFile" : "projectPlots.summary", { count: formatNumber(total, language), files: formatNumber(files.data.length, language) })}
      </Typography>
      {broken.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {t("projectPlots.notOneSet", { files: broken.map((f) => f.filename).join(", ") })}
        </Alert>
      )}
      {/* The sampling design changed after its plots were given out: the new plots are nobody's until they are given out */}
      {held.data && held.data.unassigned > 0 && held.data.people.some((p) => p.plots > 0) && (
        <Alert severity="warning" role="alert" sx={{ mb: 2 }}>
          {t("projectPlots.notGiven", { count: formatNumber(held.data.unassigned, language) })}
        </Alert>
      )}
      <Button variant="contained" startIcon={<CallSplit />} {...linkProps(pathFor({ name: "plotFile", projectId, fileId: PROJECT_PLOTS }))}>
        {t("projectPlots.open")}
      </Button>
    </Paper>
  );
}
