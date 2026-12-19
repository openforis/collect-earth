// The AI assistant writes new attributes from the coordinator's words: one ("Describe it in your words", in the dialog
// adding an attribute), or a section of the form, with an entity when its attributes repeat ("Describe a section", on a
// card). The server sends the model the survey's structure only, checks each part as a coordinator's change and answers
// the attributes as they would be; here they are said in words, with what was left out. Nothing is saved until "Add".
// Its changes name the ids the new nodes take on the survey they were written on: they are added only on that one.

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
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import AutoAwesome from "@mui/icons-material/AutoAwesomeOutlined";
import { useContext, useId, useState } from "react";
import type { DesignQuestion, DesignTable, QuestionsProposal, SurveyHelpAnswer, SurveyOperation } from "../api";
import { HelpContext, HelpError, useCall, Working } from "./SurveyHelp";
import { conditionWords, textIn, TYPE_KEYS, type Words } from "./surveyDesignView";
import { proposalWords, questionLines } from "./questionsView";
import { useDraft, useSubmit, type AddResult } from "./surveyDialogs";
import type { MessageKey } from "../i18n";

function ProposalView({ w, p, table }: { w: Words; p: QuestionsProposal; table: DesignTable | null }) {
  const pw = proposalWords(w, p);
  const { t } = w;
  const local = (text: DesignQuestion["label"]) => textIn(text, w.language, w.design.languages);
  const newLists = new Set(p.lists.map((l) => l.name));
  const columns = new Set([...(p.table?.columns ?? []), ...(table?.columns ?? [])].map((c) => c.name));
  const tableLabel = p.table ? local(p.table.label) || p.table.name : table ? local(table.label) || table.name : "";
  const rowsList = p.table?.rowsList ? pw.lists.get(p.table.rowsList) : undefined;
  return (
    <Stack spacing={1.5}>
      {p.card && <Typography variant="subtitle1" component="h3" lang={w.language} sx={{ fontWeight: 600 }}>{t("survey.write.card", { label: p.card.label })}</Typography>}
      {p.table && (
        <Box>
          <Typography lang={w.language} sx={{ fontWeight: 600 }}>{t("survey.write.entity", { label: tableLabel })}</Typography>
          <Typography variant="body2" color="text.secondary" lang={w.language}>
            {rowsList ? t("survey.table.table", { list: local(rowsList.label) || rowsList.name }) : t("survey.table.tableFree")}
          </Typography>
          {p.table.shownWhen && (
            <Typography variant="body2" color="text.secondary">{t("survey.shownWhen", { condition: conditionWords(pw, p.table.shownWhen) })}</Typography>
          )}
        </Box>
      )}
      <Box component="ol" sx={{ m: 0, pl: 3 }}>
        {p.questions.map((q) => (
          <Box component="li" key={q.name} sx={{ mb: 1 }}>
            <Typography lang={w.language}>
              {t("survey.assist.attribute", { label: local(q.label) || q.name, type: t(TYPE_KEYS[q.type] as MessageKey) })}
            </Typography>
            {columns.has(q.name) && tableLabel && <Typography variant="body2" color="text.secondary">{t("survey.write.column", { table: tableLabel })}</Typography>}
            {questionLines(pw, q, newLists).map((line, i) => (
              <Typography key={i} variant="body2" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>{line}</Typography>
            ))}
          </Box>
        ))}
      </Box>
      {p.dropped.length > 0 && (
        <Alert severity="warning">
          {t("survey.write.dropped")}
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {p.dropped.map((d, i) => (
              <li key={i}>{t("survey.write.droppedPart", { what: t(`survey.write.part.${d.part}` as MessageKey, { label: d.label }), reason: d.reason })}</li>
            ))}
          </Box>
        </Alert>
      )}
    </Stack>
  );
}

/**
 * "Describe it in your words" (one attribute, `scope` "attribute") or "Describe a section" ("section"): on the card
 * `page`, or as columns of the entity `table`, before the attribute `before` or last. `revision`: the survey's now,
 * which the proposal must have been written on to be added.
 */
export function WriteQuestionsDialog({ w, scope, page, newCard = false, table, before, revision, onClose, onApply }: {
  w: Words;
  scope: "attribute" | "section";
  /** The card; a section with none goes on a new card, the form's last */
  page: string | null;
  /** A section: on a new card after `page` at first (changed in the dialog, what was written for the other is put away) */
  newCard?: boolean;
  table: DesignTable | null;
  before?: number;
  revision: string | null;
  onClose: () => void;
  onApply: (ops: SurveyOperation[]) => Promise<AddResult>;
}) {
  const help = useContext(HelpContext)!;
  const { t } = w;
  const titleId = useId();
  const [text, setText] = useState("");
  const [onNewCard, setOnNewCard] = useState(newCard || page === null);
  const pageLabel = page ? textIn(w.design.pages.find((x) => x.name === page)?.label ?? w.design.emptyPages.find((x) => x.name === page)?.label ?? {}, w.language, w.design.languages) || page : "";
  const [answer, setAnswer] = useState<Extract<SurveyHelpAnswer, { task: "writeQuestions" }> | null>(null);
  const call = useCall<SurveyHelpAnswer>();
  const submit = useSubmit(onClose);
  const proposal = answer?.proposal ?? null;
  useDraft(proposal !== null || text.trim() !== "");
  const stale = proposal !== null && revision !== null && proposal.revision !== revision;
  const tableLabel = table ? textIn(table.label, w.language, w.design.languages) || table.name : "";
  const ask = async () => {
    const out = await call.run(() =>
      help.ask({
        task: "writeQuestions",
        scope,
        text: text.trim(),
        ...(page ? { page } : {}),
        ...(scope === "section" && onNewCard ? { newCard: true } : {}),
        ...(table ? { table: table.id } : {}),
        ...(before !== undefined ? { before } : {}),
        language: help.language,
        surveyLanguage: w.language,
      }),
    );
    if (out?.task === "writeQuestions") setAnswer(out);
  };
  const section = scope === "section";
  return (
    <Dialog open onClose={submit.busy ? undefined : onClose} aria-labelledby={titleId} maxWidth="md" fullWidth>
      <DialogTitle id={titleId}>
        {section ? t(onNewCard ? "survey.write.titleCard" : "survey.write.titleSection") : table ? t("survey.write.titleColumn", { table: tableLabel }) : t("survey.write.titleAttribute")}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Typography variant="body2" color="text.secondary">{t("survey.write.note")}</Typography>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ alignItems: { sm: "flex-start" } }}>
            <TextField size="small" label={t(section ? "survey.write.whatSection" : "survey.write.what")} value={text} onChange={(e) => setText(e.target.value)}
              multiline minRows={2} sx={{ flex: 1 }} helperText={t(section ? "survey.write.whatSectionHelp" : "survey.write.whatHelp")}
              slotProps={{ htmlInput: { maxLength: 600 } }} autoFocus />
            <Button variant="outlined" startIcon={call.busy ? <CircularProgress size={16} /> : <AutoAwesome />} disabled={call.busy || submit.busy || text.trim() === ""} onClick={() => void ask()}>
              {t("survey.assist.write")}
            </Button>
          </Stack>
          {section && (
            <FormControlLabel
              control={<Checkbox checked={onNewCard} disabled={page === null || call.busy}
                // What was written was for the other place: written again
                onChange={(e) => { setOnNewCard(e.target.checked); setAnswer(null); }} />}
              label={page ? t("survey.write.newCard", { card: pageLabel }) : t("survey.write.newCardLast")}
            />
          )}
          {call.busy && <Working w={w} />}
          {call.error !== null && <HelpError error={call.error} />}
          {answer && !proposal && <Alert severity="warning">{t("survey.write.cannot", { why: answer.why })}</Alert>}
          {answer && proposal && (
            <>
              {answer.why && <Alert severity="info">{answer.why}</Alert>}
              <ProposalView w={w} p={proposal} table={table} />
              {stale && <Alert severity="warning">{t("survey.write.changed")}</Alert>}
            </>
          )}
          {submit.problem}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submit.busy}>{t("common.cancel")}</Button>
        <Button variant="contained" disabled={!proposal || stale || call.busy || submit.busy} onClick={() => proposal && void submit.run(onApply(proposal.operations))}>
          {proposal && proposal.questions.length > 1 ? t("survey.write.addAll") : t("survey.assist.add")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
