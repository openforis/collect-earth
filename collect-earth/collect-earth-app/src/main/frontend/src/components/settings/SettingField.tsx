import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import FormControl from "@mui/material/FormControl";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormHelperText from "@mui/material/FormHelperText";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import VisibilityIcon from "@mui/icons-material/Visibility";
import VisibilityOffIcon from "@mui/icons-material/VisibilityOff";
import { choiceLabel, fieldLabel, type Field, type Values } from "../../settings";
import { chooseFile } from "../../settingsApi";
import { serverText, type Texts } from "../../serverTexts";
import { EXPLORER_CONFIG } from "../../explorerConfig";
import { ExplorerConfigField } from "./ExplorerConfigField";

export interface SettingFieldProps {
  field: Field;
  value: string;
  /** All the values, for the label that depends on them */
  values: Values;
  texts: Texts | null;
  error?: string;
  warning?: string;
  changed: boolean;
  onChange: (value: string) => void;
  /** For the tests and the native dialog: how a file or folder is picked; the API's dialog by default */
  pickFile?: typeof chooseFile;
  /** Shown, not changed here: a file or folder read-only without Browse, any other field disabled */
  readOnly?: boolean;
  /** For the Explorer window's setting: gee_app_url, and a plot (latitude, longitude) for its editor's preview */
  explorerUrl?: string | null;
  previewPoint?: [number, number] | null;
}

/**
 * One setting as a field of its type: text, a password with its eye, a number within its range, a switch, a choice,
 * a path with Browse, or a date. Its explanation is behind an (i) next to the label, which keeps the page short; under
 * the field only the error or the warning of the last validation. A setting only a new server reads carries a Restart
 * chip, as applying it restarts Collect Earth.
 */
export function SettingField({ field, value, values, texts, error, warning, changed, onChange, pickFile = chooseFile, readOnly = false, explorerUrl, previewPoint }: SettingFieldProps) {
  const s = (key: string) => serverText(texts, key);
  const [shown, setShown] = useState(false);
  const label = s(fieldLabel(field, values));
  const tooltip = field.tooltip ? s(field.tooltip) : "";
  const hint = field.type === "date" ? [tooltip, s("SettingsPage.date.hint")].filter(Boolean).join(". ") : tooltip;
  const message = error ?? warning;
  // The explanation stays what screen readers read with the field, hidden from sight while the (i) shows it
  const helper = message ? (
    <FormHelperText component="div" error={!!error} sx={{ mx: 0, color: !error && warning ? "warning.main" : undefined, whiteSpace: "pre-line" }}>
      {message}
    </FormHelperText>
  ) : hint ? <Box component="span" sx={HIDDEN}>{hint}</Box> : null;
  const info = hint ? (
    <Tooltip title={<Box sx={{ whiteSpace: "pre-line" }}>{hint}</Box>} enterTouchDelay={0} placement="top-start">
      <InfoOutlinedIcon data-testid={"hint-" + field.key} aria-hidden sx={{ fontSize: 16, color: "text.secondary", cursor: "help" }} />
    </Tooltip>
  ) : null;
  const chip = field.restart ? <Chip label={s("SettingsPage.restartBadge")} size="small" variant="outlined" color="warning" /> : null;
  const fieldLabelNode = (
    <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 0.5 }}>
      <Typography variant="body2" component="label" htmlFor={"setting-" + field.key} sx={{ fontWeight: changed ? 700 : 500 }}>
        {label}{field.required && " *"}
      </Typography>
      {info}
      {chip}
    </Stack>
  );
  const id = "setting-" + field.key;
  const common = {
    id, fullWidth: true, size: "small" as const, value, error: !!error, disabled: readOnly,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value),
    slotProps: { input: { "aria-describedby": id + "-help" } },
  };

  let control: React.ReactNode;
  switch (field.type) {
    case "boolean":
      return (
        <FormControl component="fieldset" data-testid={"field-" + field.key} data-changed={changed || undefined}>
          <FormControlLabel disabled={readOnly} control={<Switch id={id} checked={value === "true"} onChange={(e) => onChange(e.target.checked ? "true" : "false")} />}
            label={<Stack direction="row" spacing={1} sx={{ alignItems: "center" }}><span style={{ fontWeight: changed ? 700 : 500 }}>{label}</span>{info}{chip}</Stack>} />
          <Box id={id + "-help"}>{helper}</Box>
        </FormControl>
      );
    case "password":
      control = (
        <TextField {...common} type={shown ? "text" : "password"} autoComplete="off"
          slotProps={{ input: { "aria-describedby": id + "-help", endAdornment: (
            <InputAdornment position="end">
              <IconButton size="small" onClick={() => setShown(!shown)} aria-label={s(shown ? "SettingsPage.hidePassword" : "SettingsPage.showPassword")}>
                {shown ? <VisibilityOffIcon fontSize="small" /> : <VisibilityIcon fontSize="small" />}
              </IconButton>
            </InputAdornment>) } }} />
      );
      break;
    case "integer":
      control = <TextField {...common} type="number" slotProps={{ htmlInput: { min: field.min, max: field.max, step: 1 }, input: { "aria-describedby": id + "-help" } }} />;
      break;
    case "choice":
      control = (
        // displayEmpty: a choice whose value is blank (Automatic, No limit) shows its label instead of an empty box
        <TextField {...common} select slotProps={{ ...common.slotProps, select: { displayEmpty: true } }}>
          {(field.choices ?? []).map((c) => <MenuItem key={c.value} value={c.value}>{choiceLabel(c, texts)}</MenuItem>)}
        </TextField>
      );
      break;
    case "file":
    case "folder":
      if (readOnly) {
        // Read-only rather than disabled: the path stays legible and can be copied
        control = <TextField {...common} disabled={false} slotProps={{ input: { readOnly: true, "aria-describedby": id + "-help" } }} />;
        break;
      }
      control = (
        <Stack direction="row" spacing={1}>
          <TextField {...common} />
          <Button variant="outlined" size="small" sx={{ flexShrink: 0 }} onClick={async () => {
            const path = await pickFile(field.type === "folder" ? "FOLDER" : "OPEN", field.extensions ?? [], value || undefined).catch(() => null);
            if (path) onChange(path);
          }}>
            {s("OptionWizard.50")}
          </Button>
        </Stack>
      );
      break;
    case "date":
      control = <TextField {...common} type="date" slotProps={{ htmlInput: { min: "2000-01-01" }, input: { "aria-describedby": id + "-help" } }} />;
      break;
    default:
      control = <TextField {...common} />;
      if (field.key === EXPLORER_CONFIG) {
        control = <ExplorerConfigField value={value} onChange={onChange} readOnly={readOnly} texts={texts} rawField={control}
          explorerUrl={explorerUrl} point={previewPoint} />;
      }
  }
  return (
    <Box data-testid={"field-" + field.key} data-changed={changed || undefined}>
      {fieldLabelNode}
      {control}
      <Box id={id + "-help"}>{helper}</Box>
    </Box>
  );
}

/** Out of sight, read by screen readers */
// 1px written out: MUI reads a width or height of 1 as 100%
const HIDDEN = { position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" } as const;
