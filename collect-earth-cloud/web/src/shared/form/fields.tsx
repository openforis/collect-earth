import {
  type FocusEvent, type HTMLAttributes, type Key, type ReactElement, type ReactNode, cloneElement, createContext, memo, useContext, useEffect, useRef,
  useState,
} from "react";
import Autocomplete from "@mui/material/Autocomplete";
import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormHelperText from "@mui/material/FormHelperText";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import CheckIcon from "@mui/icons-material/Check";
import CloseIcon from "@mui/icons-material/Close";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutlineOutlined";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import { type MessageKey, type Translate, useT } from "./i18n";
import { type PressedKey, choiceKey, focusMovedByKey, isKeyboardClick, isPlainEnter } from "./shortcuts";
import {
  type CodeItem, type Field, type FieldInfo, clickCode, codeControl, definitionsOf, coordinateFromInput, coordinateProblem, coordinateToInput, dateFromInput,
  dateToInput, normalizeNumber, numberProblem, parseCodes, plainMessage, qualify, rangeDraft, rangeFromInput, rangeToInput, requiredMessage,
  selectCodes, timeToInput,
} from "./model";
import { TYPING_DELAY } from "./store";

export interface FieldProps {
  field: Field;
  value: string;
  info: FieldInfo | undefined;
  /** the parent code field's selection decides the items: passed so the memo re-renders on it */
  items: CodeItem[];
  parentLabel?: string;
  onChange: (name: string, value: string, delay?: number) => void;
  /** in a table cell: no label above the control */
  dense?: boolean;
  /** not answered yet, and Submit not pressed: its error (the answer is required) is not shown yet */
  quiet?: boolean;
  /** an answer is needed before the plot can be submitted: marked on the label from the start */
  required?: boolean;
  /** just copied from the plot submitted before ("Same as previous plot"): marked until it is looked at */
  copied?: boolean;
  /**
   * the id of a message said once for the field's table column (every row of it has the same one): the cell is still
   * outlined in red and described by it, with no message of its own
   */
  errorAt?: string;
  /**
   * told that a number box holds what is no number (see numberProblem), or a coordinate one number only, with what it holds;
   * or no longer (null): Submit is refused meanwhile
   */
  onDraftProblem?: (name: string, problem: MessageKey | null, text: string) => void;
  /** what the box held when it was told so: shown again when the box is, after another step was shown */
  draftText?: string;
}

/**
 * The message a field shows: null when it is not in error, or not yet (quiet), " " when it is with nothing to say (the
 * control still outlined in red).
 */
export function shownError(t: Translate, field: Field, value: string, info: FieldInfo | undefined, quiet?: boolean): string | null {
  return info?.inError && !quiet ? errorText(t, field, value, info.errorMessage) || " " : null;
}

/**
 * What a screen reader is told of a question just answered when the save put it in error ("Height: Enter a number
 * under 100"): the focus has moved on, and the live region said "Saved". Null when it is not in error, or has nothing to say.
 */
export function errorAnnouncement(t: Translate, field: Field, value: string, info: FieldInfo | undefined): string | null {
  const text = shownError(t, field, value, info)?.trim();
  return text ? `${field.label}: ${text}` : null;
}

/** The message under a field in error: what to do when it is not answered yet, else the server's. */
export function errorText(t: Translate, field: Field, value: string, message: string | null | undefined): string {
  // a calculated field is not answered: the server's message says what is wrong with what it was calculated from
  const required = value.trim() === "" && !field.readOnly ? requiredMessage(field) : null;
  return required ? t(required) : plainMessage(message);
}

/**
 * Told the name of a single-choice question answered from the keyboard (a number key, Enter or Space): the form moves
 * the focus on to the next question to answer. Not after a click: the mouse may be on its way elsewhere.
 */
export const AnsweredByKey = createContext<(name: string) => void>(() => {});

/**
 * Told the name of a question answered otherwise than with a number key: a single choice with the mouse, or Enter in a
 * text or number box. The form goes on to the next question to answer, in view, or to the next step once this one is
 * done with, or to Submit once everything is (see answered in FormApp).
 */
export const Answered = createContext<(name: string) => void>(() => {});

/** The questions whose answers were just copied from the plot submitted before (see FieldProps.copied) */
export const Copied = createContext<ReadonlySet<string>>(new Set());

/**
 * What the page around the form puts beside a label, given the field's name, or "collect_entity_<name>" for the title of
 * a table, group or list of entities: the designer's preview, a pencil that opens it in the designer. Collect Earth, none.
 */
export type LabelExtra = (name: string) => ReactNode;
export const LabelExtraContext = createContext<LabelExtra | null>(null);

/** The key pressed last in the page, for focusMovedByKey */
let lastKey: PressedKey | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("keydown", (e) => { lastKey = { key: e.key, at: performance.now() }; }, true);
}

/**
 * The description of an answer, in a tooltip: on hover, and on focus only when the user moved the focus there from the
 * keyboard (Tab, the arrows), so that it stays within reach of the keyboard; not when the form focuses the question
 * itself (a plot opened, the one before answered), where it covered the label of the next question.
 */
function Description({ title, children }: { title: string; children: ReactElement<{ onFocus?: (e: FocusEvent) => void; onBlur?: (e: FocusEvent) => void }> }) {
  const [hovered, setHovered] = useState(false);
  const [byKey, setByKey] = useState(false);
  const { onFocus, onBlur } = children.props;
  return (
    // describeChild: the answer keeps its label as its name, the description is its description
    <Tooltip title={title} open={hovered || byKey} disableFocusListener describeChild
      onOpen={() => setHovered(true)} onClose={() => { setHovered(false); setByKey(false); }}>
      {cloneElement(children, {
        onFocus: (e: FocusEvent) => { onFocus?.(e); setByKey(focusMovedByKey(lastKey, performance.now())); },
        onBlur: (e: FocusEvent) => { onBlur?.(e); setByKey(false); },
      })}
    </Tooltip>
  );
}

/** The id of the message under a field, which its control is described by */
const errorId = (field: Field) => `${field.name}-error`;
/** The id of the description of a field, which its control is described by too */
const descriptionId = (field: Field) => `${field.name}-description`;
/** The id of the definition of the answer chosen, which a list is described by (a button says its own) */
const definitionId = (field: Field) => `${field.name}-definition`;

/** Read by a screen reader, not shown. 1px written out: MUI reads a width or height of 1 as 100%, which made every hidden
 * text as wide and tall as the form, and the page scroll both ways past it */
export const VISUALLY_HIDDEN = {
  position: "absolute", width: "1px", height: "1px", p: 0, m: "-1px", overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap", border: 0,
} as const;

/**
 * The description of a question: its control is described by it (a screen reader says it), and it shows in a tooltip,
 * over the info icon after the label (in a table, over the cell), on hover, and when the user moved the focus into the
 * question from the keyboard, as an answer's (see Description)
 */
function DescriptionTip({ field, open, hover = true, children }: { field: Field; open: boolean; hover?: boolean; children: ReactElement }) {
  const [hovered, setHovered] = useState(false);
  return (
    <Tooltip title={field.description} open={hovered || open} placement="top" describeChild disableFocusListener disableHoverListener={!hover}
      onOpen={() => setHovered(true)} onClose={() => setHovered(false)}>
      {children}
    </Tooltip>
  );
}

function ErrorMessage({ field, text }: { field: Field; text: string | null }) {
  return <ErrorLine id={errorId(field)} text={text} />;
}

/** A message in red with its icon, under a field or, once for a whole column, under a table's column header */
export function ErrorLine({ id, text, testId = "entry-field-error" }: { id: string; text: string | null; testId?: string }) {
  if (!text || !text.trim()) return null;
  return (
    <FormHelperText error id={id} data-testid={testId}
      sx={{ mx: 0, mt: 0.5, display: "flex", alignItems: "flex-start", gap: 0.5, fontWeight: 500 }}>
      <ErrorOutlineIcon sx={{ fontSize: 15, mt: "1px", flex: "none" }} />
      <span>{text}</span>
    </FormHelperText>
  );
}

/**
 * What the answer chosen means, under the question and always in sight: before, its description was only in the tooltip
 * of its button or of its line of the list, which nobody sees who does not rest the mouse there. Of several answers,
 * each after its label.
 */
function Definitions({ field, definitions }: { field: Field; definitions: ReturnType<typeof definitionsOf> }) {
  if (!definitions.length) return null;
  return (
    <Box id={definitionId(field)} data-testid="entry-definition" sx={{ mt: 0.5 }}>
      {definitions.map((d) => (
        <Typography key={d.code} variant="body2" color="text.secondary" sx={{ lineHeight: 1.4 }}>
          {field.multiple && <Box component="span" sx={{ fontWeight: 600 }}>{d.label}: </Box>}
          {d.text}
        </Typography>
      ))}
    </Box>
  );
}

/** Label, description, control and the error message of one field. */
export const FieldView = memo(function FieldView(props: FieldProps) {
  const t = useT();
  const extra = useContext(LabelExtraContext);
  const { field, info, value, dense, quiet, required, copied, errorAt } = props;
  // typed in and not left yet (blur or Enter): what is wrong with it waits, the number may not be finished
  const [editing, setEditing] = useState(false);
  // the focus moved into the question from the keyboard: its description shows
  const [byKey, setByKey] = useState(false);
  if (info?.visible === false) return null;
  const error = shownError(t, field, value, info, quiet || editing);
  const description = field.description
    ? <Box component="span" id={descriptionId(field)} sx={VISUALLY_HIDDEN}>{field.description}</Box> : null;
  const keyFocus = field.description ? {
    onFocus: () => setByKey(focusMovedByKey(lastKey, performance.now())),
    onBlur: (e: FocusEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setByKey(false); },
  } : undefined;
  const select = field.type === "code" && codeControl(field, props.items) === "select";
  // a table has no room for them: they stay in its lists
  const definitions = field.type === "code" && !dense ? definitionsOf(value, props.items) : [];
  const describedBy = [error?.trim() ? errorAt ?? errorId(field) : null, description && descriptionId(field), select && definitions.length > 0 && definitionId(field)]
    .filter(Boolean).join(" ") || undefined;
  const buttons = (field.type === "code" && !select) || (field.type === "boolean" && !field.affirmativeOnly);
  // Nothing to answer: the value goes on the label's line, one row instead of two
  if (field.readOnly && !dense) {
    return (
      <Box data-field={field.name} data-error={error ? "true" : undefined} sx={{ minWidth: 0 }}>
        <Stack direction="row" sx={{ alignItems: "baseline", flexWrap: "wrap", columnGap: 1.25, rowGap: 0.25 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 600, lineHeight: 1.3 }} title={field.description}>{field.label}</Typography>
          {extra?.(field.name)}
          <ReadOnlyValue {...props} />
          {description}
        </Stack>
        <ErrorMessage field={field} text={error} />
      </Box>
    );
  }
  const box = (
    <Box data-field={field.name} data-error={error ? "true" : undefined} data-copied={copied || undefined} {...keyFocus}
      sx={{ minWidth: 0, ...(!dense && CURRENT_SX), ...(copied && COPIED_SX) }}>
      {!dense && (
        <Stack direction="row" spacing={0.5} sx={{ alignItems: "center", mb: 0.75 }}>
          {/* a label only for a box or a list: the buttons of a choice are named by their group, and a label's click on
              Yes would answer it */}
          <Typography component={buttons ? "span" : "label"} htmlFor={buttons ? undefined : field.name} variant="subtitle2" sx={{ fontWeight: 600, lineHeight: 1.3 }}>
            {field.label}
            {required && <RequiredMark />}
          </Typography>
          {field.description && (
            <DescriptionTip field={field} open={byKey}>
              <InfoOutlinedIcon fontSize="small" color="action" sx={{ fontSize: 16, cursor: "help" }} aria-hidden />
            </DescriptionTip>
          )}
          {copied && <CopiedBadge />}
          {extra?.(field.name)}
        </Stack>
      )}
      <Control {...props} error={!!error} describedBy={describedBy} editing={editing} onEditing={setEditing} />
      <Definitions field={field} definitions={definitions} />
      {!errorAt && <ErrorMessage field={field} text={error} />}
      {description}
    </Box>
  );
  // in a table, the cell has no icon: the mouse has the descriptions of its row and column in their headers
  return dense && field.description ? <DescriptionTip field={field} open={byKey} hover={false}>{box}</DescriptionTip> : box;
});

/**
 * The question the keyboard is on stands out: a white card with a bar of the form's blue on its left. Its padding is
 * taken back by a negative margin, so the questions do not move, nor take more room, when it comes and goes.
 */
const CURRENT_SX = {
  px: 1, py: 0.75, mx: -1, my: -0.75, borderRadius: 1.5, transition: "background-color 120ms, box-shadow 120ms",
  "&:focus-within": {
    bgcolor: "background.paper",
    boxShadow: (theme: { palette: { primary: { main: string } } }) => `inset 3px 0 0 ${theme.palette.primary.main}, 0 1px 4px rgba(0, 0, 0, 0.12)`,
  },
} as const;

/** An answer copied from the plot before: outlined, so that it is checked, not taken on trust */
const COPIED_SX = {
  outline: 2, outlineStyle: "dashed", outlineColor: "warning.main", outlineOffset: 4, borderRadius: 1,
} as const;

function CopiedBadge() {
  const t = useT();
  return (
    <Tooltip title={t("entry.copiedHint")}>
      <Box component="span" data-testid="entry-copied" sx={{ ml: 0.5, px: 0.75, borderRadius: 1, fontSize: 11, fontWeight: 700,
        lineHeight: "18px", bgcolor: "warning.main", color: "warning.contrastText" }}>
        {t("entry.copied")}
      </Box>
    </Tooltip>
  );
}

/**
 * A question that needs an answer: a discreet star after its label, for the eyes only (its tooltip for the mouse); a
 * screen reader hears it from the control, which says aria-required.
 */
function RequiredMark() {
  const t = useT();
  return (
    <Tooltip title={t("entry.requiredMark")}>
      <Box component="span" aria-hidden data-testid="entry-required"
        sx={{ ml: 0.5, color: "text.secondary", fontWeight: 400, cursor: "help" }}>*</Box>
    </Tooltip>
  );
}

/**
 * error: outlined in red; describedBy: the id of its error message; editing: typed in and not left yet, told by the
 * boxes (onEditing)
 */
type ControlProps = FieldProps & { error: boolean; describedBy?: string; editing: boolean; onEditing: (editing: boolean) => void };

function Control(props: ControlProps) {
  const { field } = props;
  if (field.readOnly) return <ReadOnlyValue {...props} />;
  switch (field.type) {
    case "code": return (
      <>
        {/* a dropdown of a few answers is shown as buttons: each one in view, answered with one click or one key */}
        {codeControl(field, props.items) === "select" ? <CodeSelect {...props} /> : <CodeButtons {...props} />}
        <Qualifiers {...props} />
      </>
    );
    case "boolean": return <BooleanInput {...props} />;
    case "integer":
    case "real": return <TextInput {...props} numeric />;
    case "text": return <TextInput {...props} />;
    case "memo": return <TextInput {...props} multiline />;
    case "date": return <DateTimeInput {...props} kind="date" />;
    case "time": return <DateTimeInput {...props} kind="time" />;
    case "coordinate": return <CoordinateInput {...props} />;
    case "integerRange":
    case "realRange": return <RangeInput {...props} />;
    default: return <UnsupportedNotice />;
  }
}

function UnsupportedNotice() {
  const t = useT();
  return <Typography variant="body2" color="text.secondary" sx={{ fontStyle: "italic" }}>{t("entry.unsupported")}</Typography>;
}

function ReadOnlyValue({ field, value, info, dense }: FieldProps) {
  const t = useT();
  let text = value;
  if (field.type === "code" && field.code) {
    text = parseCodes(value).map(({ code: c, qualifier }) => (field.code!.items.find((i) => i.code === c)?.label
      ?? info?.possibleCodedItems?.find((i) => i.code === c)?.label ?? c) + (qualifier ? `: ${qualifier}` : "")).join(", ");
  } else if (field.type === "boolean") {
    text = value === "true" ? t("entry.yes") : value === "false" ? t("entry.no") : "";
  }
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: "baseline" }}>
      <Typography variant="body1" sx={{ fontWeight: 500 }}>{text || "—"}{text && field.unit ? ` ${field.unit}` : ""}</Typography>
      {/* in a table, the column says it once */}
      {field.calculated && !dense && <Typography variant="caption" color="text.secondary">{t("entry.calculated")}</Typography>}
    </Stack>
  );
}

/**
 * Items as chips that wrap: every option visible at once, one click to answer (the balloon's buttons). A single choice
 * stays chosen when clicked again; the × after it (for the mouse), or Delete or Backspace on its buttons, clears it.
 * The question is one Tab stop: Left and Right go from answer to answer (Up and Down to the question before or after),
 * Space or Enter picks one, and 1 to 9 the n-th.
 */
function CodeButtons({ field, value, items, parentLabel, onChange, error, describedBy, required }: ControlProps) {
  const t = useT();
  const answeredByKey = useContext(AnsweredByKey);
  const answered = useContext(Answered);
  const group = useRef<HTMLDivElement>(null);
  // the code of the answer focused, which keeps the question's Tab stop while the focus is among the answers
  const [focused, setFocused] = useState<string | null>(null);
  const selected = parseCodes(value).map((c) => c.code);
  if (!items.length) {
    return <Typography variant="body2" color="text.secondary">{parentLabel ? t("entry.chooseParent", { parent: parentLabel }) : t("entry.noOptions")}</Typography>;
  }
  // The Tab stop: the answer focused, else the one chosen (Tab lands on it), else the first
  const focusedAt = items.findIndex((i) => i.code === focused);
  const stop = focusedAt >= 0 ? focusedAt : Math.max(0, items.findIndex((i) => selected.includes(i.code)));
  const pick = (code: string, byKey: boolean) => {
    const codes = clickCode(selected, code, !!field.multiple);
    if (codes) onChange(field.name, selectCodes(value, codes));
    // a single choice made from the keyboard is done with, even when it was the answer already chosen
    if (byKey && !field.multiple) answeredByKey(field.name);
    // one chosen with the mouse (not the one chosen already, clicked again): on to the next question
    else if (!byKey && !field.multiple && codes?.length) answered(field.name);
  };
  const clearable = !field.multiple && selected.length > 0;
  // the × goes once the answer is cleared: the focus goes to the question, not to the page
  const clear = () => {
    onChange(field.name, selectCodes(value, []));
    group.current?.querySelector<HTMLElement>("[role=radio]")?.focus();
  };
  // The × beside the answers, out of their group, and wrapping after them: it never moves them when it comes and goes
  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 0.75 }}
      onKeyDown={(e) => {
        if (clearable && (e.key === "Delete" || e.key === "Backspace")) { e.preventDefault(); clear(); return; }
        const chips = [...(group.current?.querySelectorAll<HTMLElement>("[data-code]") ?? [])];
        const at = chips.indexOf(e.target as HTMLElement);
        // the ×, focused by a click, is no answer: its keys are its own
        if (at < 0) return;
        const action = choiceKey(e, at, items.length);
        if (!action) return;
        e.preventDefault();
        if ("focus" in action) {
          chips[action.focus]?.focus();
        } else {
          chips[action.pick]?.focus();
          pick(items[action.pick].code, true);
        }
      }}>
      <Box ref={group} role={field.multiple ? "group" : "radiogroup"} aria-label={field.label} id={field.name}
        aria-invalid={error || undefined} aria-describedby={describedBy} aria-required={required || undefined}
        // the focus gone elsewhere, Tab comes back to the answer chosen
        onBlur={(e) => { if (!group.current?.contains(e.relatedTarget as Node | null)) setFocused(null); }}
        sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, ...KEY_HINTS_SX, ...(error && { p: 0.5, borderRadius: 2, outline: 1, outlineColor: "error.main" }) }}>
        {items.map((item, i) => {
          const on = selected.includes(item.code);
          const chip = (
            <Chip key={item.id} label={<>{item.label}<KeyHint index={i} /></>} clickable
              onClick={(e) => pick(item.code, isKeyboardClick(e))} onFocus={() => setFocused(item.code)} tabIndex={i === stop ? 0 : -1}
              icon={on ? <CheckIcon /> : undefined}
              role={field.multiple ? "checkbox" : "radio"} aria-checked={on} data-code={item.code}
              // a group of check boxes says neither: each one does
              aria-invalid={(field.multiple && error) || undefined} aria-describedby={field.multiple ? describedBy : undefined}
              sx={on ? CODE_ON_SX : CODE_SX} />
          );
          return item.description ? <Description key={item.id} title={item.description}>{chip}</Description> : chip;
        })}
      </Box>
      {clearable && <ClearButton onClear={clear} />}
    </Box>
  );
}

/** The × after the answers, for the mouse: the keyboard has Delete on the answers, so it is not in the Tab order */
function ClearButton({ onClear }: { onClear: () => void }) {
  const t = useT();
  return (
    <Tooltip title={t("entry.clear")}>
      <IconButton size="small" tabIndex={-1} aria-label={t("entry.clear")} data-testid="entry-clear" onClick={onClear}>
        <CloseIcon fontSize="small" />
      </IconButton>
    </Tooltip>
  );
}

/**
 * The number key of the answer at `index`, in a corner of its button: shown only while the question has the keyboard's
 * focus (see KEY_HINTS_SX), so the mouse never sees it, and over the button, so it moves nothing when it shows.
 */
function KeyHint({ index }: { index: number }) {
  if (index >= 9) return null;
  return <Box component="span" aria-hidden className="ce-key-hint" sx={KEY_HINT_SX}>{index + 1}</Box>;
}

/** On the answers of a question: their number keys shown while one of them has the keyboard's focus */
const KEY_HINTS_SX = {
  "& .ce-key-hint": { display: "none" },
  "&:has(.Mui-focusVisible) .ce-key-hint": { display: "block" },
} as const;
const KEY_HINT_SX = {
  position: "absolute", top: -6, left: -5, minWidth: 14, height: 14, px: "3px", borderRadius: 7, pointerEvents: "none",
  fontSize: 10, fontWeight: 700, lineHeight: "12px", textAlign: "center",
  bgcolor: "background.paper", color: "text.secondary", border: 1, borderColor: "divider",
} as const;

// The balloon's code buttons: cyan Bootstrap "info" buttons, dark teal once chosen
// The answer the keyboard is on is ringed: an outline around it, apart from its colour, which says whether it is chosen
const FOCUS_RING = { outline: "2px solid", outlineColor: "text.primary", outlineOffset: 2, zIndex: 1 } as const;
const CODE_SX = {
  position: "relative", height: "auto", minHeight: 32, py: 0.5, borderRadius: 1, border: 1, fontWeight: 500,
  bgcolor: "balloon.code", borderColor: "balloon.codeBorder", color: "balloon.codeText",
  "& .MuiChip-label": { whiteSpace: "normal" },
  "&:hover": { bgcolor: "balloon.codeHover" },
  "&.Mui-focusVisible": { bgcolor: "balloon.codeHover", ...FOCUS_RING },
} as const;
const CODE_ON_SX = {
  ...CODE_SX, fontWeight: 600,
  bgcolor: "balloon.codeOn", borderColor: "balloon.codeOnBorder", color: "balloon.codeOnText",
  "& .MuiChip-icon": { color: "inherit", fontSize: 18 },
  "&:hover": { bgcolor: "balloon.codeOn", filter: "brightness(1.1)" },
  "&.Mui-focusVisible": { bgcolor: "balloon.codeOn", filter: "brightness(1.1)", ...FOCUS_RING },
} as const;
const TOGGLE_SX = {
  ...CODE_SX, px: 2.5, fontWeight: 600, minHeight: 0, py: 0.75, gap: 0.5,
  "&.Mui-selected, &.Mui-selected:hover": { bgcolor: "balloon.codeOn", borderColor: "balloon.codeOnBorder", color: "balloon.codeOnText" },
  "& .MuiSvgIcon-root": { fontSize: 18, ml: -0.75 },
} as const;

/**
 * Long lists: a searchable dropdown. An answer picked from the keyboard (Enter) moves the focus on, as a number key on a
 * list of buttons: the next digits typed would go into its search box.
 */
function CodeSelect({ field, value, items, parentLabel, onChange, error, dense, describedBy, required }: ControlProps) {
  const t = useT();
  const answeredByKey = useContext(AnsweredByKey);
  const answered = useContext(Answered);
  const codes = parseCodes(value).map((c) => c.code);
  const byCode = (c: string) => items.find((i) => i.code === c) ?? { id: -1, code: c, label: c };
  const placeholder = !items.length && parentLabel ? t("entry.chooseParent", { parent: parentLabel }) : t("entry.select");
  const common = {
    id: field.name,
    options: items,
    size: "small" as const,
    disabled: !items.length && !codes.length,
    getOptionLabel: (o: CodeItem) => o.label,
    isOptionEqualToValue: (a: CodeItem, b: CodeItem) => a.code === b.code,
    noOptionsText: t("entry.noOptions"),
    // Typing part of a label then Enter picks the first match
    autoHighlight: true,
    renderOption: (p: HTMLAttributes<HTMLLIElement> & { key: Key }, o: CodeItem) => {
      const { key, ...rest } = p;
      return <li key={key} {...rest} title={o.description} data-code={o.code}>{o.label}</li>;
    },
    // in a table: wide enough to read the item, narrower in a narrow form, so the table fits without scrolling
    sx: dense ? { minWidth: 220, "@media (max-width: 480px)": { minWidth: 136 } } : undefined,
  };
  if (field.multiple) {
    return (
      <Autocomplete multiple {...common} value={codes.map(byCode)} disableCloseOnSelect
        onChange={(_, v) => onChange(field.name, selectCodes(value, v.map((i) => i.code)))}
        renderInput={(params) => <TextField {...params} error={error} placeholder={codes.length ? undefined : placeholder} slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, "aria-label": field.label, "aria-describedby": describedBy, "aria-required": required || undefined } }} />} />
    );
  }
  return (
    <Autocomplete {...common} value={codes.length ? byCode(codes[0]) : null}
      onChange={(e, v, reason) => {
        onChange(field.name, selectCodes(value, v ? [v.code] : []));
        if (v && reason === "selectOption") (e.type === "keydown" ? answeredByKey : answered)(field.name);
      }}
      renderInput={(params) => <TextField {...params} error={error} placeholder={placeholder} slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, "aria-label": field.label, "aria-describedby": describedBy, "aria-required": required || undefined } }} />} />
  );
}

/** "Other, specify": the text of each selected item that is qualifiable */
function Qualifiers({ field, value, items, onChange, dense }: ControlProps) {
  const t = useT();
  const qualifiable = parseCodes(value).filter((c) => items.find((i) => i.code === c.code)?.qualifiable
    ?? field.code?.items.find((i) => i.code === c.code)?.qualifiable);
  if (!qualifiable.length) return null;
  return (
    <Stack spacing={1} sx={{ mt: 1 }}>
      {qualifiable.map((c) => {
        const item = field.code!.items.find((i) => i.code === c.code);
        return <QualifierInput key={c.code} label={t("entry.specify", { item: item?.label ?? c.code })} name={field.name}
          qualifier={c.qualifier} dense={dense} onChange={(q, delay) => onChange(field.name, qualify(value, c.code, q), delay)} />;
      })}
    </Stack>
  );
}

function QualifierInput({ label, name, qualifier, dense, onChange }: { label: string; name: string; qualifier: string; dense?: boolean;
  onChange: (qualifier: string, delay: number) => void }) {
  const [draft, setDraft] = useDraft(qualifier, (d, v) => d.trim() === v.trim());
  const typing = useRef(false);
  return (
    <TextField size="small" label={label} value={draft} fullWidth={!dense} data-qualifier-of={name}
      onChange={(e) => { setDraft(e.target.value); typing.current = true; onChange(e.target.value, TYPING_DELAY); }}
      onBlur={() => { if (typing.current) { typing.current = false; onChange(draft, 0); } }} />
  );
}

/**
 * Yes and No, as the answers of a single choice: the one chosen stays chosen when clicked or pressed again, and the ×
 * after them (for the mouse), or Delete or Backspace on them, clears it.
 */
function BooleanInput({ field, value, onChange, error, describedBy, required }: ControlProps) {
  const t = useT();
  const answeredByKey = useContext(AnsweredByKey);
  const answered = useContext(Answered);
  const group = useRef<HTMLDivElement>(null);
  if (field.affirmativeOnly) {
    return <FormControlLabel control={<Checkbox id={field.name} checked={value === "true"} slotProps={{ input: { "aria-describedby": describedBy, "aria-required": required || undefined } }} onChange={(e) => onChange(field.name, e.target.checked ? "true" : "")} />} label={t("entry.yes")} />;
  }
  const clear = () => {
    onChange(field.name, "");
    group.current?.querySelector<HTMLElement>("button")?.focus();
  };
  // The group moves the focus with the arrows itself; 1 answers Yes and 2 No, as the n-th answer of a list
  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 0.75 }}>
      {/* a single choice, as the buttons of a list: a radio group, which says whether it is required or in error */}
      <ToggleButtonGroup ref={group} exclusive size="small" value={value || null} id={field.name} aria-label={field.label} role="radiogroup"
        aria-describedby={describedBy} aria-required={required || undefined} aria-invalid={error || undefined}
        onChange={(e, v: string | null) => {
          // null: the answer chosen, clicked or pressed again, which keeps it
          if (v) onChange(field.name, v);
          if (isKeyboardClick(e as unknown as { detail: number })) answeredByKey(field.name);
          else if (v) answered(field.name);
        }}
        onKeyDown={(e) => {
          if (value && (e.key === "Delete" || e.key === "Backspace")) { e.preventDefault(); clear(); return; }
          const action = choiceKey(e, 0, BOOLEAN_VALUES.length);
          if (!action || !("pick" in action)) return;
          e.preventDefault();
          group.current?.querySelectorAll<HTMLElement>("button")[action.pick]?.focus();
          // the same answer again changes nothing (a plot submitted stays so), but goes on to the next question
          if (value !== BOOLEAN_VALUES[action.pick]) onChange(field.name, BOOLEAN_VALUES[action.pick]);
          answeredByKey(field.name);
        }}
        sx={{ ...KEY_HINTS_SX, ...(error && { outline: 1, outlineColor: "error.main", borderRadius: 1 }) }}>
        {/* the answer chosen is ticked, as one of a list: not told by its colour alone */}
        <ToggleButton value="true" role="radio" aria-checked={value === "true"} aria-pressed={undefined} sx={TOGGLE_SX}>{value === "true" && <CheckIcon />}{t("entry.yes")}<KeyHint index={0} /></ToggleButton>
        <ToggleButton value="false" role="radio" aria-checked={value === "false"} aria-pressed={undefined} sx={TOGGLE_SX}>{value === "false" && <CheckIcon />}{t("entry.no")}<KeyHint index={1} /></ToggleButton>
      </ToggleButtonGroup>
      {value && <ClearButton onClear={clear} />}
    </Box>
  );
}
const BOOLEAN_VALUES = ["true", "false"] as const;

/**
 * Keeps what is typed locally while the debounced save runs, so the caret never jumps: a value coming
 * back from the store replaces the draft only when it is a different value (not "1,5" saved as "1.5").
 */
function useDraft(value: string, same: (draft: string, value: string) => boolean = (a, b) => a === b, initial = value): [string, (v: string) => void] {
  const [draft, setDraft] = useState(initial);
  // a value that comes back, not the one the box started from: a draft shown again (initial) stays
  const shown = useRef(value);
  useEffect(() => {
    if (shown.current === value) return;
    shown.current = value;
    setDraft((d) => (same(d, value) ? d : value));
  }, [value]);
  return [draft, setDraft];
}

/**
 * A text, or a number. A number that is none ("1.5x", which the server read as 1 and the box then showed with no word) is
 * not sent: it stays as typed, with a message under it, until it is corrected.
 */
function TextInput({ field, value, onChange, onDraftProblem, draftText, error, describedBy, required, dense, editing, onEditing, numeric, multiline }: ControlProps & { numeric?: boolean; multiline?: boolean }) {
  const t = useT();
  const answered = useContext(Answered);
  const invalid = (d: string) => (numeric ? numberProblem(field.type, d) : null);
  // what is typed stays while it is no number, whatever the server answers about what was sent before
  const [draft, setDraft] = useDraft(value, numeric ? (d, v) => normalizeNumber(d) === v || invalid(d) != null : undefined, draftText);
  // typed but still waiting for the typing pause: leaving the field saves at once
  const typing = useRef(false);
  const commit = (v: string, delay: number) => { if (!invalid(v)) onChange(field.name, numeric ? normalizeNumber(v) : v, delay); };
  const problem = invalid(draft);
  // said once the box is left: "-" or "1." is no number yet while typed
  const shown = editing ? null : problem;
  const helperId = `${field.name}-helper-text`;
  // the form refuses Submit while the box holds no number, until it does again or is hidden by an answer (draftErrors);
  // kept while another step is shown, which takes the box away
  useEffect(() => { if (numeric) onDraftProblem?.(field.name, problem, draft); }, [numeric, problem, draft, field.name, onDraftProblem]);
  return (
    <TextField id={field.name} size="small" fullWidth={!dense} value={draft} error={error || !!shown} multiline={multiline} minRows={multiline ? 3 : undefined}
      onChange={(e) => { setDraft(e.target.value); typing.current = true; onEditing(true); commit(e.target.value, TYPING_DELAY); }}
      onBlur={() => { onEditing(false); if (typing.current) { typing.current = false; commit(draft, 0); } }}
      // Enter in a box of one line: what is typed is saved, and the form goes on (to the next question, or step)
      onKeyDown={(e) => {
        if (multiline || !isPlainEnter(e.nativeEvent)) return;
        e.preventDefault();
        typing.current = false;
        onEditing(false);
        commit(draft, 0);
        if (!invalid(draft) && draft.trim() !== "") answered(field.name);
      }}
      helperText={shown ? t(shown) : undefined}
      slotProps={{
        htmlInput: { inputMode: numeric ? (field.type === "integer" ? "numeric" : "decimal") : undefined, "aria-label": field.label,
          "aria-describedby": [describedBy, shown ? helperId : null].filter(Boolean).join(" ") || undefined,
          "aria-invalid": error || !!shown || undefined, "aria-required": required || undefined },
        input: field.unit ? { endAdornment: <InputAdornment position="end">{field.unit}</InputAdornment> } : undefined,
        formHelperText: { id: helperId, sx: { mx: 0, fontWeight: 500 }, "data-testid": "entry-number-invalid" } as object,
      }}
      sx={numeric && !dense ? { maxWidth: 240 } : undefined} />
  );
}

/**
 * A date or a time, saved as a text box is: after the typing pause, or at once when left. Each digit of a year typed
 * is a date of its own to the browser (0002, 0020, 0202, 2026), which was saved every time.
 */
function DateTimeInput({ field, value, onChange, error, describedBy, required, onEditing, kind }: ControlProps & { kind: "date" | "time" }) {
  const shown = kind === "date" ? dateToInput(value) : timeToInput(value);
  const typing = useRef(false);
  return (
    <TextField id={field.name} size="small" type={kind} value={shown} error={error} sx={{ maxWidth: 220 }}
      slotProps={{ htmlInput: { "aria-label": field.label, "aria-describedby": describedBy, "aria-required": required || undefined } }}
      onChange={(e) => {
        typing.current = true;
        onEditing(true);
        onChange(field.name, kind === "date" ? dateFromInput(e.target.value) : e.target.value, TYPING_DELAY);
      }}
      // the value is the store's already: the same again saves it at once
      onBlur={() => { onEditing(false); if (typing.current) { typing.current = false; onChange(field.name, value, 0); } }} />
  );
}

function RangeInput({ field, value, onChange, error, describedBy, required, onEditing }: ControlProps) {
  const t = useT();
  // the two boxes as one draft: each alone would take the value of a range of one number for its own
  const [[dFrom, dTo], setDraft] = useState(() => rangeToInput(value));
  useEffect(() => setDraft((d) => rangeDraft(d, value)), [value]);
  const setFrom = (v: string) => setDraft(([, b]) => [v, b]);
  const setTo = (v: string) => setDraft(([a]) => [a, v]);
  const typing = useRef(false);
  const commit = (a: string, b: string, delay: number) => {
    typing.current = delay > 0;
    onChange(field.name, rangeFromInput(normalizeNumber(a), normalizeNumber(b)), delay);
  };
  // as in a text box, leaving one of the two saves at once what was typed; leaving both shows what is wrong
  const box = useRef<HTMLDivElement>(null);
  const onBlur = (e: FocusEvent) => {
    if (!box.current?.contains(e.relatedTarget as Node | null)) onEditing(false);
    if (typing.current) commit(dFrom, dTo, 0);
  };
  const inputMode = field.type === "integerRange" ? "numeric" : "decimal";
  const unit = field.unit ? { endAdornment: <InputAdornment position="end">{field.unit}</InputAdornment> } : undefined;
  return (
    <Stack ref={box} direction="row" spacing={1} sx={{ maxWidth: 360, pt: 0.75 }}>
      <TextField id={field.name} size="small" label={t("entry.from")} value={dFrom} error={error}
        slotProps={{ htmlInput: { inputMode, "aria-label": `${field.label} - ${t("entry.from")}`, "aria-describedby": describedBy, "aria-required": required || undefined }, input: unit }}
        onChange={(e) => { setFrom(e.target.value); onEditing(true); commit(e.target.value, dTo, TYPING_DELAY); }} onBlur={onBlur} />
      <TextField size="small" label={t("entry.to")} value={dTo} error={error}
        slotProps={{ htmlInput: { inputMode, "aria-label": `${field.label} - ${t("entry.to")}`, "aria-describedby": describedBy, "aria-required": required || undefined }, input: unit }}
        onChange={(e) => { setTo(e.target.value); onEditing(true); commit(dFrom, e.target.value, TYPING_DELAY); }} onBlur={onBlur} />
    </Stack>
  );
}

function CoordinateInput({ field, value, onChange, onDraftProblem, draftText, error, describedBy, required, editing, onEditing }: ControlProps) {
  const t = useT();
  const [lat, lon] = coordinateToInput(value);
  // the two boxes as the form keeps them while another step is shown (a line break: a comma may be a decimal one)
  const [kLat, kLon] = draftText?.split("\n") ?? [lat, lon];
  const sameNumber = (d: string, v: string) => normalizeNumber(d) === v;
  const [dLat, setLat] = useDraft(lat, sameNumber, kLat);
  const [dLon, setLon] = useDraft(lon, sameNumber, kLon);
  // one number alone is not sent, and Submit is refused meanwhile
  const problem = coordinateProblem(dLat, dLon);
  useEffect(() => { onDraftProblem?.(field.name, problem, `${dLat}\n${dLon}`); }, [problem, dLat, dLon, field.name, onDraftProblem]);
  // said once the focus left both boxes: the longitude is not missing while the latitude is typed
  const shown = editing ? null : problem;
  const helperId = `${field.name}-helper-text`;
  const describe = [describedBy, shown ? helperId : null].filter(Boolean).join(" ") || undefined;
  const typing = useRef(false);
  const commit = (a: string, b: string, delay: number) => {
    typing.current = delay > 0;
    if (!coordinateProblem(a, b)) onChange(field.name, coordinateFromInput(normalizeNumber(a), normalizeNumber(b)), delay);
  };
  const box = useRef<HTMLDivElement>(null);
  const onBlur = (e: FocusEvent) => {
    if (!box.current?.contains(e.relatedTarget as Node | null)) onEditing(false);
    if (typing.current) commit(dLat, dLon, 0);
  };
  return (
    <Box ref={box} sx={{ pt: 0.75 }}>
      <Stack direction="row" spacing={1}>
        <TextField id={field.name} size="small" label={t("entry.latitude")} value={dLat} error={error || (!!shown && !dLat.trim())} slotProps={{ htmlInput: { inputMode: "decimal", "aria-label": `${field.label} - ${t("entry.latitude")}`, "aria-describedby": describe, "aria-required": required || undefined } }}
          onChange={(e) => { setLat(e.target.value); onEditing(true); commit(e.target.value, dLon, TYPING_DELAY); }} onBlur={onBlur} />
        <TextField size="small" label={t("entry.longitude")} value={dLon} error={error || (!!shown && !dLon.trim())} slotProps={{ htmlInput: { inputMode: "decimal", "aria-label": `${field.label} - ${t("entry.longitude")}`, "aria-describedby": describe, "aria-required": required || undefined } }}
          onChange={(e) => { setLon(e.target.value); onEditing(true); commit(dLat, e.target.value, TYPING_DELAY); }} onBlur={onBlur} />
      </Stack>
      {shown && <FormHelperText id={helperId} error sx={{ mx: 0, fontWeight: 500 }}>{t(shown)}</FormHelperText>}
    </Box>
  );
}

