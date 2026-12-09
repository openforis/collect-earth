import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";
import { useState, type ReactNode } from "react";
import { checkProjectAi, setProjectAi, type AiCheckAnswer } from "../api";
import { useApp } from "../appContext";
import { useT } from "../i18n";
import { AiCheckDialog } from "./AiCheckDialog";
import { Explain } from "./Explain";

/**
 * New project's question about the AI assistant (New survey, Import a survey, From Collect Earth Online), when the
 * server offers it: a switch, and once on, what is sent and the same agreement as the project's settings (SettingsTab's
 * AiCard). `switchOn` sends the test request and switches it on for the project made; when the test fails it says so in
 * a dialog (`dialog`, to put in the page), and `then` runs once that dialog is closed, as it does at once on success.
 */
export function useAiOptIn() {
  const t = useT();
  const { info } = useApp();
  const [wanted, setWanted] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [failed, setFailed] = useState<{ answer: AiCheckAnswer | null; error: unknown; projectId: string; then: (on: boolean) => void } | null>(null);
  const offered = info.aiAvailable;

  const attempt = async (projectId: string): Promise<{ on: true } | { on: false; answer: AiCheckAnswer | null; error: unknown }> => {
    try {
      const answer = await checkProjectAi(projectId);
      if (!answer.ok) return { on: false, answer, error: null };
      await setProjectAi(projectId, true);
      return { on: true };
    } catch (error) {
      return { on: false, answer: null, error };
    }
  };

  /** Switches it on for the project when asked (else `then(false)` at once); `then` gets whether it is on. */
  const switchOn = async (projectId: string, then: (on: boolean) => void) => {
    if (!offered || !wanted || !agreed) return then(false);
    const result = await attempt(projectId);
    if (result.on) return then(true);
    setFailed({ answer: result.answer, error: result.error, projectId, then });
  };

  const field: ReactNode = offered ? (
    <Box>
      <FormControlLabel
        control={
          <Switch
            checked={wanted}
            onChange={(e) => {
              setWanted(e.target.checked);
              setAgreed(false);
            }}
          />
        }
        label={t("projects.aiSwitch")}
      />
      <Typography variant="body2" color="text.secondary">{t("projects.aiHelp")}</Typography>
      {wanted && (
        <Stack spacing={1} sx={{ mt: 1, pl: 2, borderLeft: 3, borderColor: "divider" }}>
          <Explain variant="body2" text={t("settings.aiSent.short")} more={t("settings.aiSent")} />
          <Typography variant="body2">{t("settings.aiConfirmTerms")}</Typography>
          <FormControlLabel control={<Checkbox checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />} label={t("settings.aiConfirmCheck")} />
        </Stack>
      )}
    </Box>
  ) : null;

  const dialog: ReactNode = (
    <AiCheckDialog
      open={failed !== null}
      checking={false}
      answer={failed?.answer ?? null}
      error={failed?.error ?? null}
      owner={false}
      onRetry={() => {
        const f = failed!;
        setFailed(null);
        void attempt(f.projectId).then((result) => (result.on ? f.then(true) : setFailed({ ...f, answer: result.answer, error: result.error })));
      }}
      onClose={() => {
        const f = failed;
        setFailed(null);
        f?.then(false);
      }}
    />
  );

  return {
    field,
    dialog,
    switchOn,
    /** The switch is on and its agreement not ticked yet: nothing can be made */
    blocking: offered && wanted && !agreed,
  };
}
