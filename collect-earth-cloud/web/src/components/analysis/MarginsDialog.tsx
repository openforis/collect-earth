import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import LinearProgress from "@mui/material/LinearProgress";
import MenuItem from "@mui/material/MenuItem";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Download from "@mui/icons-material/Download";
import { useEffect, useState } from "react";
import { marginsOf, marginsSql, type Margins } from "../../analysisMargins";
import type { Filter } from "../../analysisQuestion";
import type { Cube } from "../../analysisView";
import { useApp } from "../../appContext";
import { csvBlob, csvText } from "../../csv";
import { formatNumber } from "../../format";
import { useT } from "../../i18n";
import { saveBlob } from "../../saveBlob";
import { ErrorAlert } from "../ErrorAlert";
import { Explain } from "../Explain";

/** A margin wider than this share of its estimate is said in amber: the figure is too uncertain to report alone. */
const WIDE = 0.5;

/**
 * The margins of error of a question's answers (analysisMargins.ts): for each answer, its plots, its share and, with
 * areas, its hectares, each with its 95% margin, among the plots the view's filters keep. A table to read and to
 * download; the question is one of the view's fields, changed here without changing the view.
 */
export function MarginsDialog({
  cube,
  fields,
  filters,
  query,
  fileName,
  onClose,
}: {
  cube: Cube;
  /** The fields offered: the view's rows and columns first */
  fields: string[];
  filters: Filter[];
  query: (sql: string) => Promise<Record<string, unknown>[]>;
  fileName: string;
  onClose: () => void;
}) {
  const t = useT();
  const { language } = useApp();
  const [field, setField] = useState(fields[0] ?? "");
  const [margins, setMargins] = useState<Margins | null>(null);
  const [error, setError] = useState<unknown>(null);
  const hasAreas = cube.columns.some((c) => c.id === "expansion_factor");
  const none = t("analysis.noAnswer");
  const filtersKey = JSON.stringify(filters);

  useEffect(() => {
    if (!field) return;
    let live = true;
    setMargins(null);
    setError(null);
    query(marginsSql(cube, field, filters)).then(
      (rows) => live && setMargins(marginsOf(rows)),
      (e: unknown) => live && setError(e),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cube, field, filtersKey, query]);

  const n = (v: number, digits = 0) => {
    const k = 10 ** digits;
    return formatNumber(Math.round(v * k) / k, language);
  };
  const pct = (v: number) => `${n(v * 100, 1)}%`;
  const download = () => {
    if (!margins) return;
    const header = [field, t("analysis.me.plots"), t("analysis.me.share"), t("analysis.me.shareMargin"), ...(hasAreas ? [t("analysis.me.area"), t("analysis.me.areaMargin")] : []), t("analysis.me.relative")];
    const rows = margins.rows.map((r) => [
      r.value ?? none,
      r.plots,
      Math.round(r.share * 100000) / 1000,
      Math.round(r.shareCi * 100000) / 1000,
      ...(hasAreas ? [Math.round(r.area * 100) / 100, Math.round(r.areaCi * 100) / 100] : []),
      r.relative === null ? null : Math.round(r.relative * 1000) / 10,
    ]);
    saveBlob(csvBlob(csvText(header, rows, language)), `${fileName}.csv`);
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>{t("analysis.me.title")}</DialogTitle>
      <DialogContent>
        <Explain sx={{ mb: 2 }} text={t("analysis.me.explain.short")} more={t(hasAreas ? "analysis.me.explain" : "analysis.me.explainNoAreas")} />
        <TextField select size="small" label={t("analysis.me.field")} value={field} onChange={(e) => setField(e.target.value)} sx={{ minWidth: 280, mb: 2 }}>
          {fields.map((f) => (
            <MenuItem key={f} value={f}>
              {f}
            </MenuItem>
          ))}
        </TextField>
        <ErrorAlert error={error} />
        {!margins && !error && <LinearProgress />}
        {margins && margins.rows.length === 0 && <Alert severity="info">{t("analysis.me.none")}</Alert>}
        {margins && margins.rows.length > 0 && (
          <>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              {t(margins.strata > 1 ? "analysis.me.basisStrata" : "analysis.me.basis", { count: n(margins.plots), strata: n(margins.strata) })}
              {margins.noArea > 0 ? ` ${t("analysis.me.noArea", { count: n(margins.noArea) })}` : ""}
            </Typography>
            <TableContainer sx={{ maxHeight: "52vh" }}>
              <Table size="small" stickyHeader>
                <TableHead>
                  <TableRow>
                    <TableCell>{field}</TableCell>
                    <TableCell align="right">{t("analysis.me.plots")}</TableCell>
                    <TableCell align="right">{t("analysis.me.share")}</TableCell>
                    {hasAreas && <TableCell align="right">{t("analysis.me.area")}</TableCell>}
                    <TableCell align="right">{t("analysis.me.relative")}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {margins.rows.map((r) => (
                    <TableRow key={r.value ?? "\u0000"} hover>
                      <TableCell>{r.value ?? none}</TableCell>
                      <TableCell align="right">{n(r.plots)}</TableCell>
                      <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                        {pct(r.share)}{" "}
                        <Box component="span" sx={{ color: "text.secondary" }}>
                          ± {n(r.shareCi * 100, 1)}
                        </Box>
                      </TableCell>
                      {hasAreas && (
                        <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                          {n(r.area)}{" "}
                          <Box component="span" sx={{ color: "text.secondary" }}>
                            ± {n(r.areaCi)}
                          </Box>
                        </TableCell>
                      )}
                      <TableCell align="right" sx={{ color: r.relative !== null && r.relative > WIDE ? "warning.dark" : undefined, fontWeight: r.relative !== null && r.relative > WIDE ? 600 : undefined }}>
                        {r.relative === null ? "–" : `± ${pct(r.relative)}`}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            {margins.rows.some((r) => r.relative !== null && r.relative > WIDE) && (
              <Typography variant="body2" color="warning.dark" sx={{ mt: 1 }}>
                {t("analysis.me.wide")}
              </Typography>
            )}
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button startIcon={<Download />} onClick={download} disabled={!margins || margins.rows.length === 0}>
          {t("analysis.me.download")}
        </Button>
        <Button onClick={onClose}>{t("common.close")}</Button>
      </DialogActions>
    </Dialog>
  );
}
