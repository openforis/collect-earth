import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import { getCsvColumns, getDistribution, type Member } from "../api";
import { ErrorAlert } from "../components/ErrorAlert";
import { Loading } from "../components/Loading";
import { useT } from "../i18n";
import { linkProps, pathFor, PROJECT_PLOTS } from "../router";
import { useLoad } from "../useLoad";
import { TakePlots } from "./TakePlots";

/** Gives one person plots nobody holds, from their row of the people list; with none left, the way to move or divide them. */
export function GivePlotsDialog({ projectId, person, onClose, onGiven }: {
  projectId: string;
  person: Pick<Member, "userId" | "username">;
  onClose: () => void;
  onGiven: (count: number) => void;
}) {
  const t = useT();
  const columns = useLoad(["project", projectId, "getCsvColumns", null], () => getCsvColumns(projectId, null));
  // The same answer as ProjectPlotsCard's: its "not given to anyone" follows what is given here
  const held = useLoad(["project", projectId, "getDistribution", null], () => getDistribution(projectId, null));
  const error = columns.error ?? held.error;
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="give-plots-title">
      <DialogTitle id="give-plots-title" sx={{ wordBreak: "break-word" }}>{t("people.givePlotsTo", { name: person.username })}</DialogTitle>
      <DialogContent>
        {error ? (
          <ErrorAlert error={error} onRetry={() => (columns.reload(), held.reload())} />
        ) : !columns.data || !held.data ? (
          <Loading />
        ) : (
          <>
            {held.data.unassigned === 0 && (
              <Alert
                severity="info"
                sx={{ mb: 2 }}
                action={
                  <Button color="inherit" size="small" {...linkProps(pathFor({ name: "plotFile", projectId, fileId: PROJECT_PLOTS }))}>
                    {t("projectPlots.open")}
                  </Button>
                }
              >
                {t("people.givePlotsNone", { name: person.username })}
              </Alert>
            )}
            {/* Kept after the last plots are given: it says how many were */}
            <TakePlots
              projectId={projectId}
              columns={columns.data}
              person={person}
              disabled={held.data.unassigned === 0}
              onTaken={(result) => {
                held.setData(result);
                onGiven(result.taken);
              }}
            />
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("common.close")}</Button>
      </DialogActions>
    </Dialog>
  );
}
