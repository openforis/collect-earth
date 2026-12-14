import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import LinearProgress from "@mui/material/LinearProgress";
import Stack from "@mui/material/Stack";
import { errorText } from "../../appBar";
import type { CloudState } from "../../cloud";
import { useT } from "../../i18n";
import { type BeforeSignOut, cloudBeforeSignOut, cloudSendBeforeSignOut, cloudSignOut } from "../../projectApi";

interface Props {
  open: boolean;
  /** The server signed out of, and its name as shown */
  server: string;
  serverName: string;
  /** Switch person (the next one signs in after) rather than Settings' sign-out */
  switching?: boolean;
  onClose: () => void;
  onSignedOut: (state: CloudState) => void;
}

/**
 * Signing out of a cloud server, asked first (docs/plans/2026-12-14-several-people-one-computer.md). The account's plots
 * not sent yet are said: they can be sent now (the project open is on that server), or kept on this computer for that
 * account's next sign-in. They are never sent with another person's account, which the server would store them under.
 */
export function SignOutDialog({ open, server, serverName, switching = false, onClose, onSignedOut }: Props) {
  const t = useT();
  const [before, setBefore] = useState<BeforeSignOut | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"sending" | "signingOut" | null>(null);
  // Sending was tried: what is left is said as left, not as to send
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!open || !server) return;
    setBefore(null); setError(null); setSent(false);
    const controller = new AbortController();
    cloudBeforeSignOut(server, controller.signal).then(setBefore, (e) => { if (!controller.signal.aborted) setError(errorText(e, t("appBar.unreachable"))); });
    return () => controller.abort();
  }, [open, server, t]);

  const signOut = () => {
    setBusy("signingOut");
    setError(null);
    cloudSignOut(server).then(onSignedOut, (e) => setError(errorText(e, t("appBar.unreachable")))).finally(() => setBusy(null));
  };
  const sendNow = () => {
    setBusy("sending");
    setError(null);
    cloudSendBeforeSignOut(server).then((b) => {
      setBefore(b);
      setSent(true);
    }, (e) => setError(errorText(e, t("appBar.unreachable")))).finally(() => setBusy(null));
  };

  const account = before?.account ?? "";
  const unsent = before?.unsent ?? 0;
  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="xs" data-testid="cloud-sign-out">
      <DialogTitle>{switching ? t("signOut.switchTitle") : t("cloud.accounts.confirmTitle", { server: serverName })}</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5}>
          {before === null && !error && <LinearProgress />}
          {switching && before && <DialogContentText>{t("signOut.switchIntro", { account })}</DialogContentText>}
          {before && unsent === 0 && (
            sent ? <Alert severity="success">{t("signOut.allSent")}</Alert> : !switching && <DialogContentText>{t("cloud.accounts.confirm")}</DialogContentText>
          )}
          {before && unsent > 0 && (
            <Alert severity="warning" data-testid="sign-out-unsent">
              {sent ? t("signOut.stillUnsent", { count: unsent, account }) : t("signOut.unsent", { count: unsent, account })} {t("signOut.kept", { account })}
            </Alert>
          )}
          {busy === "sending" && <LinearProgress />}
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: "wrap", gap: 1 }}>
        <Button onClick={onClose} disabled={busy !== null}>{t("appBar.cancel")}</Button>
        {before?.canSendNow && unsent > 0 && (
          <Button variant="outlined" onClick={sendNow} disabled={busy !== null}>{t("signOut.sendNow")}</Button>
        )}
        <Button color={switching ? "primary" : "error"} variant="contained" onClick={signOut} disabled={busy !== null || before === null}>
          {unsent > 0 ? t("signOut.keepAndSignOut", { account }) : switching ? t("signOut.switch") : t("cloud.accounts.signOut")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
