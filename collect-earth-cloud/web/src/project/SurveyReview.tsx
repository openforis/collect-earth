// The designer's Review panel (docs/plans/2026-12-08-survey-review.md, stage 2): the AI assistant reviews the whole
// survey (POST /survey/review) and the coordinator goes through its findings: what each is about (shown in the outline
// on a click), what is wrong, and its change, applied alone or with others ticked as one change of the designer (what
// it does to the plots collected asked about first, Undo taking it back), or dismissed. The last review comes back
// when the designer is opened again. The review's state lives in the designer (useSurveyReview), so it stays while
// the coordinator looks at what a finding is about.

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import LinearProgress from "@mui/material/LinearProgress";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import AutoAwesome from "@mui/icons-material/AutoAwesome";
import CheckCircleOutline from "@mui/icons-material/CheckCircleOutlined";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import type { ConditionRows, DesignRule, ReviewCategory, ReviewFinding, SurveyDesign, SurveyAskAnswer, SurveyLastReviewAnswer, SurveyOperation, SurveyReviewAnswer, SurveyReviewRunning } from "../api";
import { useApp } from "../appContext";
import { formatDate } from "../format";
import type { MessageKey } from "../i18n";
import { flagsWords, HelpError, hidesWords, useCall, type SurveyHelp } from "./SurveyHelp";
import type { AddResult } from "./surveyDialogs";
import { conditionWords, languageNames, ruleWords, type Words } from "./surveyDesignView";
import { surveyTexts } from "./surveyEditView";
import { aboutOf, CATEGORIES, dismissedIds, findingIdentity, findingState, openCounts, operationsOf, readDismissed, writeDismissed, type FindingState } from "./surveyReviewView";
import { reviewFailure } from "./surveyReviewNoticeView";
import { useReviewPanelShown, useSurveyReviewWatch } from "./surveyReviewWatch";

/** The review as the designer keeps it: the one on its way or the last one, its findings' states in the survey as it is now, what was dismissed */
export interface ReviewState {
  review: SurveyReviewAnswer | null;
  /** The last review was asked for and has not come yet */
  loading: boolean;
  /** A review is on its way (started here, by someone else, or before the page was opened): how far it is */
  running: SurveyReviewRunning | null;
  /** Being started (the request on its way) */
  starting: boolean;
  /** The project (null: the assistant is not on) */
  projectId: string | null;
  /** Why the review could not be started, or why the newest one failed with nothing reviewed */
  error: unknown;
  /** `fresh`: every part asked again, also those unchanged since the last review */
  run: (fresh?: boolean) => void;
  states: ReadonlyMap<string, FindingState>;
  dismissed: ReadonlySet<string>;
  setDismissed: (id: string, dismissed: boolean) => void;
  /** Findings still to look at: open, not dismissed */
  open: number;
  /** The last change asked for in words, and its proposals' states */
  asked: SurveyAskAnswer | null;
  asking: boolean;
  askError: unknown;
  ask: (text: string) => void;
  askStates: ReadonlyMap<string, FindingState>;
  askDismissed: ReadonlySet<string>;
  setAskDismissed: (id: string, dismissed: boolean) => void;
}

/**
 * The review's state for the designer: the project's review as the page knows it (the project page watches it too,
 * asking again every 2 s while one runs), a new one started on request; it goes on in the background.
 */
export function useSurveyReview(help: SurveyHelp | null, design: SurveyDesign, surveyLanguage: string, startAtOnce = false): ReviewState {
  const watch = useSurveyReviewWatch(help?.projectId ?? null);
  const last = watch.data;
  const loading = help !== null && last === null && watch.loading;
  const running = last?.running ?? null;
  const call = useCall<SurveyLastReviewAnswer>();
  const review = last?.review ?? null;
  // Dismissed by what they say, for the project: one dismissed stays so in the reviews after (a part not asked again
  // keeps its findings, renumbered)
  const storeKey = help ? `project.${help.projectId}` : null;
  const [dismissedSaid, setDismissedSaid] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => setDismissedSaid(storeKey ? readDismissed(storeKey) : new Set()), [storeKey]);
  const dismissed = useMemo(() => dismissedIds(review?.findings ?? [], dismissedSaid), [review, dismissedSaid]);
  const setDismissed = useCallback(
    (id: string, yes: boolean) => {
      const f = review?.findings.find((x) => x.id === id);
      if (!f) return;
      setDismissedSaid((before) => {
        const next = new Set(before);
        if (yes) next.add(findingIdentity(f));
        else next.delete(findingIdentity(f));
        if (storeKey) writeDismissed(storeKey, next);
        return next;
      });
    },
    [review, storeKey],
  );
  const states = useMemo(() => {
    const texts = surveyTexts(design);
    return new Map((review?.findings ?? []).map((f) => [f.id, findingState(design, f, texts)] as const));
  }, [design, review]);
  const counts = useMemo(() => (review ? openCounts(review.findings, states, dismissed) : null), [review, states, dismissed]);
  const open = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : 0;
  const { setData } = watch;
  const run = useCallback((fresh = false) => {
    if (!help) return;
    void call.run(() => help.review(surveyLanguage, fresh)).then((answer) => {
      // Running: the page asks again every 2 s from now on
      if (answer) setData(answer);
    });
  }, [help, call, surveyLanguage, setData]);
  // Opened to review at once (New project's import, "?review=start"): one review, once the last one is read and
  // unless one is on its way already
  const startedAtOnce = useRef(false);
  useEffect(() => {
    if (!startAtOnce || !help || last === null || startedAtOnce.current) return;
    startedAtOnce.current = true;
    if (!last.running) run();
  }, [startAtOnce, help, last, run]);
  // A change asked for in words: its proposals kept until the next request (dismissed ones in this page only)
  const askCall = useCall<SurveyAskAnswer>();
  const [asked, setAsked] = useState<SurveyAskAnswer | null>(null);
  const [askDismissed, setAskDismissedSet] = useState<ReadonlySet<string>>(new Set());
  const ask = useCallback(
    (text: string) => {
      if (!help) return;
      void askCall.run(() => help.askChange(text, surveyLanguage)).then((answer) => {
        if (!answer) return;
        setAsked(answer);
        setAskDismissedSet(new Set());
      });
    },
    [help, askCall, surveyLanguage],
  );
  const setAskDismissed = useCallback((id: string, yes: boolean) => setAskDismissedSet((before) => (yes ? new Set([...before, id]) : new Set([...before].filter((x) => x !== id)))), []);
  const askStates = useMemo(() => {
    const texts = surveyTexts(design);
    return new Map((asked?.findings ?? []).map((f) => [f.id, findingState(design, f, texts)] as const));
  }, [design, asked]);
  return {
    review,
    loading,
    running,
    starting: call.busy,
    projectId: help?.projectId ?? null,
    error: call.error ?? (running ? null : reviewFailure(last?.failed ?? null)),
    run,
    states,
    dismissed,
    setDismissed,
    open,
    asked,
    asking: askCall.busy,
    askError: askCall.error,
    ask,
    askStates,
    askDismissed,
    setAskDismissed,
  };
}

const CATEGORY_KEYS: Record<ReviewCategory, MessageKey> = {
  mistake: "survey.review.category.mistake",
  translation: "survey.review.category.translation",
  check: "survey.review.category.check",
  relevance: "survey.review.category.relevance",
  wording: "survey.review.category.wording",
  structure: "survey.review.category.structure",
};

type Select = NonNullable<ReturnType<typeof aboutOf>["select"]>;

/** The longest change asked for in words (the server's MAX_ASK_REQUEST) */
const MAX_REQUEST = 1000;

export function ReviewPanel({ w, state, ai, revision, title, Section, onSelect, onApply }: {
  w: Words;
  state: ReviewState;
  /** Whether the assistant is on for the project, switched off for it, or not set up on the server */
  ai: "on" | "off" | "unavailable";
  /** The survey's revision now: a review of another one says so */
  revision: string | null;
  title: ReactNode;
  Section: ComponentType<{ title: string; children: ReactNode }>;
  onSelect: (to: Select) => void;
  /** A change saved as the designer saves one: what it does to the plots asked about first */
  onApply: (ops: SurveyOperation[]) => Promise<AddResult>;
}) {
  const { t } = w;
  const { language: uiLanguage } = useApp();
  const { review, running } = state;
  // One run at a time in a project: no request in words while a review is on its way
  const busy = state.starting || running !== null || state.asking;
  // A review ending while this panel is shown needs no notice elsewhere
  useReviewPanelShown(state.projectId);
  // The survey changed since the last review: reviewing it again asks only the parts the changes touched
  const changed = review !== null && running === null && revision !== null && review.revision !== revision;

  return (
    <Stack spacing={2}>
      {title}
      <Section title={t("survey.review.what")}>
        <Typography variant="body2" sx={{ mb: 1 }}>{t("survey.review.intro")}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>{t("survey.review.privacy")}</Typography>
        {ai !== "on" ? (
          <Alert severity="info">{t(ai === "off" ? "ai.switchedOff" : "ai.unavailable")} {t("survey.review.needs")}</Alert>
        ) : (
          <Stack spacing={1}>
            <Box>
              <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
                <Button
                  variant={review && !running && !changed ? "outlined" : "contained"}
                  startIcon={state.starting || running ? <CircularProgress size={16} /> : <AutoAwesome />}
                  disabled={busy}
                  onClick={() => state.run()}
                >
                  {!review || running ? t("survey.review.run") : changed ? t("survey.review.changes") : t("survey.review.again")}
                </Button>
                {changed && (
                  <Button disabled={busy} onClick={() => state.run(true)}>
                    {t("survey.review.whole")}
                  </Button>
                )}
              </Stack>
              {changed && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>{t("survey.review.changesHelp")}</Typography>}
            </Box>
            {running && (
              <Box role="status">
                <Typography variant="body2">{t("survey.review.running", { done: running.done, parts: running.parts })}</Typography>
                <LinearProgress variant="determinate" value={running.parts > 0 ? (100 * running.done) / running.parts : 0} sx={{ my: 1 }} aria-hidden />
                <Typography variant="body2" color="text.secondary">
                  {running.startedBy ? t("survey.review.startedBy", { time: formatDate(running.startedAt, uiLanguage), name: running.startedBy }) : t("survey.review.started", { time: formatDate(running.startedAt, uiLanguage) })}{" "}
                  {t("survey.review.background")}
                </Typography>
              </Box>
            )}
            {state.error !== null && !running && <HelpError error={state.error} />}
          </Stack>
        )}
      </Section>
      {review?.summary && (
        <Section title={t("survey.review.summary")}>
          <Typography variant="body2" sx={{ whiteSpace: "pre-line" }}>{review.summary}</Typography>
        </Section>
      )}
      {ai === "on" && (
        <Section title={t("survey.review.ask.title")}>
          <Typography variant="body2" sx={{ mb: 1.5 }}>{t("survey.review.ask.help")}</Typography>
          <AskForm w={w} busy={busy} asking={state.asking} onAsk={state.ask} />
          {state.asking && <Typography variant="body2" role="status" sx={{ mt: 1 }}>{t("survey.review.ask.running")}</Typography>}
          {state.askError !== null && !state.asking && <Box sx={{ mt: 1 }}><HelpError error={state.askError} /></Box>}
          {state.asked && (
            <Stack spacing={1.5} sx={{ mt: 2 }}>
              <Typography variant="body2" sx={{ fontStyle: "italic" }}>“{state.asked.request}”</Typography>
              {state.asked.reply && <Alert severity={state.asked.findings.length > 0 ? "info" : "warning"} icon={<AutoAwesome />}>{state.asked.reply}</Alert>}
              {state.asked.partial && <Alert severity="warning">{t("survey.review.ask.partial")}</Alert>}
              {revision !== null && state.asked.revision !== revision && <Alert severity="info">{t("survey.review.ask.changedSince")}</Alert>}
              <FindingList w={w} findings={state.asked.findings} states={state.askStates} dismissed={state.askDismissed} onDismiss={state.setAskDismissed} filters={false} onSelect={onSelect} onApply={onApply} />
            </Stack>
          )}
        </Section>
      )}
      {state.loading && !review && <CircularProgress size={20} aria-label={t("survey.review.loading")} />}
      {review && (
        <Section title={t("survey.review.findings")}>
          <Stack spacing={1.5}>
            <Typography variant="body2" color="text.secondary" role="status">
              {review.pendingParts ? t("survey.review.soFar", { count: review.findings.length }) : t("survey.review.reviewed", { date: formatDate(review.reviewedAt, uiLanguage), count: review.findings.length })}
            </Typography>
            {revision !== null && review.revision !== revision && <Alert severity="info">{t("survey.review.changedSince")}</Alert>}
            {review.reusedParts ? <Typography variant="body2" color="text.secondary">{t("survey.review.reused", { count: review.reusedParts, parts: review.parts })}</Typography> : null}
            {review.failedParts > 0 && <Alert severity="warning">{t("survey.review.partial", { failed: review.failedParts, parts: review.parts })}</Alert>}
            {review.leftParts > 0 && <Alert severity="warning">{t("survey.review.left", { count: review.leftParts })}</Alert>}
            {review.findings.length === 0 && <Typography>{t("survey.review.none")}</Typography>}
            <FindingList w={w} findings={review.findings} states={state.states} dismissed={state.dismissed} onDismiss={state.setDismissed} filters onSelect={onSelect} onApply={onApply} />
          </Stack>
        </Section>
      )}
    </Stack>
  );
}

/** What to change, in the coordinator's words: its own component, so that a letter typed draws it alone, not the list */
function AskForm({ w, busy, asking, onAsk }: { w: Words; busy: boolean; asking: boolean; onAsk: (text: string) => void }) {
  const { t } = w;
  const [request, setRequest] = useState("");
  return (
    <Box
      component="form"
      onSubmit={(e) => {
        e.preventDefault();
        if (request.trim()) onAsk(request.trim());
      }}
    >
      <TextField
        fullWidth
        multiline
        minRows={2}
        label={t("survey.review.ask.label")}
        placeholder={t("survey.review.ask.placeholder")}
        value={request}
        onChange={(e) => setRequest(e.target.value.slice(0, MAX_REQUEST))}
        helperText={t("survey.review.ask.length", { count: request.length, max: MAX_REQUEST })}
      />
      <Button type="submit" variant="contained" sx={{ mt: 1 }} startIcon={asking ? <CircularProgress size={16} /> : <AutoAwesome />} disabled={busy || request.trim() === ""}>
        {t("survey.review.ask.button")}
      </Button>
    </Box>
  );
}

/**
 * Findings to go through: by kind (`filters`), the applied and dismissed folded away; each applied alone, or those
 * ticked together as one change
 */
function FindingList({ w, findings, states, dismissed, onDismiss, filters, onSelect, onApply }: {
  w: Words;
  findings: readonly ReviewFinding[];
  states: ReadonlyMap<string, FindingState>;
  dismissed: ReadonlySet<string>;
  onDismiss: (id: string, dismissed: boolean) => void;
  filters: boolean;
  onSelect: (to: Select) => void;
  onApply: (ops: SurveyOperation[]) => Promise<AddResult>;
}) {
  const { t } = w;
  const [category, setCategory] = useState<ReviewCategory | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [applying, setApplying] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ id: string; node: ReactNode } | null>(null);
  /** So many shown: a few dozen cards are drawn at once, the others on request */
  const [limit, setLimit] = useState(SHOWN_AT_ONCE);
  // New findings: nothing ticked, every kind shown
  useEffect(() => {
    setTicked(new Set());
    setCategory(null);
    setProblem(null);
    setLimit(SHOWN_AT_ONCE);
  }, [findings]);
  // The cards' callbacks the same from one drawing to the next (each card is drawn again only when it changes), reading
  // the caller's when called
  const onApplyNow = useRef(onApply);
  onApplyNow.current = onApply;
  const onDismissNow = useRef(onDismiss);
  onDismissNow.current = onDismiss;
  const onSelectNow = useRef(onSelect);
  onSelectNow.current = onSelect;

  const isOpen = (f: ReviewFinding) => states.get(f.id) === "open" && !dismissed.has(f.id);
  const counts = useMemo(() => openCounts(findings, states, dismissed), [findings, states, dismissed]);
  const done = findings.filter((f) => !isOpen(f)).length;
  const shown = findings.filter((f) => (category === null || f.category === category) && (showDone || isOpen(f)));
  const chosen = findings.filter((f) => ticked.has(f.id) && isOpen(f) && f.change);

  const apply = useCallback(async (key: string, list: ReviewFinding[]) => {
    const ops = operationsOf(list);
    if (ops.length === 0) return;
    setApplying(key);
    setProblem(null);
    const result = await onApplyNow.current(ops);
    setApplying(null);
    if (result.saved) setTicked((before) => new Set([...before].filter((id) => !list.some((f) => f.id === id))));
    else if (result.problem) setProblem({ id: key, node: result.problem });
  }, []);
  const tick = useCallback((id: string, yes: boolean) => setTicked((before) => (yes ? new Set([...before, id]) : new Set([...before].filter((x) => x !== id)))), []);
  const applyOne = useCallback((f: ReviewFinding) => void apply(f.id, [f]), [apply]);
  const dismiss = useCallback((id: string, yes: boolean) => onDismissNow.current(id, yes), []);
  const select = useCallback((to: Select) => onSelectNow.current(to), []);
  if (findings.length === 0) return null;
  return (
    <>
      {filters && (
        <Box role="group" aria-label={t("survey.review.filter")} sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
          <Chip label={`${t("survey.review.all")} (${Object.values(counts).reduce((a, b) => a + b, 0)})`} color={category === null ? "primary" : "default"} onClick={() => { setCategory(null); setLimit(SHOWN_AT_ONCE); }} aria-pressed={category === null} />
          {CATEGORIES.filter((c) => findings.some((f) => f.category === c)).map((c) => (
            <Chip key={c} label={`${t(CATEGORY_KEYS[c])} (${counts[c]})`} color={category === c ? "primary" : "default"} onClick={() => { setCategory(c); setLimit(SHOWN_AT_ONCE); }} aria-pressed={category === c} />
          ))}
        </Box>
      )}
      {chosen.length > 0 && (
        <Box>
          <Button variant="contained" disabled={applying !== null} startIcon={applying === "selected" ? <CircularProgress size={16} /> : undefined} onClick={() => void apply("selected", chosen)}>
            {t("survey.review.applySelected", { count: chosen.length })}
          </Button>
          {problem?.id === "selected" && <Box sx={{ mt: 1 }}>{problem.node}</Box>}
        </Box>
      )}
      {shown.slice(0, limit).map((f) => (
        <FindingCard
          key={f.id}
          w={w}
          finding={f}
          state={dismissed.has(f.id) && states.get(f.id) === "open" ? "dismissed" : (states.get(f.id) ?? "open")}
          ticked={ticked.has(f.id)}
          onTick={tick}
          busy={applying !== null}
          applying={applying === f.id}
          problem={problem?.id === f.id ? problem.node : null}
          onApply={applyOne}
          onDismiss={dismiss}
          onSelect={select}
        />
      ))}
      {shown.length > limit && (
        <Box>
          <Button size="small" onClick={() => setLimit((n) => n + SHOWN_AT_ONCE)}>
            {t("survey.review.more", { count: Math.min(SHOWN_AT_ONCE, shown.length - limit), left: shown.length - limit })}
          </Button>
        </Box>
      )}
      {shown.length === 0 && <Typography color="text.secondary">{t("survey.review.nothingLeft")}</Typography>}
      {done > 0 && (
        <Box>
          <Button size="small" onClick={() => setShowDone((v) => !v)}>
            {showDone ? t("survey.review.hideDone") : t("survey.review.showDone", { count: done })}
          </Button>
        </Box>
      )}
    </>
  );
}

/** The cards drawn at once, and each "Show more" */
const SHOWN_AT_ONCE = 30;

/** One finding's card: drawn again only when its own props change (a list of 80 drawn whole was slow) */
const FindingCard = memo(Finding);

function Finding({ w, finding: f, state, ticked, onTick, busy, applying, problem, onApply, onDismiss, onSelect }: {
  w: Words;
  finding: ReviewFinding;
  state: FindingState | "dismissed";
  ticked: boolean;
  onTick: (id: string, yes: boolean) => void;
  busy: boolean;
  applying: boolean;
  problem: ReactNode;
  onApply: (f: ReviewFinding) => void;
  onDismiss: (id: string, yes: boolean) => void;
  onSelect: (to: Select) => void;
}) {
  const { t, design, language } = w;
  const about = aboutOf(design, f.about, language);
  const open = state === "open";
  const canApply = open && f.change !== null;
  const titleId = `review-${f.id}`;
  return (
    <Box component="article" aria-labelledby={titleId} sx={{ p: 1.5, border: 1, borderColor: f.importance === "high" && open ? "warning.light" : "divider", borderRadius: 1, opacity: open ? 1 : 0.7 }}>
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1 }}>
        {f.change && (
          <Checkbox size="small" checked={ticked && canApply} disabled={!canApply || busy} onChange={(e) => onTick(f.id, e.target.checked)} slotProps={{ input: { "aria-label": t("survey.review.tick") } }} sx={{ p: 0.25, mt: -0.25 }} />
        )}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 1, rowGap: 0.5, mb: 0.5 }}>
            <Chip size="small" variant="outlined" label={t(CATEGORY_KEYS[f.category])} />
            <Typography variant="caption" color={f.importance === "high" ? "warning.dark" : "text.secondary"} sx={{ fontWeight: f.importance === "high" ? 600 : 400 }}>
              {t(`survey.review.importance.${f.importance}` as MessageKey)}
            </Typography>
            {state === "applied" && <Chip size="small" color="success" icon={<CheckCircleOutline />} label={t("survey.review.applied")} />}
            {state === "dismissed" && <Chip size="small" label={t("survey.review.dismissed")} />}
            {state === "gone" && <Chip size="small" label={t("survey.review.gone")} />}
          </Box>
          <Typography id={titleId} sx={{ fontWeight: 600, overflowWrap: "anywhere" }} lang={language}>
            {f.about.kind === "survey" ? t("survey.review.aboutSurvey") : about.label}
            {f.about.kind === "rule" && <Typography component="span" color="text.secondary">{` · ${t("survey.review.check", { n: f.about.index + 1 })}`}</Typography>}
          </Typography>
          <Typography variant="body2" sx={{ mt: 0.25 }}>{f.text}</Typography>
          {f.change ? <ChangeWords w={w} finding={f} /> : (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, fontStyle: "italic" }}>
              {f.refused ? t("survey.review.refused") : t("survey.review.advice")}
            </Typography>
          )}
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1 }}>
            {canApply && (
              <Button size="small" variant="outlined" disabled={busy} startIcon={applying ? <CircularProgress size={14} /> : undefined} onClick={() => onApply(f)}>
                {t("survey.review.apply")}
              </Button>
            )}
            {about.select && (
              <Button size="small" onClick={() => onSelect(about.select!)}>
                {t("survey.review.show")}
              </Button>
            )}
            {state === "open" && <Button size="small" color="inherit" disabled={busy} onClick={() => onDismiss(f.id, true)}>{t("survey.review.dismiss")}</Button>}
            {state === "dismissed" && <Button size="small" color="inherit" onClick={() => onDismiss(f.id, false)}>{t("survey.review.restore")}</Button>}
          </Box>
          {problem && <Box sx={{ mt: 1 }}>{problem}</Box>}
        </Box>
      </Box>
    </Box>
  );
}

/** A finding's change in the designer's words: a text before and after, a rule, a condition, an item */
function ChangeWords({ w, finding: f }: { w: Words; finding: ReviewFinding }) {
  const { t } = w;
  const { language: uiLanguage } = useApp();
  const names = useMemo(() => languageNames(uiLanguage), [uiLanguage]);
  const change = f.change!;
  const op = change.operations[0];
  const line = (label: string, text: ReactNode, lang?: string) => (
    <Box sx={{ display: "flex", gap: 1, alignItems: "baseline" }}>
      <Typography variant="caption" color="text.secondary" sx={{ flex: "none", minWidth: 88 }}>{label}</Typography>
      <Typography variant="body2" sx={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }} lang={lang}>{text}</Typography>
    </Box>
  );
  const effects: string[] = [];
  for (const e of change.effects) {
    if (e.kind === "ruleFlags") effects.push(flagsWords(w, e.flagged, e.checked));
    else if (e.kind === "hiddenAnswers") effects.push(hidesWords(w, e.answered));
    else if (!effects.includes(t("survey.review.affects"))) effects.push(t("survey.review.affects"));
  }
  let what: ReactNode = null;
  if (change.kind === "text" && change.language) {
    const name = names(change.language);
    what = (
      <>
        {line(t("survey.review.now", { language: name }), change.before ? `“${change.before}”` : t("survey.review.empty"), change.language)}
        {line(t("survey.review.suggested", { language: name }), `“${change.after ?? ""}”`, change.language)}
      </>
    );
  } else if (op?.op === "addRule") {
    what = line(t("survey.review.addRule"), ruleWords(w, op.rule as DesignRule, undefined, true));
  } else if (op?.op === "setShownWhen" && op.when) {
    // The review proposes a condition, never "always" (null)
    what = line(t("survey.review.change"), t("survey.shownWhen", { condition: conditionWords(w, op.when) }));
  } else if (op?.op === "setRequired") {
    const r = op.required;
    what = line(t("survey.review.change"), r === true ? t("survey.review.requiredAlways") : r === false ? t("survey.review.requiredNever") : t("survey.review.requiredWhen", { condition: conditionWords(w, r as ConditionRows) }));
  } else if (op?.op === "addItem") {
    const description = change.operations.find((o) => o.op === "setText");
    what = (
      <>
        {line(t("survey.review.addItem"), `${op.item.code} — ${Object.values(op.item.label)[0] ?? ""}`, change.language)}
        {description?.op === "setText" && line(t("survey.termName.description"), description.text, change.language)}
      </>
    );
  }
  return (
    <Box sx={{ mt: 0.75, p: 1, bgcolor: "action.hover", borderRadius: 1 }}>
      {what}
      {effects.map((e) => (
        <Typography key={e} variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.5 }}>{e}</Typography>
      ))}
    </Box>
  );
}
