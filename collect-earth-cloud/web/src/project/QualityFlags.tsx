import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControl from "@mui/material/FormControl";
import Link from "@mui/material/Link";
import Menu from "@mui/material/Menu";
import Pagination from "@mui/material/Pagination";
import InputLabel from "@mui/material/InputLabel";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Select from "@mui/material/Select";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useEffect, useId, useState, type ReactNode } from "react";
import {
  ApiError,
  FLAG_KINDS,
  getFlags,
  MAX_FAST_SECONDS,
  MIN_FAST_SECONDS,
  NO_FLAGS_FILTER,
  saveAccuracyTarget,
  saveFastSeconds,
  MAX_ACCURACY_TARGET,
  MIN_ACCURACY_TARGET,
  setQualityDecision,
  type DecisionKind,
  type FlagKind,
  type FlagsAnswer,
  type FlagsFilter,
  type QualityDecision,
} from "../api";
import { useApp, useLocalMode } from "../appContext";
import { ErrorAlert } from "../components/ErrorAlert";
import { Explain } from "../components/Explain";
import { Loading } from "../components/Loading";
import { FoldingCard } from "../components/FoldingCard";
import { FLAG_KIND_KEYS, flagSaysMore, flagText, parseSeconds, PROBLEM_KINDS } from "../flagsView";
import { formatDate, formatNumber } from "../format";
import { useT, type MessageKey } from "../i18n";
import { linkProps, pathFor } from "../router";
import { useLoad } from "../useLoad";
import { onceVisibleAfter } from "../visibility";
import { queryClient } from "../queryClient";

/** The select value for "everyone" / "all kinds" (an empty value would leave the field looking blank). */
const ALL = "__all__";

/** Flags on a page (up to the 500 listed: pages, not one long list) */
const FLAGS_PAGE = 25;

const DECISION_LABELS: Record<DecisionKind, MessageKey> = {
  first: "quality.decision.first",
  check: "quality.decision.check",
  recheck: "quality.decision.recheck",
  correct: "quality.decision.correct",
};

/** A flagged plot decided where it is listed (coordinators): a menu of the decisions, then what was decided */
function FlagDecision({ projectId, plot, decided, onDecided }: { projectId: string; plot: string; decided: DecisionKind | undefined; onDecided: (d: DecisionKind, saved: QualityDecision) => void }) {
  const t = useT();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const menuId = useId();
  const decide = async (decision: DecisionKind) => {
    setAnchor(null);
    setBusy(true);
    setError(null);
    try {
      onDecided(decision, await setQualityDecision(projectId, plot, decision, ""));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Box component="span" sx={{ ml: 1 }}>
      {decided ? (
        <Typography variant="body2" component="span" sx={{ fontWeight: 500 }}>
          {t("flags.decidedAs", { decision: t(DECISION_LABELS[decided]) })}
        </Typography>
      ) : (
        <Button size="small" disabled={busy} aria-haspopup="menu" aria-controls={anchor ? menuId : undefined} aria-label={t("flags.decideLabel", { plot })} onClick={(e) => setAnchor(e.currentTarget)}>
          {t("flags.decide")}
        </Button>
      )}
      <Menu id={menuId} anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)}>
        {(["first", "recheck"] as const).map((d) => (
          <MenuItem key={d} onClick={() => void decide(d)}>
            {t(DECISION_LABELS[d])}
          </MenuItem>
        ))}
      </Menu>
      {error !== null && <ErrorAlert error={error} />}
    </Box>
  );
}

/** Tables fit a phone: they scroll inside their own frame. */
const tableFrame = { border: 1, borderColor: "divider", borderRadius: 1, overflowX: "auto", maxHeight: 420 } as const;

function SelectField({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  const id = useId();
  return (
    <FormControl size="small" sx={{ minWidth: { xs: "100%", sm: 220 } }}>
      <InputLabel id={id}>{label}</InputLabel>
      <Select labelId={id} label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </Select>
    </FormControl>
  );
}

/** The "very fast" threshold as the flags use it; coordinators change it in Setup's Quality rules. */
function Threshold({ projectId, fastSeconds, canEdit }: { projectId: string; fastSeconds: number; canEdit: boolean }) {
  const t = useT();
  return (
    <Typography variant="body2" color="text.secondary">
      {fastSeconds === 1 ? t("flags.fastReadOnlyOne") : t("flags.fastReadOnly", { n: fastSeconds })}
      {canEdit && (
        <>
          {" "}
          <Link {...linkProps(pathFor({ name: "project", projectId, tab: "setup", view: "quality" }))}>{t("setup.change")}</Link>
        </>
      )}
    </Typography>
  );
}

/** The "very fast" threshold's field (Setup's Quality rules): saved, the flags of every screen are asked again. */
export function FastSecondsField({ projectId, fastSeconds, onSaved }: { projectId: string; fastSeconds: number; onSaved: (fastSeconds: number) => void }) {
  const t = useT();
  const local = useLocalMode();
  const [text, setText] = useState(String(fastSeconds));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => setText(String(fastSeconds)), [fastSeconds]);
  const value = parseSeconds(text, MIN_FAST_SECONDS, MAX_FAST_SECONDS);
  const range = { min: MIN_FAST_SECONDS, max: MAX_FAST_SECONDS };
  const save = async () => {
    if (saving || value === null || value === fastSeconds) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      onSaved(await saveFastSeconds(projectId, value));
      void queryClient.invalidateQueries({ queryKey: ["project", projectId, "getFlags"] });
      setSaved(true);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Stack spacing={1}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ alignItems: { sm: "flex-start" } }}>
        <TextField
          size="small"
          label={t("flags.fastLabel")}
          value={text}
          onChange={(e) => (setText(e.target.value), setSaved(false))}
          error={value === null}
          helperText={value === null ? t("flags.fastInvalid", range) : t(local ? "flags.fastHelpLocal" : "flags.fastHelp", range)}
          slotProps={{ htmlInput: { inputMode: "numeric" } }}
          sx={{ maxWidth: { sm: 320 } }}
        />
        {/* Never disabled (a disabled button drops the keyboard focus once saved): it does nothing until there is a new value. */}
        <Button variant="contained" onClick={() => void save()} aria-disabled={saving || value === null || value === fastSeconds} sx={{ mt: { sm: 0.25 } }}>
          {t("flags.fastSave")}
        </Button>
      </Stack>
      {saved && (
        <Typography variant="body2" role="status">
          {t("flags.fastSaved")}
        </Typography>
      )}
      {error !== null && <ErrorAlert error={error} />}
    </Stack>
  );
}

/** The accuracy target of the reference plots (Setup's Quality rules): saved, the verdicts of every screen follow. */
export function AccuracyTargetField({ projectId, target, onSaved }: { projectId: string; target: number; onSaved: (target: number) => void }) {
  const t = useT();
  const [text, setText] = useState(String(target));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => setText(String(target)), [target]);
  const value = parseSeconds(text, MIN_ACCURACY_TARGET, MAX_ACCURACY_TARGET);
  const range = { min: MIN_ACCURACY_TARGET, max: MAX_ACCURACY_TARGET };
  const save = async () => {
    if (saving || value === null || value === target) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      onSaved(await saveAccuracyTarget(projectId, value));
      // The verdicts are worked out from the figures at hand: the pages showing them ask again.
      void queryClient.invalidateQueries({ queryKey: ["project", projectId, "getReference"] });
      void queryClient.invalidateQueries({ queryKey: ["project", projectId, "getProgress"] });
      setSaved(true);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Stack spacing={1}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ alignItems: { sm: "flex-start" } }}>
        <TextField
          size="small"
          label={t("accuracy.targetLabel")}
          value={text}
          onChange={(e) => (setText(e.target.value), setSaved(false))}
          error={value === null}
          helperText={value === null ? t("accuracy.targetInvalid", range) : t("accuracy.targetHelp", range)}
          slotProps={{ htmlInput: { inputMode: "numeric" } }}
          sx={{ maxWidth: { sm: 420 } }}
        />
        {/* Never disabled (a disabled button drops the keyboard focus once saved): it does nothing until there is a new value. */}
        <Button variant="contained" onClick={() => void save()} aria-disabled={saving || value === null || value === target} sx={{ mt: { sm: 0.25 } }}>
          {t("flags.fastSave")}
        </Button>
      </Stack>
      {saved && (
        <Typography variant="body2" role="status">
          {t("accuracy.targetSaved")}
        </Typography>
      )}
      {error !== null && <ErrorAlert error={error} />}
    </Stack>
  );
}

function PeopleCounts({ data, onPerson }: { data: FlagsAnswer; onPerson: (username: string) => void }) {
  const t = useT();
  const { language } = useApp();
  const kinds = FLAG_KINDS.filter((k) => data.people.some((p) => p.counts[k] > 0));
  if (data.people.length === 0) return null;
  return (
    <Box>
      <Typography variant="h3" sx={{ mb: 1 }}>
        {t("flags.byPerson")}
      </Typography>
      <TableContainer sx={tableFrame}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell>{t("flags.personColumn")}</TableCell>
              {kinds.map((k) => (
                <TableCell key={k} align="right">
                  {t(FLAG_KIND_KEYS[k])}
                </TableCell>
              ))}
              <TableCell align="right">{t("flags.totalColumn")}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {data.people.map((p) => (
              <TableRow key={p.username}>
                <TableCell>
                  <Button size="small" sx={{ minWidth: 0, p: 0, textTransform: "none" }} onClick={() => onPerson(p.username)} aria-label={t("flags.showPerson", { person: p.username })}>
                    {p.username}
                  </Button>
                </TableCell>
                {kinds.map((k) => (
                  <TableCell key={k} align="right">
                    {formatNumber(p.counts[k], language)}
                  </TableCell>
                ))}
                <TableCell align="right">{formatNumber(p.total, language)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  );
}

/**
 * The Quality tab's "Plots worth a look" (Task 5; coordinators and reviewers, never
 * collectors, never My work): plots found from how they were collected, without any
 * check. A reason to open the plot, never a verdict: nothing is blocked or changed.
 */
export function QualityFlags({ projectId, canEdit, folded = false, onDecision }: {
  projectId: string;
  canEdit: boolean;
  /** Folded to one line under its count (Review: the queue comes first) */
  folded?: boolean;
  /** A plot was decided here (so the queue and the differences on the same page show it). */
  onDecision?: (plot: string, decision: QualityDecision) => void;
}) {
  const t = useT();
  const { language } = useApp();
  // The local mode (one person): every flag is yours, so no person filter, names or counts per person.
  const local = useLocalMode();
  const perPerson = canEdit && !local;
  const [filter, setFilter] = useState<FlagsFilter>(NO_FLAGS_FILTER);
  const [page, setPage] = useState(1);
  /** Plots decided here (FlagDecision), by plot */
  const [decided, setDecided] = useState<Map<string, DecisionKind>>(new Map());
  const flags = useLoad(["project", projectId, "getFlags", filter], () => getFlags(projectId, filter));
  const { data, error, loading, reload } = flags;
  const busy = error instanceof ApiError && error.code === "busy";
  // Newer figures are being worked out (or the server is busy): ask again in a while.
  useEffect(() => {
    if (loading || !(data?.stale || busy)) return;
    return onceVisibleAfter(busy ? 15_000 : 20_000, document, reload);
  }, [loading, data?.stale, busy, reload]);

  const filtered = filter.person !== null || filter.kind !== null;
  const people = data ? [...new Set([...data.people.map((p) => p.username), ...(filter.person ? [filter.person] : [])])].sort() : [];
  const pages = data ? Math.max(1, Math.ceil(data.flags.length / FLAGS_PAGE)) : 1;
  const shown = data ? data.flags.slice((Math.min(page, pages) - 1) * FLAGS_PAGE, Math.min(page, pages) * FLAGS_PAGE) : [];
  const problems = data ? PROBLEM_KINDS.reduce((sum, k) => sum + data.counts[k], 0) : 0;

  const body = (
      <Stack spacing={2}>
        <Explain text={t(local ? "flags.explainLocal.short" : "flags.explain.short")} more={t(local ? "flags.explainLocal" : "flags.explain")} />
        {!data && loading && <Loading />}
        {busy && (
          <Alert severity="info" role="status" action={<Button color="inherit" size="small" onClick={reload}>{t("common.retry")}</Button>}>
            {t("quality.busy")}
          </Alert>
        )}
        {error !== null && !busy && <ErrorAlert error={error} onRetry={reload} />}
        {data && (
          <Box sx={{ opacity: loading ? 0.6 : 1, transition: "opacity 120ms" }} aria-busy={loading}>
            <Stack spacing={2}>
              <Threshold projectId={projectId} fastSeconds={data.fastSeconds} canEdit={canEdit} />
              {data.requiredQuestions > 0 ? (
                <Explain variant="body2" text={t("flags.requiredNote.short")} more={t("flags.requiredNote")} />
              ) : (
                <Typography variant="body2" color="text.secondary">
                  {t("flags.requiredNone")}
                </Typography>
              )}
              <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} useFlexGap sx={{ flexWrap: "wrap" }}>
                {/* Reviewers get no counts per person (Decision 10): no person filter for them. */}
                {perPerson && (
                  <SelectField label={t("answers.filterPerson")} value={filter.person ?? ALL} onChange={(v) => (setFilter({ ...filter, person: v === ALL ? null : v }), setPage(1))}>
                    <MenuItem value={ALL}>{t("answers.everyone")}</MenuItem>
                    {people.map((p) => (
                      <MenuItem key={p} value={p}>
                        {p}
                      </MenuItem>
                    ))}
                  </SelectField>
                )}
                <SelectField label={t("flags.filterKind")} value={filter.kind ?? ALL} onChange={(v) => (setFilter({ ...filter, kind: v === ALL ? null : (v as FlagKind) }), setPage(1))}>
                  <MenuItem value={ALL}>{t("flags.allKinds")}</MenuItem>
                  {FLAG_KINDS.map((k) => (
                    <MenuItem key={k} value={k}>
                      {t(FLAG_KIND_KEYS[k])}
                      {data.counts[k] > 0 ? ` (${formatNumber(data.counts[k], language)})` : ""}
                    </MenuItem>
                  ))}
                </SelectField>
                {filtered && (
                  <Button size="small" onClick={() => (setFilter(NO_FLAGS_FILTER), setPage(1))} sx={{ alignSelf: { sm: "center" } }}>
                    {t("answers.clear")}
                  </Button>
                )}
              </Stack>
              <Typography variant="body2" color="text.secondary">
                {/* Only the count is announced, when it changes: the time after it changes at each reload. */}
                <span aria-live="polite">
                  {t(filtered ? "flags.countFiltered" : "flags.count", { n: formatNumber(data.total, language), plots: formatNumber(data.plots, language) })}
                </span>
                {data.computedAt !== null && ` ${t(data.stale ? "answers.asOfStale" : "answers.asOf", { time: formatDate(data.computedAt, language) })}`}
              </Typography>
              {problems > 0 && (
                <Explain
                  variant="body2"
                  text={t(local ? "flags.problemsNoteLocal.short" : canEdit ? "flags.problemsNote.short" : "flags.problemsNoteReviewer.short")}
                  more={t(local ? "flags.problemsNoteLocal" : canEdit ? "flags.problemsNote" : "flags.problemsNoteReviewer")}
                />
              )}
              {data.flags.length === 0 ? (
                <Typography>{t(filtered ? "flags.noneFiltered" : "flags.none")}</Typography>
              ) : (
                <Box>
                  <Explain variant="body2" sx={{ mb: 1 }} text={t("flags.order.short")} more={t("flags.order")} />
                  <Stack component="ul" spacing={0.75} sx={{ m: 0, pl: 2.5 }}>
                    {shown.map((f, i) => (
                      <Box component="li" key={`${f.kind} ${f.plot} ${f.operator} ${i}`} sx={{ wordBreak: "break-word" }}>
                        <Link variant="body2" sx={{ fontWeight: 500 }} {...linkProps(pathFor({ name: "plot", projectId, plot: f.plot }))}>
                          {t("flags.plot", { plot: f.plot })}
                        </Link>
                        <Typography variant="body2" component="span" color="text.secondary">
                          {local ? "" : ` · ${f.operator}`}
                          {f.at !== null ? ` · ${formatDate(f.at, language)}` : ""}
                          {" · "}
                          {t(FLAG_KIND_KEYS[f.kind])}
                        </Typography>
                        {canEdit && !local && <FlagDecision projectId={projectId} plot={f.plot} decided={decided.get(f.plot)} onDecided={(d, saved) => (setDecided((m) => new Map(m).set(f.plot, d)), onDecision?.(f.plot, saved))} />}
                        {flagSaysMore(f.kind) && <Typography variant="body2">{flagText(t, f, language, { local })}</Typography>}
                      </Box>
                    ))}
                  </Stack>
                  {pages > 1 && (
                    <Pagination
                      count={pages}
                      page={Math.min(page, pages)}
                      onChange={(_, p) => setPage(p)}
                      sx={{ mt: 1 }}
                      getItemAriaLabel={(type, p) => (type === "page" ? t("reviewList.page", { page: String(p) }) : t(`accounts.pageNav.${type}` as MessageKey))}
                    />
                  )}
                  {data.total > data.flags.length && (
                    <Typography variant="body2" color="text.secondary">
                      {t("flags.capped", { n: formatNumber(data.flags.length, language), total: formatNumber(data.total, language) })}
                    </Typography>
                  )}
                </Box>
              )}
              {perPerson && <PeopleCounts data={data} onPerson={(username) => (setFilter({ ...filter, person: username }), setPage(1))} />}
            </Stack>
          </Box>
        )}
      </Stack>
  );
  if (folded) {
    return <FoldingCard title={data && !filtered ? t("flags.titleCount", { n: formatNumber(data.total, language) }) : t("flags.title")} anchor="quality-flags">{body}</FoldingCard>;
  }
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }} component="section" aria-labelledby="flags-title" data-setting="quality-flags">
      <Typography variant="h2" id="flags-title" sx={{ mb: 2 }}>
        {t("flags.title")}
      </Typography>
      {body}
    </Paper>
  );
}
