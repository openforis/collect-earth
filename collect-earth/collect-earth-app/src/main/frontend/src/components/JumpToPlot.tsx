import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import TextField from "@mui/material/TextField";
import TravelExploreIcon from "@mui/icons-material/TravelExplore";
import { useState, type FormEvent } from "react";
import type { MapController } from "../controller";
import { ApiError } from "../apiClient";
import { useT } from "../i18n";

/**
 * "Jump to plot": any plot of the project, by its id, opened to show and practise on (a mapathon discussing a plot a
 * collector assessed, or is assessing), in a form that stores and sends nothing. The person given the plot assesses it
 * for real from their own list.
 */
export function JumpToPlot({ controller }: { controller: MapController }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [id, setId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => { setOpen(false); setError(null); };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!id.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await controller.openPractice(id);
      close();
    } catch (err) {
      setError(err instanceof ApiError && err.message ? err.message : t("jump.failed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button variant="outlined" fullWidth startIcon={<TravelExploreIcon />} onClick={() => setOpen(true)} data-testid="jump-to-plot">
        {t("jump.button")}
      </Button>
      <Dialog open={open} onClose={close} maxWidth="xs" fullWidth aria-labelledby="jump-title">
        <form onSubmit={(e) => void submit(e)}>
          <DialogTitle id="jump-title">{t("jump.title")}</DialogTitle>
          <DialogContent>
            <DialogContentText sx={{ mb: 2 }}>{t("jump.text")}</DialogContentText>
            <TextField autoFocus fullWidth size="small" label={t("jump.id")} value={id} onChange={(e) => setId(e.target.value)}
              slotProps={{ htmlInput: { "data-testid": "jump-id", spellCheck: false, autoComplete: "off" } }} />
            {error && <Alert severity="warning" sx={{ mt: 2 }} data-testid="jump-error">{error}</Alert>}
          </DialogContent>
          <DialogActions>
            <Button onClick={close}>{t("jump.cancel")}</Button>
            <Button type="submit" variant="contained" disabled={busy || !id.trim()} data-testid="jump-open">{t("jump.open")}</Button>
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
}
