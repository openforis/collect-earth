// The attributes filled from the plot file, tied to the plot files (docs/plans/2026-12-11-calculated-and-plot-file-attributes.md,
// stage 2): which column fills one (Collect Earth reads them by their place, not their names), what the plots have
// there, a plot file without that column or with another name in it; shown read only in the form or not; and the plot
// files' columns no attribute takes, added in their order.

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { createContext, useContext, useId, useMemo, useState } from "react";
import type { DesignQuestion, PlotFileColumnsAnswer, PlotFileColumnSummary, SurveyOperation } from "../api";
import { useApp } from "../appContext";
import { formatNumber } from "../format";
import { columnsToAdd, guessType, nameOfColumn, VALUES_SHOWN } from "./plotFileView";
import type { Words } from "./surveyDesignView";
import { useDraft, useSubmit, type AddResult } from "./surveyDialogs";

/** The plot files' columns for the attributes filled from them, as the survey card loaded them (null: not known) */
export const PlotFileColumnsContext = createContext<PlotFileColumnsAnswer | null>(null);

/** A column's values in words: their range, or the values (a few) with their plots, and the plots without one */
function SummaryWords({ w, s }: { w: Words; s: PlotFileColumnSummary }) {
  const { t } = w;
  const { language } = useApp();
  const n = (x: number) => formatNumber(x, language);
  const parts: string[] = [];
  // A column with no value at all, or one value only (Demo 2's plot files: 0 everywhere), said as such
  if (s.distinct === 0) return <>{t("survey.plotFile.allEmpty", { count: n(s.empty) })}</>;
  if (s.distinct === 1) {
    const value = s.range ? n(s.range.min) : (s.values?.[0]?.value ?? "");
    parts.push(t(s.empty > 0 ? "survey.plotFile.oneValueOfSome" : "survey.plotFile.oneValue", { value }));
  } else if (s.range) parts.push(t("survey.plotFile.range", { min: n(s.range.min), max: n(s.range.max) }));
  else if (s.values && s.values.length > 0) {
    const shown = s.values.slice(0, VALUES_SHOWN).map((v) => `${v.value} (${n(v.count)})`);
    parts.push(shown.join(", ") + (s.values.length > VALUES_SHOWN ? ` ${t("survey.plotFile.moreValues", { count: n(s.values.length - VALUES_SHOWN) })}` : ""));
  } else parts.push(t("survey.plotFile.manyValues", { count: n(s.distinct) }));
  if (s.empty > 0) parts.push(t("survey.plotFile.empty", { count: n(s.empty) }));
  return <>{parts.join(" · ")}</>;
}

/** In an attribute's panel: the column that fills it, and each plot file's column there */
export function PlotFileColumn({ w, q, editable, busy, onChange }: {
  w: Words;
  q: DesignQuestion;
  editable: boolean;
  busy: boolean;
  onChange: (ops: SurveyOperation[]) => void;
}) {
  const { t } = w;
  const answer = useContext(PlotFileColumnsContext);
  const index = answer?.attributes.findIndex((a) => a.name === q.name) ?? -1;
  const at = index >= 0 ? answer!.attributes[index]! : null;
  return (
    <Stack spacing={1}>
      {!q.key && (
        <Typography variant="body2">
          {at === null
            ? t("survey.plotFile.order")
            : at.column === null
              ? t("survey.plotFile.byServer")
              : t("survey.plotFile.column", { column: at.column + 1 })}
        </Typography>
      )}
      {at !== null && at.column !== null && answer!.files.length === 0 && <Typography variant="body2" color="text.secondary">{t("survey.plotFile.noFiles")}</Typography>}
      {at !== null && at.column !== null && answer!.files.map((f) => {
        const mine = f.attributes.find((a) => a.name === q.name);
        if (!mine) return null;
        return (
          <Box key={f.id}>
            <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
              <Box component="span" sx={{ fontWeight: 600 }}>{f.filename}</Box>
              {mine.summary ? (
                <>
                  {mine.summary.header !== null && <> · {t("survey.plotFile.header", { header: mine.summary.header })}</>} · <SummaryWords w={w} s={mine.summary} />
                </>
              ) : null}
            </Typography>
            {mine.summary === null && <Alert severity="warning" sx={{ mt: 0.5 }}>{t("survey.plotFile.missing", { columns: f.columns, column: at.column! + 1, plots: f.plots })}</Alert>}
            {mine.sameName === false && <Alert severity="info" sx={{ mt: 0.5 }}>{t("survey.plotFile.otherName", { header: mine.summary?.header ?? "", name: q.name })}</Alert>}
          </Box>
        );
      })}
      {editable && !q.key && (
        <FormControlLabel
          control={<Switch checked={q.showReadOnly === true} disabled={busy} onChange={(e) => onChange([{ op: "setShowReadOnly", id: q.id, shown: e.target.checked }])} />}
          label={t("survey.plotFile.showReadOnly")}
        />
      )}
      {/* A line of the form's header: Collect Earth shows it only for a value that is not a field of the form */}
      {(editable || q.inHeader) && (
        <FormControlLabel
          control={<Switch checked={q.inHeader === true} disabled={busy || !editable || q.showReadOnly === true} onChange={(e) => onChange([{ op: "setInHeader", id: q.id, shown: e.target.checked }])} />}
          label={t("survey.plotFile.inHeader")}
        />
      )}
    </Stack>
  );
}

/**
 * The plot files' columns no attribute takes, added as attributes filled from the plot file: in their order only (each
 * takes the next column), named and typed from their header and values, a choice with a new list of the column's values
 */
export function AddPlotFileDialog({ w, onClose, onAdd }: { w: Words; onClose: () => void; onAdd: (ops: SurveyOperation[]) => Promise<AddResult> }) {
  const { t, language } = w;
  const titleId = useId();
  const answer = useContext(PlotFileColumnsContext);
  const offered = answer ? columnsToAdd(answer) : null;
  const taken = useMemo(() => new Set([...w.questions.keys(), ...w.design.lists.map((l) => l.name)]), [w.questions, w.design.lists]);
  const [count, setCount] = useState(offered ? 1 : 0);
  const rows = useMemo(() => {
    const names = new Set(taken);
    return (offered?.columns ?? []).map((c) => {
      const name = nameOfColumn(c, names);
      names.add(name);
      const guess = guessType(c);
      return { column: c, name, label: c.header ?? t("survey.plotFile.columnLabel", { column: c.column + 1 }), guess };
    });
  }, [offered, taken, t]);
  const [types, setTypes] = useState<Record<number, "integer" | "decimal" | "choice" | "text">>({});
  const submit = useSubmit(onClose);
  useDraft(false);
  const typeOf = (i: number) => types[i] ?? rows[i]!.guess.type;
  const ops = (): SurveyOperation[] => {
    const out: SurveyOperation[] = [];
    const lists = new Set(w.design.lists.map((l) => l.name));
    rows.slice(0, count).forEach((r, i) => {
      const type = typeOf(i);
      let list: string | undefined;
      if (type === "choice") {
        list = r.name;
        for (let k = 2; lists.has(list); k++) list = `${r.name}_${k}`;
        lists.add(list);
        out.push({ op: "addList", name: list, label: { [language]: r.label }, items: r.guess.codes.map((code) => ({ code, label: { [language]: code } })) });
      }
      out.push({ op: "addPlotFileAttribute", label: { [language]: r.label }, name: r.name, type, ...(list ? { list } : {}) });
    });
    return out;
  };
  return (
    <Dialog open onClose={submit.busy ? undefined : onClose} aria-labelledby={titleId} maxWidth="md" fullWidth>
      <DialogTitle id={titleId}>{t("survey.plotFile.addTitle")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {!offered ? (
            <Typography>{t("survey.plotFile.nothingToAdd")}</Typography>
          ) : (
            <>
              <Typography variant="body2" color="text.secondary">{t("survey.plotFile.addHelp", { file: offered.filename })}</Typography>
              {rows.map((r, i) => (
                <Box key={r.column.column} sx={{ display: "flex", gap: 1.5, alignItems: "center", flexWrap: "wrap", opacity: i < count ? 1 : 0.6 }}>
                  <Checkbox
                    checked={i < count}
                    // In their order: one ticked ticks those before it, one left out those after it
                    onChange={(e) => setCount(e.target.checked ? i + 1 : i)}
                    slotProps={{ input: { "aria-label": t("survey.plotFile.addColumn", { column: r.column.column + 1 }) } }}
                  />
                  <Box sx={{ flex: 1, minWidth: 200 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{t("survey.plotFile.columnLabel", { column: r.column.column + 1 })}{r.column.header ? ` · ${r.column.header}` : ""}</Typography>
                    <Typography variant="caption" color="text.secondary"><SummaryWords w={w} s={r.column} /> · {t("survey.add.name", { name: r.name })}</Typography>
                  </Box>
                  <TextField select size="small" label={t("survey.add.type")} value={typeOf(i)} disabled={i >= count} onChange={(e) => setTypes((all) => ({ ...all, [i]: e.target.value as "integer" | "decimal" | "choice" | "text" }))} sx={{ minWidth: 180 }}>
                    {(["integer", "decimal", "text"] as const).map((k) => <MenuItem key={k} value={k}>{t(`survey.plotFile.type.${k}`)}</MenuItem>)}
                    {r.guess.codes.length > 0 && <MenuItem value="choice">{t("survey.plotFile.type.choice", { count: r.guess.codes.length })}</MenuItem>}
                  </TextField>
                </Box>
              ))}
            </>
          )}
          {submit.problem}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submit.busy}>{t("common.cancel")}</Button>
        <Button variant="contained" disabled={!offered || count === 0 || submit.busy} onClick={() => void submit.run(onAdd(ops()))}>
          {t("survey.plotFile.add", { count })}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
