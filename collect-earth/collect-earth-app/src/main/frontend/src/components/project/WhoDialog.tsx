import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import CloudOutlinedIcon from "@mui/icons-material/CloudOutlined";
import ComputerOutlinedIcon from "@mui/icons-material/ComputerOutlined";
import { apiPut } from "../../apiClient";
import { errorText } from "../../appBar";
import type { CloudAccount } from "../../cloud";
import { useT } from "../../i18n";
import { serverText, type Texts } from "../../serverTexts";

interface Props {
  open: boolean;
  /** Nobody is named yet (the first start): it cannot be closed without choosing, or quitting */
  forced: boolean;
  operator: string | null;
  texts: Texts | null;
  /** The cloud servers signed in to on this computer */
  accounts: CloudAccount[];
  onCancel: () => void;
  onSaved: (operator: string) => void;
  onQuit: () => void;
  /** The sign-in with the account's user name and password, which lists its cloud projects */
  onSignIn: () => void;
  /** Join cloud project: the invitation link, which also makes a new account */
  onJoin: () => void;
  /** The projects of the accounts signed in (Switch project) */
  onProjects: () => void;
}

/**
 * Who is working here, asked at the first start and from the name in the top bar of a project of this computer: with a
 * team on Collect Earth Cloud (sign in with the account, or join with an invitation link, which makes one), or on this
 * computer only, under a name typed. A cloud project's name is the account's, so the two are not asked one after the
 * other: someone who collects at the office and at home signs in, and never types a name.
 */
export function WhoDialog({ open, forced, operator, texts, accounts, onCancel, onSaved, onQuit, onSignIn, onJoin, onProjects }: Props) {
  const t = useT();
  const s = (key: string) => serverText(texts, key);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Each opening starts from the name there is
  useEffect(() => {
    if (open) { setValue(operator ?? ""); setError(null); }
  }, [open, operator]);

  const save = (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const name = value.trim();
    apiPut("app/operator", { operator: name })
      .then(() => onSaved(name))
      // The API's refusals (operator.length, operator.cloud) come with their message in the UI language
      .catch((err) => setError(errorText(err, t("appBar.unreachable"))))
      .finally(() => setSaving(false));
  };

  const way = (icon: ReactNode, title: string, text: string, children: ReactNode, testId: string) => (
    <Paper variant="outlined" sx={{ p: 2 }} data-testid={testId}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: "flex-start" }}>
        <Box sx={{ color: "primary.main", pt: 0.25 }}>{icon}</Box>
        <Stack spacing={1} sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 600, lineHeight: 1.3 }}>{title}</Typography>
          <Typography variant="body2" color="text.secondary">{text}</Typography>
          {children}
        </Stack>
      </Stack>
    </Paper>
  );

  return (
    // Neither Escape nor a click outside closes it while forced
    <Dialog open={open} fullWidth maxWidth="sm" onClose={forced ? undefined : onCancel} data-testid="who-dialog">
      <DialogTitle>{t(forced ? "who.welcome" : "who.title")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {forced && <Typography>{t("who.how")}</Typography>}
          {way(<CloudOutlinedIcon />, t("who.cloud.title"), t("who.cloud.text"), (
            <>
              {accounts.map((a) => (
                <Typography key={a.server} variant="body2" data-testid="who-account">
                  {t("who.cloud.signedIn", { username: a.username, server: a.serverName || a.server })}
                </Typography>
              ))}
              <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
                {accounts.length > 0 && <Button variant="contained" size="small" onClick={onProjects} data-testid="who-projects">{t("who.cloud.projects")}</Button>}
                <Button variant={accounts.length > 0 ? "outlined" : "contained"} size="small" onClick={onSignIn} data-testid="who-sign-in">{s("CloudSignIn.button")}</Button>
                <Button variant="outlined" size="small" onClick={onJoin} data-testid="who-join">{t("who.cloud.join")}</Button>
              </Stack>
              <Typography variant="caption" color="text.secondary">{t("who.cloud.noAccount")}</Typography>
            </>
          ), "who-cloud")}
          {way(<ComputerOutlinedIcon />, t("who.local.title"), t("who.local.text"), (
            // A form, so Enter in the field saves
            <Box component="form" onSubmit={save} sx={{ display: "flex", gap: 1, alignItems: "flex-start", flexWrap: "wrap" }}>
              <TextField size="small" label={s("User.name")} value={value} onChange={(e) => setValue(e.target.value)}
                error={error !== null} helperText={error ?? undefined} sx={{ flex: "1 1 220px" }}
                slotProps={{ htmlInput: { maxLength: 100, "data-testid": "who-name" } }} />
              <Button type="submit" variant="outlined" disabled={saving || !value.trim() || value.trim() === (operator ?? "")} sx={{ mt: 0.25 }} data-testid="who-save">
                {forced ? t("who.local.start") : s("User.save")}
              </Button>
            </Box>
          ), "who-local")}
        </Stack>
      </DialogContent>
      <DialogActions>
        {forced
          ? <Button color="error" onClick={onQuit} sx={{ mr: "auto" }}>{s("CollectEarthWindow.42")}</Button>
          : <Button onClick={onCancel}>{t("appBar.cancel")}</Button>}
      </DialogActions>
    </Dialog>
  );
}
