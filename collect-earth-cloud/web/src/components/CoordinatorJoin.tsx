import Accordion from "@mui/material/Accordion";
import AccordionDetails from "@mui/material/AccordionDetails";
import AccordionSummary from "@mui/material/AccordionSummary";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Link from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import ExpandMore from "@mui/icons-material/ExpandMore";
import { useRef, useState } from "react";
import { ApiError, joinWithInvite, login, registerWithInvite } from "../api";
import { useApp } from "../appContext";
import { useT, type MessageKey } from "../i18n";
import { joinFormProblem, type JoinForm } from "../joinView";
import { navigate, pathFor } from "../router";
import { ErrorAlert } from "./ErrorAlert";
import { focusFirstInvalid } from "./FormCard";
import { WEBSITE_BUTTON, WEBSITE_HEADING } from "./HeroPanel";
import { JoinSteps } from "./JoinSteps";
import { PasswordField } from "./PasswordField";

/**
 * A coordinator's invitation, taken on this website (joinView.joinsOnWebsite): with the account signed in here, an
 * account they have, or a new one, and then the project opens. The steps in Collect Earth stay below, folded, for a
 * coordinator who will collect plots as well.
 */
export function CoordinatorJoin({ token, link }: { token: string; link: string }) {
  const t = useT();
  const { info, me, loggedIn, logOut, refreshMe } = useApp();
  const minPassword = info.minPasswordLength ?? 8;
  const [choice, setChoice] = useState<"new" | "existing">("new");
  const mode = me ? "signedIn" : choice;
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [repeated, setRepeated] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const usernameRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  const open = (projectId: string) => navigate(pathFor({ name: "project", projectId, tab: "progress" }));

  const submit = async () => {
    setError(null);
    const form: JoinForm = { mode, username, password, repeated, needsCode, code };
    const found = joinFormProblem(form, minPassword);
    setProblem(found);
    if (found) return;
    setBusy(true);
    try {
      if (mode === "signedIn") {
        const joined = await joinWithInvite(token);
        await refreshMe();
        open(joined.projectId);
      } else if (mode === "new") {
        const session = await registerWithInvite(username.trim(), password, token);
        await loggedIn(session);
        open(session.projectId);
      } else {
        const session = await login(username.trim(), password, needsCode ? code.trim() : undefined, token);
        await loggedIn(session);
        // With an invitation, a login that succeeds always names its project
        if (session.projectId) open(session.projectId);
        else navigate("/");
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === "second_step_required") {
        // Not an error: the password was right, the code comes next
        setNeedsCode(true);
        window.setTimeout(() => codeRef.current?.focus(), 0);
        return;
      }
      setError(err);
      if (needsCode) setCode("");
      window.setTimeout(() => (needsCode ? codeRef : usernameRef).current?.focus(), 0);
    } finally {
      setBusy(false);
    }
  };

  const otherAccount = async () => {
    await logOut();
    navigate(pathFor({ name: "join", token }), { replace: true });
  };

  const switchTo = (next: "new" | "existing") => {
    setChoice(next);
    setProblem(null);
    setError(null);
    setNeedsCode(false);
    setCode("");
    setRepeated("");
  };

  return (
    <Stack spacing={2.5}>
      <Alert severity="info">{t("join.coordinatorHere")}</Alert>
      <Stack
        component="form"
        spacing={2}
        noValidate
        aria-labelledby="join-here-title"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
          focusFirstInvalid(event.currentTarget);
        }}
      >
        <Typography variant="h2" id="join-here-title" sx={WEBSITE_HEADING}>
          {t("join.hereTitle")}
        </Typography>
        {me ? (
          <Typography>
            {t("join.signedInAs", { username: me.username })}{" "}
            <Link component="button" type="button" onClick={() => void otherAccount()}>
              {t("join.otherAccount")}
            </Link>
          </Typography>
        ) : (
          <>
            <ToggleButtonGroup exclusive size="small" color="primary" value={choice} onChange={(_, next) => next && switchTo(next)} aria-label={t("join.hereTitle")}>
              <ToggleButton value="new">{t("join.newAccount")}</ToggleButton>
              <ToggleButton value="existing">{t("join.haveAccount")}</ToggleButton>
            </ToggleButtonGroup>
            <TextField
              label={t("common.username")}
              helperText={problem === "error.badUsername" ? t(problem) : mode === "new" ? t("signup.usernameHelp") : undefined}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              inputRef={usernameRef}
              required
              error={problem === "error.badUsername" || (problem === "error.fillBoth" && !username.trim())}
              slotProps={{ htmlInput: { autoCapitalize: "none", autoCorrect: "off", spellCheck: false } }}
            />
            <PasswordField
              label={t("common.password")}
              helperText={problem === "error.weakPassword" ? t("error.weakPasswordMin", { min: minPassword }) : mode === "new" ? t("signup.passwordHelpMin", { min: minPassword }) : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "new" ? "new-password" : "current-password"}
              required
              error={problem === "error.weakPassword" || (problem === "error.fillBoth" && !password)}
            />
            {mode === "new" && (
              <PasswordField
                label={t("common.repeatPassword")}
                helperText={problem === "error.passwordsDiffer" ? t(problem) : undefined}
                value={repeated}
                onChange={(e) => setRepeated(e.target.value)}
                autoComplete="new-password"
                required
                error={problem === "error.passwordsDiffer"}
              />
            )}
            {mode === "existing" && needsCode && (
              <>
                <Alert severity="info">{t("login.codeIntro")}</Alert>
                <TextField
                  label={t("login.code")}
                  helperText={problem === "login.codeMissing" ? t(problem) : t("login.codeHelp")}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  autoComplete="one-time-code"
                  inputRef={codeRef}
                  required
                  error={problem === "login.codeMissing"}
                  slotProps={{ htmlInput: { autoCapitalize: "characters", spellCheck: false, maxLength: 20 } }}
                />
              </>
            )}
          </>
        )}
        {problem === "error.fillBoth" && (
          <Alert severity="warning" role="alert">
            {t(problem)}
          </Alert>
        )}
        <ErrorAlert error={error} />
        <Box>
          <Button type="submit" variant="contained" size="large" disabled={busy} sx={WEBSITE_BUTTON}>
            {t("join.submit")}
          </Button>
        </Box>
      </Stack>
      <Accordion disableGutters variant="outlined" sx={{ borderRadius: 1, "&::before": { display: "none" } }}>
        <AccordionSummary expandIcon={<ExpandMore />}>
          <Typography sx={{ fontWeight: 500 }}>{t("join.collectTitle")}</Typography>
        </AccordionSummary>
        <AccordionDetails>
          <Typography sx={{ mb: 2 }}>{t("join.collectText")}</Typography>
          <JoinSteps link={link} />
        </AccordionDetails>
      </Accordion>
    </Stack>
  );
}
