import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import { useEffect, useState } from "react";
import { ApiError, generatePlotDesign, getAreas, gridOutline, planPlotDesign, readDesignArea, saveAreas, type DesignArea, type DesignFacts, type DesignPlan } from "../api";
import { designAreas } from "../areasView";
import { useApp } from "../appContext";
import { ErrorAlert } from "../components/ErrorAlert";
import { Explain } from "../components/Explain";
import { FileDrop } from "../components/FileDrop";
import { FoldingCard } from "../components/FoldingCard";
import { formatNumber } from "../format";
import { useT } from "../i18n";
import { bytesToBase64, designOf, plotFileName, type DesignForm } from "../plotDesignView";
import { AreaPicker } from "./AreaPicker";
import { SigridDesign } from "./SigridDesign";

const km2 = (n: number, language: string) => formatNumber(Math.round(n * 10) / 10, language);

/**
 * Plot design: an area of interest in, a plot file out. The plot file goes to `onFile`, the plot
 * tab's own upload (replacing a file of the same name is asked there, as for any upload).
 */
export function PlotDesign({ projectId, busy, onFile, defaultOpen = true }: { projectId: string; busy: boolean; onFile: (file: File) => Promise<boolean>; defaultOpen?: boolean }) {
  const t = useT();
  const { language, info } = useApp();
  const [area, setArea] = useState<{ name: string; sent: DesignArea; facts: DesignFacts } | null>(null);
  const [form, setForm] = useState<DesignForm>({ method: "random", count: "100", spacing: "1000", randomOffset: true, field: "", allocation: "equal" });
  const [plan, setPlan] = useState<DesignPlan | null>(null);
  // The design the plan counted: the file is made only for the design whose count is shown.
  const [plannedFor, setPlannedFor] = useState("");
  const [filename, setFilename] = useState("");
  const [working, setWorking] = useState<"reading" | "outline" | "checking" | "creating" | null>(null);
  const [error, setError] = useState<unknown>(null);
  // An area picked by name: its name while its outline comes, how far the outline was simplified, or that it failed.
  const [picked, setPicked] = useState<{ name: string; simplifiedM: number | null; failed: boolean } | null>(null);
  const [source, setSource] = useState<"area" | "sigrid">("area");
  const design = area ? designOf(form, area.facts.max) : null;
  const spacingBad = form.method === "grid" && form.spacing.trim() !== "" && !design;

  /** The area `sentOf` gives taken as the area of interest; `fileName` names the plot file. */
  const take = async (name: string, fileName: string, sentOf: () => Promise<DesignArea>, doing: "reading" | "outline") => {
    setError(null);
    setArea(null);
    setPlan(null);
    setWorking(doing);
    try {
      const sent = await sentOf();
      const facts = await readDesignArea(projectId, sent);
      setArea({ name, sent, facts });
      setFilename(plotFileName(fileName));
      setForm((f) => ({ ...f, field: facts.fields[0] ?? "" }));
    } catch (err) {
      // An outline the Explorer refuses (too detailed) is nothing the person typed wrong: the notice below says what to do.
      if (!(doing === "outline" && err instanceof ApiError && err.status === 400)) setError(err);
      if (doing === "outline") setPicked((p) => p && { ...p, failed: true });
    } finally {
      setWorking(null);
    }
  };

  const read = ([file]: File[]) => {
    setPicked(null);
    return take(file.name, file.name, async () => (file.name.toLowerCase().endsWith(".zip") ? { shapefile: bytesToBase64(new Uint8Array(await file.arrayBuffer())) } : { geojson: await file.text() }), "reading");
  };

  // The outline used as a dropped GeoJSON is: its geometry only, so that it brings no strata fields.
  const pick = (level: 0 | 1 | 2, { code, name }: { code: number; name: string }) => {
    setPicked({ name, simplifiedM: null, failed: false });
    return take(
      name,
      `${name}.geojson`,
      async () => {
        const outline = await gridOutline(projectId, level, code);
        setPicked({ name, simplifiedM: outline.properties.toleranceM > 100 ? outline.properties.toleranceM : null, failed: false });
        return { geojson: JSON.stringify(outline.geometry) };
      },
      "outline",
    );
  };

  // The count, worked out again (with the same seed, so the file made is the one counted) as the form changes.
  const seed = plan?.seed;
  const designKey = JSON.stringify(design);
  useEffect(() => {
    if (!area || !design) {
      setPlan(null);
      // a count cut short by this change never clears its own "checking"
      setWorking((w) => (w === "checking" ? null : w));
      return;
    }
    let live = true;
    const timer = setTimeout(async () => {
      setWorking("checking");
      try {
        const next = await planPlotDesign(projectId, area.sent, design, seed);
        if (live) {
          setPlan(next);
          setPlannedFor(designKey);
          setError(null);
        }
      } catch (err) {
        if (live) setError(err);
      } finally {
        if (live) setWorking(null);
      }
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // The seed is kept from the first count, not a reason to count again.
  }, [projectId, area, designKey]);

  const create = async () => {
    if (!area || !design || !plan) return;
    setError(null);
    setWorking("creating");
    try {
      const csv = await generatePlotDesign(projectId, area.sent, design, plan.seed);
      const name = filename.trim().toLowerCase().endsWith(".csv") ? filename.trim() : `${filename.trim() || "plots"}.csv`;
      const added = await onFile(new File([csv], name, { type: "text/csv" }));
      // The areas the design knows (each stratum's, or the area's total), when the project has none yet: Strata and areas
      // (a help, not part of the plot file: the file is made whatever happens to it)
      if (added) await getAreas(projectId).then((a) => (a.source === null ? saveAreas(projectId, designAreas(plan, area.facts)) : null)).catch(() => null);
    } catch (err) {
      setError(err);
    } finally {
      setWorking(null);
    }
  };

  const set = (change: Partial<DesignForm>) => setForm((f) => ({ ...f, ...change }));
  const sourceChoice = (
    <ToggleButtonGroup exclusive size="small" color="primary" value={source} onChange={(_, v) => v && setSource(v)} aria-label={t("sigrid.source")} sx={{ mb: 2, flexWrap: "wrap" }}>
      <ToggleButton value="area">{t("sigrid.fromArea")}</ToggleButton>
      <ToggleButton value="sigrid">{t("sigrid.fromSigrid")}</ToggleButton>
    </ToggleButtonGroup>
  );
  if (source === "sigrid") {
    return (
      <FoldingCard title={t("design.title")} summary={t("design.summary")} defaultOpen anchor="plots-design">
        {sourceChoice}
        <SigridDesign projectId={projectId} busy={busy} onFile={onFile} />
      </FoldingCard>
    );
  }
  return (
    <FoldingCard title={t("design.title")} summary={t(defaultOpen ? "design.explain.short" : "design.summary")} defaultOpen={defaultOpen} anchor="plots-design">
      {sourceChoice}
      <Explain sx={{ mb: 2 }} text={t("design.explain.short")} more={t("design.explain")} />
      <Stack spacing={2}>
        <FileDrop label={t("design.drop")} buttonLabel={t("design.choose")} accept=".geojson,.json,.zip,application/geo+json,application/zip" disabled={working !== null || busy} onFiles={read} />
        {info.gridAreas && <AreaPicker projectId={projectId} disabled={working !== null || busy} onPick={pick} />}
        {working === "reading" && <Typography role="status">{t("design.reading")}</Typography>}
        {working === "outline" && picked && <Typography role="status">{t("grid.fetching", { name: picked.name })}</Typography>}
        {area && picked?.simplifiedM && <Alert severity="info">{t("grid.simplified", { name: picked.name, metres: formatNumber(picked.simplifiedM, language) })}</Alert>}
        {area && (
          <>
            <Typography>{t(area.facts.features === 1 ? "design.areaOne" : "design.area", { name: area.name, features: formatNumber(area.facts.features, language), area: km2(area.facts.areaKm2, language) })}</Typography>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2} useFlexGap sx={{ flexWrap: "wrap" }}>
              <TextField select size="small" label={t("design.method")} value={form.method} onChange={(e) => set({ method: e.target.value as DesignForm["method"] })} sx={{ minWidth: 240 }}
                helperText={area.facts.fields.length === 0 ? t("design.stratifiedNeedsField") : undefined}>
                <MenuItem value="random">{t("design.random")}</MenuItem>
                <MenuItem value="grid">{t("design.grid")}</MenuItem>
                <MenuItem value="stratified" disabled={area.facts.fields.length === 0}>
                  {t("design.stratified")}
                </MenuItem>
              </TextField>
              {form.method === "stratified" && (
                <>
                  <TextField select size="small" label={t("design.field")} value={form.field} onChange={(e) => set({ field: e.target.value })} sx={{ minWidth: 180 }}>
                    {area.facts.fields.map((f) => (
                      <MenuItem key={f} value={f}>
                        {f}
                      </MenuItem>
                    ))}
                  </TextField>
                  <TextField select size="small" label={t("design.allocation")} value={form.allocation} onChange={(e) => set({ allocation: e.target.value as DesignForm["allocation"] })} sx={{ minWidth: 220 }}>
                    <MenuItem value="equal">{t("design.equal")}</MenuItem>
                    <MenuItem value="proportional">{t("design.proportional")}</MenuItem>
                  </TextField>
                </>
              )}
              {form.method === "grid" ? (
                <TextField size="small" type="number" label={t("design.spacing")} value={form.spacing} onChange={(e) => set({ spacing: e.target.value })} slotProps={{ htmlInput: { min: 1, max: 1_000_000 } }}
                  // A distance out of range is never counted (the server takes none): the field says why
                  error={spacingBad} helperText={spacingBad ? t("design.spacingBad", { max: formatNumber(1_000_000, language) }) : undefined} />
              ) : (
                <TextField
                  size="small"
                  type="number"
                  label={t(form.method === "stratified" && form.allocation === "equal" ? "design.countPerStratum" : "design.count")}
                  value={form.count}
                  onChange={(e) => set({ count: e.target.value })}
                  slotProps={{ htmlInput: { min: 1, max: area.facts.max, step: 1 } }}
                />
              )}
              {form.method === "grid" && (
                <FormControlLabel control={<Checkbox checked={form.randomOffset} onChange={(e) => set({ randomOffset: e.target.checked })} />} label={t("design.offset")} />
              )}
            </Stack>
            <div role="status">
              {working === "checking" ? (
                <Typography color="text.secondary">{t("design.checking")}</Typography>
              ) : plan && design ? (
                plan.tooMany ? (
                  <Alert severity="warning">{t("design.tooMany", { count: formatNumber(plan.plots, language), max: formatNumber(plan.max, language) })}</Alert>
                ) : (
                  <>
                    <Typography>{t("design.estimate", { count: formatNumber(plan.plots, language) })}</Typography>
                    {plan.strata && (
                      <Box component="ul" sx={{ my: 1, color: "text.secondary" }}>
                        {plan.strata.map((s) => (
                          <li key={s.value}>{t("design.stratum", { value: s.value || t("design.noValue"), count: formatNumber(s.plots, language), area: km2(s.areaKm2, language) })}</li>
                        ))}
                      </Box>
                    )}
                  </>
                )
              ) : null}
            </div>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ alignItems: { sm: "center" } }}>
              <TextField size="small" label={t("design.filename")} value={filename} onChange={(e) => setFilename(e.target.value)} sx={{ minWidth: 260 }} />
              <Box>
                <Button variant="contained" onClick={create} disabled={working !== null || busy || !design || !plan || plannedFor !== designKey || plan.tooMany || plan.plots === 0}>
                  {working === "creating" ? t("design.creating") : t("design.create")}
                </Button>
              </Box>
            </Stack>
          </>
        )}
        <ErrorAlert error={error} />
        {picked?.failed && <Alert severity="info">{t("grid.outlineFailed")}</Alert>}
      </Stack>
    </FoldingCard>
  );
}
