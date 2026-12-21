import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import LinearProgress from "@mui/material/LinearProgress";
import Radio from "@mui/material/Radio";
import RadioGroup from "@mui/material/RadioGroup";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { errorText } from "../../appBar";
import { useT } from "../../i18n";
import { serverText, type Texts } from "../../serverTexts";
import { formatText } from "../../settings";
import { choosePlotFile, listPlotFiles, type ProjectPlotFile } from "../../toolsApi";

interface Props { open: boolean; texts: Texts | null; onClose: () => void }

/**
 * Project > Switch plot file: the plot files the project file brought (a grid at several spacings, a training set...),
 * the one in use marked, and the switch to another in one click. The plot list and Google Earth Web follow by themselves
 * (the plots map reads the plot file's version); the answers saved stay as they are.
 */
export function PlotFilesDialog({ open, texts, onClose }: Props) {
  const t = useT();
  const s = (key: string) => serverText(texts, key);
  const [files, setFiles] = useState<ProjectPlotFile[] | null>(null);
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setFiles(null); setError(null); setDone(null); setBusy(false);
    listPlotFiles(controller.signal).then((answer) => {
      setFiles(answer.files);
      setChosen(answer.files.find((f) => f.current)?.path ?? "");
    }, (e) => { if (!controller.signal.aborted) setError(errorText(e, t("appBar.unreachable"))); });
    return () => controller.abort();
  }, [open, t]);

  const current = files?.find((f) => f.current)?.path ?? "";
  const use = () => {
    setBusy(true);
    setError(null);
    choosePlotFile(chosen).then(() => {
      const name = files?.find((f) => f.path === chosen)?.name ?? chosen;
      setFiles((list) => list?.map((f) => ({ ...f, current: f.path === chosen })) ?? null);
      setDone(formatText(s("PlotFiles.done"), name));
      setBusy(false);
    }, (e) => { setError(errorText(e, t("appBar.unreachable"))); setBusy(false); });
  };
  // the only one, or none: nothing to switch to
  const others = (files ?? []).filter((f) => !f.current).length;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth aria-labelledby="plot-files-title" data-testid="plot-files-dialog">
      <DialogTitle id="plot-files-title">{s("PlotFiles.title")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">{s("PlotFiles.intro")}</Typography>
          {files === null && !error && <LinearProgress />}
          {files !== null && others === 0 && <Alert severity="info">{s("PlotFiles.none")}</Alert>}
          {files !== null && files.length > 0 && (
            <RadioGroup value={chosen} onChange={(e) => { setChosen(e.target.value); setDone(null); }} aria-labelledby="plot-files-title">
              {files.map((f) => (
                <FormControlLabel key={f.path} value={f.path} control={<Radio />} data-testid="plot-file"
                  label={(
                    <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", py: 0.5 }}>
                      <Typography sx={{ wordBreak: "break-all" }}>{f.name}</Typography>
                      <Typography variant="body2" color="text.secondary">{formatText(s("PlotFiles.rows"), f.rows)}</Typography>
                      {f.current && <Chip size="small" color="primary" label={s("PlotFiles.current")} />}
                    </Stack>
                  )} />
              ))}
            </RadioGroup>
          )}
          {error && <Alert severity="error" sx={{ whiteSpace: "pre-line" }} data-testid="plot-files-error">{error}</Alert>}
          {done && <Alert severity="success" data-testid="plot-files-done">{done}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{s("SettingsPage.close")}</Button>
        <Button variant="contained" onClick={use} disabled={busy || !chosen || chosen === current} data-testid="plot-files-use">{s("PlotFiles.use")}</Button>
      </DialogActions>
    </Dialog>
  );
}
