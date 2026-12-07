import Accordion from "@mui/material/Accordion";
import AccordionDetails from "@mui/material/AccordionDetails";
import AccordionSummary from "@mui/material/AccordionSummary";
import Alert from "@mui/material/Alert";
import AlertTitle from "@mui/material/AlertTitle";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import type { AiCheckAnswer } from "../api";
import { checkAdviceKey, checkProblemKey, SETUP_STEPS, setupOpen } from "../aiCheckView";
import { useT } from "../i18n";
import { ErrorAlert } from "./ErrorAlert";

/** How to set up the AI assistant on the server: the steps, with their commands. */
export function AiSetupSteps({ defaultExpanded }: { defaultExpanded: boolean }) {
  const t = useT();
  return (
    <Accordion defaultExpanded={defaultExpanded} disableGutters variant="outlined">
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Typography sx={{ fontWeight: 500 }}>{t("aiCheck.setupTitle")}</Typography>
      </AccordionSummary>
      <AccordionDetails>
        <Stack spacing={1.5}>
          <Typography variant="body2">{t("aiCheck.setupIntro")}</Typography>
          <Box component="ol" sx={{ m: 0, pl: 3 }}>
            {SETUP_STEPS.map((step) => (
              <Box component="li" key={step.text} sx={{ mb: 1.5 }}>
                <Typography variant="body2">{t(step.text)}</Typography>
                {step.command && (
                  <Box
                    component="pre"
                    sx={{ m: 0, mt: 0.5, p: 1, bgcolor: "action.hover", borderRadius: 1, fontSize: 12, whiteSpace: "pre-wrap", wordBreak: "break-all" }}
                  >
                    {step.command}
                  </Box>
                )}
              </Box>
            ))}
          </Box>
          <Typography variant="body2" color="text.secondary">{t("aiCheck.setupMore")}</Typography>
        </Stack>
      </AccordionDetails>
    </Accordion>
  );
}

/**
 * The AI connection check's answer: that it works, or what went wrong, what to do and (for the server owner) how to
 * set it up. `owner`: the server owner, who gets Google's own reason and the setup steps; a coordinator is told to ask.
 */
export function AiCheckDialog({ open, checking, answer, error, owner, onRetry, onClose }: {
  open: boolean;
  checking: boolean;
  answer: AiCheckAnswer | null;
  error: unknown;
  owner: boolean;
  onRetry: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const where = answer ? { model: answer.model, region: answer.region } : { model: "", region: "" };
  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{t("aiCheck.title")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {checking ? (
            <Stack direction="row" spacing={2} role="status" sx={{ py: 2, alignItems: "center" }}>
              <CircularProgress size={24} />
              <Typography>{t("aiCheck.checking")}</Typography>
            </Stack>
          ) : error ? (
            <ErrorAlert error={error} />
          ) : answer?.ok ? (
            <Alert severity="success" role="status">
              {t("aiCheck.ok", { ...where, seconds: (answer.ms / 1000).toFixed(1) })}
            </Alert>
          ) : answer ? (
            <>
              <Alert severity="error">
                <AlertTitle>{t("aiCheck.failedTitle")}</AlertTitle>
                {t(checkProblemKey(answer), where)}
              </Alert>
              {owner && answer.message && (
                <Box>
                  <Typography variant="body2" color="text.secondary">{t("aiCheck.googleSaid")}</Typography>
                  <Box component="pre" sx={{ m: 0, mt: 0.5, p: 1, bgcolor: "action.hover", borderRadius: 1, fontSize: 12, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                    {answer.message}
                  </Box>
                </Box>
              )}
              <Box>
                <Typography gutterBottom sx={{ fontWeight: 500 }}>{t("aiCheck.whatToDo")}</Typography>
                <Typography variant="body2">{owner ? t(checkAdviceKey(answer), where) : t("aiCheck.askOwner")}</Typography>
              </Box>
              {owner && <AiSetupSteps defaultExpanded={setupOpen(answer)} />}
            </>
          ) : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("common.close")}</Button>
        {!checking && !answer?.ok && (
          <Button variant="contained" onClick={onRetry}>{t("aiCheck.retry")}</Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
