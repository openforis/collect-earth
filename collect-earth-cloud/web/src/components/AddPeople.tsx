import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControl from "@mui/material/FormControl";
import FormHelperText from "@mui/material/FormHelperText";
import IconButton from "@mui/material/IconButton";
import InputLabel from "@mui/material/InputLabel";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import ListItemText from "@mui/material/ListItemText";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import Close from "@mui/icons-material/Close";
import PersonAdd from "@mui/icons-material/PersonAddAlt";
import { useRef, useState, type FormEvent } from "react";
import { addPerson, ROLES, type NewOffer, type OfferRow, type Role } from "../api";
import { useApp } from "../appContext";
import { formatDay } from "../format";
import { useT } from "../i18n";
import { offerAddedText, offerRowText } from "../offersView";
import { ErrorAlert } from "./ErrorAlert";
import { RolesLink } from "./Roles";

/**
 * People with an account on this server added by their username or email (the server's routes/offers.ts): they are
 * asked, by email when they have a confirmed address, in Collect Earth at its next start and on this website, and are
 * members once they accept. The dialog stays open to add the next person.
 */
export function AddPersonDialog({ projectId, open, onClose, onAdded }: { projectId: string; open: boolean; onClose: () => void; onAdded: () => void }) {
  const t = useT();
  const [who, setWho] = useState("");
  const [role, setRole] = useState<Role>("operator");
  const [empty, setEmpty] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<NewOffer | null>(null);
  const field = useRef<HTMLInputElement>(null);

  const close = () => {
    setWho("");
    setError(null);
    setAdded(null);
    setEmpty(false);
    onClose();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setAdded(null);
    if (!who.trim()) {
      setEmpty(true);
      return;
    }
    setBusy(true);
    try {
      setAdded(await addPerson(projectId, who.trim(), role));
      setWho("");
      onAdded();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
      window.setTimeout(() => field.current?.focus(), 0);
    }
  };

  return (
    <Dialog open={open} onClose={close} fullWidth maxWidth="sm" aria-labelledby="add-person-title">
      <DialogTitle id="add-person-title">{t("offers.title")}</DialogTitle>
      <DialogContent>
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          {t("offers.intro")}
        </Typography>
        <Stack component="form" spacing={2} onSubmit={submit} noValidate id="add-person-form">
          <TextField
            label={t("offers.who")}
            value={who}
            onChange={(e) => {
              setWho(e.target.value);
              setEmpty(false);
            }}
            inputRef={field}
            autoFocus
            required
            error={empty}
            helperText={empty ? t("offers.whoEmpty") : t("offers.whoHelp")}
            slotProps={{ htmlInput: { maxLength: 320, autoCapitalize: "none", autoCorrect: "off", spellCheck: false } }}
          />
          <FormControl fullWidth>
            <InputLabel id="add-person-role">{t("people.role")}</InputLabel>
            <Select labelId="add-person-role" label={t("people.role")} value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {ROLES.map((r) => (
                <MenuItem key={r} value={r}>
                  {t(`role.${r}`)}
                </MenuItem>
              ))}
            </Select>
            <FormHelperText>
              {t(`role.${role}.help`)} <RolesLink role="admin" />
            </FormHelperText>
          </FormControl>
          <ErrorAlert error={error} />
          {added && (
            <Alert severity="success" role="status">
              {offerAddedText(t, added)}
            </Alert>
          )}
          <Box>
            <Button type="submit" variant="contained" startIcon={<PersonAdd />} disabled={busy}>
              {t("offers.add")}
            </Button>
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close}>{t("common.close")}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** The people added who have not answered yet, each with a button to take it back. */
export function WaitingList({ offers, onCancel }: { offers: OfferRow[]; onCancel: (offer: OfferRow) => void }) {
  const t = useT();
  const { language } = useApp();
  return (
    <List disablePadding>
      {offers.map((offer) => (
        <ListItem
          key={offer.id}
          divider
          secondaryAction={
            <Tooltip title={t("offers.cancel")}>
              <IconButton edge="end" aria-label={t("offers.cancelLabel", { name: offer.username })} onClick={() => onCancel(offer)}>
                <Close />
              </IconButton>
            </Tooltip>
          }
        >
          <ListItemText primary={offerRowText(t, offer)} secondary={t("offers.addedOn", { date: formatDay(offer.createdAt, language) })} />
        </ListItem>
      ))}
    </List>
  );
}
