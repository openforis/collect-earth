import { type ReactElement, type Ref, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Alert from "@mui/material/Alert";
import Autocomplete from "@mui/material/Autocomplete";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import TextField from "@mui/material/TextField";
import Link from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import Tab from "@mui/material/Tab";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Tabs from "@mui/material/Tabs";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import AddIcon from "@mui/icons-material/Add";
import CheckIcon from "@mui/icons-material/Check";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import CloudDoneOutlinedIcon from "@mui/icons-material/CloudDoneOutlined";
import CloudOffOutlinedIcon from "@mui/icons-material/CloudOffOutlined";
import CloudUploadOutlinedIcon from "@mui/icons-material/CloudUploadOutlined";
import ContentCopyIcon from "@mui/icons-material/ContentCopyOutlined";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutlineOutlined";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutlineOutlined";
import SendIcon from "@mui/icons-material/Send";
import WarningAmberOutlinedIcon from "@mui/icons-material/WarningAmberOutlined";
import { type RecordSync, type SaveIcon, type SaveView, saveView } from "./saveView";
import { type MessageKey, useT } from "./i18n";
import { escapeBlurs, isCopyKey, isTyping, mayAdvance, mayTakeFocus, panelKey, questionKey, submitOnKey } from "./shortcuts";
import { Logo } from "../Logo";
import { Answered, AnsweredByKey, Copied, ErrorLine, FieldView, type LabelExtra, LabelExtraContext, VISUALLY_HIDDEN, errorAnnouncement, errorText, shownError } from "./fields";
import {
  type CodeItem, type Field, type FocusTarget, type FormModel, type GroupItem, type InfoItem, type Item, type MultipleItem, type Step,
  type TableItem, type TableTotal, type TotalRule, advanceTarget, answeredWithKeys, answersToCopy, availableItems, columnFillTargets, columnTotal,
  draftErrors, entityCount, errorList, ruleMet, sharedColumnError, totalGap,
  fieldsOfStep, firstToAnswer, indexedField, isTabVisible, isVisible, itemFields, neededByTab, openingTarget, parseCodes,
  stepAfterAnswer, stepsOf, summaryLines, tabsWithErrors,
} from "./model";
import { PERIOD_STATUSES, PERIOD_STATUS_FIELD, earlierToCopy, type PeriodStatus } from "./period";
import type { FormState, FormStore, SaveState } from "./store";
import { TypeAhead, afterRender, endOfMove, heldText } from "./typeAhead";

/** A narrow form, e.g. in the panel of Google Earth Web: every pixel goes to the questions. */
const NARROW = "@media (max-width: 480px)";
/** What answers a question from the keyboard, inside its box ([data-field]) */
const CONTROL = "input:not([disabled]), textarea, [role=radio], [role=checkbox], button";
/**
 * The longest the server's answer to an answer from the keyboard is waited for, the keys typed meanwhile held (see
 * answeredByKey); they are dropped past it
 */
const ADVANCE_WAIT = 3000;
/** The longest the keys typed ahead are held, whatever happens: past it they are dropped, never pressed blindly */
const TYPE_AHEAD_WAIT = ADVANCE_WAIT + 1000;
const NONE_COPIED: ReadonlySet<string> = new Set();
/** How long after the save is answered the error of the question just answered is said: after "Saved", not over it */
const ERROR_SAY_DELAY = 500;

/** Something said to a screen reader, once (see LiveRegion) */
interface Announcement { text: string; at: number }

/** The text of a box set, as the keys would (React sees the input event) */
function typeInto(input: HTMLInputElement, text: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Resolves when `promise` does, or after `ms`, whichever comes first */
function within(promise: Promise<void>, ms: number): Promise<void> {
  let timer = 0;
  return Promise.race([promise, new Promise<void>((resolve) => { timer = window.setTimeout(resolve, ms); })])
    .finally(() => window.clearTimeout(timer));
}

/**
 * Whether the project is a cloud one (null until known) and where the record of plot `key` is: handed in by the page
 * around the form (in Collect Earth, cloud.ts), for the save message
 */
export type UseRecordSync = (key: string, saveState: SaveState) => { cloud: boolean | null; sync: RecordSync | null };

/**
 * height: the form's, the window's unless the page puts it in a box of its own (the designer's preview, in a dialog);
 * labelExtra: see LabelExtra
 */
export function FormApp({ store, useRecordSync, height = "100vh", labelExtra }: { store: FormStore; useRecordSync: UseRecordSync;
  height?: string; labelExtra?: LabelExtra }) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const t = useT();
  useEffect(() => { void store.load(); }, [store]);
  useEffect(() => store.watchActivity(), [store]);

  if (state.phase === "loading") {
    return (
      <Stack spacing={2} sx={{ alignItems: "center", justifyContent: "center", height }} data-testid="entry-loading">
        <CircularProgress />
        <Typography color="text.secondary">{t("entry.loading")}</Typography>
      </Stack>
    );
  }
  if (state.phase === "failed" || !state.model) {
    const error = state.failure === "noPlot" ? t("entry.noPlot") : t("entry.failed", { error: state.failure ?? "" });
    return (
      <Box sx={{ p: 2 }}>
        <Alert severity="error" data-testid="entry-failed" action={<Button color="inherit" size="small" onClick={store.retry}>{t("entry.retry")}</Button>}>{error}</Alert>
      </Box>
    );
  }
  return (
    <LabelExtraContext.Provider value={labelExtra ?? null}>
      <ReadyForm store={store} state={state} model={state.model} useRecordSync={useRecordSync} height={height} />
    </LabelExtraContext.Provider>
  );
}

function ReadyForm({ store, state, model, useRecordSync, height }: { store: FormStore; state: FormState; model: FormModel; useRecordSync: UseRecordSync;
  height: string }) {
  const t = useT();
  const content = useRef<HTMLDivElement>(null);
  // What the footer says of the save: on this computer, and in a cloud project whether the plot was sent (cloud.ts)
  // a correction is no record to sync: its panel says where it is
  const { cloud, sync } = useRecordSync(state.correction ? "" : state.placemarkId, state.saveState);
  const saveShown = saveView(state.saveState, state.retrying, cloud, sync);
  const errorTabs = tabsWithErrors(model, state.infos);
  const left = neededByTab(errorList(model, state.infos), (n) => store.value(n));
  const tab = model.tabs[state.tab] ?? model.tabs[0];
  const back = store.neighbourTab(-1);
  const next = store.neighbourTab(1);
  const info = model.tabs.flatMap((tb) => tb.items.filter((i): i is InfoItem => i.kind === "info"));
  // the header goes on the first step, which is not tab 0 when that one has nothing to fill in
  const firstStep = Math.max(0, model.tabs.findIndex((tb) => isTabVisible(tb, state.infos)));

  /** The steps shown and their questions as they are now, for the moves of the focus (see advanceTarget) */
  const stepsNow = useCallback((): Step[] => {
    const now = store.getState();
    if (!now.model) return [];
    const byName = store.fieldsByName();
    return stepsOf(now.model, now.infos, (f) => {
      if (f.readOnly || f.type === "unsupported") return null;
      // a list whose answers depend on a question not answered yet has nothing to answer
      const byKey = answeredWithKeys(f) && (f.type !== "code" || availableItems(f, now.infos, now.pending, byName).length > 0);
      const empty = store.value(f.name).trim() === "";
      return { name: f.name, byKey, needed: store.isRequired(f.name) && empty, empty };
    });
  }, [store]);
  /** The steps with something in error now (a required question left empty is one) */
  const errorTabsNow = useCallback((): Set<number> => {
    const now = store.getState();
    return now.model ? tabsWithErrors(now.model, now.infos) : new Set();
  }, [store]);

  /**
   * The control of a question shown that the keyboard answers it with, its answer chosen if it has one; for none, the
   * step button (Submit when shown)
   */
  const controlOf = useCallback((name: string | null): HTMLElement | null => {
    if (name == null) return document.querySelector<HTMLElement>("[data-step-button]");
    const box = content.current?.querySelector(`[data-field="${CSS.escape(name)}"]`);
    return box?.querySelector<HTMLElement>("[aria-checked=true]") ?? box?.querySelector<HTMLElement>(CONTROL) ?? null;
  }, []);

  /** The control the form is focusing itself: no focus the user moved (see the moves of answeredByKey, and Copied) */
  const ownFocus = useRef<Element | null>(null);
  const focusOwn = useCallback((control: HTMLElement | null) => {
    if (!control) return;
    ownFocus.current = control;
    control.focus({ preventScroll: true });
    ownFocus.current = null;
    bringIntoView(content.current, control);
  }, []);

  // A change of step the user made makes a move of the focus on its way stale; one the move made itself does not
  const advance = useRef(0);
  const ownTab = useRef<number | null>(null);
  useEffect(() => {
    if (ownTab.current === state.tab) ownTab.current = null;
    else advance.current++;
  }, [state.tab]);

  /** The focus to a question or a step button, on its step, once rendered; `done` is told the control focused */
  const focusTarget = useCallback((target: FocusTarget, done?: (control: HTMLElement | null) => void) => {
    if (target.tab !== store.getState().tab) {
      ownTab.current = target.tab;
      store.setTab(target.tab);
      content.current?.scrollTo({ top: 0 });
    }
    afterRender(() => {
      const control = controlOf(target.name) ?? controlOf(null);
      focusOwn(control);
      done?.(control);
    });
  }, [store, controlOf, focusOwn]);

  /**
   * To a step. With `focus`, the keyboard is ready on it: on its first question to answer, else on its step button
   * (Submit on the last step, where Next is gone with the focus it had), never left on the page, where the number keys
   * do nothing.
   */
  const goTo = useCallback((index: number, focus = true) => {
    store.setTab(index);
    content.current?.scrollTo({ top: 0 });
    if (!focus) return;
    afterRender(() => {
      if (store.getState().tab !== index || !document.hasFocus()) return;
      (controlOf(firstToAnswer(stepsNow(), index)) ?? controlOf(null))?.focus();
    });
  }, [store, stepsNow, controlOf]);
  /** To a question, on its tab: in view, and ready to be answered from the keyboard */
  const goToField = useCallback((index: number, name: string) => {
    if (index !== store.getState().tab) goTo(index, false);
    // once the tab is rendered
    afterRender(() => {
      const box = content.current?.querySelector<HTMLElement>(`[data-field="${CSS.escape(name)}"]`);
      if (!box) return;
      box.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
      box.querySelector<HTMLElement>(CONTROL)?.focus({ preventScroll: true });
    });
  }, [store, goTo]);

  // Errors after a submit: to the first one, on the tab the submit moved to (not those listed on opening the plot)
  useEffect(() => {
    if (!state.submitErrors?.length || store.getState().incomplete) return;
    const first = state.submitErrors.find((e) => e.tab === store.getState().tab) ?? state.submitErrors[0];
    goToField(first.tab, first.field.name);
  }, [state.submitErrors, store, goToField]);

  // Said to a screen reader: the focus moved where it was not expected, the answers copied (see LiveRegion)
  const [announced, setAnnounced] = useState<Announcement | null>(null);
  const announce = useCallback((text: string) => setAnnounced({ text, at: Date.now() }), []);
  /** The question just answered, put in error by its save: said, the focus having moved on from it */
  const sayError = useCallback((name: string) => {
    window.setTimeout(() => {
      const field = store.fieldsByName()[name];
      const text = field && errorAnnouncement(t, field, store.value(name), store.getState().infos[name]);
      if (text) announce(text);
    }, ERROR_SAY_DELAY);
  }, [store, t, announce]);

  // Once, when the plot opens (a plot has a page of its own), and once the server said which questions are shown: the
  // first one needed and answered with keys takes the focus, to be answered from the keyboard, and the keys of the plots
  // map work. Only on the step shown, the first: its step button when only a step after it needs one (see
  // openingTarget). None when all are answered (a key pressed in a plot looked at again must not edit it), and none when
  // the user put the focus elsewhere meanwhile (see focusIsFree).
  const opened = useRef(false);
  const known = Object.keys(state.infos).length > 0;
  useEffect(() => {
    if (opened.current || !known) return;
    opened.current = true;
    // once the questions are rendered
    afterRender(() => {
      const target = openingTarget(stepsNow(), store.getState().tab);
      if (target && focusIsFree()) focusTarget(target);
    });
  }, [known, store, stepsNow, focusTarget]);

  // The keys typed while the focus moves on from an answer given from the keyboard (see answeredByKey): held, those typed
  // on the answer given, on the control the focus moved to or on the page, until the server answered with what is shown
  // now (see TypeAhead); never those typed in a box elsewhere. A click, or the focus moved by the user, ends the move, the
  // keys held dropped. After the focus moved where it was not expected, the number keys are dropped for a moment.
  const typeAhead = useRef(new TypeAhead());
  const move = useRef<{ ticket: number; from: Element | null; landed: Element | null } | null>(null);
  const dropMove = useCallback(() => {
    if (!move.current) return;
    move.current = null;
    typeAhead.current.end("abandon", performance.now());
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const m = move.current;
      const onMove = m != null && (e.target === m.from || e.target === m.landed || e.target === document.body);
      if (typeAhead.current.key(e, performance.now(), onMove) === "pass") return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const onFocus = (e: FocusEvent) => { if (e.target !== ownFocus.current) dropMove(); };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", dropMove, true);
    window.addEventListener("focusin", onFocus, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", dropMove, true);
      window.removeEventListener("focusin", onFocus, true);
    };
  }, [dropMove]);
  /**
   * The keys held, pressed in order on the control the focus moved to (typed in it, when it is a box: the search of a
   * long list). One that answers starts the next move, which holds those after it in turn.
   */
  const pressHeld = useCallback((control: Element, held: string[]) => {
    for (let i = 0; i < held.length; i++) {
      if (move.current) {
        typeAhead.current.hold(held.slice(i));
        return;
      }
      const key = held[i];
      const input = isTyping(control) && control instanceof HTMLInputElement ? control : null;
      const text = input ? heldText(input.value, key) : null;
      if (input && text !== null) {
        typeInto(input, text);
      } else if (!(isTyping(control) && key.length === 1)) {
        control.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      }
    }
  }, []);

  /**
   * To step `tab`, the one before done with (see stepAfterAnswer): its first question needed, else its first choice not
   * answered yet, else its first question, with the keyboard on it; a screen reader is told.
   */
  const toStep = useCallback((tab: number) => {
    ownTab.current = tab;
    goTo(tab, false);
    afterRender(() => {
      if (store.getState().tab !== tab) return;
      const step = stepsNow().find((s) => s.tab === tab);
      const q = step?.questions.find((x) => x.needed && x.byKey) ?? step?.questions.find((x) => x.byKey && x.empty) ?? step?.questions[0];
      if (document.hasFocus()) focusOwn(controlOf(q?.name ?? null));
      announce(t("entry.movedToStep", { step: store.getState().model?.tabs[tab]?.label ?? "" }));
    });
  }, [store, t, goTo, stepsNow, controlOf, focusOwn, announce]);

  // A single choice answered from the keyboard: the focus moves on at once, to the next question needed that is answered
  // with keys, on this step or the next one that needs one, else to the footer's step button (Submit once nothing is
  // left), for Enter to go on (see advanceTarget); never into a text. Not if the user moved the focus meanwhile. The keys
  // typed meanwhile wait for the server's answer to the save, which says what is shown now: they are pressed on the
  // control the focus moved to if that is still where the answer leads; else (the answer hid it, or showed a question
  // above it, or Submit came in Next's place) they are dropped, and the focus goes where it leads, which a screen reader
  // is told (see endOfMove). Each answer, and each change of step by the user, makes the move of an answer before it stale.
  const answeredByKey = useCallback((name: string) => {
    const from = document.activeElement;
    const fromTab = store.getState().tab;
    const ticket = ++advance.current;
    typeAhead.current.start();
    move.current = { ticket, from, landed: null };
    const mine = () => move.current?.ticket === ticket;
    // the server never answered, or the page stopped drawing: the keys held are dropped, never pressed blindly
    window.setTimeout(() => { if (mine()) dropMove(); }, TYPE_AHEAD_WAIT);
    // once the answer is rendered
    afterRender(() => {
      if (!mine()) return;
      if (!mayAdvance(document.hasFocus(), document.activeElement, from, document.body, ticket !== advance.current)) {
        dropMove();
        return;
      }
      const target = advanceTarget(stepsNow(), fromTab, name);
      focusTarget(target, (landed) => {
        if (!mine()) return;
        move.current = { ticket, from, landed };
        void within(store.whenSaved(), ADVANCE_WAIT).then(() => afterRender(() => {
          sayError(name);
          if (!mine()) return;
          // not saved, or not answered in time: what is shown is not known
          const saveState = store.getState().saveState;
          if (saveState === "unsaved" || saveState === "saving" || saveState === "error") {
            dropMove();
            return;
          }
          const steps = stepsNow();
          const real = advanceTarget(steps, fromTab, name);
          // nothing more to answer with keys on the step, and the step done with: on to the next one not done with
          const after = real.name == null && real.tab === fromTab ? stepAfterAnswer(steps, fromTab, errorTabsNow()) : null;
          if (typeof after === "number") {
            move.current = null;
            typeAhead.current.end("abandon", performance.now());
            toStep(after);
            return;
          }
          const realControl = controlOf(real.name) ?? controlOf(null);
          const shown = target.name == null || steps.some((s) => s.questions.some((q) => q.name === target.name));
          const how = endOfMove(target, real, shown, landed != null && landed.isConnected && realControl === landed);
          move.current = null;
          const held = typeAhead.current.end(how, performance.now());
          if (how === "replay") {
            if (landed) pressHeld(landed, held);
            return;
          }
          if (!realControl) return;
          focusTarget(real);
          const label = (real.name != null ? store.fieldsByName()[real.name]?.label : null) ?? realControl.textContent ?? "";
          announce(t(held.length ? "entry.focusMovedKeys" : "entry.focusMoved", { label }));
        }));
      });
    });
  }, [store, t, stepsNow, errorTabsNow, controlOf, focusTarget, dropMove, pressHeld, announce, toStep, sayError]);

  // A single choice answered with the mouse, or Enter in a box: once the server said what is shown now (an answer may show
  // the question that depends on it), the step done with goes on to the next one not done with (see stepAfterAnswer),
  // and everything done with to the big Submit; else the next question of the step still unanswered comes into view,
  // with the keyboard on it, so the next answer needs no scrolling. Nothing when every question after it is answered (a
  // plot looked at again does not jump), nor when the user clicked, or moved to another question, meanwhile.
  const clicks = useRef(0);
  useEffect(() => {
    const onPointer = () => { clicks.current++; };
    window.addEventListener("pointerdown", onPointer, true);
    return () => window.removeEventListener("pointerdown", onPointer, true);
  }, []);
  const answered = useCallback((name: string) => {
    const ticket = ++clicks.current;
    const tabNow = store.getState().tab;
    void within(store.whenSaved(), ADVANCE_WAIT).then(() => afterRender(() => {
      sayError(name);
      if (clicks.current !== ticket || store.getState().tab !== tabNow || !document.hasFocus()) return;
      const on = document.activeElement?.closest?.("[data-field]")?.getAttribute("data-field");
      if (on != null && on !== name) return;
      const after = stepAfterAnswer(stepsNow(), tabNow, errorTabsNow());
      if (typeof after === "number") {
        toStep(after);
        return;
      }
      if (after === "submit") {
        focusOwn(controlOf(null));
        return;
      }
      const boxes = questionBoxes(content.current, true);
      const at = boxes.findIndex((b) => b.getAttribute("data-field") === name);
      const next = boxes.slice(at + 1).find((b) => store.value(b.getAttribute("data-field") ?? "").trim() === "");
      if (next) focusOwn(controlOf(next.getAttribute("data-field")));
    }));
  }, [store, stepsNow, errorTabsNow, toStep, controlOf, focusOwn, sayError]);

  // Up and Down: to the question before or after, its answer chosen if it has one (see questionKey for where the keys
  // are the control's own). Down past the last question goes to the step button. Not in a table, whose cells Tab goes
  // through.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const way = questionKey(e);
      if (!way) return;
      const target = e.target as Element;
      if (target !== document.body && !content.current?.contains(target)) return;
      if (target.closest?.("table")) return;
      const boxes = questionBoxes(content.current, false);
      const box = target.closest?.("[data-field]");
      const at = box ? boxes.indexOf(box as HTMLElement) : -1;
      if (box && at < 0) return;
      const to = way === "next" ? at + 1 : at < 0 ? -1 : at - 1;
      if (to < 0) return;
      e.preventDefault();
      const control = to < boxes.length ? controlOf(boxes[to].getAttribute("data-field")) : controlOf(null);
      if (!control) return;
      control.focus({ preventScroll: true });
      bringIntoView(content.current, control);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [controlOf]);

  // Ctrl+Enter submits, before the focused chip or button sees it (see submitOnKey)
  useEffect(() => {
    const onSubmitKey = (e: KeyboardEvent) => { submitOnKey(e, () => void store.submit()); };
    window.addEventListener("keydown", onSubmitKey, true);
    return () => window.removeEventListener("keydown", onSubmitKey, true);
  }, [store]);

  // "Same as previous plot": the choices and Yes or No of the plot submitted before, copied to the questions of the step
  // left empty. Each goes through setValue, and is saved as if given by hand; one a list of this plot does not offer
  // (another parent chosen) is left out. They stay marked until the user looks at them (focuses, clicks or types in
  // one), or the plot is submitted: they are to be checked, not taken on trust.
  const [copied, setCopied] = useState<ReadonlySet<string>>(NONE_COPIED);
  const looked = useCallback((target: EventTarget | null) => {
    const name = (target as Element | null)?.closest?.("[data-field]")?.getAttribute("data-field");
    if (!name) return;
    setCopied((c) => {
      if (!c.has(name)) return c;
      const rest = new Set(c);
      rest.delete(name);
      return rest;
    });
  }, []);
  useEffect(() => { if (state.submitted) setCopied(NONE_COPIED); }, [state.submitted]);
  /** Copies what the step shown may copy now; the questions copied */
  const copyNow = useCallback((): string[] => {
    const now = store.getState();
    const step = now.model?.tabs[now.tab];
    if (!now.previous || !now.model || !step) return [];
    const byName = store.fieldsByName();
    const done: string[] = [];
    for (const [name, value] of answersToCopy(fieldsOfStep(step, now.infos), now.model.keys, now.previous.answers, (n) => store.value(n))) {
      const field = byName[name];
      if (field?.code) {
        // after the copy of the question it depends on, if it is one
        const items = availableItems(field, store.getState().infos, store.getState().pending, byName);
        if (!parseCodes(value).every((c) => items.some((i) => i.code === c.code))) continue;
      }
      store.setValue(name, value);
      done.push(name);
    }
    return done;
  }, [store]);
  const copyPrevious = useCallback(() => {
    // a plot submitted is not changed by a key, nor a click: it is taken back by a change of the collector's only
    if (store.getState().submitted) return;
    const tabNow = store.getState().tab;
    const first = copyNow();
    if (!first.length) return;
    const all = new Set(first);
    const show = () => {
      setCopied((c) => new Set([...c, ...all]));
      announce(all.size === 1 ? t("entry.copiedAnnounceOne") : t("entry.copiedAnnounce", { count: all.size }));
    };
    show();
    // the focus on the first answer copied, to be checked before Enter goes on: never on Submit at once
    afterRender(() => { if (document.hasFocus()) focusOwn(controlOf(first[0])); });
    // The server's answer shows the questions the copies decide on (a subdivision of the land use): copied too, once
    void within(store.whenSaved(), ADVANCE_WAIT).then(() => afterRender(() => {
      if (store.getState().tab !== tabNow || store.getState().submitted) return;
      const more = copyNow();
      if (!more.length) return;
      more.forEach((name) => all.add(name));
      show();
    }));
  }, [store, t, copyNow, controlOf, focusOwn, announce]);

  /** A repeat survey's "Still the same": the earlier answers into the questions left empty, on every step, marked Copied */
  const sameAsEarlier = useCallback(() => {
    const now = store.getState();
    if (!now.period || !now.model) return;
    const copyAll = (): string[] => {
      const s = store.getState();
      if (!s.model || !s.period) return [];
      const byName = store.fieldsByName();
      const done: string[] = [];
      for (const [name, value] of earlierToCopy(s.model, s.infos, s.period.earlier.answers, (n) => store.value(n))) {
        const field = byName[name];
        if (field?.code) {
          const items = availableItems(field, store.getState().infos, store.getState().pending, byName);
          if (!parseCodes(value).every((c) => items.some((i) => i.code === c.code))) continue;
        }
        store.setValue(name, value);
        done.push(name);
      }
      return done;
    };
    const all = new Set(copyAll());
    const show = () => {
      if (!all.size) return;
      setCopied((c) => new Set([...c, ...all]));
      announce(all.size === 1 ? t("entry.copiedAnnounceOne") : t("entry.copiedAnnounce", { count: all.size }));
    };
    show();
    // The server's answer shows the questions the copies decide on: copied too, once
    void within(store.whenSaved(), ADVANCE_WAIT).then(() => afterRender(() => {
      if (store.getState().submitted) return;
      const more = copyAll();
      if (!more.length) return;
      more.forEach((name) => all.add(name));
      show();
    }));
  }, [store, t, announce]);

  // Alt+Left/Right change tab; P copies the answers of the plot before; "/", "N", "Esc" and Alt+1... go to the plots map,
  // whose keys they are (see panelKey)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key === "ArrowRight" && next >= 0) { e.preventDefault(); goTo(next); }
      else if (e.altKey && e.key === "ArrowLeft" && back >= 0) { e.preventDefault(); goTo(back); }
      // as on the plots map: Esc leaves the box typed in, a second one closes the form
      else if (escapeBlurs(e)) (e.target as HTMLElement).blur();
      else if (isCopyKey(e)) { e.preventDefault(); copyPrevious(); }
      else {
        const key = panelKey(e);
        if (key) { e.preventDefault(); store.passKey(key); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [store, next, back, goTo, copyPrevious]);

  const toCopy = state.previous && !state.submitted
    ? answersToCopy(fieldsOfStep(tab, state.infos), model.keys, state.previous.answers, (n) => store.value(n)).length : 0;

  const visibleTabs = model.tabs.map((tb, i) => ({ tb, i })).filter(({ tb, i }) => i === state.tab || isTabVisible(tb, state.infos));
  const stepsDone = visibleTabs.filter(({ i }) => !errorTabs.has(i)).length;
  // nothing left on any step, as the server said: before its first answer, nothing is known to be left
  const ready = known && errorTabs.size === 0;
  const stepsText = t("entry.stepsDone", { done: stepsDone, total: visibleTabs.length });
  // This step and those after it done with, nothing in error anywhere: Submit, big, under the questions (see FinishCard)
  const finished = ready && !(state.submitted && !state.submitting) && stepAfterAnswer(stepsNow(), state.tab, errorTabs) === "submit";
  const finishCard = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (finished) afterRender(() => { if (finishCard.current) bringIntoView(content.current, finishCard.current); });
  }, [finished]);

  return (
    <Stack sx={{ height, bgcolor: "background.default" }} data-testid="entry-form">
      {visibleTabs.length > 1 && (
        <Box sx={{ px: 1, pt: 1, [NARROW]: { px: 0.5, pt: 0.5 } }}>
          {/* The steps share the row; each says whether anything is left to answer on it */}
          <Tabs value={state.tab} onChange={(_, v: number) => goTo(v)} sx={{ "& .MuiTab-root": { flex: "1 1 auto" } }}>
            {visibleTabs.map(({ tb, i }) => (
              <Tab key={tb.id} value={i} data-testid={`entry-tab-${i}`} data-done={!errorTabs.has(i) || undefined}
                label={<StepLabel label={tb.label} done={!errorTabs.has(i)} left={left[i] ?? 0} failed={state.attempted && errorTabs.has(i)} />} />
            ))}
          </Tabs>
          <Tooltip title={stepsText}>
            <LinearProgress variant="determinate" value={(100 * stepsDone) / visibleTabs.length} color="success"
              aria-label={stepsText} data-testid="entry-steps-done"
              sx={{ mt: 0.75, height: 3, borderRadius: 2, bgcolor: "balloon.tab" }} />
          </Tooltip>
        </Box>
      )}

      {/* Over the questions, never scrolled away: a plot submitted already, which the first change takes back, and then
          the call to submit it again */}
      {state.unsubmitted ? (
        <Alert severity="warning" data-testid="entry-unsubmitted" sx={BANNER_SX}
          action={
            <Button color="inherit" variant="outlined" size="small" endIcon={state.submitting ? <CircularProgress size={14} color="inherit" /> : <SendIcon />}
              disabled={state.submitting} onClick={() => void store.submit()} data-testid="entry-resubmit" sx={{ whiteSpace: "nowrap" }}>
              {t("entry.resubmit")}
            </Button>
          }>
          {t("entry.unsubmitted")}
        </Alert>
      ) : state.alreadyFilled && (
        <Alert severity="info" onClose={store.dismissAlreadyFilled} data-testid="entry-already-filled" sx={BANNER_SX}>{t("entry.alreadyFilled")}</Alert>
      )}

      {/* A plot to correct: the reviewer's comment, whose answer the form starts from, where the answers differ */}
      <CorrectionPanel state={state} />

      {/* A learning plot just submitted (cloud training): the answers next to the golden ones, as the server scores them */}
      <TrainingFeedbackPanel store={store} state={state} />

      {/* the balloon's grey panel around the questions, edge to edge in a narrow form */}
      {/* a question copied from the plot before is looked at when the user focuses it, clicks or types in it */}
      <Box ref={content} onFocus={(e) => { if (e.target !== ownFocus.current) looked(e.target); }}
        onPointerDown={(e) => looked(e.target)} onKeyDown={(e) => looked(e.target)}
        sx={{ flex: 1, overflowY: "auto", mx: 1, mt: 1, px: 2, pt: 1.5, pb: 2,
        bgcolor: "balloon.panel", borderRadius: 1.5, [NARROW]: { mx: 0, mt: 0.75, px: 1.25, pt: 1.25, pb: 1.5, borderRadius: 0 } }}>
        {/* the whole height, for the big Submit to stand in the middle of the room left under the questions */}
        <Stack spacing={1.5} sx={{ minHeight: "100%" }}>
          {state.serverDown && (
            <Alert severity="warning" icon={<CloudOffOutlinedIcon />} data-testid="entry-server-down"
              action={<Button color="inherit" size="small" onClick={store.retry}>{t("entry.retry")}</Button>}>{t("entry.serverDown")}</Alert>
          )}
          {state.saveError != null && state.saveState === "error" && (
            <Alert severity="error" data-testid="entry-save-failed"
              action={<Button color="inherit" size="small" onClick={store.retry}>{t("entry.retry")}</Button>}>
              {state.saveError ? t("entry.saveFailed", { message: state.saveError }) : t("entry.saveFailedNoReason")}
            </Alert>
          )}
          {state.submitErrors && state.submitErrors.length > 0 && <ErrorSummary store={store} state={state} model={model} onGo={goToField} />}
          {model.unsupported.length > 0 && state.tab === firstStep && (
            <Alert severity="warning" variant="outlined">{t("entry.unsupportedSome", { names: model.unsupported.map((u) => u.name).join(", ") })}</Alert>
          )}
          {/* A repeat survey's plot: its main characteristics in the earlier period, and whether it is still the same */}
          {state.period && state.tab === firstStep && <PeriodHeader store={store} state={state} onSame={sameAsEarlier} />}
          {info.length > 0 && state.tab === firstStep && <HeaderInfo items={info} store={store} />}
          {toCopy > 0 && (
            <Box sx={{ display: "flex", justifyContent: "flex-end", mb: -1 }}>
              <Tooltip title={t("entry.copyPreviousHint", { key: "P" })} describeChild>
                <Button size="small" variant="outlined" startIcon={<ContentCopyIcon />} onClick={copyPrevious}
                  data-testid="entry-copy-previous" aria-keyshortcuts="P" sx={{ bgcolor: "background.paper" }}>
                  {t("entry.copyPrevious")}
                </Button>
              </Tooltip>
            </Box>
          )}
          <AnsweredByKey.Provider value={answeredByKey}>
            <Answered.Provider value={answered}>
              <Copied.Provider value={copied}>
                <TabContent store={store} state={state} items={tab.items} />
              </Copied.Provider>
              {finished && <FinishCard ref={finishCard} store={store} state={state} />}
            </Answered.Provider>
          </AnsweredByKey.Provider>
        </Stack>
      </Box>

      <LiveRegion state={state} view={saveShown} announced={announced} />

      {/* Back and Next only where there is a step to go to; Submit takes Next's place on the last step, and goes next
          to it on the others once nothing is left to answer on any */}
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", px: 1, py: 1, minHeight: 56,
        [NARROW]: { px: 0.75, py: 0.75, minHeight: 52 } }}>
        {/* the balloon's footer: the Collect Earth logo, then the step buttons */}
        <Logo sx={{ height: 38, mr: 0.5, [NARROW]: { display: "none" } }} />
        <Box sx={{ width: 40, flex: "none" }}>
          {back >= 0 && (
            <Tooltip title={`${t("entry.back")} (Alt+←)`}>
              <IconButton onClick={() => goTo(back)} aria-label={t("entry.back")} data-testid="entry-back"
                sx={{ border: 1, borderColor: "divider" }}><ChevronLeftIcon /></IconButton>
            </Tooltip>
          )}
        </Box>
        {/* a query of its width: too narrow for the words (Submit and Next both shown in a narrow panel), only the icon */}
        <Box sx={{ flex: 1, minWidth: 0, display: "flex", justifyContent: "center", containerType: "inline-size" }}>
          <SaveStatus state={state.saveState} view={saveShown} />
        </Box>
        <Stack direction="row" spacing={1} sx={{ flex: "none", justifyContent: "flex-end", alignItems: "center" }}>
          {(next < 0 || ready) && !finished && <SubmitButton store={store} state={state} />}
          {next >= 0 && (
            <Tooltip title="Alt+→" describeChild>
              <Button variant={ready ? "outlined" : "contained"} disableElevation endIcon={<ChevronRightIcon />}
                onClick={() => goTo(next)} data-testid="entry-next" data-step-button sx={STEP_BUTTON_SX}>
                {t("entry.next")}
              </Button>
            </Tooltip>
          )}
        </Stack>
      </Stack>
    </Stack>
  );
}

/**
 * Everything answered and nothing in error: Submit, big, in the middle of the form under the questions, in the footer's
 * place (which hides its own). It is the step button the moves of the focus go to (data-step-button).
 */
function FinishCard({ store, state, ref }: { store: FormStore; state: FormState; ref: Ref<HTMLDivElement> }) {
  const t = useT();
  return (
    <Stack ref={ref} spacing={1.5} data-testid="entry-finish" sx={{ alignItems: "center", textAlign: "center", py: 4, px: 2, my: "auto !important",
      bgcolor: "background.paper", borderRadius: 2, boxShadow: "0 1px 4px rgba(0, 0, 0, 0.12)" }}>
      <CheckCircleIcon color="success" sx={{ fontSize: 40 }} />
      <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{t("entry.allAnswered")}</Typography>
      <Tooltip title="Ctrl+Enter">
        <Button variant="contained" size="large" disableElevation disabled={state.submitting} onClick={() => void store.submit()}
          endIcon={state.submitting ? <CircularProgress size={18} color="inherit" /> : <SendIcon />}
          data-testid="entry-submit" data-step-button sx={{ minWidth: 240, height: 52, fontSize: "1.05rem", borderRadius: 2 }}>
          {state.submitting ? t("entry.submitting") : t("entry.submit")}
        </Button>
      </Tooltip>
    </Stack>
  );
}

/**
 * The boxes of the questions shown that can be answered (read-only ones have no control), in the order of the page;
 * `withTables`: also the cells of the tables.
 */
function questionBoxes(content: HTMLElement | null, withTables: boolean): HTMLElement[] {
  return [...(content?.querySelectorAll<HTMLElement>("[data-field]") ?? [])]
    .filter((box) => box.querySelector(CONTROL) && (withTables || !box.closest("table")));
}

/**
 * The question of `control` well in view in the scrolling `content`: left alone when it already is, else scrolled to a
 * fifth of the way down, where the eyes are, with the question before it still in sight. Smoothly, unless the user asked
 * for less motion. A control out of the questions (a step button) is always in view.
 */
function bringIntoView(content: HTMLElement | null, control: HTMLElement): void {
  const box = control.closest<HTMLElement>("[data-field]") ?? control;
  if (!content || !content.contains(box)) return;
  const view = content.getBoundingClientRect();
  const at = box.getBoundingClientRect();
  const inView = at.top >= view.top + 8 && at.bottom <= view.top + view.height * 0.85;
  if (inView) return;
  content.scrollTo({ top: content.scrollTop + at.top - view.top - view.height * 0.2, behavior: reducedMotion() ? "auto" : "smooth" });
}

/** The user asked for less motion: scrolled at once, not smoothly */
const reducedMotion = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Nothing has the focus, in the plots map around the form or in the form: neither the plot search nor a question. */
function focusIsFree(): boolean {
  try {
    const page = window.parent.document;
    if (!mayTakeFocus(page.activeElement, window.frameElement, page.body)) return false;
    return window.parent === window || mayTakeFocus(document.activeElement, null, document.body);
  } catch {
    // the plots map cannot be read: the form takes the focus as if it could
    return true;
  }
}

/**
 * What a Submit found unfinished, grouped by step, kept up to date as the questions are answered, until nothing is left
 * and the plot can be submitted again. A click goes to the question. What is answered stays listed, ticked off, so the
 * list keeps its height and the questions under it never move as they are answered.
 */
function ErrorSummary({ store, state, model, onGo }: { store: FormStore; state: FormState; model: FormModel;
  onGo: (tab: number, name: string) => void }) {
  const t = useT();
  // the numbers typed that are none are listed as the server's errors are, until they are corrected
  const errors = [...errorList(model, state.infos), ...draftErrors(model, state.infos, state.drafts)];
  const lines = summaryLines(state.submitErrors ?? [], errors);
  const tabs = [...new Set(lines.map((l) => l.error.tab))].sort((a, b) => a - b);
  // the lines still to see to: those the questions shown since add are counted by their steps, not here
  const count = lines.filter((l) => !l.fixed).length;
  return (
    <Alert severity={errors.length ? "error" : "success"} data-testid={errors.length ? "entry-errors" : "entry-errors-fixed"}>
      <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>
        {!errors.length ? t("entry.errorsFixed")
          : !count ? t("entry.errorsElsewhere")
            : state.incomplete
              ? count === 1 ? t("entry.incompleteOne") : t("entry.incompleteMany", { count })
              : count === 1 ? t("entry.errorsOne") : t("entry.errorsMany", { count })}
      </Typography>
      {tabs.map((tab) => (
        <Box key={tab} sx={{ "& + &": { mt: 0.5 } }}>
          {tabs.length > 1 && <Typography variant="caption" component="div" sx={{ fontWeight: 600, opacity: 0.85 }}>{model.tabs[tab].label}</Typography>}
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {lines.filter((l) => l.error.tab === tab).map(({ error: e, fixed }) => {
              const text = fixed ? "" : e.problem ? t(e.problem) : errorText(t, e.field, store.value(e.field.name), e.message).trim();
              return (
                <Box component="li" key={e.field.name} data-error-of={fixed ? undefined : e.field.name} data-fixed={fixed || undefined}
                  sx={fixed ? { listStyle: "none", ml: -2.5, opacity: 0.7 } : undefined}>
                  {fixed && <CheckIcon titleAccess={t("entry.answered")} sx={{ fontSize: 15, mr: 0.5, verticalAlign: "-2px" }} />}
                  <Link component="button" type="button" variant="body2" onClick={() => onGo(e.tab, e.field.name)}
                    sx={{ textAlign: "left", verticalAlign: "baseline", ...(fixed && { textDecoration: "line-through", color: "inherit" }) }}>
                    {e.context ? `${e.context} – ${e.field.label}` : e.field.label}
                  </Link>
                  {text ? `: ${text}` : ""}
                </Box>
              );
            })}
          </Box>
        </Box>
      ))}
    </Alert>
  );
}

/** The banner pinned over the questions */
const BANNER_SX = { mx: 1, mt: 1, alignItems: "center", [NARROW]: { mx: 0.5, mt: 0.5 } } as const;

/** Next and Submit: the one button of the footer that moves the work on, big enough to hit without looking */
const STEP_BUTTON_SX = { minWidth: 128, height: 40 } as const;

/** The icon of the save state: a tick for a save on this computer, the cloud's tick only once the record is sent */
const SAVE_ICONS: Record<SaveIcon, ReactElement> = {
  saving: <CircularProgress size={12} sx={{ ml: "6px !important" }} />, edit: <EditOutlinedIcon />, saved: <CheckIcon />,
  waiting: <CloudUploadOutlinedIcon />, sent: <CloudDoneOutlinedIcon />, notSent: <WarningAmberOutlinedIcon />, error: <ErrorOutlineIcon />,
};

/**
 * The save state (saveView.ts): an icon and its words, only the icon when the room left between the step buttons
 * is too narrow for the words (a container query on its box, in rem, so it follows the scale of the UI), with the words
 * in its tooltip.
 */
function SaveStatus({ state, view }: { state: SaveState; view: SaveView }) {
  const t = useT();
  const label = t(view.key);
  // about the width of the words at the chip's size, with its icon and padding
  const wide = `${(label.length * 0.45 + 2.75).toFixed(2)}rem`;
  return (
    <Tooltip title={label}>
      <Chip size="small" variant="outlined" icon={SAVE_ICONS[view.icon]} label={label} aria-label={label} data-testid="entry-save-state"
        data-state={state} data-sync={view.icon} color={view.color}
        sx={{ maxWidth: "100%", border: 0, [`@container (max-width: ${wide})`]: {
          "& .MuiChip-label": { display: "none" }, "& .MuiChip-icon": { mx: "4px !important" } } }} />
    </Tooltip>
  );
}

/**
 * Said to a screen reader, politely, not shown, each when it changes: the save done or failed (with its reason), the
 * errors a Submit found, and what the form says itself (`announced`: the focus moved where it was not expected, the
 * answers copied). Saving and changes not saved yet are left out, which every answer would say twice.
 */
function LiveRegion({ state, view, announced }: { state: FormState; view: SaveView; announced: Announcement | null }) {
  const t = useT();
  const [text, setText] = useState("");
  // the sending of a saved plot too: waiting, then sent or not
  const save = state.saveState === "saved" || state.saveState === "error" ? t(view.key) : "";
  const saveText = [save, state.saveState === "error" ? state.saveError ?? "" : ""].filter(Boolean).join(". ");
  // the save of a change only, not the state the plot opens in
  const changed = useRef(false);
  if (state.saveState === "unsaved") changed.current = true;
  useEffect(() => { if (saveText && changed.current) setText(saveText); }, [saveText]);
  useEffect(() => {
    const count = state.submitErrors?.length ?? 0;
    if (count) setText(count === 1 ? t("entry.errorsOne") : t("entry.errorsMany", { count }));
  }, [state.submitErrors, t]);
  useEffect(() => { if (announced) setText(announced.text); }, [announced]);
  return <Box role="status" aria-live="polite" aria-atomic sx={VISUALLY_HIDDEN} data-testid="entry-live">{text}</Box>;
}

function SubmitButton({ store, state }: { store: FormStore; state: FormState }) {
  const t = useT();
  if (state.submitted && !state.submitting) {
    return (
      <Tooltip title={t("entry.submittedHint")}>
        <Chip color="success" icon={<CheckCircleIcon />} label={t("entry.submitted")} data-testid="entry-submitted" />
      </Tooltip>
    );
  }
  return (
    <Tooltip title="Ctrl+Enter">
      <span>
        <Button variant="contained" disableElevation endIcon={state.submitting ? <CircularProgress size={16} color="inherit" /> : <SendIcon />}
          disabled={state.submitting} onClick={() => void store.submit()} data-testid="entry-submit" data-step-button sx={STEP_BUTTON_SX}>
          {state.submitting ? t("entry.submitting") : t("entry.submit")}
        </Button>
      </span>
    </Tooltip>
  );
}

/** How many rows of plot data show until the user asks for all of them. */
const HEADER_ROWS = 2;
const HEADER_OPEN_KEY = "collectEarthFormPlotDataOpen";

/**
 * Plot file data the survey puts in the balloon header (country, region, ...): a compact list of labels and values,
 * the first rows only until the user asks for all of them, which is remembered.
 */
const PERIOD_TEXT: Record<PeriodStatus, MessageKey> = { same: "period.same", changed: "period.changed", corrected: "period.corrected" };
const PERIOD_HINT: Record<PeriodStatus, MessageKey> = { same: "period.sameHint", changed: "period.changedHint", corrected: "period.correctedHint" };

/**
 * A repeat survey's plot header (docs/plans/2026-11-11-repeat-survey.md): the plot's main characteristics as collected
 * in the earlier period, and the collector's answer: still the same (the earlier answers are copied, to be checked),
 * changed since, or interpreted wrongly then. Submit asks for it first.
 */
function PeriodHeader({ store, state, onSame }: { store: FormStore; state: FormState; onSame: () => void }) {
  const t = useT();
  const period = state.period!;
  const chosen = store.value(PERIOD_STATUS_FIELD) as PeriodStatus | "";
  const earlier = period.earlier.label;
  const missing = state.periodMissing && !chosen;
  const choose = (status: PeriodStatus) => {
    if (state.submitted && chosen === status) return;
    store.setPeriodStatus(status);
    if (status === "same") onSame();
  };
  return (
    <Card variant="outlined" data-testid="entry-period" role="group" aria-labelledby="entry-period-title"
      sx={{ borderColor: state.periodMissing ? "error.main" : "primary.light", borderWidth: state.periodMissing ? 2 : 1, flexShrink: 0 }}>
      <CardContent sx={{ py: 1.5, "&:last-child": { pb: 1.5 } }}>
        <Typography id="entry-period-title" variant="subtitle2" sx={{ fontWeight: 600 }}>
          {t("period.title", { earlier })}
        </Typography>
        {period.header.length > 0 ? (
          <Box component="dl" sx={{ m: 0, mt: 0.5, display: "grid", gridTemplateColumns: "max-content 1fr", columnGap: 1.5, rowGap: 0.25 }}>
            {period.header.map((h) => (
              <Box key={h.key} sx={{ display: "contents" }}>
                <Typography component="dt" variant="body2" color="text.secondary">{h.label}</Typography>
                <Typography component="dd" variant="body2" sx={{ m: 0, fontWeight: 600, overflowWrap: "anywhere" }} data-testid="entry-period-answer">{h.answer}</Typography>
              </Box>
            ))}
          </Box>
        ) : (
          <Typography variant="body2" color="text.secondary">{t("period.noHeader")}</Typography>
        )}
        <Typography id="entry-period-question" variant="body2" sx={{ mt: 1 }}>{t("period.question", { earlier })}</Typography>
        {/* one answer of three, required: a radio group, said to be in error once Submit found it unanswered */}
        <Stack direction="row" role="radiogroup" aria-labelledby="entry-period-question" aria-required
          aria-invalid={missing || undefined} aria-describedby={missing ? "entry-period-missing-text" : undefined}
          sx={{ mt: 0.75, gap: 1, flexWrap: "wrap" }}>
          {PERIOD_STATUSES.map((status) => (
            <Tooltip key={status} title={t(PERIOD_HINT[status], { earlier })} describeChild>
              <Button size="small" variant={chosen === status ? "contained" : "outlined"} role="radio" aria-checked={chosen === status}
                onClick={() => choose(status)} data-testid={`entry-period-${status}`} sx={{ textTransform: "none" }}>
                {t(PERIOD_TEXT[status], { earlier })}
              </Button>
            </Tooltip>
          ))}
        </Stack>
        {missing && (
          <Typography id="entry-period-missing-text" variant="body2" color="error" role="alert" sx={{ mt: 0.75 }} data-testid="entry-period-missing">{t("period.missing", { earlier })}</Typography>
        )}
      </CardContent>
    </Card>
  );
}

function HeaderInfo({ items, store }: { items: InfoItem[]; store: FormStore }) {
  const t = useT();
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(HEADER_OPEN_KEY) === "true"; } catch { return false; }
  });
  const shown = items.map((i) => ({ ...i, value: store.value(i.name) || store.plotValue(i.name) })).filter((i) => i.value);
  if (!shown.length) return null;
  const toggle = () => {
    setOpen(!open);
    try { localStorage.setItem(HEADER_OPEN_KEY, String(!open)); } catch { /* not remembered */ }
  };
  const rows = open ? shown : shown.slice(0, HEADER_ROWS);
  return (
    <Box data-testid="entry-header" aria-label={t("entry.plotData")} sx={{ bgcolor: "balloon.capsule", borderRadius: 1.5, px: 1.25, py: 0.75 }}>
      <Box component="dl" sx={{ m: 0, display: "grid", gridTemplateColumns: "minmax(0, max-content) minmax(0, 1fr)",
        columnGap: 1.25, rowGap: 0.25, fontSize: "0.8125rem", lineHeight: 1.45 }}>
        {rows.map((i) => (
          <Box key={i.name} sx={{ display: "contents" }}>
            <Box component="dt" title={i.label}
              sx={{ color: "text.secondary", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 190 }}>{i.label}</Box>
            <Box component="dd" sx={{ m: 0, fontWeight: 600, overflowWrap: "anywhere" }}>{i.value}</Box>
          </Box>
        ))}
      </Box>
      {shown.length > HEADER_ROWS && (
        <Link component="button" type="button" variant="caption" onClick={toggle} data-testid="entry-header-toggle"
          sx={{ mt: 0.25, fontWeight: 600 }}>
          {open ? t("entry.showLess") : t("entry.showAll", { count: shown.length })}
        </Link>
      )}
    </Box>
  );
}

/**
 * A step's label, with a check once nothing is left to answer on it, else how many answers it still needs: discreet,
 * in red once Submit found it unfinished (a red dot when what is left is a value to correct, not an answer to give).
 */
function StepLabel({ label, done, left, failed }: { label: string; done: boolean; left: number; failed: boolean }) {
  const t = useT();
  const leftText = left === 1 ? t("entry.leftOne") : t("entry.leftMany", { count: left });
  return (
    <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
      {done && (
        <Tooltip title={t("entry.stepDone")}>
          <CheckCircleIcon data-testid="entry-step-done" titleAccess={t("entry.stepDone")}
            sx={{ fontSize: 15, color: "success.main", ".Mui-selected &": { color: "inherit" } }} />
        </Tooltip>
      )}
      <span>{label}</span>
      {/* the number for the eyes, the words for a screen reader, which reads them in the tab's name */}
      {!done && (left > 0 || failed) && (
        <Tooltip title={failed ? `${left > 0 ? `${leftText}. ` : ""}${t("entry.tabErrors")}` : leftText}>
          <Box component="span" data-testid="entry-step-left" data-failed={failed || undefined}
            sx={{ minWidth: left > 0 ? 18 : 8, height: left > 0 ? 18 : 8, px: left > 0 ? 0.5 : 0, borderRadius: 9, fontSize: 11,
              fontWeight: 700, lineHeight: "18px", textAlign: "center", ...(failed ? { bgcolor: "error.main", color: "error.contrastText" }
                : { border: 1, borderColor: "currentColor", lineHeight: "16px", opacity: 0.75 }) }}>
            <span aria-hidden>{left > 0 ? left : ""}</span>
            <Box component="span" sx={VISUALLY_HIDDEN}>{left > 0 ? leftText : t("entry.tabErrors")}</Box>
          </Box>
        </Tooltip>
      )}
    </Stack>
  );
}

function TabContent({ store, state, items }: { store: FormStore; state: FormState; items: Item[] }) {
  const t = useT();
  const shown = items.filter((item) => item.kind !== "info");
  const anyVisible = shown.some((item) => item.kind === "multiple" || itemFields(item).some((f) => isVisible(state.infos, f.name)));
  if (!anyVisible) {
    return <Typography color="text.secondary" sx={{ py: 3, textAlign: "center" }}>{t("entry.empty")}</Typography>;
  }
  return (
    <Stack spacing={2.25} sx={{ pt: 0.5 }}>
      {shown.map((item, index) => {
        switch (item.kind) {
          case "field": return <BoundField key={item.name} store={store} state={state} field={item} />;
          case "group": return <Group key={index} store={store} state={state} item={item} />;
          case "table": return <EntityTable key={index} store={store} state={state} item={item} />;
          case "multiple": return <MultipleEntities key={index} store={store} state={state} item={item} />;
          default: return null;
        }
      })}
    </Stack>
  );
}

/** Not answered yet, and Submit not pressed: its error (the answer is required) is not shown yet */
const isQuiet = (store: FormStore, state: FormState, name: string) => !state.attempted && !store.value(name);

function BoundField({ store, state, field, dense, errorAt }: { store: FormStore; state: FormState; field: Field; dense?: boolean; errorAt?: string }) {
  const byName = store.fieldsByName();
  const copied = useContext(Copied).has(field.name);
  const parent = field.code?.parent ? byName[field.code.parent] : undefined;
  const items = field.code ? availableItems(field, state.infos, state.pending, byName) : NO_ITEMS;
  return (
    <FieldView field={field} value={store.value(field.name)} info={state.infos[field.name]} items={items}
      parentLabel={parent?.label} onChange={store.setValue} dense={dense} quiet={isQuiet(store, state, field.name)} errorAt={errorAt}
      required={store.isRequired(field.name)} copied={copied} onDraftProblem={store.setDraftProblem} draftText={store.draftTexts[field.name]} />
  );
}
const NO_ITEMS: never[] = [];

/** "collect_entity_<name>" of a field of a table, group or list of entities (see LabelExtra) */
const entityOf = (field: Field | undefined) => field?.name.replace(/[[.].*$/, "") ?? "";

function SectionTitle({ label, description, entity }: { label: string; description?: string; entity: string }) {
  const extra = useContext(LabelExtraContext);
  return (
    <Box>
      <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>{label}{extra?.(entity)}</Typography>
      {description && <Typography variant="body2" color="text.secondary">{description}</Typography>}
    </Box>
  );
}

function Group({ store, state, item }: { store: FormStore; state: FormState; item: GroupItem }) {
  if (!item.fields.some((f) => isVisible(state.infos, f.name))) return null;
  return (
    <Card variant="outlined">
      <CardContent sx={{ "&:last-child": { pb: 2 } }}>
        <Stack spacing={2}>
          <SectionTitle label={item.label} description={item.description} entity={entityOf(item.fields[0])} />
          {item.fields.map((f) => <BoundField key={f.name} store={store} state={state} field={f} />)}
        </Stack>
      </CardContent>
    </Card>
  );
}

/** Enumerated entity: one row per code list item, as in the balloon. */
function EntityTable({ store, state, item }: { store: FormStore; state: FormState; item: TableItem }) {
  const t = useT();
  // A column whose cells are all calculated says so once, in its header, not on every row
  const calculated = item.columns.map((_, c) => item.rows.every((r) => r.fields[c]?.calculated));
  // In a narrow form the row labels wrap, down to their longest word, to leave the answers room to be read
  // A cell shows no label: its control is named after its row and column, or every row would read the same
  // and described by its row's and its column's descriptions
  const cellFields = useMemo(() => new Map(item.rows.flatMap((r) =>
    r.fields.map((f, c): [string, Field] => [f.name, { ...f, label: `${r.label} – ${f.label}`,
      description: [r.description, item.columns[c]?.description ?? f.description].filter(Boolean).join(". ") || undefined }]))), [item]);
  const rows = item.rows.filter((r) => r.fields.some((f) => isVisible(state.infos, f.name)));
  // A column whose rows all have the same message (a rule over the whole table, as the sum of its rows) says it once,
  // under its header: each cell stays outlined in red, without the message repeated under it
  const tableId = useId();
  const shared = item.columns.map((_, c) => sharedColumnError(rows.map((r) => r.fields[c])
    .filter((f): f is Field => !!f && isVisible(state.infos, f.name))
    .map((f) => shownError(t, f, store.value(f.name), state.infos[f.name], isQuiet(store, state, f.name)))));
  const sharedId = (c: number) => (shared[c] ? `${tableId}-column-${c}-error` : undefined);
  const extra = useContext(LabelExtraContext);
  // a first row, "Every row", that gives one answer to all the rows of a choice column (a coverage per land cover element)
  const fills = item.columns.map((_, c) => {
    const targets = columnFillTargets(item, c, state.infos);
    return targets && targets.length > 1 ? targets : null;
  });
  if (!rows.length) return null;
  return (
    <Box>
      <SectionTitle label={item.label} description={item.description} entity={entityOf(item.rows[0]?.fields[0])} />
      <Box sx={{ overflowX: "auto", mt: 1, border: 1, borderColor: "divider", borderRadius: 2, bgcolor: "background.paper" }}>
        <Table size="small" sx={{ "& td, & th": { borderColor: "divider", py: 0.75 }, "& tr:last-child > *": { borderBottom: 0 },
          [NARROW]: { "& td, & th": { px: 1 } } }}>
          <TableHead>
            <TableRow>
              <TableCell />
              {item.columns.map((c, i) => (
                <TableCell key={i} sx={{ fontWeight: 600, whiteSpace: "nowrap", [NARROW]: { whiteSpace: "normal" } }} title={c.description}>
                  {c.label}
                  {extra?.(item.rows[0]?.fields[i]?.name ?? "")}
                  {calculated[i] && <Typography component="span" variant="caption" color="text.secondary" sx={{ display: "block", fontWeight: 400 }}>{t("entry.calculated")}</Typography>}
                  {shared[i] && (
                    <Box sx={{ whiteSpace: "normal", fontWeight: 400, maxWidth: 280 }}>
                      <ErrorLine id={sharedId(i)!} text={shared[i]} testId="entry-column-error" />
                    </Box>
                  )}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {fills.some(Boolean) && (
              <TableRow data-testid="entry-fill-row" sx={{ bgcolor: "action.hover" }}>
                <TableCell component="th" scope="row" sx={{ fontWeight: 500, fontStyle: "italic", [NARROW]: { width: "1%" } }}>{t("entry.everyRow")}</TableCell>
                {item.columns.map((c, i) => (
                  <TableCell key={i}>
                    {fills[i] && <FillColumn store={store} state={state} targets={fills[i]} label={c.label} />}
                  </TableCell>
                ))}
              </TableRow>
            )}
            {rows.map((row) => (
              <TableRow key={row.code} data-row={row.code}>
                <TableCell component="th" scope="row" sx={{ fontWeight: 500, [NARROW]: { width: "1%" } }} title={row.description}>{row.label}</TableCell>
                {row.fields.map((f, c) => (
                  <TableCell key={f.name} sx={{ minWidth: f.calculated ? 0 : 140, [NARROW]: { minWidth: 0 } }}>
                    <BoundField store={store} state={state} field={cellFields.get(f.name) ?? f} dense errorAt={sharedId(c)} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {item.totals?.map((total, i) => <TableTotalLine key={i} store={store} state={state} total={total} />)}
      </Box>
    </Box>
  );
}

/**
 * The first row of a table, "Every row", over a choice column: one answer given to every row where the question is
 * shown, as CEO's collectors answer the points they selected at once (the answers per sample point of an imported
 * project). It shows that answer while every row has it, and is empty otherwise; each row can still be changed after.
 */
function FillColumn({ store, state, targets, label }: { store: FormStore; state: FormState; targets: Field[]; label: string }) {
  const t = useT();
  const items = availableItems(targets[0], state.infos, state.pending, store.fieldsByName());
  const values = new Set(targets.map((f) => parseCodes(store.value(f.name))[0]?.code ?? ""));
  const shared = values.size === 1 ? items.find((i) => i.code === [...values][0]) ?? null : null;
  return (
    <Autocomplete options={items} value={shared} size="small" autoHighlight data-testid="entry-fill-column"
      getOptionLabel={(o: CodeItem) => o.label} isOptionEqualToValue={(a, b) => a.code === b.code}
      noOptionsText={t("entry.noOptions")}
      renderOption={({ key, ...rest }, o) => <li key={key} {...rest} title={o.description} data-code={o.code}>{o.label}</li>}
      // nothing to clear: one click must not empty every row
      sx={{ minWidth: 220, "@media (max-width: 480px)": { minWidth: 136 }, "& .MuiAutocomplete-clearIndicator": { display: "none" } }}
      onChange={(_, v) => { if (v) for (const f of targets) store.setValue(f.name, v.code); }}
      renderInput={(params) => <TextField {...params} placeholder={t("entry.sameForAll")}
        slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, "aria-label": `${label}: ${t("entry.everyRow")}` } }} />} />
  );
}

const RULE_TEXT: Record<TotalRule["op"], MessageKey> = {
  ">=": "entry.rule.ge", "<=": "entry.rule.le", ">": "entry.rule.gt", "<": "entry.rule.lt", "=": "entry.rule.eq", "!=": "entry.rule.ne",
};

/** Up to two decimals, in the browser's way of writing numbers */
const formatTotal = (n: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n);

/**
 * Under a table, the sum of a column that a check of the survey adds up, kept up to date as the rows are filled in, with
 * what the check asks of it: "Total: 75 % · at least 90 · 15 to go". Red (amber for a warning) while a rule is broken,
 * once something is entered or Submit was pressed; before that it only says what is asked. A calculated column (a
 * percentage worked out from a coverage class) is known once the save has answered: dimmed until then.
 */
function TableTotalLine({ store, state, total }: { store: FormStore; state: FormState; total: TableTotal }) {
  const t = useT();
  const { sum, any } = columnTotal(total, (name) => store.value(name));
  const broken = total.rules.filter((r) => !ruleMet(r, sum));
  const shown = any || state.attempted;
  const severity = !broken.length ? "success" : broken.some((r) => r.flag === "error") ? "error" : "warning";
  const updating = !!total.calculated && (state.saveState === "unsaved" || state.saveState === "saving");
  // a hidden column named "%" (the IPCC survey's) says the unit its label stands for
  const unit = total.unit ?? (total.hidden && total.label.trim() === "%" ? "%" : undefined);
  const amount = (n: number) => formatTotal(n) + (unit ? (unit === "%" ? "\u00a0%" : ` ${unit}`) : "");
  const gap = broken.length ? totalGap(broken[0], sum) : null;
  const color = shown && !updating ? `${severity}.main` : "text.secondary";
  return (
    // not a live region: it changes with every key typed in the table; a rule it breaks is said by the error of the cell
    // answered (see sayError)
    <Stack direction="row" data-testid="entry-table-total"
      data-met={!broken.length || undefined}
      sx={{ alignItems: "center", flexWrap: "wrap", columnGap: 1, rowGap: 0.25, px: 2, py: 1, borderTop: 1, borderColor: "divider",
        bgcolor: "action.hover", opacity: updating ? 0.6 : 1, transition: "opacity 120ms", [NARROW]: { px: 1 } }}>
      {shown && !updating && (broken.length
        ? <ErrorOutlineIcon fontSize="small" sx={{ color }} />
        : <CheckCircleIcon fontSize="small" sx={{ color }} titleAccess={t("entry.totalMet")} />)}
      <Typography variant="body2" sx={{ fontWeight: 700 }}>
        {total.hidden ? t("entry.total") : t("entry.totalOf", { label: total.label })}: {amount(sum)}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {total.rules.map((r) => t(RULE_TEXT[r.op], { value: amount(r.value) })).join(" · ")}
      </Typography>
      {shown && !updating && gap != null && gap !== 0 && (
        <Typography variant="body2" sx={{ color, fontWeight: 600 }}>
          {gap > 0 ? t("entry.totalToGo", { amount: amount(gap) }) : t("entry.totalOver", { amount: amount(-gap) })}
        </Typography>
      )}
      {updating && <Typography variant="body2" color="text.secondary" sx={{ fontStyle: "italic" }}>{t("entry.totalUpdating")}</Typography>}
    </Stack>
  );
}

/** Entities the operator adds and deletes (the balloon's "+" and "x" on a multiple entity form). */
function MultipleEntities({ store, state, item }: { store: FormStore; state: FormState; item: MultipleItem }) {
  const t = useT();
  const count = entityCount(item, state.infos);
  const busy = state.entityBusy === item.entity;
  const failure = state.entityFailure?.entity === item.entity ? state.entityFailure : null;
  // the one added is to be filled in: the focus goes to its first question, once the server made it and it is rendered
  const add = async () => {
    const button = document.activeElement;
    await store.addEntity(item.entity);
    const added = entityCount(item, store.getState().infos);
    if (added <= count) return;
    afterRender(() => {
      // not when the user put the focus elsewhere meanwhile (the button, disabled while busy, leaves it to the page)
      if (document.activeElement !== button && document.activeElement !== document.body) return;
      const first = item.fields.find((f) => !f.readOnly) ?? item.fields[0];
      if (!first) return;
      const name = indexedField(first, added).name;
      document.querySelector(`[data-field="${CSS.escape(name)}"]`)?.querySelector<HTMLElement>(CONTROL)?.focus();
    });
  };
  return (
    <Stack spacing={1.5} data-testid={`entry-multiple-${item.entity}`}>
      <SectionTitle label={item.label} description={item.description} entity={`collect_entity_${item.entity}`} />
      {count === 0 && <Typography variant="body2" color="text.secondary">{t("entry.noEntities")}</Typography>}
      {Array.from({ length: count }, (_, k) => k + 1).map((index) => (
        <Card key={index} variant="outlined">
          <CardContent sx={{ "&:last-child": { pb: 2 } }}>
            <Stack spacing={2}>
              <Typography variant="subtitle2" color="text.secondary">{t("entry.entity", { label: item.label, index })}</Typography>
              {item.fields.map((f) => {
                const field = indexedField(f, index);
                return <BoundField key={field.name} store={store} state={state} field={field} />;
              })}
            </Stack>
          </CardContent>
        </Card>
      ))}
      {failure && (
        <Alert severity="error" data-testid="entry-entity-failed"
          action={<Button color="inherit" size="small" onClick={() => void (failure.action === "add" ? store.addEntity(item.entity) : store.deleteEntity(item.entity))}>{t("entry.retry")}</Button>}>
          {t(failure.action === "add" ? "entry.addFailed" : "entry.deleteFailed", { label: item.label })}{failure.message ? `: ${failure.message}` : ""}
        </Alert>
      )}
      <Stack direction="row" spacing={1}>
        <Button size="small" variant="outlined" startIcon={<AddIcon />} disabled={busy} onClick={() => void add()} data-testid="entry-add">{t("entry.add")}</Button>
        {count > 0 && (
          <Button size="small" color="error" startIcon={<DeleteOutlineIcon />} disabled={busy} onClick={() => void store.deleteEntity(item.entity)}>{t("entry.deleteLast")}</Button>
        )}
      </Stack>
    </Stack>
  );
}

/** The feedback of a learning plot just submitted: each answer next to the golden one, and the coordinator's explanation. */
function TrainingFeedbackPanel({ store, state }: { store: FormStore; state: FormState }) {
  const t = useT();
  const fb = state.training;
  if (state.trainingLoading && !fb) {
    return (
      <Alert severity="info" icon={<CircularProgress size={18} />} data-testid="entry-training-loading" sx={BANNER_SX}>
        {t("training.loading")}
      </Alert>
    );
  }
  if (!fb || !state.submitted) return null;
  if (fb.status === "pending") {
    return (
      <Alert severity="info" data-testid="entry-training-pending" sx={BANNER_SX}
        action={<Button color="inherit" size="small" disabled={state.trainingLoading} onClick={() => void store.checkTraining()}>{t("training.checkAgain")}</Button>}>
        {t("training.pending")}
      </Alert>
    );
  }
  if (fb.status === "noGolden") return <Alert severity="info" data-testid="entry-training-no-golden" sx={BANNER_SX}>{t("training.noGolden", { set: fb.set ?? "" })}</Alert>;
  if (fb.status === "calibration") return <Alert severity="info" data-testid="entry-training-calibration" sx={BANNER_SX}>{t("training.calibration", { set: fb.set ?? "" })}</Alert>;
  const plot = fb.plot;
  if (!plot) return null;
  return (
    <Alert severity={plot.right ? "success" : "warning"} data-testid="entry-training-scored" sx={BANNER_SX}>
      <Typography sx={{ fontWeight: 600 }}>
        {plot.right ? t("training.allRight") : t("training.someWrong", { right: plot.answers.agreeing, of: plot.answers.compared })}
      </Typography>
      <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
        {plot.questions.map((q) => (
          <li key={q.key}>
            <strong>{q.label}</strong>{": "}
            {q.right
              ? t("training.answerRight", { given: q.given || t("training.noAnswer") })
              : t("training.answerWrong", { given: q.given || t("training.noAnswer"), golden: q.golden })}
          </li>
        ))}
      </Box>
      {plot.note && <Typography variant="body2" sx={{ mt: 0.5 }}><strong>{t("training.why")}</strong> {plot.note}</Typography>}
    </Alert>
  );
}

/**
 * Beside the form of a plot to correct (CorrectionService), which others answered: the reviewer's comment and who decided,
 * a warning when the person answered it themselves (never a refusal), whose answer the form starts from, where the
 * answers differ, and whether the correction is on the server. Folded to one line on demand: the form is narrow.
 */
function CorrectionPanel({ state }: { state: FormState }) {
  const t = useT();
  const [folded, setFolded] = useState(false);
  const c = state.correction;
  if (!c) return null;
  const info = c.info;
  const severity = c.state === "SENT" ? "success" : c.state === "REFUSED" ? "error" : "warning";
  const stateText = c.state === "SENT" || c.state === "PENDING" || c.state === "DRAFT"
    ? t(`correction.state.${c.state}` as MessageKey)
    : c.state === "REFUSED" ? c.reason || t("correction.state.REFUSED") : null;
  return (
    <Alert severity={severity} icon={<EditOutlinedIcon />} data-testid="entry-correction" sx={{ ...BANNER_SX, alignItems: "flex-start", "& .MuiAlert-message": { width: "100%", minWidth: 0 } }}
      action={info && <Button color="inherit" size="small" onClick={() => setFolded(!folded)} data-testid="entry-correction-fold">{folded ? <ChevronRightIcon fontSize="small" /> : <ChevronLeftIcon fontSize="small" sx={{ transform: "rotate(-90deg)" }} />}</Button>}>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>{t("correction.title")}</Typography>
      {stateText && <Typography variant="body2" data-testid="entry-correction-state" data-state={c.state}>{stateText}</Typography>}
      {c.failed && <Typography variant="body2">{t("correction.loadFailed")}</Typography>}
      {info && !folded && (
        <Stack spacing={0.75} sx={{ mt: 0.75 }}>
          {info.own && <Typography variant="body2" sx={{ fontWeight: 500 }} data-testid="entry-correction-own">{t("correction.own")}</Typography>}
          {info.comment && (
            <Box>
              <Typography variant="caption" color="text.secondary">{t("correction.comment")}{info.decidedBy ? " · " + t("correction.decidedBy", { name: info.decidedBy }) : ""}</Typography>
              <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }} data-testid="entry-correction-comment">{info.comment}</Typography>
            </Box>
          )}
          <Typography variant="body2">{info.answers.length > 0 ? t("correction.startedFrom", { name: info.answers[0].operator }) : t("correction.startedEmpty")}</Typography>
          {info.answers.length > 1 && (
            <Box>
              <Typography variant="caption" color="text.secondary">{t("correction.differences")}</Typography>
              {info.differences.length === 0 ? (
                <Typography variant="body2">{t("correction.noDifferences")}</Typography>
              ) : (
                <Box sx={{ maxHeight: 180, overflowY: "auto" }}>
                  <Table size="small" data-testid="entry-correction-differences" sx={{ "& td, & th": { px: 0.75, py: 0.25, fontSize: "0.8rem", verticalAlign: "top" } }}>
                    <TableHead>
                      <TableRow>
                        <TableCell />
                        {info.answers.map((a, i) => <TableCell key={i} sx={{ fontWeight: 600 }}>{a.operator}</TableCell>)}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {info.differences.map((d) => (
                        <TableRow key={d.key}>
                          <TableCell component="th" scope="row">{d.question}</TableCell>
                          {d.values.map((v, i) => <TableCell key={i}>{v.label || t("correction.empty")}</TableCell>)}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Box>
              )}
            </Box>
          )}
        </Stack>
      )}
    </Alert>
  );
}
