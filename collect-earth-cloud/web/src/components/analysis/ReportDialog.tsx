import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import ArrowDownward from "@mui/icons-material/ArrowDownward";
import ArrowUpward from "@mui/icons-material/ArrowUpward";
import Delete from "@mui/icons-material/Delete";
import Download from "@mui/icons-material/Download";
import Print from "@mui/icons-material/Print";
import { moveItem, reportHtml, type ReportItem } from "../../analysisReport";
import { useApp } from "../../appContext";
import { formatDay, formatNumber } from "../../format";
import { useT } from "../../i18n";
import { saveBlob } from "../../saveBlob";
import { Explain } from "../Explain";

/** The rows of a table shown in the dialog (the file has them all, up to the report's own limit). */
const PREVIEW_ROWS = 12;

/**
 * The report (analysisReport.ts): what was pinned, in its order, each with its title to change; printed or saved as PDF
 * (the browser's print, of the report alone), or downloaded as one HTML file that holds its pictures.
 */
export function ReportDialog({
  projectName,
  title,
  onTitle,
  items,
  onItems,
  onClose,
}: {
  projectName: string;
  title: string;
  onTitle: (title: string) => void;
  items: ReportItem[];
  onItems: (items: ReportItem[]) => void;
  onClose: () => void;
}) {
  const t = useT();
  const { language } = useApp();
  const html = () =>
    reportHtml(
      title.trim() || t("analysis.report.title"),
      items,
      { more: (count) => t("analysis.report.more", { count: formatNumber(count, language) }), made: t("analysis.report.made", { project: projectName, date: formatDay(Date.now(), language) }) },
      language,
    );
  const fileName = `${projectName} - ${title.trim() || t("analysis.report.title")}`.replace(/[\\/:*?"<>|]+/g, "_").slice(0, 120);
  /** Printed from a frame of its own, so the page around it is not: the browser's print offers "Save as PDF". */
  const print = () => {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
    frame.srcdoc = html();
    frame.onload = () => {
      const view = frame.contentWindow;
      if (!view) return frame.remove();
      view.addEventListener("afterprint", () => frame.remove());
      view.focus();
      view.print();
    };
    document.body.appendChild(frame);
  };
  const set = (index: number, patch: Partial<ReportItem>) => onItems(items.map((item, i) => (i === index ? ({ ...item, ...patch } as ReportItem) : item)));

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="lg">
      <DialogTitle>{t("analysis.report.title")}</DialogTitle>
      <DialogContent>
        <Explain sx={{ mb: 2 }} text={t("analysis.report.explain.short")} more={t("analysis.report.explain")} />
        <TextField fullWidth size="small" label={t("analysis.report.titleLabel")} value={title} onChange={(e) => onTitle(e.target.value)} slotProps={{ htmlInput: { maxLength: 120 } }} sx={{ mb: 2 }} />
        {items.length === 0 && <Typography color="text.secondary">{t("analysis.report.empty")}</Typography>}
        {items.map((item, index) => (
          <Paper key={item.id} variant="outlined" sx={{ p: 2, mb: 2 }}>
            <Box sx={{ display: "flex", gap: 1, alignItems: "center", mb: 1 }}>
              <TextField size="small" label={t("analysis.report.itemTitle")} value={item.title} onChange={(e) => set(index, { title: e.target.value })} slotProps={{ htmlInput: { maxLength: 160 } }} sx={{ flex: 1 }} />
              <Tooltip title={t("analysis.report.up")}>
                <span>
                  <IconButton aria-label={t("analysis.report.up")} onClick={() => onItems(moveItem(items, index, -1))} disabled={index === 0}>
                    <ArrowUpward />
                  </IconButton>
                </span>
              </Tooltip>
              <Tooltip title={t("analysis.report.down")}>
                <span>
                  <IconButton aria-label={t("analysis.report.down")} onClick={() => onItems(moveItem(items, index, 1))} disabled={index === items.length - 1}>
                    <ArrowDownward />
                  </IconButton>
                </span>
              </Tooltip>
              <Tooltip title={t("analysis.report.remove")}>
                <IconButton aria-label={t("analysis.report.remove")} onClick={() => onItems(items.filter((_, i) => i !== index))} color="error">
                  <Delete />
                </IconButton>
              </Tooltip>
            </Box>
            {item.note && (
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                {item.note}
              </Typography>
            )}
            {item.kind === "image" ? (
              <Box component="img" src={item.src} alt={item.title} sx={{ maxWidth: "100%", maxHeight: 360, display: "block", border: 1, borderColor: "divider", borderRadius: 1 }} />
            ) : (
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      {item.header.map((h, k) => (
                        <TableCell key={k}>{h}</TableCell>
                      ))}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {item.rows.slice(0, PREVIEW_ROWS).map((row, r) => (
                      <TableRow key={r}>
                        {row.map((v, k) => (
                          <TableCell key={k} align={typeof v === "number" ? "right" : "left"}>
                            {v === null ? "" : typeof v === "number" ? formatNumber(Math.round(v * 100) / 100, language) : v}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {item.rows.length + item.more > PREVIEW_ROWS && (
                  <Typography variant="caption" color="text.secondary">
                    {t("analysis.report.preview", { count: formatNumber(item.rows.length - Math.min(PREVIEW_ROWS, item.rows.length), language) })}
                  </Typography>
                )}
              </TableContainer>
            )}
          </Paper>
        ))}
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={() => onItems([])} disabled={items.length === 0} sx={{ mr: "auto" }}>
          {t("analysis.report.clear")}
        </Button>
        <Button startIcon={<Download />} onClick={() => saveBlob(new Blob([html()], { type: "text/html;charset=utf-8" }), `${fileName}.html`)} disabled={items.length === 0}>
          {t("analysis.report.download")}
        </Button>
        <Button variant="contained" startIcon={<Print />} onClick={print} disabled={items.length === 0}>
          {t("analysis.report.print")}
        </Button>
        <Button onClick={onClose}>{t("common.close")}</Button>
      </DialogActions>
    </Dialog>
  );
}
