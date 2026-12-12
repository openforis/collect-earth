// The AI assistant writes a calculated attribute from the coordinator's words (stage 4 of
// docs/plans/2026-12-11-calculated-and-plot-file-attributes.md): the cases of one that exists, or a new one with its
// type and list. The server sends the model the survey's structure only, checks each case as a coordinator's change and
// answers the attribute as it would be; here its cases are shown in words and tried on the assistant's examples and on
// the coordinator's own answers. Nothing is saved until "Replace the cases" or "Add it".

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import AutoAwesome from "@mui/icons-material/AutoAwesomeOutlined";
import { useContext, useId, useMemo, useState, type ReactNode } from "react";
import type { CalculatedProposal, DesignList, DesignQuestion, DesignTable, SurveyHelpAnswer, SurveyOperation } from "../api";
import { allItems, resultOf, tryCases, unreachable } from "./calculatedView";
import { conditionText, resultWords, TryIt } from "./CalculatedCases";
import { HelpContext, HelpError, useCall, Working } from "./SurveyHelp";
import { questionLabel, textIn, type Words } from "./surveyDesignView";
import { useDraft, useSubmit, type AddResult } from "./surveyDialogs";
import type { MessageKey } from "../i18n";

type Scalar = string | number | boolean;
type Example = CalculatedProposal["examples"][number];

/** An example in words: its answers, and a table's rows ("Change: row 1 (Year of change: 2020; …), row 2 (…)") */
function exampleWords(w: Words, e: Example, newList: DesignList | null): string {
  const tables = new Map(w.design.pages.flatMap((p) => p.items).filter((i): i is DesignTable => i.kind === "table").map((t) => [t.name, t]));
  return Object.entries(e)
    .map(([name, value]) => {
      if (!Array.isArray(value)) return answerWords(w, name, value, newList);
      const table = tables.get(name);
      const label = (table && textIn(table.label, w.language, w.design.languages)) || name;
      const rows = value.map((row, i) => `${w.t("survey.cases.tryRow", { n: i + 1 })} (${Object.entries(row).map(([n, v]) => answerWords(w, n, v, newList)).join("; ")})`);
      return `${label}: ${rows.length > 0 ? rows.join(", ") : w.t("survey.assist.noRow")}`;
    })
    .join("; ");
}

/** An answer of an example in words: a list's by its label, yes or no, a number or a text */
function answerWords(w: Words, name: string, value: Scalar, newList: DesignList | null): string {
  const q = w.questions.get(name);
  const list = q?.list ? (w.lists.get(q.list) ?? (newList?.name === q.list ? newList : undefined)) : undefined;
  let text = String(value);
  if (q?.type === "yesNo") text = value === true || value === "true" ? w.t("common.yes") : w.t("common.no");
  else if (list) {
    const found = allItems(list.items).find((x) => x.item.code === String(value));
    const label = found ? textIn(found.item.label, w.language, w.design.languages) : "";
    if (label) text = label;
  }
  return `${questionLabel(w, name)}: ${text}`;
}

/** The assistant's proposal: the new attribute, its cases in words, those left out, and its examples tried */
function ProposalView({ w, p, table, isNew }: { w: Words; p: CalculatedProposal; table: DesignTable | null; isNew: boolean }) {
  const { t } = w;
  const q = p.question;
  const cases = q.formulas ?? [];
  const never = useMemo(() => unreachable(cases), [cases]);
  const own = useMemo(() => (table ? { name: table.name, columns: new Set(table.columns.map((c) => c.name)) } : null), [table]);
  const listLabel = (l: DesignList) => textIn(l.label, w.language, w.design.languages) || l.name;
  const existingList = q.list && !p.list ? w.lists.get(q.list) : undefined;
  const tried = (answers: Example): ReactNode => {
    const out = tryCases(q, own, answers);
    if ("unsupported" in out) return t("survey.cases.tryUnsupported");
    if (out.index === null) return t("survey.cases.tryNothing");
    return (
      <>
        {t("survey.cases.tryHolds", { n: out.index + 1 })}{" "}
        <Box component="span" sx={{ fontWeight: 600 }}>{out.value === null ? t("survey.cases.tryEmpty") : resultWords(w, q, { kind: "value", value: String(out.value) }, p.list)}</Box>
      </>
    );
  };
  return (
    <Stack spacing={1.5}>
      {isNew && (
        <Box>
          <Typography lang={w.language}>
            {t("survey.assist.attribute", { label: textIn(q.label, w.language, w.design.languages) || q.name, type: t(`survey.type.${q.type}` as MessageKey) })}
          </Typography>
          {p.list && (
            <Typography variant="body2" color="text.secondary" lang={w.language}>
              {t("survey.assist.newList", { items: p.list.items.map((i) => `${textIn(i.label, w.language, w.design.languages) || i.code} (${i.code})`).join(", ") })}
            </Typography>
          )}
          {existingList && <Typography variant="body2" color="text.secondary">{t("survey.assist.list", { list: listLabel(existingList) })}</Typography>}
        </Box>
      )}
      <Box>
        <Typography variant="subtitle2" component="h3">{t("survey.assist.cases")}</Typography>
        <Box component="ol" sx={{ m: 0, mt: 0.5, pl: 3 }}>
          {cases.map((f, i) => (
            <Box component="li" key={i} sx={{ mb: 0.5 }}>
              <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
                {conditionText(w, f)} → <Box component="span" sx={{ fontWeight: 600 }}>{resultWords(w, q, resultOf(f), p.list)}</Box>
              </Typography>
              {never.has(i) && <Typography variant="caption" color="warning.dark" sx={{ display: "block" }}>{t("survey.cases.never")}</Typography>}
            </Box>
          ))}
        </Box>
      </Box>
      {p.dropped.length > 0 && (
        <Alert severity="warning">
          {t("survey.assist.dropped")}
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {p.dropped.map((d) => <li key={d.case}>{t("survey.assist.droppedCase", { n: d.case, reason: d.reason })}</li>)}
          </Box>
        </Alert>
      )}
      {p.examples.length > 0 && (
        <Box>
          <Typography variant="subtitle2" component="h3">{t("survey.assist.examples")}</Typography>
          <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 3 }}>
            {p.examples.map((e, i) => (
              <Box component="li" key={i}>
                <Typography variant="body2">
                  {exampleWords(w, e, p.list)} → {tried(e)}
                </Typography>
              </Box>
            ))}
          </Box>
        </Box>
      )}
      <TryIt w={w} q={q} table={table} newList={p.list} />
    </Stack>
  );
}

/**
 * "Describe what to work out": the assistant writes the cases of a calculated attribute (`question`), or a new one
 * going on the card `page` or in the table `table`; the coordinator sees them in words, tries them, and saves them
 */
export function WriteCalculatedDialog({ w, question, page, table, onClose, onApply }: {
  w: Words;
  question?: DesignQuestion;
  page?: string;
  /** The table it is a column of, or goes in: its cases can name the row's answers */
  table: DesignTable | null;
  onClose: () => void;
  onApply: (ops: SurveyOperation[]) => Promise<AddResult>;
}) {
  const help = useContext(HelpContext)!;
  const { t } = w;
  const titleId = useId();
  const [text, setText] = useState("");
  const [answer, setAnswer] = useState<Extract<SurveyHelpAnswer, { task: "writeCalculated" }> | null>(null);
  const call = useCall<SurveyHelpAnswer>();
  const submit = useSubmit(onClose);
  const proposal = answer?.proposal ?? null;
  useDraft(proposal !== null || text.trim() !== "");
  const label = question ? textIn(question.label, w.language, w.design.languages) || question.name : "";
  const ask = async () => {
    const where = question ? { question: question.id } : table ? { table: table.id } : { page };
    const out = await call.run(() => help.ask({ task: "writeCalculated", text: text.trim(), ...where, language: help.language, surveyLanguage: w.language }));
    if (out?.task === "writeCalculated") setAnswer(out);
  };
  return (
    <Dialog open onClose={submit.busy ? undefined : onClose} aria-labelledby={titleId} maxWidth="md" fullWidth>
      <DialogTitle id={titleId}>{question ? t("survey.assist.title", { label }) : t("survey.assist.titleNew")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Typography variant="body2" color="text.secondary">{t("survey.assist.note")}</Typography>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ alignItems: { sm: "flex-start" } }}>
            <TextField size="small" label={t("survey.assist.what")} value={text} onChange={(e) => setText(e.target.value)} multiline minRows={2} sx={{ flex: 1 }}
              helperText={t("survey.assist.whatHelp")} slotProps={{ htmlInput: { maxLength: 600 } }} autoFocus />
            <Button variant="outlined" startIcon={call.busy ? <CircularProgress size={16} /> : <AutoAwesome />} disabled={call.busy || submit.busy || text.trim() === ""} onClick={() => void ask()}>
              {t("survey.assist.write")}
            </Button>
          </Stack>
          {call.busy && <Working w={w} />}
          {call.error !== null && <HelpError error={call.error} />}
          {answer && !proposal && <Alert severity="warning">{t("survey.assist.cannot", { why: answer.why })}</Alert>}
          {answer && proposal && (
            <>
              {answer.why && <Alert severity="info">{answer.why}</Alert>}
              {question && question.formulas && question.formulas.length > 0 && (
                <Typography variant="body2" color="text.secondary">{t("survey.assist.replacing", { count: question.formulas.length })}</Typography>
              )}
              <ProposalView w={w} p={proposal} table={table} isNew={!question} />
            </>
          )}
          {submit.problem}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submit.busy}>{t("common.cancel")}</Button>
        <Button variant="contained" disabled={!proposal || call.busy || submit.busy} onClick={() => proposal && void submit.run(onApply(proposal.operations))}>
          {question ? t("survey.assist.replace") : t("survey.assist.add")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
