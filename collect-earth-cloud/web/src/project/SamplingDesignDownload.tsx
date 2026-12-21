import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Download from "@mui/icons-material/Download";
import { useState } from "react";
import { downloadSamplingDesign } from "../api";
import { ErrorAlert } from "../components/ErrorAlert";
import { useT } from "../i18n";
import { saveBlob } from "../saveBlob";

/**
 * "Download the sampling design (CSV)": every plot of the project's plot files in one file (Setup › Plots, beside the
 * map, and in the map's window). A file whose columns differ from the others' is not in it, and is named.
 */
export function SamplingDesignDownload({ projectId, variant = "outlined" }: { projectId: string; variant?: "outlined" | "text" }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [leftOut, setLeftOut] = useState<string[]>([]);
  const download = async () => {
    setBusy(true);
    setError(null);
    setLeftOut([]);
    try {
      const answer = await downloadSamplingDesign(projectId);
      saveBlob(answer.blob, answer.filename);
      setLeftOut(answer.leftOut);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack spacing={1} sx={{ alignItems: "flex-start" }}>
      <Button variant={variant} startIcon={<Download />} onClick={download} disabled={busy} data-testid="sampling-design-download">
        {t("plots.downloadDesign")}
      </Button>
      {leftOut.length > 0 && <Alert severity="warning">{t("plots.downloadDesignLeftOut", { files: leftOut.join(", ") })}</Alert>}
      {error !== null && <ErrorAlert error={error} />}
    </Stack>
  );
}
