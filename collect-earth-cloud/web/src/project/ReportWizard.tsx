import Alert from "@mui/material/Alert";
import Autocomplete from "@mui/material/Autocomplete";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControl from "@mui/material/FormControl";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormLabel from "@mui/material/FormLabel";
import Radio from "@mui/material/Radio";
import RadioGroup from "@mui/material/RadioGroup";
import Stack from "@mui/material/Stack";
import Step from "@mui/material/Step";
import StepLabel from "@mui/material/StepLabel";
import Stepper from "@mui/material/Stepper";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import AutoAwesome from "@mui/icons-material/AutoAwesome";
import { useMemo, useState } from "react";
import { startErrorText } from "../aiView";
import { CHARTS } from "../analysisQuestion";
import { draftAnalysisReport, saveAnalysisReport, type AnalysisAnswer, type AnalysisReportSaved, type ReportLength, type ReportReaders, type ReportTopic } from "../api";
import { useApp } from "../appContext";
import { ErrorAlert } from "../components/ErrorAlert";
import { useT } from "../i18n";
import { outlineOfDraft, readyOutline, reportQuestions, type Outline } from "../reportsView";

const TOPICS = ["results", "change", "work", "other"] as const satisfies readonly ReportTopic[];
const READERS = ["technical", "managers", "public"] as const satisfies readonly ReportReaders[];
const LENGTHS = ["short", "medium", "long"] as const satisfies readonly ReportLength[];
/** Questions the server takes for one report, at most. */
const MAX_QUESTIONS = 12;

type StepId = "topic" | "questions" | "readers" | "check";

/** One of a few answers, each with a line on what it means. */
function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; title: string; help?: string }[]; onChange: (v: T) => void }) {
  return (
    <FormControl>
      <FormLabel>{label}</FormLabel>
      <RadioGroup value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <FormControlLabel
            key={o.id}
            value={o.id}
            control={<Radio />}
            sx={{ alignItems: "flex-start", my: 0.5, "& .MuiRadio-root": { py: 0.25 } }}
            label={
              <>
                {o.title}
                {o.help && (
                  <Typography variant="body2" color="text.secondary">
                    {o.help}
                  </Typography>
                )}
              </>
            }
          />
        ))}
      </RadioGroup>
    </FormControl>
  );
}

/**
 * A new report, step by step: what it is about, its questions, its readers and length, then its outline to check, which
 * is saved. The AI assistant writes the outline where the project has it on (`ai`); else it is the survey's ready-made
 * views, and the steps only the assistant reads are left out.
 */
export function ReportWizard({ projectId, data, ai, onClose, onMade }: { projectId: string; data: AnalysisAnswer; ai: boolean; onClose: () => void; onMade: (saved: AnalysisReportSaved) => void }) {
  const t = useT();
  const { language } = useApp();
  const steps: StepId[] = ai ? ["topic", "questions", "readers", "check"] : ["topic", "check"];
  const [at, setAt] = useState(0);
  const [topic, setTopic] = useState<ReportTopic>("results");
  const [request, setRequest] = useState("");
  const [questions, setQuestions] = useState<{ name: string; label: string }[]>([]);
  const [readers, setReaders] = useState<ReportReaders>("managers");
  const [length, setLength] = useState<ReportLength>("medium");
  const [outline, setOutline] = useState<Outline | null>(null);
  const [busy, setBusy] = useState(false);
  /** The assistant gave no outline: why, in words */
  const [noDraft, setNoDraft] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const choices = useMemo(() => reportQuestions(data.model, language), [data.model, language]);
  const step = steps[at];
  const last = steps.length - 1;

  const check = (made: Outline) => {
    setOutline(made);
    setNoDraft(null);
    setAt(last);
  };
  const takeReady = () => {
    // Without the assistant no one reads the person's own words: the survey's results are the nearest
    const known = topic === "other" ? "results" : topic;
    check(readyOutline(data, known, t(`reports.topic.${known}`), language, t));
  };
  const draft = async () => {
    setBusy(true);
    setNoDraft(null);
    try {
      const wish = { topic, readers, length, questions: questions.map((q) => q.name), language, ...(request.trim() ? { request: request.trim() } : {}) };
      const made = outlineOfDraft(await draftAnalysisReport(projectId, wish), data, language, t);
      if (made.sections.length) check(made);
      else setNoDraft(t("reports.draftFailed"));
    } catch (e) {
      setNoDraft(startErrorText(t, e, language) ?? t("reports.draftFailed"));
    } finally {
      setBusy(false);
    }
  };
  const next = () => {
    if (at + 1 < last) setAt(at + 1);
    else if (ai) void draft();
    else takeReady();
  };
  const create = async () => {
    if (!outline) return;
    setBusy(true);
    setError(null);
    try {
      const sections = outline.sections.filter((s) => outline.ticked.includes(s.id));
      onMade(await saveAnalysisReport(projectId, null, { title: outline.title, text: outline.text, sections }));
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  const chartOf = (plugin: unknown) => t((CHARTS.find((c) => c.id === plugin) ?? CHARTS[0]).key);
  const drafts = ai && at + 1 === last;

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="md">
      <DialogTitle>{t("reports.new")}</DialogTitle>
      <DialogContent>
        <Stepper activeStep={at} alternativeLabel sx={{ mb: 3, mt: 1 }}>
          {steps.map((s) => (
            <Step key={s}>
              <StepLabel>{t(`reports.step.${s}`)}</StepLabel>
            </Step>
          ))}
        </Stepper>
        {step === "topic" && (
          <Stack spacing={2}>
            {!ai && <Alert severity="info">{t("reports.noAi")}</Alert>}
            <Choice
              label={t("reports.topic")}
              value={topic}
              onChange={setTopic}
              options={TOPICS.filter((x) => ai || x !== "other").map((id) => ({ id, title: t(`reports.topic.${id}`), help: t(`reports.topic.${id}.help`) }))}
            />
            {ai && (
              <TextField
                label={t(topic === "other" ? "reports.request" : "reports.requestMore")}
                placeholder={t("reports.requestExample")}
                value={request}
                onChange={(e) => setRequest(e.target.value)}
                multiline
                minRows={2}
                required={topic === "other"}
                slotProps={{ htmlInput: { maxLength: 500 }, inputLabel: { shrink: true } }}
              />
            )}
          </Stack>
        )}
        {step === "questions" && (
          <Stack spacing={2}>
            <Typography color="text.secondary">{t("reports.questions.help", { max: MAX_QUESTIONS })}</Typography>
            <Autocomplete
              multiple
              disableCloseOnSelect
              options={choices}
              value={questions}
              onChange={(_, v) => setQuestions(v)}
              getOptionKey={(o) => o.name}
              getOptionLabel={(o) => o.label}
              isOptionEqualToValue={(a, b) => a.name === b.name}
              getOptionDisabled={(o) => questions.length >= MAX_QUESTIONS && !questions.some((q) => q.name === o.name)}
              renderInput={(params) => <TextField {...params} label={t("reports.questions")} />}
            />
          </Stack>
        )}
        {step === "readers" && (
          <Stack spacing={3}>
            <Choice label={t("reports.readers")} value={readers} onChange={setReaders} options={READERS.map((id) => ({ id, title: t(`reports.readers.${id}`), help: t(`reports.readers.${id}.help`) }))} />
            <Choice label={t("reports.length")} value={length} onChange={setLength} options={LENGTHS.map((id) => ({ id, title: t(`reports.length.${id}`) }))} />
            <Alert severity="info">{t("reports.privacy")}</Alert>
            {busy && (
              <Box role="status" sx={{ display: "flex", gap: 1.5, alignItems: "center" }}>
                <CircularProgress size={20} />
                <Typography>{t("reports.drafting")}</Typography>
              </Box>
            )}
            {noDraft && (
              <Alert
                severity="warning"
                action={
                  <Button color="inherit" size="small" onClick={takeReady}>
                    {t("reports.useReady")}
                  </Button>
                }
              >
                {noDraft}
              </Alert>
            )}
          </Stack>
        )}
        {step === "check" && outline && (
          <Stack spacing={2}>
            <Typography color="text.secondary">{t("reports.check.help")}</Typography>
            <TextField label={t("analysis.report.titleLabel")} value={outline.title} onChange={(e) => setOutline({ ...outline, title: e.target.value })} required slotProps={{ htmlInput: { maxLength: 120 } }} />
            {outline.text && <Typography sx={{ whiteSpace: "pre-line" }}>{outline.text}</Typography>}
            <div>
              {outline.sections.map((s) => (
                <FormControlLabel
                  key={s.id}
                  sx={{ display: "flex", alignItems: "flex-start", my: 1, "& .MuiCheckbox-root": { py: 0.25 } }}
                  control={
                    <Checkbox
                      checked={outline.ticked.includes(s.id)}
                      onChange={(e) => setOutline({ ...outline, ticked: e.target.checked ? [...outline.ticked, s.id] : outline.ticked.filter((x) => x !== s.id) })}
                    />
                  }
                  label={
                    <>
                      {s.title}
                      <Typography component="span" variant="body2" color="text.secondary">
                        {` · ${chartOf(s.config.plugin)}`}
                      </Typography>
                      {s.text && (
                        <Typography variant="body2" color="text.secondary">
                          {s.text}
                        </Typography>
                      )}
                    </>
                  }
                />
              ))}
            </div>
            <ErrorAlert error={error} />
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy} sx={{ mr: "auto" }}>
          {t("common.cancel")}
        </Button>
        {at > 0 && (
          <Button onClick={() => setAt(at - 1)} disabled={busy}>
            {t("reports.previous")}
          </Button>
        )}
        {step === "check" ? (
          <Button variant="contained" onClick={() => void create()} disabled={busy || !outline?.title.trim() || outline.ticked.length === 0}>
            {t("reports.create")}
          </Button>
        ) : (
          <Button variant="contained" onClick={next} disabled={busy || (topic === "other" && !request.trim())} startIcon={drafts ? <AutoAwesome /> : undefined}>
            {t(drafts ? "reports.draft" : "reports.next")}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
