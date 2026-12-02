import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import ListItemText from "@mui/material/ListItemText";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import FactCheck from "@mui/icons-material/FactCheck";
import { countedChoices, type Counted, type CountedSummary } from "../../analysisCounted";
import type { Cube } from "../../analysisView";
import { useApp } from "../../appContext";
import { formatNumber } from "../../format";
import { useT } from "../../i18n";

type Choice = Exclude<Counted, "custom">;

/**
 * Which records are counted (analysisCounted.ts): the choice, always in sight, and what the project's records are (its
 * plots, those with an answer, the quality checks, the reference plots, the corrections), each a click to count them.
 * Results, one answer per plot, is where every view starts.
 */
export function CountedBar({ cube, counted, summary, onChange, disabled }: { cube: Cube; counted: Counted; summary: CountedSummary | null; onChange: (c: Choice) => void; disabled?: boolean }) {
  const t = useT();
  const { language } = useApp();
  const choices = countedChoices(cube);
  const n = (v: number) => formatNumber(v, language);
  const facts: { key: string; label: string; to?: Choice }[] = summary
    ? [
        { key: "plots", label: t("analysis.counted.s.plots", { count: n(summary.plots) }) },
        { key: "answers", label: t("analysis.counted.s.answers", { count: n(summary.answers) }), to: "results" },
        ...(summary.checks > 0 ? [{ key: "checks", label: t("analysis.counted.s.checks", { count: n(summary.checks) }), to: "checks" as const }] : []),
        ...(summary.referencePlots > 0 && choices.includes("reference") ? [{ key: "reference", label: t("analysis.counted.s.reference", { count: n(summary.referencePlots) }), to: "reference" as const }] : []),
        ...(summary.corrected > 0 ? [{ key: "corrected", label: t("analysis.counted.s.corrected", { count: n(summary.corrected) }) }] : []),
        { key: "records", label: t("analysis.counted.s.records", { count: n(summary.records) }), to: "all" },
      ]
    : [];
  return (
    <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap", alignItems: "center" }}>
      <TextField
        select
        size="small"
        label={t("analysis.counted.label")}
        value={counted}
        onChange={(e) => e.target.value !== "custom" && onChange(e.target.value as Choice)}
        disabled={disabled}
        sx={{ width: { xs: "100%", sm: 320 } }}
        slotProps={{
          select: { renderValue: (v) => t(`analysis.counted.${v as Counted}`) },
          input: { startAdornment: <FactCheck fontSize="small" color={counted === "results" ? "success" : "warning"} sx={{ mr: 1 }} /> },
        }}
      >
        {choices.map((c) => (
          <MenuItem key={c} value={c} sx={{ whiteSpace: "normal", maxWidth: 460 }}>
            <ListItemText primary={t(`analysis.counted.${c}`)} secondary={t(`analysis.counted.${c}.help`)} slotProps={{ secondary: { variant: "caption" } }} sx={{ my: 0 }} />
          </MenuItem>
        ))}
        {counted === "custom" && (
          <MenuItem value="custom" disabled>
            {t("analysis.counted.custom")}
          </MenuItem>
        )}
      </TextField>
      {facts.length > 0 && (
        <Box role="group" aria-label={t("analysis.counted.s.label")} sx={{ display: "flex", gap: 0.75, flexWrap: "wrap", alignItems: "center" }}>
          {facts.map((f) => {
            const active = f.to !== undefined && f.to === counted;
            return f.to !== undefined ? (
              <Chip key={f.key} size="small" label={f.label} clickable disabled={disabled} onClick={() => onChange(f.to!)} color={active ? (f.to === "results" ? "success" : "warning") : "default"} variant={active ? "filled" : "outlined"} aria-pressed={active} />
            ) : (
              <Chip key={f.key} size="small" label={f.label} variant="outlined" sx={{ borderStyle: "dashed" }} />
            );
          })}
        </Box>
      )}
    </Box>
  );
}

/** Said in amber whenever the figures are not the results: what is counted instead, and the way back. */
export function CountedWarning({ counted, onBack, disabled }: { counted: Counted; onBack: () => void; disabled?: boolean }) {
  const t = useT();
  if (counted === "results") return null;
  return (
    <Alert
      severity="warning"
      action={
        <Button color="inherit" size="small" onClick={onBack} disabled={disabled}>
          {t("analysis.counted.back")}
        </Button>
      }
    >
      {t(`analysis.counted.warn.${counted}`)}
    </Alert>
  );
}
