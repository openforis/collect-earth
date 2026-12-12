// A calculated attribute's cases in words (docs/plans/2026-12-11-calculated-and-plot-file-attributes.md, stage 1):
// "When Slope is at least 6 and less than 16 → Slight", the first that holds giving the value, "Otherwise" last. While
// the survey is edited each case's condition is changed with the builder of "shown when", its result with the control of
// its kind (one of the list's answers, a number, a text, yes or no; another answer's; an expression), and cases are
// added, moved and removed: each change saved at once, as the designer's other changes.

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import Add from "@mui/icons-material/Add";
import ArrowDownward from "@mui/icons-material/ArrowDownward";
import ArrowUpward from "@mui/icons-material/ArrowUpward";
import DeleteOutline from "@mui/icons-material/DeleteOutlined";
import PlayArrowOutlined from "@mui/icons-material/PlayArrowOutlined";
import { useId, useMemo, useState, type ReactNode } from "react";
import type { ConditionRows, DesignList, DesignQuestion, DesignTable, Formula, NewFormula } from "../api";
import { allItems, moved, removed, resultOf, sameAsCandidates, tryCases, unreachable, withCase, withCondition, withResult, type CaseCondition, type CaseResult, type TryAnswers } from "./calculatedView";
import { ExplainButton } from "./SurveyHelp";
import { ConditionDialog, ExpressionField } from "./SurveyLogic";
import { conditionWords, questionLabel, textIn, type Words } from "./surveyDesignView";
import { useDraft, useSubmit, type AddResult } from "./surveyDialogs";
import { conditionQuestions } from "./surveyLogicView";

/**
 * What a case gives, in words: an answer by its label, yes or no, a number or a text, another answer's, an expression;
 * `newList`: the list a proposal would add, not in the survey yet
 */
export function resultWords(w: Words, q: DesignQuestion, r: CaseResult, newList?: DesignList | null): ReactNode {
  const { t } = w;
  if (r.kind === "sameAs") return t("survey.cases.sameAs", { question: questionLabel(w, r.name) });
  if (r.kind === "expression") return <Box component="code" sx={{ fontFamily: "monospace", fontSize: "0.8125rem", overflowWrap: "anywhere" }}>{r.text}</Box>;
  if (q.type === "yesNo") return r.value === "true" ? t("common.yes") : t("common.no");
  const list = newList ?? (q.list ? w.lists.get(q.list) : undefined);
  if (list) {
    const found = allItems(list.items).find((x) => x.item.code === r.value);
    const label = found ? textIn(found.item.label, w.language, w.design.languages) : "";
    return label ? `${label} (${r.value})` : r.value;
  }
  return `“${r.value}”`;
}

/** A case's condition in words: "When …", the expression as written, or "Otherwise" */
export function conditionText(w: Words, f: Formula): ReactNode {
  if (!f.when) return w.t("survey.cases.otherwise");
  if (f.whenRows && f.whenRows.kind !== "advanced") return w.t("survey.cases.when", { condition: conditionWords(w, f.whenRows) });
  return (
    <>
      {w.t("survey.cases.whenWritten")}{" "}
      <Box component="code" sx={{ fontFamily: "monospace", fontSize: "0.8125rem", overflowWrap: "anywhere" }}>{f.when}</Box>
    </>
  );
}

export function CalculatedCases({ w, q, table, editable, busy, usedBy, onSave, onChange }: {
  w: Words;
  q: DesignQuestion;
  /** The table it is a column of: its conditions can name the row's answers and the plot's */
  table: DesignTable | null;
  /** While the survey is edited */
  editable: boolean;
  busy: boolean;
  /** The questions whose conditions, checks or formulas name it */
  usedBy: readonly string[];
  /** From a dialog: whether it was saved, and what to show when it was not */
  onSave: (formulas: NewFormula[]) => Promise<AddResult>;
  /** From a button (move, remove): saved at once */
  onChange: (formulas: NewFormula[]) => void;
}) {
  const { t } = w;
  const cases = q.formulas ?? [];
  const never = useMemo(() => unreachable(cases), [cases]);
  // The answers its cases already use first: a new case starts on them (the slope's classes on the slope)
  const candidates = useMemo(() => {
    const all = conditionQuestions(w.design, table, q.name);
    return [...all.filter((c) => q.uses.includes(c.name)), ...all.filter((c) => !q.uses.includes(c.name))];
  }, [w.design, table, q.name, q.uses]);
  const list = q.list ? w.lists.get(q.list) : undefined;
  const codes = useMemo(() => (list ? new Set(allItems(list.items).map((x) => x.item.code)) : null), [list]);
  /** The dialog open: a case's condition or result, or a new case (its condition first, then its result) */
  const [open, setOpen] = useState<{ part: "condition" | "result"; index: number } | { part: "newCondition" } | { part: "newResult"; condition: CaseCondition } | null>(null);
  const close = () => setOpen(null);
  const at = open && "index" in open ? cases[open.index] : undefined;
  return (
    <Box>
      <Box component="ol" sx={{ m: 0, mt: 0.5, pl: 3 }}>
        {cases.map((f, i) => (
          <Box component="li" key={i} sx={{ mb: 1 }}>
            <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
              {conditionText(w, f)} → <Box component="span" sx={{ fontWeight: 600 }}>{resultWords(w, q, resultOf(f))}</Box>
              <Box component="span" sx={{ fontFamily: "body1.fontFamily" }}>
                <ExplainButton w={w} question={q.id} which="formula" index={i} />
              </Box>
            </Typography>
            {never.has(i) && <Typography variant="caption" color="warning.dark" sx={{ display: "block" }}>{t("survey.cases.never")}</Typography>}
            {codes && f.value !== null && !codes.has(f.value) && <Typography variant="caption" color="warning.dark" sx={{ display: "block" }}>{t("survey.cases.notInList", { code: f.value })}</Typography>}
            {editable && (
              <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center", mt: 0.25 }}>
                <Button size="small" disabled={busy} onClick={() => setOpen({ part: "condition", index: i })}>{t("survey.cases.changeCondition")}</Button>
                <Button size="small" disabled={busy} onClick={() => setOpen({ part: "result", index: i })}>{t("survey.cases.changeResult")}</Button>
                <Tooltip title={t("survey.cases.up")}>
                  <span>
                    <IconButton size="small" aria-label={`${t("survey.cases.up")} ${i + 1}`} disabled={busy || i === 0} onClick={() => { const all = moved(cases, i, -1); if (all) onChange(all); }}>
                      <ArrowUpward fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
                <Tooltip title={t("survey.cases.down")}>
                  <span>
                    <IconButton size="small" aria-label={`${t("survey.cases.down")} ${i + 1}`} disabled={busy || i === cases.length - 1} onClick={() => { const all = moved(cases, i, 1); if (all) onChange(all); }}>
                      <ArrowDownward fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
                <Tooltip title={t("survey.cases.remove")}>
                  <span>
                    <IconButton size="small" aria-label={`${t("survey.cases.remove")} ${i + 1}`} disabled={busy || cases.length <= 1} onClick={() => { const all = removed(cases, i); if (all) onChange(all); }}>
                      <DeleteOutline fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
              </Stack>
            )}
          </Box>
        ))}
      </Box>
      {editable && (
        <Button size="small" startIcon={<Add />} disabled={busy} onClick={() => setOpen({ part: "newCondition" })}>
          {t("survey.cases.add")}
        </Button>
      )}
      {/* Its own answers and rows for each attribute: a panel showing another one starts afresh */}
      <TryIt key={q.id} w={w} q={q} table={table} />
      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
        {usedBy.length > 0 ? t("survey.cases.usedBy", { names: usedBy.map((n) => questionLabel(w, n)).join(", ") }) : t("survey.cases.unused")}
      </Typography>
      {open?.part === "condition" && at && (
        <ConditionDialog
          w={w}
          title={t("survey.cases.conditionTitle", { n: open.index + 1 })}
          initial={at.whenRows}
          candidates={candidates}
          allowAlways
          alwaysLabel={t("survey.cases.always")}
          node={q.id}
          onClose={close}
          onApply={(rows: ConditionRows | null) => onSave(withCondition(cases, open.index, rows ? { rows } : null))}
          onApplyText={(text) => onSave(withCondition(cases, open.index, { text }))}
        />
      )}
      {open?.part === "result" && at && (
        <ResultDialog w={w} q={q} title={t("survey.cases.resultTitle", { n: open.index + 1 })} initial={resultOf(at)} candidates={candidates} onClose={close} onApply={(r) => onSave(withResult(cases, open.index, r))} />
      )}
      {open?.part === "newCondition" && (
        <ConditionDialog
          w={w}
          title={t("survey.cases.newCondition")}
          initial={null}
          candidates={candidates}
          allowAlways
          startWithRows
          alwaysLabel={t("survey.cases.always")}
          node={q.id}
          onClose={close}
          // The condition is kept; the result is asked next, and the case saved with it
          onApply={(rows) => { setOpen({ part: "newResult", condition: rows ? { rows } : null }); return Promise.resolve({ saved: false }); }}
          onApplyText={(text) => { setOpen({ part: "newResult", condition: { text } }); return Promise.resolve({ saved: false }); }}
        />
      )}
      {open?.part === "newResult" && (
        <ResultDialog w={w} q={q} title={t("survey.cases.newResult")} initial={null} candidates={candidates} onClose={close} onApply={(r) => onSave(withCase(cases, open.condition, r))} />
      )}
    </Box>
  );
}

/**
 * The cases tried: an answer for each answer they use (a list's by its label, yes or no, a number, a text; or none),
 * and the rows of each table they read (a value of the plot reading the changes, a row reading the row before its own),
 * with the case that holds first and what it gives, worked out with Collect's rules as the form preview does
 */
export function TryIt({ w, q, table, newList, startOpen = false }: {
  w: Words;
  q: DesignQuestion;
  table: DesignTable | null;
  /** The list a proposal would add (the assistant's), not in the survey yet */
  newList?: DesignList | null;
  startOpen?: boolean;
}) {
  const { t } = w;
  const [open, setOpen] = useState(startOpen);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [rows, setRows] = useState<Record<string, Array<Record<string, string>>>>({});
  const shape = useMemo(() => tryShape(w, q, table), [w, q, table]);
  if (!q.formulas || q.formulas.length === 0) return null;
  if (!open) {
    return (
      <Button size="small" startIcon={<PlayArrowOutlined />} onClick={() => setOpen(true)}>
        {t("survey.cases.try")}
      </Button>
    );
  }
  const given: TryAnswers = {};
  for (const x of shape.inputs) given[x.name] = typedAnswer(x, answers[x.name] ?? "");
  for (const r of shape.tables) given[r.table.name] = (rows[r.table.name] ?? r.start).map((row) => Object.fromEntries(r.columns.map((c) => [c.name, typedAnswer(c, row[c.name] ?? "")])));
  const tried = tryCases(q, table ? { name: table.name, columns: new Set(table.columns.map((c) => c.name)) } : null, given);
  const field = (x: DesignQuestion, value: string, set: (v: string) => void, label: string, key: string) => {
    const list = x.list ? (w.lists.get(x.list) ?? (newList?.name === x.list ? newList : undefined)) : undefined;
    if (list || x.type === "yesNo") {
      return (
        <TextField key={key} select size="small" label={label} value={value} onChange={(e) => set(e.target.value)} sx={{ minWidth: 180 }}>
          <MenuItem value="">{t("survey.cases.tryNone")}</MenuItem>
          {list
            ? allItems(list.items).map(({ item, depth }) => (
                <MenuItem key={item.code} value={item.code} sx={{ pl: 2 + depth * 2 }}>{textIn(item.label, w.language, w.design.languages) || item.code} ({item.code})</MenuItem>
              ))
            : [
                <MenuItem key="true" value="true">{t("common.yes")}</MenuItem>,
                <MenuItem key="false" value="false">{t("common.no")}</MenuItem>,
              ]}
        </TextField>
      );
    }
    return <TextField key={key} size="small" label={label} value={value} onChange={(e) => set(e.target.value)} helperText={value.trim() === "" ? t("survey.cases.tryNone") : " "} sx={{ minWidth: 140 }} />;
  };
  return (
    <Box sx={{ mt: 1, p: 1.5, border: 1, borderColor: "divider", borderRadius: 1 }}>
      <Typography variant="subtitle2" component="h4">{t("survey.cases.try")}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{t("survey.cases.tryHelp")}</Typography>
      <Stack spacing={1.5}>
        {shape.inputs.map((x) => field(x, answers[x.name] ?? "", (v) => setAnswers((a) => ({ ...a, [x.name]: v })), questionLabel(w, x.name), x.name))}
        {shape.tables.map((r) => {
          const list = rows[r.table.name] ?? r.start;
          const setList = (next: Array<Record<string, string>>) => setRows((all) => ({ ...all, [r.table.name]: next }));
          const tableLabel = textIn(r.table.label, w.language, w.design.languages) || r.table.name;
          return (
            <Box key={r.table.name}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>{t(r.before ? "survey.cases.tryRowsBefore" : "survey.cases.tryRows", { table: tableLabel })}</Typography>
              {list.map((row, i) => (
                <Stack key={i} direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", alignItems: "flex-start", mt: 1 }}>
                  <Typography variant="body2" sx={{ pt: 1, minWidth: 56 }}>{t("survey.cases.tryRow", { n: i + 1 })}</Typography>
                  {r.columns.map((c) => field(c, row[c.name] ?? "", (v) => setList(list.map((x, j) => (j === i ? { ...x, [c.name]: v } : x))), questionLabel(w, c.name), c.name))}
                  <Tooltip title={t("survey.cases.tryRemoveRow", { n: i + 1 })}>
                    <IconButton size="small" aria-label={t("survey.cases.tryRemoveRow", { n: i + 1 })} onClick={() => setList(list.filter((_, j) => j !== i))} sx={{ mt: 0.5 }}>
                      <DeleteOutline fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </Stack>
              ))}
              <Button size="small" startIcon={<Add />} onClick={() => setList([...list, {}])}>{t("survey.cases.tryAddRow")}</Button>
            </Box>
          );
        })}
      </Stack>
      <Typography variant="body2" role="status" sx={{ mt: 1.5 }}>
        {"unsupported" in tried
          ? t("survey.cases.tryUnsupported")
          : tried.index === null
            ? t("survey.cases.tryNothing")
            : (
              <>
                {t("survey.cases.tryHolds", { n: tried.index + 1 })}{" "}
                <Box component="span" sx={{ fontWeight: 600 }}>{tried.value === null ? t("survey.cases.tryEmpty") : resultWords(w, q, { kind: "value", value: String(tried.value) }, newList)}</Box>
              </>
            )}
      </Typography>
    </Box>
  );
}

/** An answer typed in Try it as Collect compares it: a yes/no as true or false, a number as a number; "" as none */
function typedAnswer(x: DesignQuestion, raw: string): string | number | boolean | null {
  const v = raw.trim();
  if (v === "") return null;
  if (x.type === "yesNo") return v === "true";
  if (x.type === "integer" || x.type === "decimal") return Number.isFinite(Number(v)) ? Number(v) : null;
  return v;
}

/**
 * What Try it asks for: the answers the cases use one by one (the plot's, and its own row's for a column), and the
 * tables they read with the columns they use (`before`: its own table, whose rows come before its own row)
 */
function tryShape(w: Words, q: DesignQuestion, table: DesignTable | null): { inputs: DesignQuestion[]; tables: Array<{ table: DesignTable; columns: DesignQuestion[]; before: boolean; start: Array<Record<string, string>> }> } {
  const allTables = w.design.pages.flatMap((p) => p.items).filter((i): i is DesignTable => i.kind === "table");
  const read = allTables.filter((x) => q.uses.includes(x.name));
  const own = table ? new Map(table.columns.map((c) => [c.name, c])) : new Map<string, DesignQuestion>();
  const plotQuestions = new Map(questionsOfPlot(w).map((x) => [x.name, x]));
  const tables = read.map((x) => {
    const columns = x.columns.filter((c) => q.uses.includes(c.name) && c.name !== q.name);
    const before = table?.id === x.id;
    return { table: x, columns, before, start: before ? [] : [{}] };
  }).filter((x) => x.columns.length > 0);
  const inRows = new Set(tables.filter((x) => !x.before).flatMap((x) => x.columns.map((c) => c.name)));
  const inputs = q.uses
    .filter((name) => !read.some((x) => x.name === name))
    .map((name) => own.get(name) ?? plotQuestions.get(name) ?? (inRows.has(name) ? undefined : w.questions.get(name)))
    .filter((x): x is DesignQuestion => x !== undefined);
  return { inputs, tables };
}

/** The questions of the plot (not of a table): asked on its cards, from the plot file, calculated, hidden */
function questionsOfPlot(w: Words): DesignQuestion[] {
  const d = w.design;
  return [...d.pages.flatMap((p) => p.items).filter((i): i is DesignQuestion => i.kind === "question"), ...d.fromPlotFile, ...d.calculated, ...d.hidden];
}

/** What a case gives: one of the list's answers (by its label), yes or no, a number, a text; another answer's; an expression */
function ResultDialog({ w, q, title, initial, candidates, onClose, onApply }: {
  w: Words;
  q: DesignQuestion;
  title: string;
  initial: CaseResult | null;
  candidates: readonly DesignQuestion[];
  onClose: () => void;
  onApply: (r: CaseResult) => Promise<AddResult>;
}) {
  const { t } = w;
  const titleId = useId();
  const submit = useSubmit(onClose);
  const [kind, setKind] = useState<CaseResult["kind"]>(initial?.kind ?? "value");
  const [value, setValue] = useState(initial?.kind === "value" ? initial.value : "");
  const [name, setName] = useState(initial?.kind === "sameAs" ? initial.name : "");
  const [text, setText] = useState(initial?.kind === "expression" ? initial.text : "");
  const [bad, setBad] = useState(false);
  const others = useMemo(() => sameAsCandidates(q, candidates), [q, candidates]);
  const list = q.list ? w.lists.get(q.list) : undefined;
  const numeric = q.type === "integer" || q.type === "decimal";
  const result: CaseResult | null =
    kind === "value" ? (value.trim() !== "" && (!numeric || /^-?\d+(\.\d+)?$/.test(value.trim())) ? { kind, value: value.trim() } : null)
    : kind === "sameAs" ? (name ? { kind, name } : null)
    : text.trim() !== "" && !bad ? { kind, text: text.trim() } : null;
  const initialKey = JSON.stringify(initial);
  useDraft(result !== null && JSON.stringify(result) !== initialKey);
  return (
    <Dialog open onClose={submit.busy ? undefined : onClose} aria-labelledby={titleId} maxWidth="sm" fullWidth>
      <DialogTitle id={titleId}>{title}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <ToggleButtonGroup size="small" exclusive value={kind} onChange={(_, k: CaseResult["kind"] | null) => k && setKind(k)} aria-label={t("survey.cases.resultKind")}>
            <ToggleButton value="value">{list ? t("survey.cases.kind.answer") : t("survey.cases.kind.value")}</ToggleButton>
            {others.length > 0 && <ToggleButton value="sameAs">{t("survey.cases.kind.sameAs")}</ToggleButton>}
            <ToggleButton value="expression">{t("survey.cases.kind.expression")}</ToggleButton>
          </ToggleButtonGroup>
          {kind === "value" && list && (
            <TextField select label={t("survey.cases.answer")} value={value} onChange={(e) => setValue(e.target.value)}>
              {allItems(list.items).map(({ item, depth }) => (
                <MenuItem key={item.code} value={item.code} sx={{ pl: 2 + depth * 2 }}>
                  {textIn(item.label, w.language, w.design.languages) || item.code} ({item.code})
                </MenuItem>
              ))}
            </TextField>
          )}
          {kind === "value" && !list && q.type === "yesNo" && (
            <ToggleButtonGroup size="small" exclusive value={value} onChange={(_, v: string | null) => v && setValue(v)}>
              <ToggleButton value="true">{t("common.yes")}</ToggleButton>
              <ToggleButton value="false">{t("common.no")}</ToggleButton>
            </ToggleButtonGroup>
          )}
          {kind === "value" && !list && q.type !== "yesNo" && (
            <TextField
              label={numeric ? t("survey.cases.number") : t("survey.cases.text")}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              inputMode={numeric ? "decimal" : undefined}
              error={numeric && value.trim() !== "" && !/^-?\d+(\.\d+)?$/.test(value.trim())}
            />
          )}
          {kind === "sameAs" && (
            <TextField select label={t("survey.cases.otherAnswer")} value={name} onChange={(e) => setName(e.target.value)}>
              {others.map((o) => (
                <MenuItem key={o.name} value={o.name}>{questionLabel(w, o.name)}</MenuItem>
              ))}
            </TextField>
          )}
          {kind === "expression" && <ExpressionField w={w} node={q.id} kind="value" label={t("survey.formulas.expression")} value={text} onChange={setText} onBad={setBad} />}
          {kind === "expression" && <Alert severity="info">{t("survey.cases.expressionHelp")}</Alert>}
          {submit.problem}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submit.busy}>{t("common.cancel")}</Button>
        <Button variant="contained" disabled={result === null || submit.busy} onClick={() => result && void submit.run(onApply(result))}>
          {t("survey.logic.apply")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
