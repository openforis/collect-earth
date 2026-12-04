import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import LinearProgress from "@mui/material/LinearProgress";
import Typography from "@mui/material/Typography";
import { useRef, useState } from "react";
import { getRoundInfo, gridColumns, type GridColumns } from "../api";
import { useApp } from "../appContext";
import { csvText } from "../backupImportView";
import { ErrorAlert } from "../components/ErrorAlert";
import { formatNumber } from "../format";
import { useT } from "../i18n";
import { fillPlotFile, plotsToFill } from "./fillColumns";

/** Plot files about to be uploaded that have columns to fill, and the answer the upload waits for: the files to send. */
export interface FillQuestion {
  files: { file: File; text: string }[];
  columns: string[];
  plots: number;
  keyCount: number;
  answer: (files: Map<File, File>) => void;
}

/** A file's answered batches and, once filled, its new text. */
type Kept = { done: Map<number, GridColumns>; filled?: string };

/** The files with something to fill and what (null: none), read as the upload will send them. */
export async function fillQuestionOf(projectId: string, files: File[]): Promise<Omit<FillQuestion, "answer"> | null> {
  const round = await getRoundInfo(projectId);
  // As the server's fileKeyCount (src/rounds.ts): the round the server added to the survey is not in the file.
  const keyCount = round ? Math.max(1, Math.max(1, round.keyCount) - (round.state === "added" ? 1 : 0)) : 1;
  const found = [];
  const columns = new Set<string>();
  let plots = 0;
  for (const file of files) {
    const text = csvText(new Uint8Array(await file.arrayBuffer()));
    const fill = plotsToFill(text, keyCount);
    if (!fill) continue;
    found.push({ file, text });
    fill.columns.forEach((c) => columns.add(c));
    plots += fill.plots;
  }
  return found.length > 0 ? { files: found, columns: [...columns], plots, keyCount } : null;
}

/**
 * The question before an upload: fill the columns from Earth Engine, or upload as it is. While filling, the count and
 * Cancel; on failure (or once cancelled), try again (only the batches still missing) or upload without the columns.
 */
export function FillColumnsDialog({ projectId, question }: { projectId: string; question: FillQuestion | null }) {
  const t = useT();
  const { language } = useApp();
  const [phase, setPhase] = useState<"ask" | "filling" | "failed">("ask");
  const [progress, setProgress] = useState<number[]>([]);
  const [error, setError] = useState<unknown>(null);
  const stop = useRef<AbortController | null>(null);
  // Kept across "Try again"
  const kept = useRef(new Map<File, Kept>());

  const finish = (files: Map<File, File>) => {
    kept.current.clear();
    setPhase("ask");
    setProgress([]);
    setError(null);
    question?.answer(files);
  };

  const fill = async () => {
    if (!question) return;
    const controller = new AbortController();
    stop.current = controller;
    setPhase("filling");
    setError(null);
    try {
      for (const [n, { file, text }] of question.files.entries()) {
        const mine: Kept = kept.current.get(file) ?? { done: new Map() };
        kept.current.set(file, mine);
        if (mine.filled !== undefined) continue;
        mine.filled = await fillPlotFile(text, (points, columns) => gridColumns(projectId, points, columns), {
          keyCount: question.keyCount,
          done: mine.done,
          signal: controller.signal,
          onProgress: (plotsDone) =>
            setProgress((p) => {
              const next = [...p];
              next[n] = plotsDone;
              return next;
            }),
        });
      }
      finish(new Map(question.files.map(({ file }) => [file, new File([kept.current.get(file)!.filled!], file.name, { type: "text/csv" })])));
    } catch (err) {
      setError(controller.signal.aborted ? null : err);
      setPhase("failed");
    }
  };

  const done = progress.reduce((sum, n) => sum + (n ?? 0), 0);
  return (
    // Closed with Escape: uploaded as it is, as before the question existed; not while filling (Cancel stops that).
    <Dialog open={question !== null} onClose={() => phase !== "filling" && finish(new Map())} aria-labelledby="fill-columns-title">
      {question && (
        <>
          <DialogTitle id="fill-columns-title">{t("grid.fillTitle")}</DialogTitle>
          <DialogContent>
            <DialogContentText>
              {t("grid.fillText", { count: formatNumber(question.plots, language), columns: question.columns.join(", ") })}
            </DialogContentText>
            <Alert severity="info" sx={{ my: 2 }}>
              {t("grid.fillNotice")}
            </Alert>
            {phase === "filling" && (
              <div role="status">
                <Typography variant="body2" sx={{ mb: 0.5 }}>
                  {t("grid.filling", { done: formatNumber(done, language), total: formatNumber(question.plots, language) })}
                </Typography>
                <LinearProgress variant="determinate" value={(done / question.plots) * 100} aria-hidden />
              </div>
            )}
            {phase === "failed" && (error ? <ErrorAlert error={error} /> : <Alert severity="warning">{t("grid.fillStopped")}</Alert>)}
          </DialogContent>
          <DialogActions>
            {phase === "filling" ? (
              <Button onClick={() => stop.current?.abort()} autoFocus>
                {t("common.cancel")}
              </Button>
            ) : (
              <>
                <Button onClick={() => finish(new Map())} autoFocus>
                  {t(phase === "ask" ? "grid.uploadAsIs" : "grid.uploadWithout")}
                </Button>
                <Button variant="contained" onClick={fill}>
                  {t(phase === "ask" ? "grid.fill" : "common.retry")}
                </Button>
              </>
            )}
          </DialogActions>
        </>
      )}
    </Dialog>
  );
}
