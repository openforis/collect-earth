// The AI assistant's help in the survey designer (docs/plans/2026-11-18-survey-designer.md, stage 4b): a rule written
// from the coordinator's words, rules suggested, a message translated, an advanced condition or formula explained;
// since 4 December 2026 also when a question is relevant (from words, suggested), a list's items (suggested, reviewed,
// described) and a question's description. The server sends the model the survey's structure only and checks every
// rule, condition and code it answers; nothing here is saved without the coordinator's "Add", "Apply" or Save.

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormGroup from "@mui/material/FormGroup";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import AutoAwesome from "@mui/icons-material/AutoAwesomeOutlined";
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { ConditionRows, DesignList, DesignListItem, DesignRule, NewRule, SuggestedRelevance, SuggestedRule, SurveyHelpAnswer, SurveyHelpInput, SurveyAskAnswer, SurveyLastReviewAnswer, SurveyOperation } from "../api";
import { ErrorAlert } from "../components/ErrorAlert";
import { useApp } from "../appContext";
import { startErrorText } from "../aiView";
import { useT } from "../i18n";
import type { MessageKey } from "../i18n";
import { conditionWords, languageNames, ruleWords, textIn, type Words } from "./surveyDesignView";
import { useDraft, useSubmit, type AddResult } from "./surveyDialogs";
import { itemDescriptionOps, itemsWithoutDescription, suggestedItemOps } from "./surveyHelpView";
import { listOptions } from "./surveyLogicView";

/** The assistant's help, when it is switched on for the project; null otherwise */
export interface SurveyHelp {
  ask: (input: SurveyHelpInput) => Promise<SurveyHelpAnswer>;
  /** The project (its review is watched from the project page too) */
  projectId: string;
  /**
   * The AI review of the whole survey started, its new messages and items written in `surveyLanguage`: the parts
   * unchanged since the last review keep its answers, unless `fresh`
   */
  review: (surveyLanguage: string, fresh?: boolean) => Promise<SurveyLastReviewAnswer>;
  /** The project's last review */
  lastReview: () => Promise<SurveyLastReviewAnswer>;
  /** A change asked for in the coordinator's words, its new texts written in `surveyLanguage` where it writes one */
  askChange: (text: string, surveyLanguage: string) => Promise<SurveyAskAnswer>;
  /** The dashboard's language: the explanations are written in it */
  language: string;
}

export const HelpContext = createContext<SurveyHelp | null>(null);

/**
 * A call that failed, in words: the assistant busy or out of its daily or monthly allowance (with when it can be used
 * again), else the error box, which names why the AI model gave no answer.
 */
export function HelpError({ error }: { error: unknown }) {
  const t = useT();
  const { language } = useApp();
  const text = startErrorText(t, error, language);
  return text ? (
    <Alert severity="warning" role="alert">
      {text}
    </Alert>
  ) : (
    <ErrorAlert error={error} />
  );
}

/** What a call is doing: waiting, its answer, or its error */
export function useCall<T>() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const run = async (call: () => Promise<T>): Promise<T | null> => {
    setBusy(true);
    setError(null);
    try {
      return await call();
    } catch (err) {
      setError(err);
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

/** Asks once, when the dialog opens: React's development double run would ask twice, and the second be refused as busy */
function useAskOnce(ask: () => void) {
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    ask();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** "Tried on the plots collected: …" */
export function flagsWords(w: Words, flagged: number, checked: number): string {
  return checked === 0 ? w.t("survey.help.flagsNone") : w.t("survey.help.flags", { count: flagged, checked });
}

/** "Tried on the plots collected: it would hide …" (a show-when) */
export function hidesWords(w: Words, hidden: number): string {
  return hidden === 0 ? w.t("survey.help.hidesNone") : w.t("survey.help.hides", { count: hidden });
}

/** What the assistant wrote from words: in the fields (written), or why not; with its effect on the plots collected */
type Written = { written: boolean; why: string; effect: string };

/** A box of the dialog: a request in words, which the assistant writes into the dialog's fields */
function DescribeInWords({ w, keys, ask }: {
  w: Words;
  keys: { label: MessageKey; help: MessageKey; button: MessageKey; written: MessageKey; cannot: MessageKey };
  ask: (help: SurveyHelp, text: string) => Promise<Written | null>;
}) {
  const help = useContext(HelpContext);
  const [text, setText] = useState("");
  const [answer, setAnswer] = useState<Written | null>(null);
  const call = useCall<Written | null>();
  if (!help) return null;
  const { t } = w;
  const write = async () => setAnswer(await call.run(() => ask(help, text.trim())));
  return (
    <Box sx={{ p: 1.5, border: 1, borderColor: "divider", borderRadius: 1 }}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ alignItems: { sm: "flex-start" } }}>
        <TextField size="small" label={t(keys.label)} value={text} onChange={(e) => setText(e.target.value)} multiline sx={{ flex: 1 }}
          helperText={t(keys.help)} slotProps={{ htmlInput: { maxLength: 600 } }} />
        <Button variant="outlined" startIcon={call.busy ? <CircularProgress size={16} /> : <AutoAwesome />} disabled={call.busy || text.trim() === ""} onClick={() => void write()}>
          {t(keys.button)}
        </Button>
      </Stack>
      {call.error !== null && <HelpError error={call.error} />}
      {answer && (
        <Alert severity={answer.written ? "info" : "warning"} sx={{ mt: 1 }}>
          {t(answer.written ? keys.written : keys.cannot, { why: answer.why })}
          {answer.written && <Box>{answer.effect}</Box>}
        </Alert>
      )}
    </Box>
  );
}

/** In the rule dialog: the rule described in words, written by the assistant into the dialog's fields */
export function DescribeRule({ w, question, onRule }: { w: Words; question: number; onRule: (rule: NewRule) => void }) {
  return (
    <DescribeInWords w={w}
      keys={{ label: "survey.help.describe", help: "survey.help.describeHelp", button: "survey.help.write", written: "survey.help.written", cannot: "survey.help.cannot" }}
      ask={async (help, text) => {
        const out = await help.ask({ task: "describe", question, text, language: help.language, surveyLanguage: w.language });
        if (out.task !== "describe") return null;
        if (out.rule) onRule(out.rule);
        return { written: out.rule !== null, why: out.why, effect: flagsWords(w, out.flagged, out.checked) };
      }} />
  );
}

/** In the relevance dialog: when it is relevant described in words, written by the assistant into the condition's rows */
export function DescribeCondition({ w, question, onCondition }: { w: Words; question: number; onCondition: (when: ConditionRows) => void }) {
  return (
    <DescribeInWords w={w}
      keys={{ label: "survey.help.describeRelevant", help: "survey.help.describeRelevantHelp", button: "survey.help.writeCondition", written: "survey.help.writtenCondition", cannot: "survey.help.cannotCondition" }}
      ask={async (help, text) => {
        const out = await help.ask({ task: "describeRelevance", question, text, language: help.language, surveyLanguage: w.language });
        if (out.task !== "describeRelevance") return null;
        if (out.when) onCondition(out.when);
        return { written: out.when !== null, why: out.why, effect: hidesWords(w, out.hidden) };
      }} />
  );
}

/** A suggestion as the dialog lists it: the question, what it does in words, why, its effect, and the change it makes */
interface Suggestion {
  questionName: string;
  words: string;
  why: string;
  effect: string;
  ops: SurveyOperation[];
}

const SUGGEST_KEYS = {
  rules: { title: "survey.help.suggestTitle", none: "survey.help.suggestNone", add: "survey.help.add", added: "survey.help.added" },
  relevance: { title: "survey.help.suggestRelevantTitle", none: "survey.help.suggestRelevantNone", add: "survey.help.addRelevant", added: "survey.help.applied" },
} as const satisfies Record<string, Record<string, MessageKey>>;

/**
 * Rules (or show-whens) the assistant suggests for the survey, each tried on the plots collected, added one by one:
 * one save at a time, marked Added once saved; a save that fails says so here
 */
export function SuggestRulesDialog({ w, kind = "rules", onClose, onAdd }: {
  w: Words;
  kind?: "rules" | "relevance";
  onClose: () => void;
  onAdd: (ops: SurveyOperation[]) => Promise<{ saved: boolean; problem?: ReactNode }>;
}) {
  const help = useContext(HelpContext);
  const titleId = useId();
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [added, setAdded] = useState<Set<number>>(new Set());
  /** The suggestion being saved */
  const [saving, setSaving] = useState<number | null>(null);
  const [problem, setProblem] = useState<{ index: number; node: ReactNode } | null>(null);
  const add = async (i: number, s: Suggestion) => {
    setSaving(i);
    setProblem(null);
    const result = await onAdd(s.ops);
    setSaving(null);
    if (result.saved) setAdded((before) => new Set([...before, i]));
    else if (result.problem) setProblem({ index: i, node: result.problem });
  };
  const call = useCall<SurveyHelpAnswer>();
  const { t } = w;
  const keys = SUGGEST_KEYS[kind];
  useAskOnce(() => {
    if (!help) return;
    void call.run(() => help.ask({ task: kind === "rules" ? "suggest" : "suggestRelevance", language: help.language, surveyLanguage: w.language })).then((out) => {
      if (out?.task === "suggest") {
        setSuggestions(out.suggestions.map((s: SuggestedRule) => ({ questionName: s.questionName, words: ruleWords(w, s.rule as DesignRule), why: s.why, effect: flagsWords(w, s.flagged, s.checked), ops: [{ op: "addRule", id: s.question, rule: s.rule }] })));
      }
      if (out?.task === "suggestRelevance") {
        setSuggestions(out.suggestions.map((s: SuggestedRelevance) => ({ questionName: s.questionName, words: t("survey.shownWhen", { condition: conditionWords(w, s.when) }), why: s.why, effect: hidesWords(w, s.hidden), ops: [{ op: "setShownWhen", id: s.question, when: s.when }] })));
      }
    });
  });
  const label = (name: string) => {
    const q = w.questions.get(name);
    return (q && textIn(q.label, w.language, w.design.languages)) || name;
  };
  return (
    <Dialog open onClose={saving !== null ? undefined : onClose} aria-labelledby={titleId} maxWidth="md" fullWidth>
      <DialogTitle id={titleId}>{t(keys.title)}</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5}>
          <Typography variant="body2" color="text.secondary">{t("survey.help.note")}</Typography>
          {call.busy && <Working w={w} />}
          {call.error !== null && <HelpError error={call.error} />}
          {suggestions && suggestions.length === 0 && <Typography>{t(keys.none)}</Typography>}
          {suggestions?.map((s, i) => (
            <Box key={i} sx={{ p: 1.5, border: 1, borderColor: "divider", borderRadius: 1 }}>
              <Typography sx={{ fontWeight: 600 }}>{label(s.questionName)}</Typography>
              <Typography variant="body2">{s.words}</Typography>
              {s.why && <Typography variant="body2" color="text.secondary">{s.why}</Typography>}
              <Typography variant="body2" color="text.secondary">{s.effect}</Typography>
              <Button size="small" sx={{ mt: 0.5 }} variant={added.has(i) ? "text" : "outlined"} disabled={added.has(i) || saving !== null}
                startIcon={saving === i ? <CircularProgress size={14} /> : undefined}
                onClick={() => void add(i, s)}>
                {added.has(i) ? t(keys.added) : t(keys.add)}
              </Button>
              {problem?.index === i && <Box sx={{ mt: 1 }}>{problem.node}</Box>}
            </Box>
          ))}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving !== null}>{t("survey.edit.done")}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** A rule's message in the survey's other languages: the assistant's translations, changed if needed, then saved */
export function TranslateDialog({ w, message, onClose, onApply }: {
  w: Words;
  /** The message by language */
  message: Record<string, string>;
  onClose: () => void;
  /** Saved: the dialog closes once it is, and keeps the texts when it is not */
  onApply: (texts: Record<string, string>) => Promise<AddResult>;
}) {
  const help = useContext(HelpContext);
  const titleId = useId();
  const from = message[w.language] ? w.language : (w.design.languages.find((l) => message[l]) ?? w.language);
  const to = w.design.languages.filter((l) => l !== from);
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries(to.map((l) => [l, message[l] ?? ""])));
  const call = useCall<SurveyHelpAnswer>();
  const submit = useSubmit(onClose);
  const changed = Object.fromEntries(Object.entries(texts).filter(([l, v]) => v.trim() !== "" && v !== (message[l] ?? "")));
  useDraft(Object.keys(changed).length > 0);
  const { t } = w;
  const { language: uiLanguage } = useApp();
  const names = useMemo(() => languageNames(uiLanguage), [uiLanguage]);
  useAskOnce(() => {
    if (!help || !message[from]) return;
    void call.run(() => help.ask({ task: "translate", text: message[from], from, to, language: help.language })).then((out) => {
      if (out?.task === "translate") setTexts((before) => ({ ...before, ...out.translations }));
    });
  });
  return (
    <Dialog open onClose={submit.busy ? undefined : onClose} aria-labelledby={titleId} maxWidth="sm" fullWidth>
      <DialogTitle id={titleId}>{t("survey.help.translateTitle")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Typography variant="body2">“{message[from]}” ({names(from)})</Typography>
          {call.busy && (
            <Stack direction="row" spacing={1} sx={{ alignItems: "center" }} role="status">
              <CircularProgress size={20} />
              <Typography>{t("survey.help.working")}</Typography>
            </Stack>
          )}
          {call.error !== null && <HelpError error={call.error} />}
          {to.map((l) => (
            <TextField key={l} label={names(l)} value={texts[l] ?? ""} multiline disabled={call.busy} onChange={(e) => setTexts({ ...texts, [l]: e.target.value })} slotProps={{ htmlInput: { lang: l } }} />
          ))}
          {submit.problem}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submit.busy}>{t("common.cancel")}</Button>
        <Button variant="contained" disabled={call.busy || submit.busy} onClick={() => void submit.run(Object.keys(changed).length > 0 ? onApply(changed) : Promise.resolve({ saved: true }))}>
          {t("survey.logic.apply")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** "Explain": an advanced condition, rule or formula of a question, in the assistant's plain words */
export function ExplainButton({ w, question, which, index }: { w: Words; question: number; which: "shownWhen" | "required" | "rule" | "formula"; index?: number }) {
  const help = useContext(HelpContext);
  const [text, setText] = useState<string | null>(null);
  const call = useCall<SurveyHelpAnswer>();
  if (!help) return null;
  return (
    <Box component="span" sx={{ display: "block" }}>
      {text === null && (
        <Button size="small" startIcon={call.busy ? <CircularProgress size={14} /> : <AutoAwesome fontSize="small" />} disabled={call.busy} sx={{ py: 0 }}
          onClick={() =>
            void call.run(() => help.ask({ task: "explain", question, which, ...(index !== undefined ? { index } : {}), language: help.language })).then((out) => {
              if (out?.task === "explain") setText(out.text);
            })
          }>
          {w.t("survey.help.explain")}
        </Button>
      )}
      {text !== null && (
        <Typography component="span" variant="body2" sx={{ display: "block", fontStyle: "italic" }}>
          {text}
        </Typography>
      )}
      {call.error !== null && <HelpError error={call.error} />}
    </Box>
  );
}

/** "The assistant is working…" */
export function Working({ w }: { w: Words }) {
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: "center" }} role="status">
      <CircularProgress size={20} />
      <Typography>{w.t("survey.help.working")}</Typography>
    </Stack>
  );
}

/** Beside a question's description: the assistant's draft put in the field as if typed, waiting for Save */
export function WriteDescription({ w, question, written, onText }: {
  w: Words;
  question: number;
  /** The field holds a description: the button asks for it to be rewritten */
  written: boolean;
  onText: (text: string) => void;
}) {
  const help = useContext(HelpContext);
  const [none, setNone] = useState(false);
  const call = useCall<SurveyHelpAnswer>();
  if (!help) return null;
  const write = async () => {
    const out = await call.run(() => help.ask({ task: "writeDescription", question, language: help.language, surveyLanguage: w.language }));
    if (out?.task !== "writeDescription") return;
    setNone(out.text === "");
    if (out.text) onText(out.text);
  };
  return (
    <Box>
      <Button size="small" startIcon={call.busy ? <CircularProgress size={14} /> : <AutoAwesome fontSize="small" />} disabled={call.busy} onClick={() => void write()}>
        {w.t(written ? "survey.help.rewrite" : "survey.help.description")}
      </Button>
      {none && <Alert severity="warning" sx={{ mt: 0.5 }}>{w.t("survey.help.descriptionNone")}</Alert>}
      {call.error !== null && <HelpError error={call.error} />}
    </Box>
  );
}

/** A code list's help from the assistant: items suggested, the list reviewed, the items' missing descriptions drafted */
export function ListHelp({ w, list, busy, onSave }: {
  w: Words;
  list: DesignList;
  busy: boolean;
  /** Saved: the dialog closes once it is, and keeps what was chosen when it is not */
  onSave: (ops: SurveyOperation[]) => Promise<AddResult>;
}) {
  const help = useContext(HelpContext);
  const [open, setOpen] = useState<"items" | "review" | "descriptions" | null>(null);
  if (!help) return null;
  const { t } = w;
  const name = textIn(list.label, w.language, w.design.languages) || list.name;
  const missing = itemsWithoutDescription(list.items, w.language);
  const close = () => setOpen(null);
  return (
    <>
      <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", mt: 1 }}>
        <Button size="small" variant="outlined" startIcon={<AutoAwesome />} disabled={busy} onClick={() => setOpen("items")}>{t("survey.help.items")}</Button>
        <Button size="small" variant="outlined" startIcon={<AutoAwesome />} disabled={busy} onClick={() => setOpen("review")}>{t("survey.help.review")}</Button>
        {missing.length > 0 && (
          <Button size="small" variant="outlined" startIcon={<AutoAwesome />} disabled={busy} onClick={() => setOpen("descriptions")}>{t("survey.help.itemDescriptions")}</Button>
        )}
      </Stack>
      {open === "items" && <SuggestItemsDialog w={w} list={list} name={name} onClose={close} onSave={onSave} />}
      {open === "review" && <ReviewListDialog w={w} list={list} name={name} onClose={close} />}
      {open === "descriptions" && <ItemDescriptionsDialog w={w} list={list} name={name} onClose={close} onSave={onSave} />}
    </>
  );
}

const itemName = (w: Words, i: DesignListItem) => `${textIn(i.label, w.language, w.design.languages) || i.code} (${i.code})`;

/** Items the assistant proposes for a list (or under one of its items), ticked to be added in one save */
function SuggestItemsDialog({ w, list, name, onClose, onSave }: { w: Words; list: DesignList; name: string; onClose: () => void; onSave: (ops: SurveyOperation[]) => Promise<AddResult> }) {
  const help = useContext(HelpContext)!;
  const titleId = useId();
  const [text, setText] = useState("");
  /** The item they go under; "" for the list's first level */
  const [under, setUnder] = useState("");
  const [answer, setAnswer] = useState<Extract<SurveyHelpAnswer, { task: "suggestItems" }> | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const call = useCall<SurveyHelpAnswer>();
  const submit = useSubmit(onClose);
  useDraft(ticked.size > 0);
  const { t } = w;
  const options = listOptions(list.items);
  const ask = async () => {
    const out = await call.run(() =>
      help.ask({ task: "suggestItems", list: list.name, ...(under ? { under } : {}), ...(text.trim() ? { text: text.trim() } : {}), language: help.language, surveyLanguage: w.language }),
    );
    if (out?.task !== "suggestItems") return;
    setAnswer(out);
    setTicked(new Set());
  };
  const chosen = answer?.items.filter((i) => ticked.has(i.code)) ?? [];
  const tick = (code: string, on: boolean) => setTicked((before) => new Set(on ? [...before, code] : [...before].filter((c) => c !== code)));
  return (
    <Dialog open onClose={submit.busy ? undefined : onClose} aria-labelledby={titleId} maxWidth="md" fullWidth>
      <DialogTitle id={titleId}>{t("survey.help.itemsTitle", { list: name })}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Typography variant="body2" color="text.secondary">{t("survey.help.note")}</Typography>
          <TextField size="small" label={t("survey.help.itemsWhat")} value={text} onChange={(e) => setText(e.target.value)} helperText={t("survey.help.itemsWhatHelp")}
            slotProps={{ htmlInput: { maxLength: 600 } }} />
          {options.length > 0 && (
            <TextField select size="small" label={t("survey.help.itemsWhere")} value={under} onChange={(e) => setUnder(e.target.value)}
              slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
              <MenuItem value="">{t("survey.help.itemsTop")}</MenuItem>
              {options.map((i) => (
                <MenuItem key={i.code} value={i.code}>{t("survey.help.itemsUnder", { item: itemName(w, i) })}</MenuItem>
              ))}
            </TextField>
          )}
          <Box>
            <Button variant="outlined" startIcon={call.busy ? <CircularProgress size={16} /> : <AutoAwesome />} disabled={call.busy || submit.busy} onClick={() => void ask()}>
              {t("survey.help.items")}
            </Button>
          </Box>
          {call.busy && <Working w={w} />}
          {call.error !== null && <HelpError error={call.error} />}
          {answer && answer.items.length === 0 && <Alert severity="info">{t("survey.help.itemsNone", { why: answer.why })}</Alert>}
          {answer && answer.items.length > 0 && (
            <FormGroup>
              {answer.items.map((i) => (
                <FormControlLabel key={i.code} sx={{ alignItems: "flex-start", my: 0.5 }}
                  control={<Checkbox checked={ticked.has(i.code)} onChange={(e) => tick(i.code, e.target.checked)} sx={{ pt: 0.25 }} />}
                  label={
                    <Box>
                      <Typography lang={w.language}>{i.label} ({i.code})</Typography>
                      {i.description && <Typography variant="body2" color="text.secondary" lang={w.language}>{i.description}</Typography>}
                    </Box>
                  } />
              ))}
            </FormGroup>
          )}
          {submit.problem}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submit.busy}>{t("common.cancel")}</Button>
        <Button variant="contained" disabled={chosen.length === 0 || call.busy || submit.busy}
          onClick={() => void submit.run(onSave(suggestedItemOps(list.name, chosen, w.language, under || undefined)))}>
          {t("survey.help.itemsAdd", { count: chosen.length })}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** The assistant's review of a list, in words: nothing is changed */
function ReviewListDialog({ w, list, name, onClose }: { w: Words; list: DesignList; name: string; onClose: () => void }) {
  const help = useContext(HelpContext)!;
  const titleId = useId();
  const [findings, setFindings] = useState<Array<{ text: string; codes: string[] }> | null>(null);
  const call = useCall<SurveyHelpAnswer>();
  const { t } = w;
  useAskOnce(() => {
    void call.run(() => help.ask({ task: "reviewList", list: list.name, language: help.language, surveyLanguage: w.language })).then((out) => {
      if (out?.task === "reviewList") setFindings(out.findings);
    });
  });
  const items = new Map(listOptions(list.items).map((i) => [i.code, i]));
  return (
    <Dialog open onClose={onClose} aria-labelledby={titleId} maxWidth="sm" fullWidth>
      <DialogTitle id={titleId}>{t("survey.help.reviewTitle", { list: name })}</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5}>
          <Typography variant="body2" color="text.secondary">{t("survey.help.reviewNote")}</Typography>
          {call.busy && <Working w={w} />}
          {call.error !== null && <HelpError error={call.error} />}
          {findings && findings.length === 0 && <Typography>{t("survey.help.reviewNone")}</Typography>}
          {findings && findings.length > 0 && (
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
              {findings.map((f, i) => (
                <Typography component="li" key={i} sx={{ mb: 1 }}>
                  {f.text}
                  {f.codes.length > 0 && (
                    <Typography component="span" variant="body2" color="text.secondary" sx={{ display: "block" }}>
                      {t("survey.help.reviewItems", { items: f.codes.map((c) => (items.has(c) ? itemName(w, items.get(c)!) : c)).join(", ") })}
                    </Typography>
                  )}
                </Typography>
              ))}
            </Box>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("survey.edit.done")}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** Descriptions drafted for the items with none in the language being edited, each changed or unticked before it is kept */
function ItemDescriptionsDialog({ w, list, name, onClose, onSave }: { w: Words; list: DesignList; name: string; onClose: () => void; onSave: (ops: SurveyOperation[]) => Promise<AddResult> }) {
  const help = useContext(HelpContext)!;
  const titleId = useId();
  const [texts, setTexts] = useState<Record<string, string> | null>(null);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const call = useCall<SurveyHelpAnswer>();
  const submit = useSubmit(onClose);
  const kept = Object.fromEntries(Object.entries(texts ?? {}).filter(([code]) => !left.has(code)));
  useDraft(Object.keys(kept).length > 0);
  const { t } = w;
  const { language: uiLanguage } = useApp();
  const names = useMemo(() => languageNames(uiLanguage), [uiLanguage]);
  useAskOnce(() => {
    void call.run(() => help.ask({ task: "describeItems", list: list.name, language: help.language, surveyLanguage: w.language })).then((out) => {
      if (out?.task === "describeItems") setTexts(out.descriptions);
    });
  });
  const items = new Map(listOptions(list.items).map((i) => [i.code, i]));
  return (
    <Dialog open onClose={submit.busy ? undefined : onClose} aria-labelledby={titleId} maxWidth="md" fullWidth>
      <DialogTitle id={titleId}>{t("survey.help.itemDescriptionsTitle", { list: name })}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Typography variant="body2" color="text.secondary">{t("survey.help.itemDescriptionsHelp", { language: names(w.language) })}</Typography>
          {call.busy && <Working w={w} />}
          {call.error !== null && <HelpError error={call.error} />}
          {texts && Object.keys(texts).length === 0 && <Typography>{t("survey.help.descriptionNone")}</Typography>}
          {texts &&
            Object.entries(texts).map(([code, text]) => {
              const label = items.has(code) ? itemName(w, items.get(code)!) : code;
              return (
                <Stack key={code} direction="row" spacing={1} sx={{ alignItems: "flex-start" }}>
                  <Checkbox checked={!left.has(code)} sx={{ mt: 0.5 }} slotProps={{ input: { "aria-label": t("survey.help.itemDescriptionKeep", { item: label }) } }}
                    onChange={(e) => setLeft((before) => new Set(e.target.checked ? [...before].filter((c) => c !== code) : [...before, code]))} />
                  <TextField label={label} value={text} multiline fullWidth disabled={left.has(code)} onChange={(e) => setTexts({ ...texts, [code]: e.target.value })}
                    slotProps={{ htmlInput: { lang: w.language } }} />
                </Stack>
              );
            })}
          {submit.problem}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submit.busy}>{t("common.cancel")}</Button>
        <Button variant="contained" disabled={itemDescriptionOps(list.name, kept, w.language).length === 0 || call.busy || submit.busy}
          onClick={() => void submit.run(onSave(itemDescriptionOps(list.name, kept, w.language)))}>
          {t("survey.help.itemDescriptionsKeep")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
