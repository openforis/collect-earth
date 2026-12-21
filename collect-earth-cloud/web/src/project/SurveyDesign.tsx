import Alert from "@mui/material/Alert";
import Box, { type BoxProps } from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Switch from "@mui/material/Switch";
import RadioGroup from "@mui/material/RadioGroup";
import Radio from "@mui/material/Radio";
import FormLabel from "@mui/material/FormLabel";
import FormControl from "@mui/material/FormControl";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Chip from "@mui/material/Chip";
import Collapse from "@mui/material/Collapse";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import ExpandMore from "@mui/icons-material/ExpandMore";
import Close from "@mui/icons-material/Close";
import EditOutlined from "@mui/icons-material/EditOutlined";
import Save from "@mui/icons-material/SaveOutlined";
import Translate from "@mui/icons-material/Translate";
import Add from "@mui/icons-material/Add";
import ContentCopy from "@mui/icons-material/ContentCopyOutlined";
import ArrowDownward from "@mui/icons-material/ArrowDownward";
import ArrowUpward from "@mui/icons-material/ArrowUpward";
import DeleteOutline from "@mui/icons-material/DeleteOutlined";
import DragIndicator from "@mui/icons-material/DragIndicator";
import DriveFileMoveOutlined from "@mui/icons-material/DriveFileMoveOutlined";
import Download from "@mui/icons-material/Download";
import Upload from "@mui/icons-material/Upload";
import VisibilityOutlined from "@mui/icons-material/VisibilityOutlined";
import InfoOutlined from "@mui/icons-material/InfoOutlined";
import SubdirectoryArrowRight from "@mui/icons-material/SubdirectoryArrowRight";
import CheckCircleOutline from "@mui/icons-material/CheckCircleOutlined";
import FormatListBulleted from "@mui/icons-material/FormatListBulleted";
import Checklist from "@mui/icons-material/Checklist";
import ToggleOnOutlined from "@mui/icons-material/ToggleOnOutlined";
import Numbers from "@mui/icons-material/Numbers";
import ShortText from "@mui/icons-material/ShortText";
import Notes from "@mui/icons-material/Notes";
import EventOutlined from "@mui/icons-material/EventOutlined";
import ScheduleOutlined from "@mui/icons-material/ScheduleOutlined";
import StraightenOutlined from "@mui/icons-material/StraightenOutlined";
import PlaceOutlined from "@mui/icons-material/PlaceOutlined";
import ParkOutlined from "@mui/icons-material/ParkOutlined";
import AttachFileOutlined from "@mui/icons-material/AttachFileOutlined";
import KeyOutlined from "@mui/icons-material/KeyOutlined";
import EmergencyOutlined from "@mui/icons-material/EmergencyOutlined";
import VisibilityOffOutlined from "@mui/icons-material/VisibilityOffOutlined";
import CalculateOutlined from "@mui/icons-material/CalculateOutlined";
import SmartButtonOutlined from "@mui/icons-material/SmartButtonOutlined";
import ArrowDropDownCircleOutlined from "@mui/icons-material/ArrowDropDownCircleOutlined";
import FileDownloadOffOutlined from "@mui/icons-material/FileDownloadOffOutlined";
import ListItemIcon from "@mui/material/ListItemIcon";
import type { Theme } from "@mui/material/styles";
import { createContext, memo, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ClipboardEvent, type DragEvent, type ReactNode } from "react";
import {
  ApiError,
  checkSurveyExpression,
  getProjectAi,
  getSurveyDesign,
  getSurveyOlder,
  getSurveyPlotFileColumns,
  getSurveyHelp,
  getSurveyReview,
  askSurveyChange,
  reviewSurvey,
  getSurveyImpact,
  getSurveyUndo,
  listSurveyVersions,
  restoreSurveyVersion,
  saveSurveyChanges,
  type DesignItem,
  type DesignList,
  type DesignListItem,
  type DesignPage,
  type DesignQuestion,
  type DesignTable,
  type SurveyDesign,
  type SurveyDesignAnswer,
  type SurveyUndoAnswer,
  type ExpressionCheckInput,
  type SurveyEffect,
  type SurveyImpactAnswer,
  type SurveyOperation,
  type NewQuestionType,
  type QuestionType,
  type SurveyProblem,
  type WordTarget,
} from "../api";
import { formatDate } from "../format";
import { queryClient } from "../queryClient";
import {
  canDropIn,
  changedTexts,
  COMMON_LANGUAGES,
  Drafts,
  dropChange,
  editKey,
  isItemCode,
  isLanguageCode,
  itemAfter,
  itemMoveTarget,
  itemsFromLines,
  languagesUsed,
  MAX_TEXT,
  moveTarget,
  namesEmptied,
  operationsOf,
  pageMoveTarget,
  PendingTexts,
  rebaseChange,
  changeWords,
  ruleAnchor,
  ruleIndexOf,
  sameSurvey,
  slugName,
  subListParents,
  uniqueName,
  withPendingTexts,
  type Dragged,
  type DragPlace,
  type Drop,
  type PendingText,
  type WordPart,
} from "./surveyEditView";
import { useApp } from "../appContext";
import { navigate, setLeaveGuard } from "../router";
import { setUnsaved, useUnsaved } from "../unsavedChanges";
import { ToolButton, ToolWords } from "./ToolButton";
import { ErrorAlert } from "../components/ErrorAlert";
import { Explain, MoreInfo } from "../components/Explain";
import { FoldingCard } from "../components/FoldingCard";
import { enterPressed } from "../components/FormCard";
import { Loading } from "../components/Loading";
import { useT, type MessageKey } from "../i18n";
import { useLoad } from "../useLoad";
import {
  conditionWords,
  checkWords,
  findNode,
  outlineKeys,
  firstLanguage,
  languageNames,
  questionUsers,
  questionLabel,
  refusalWords,
  requiredWords,
  ruleWords,
  tableWords,
  textIn,
  TYPE_KEYS,
  usersOfQuestion,
  usersOfTable,
  words,
  type Words,
} from "./surveyDesignView";
import { ConditionDialog, ExpressionCheckContext, FormulasDialog, RequiredControl, RuleDialog } from "./SurveyLogic";
import { codeListChanges, codeListXlsx, readCodeListFile, setListItemsOp, type CodeListProblem, type CodeListRead } from "./codeListFile";
import { decodeTexts, importTexts, missingTexts, textsCsv, translationBatches, type MissingText } from "./surveyTextsView";
import { csvBlob } from "../csv";
import { ExplainButton, HelpContext, ListHelp, SuggestRulesDialog, TranslateDialog, WriteDescription, type SurveyHelp } from "./SurveyHelp";
import { ReviewPanel, useSurveyReview } from "./SurveyReview";
import { OPEN_REVIEW_EVENT, useSurveyReviewWatch } from "./surveyReviewWatch";
import { CalculatedCases, conditionText, resultWords } from "./CalculatedCases";
import { fitsType, resultOf } from "./calculatedView";
import { AddPlotFileDialog, PlotFileColumn, PlotFileColumnsContext } from "./PlotFileAttribute";
import { WriteCalculatedDialog } from "./CalculatedAssistant";
import { WriteQuestionsDialog } from "./QuestionsAssistant";
import { columnsToAdd } from "./plotFileView";
import { closeUnlessDraft, DraftContext, useDraft, useSubmit, type AddResult } from "./surveyDialogs";
import { NewSurvey } from "./SurveyNew";
import { SurveyPreview } from "./SurveyPreview";
import AutoAwesome from "@mui/icons-material/AutoAwesomeOutlined";
import ArrowBack from "@mui/icons-material/ArrowBack";
import ChevronRight from "@mui/icons-material/ChevronRight";
import FactCheckOutlined from "@mui/icons-material/FactCheckOutlined";
import ListAltOutlined from "@mui/icons-material/ListAltOutlined";
import TabOutlined from "@mui/icons-material/TabOutlined";
import TableChartOutlined from "@mui/icons-material/TableChartOutlined";
import ArticleOutlined from "@mui/icons-material/ArticleOutlined";
import UndoIcon from "@mui/icons-material/Undo";
import RedoIcon from "@mui/icons-material/Redo";
import Tooltip from "@mui/material/Tooltip";
import useMediaQuery from "@mui/material/useMediaQuery";
import { createPortal } from "react-dom";
import { builderRule, conditionQuestions, listOptions, ruleKinds } from "./surveyLogicView";

/** The most attributes a code list names as using it, before "and N more" */
const USERS_SHOWN = 6;

/** The most answers a question shows inline; the list's card has them all */
const INLINE_ANSWERS = 12;

/** Each kind of question at a glance, beside its name (the two numbers share one: the words tell them apart) */
const TYPE_ICONS: Record<QuestionType, typeof Numbers> = {
  choice: FormatListBulleted,
  choices: Checklist,
  yesNo: ToggleOnOutlined,
  integer: Numbers,
  decimal: Numbers,
  text: ShortText,
  memo: Notes,
  date: EventOutlined,
  time: ScheduleOutlined,
  range: StraightenOutlined,
  coordinate: PlaceOutlined,
  species: ParkOutlined,
  file: AttachFileOutlined,
};

/** The words being changed (stage 2): what the fields show and where what is typed goes */
interface Editing {
  language: string;
  /** The language's name, said in the dialogs that add something: their texts are written in it */
  languageName: string;
  /** The survey has more than one language: the dialogs say the others are written afterwards */
  manyLanguages: boolean;
  /** The survey's first language, whose text a field in another language shows under it */
  firstLanguage: string;
  firstLanguageName: string;
  set: (target: WordTarget, part: WordPart, text: string, current: string, anchor?: string) => void;
  /**
   * A change of the questions, pages or lists (stage 3) from a button: saved at once on its own (the texts typed stay
   * to be saved or discarded), after what it does to the plots collected is shown (and always asked about when `what`
   * names something deleted); how it went is said in the bar
   */
  change: (ops: SurveyOperation[], what?: string) => void;
  /** The same from a dialog: it hears back whether it was saved, and what to show in it when it was not */
  submit: (ops: SurveyOperation[], what?: string) => Promise<AddResult>;
  /** A change is being saved */
  busy: boolean;
  /** The pages a question can move to */
  pages: Array<{ name: string; label: string }>;
  /** Opens the dialog adding a question to a page, or a column to a table: last, or before the question `before` */
  addQuestion: (where: QuestionPlace) => void;
  /** Opens the dialog adding a table to a page */
  addTable: (page: string) => void;
  /** Opens the AI assistant's "Describe a section" for a page; `newCard`: on a new card after it (no page: the form's last) */
  describeSection: (page: string | null, newCard?: boolean) => void;
  /** The survey's revision the changes are made on (the assistant's new attributes are added only on theirs) */
  revision: string | null;
  /** For each name, the questions and tables naming it: those cannot be deleted */
  users: ReadonlyMap<string, readonly string[]>;
}

/** Where a new question goes: on a page or in a table, before another question of it or last */
/** Where an attribute is added; `calculated`: the dialog starts on "Worked out by the form" */
type QuestionPlace = { page?: string; table?: number; before?: number; calculated?: true };

/** A change waiting for the coordinator's yes: what it does to the plots collected, what it deletes */
interface PendingChange {
  ops: SurveyOperation[];
  impact: SurveyImpactAnswer;
  what?: string;
  /** Undoing (or redoing) the last change: what it was */
  undo?: Saved;
  /** The coordinator's answer: true to save */
  answer: (yes: boolean) => void;
}

/** The last change saved from this designer: undone (or redone) while the survey is still at it */
interface Saved {
  /** The revision the change led to */
  revision: string;
  what: string;
  /** It was undone: doing the same again is a redo */
  undone: boolean;
}

/** How a save or a change ended */
type Outcome =
  | { kind: "saved" }
  /** Not asked to the server: the coordinator cancelled, another change was on its way, or nothing to save */
  | { kind: "cancelled" }
  | { kind: "stale" }
  | { kind: "refused"; problems: SurveyProblem[] }
  | { kind: "error"; error: unknown };

/** A change the server refused because the survey changed meanwhile: offered again once it is read again */
interface Retry {
  ops: SurveyOperation[];
  what?: string;
  /** The survey it was made on: what it names is found again in the survey read */
  design: SurveyDesign | null;
}

/** After the survey was read again: the change refused, as it can be made now; or null ops when it cannot safely be */
interface Offer {
  ops: SurveyOperation[] | null;
  what?: string;
}

const EditContext = createContext<Editing | null>(null);
/** The texts typed and not saved yet, the same store for the whole survey designer */
const PendingContext = createContext<PendingTexts | null>(null);

const noSubscribe = () => () => {};

/** The text typed into a field and not saved yet: only this field re-renders when it changes */
function usePendingText(key: string | null): PendingText | undefined {
  const store = useContext(PendingContext);
  const subscribe = useCallback((listener: () => void) => (store && key ? store.subscribeKey(key, listener) : () => {}), [store, key]);
  return useSyncExternalStore(subscribe, () => (store && key ? store.get(key) : undefined));
}

/** Whether texts are typed and not saved */
function useHasPendingTexts(store: PendingTexts): boolean {
  return useSyncExternalStore(store.subscribe, () => changedTexts(store.all()).length > 0);
}

/**
 * Where the keyboard was before a change from a button (moved, deleted, cancelled): put back once the change ends if
 * it was lost meanwhile (the item re-placed, deleted, a dialog closed). The same button when it is still there, else
 * another tool of the same item, else the first control of the page, list or question around it.
 */
function keepFocus(): () => void {
  const el = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (!el || el === document.body || el.closest("[role=dialog]")) return () => {};
  const label = el.getAttribute("aria-label");
  const homes: HTMLElement[] = [];
  for (let h = el.parentElement?.closest<HTMLElement>("[data-focus-home]") ?? null; h; h = h.parentElement?.closest<HTMLElement>("[data-focus-home]") ?? null) homes.push(h);
  // Once the dialogs the change opened have gone (the keyboard is then on nothing), and for two seconds at most
  const restore = (tries: number) => {
    const now = document.activeElement;
    if (now && now !== document.body && now.isConnected) {
      if (now.closest("[role=dialog]") && tries > 0) window.setTimeout(() => restore(tries - 1), 50);
      return;
    }
    if (document.querySelector("#root[aria-hidden=true]") && tries > 0) {
      window.setTimeout(() => restore(tries - 1), 50);
      return;
    }
    {
      const byLabel = (pick: (l: string) => boolean) =>
        [...document.querySelectorAll<HTMLElement>("[aria-label]")].find((e) => pick(e.getAttribute("aria-label") ?? "") && !e.closest("[aria-hidden=true]"));
      const name = label && label.includes(": ") ? label.slice(label.indexOf(": ") + 2) : null;
      const target =
        (label ? byLabel((l) => l === label) : undefined) ??
        (name ? byLabel((l) => l.endsWith(`: ${name}`)) : undefined) ??
        homes
          .find((h) => h.isConnected)
          ?.querySelector<HTMLElement>("button:not([disabled]), input:not([type=file]):not([disabled]), textarea:not([aria-hidden])");
      target?.focus();
    }
  };
  return () => window.setTimeout(() => restore(40), 30);
}

/** The keyboard on a question's label, its text selected, once the survey is drawn again with it (two seconds at most) */
function focusLabel(name: string, tries = 40): void {
  const field = document.querySelector<HTMLTextAreaElement>(`[data-question="${CSS.escape(name)}"] textarea:not([aria-hidden])`);
  if (field) {
    // In the middle of the screen: at its bottom the bar of changes would hide it
    field.focus({ preventScroll: true });
    field.scrollIntoView({ block: "center" });
    field.select();
  } else if (tries > 0) window.setTimeout(() => focusLabel(name, tries - 1), 50);
}

/** Why a change was not made, when the server says why: in the dashboard's words, the server's own reason after it */
function ChangeError({ error }: { error: unknown }) {
  const t = useT();
  // A refusal the server gives a code: in the dashboard's words only
  const words = error instanceof ApiError && error.status === 400 ? refusalWords(t, error.details.code, (error.details.values ?? {}) as Record<string, string>) : null;
  if (words) {
    return (
      <Alert severity="error" role="alert">
        {t("survey.edit.notMade")}
        <Box component="span" sx={{ display: "block", mt: 0.5 }}>
          {words}
        </Box>
      </Alert>
    );
  }
  if (error instanceof ApiError && error.status === 400 && error.reason) {
    return (
      <Alert severity="error" role="alert">
        {t("survey.edit.notMade")}
        <Box component="span" sx={{ display: "block", mt: 0.5 }}>
          {t("survey.edit.serverReason", { reason: error.reason })}
        </Box>
      </Alert>
    );
  }
  return <ErrorAlert error={error} />;
}

/**
 * Setup › Survey form: the project's survey as the people collecting meet it, page by page, read from the project
 * file (docs/plans/2026-11-18-survey-designer.md, stages 1 and 2); its words changed here, in any of its languages.
 */
export function SurveyDesignCards({ projectId }: { projectId: string }) {
  const t = useT();
  const { language: uiLanguage } = useApp();
  // New project › New survey opens the survey it made in the designer (?survey=edit)
  const [editing, setEditing] = useState(() => new URLSearchParams(window.location.search).get("survey") === "edit");
  // While the survey is edited it is read again only when the coordinator says (a connection back is no reason)
  const loaded = useLoad(["project", projectId, "getSurveyDesign"], () => getSurveyDesign(projectId), { refetchOnReconnect: !editing });
  const answer = loaded.data;
  const [store] = useState(() => new PendingTexts());
  const [drafts] = useState(() => new Drafts());
  const [added, setAdded] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [refused, setRefused] = useState<SurveyProblem[] | null>(null);
  /** The survey changed meanwhile: the change refused with it, to offer again */
  const [stale, setStale] = useState<Retry | null>(null);
  const [retry, setRetry] = useState<Offer | null>(null);
  const [saved, setSaved] = useState(false);
  /** The survey was replaced under the editor (a new project file): the changes not saved were dropped */
  const [replaced, setReplaced] = useState(false);
  /** Someone else saved the survey meanwhile, read without asking (the texts typed kept): how many texts were dropped */
  const [othersSaved, setOthersSaved] = useState<number | null>(null);
  /** Texts typed for what is no longer there, dropped (it was deleted here or by someone else) */
  const [droppedTexts, setDroppedTexts] = useState(0);
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState<PendingChange | null>(null);
  const [questionFor, setQuestionFor] = useState<QuestionPlace | null>(null);
  const [tableFor, setTableFor] = useState<string | null>(null);
  /** The page "Describe a section" writes for, and whether on a new card after it */
  const [sectionFor, setSectionFor] = useState<{ page: string | null; newCard: boolean } | null>(null);
  const [suggesting, setSuggesting] = useState<"rules" | "relevance" | null>(null);
  const [preview, setPreview] = useState<Words | null>(null);
  /** The last change saved here, for Undo; and "it can no longer be undone" once someone else's came after it */
  const [last, setLast] = useState<Saved | null>(null);
  const [undoGone, setUndoGone] = useState(false);
  /** An attribute or entity to show in the designer, chosen in the preview */
  const [openNode, setOpenNode] = useState<{ id: number; at: number } | null>(null);
  /** The designer opened by "Review the survey" for a project never reviewed: a review started at once */
  const [reviewAtOnce, setReviewAtOnce] = useState(false);
  /** The Review panel asked for (a notice's "Open the review"; "?review=open"): counted, each time chosen */
  const [openReview, setOpenReview] = useState(() => (new URLSearchParams(window.location.search).get("review") === "open" ? 1 : 0));
  const [leaving, setLeaving] = useState<string | null>(null);
  /** Discarded so many times: the panel shown starts again, without what was typed in its add forms */
  const [discards, setDiscards] = useState(0);
  const [textsRead, setTextsRead] = useState<
    | { count: number; languages: string[]; unknown: number; samples: Array<{ before: string; after: string }>; windows: boolean }
    | { unreadable: true }
    | null
  >(null);
  // The plots of an earlier survey: read apart (every record's answers), again for each revision of the survey
  const older = useLoad(["project", projectId, "getSurveyOlder", answer?.revision ?? null], () =>
    answer?.design ? getSurveyOlder(projectId).catch(() => null) : Promise.resolve(null),
  );
  // The plot files' columns for the attributes filled from them (coordinators): again for each revision of the survey
  const plotColumns = useLoad(["project", projectId, "surveyPlotFileColumns", answer?.revision ?? null], () =>
    answer?.editable && answer.design ? getSurveyPlotFileColumns(projectId).catch(() => null) : Promise.resolve(null),
  );
  const check = useMemo(() => (answer?.design ? (input: ExpressionCheckInput) => checkSurveyExpression(projectId, input) : null), [answer?.design, projectId]);
  // The AI assistant's help, when it is switched on for the project (never in the dashboard inside Collect Earth)
  const ai = useLoad(["project", projectId, "SurveyDesign.ai", answer?.editable === true], () =>
    answer?.editable ? getProjectAi(projectId).catch(() => null) : Promise.resolve(null),
  );
  const help = useMemo<SurveyHelp | null>(
    () =>
      ai.data?.enabled && ai.data.available
        ? {
            projectId,
            ask: (input) => getSurveyHelp(projectId, input),
            review: (surveyLanguage, fresh) => reviewSurvey(projectId, { language: uiLanguage, surveyLanguage, ...(fresh ? { fresh: true } : {}) }),
            lastReview: () => getSurveyReview(projectId),
            askChange: (text, surveyLanguage) => askSurveyChange(projectId, { text, language: uiLanguage, surveyLanguage }),
            language: uiLanguage,
          }
        : null,
    [ai.data, projectId, uiLanguage],
  );
  // The project's review (none, on its way, or the last one): what the survey card's review button says
  const reviewWatch = useSurveyReviewWatch(help ? projectId : null);
  // The languages added and not saved yet are shown as the survey's, for their texts to be written
  const design = useMemo<SurveyDesign | null>(() => {
    const d = answer?.design ?? null;
    return d && added.length > 0 ? { ...d, languages: [...d.languages, ...added.filter((l) => !d.languages.includes(l))] } : d;
  }, [answer, added]);
  // The survey's language shown, the same in every card: the dashboard's when the survey has it, else its first
  const [chosen, setChosen] = useState<string | null>(null);
  const language = design ? (chosen && design.languages.includes(chosen) ? chosen : firstLanguage(design, uiLanguage)) : "";
  const w = useMemo(() => (design ? words(design, language, t) : null), [design, language, t]);
  const names = useMemo(() => languageNames(uiLanguage), [uiLanguage]);
  const users = useMemo(() => (design ? questionUsers(design) : new Map<string, string[]>()), [design]);
  const textsTyped = useHasPendingTexts(store);
  const draftsOpen = useSyncExternalStore(drafts.subscribe, drafts.size);
  const unsaved = editing && (textsTyped || added.length > 0 || draftsOpen > 0);

  // What the callbacks below read when they run, not when they were made (the fields keep the same ones)
  const answerRef = useRef(answer);
  answerRef.current = answer;
  const addedRef = useRef(added);
  addedRef.current = added;
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const busyRef = useRef(false);
  const sectionRef = useRef<HTMLElement>(null);
  /** "Edit the survey" pressed: the keyboard goes to the first field once it shows */
  const focusFirst = useRef(false);

  // "Open the review" of a notice, while this page is the one shown: the designer opened on its Review panel
  useEffect(() => {
    const open = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== projectId || !answerRef.current?.editable) return;
      setReplaced(false);
      setReviewAtOnce(false);
      setEditing(true);
      setOpenReview((n) => n + 1);
    };
    window.addEventListener(OPEN_REVIEW_EVENT, open);
    return () => window.removeEventListener(OPEN_REVIEW_EVENT, open);
  }, [projectId]);

  // The survey the changes are made on: a revision this page did not save itself is someone else's save, or a new file
  const knownRevision = useRef<string | null | undefined>(undefined);
  const knownDesign = useRef<SurveyDesign | null>(null);
  /** After "Read it again": the survey read next is taken, the changes kept, from this revision */
  const acceptFrom = useRef<string | null | undefined>(undefined);
  /** The change refused as stale, offered again once the survey is read again */
  const retryAfterRead = useRef<Retry | null>(null);

  /** The texts and languages typed, settled on the survey as it is now: what is no longer there dropped, and said */
  const settleOn = (d: SurveyDesign, dropped = 0) => {
    const gone = dropped + store.settle(d);
    setAdded((before) => before.filter((l) => !d.languages.includes(l)));
    if (gone > 0) setDroppedTexts((n) => n + gone);
    return gone;
  };

  /** Everything not saved dropped: the survey it was typed on is no longer the project's */
  const dropAll = () => {
    const dropped = changedTexts(store.all()).length > 0 || addedRef.current.length > 0;
    store.clear();
    setAdded([]);
    setEditing(false);
    setStale(null);
    setRetry(null);
    setRefused(null);
    setError(null);
    setSaved(false);
    setOthersSaved(null);
    setDroppedTexts(0);
    if (dropped) setReplaced(true);
  };

  useEffect(() => {
    if (!answer) return;
    const known = knownRevision.current;
    const before = knownDesign.current;
    knownRevision.current = answer.revision;
    knownDesign.current = answer.design;
    if (known === undefined || known === answer.revision) return;
    if (acceptFrom.current !== undefined && acceptFrom.current === known) {
      // Read again on purpose: the texts typed stay; the change refused is offered again as it can be made now
      acceptFrom.current = undefined;
      if (answer.design) settleOn(answer.design);
      const r = retryAfterRead.current;
      retryAfterRead.current = null;
      if (r) setRetry({ ops: r.design && answer.design ? rebaseChange(r.ops, r.design, answer.design) : null, what: r.what });
      return;
    }
    // Read without asking (the page opened again, a connection back): someone else's save, or another survey
    const typed = changedTexts(store.all()).length > 0 || addedRef.current.length > 0;
    if (!editingRef.current || !typed) return;
    const next = answer.design;
    // The server says who wrote the survey: another coordinator's save keeps the texts typed (those whose question is
    // gone are dropped); a new project file (or the server's change) replaces the survey under them
    const other = !next || !before || answer.writtenBy !== "designer" || !sameSurvey(before, next);
    if (other || !next) dropAll();
    else setOthersSaved(settleOn(next));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answer, store, projectId]);

  // Changes not saved: the browser asks before closing or reloading the page, the dashboard before moving elsewhere
  useUnsaved("survey-design", t("survey.title"), unsaved);
  useEffect(() => {
    if (!unsaved) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    setLeaveGuard((path) => {
      setLeaving(path);
      return false;
    });
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      setLeaveGuard(null);
    };
  }, [unsaved]);

  // "Saved" shows a moment in the bar while editing
  useEffect(() => {
    if (!saved || !editing) return;
    const timer = setTimeout(() => setSaved(false), 6000);
    return () => clearTimeout(timer);
  }, [saved, editing]);

  // "Edit the survey" goes away when pressed: the keyboard goes on to the survey's first field
  useEffect(() => {
    if (!editing || !focusFirst.current) return;
    focusFirst.current = false;
    sectionRef.current?.querySelector<HTMLElement>("input[type=text]:not([disabled]), textarea:not([aria-hidden])")?.focus();
  }, [editing]);

  /** The texts as a spreadsheet, in the survey's languages */
  const downloadTexts = (d: SurveyDesign) => {
    const url = URL.createObjectURL(csvBlob(textsCsv(d, t)));
    const a = document.createElement("a");
    a.href = url;
    a.download = "survey-texts.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  /** A spreadsheet of texts read back: its changes pending as if typed, its new languages added */
  const readTexts = (d: SurveyDesign, bytes: Uint8Array) => {
    const decoded = decodeTexts(bytes);
    if (!decoded) {
      setTextsRead({ unreadable: true });
      return;
    }
    const result = importTexts(d, decoded.text);
    if (result.newLanguages.length > 0) setAdded((before) => [...before, ...result.newLanguages.filter((l) => !before.includes(l))]);
    store.set(...result.changes);
    setSaved(false);
    setTextsRead({
      count: result.changes.length,
      languages: result.newLanguages,
      unknown: result.unknown,
      samples: result.changes.slice(0, 3).map((c) => ({ before: c.current, after: c.text })),
      windows: decoded.encoding === "windows-1252",
    });
  };

  const discard = () => {
    store.clear();
    setAdded([]);
    setRefused(null);
    setStale(null);
    setRetry(null);
    setError(null);
    setOthersSaved(null);
    setDroppedTexts(0);
    setTextsRead(null);
    setDiscards((n) => n + 1);
  };

  const afterChange = (next: SurveyDesignAnswer) => {
    knownRevision.current = next.revision;
    knownDesign.current = next.design;
    loaded.setData(next);
    void queryClient.invalidateQueries({ queryKey: ["project", projectId, "listSurveyVersions"] });
  };

  /** Shows in the bar how a change ended; `retryWith`, a change of the questions refused as stale, to offer again */
  const report = (outcome: Outcome, retryWith?: Retry) => {
    if (outcome.kind === "stale") setStale(retryWith ?? { ops: [], design: null });
    else if (outcome.kind === "refused") setRefused(outcome.problems);
    else if (outcome.kind === "error") setError(outcome.error);
  };

  const outcomeOf = (err: unknown): Outcome =>
    err instanceof ApiError && err.code === "stale"
      ? { kind: "stale" }
      : err instanceof ApiError && err.code === "survey_problems"
        ? { kind: "refused", problems: (err.details.problems as SurveyProblem[] | undefined) ?? [] }
        : { kind: "error", error: err };

  /** Before a save: the bar says it is on its way, and what it said of the last one goes */
  const starting = () => {
    busyRef.current = true;
    setSaving(true);
    setError(null);
    setRefused(null);
    setStale(null);
    setRetry(null);
    setSaved(false);
    setUndoGone(false);
  };

  /**
   * Saves the texts typed so far (Save). Only the texts sent leave the pending ones, when they still read as sent: one
   * typed while the save was on its way stays.
   */
  const saveTexts = async (): Promise<Outcome> => {
    const current = answerRef.current;
    const languages = addedRef.current;
    const texts = changedTexts(store.all());
    const all = operationsOf(store.all(), languages);
    if (!current?.revision || all.length === 0 || busyRef.current) return { kind: "cancelled" };
    starting();
    try {
      const next = await saveSurveyChanges(projectId, { revision: current.revision, operations: all });
      afterChange(next);
      if (next.design) {
        const gone = store.settle(next.design, texts);
        if (gone > 0) setDroppedTexts((n) => n + gone);
      }
      setAdded((before) => before.filter((l) => !languages.includes(l)));
      setSaved(true);
      if (next.revision && current.design) setLast({ revision: next.revision, what: changeWords(t, current.design, language, all, names), undone: false });
      setTextsRead(null);
      setOthersSaved(null);
      return { kind: "saved" };
    } catch (err) {
      return outcomeOf(err);
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  };

  /**
   * Saves a change of the questions on its own: the texts typed stay pending (Discard still undoes them). A language
   * added and not saved goes with it only when the change writes a text in it.
   */
  const saveChange = async (ops: SurveyOperation[]): Promise<Outcome> => {
    const current = answerRef.current;
    if (!current?.revision || ops.length === 0 || busyRef.current) return { kind: "cancelled" };
    const used = languagesUsed(ops);
    const languages = addedRef.current.filter((l) => used.has(l));
    starting();
    try {
      const next = await saveSurveyChanges(projectId, { revision: current.revision, operations: [...operationsOf(new Map(), languages), ...ops] });
      afterChange(next);
      // A rule deleted takes its texts typed; those of the rules after it follow them
      const moved = store.afterOps(ops);
      if (next.design) settleOn(next.design, moved);
      setAdded((before) => before.filter((l) => !languages.includes(l)));
      setSaved(true);
      if (next.revision && current.design) setLast({ revision: next.revision, what: changeWords(t, current.design, language, ops, names), undone: false });
      return { kind: "saved" };
    } catch (err) {
      return outcomeOf(err);
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  };

  /** A change of the questions: what it does to the plots collected first, asked about when it touches them */
  const change = async (ops: SurveyOperation[], what?: string): Promise<Outcome> => {
    if (busyRef.current) return { kind: "cancelled" };
    starting();
    let impact: SurveyImpactAnswer;
    try {
      // The languages added and not saved yet come first: the new texts may be in them
      impact = await getSurveyImpact(projectId, [...operationsOf(new Map(), addedRef.current), ...ops]);
    } catch (err) {
      return { kind: "error", error: err };
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
    if (impact.effects.length > 0 || what !== undefined) {
      const yes = await new Promise<boolean>((resolve) => setConfirm({ ops, impact, what, answer: resolve }));
      if (!yes) return { kind: "cancelled" };
    }
    return saveChange(ops);
  };

  /** A change made from the survey's tools: how it ended shown in the bar, a stale one offered again */
  const changeHere = async (ops: SurveyOperation[], what?: string) => {
    const restore = keepFocus();
    const made = answerRef.current?.design ?? null;
    const outcome = await change(ops, what);
    report(outcome, { ops, what, design: made });
    restore();
    // A copy is there to be changed: the keyboard goes to its label, selected, for its own to be typed at once
    const copied = ops[0];
    const copy = outcome.kind === "saved" && copied?.op === "copyQuestion" && knownDesign.current ? itemAfter(knownDesign.current, copied.id) : undefined;
    if (copy) focusLabel(copy.name);
  };

  /**
   * Undoes the last change saved here (or redoes it, once undone): the survey kept before it brought back, while the
   * survey is still at that change; what that does to the plots collected asked about first, as for any change.
   */
  const undoLast = async () => {
    const current = answerRef.current;
    const change = lastRef.current;
    if (!current?.revision || !change || change.revision !== current.revision || busyRef.current) return;
    // Texts typed and not saved would be lost with the survey brought back: saved or discarded first (the bar says so)
    if (changedTexts(store.all()).length > 0 || addedRef.current.length > 0) return;
    const restore = keepFocus();
    starting();
    let offer: SurveyUndoAnswer;
    try {
      offer = await getSurveyUndo(projectId);
    } catch (err) {
      report({ kind: "error", error: err });
      restore();
      return;
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
    if (!offer.version || offer.revision !== current.revision) {
      setLast(null);
      setUndoGone(true);
      restore();
      return;
    }
    if (offer.effects.length > 0) {
      const yes = await new Promise<boolean>((resolve) => setConfirm({ ops: [], impact: offer, undo: change, answer: resolve }));
      if (!yes) {
        restore();
        return;
      }
    }
    starting();
    busyRef.current = true;
    try {
      const next = await restoreSurveyVersion(projectId, offer.version, current.revision);
      afterChange(next);
      setSaved(true);
      setLast(next.revision ? { revision: next.revision, what: change.what, undone: !change.undone } : null);
    } catch (err) {
      const outcome = outcomeOf(err);
      if (outcome.kind === "stale") setLast(null);
      report(outcome);
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
    restore();
  };
  const lastRef = useRef(last);
  lastRef.current = last;
  const undoRef = useRef(undoLast);
  undoRef.current = undoLast;
  // Ctrl+Z (⌘Z) undoes the last change, Ctrl+Shift+Z or Ctrl+Y redoes it, while the keyboard is not in a field (where
  // they undo the typing) nor in a dialog
  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (!(e.ctrlKey || e.metaKey) || e.altKey || (key !== "z" && key !== "y")) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (target?.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
      const change = lastRef.current;
      if (!change || (key === "y" || e.shiftKey) !== change.undone) return;
      e.preventDefault();
      void undoRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing]);
  // Undo the last change while the survey is at it; nothing typed and waiting for Save (the bar says so)
  const undoable = last && answer?.revision === last.revision ? last : null;

  /** What a dialog shows when its change was not saved (it stays open with what was typed) */
  const problemOf = (outcome: Outcome): ReactNode =>
    outcome.kind === "stale" ? (
      <StaleAlert onReadAgain={readAgain} dialog />
    ) : outcome.kind === "refused" && w ? (
      <Problems w={w} problems={outcome.problems} title={t("survey.edit.refused")} />
    ) : outcome.kind === "error" ? (
      <ChangeError error={outcome.error} />
    ) : null;
  const addResult = async (outcome: Promise<Outcome>): Promise<AddResult> => {
    const o = await outcome;
    return { saved: o.kind === "saved", problem: problemOf(o) };
  };

  /** The survey read again after someone else's change: the texts typed stay, to be saved on top of it */
  const readAgain = () => {
    acceptFrom.current = answerRef.current?.revision ?? null;
    retryAfterRead.current = stale && stale.ops.length > 0 ? stale : null;
    setStale(null);
    setOthersSaved(null);
    loaded.reload();
  };

  // The actions the fields call, the same ones from render to render (they read the refs above)
  const actions = useRef({ changeHere, change, setQuestionFor, setTableFor, setSectionFor, addResult });
  actions.current = { changeHere, change, setQuestionFor, setTableFor, setSectionFor, addResult };
  const edit = useMemo<Editing | null>(
    () =>
      editing && design
        ? {
            language,
            languageName: names(language),
            manyLanguages: design.languages.length > 1,
            firstLanguage: design.languages[0],
            firstLanguageName: names(design.languages[0]),
            set: (target, part, text, current, anchor) => store.set({ target, part, language, text, current, ...(anchor !== undefined ? { anchor } : {}) }),
            change: (ops, what) => void actions.current.changeHere(ops, what),
            submit: (ops, what) => actions.current.addResult(actions.current.change(ops, what)),
            busy: saving,
            pages: design.pageOrder
              .map((name) => design.pages.find((p) => p.name === name) ?? design.emptyPages.find((p) => p.name === name))
              .filter((p) => p !== undefined)
              .map((p) => ({ name: p.name, label: textIn(p.label, language, design.languages) || t("survey.noLabel") })),
            addQuestion: (where) => actions.current.setQuestionFor(where),
            addTable: (page) => actions.current.setTableFor(page),
            describeSection: (page, newCard = false) => actions.current.setSectionFor({ page, newCard }),
            revision: answer?.revision ?? null,
            users,
          }
        : null,
    [editing, design, language, names, saving, store, t, users, answer?.revision],
  );
  const addLanguage = useCallback(() => setAdding(true), []);

  const reach =
    answer && answer.peopleWithFile > 0 ? t("survey.edit.reach", { count: answer.peopleWithFile }) : t("survey.edit.reachNone");

  return (
    <ExpressionCheckContext.Provider value={check}>
    <HelpContext.Provider value={help}>
    <PlotFileColumnsContext.Provider value={plotColumns.data ?? null}>
    <PendingContext.Provider value={store}>
    <DraftContext.Provider value={drafts}>
    <EditContext.Provider value={edit}>
      <Paper ref={sectionRef} variant="outlined" component="section" aria-labelledby="survey-design-title" sx={{ p: { xs: 2, sm: 3 } }}>
        <Typography variant="h2" id="survey-design-title" gutterBottom>
          {t("survey.title")}
        </Typography>
        <Explain sx={{ mb: 2 }} text={t("survey.explain.short")} more={t("survey.explain")} />
        {/* What one comes to this page for: large and first, not in the corner */}
        <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: "wrap", mb: 3, "&:empty": { display: "none" } }}>
          {w && w.design.pages.length > 0 && (
            <Button
              variant="contained"
              size="large"
              startIcon={<VisibilityOutlined />}
              // The form as it reads with the texts typed and not saved yet
              onClick={() => setPreview(words(withPendingTexts(w.design, changedTexts(store.all())), w.language, t))}
            >
              {t("survey.preview.open")}
            </Button>
          )}
          {answer?.editable && design && !editing && (
            <Button
              variant="contained"
              size="large"
              startIcon={<EditOutlined />}
              onClick={() => {
                setReplaced(false);
                setReviewAtOnce(false);
                // The survey shown, not the Review panel an earlier "Open the review" asked for
                setOpenReview(0);
                focusFirst.current = true;
                setEditing(true);
              }}
            >
              {t("survey.edit.start")}
            </Button>
          )}
          {/* The AI review from here too: the designer opened on its Review panel (which says how to switch the
              assistant on for the project when it is off), a first review started at once */}
          {answer?.editable && design && !editing && ai.data?.available && (
            <Button
              variant="outlined"
              size="large"
              startIcon={<AutoAwesome />}
              onClick={() => {
                setReplaced(false);
                setReviewAtOnce(help !== null && reviewWatch.data !== null && !reviewWatch.data.review && !reviewWatch.data.running);
                setEditing(true);
                setOpenReview((n) => n + 1);
              }}
            >
              {reviewWatch.data?.review || reviewWatch.data?.running ? t("survey.review.open") : t("survey.review.run")}
            </Button>
          )}
        </Stack>
        {loaded.error ? (
          <ErrorAlert error={loaded.error} onRetry={loaded.reload} />
        ) : !answer ? (
          <Loading />
        ) : answer.unreadable ? (
          <Alert severity="warning">{t("survey.unreadable")}</Alert>
        ) : !w && answer.editable ? (
          <NewSurvey
            projectId={projectId}
            language={uiLanguage}
            names={names}
            onMade={(made) => {
              knownRevision.current = made.revision;
              knownDesign.current = made.design;
              loaded.setData(made);
              // The project's other screens (setup, plots, round) read the new project file
              void queryClient.invalidateQueries({ queryKey: ["project", projectId] });
              setEditing(true);
            }}
          />
        ) : !w ? (
          <Alert severity="info">{t("survey.none")}</Alert>
        ) : (
          <Stack spacing={2}>
            {answer.problems.length > 0 && <Problems w={w} problems={answer.problems} />}
            {replaced && (
              <Alert severity="warning" role="alert" onClose={() => setReplaced(false)}>
                {t("survey.edit.replaced")}
              </Alert>
            )}
            {(older.data?.plots ?? 0) > 0 && (
              <Alert severity="info">{t("survey.olderSurveyPlots", { count: older.data!.plots })}</Alert>
            )}
            {saved && !editing && (
              <Alert severity="success" role="status" onClose={() => setSaved(false)}>
                {t("survey.edit.saved")}
              </Alert>
            )}
            {!editing && <DesignView w={w} onLanguage={setChosen} />}
          </Stack>
        )}
      </Paper>
      {w && !editing && <DesignCards w={w} />}
      {w && editing && (
        <Designer
          w={w}
          revision={answer?.revision ?? null}
          discards={discards}
          openNode={openNode}
          openReview={openReview}
          startReview={reviewAtOnce}
          onLanguage={setChosen}
          addLanguage={addLanguage}
          intro={
              <Alert severity="info" icon={<EditOutlined />}>
                {t("survey.edit.explain")}
                <Box sx={{ mt: 1 }}>{reach}</Box>
                <Stack direction="row" spacing={1} useFlexGap sx={{ mt: 1, flexWrap: "wrap" }}>
                  {help && (
                    <Button size="small" variant="outlined" startIcon={<AutoAwesome />} disabled={saving} onClick={() => setSuggesting("rules")}>
                      {t("survey.help.suggest")}
                    </Button>
                  )}
                  {help && (
                    <Button size="small" variant="outlined" startIcon={<AutoAwesome />} disabled={saving} onClick={() => setSuggesting("relevance")}>
                      {t("survey.help.suggestRelevant")}
                    </Button>
                  )}
                </Stack>
              </Alert>
          }
          ai={help ? "on" : ai.data?.available ? "off" : "unavailable"}
          spreadsheet={
            <>
              <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
                  <Button size="small" variant="outlined" startIcon={<Download />} onClick={() => design && downloadTexts(design)}>
                    {t("survey.texts.download")}
                  </Button>
                  <Button size="small" variant="outlined" component="label" startIcon={<Upload />} disabled={saving}>
                    {t("survey.texts.upload")}
                    <input
                      hidden
                      type="file"
                      accept=".csv,text/csv"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file && design) void file.arrayBuffer().then((bytes) => readTexts(design, new Uint8Array(bytes)));
                      }}
                    />
                  </Button>
              </Stack>
                {textsRead && "unreadable" in textsRead ? (
                  <Alert severity="error" sx={{ mt: 1 }} onClose={() => setTextsRead(null)}>
                    {t("survey.texts.unreadable")}
                  </Alert>
                ) : textsRead ? (
                  <Alert severity={textsRead.count > 0 ? "success" : "info"} sx={{ mt: 1 }} onClose={() => setTextsRead(null)}>
                    {textsRead.count > 0 ? t("survey.texts.read", { count: textsRead.count }) : t("survey.texts.none")}
                    {textsRead.samples.length > 0 && (
                      <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
                        {textsRead.samples.map((s, i) => (
                          <Typography component="li" variant="body2" key={i} sx={{ overflowWrap: "anywhere" }}>
                            {t("survey.texts.sample", { before: s.before || "—", after: s.after })}
                          </Typography>
                        ))}
                      </Box>
                    )}
                    {textsRead.windows && textsRead.count > 0 && <Box>{t("survey.texts.windows")}</Box>}
                    {textsRead.languages.length > 0 && <Box>{t("survey.texts.added", { languages: textsRead.languages.map(names).join(", ") })}</Box>}
                    {textsRead.unknown > 0 && <Box>{t("survey.texts.unknown", { count: textsRead.unknown })}</Box>}
                  </Alert>
                ) : null}
            </>
          }
          bar={
              <ChangeBar
                drafts={draftsOpen}
                design={w.design}
                added={added}
                saving={saving}
                saved={saved}
                undo={undoable}
                onUndo={() => void undoLast()}
                onSave={() =>
                  void (async () => {
                    const restore = keepFocus();
                    report(await saveTexts());
                    restore();
                  })()
                }
                // The form as it reads with the texts typed and not saved yet
                onPreview={() => setPreview(words(withPendingTexts(w.design, changedTexts(store.all())), w.language, t))}
                onDiscard={discard}
                onSaveAndClose={() =>
                  void (async () => {
                    const outcome = await saveTexts();
                    report(outcome);
                    // Not saved, or more typed meanwhile: the designer stays open, its bar says why
                    if (outcome.kind === "saved" && changedTexts(store.all()).length === 0) setEditing(false);
                  })()
                }
                onClose={() => {
                  discard();
                  setEditing(false);
                }}
              >
                {undoGone && (
                  <Alert severity="info" sx={{ flexBasis: "100%" }} onClose={() => setUndoGone(false)}>
                    {t("survey.undo.gone", { versions: t("survey.versions.title") })}
                  </Alert>
                )}
                {stale && (
                  <Box sx={{ flexBasis: "100%" }}>
                    <StaleAlert onReadAgain={readAgain} change={stale.ops.length > 0} />
                  </Box>
                )}
                {retry && retry.ops !== null && (
                  <Alert
                    severity="info"
                    sx={{ flexBasis: "100%" }}
                    action={
                      <Stack direction="row" spacing={1}>
                        <Button
                          color="inherit"
                          size="small"
                          disabled={saving}
                          onClick={() => {
                            const again = retry;
                            setRetry(null);
                            if (again.ops) void changeHere(again.ops, again.what);
                          }}
                        >
                          {t("survey.edit.retryDo")}
                        </Button>
                        <Button color="inherit" size="small" onClick={() => setRetry(null)}>
                          {t("survey.edit.retryForget")}
                        </Button>
                      </Stack>
                    }
                  >
                    {t("survey.edit.retry")}
                  </Alert>
                )}
                {retry && retry.ops === null && (
                  <Alert severity="info" sx={{ flexBasis: "100%" }} onClose={() => setRetry(null)}>
                    {t("survey.edit.retryCannot")}
                  </Alert>
                )}
                {othersSaved !== null && (
                  <Alert severity="info" sx={{ flexBasis: "100%" }} onClose={() => setOthersSaved(null)}>
                    {t("survey.edit.othersSaved")}
                  </Alert>
                )}
                {droppedTexts > 0 && (
                  <Alert severity="warning" sx={{ flexBasis: "100%" }} onClose={() => setDroppedTexts(0)}>
                    {t("survey.edit.droppedTexts", { count: droppedTexts })}
                  </Alert>
                )}
                {refused && (
                  <Box sx={{ flexBasis: "100%" }}>
                    <Problems w={w} problems={refused} title={t("survey.edit.refused")} />
                  </Box>
                )}
                {error !== null && (
                  <Box sx={{ flexBasis: "100%" }}>
                    <ChangeError error={error} />
                  </Box>
                )}
              </ChangeBar>
          }
        />
      )}
      {answer?.editable && answer.design && (
        <VersionsCard
          projectId={projectId}
          revision={answer.revision}
          disabled={unsaved}
          onRestored={afterChange}
          onStale={() => {
            // Nothing typed (bringing back waits for that): the survey read again as someone else left it
            acceptFrom.current = answerRef.current?.revision ?? null;
            loaded.reload();
          }}
        />
      )}
      {w && questionFor !== null && (
        // A new dialog each time: nothing of the last question stays in it
        <AddQuestionDialog
          key={JSON.stringify(questionFor)}
          w={w}
          where={questionFor}
          onClose={() => setQuestionFor(null)}
          onAdd={(ops) => addResult(change(ops))}
        />
      )}
      {preview && (
        <SurveyPreview
          w={preview}
          onClose={() => setPreview(null)}
          // An attribute or entity opened in the designer: it opens, when it is not, with that one chosen
          onOpen={
            answer?.editable && design
              ? (id) => {
                  setPreview(null);
                  if (!editingRef.current) {
                    setReplaced(false);
                    setEditing(true);
                  }
                  setOpenNode({ id, at: Date.now() });
                }
              : undefined
          }
        />
      )}
      {w && suggesting && (
        <SuggestRulesDialog
          w={w}
          kind={suggesting}
          onClose={() => setSuggesting(null)}
          // Each was tried on the plots collected already: saved without asking again
          onAdd={(ops) => addResult(saveChange(ops))}
        />
      )}
      {w && tableFor !== null && (
        <AddTableDialog key={tableFor} w={w} page={tableFor} onClose={() => setTableFor(null)} onAdd={(ops) => addResult(change(ops))} />
      )}
      {w && help && sectionFor !== null && (
        <WriteQuestionsDialog key={JSON.stringify(sectionFor)} w={w} scope="section" page={sectionFor.page} newCard={sectionFor.newCard} table={null} revision={answer?.revision ?? null}
          onClose={() => setSectionFor(null)} onApply={(ops) => addResult(change(ops))} />
      )}
      {w && (
        <ConfirmChangeDialog
          w={w}
          pending={confirm}
          busy={saving}
          onCancel={() => {
            confirm?.answer(false);
            setConfirm(null);
          }}
          onConfirm={() => {
            confirm?.answer(true);
            setConfirm(null);
          }}
        />
      )}
      {design && (
        <AddLanguageDialog
          open={adding}
          present={design.languages}
          names={names}
          onClose={() => setAdding(false)}
          onAdd={(code) => {
            setAdding(false);
            setAdded((before) => [...before, code]);
            setChosen(code);
          }}
        />
      )}
      <Dialog open={leaving !== null} onClose={() => setLeaving(null)} aria-labelledby="survey-leave-title">
        <DialogTitle id="survey-leave-title">{t("server.leaveTitle")}</DialogTitle>
        <DialogContent>
          <DialogContentText>{t("survey.edit.leaveText")}</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setLeaving(null)} autoFocus>{t("server.leaveStay")}</Button>
          <Button
            color="error"
            onClick={() => {
              const path = leaving;
              setLeaving(null);
              discard();
              setUnsaved("survey-design", t("survey.title"), false);
              setLeaveGuard(null);
              if (path) navigate(path);
            }}
          >
            {t("server.leaveGo")}
          </Button>
        </DialogActions>
      </Dialog>
    </EditContext.Provider>
    </DraftContext.Provider>
    </PendingContext.Provider>
    </PlotFileColumnsContext.Provider>
    </HelpContext.Provider>
    </ExpressionCheckContext.Provider>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// The designer: the survey's outline on the left, the settings of what is chosen in it on the right (as Collect's
// Survey Designer lays a survey out), on a page of its own over the dashboard.

/** What the designer's panel is about */
type Selected = { kind: "survey" } | { kind: "translations" } | { kind: "review" } | { kind: "page"; name: string } | { kind: "node"; id: number } | { kind: "list"; name: string };

/** Whether the AI assistant can translate: on for the project, switched off for it, or not set up on the server */
type AiState = "on" | "off" | "unavailable";

/** Collect's terms, each said in a tip with examples (`survey.term.*`), under its name (`survey.termName.*`) */
type Term = "tab" | "attribute" | "entity" | "codeList" | "item" | "check" | "relevant" | "required" | "type" | "name" | "label" | "description" | "calculated" | "key";

/** A term of Collect's with an "i" that says what it means, with examples; `one`: a tab, a code list (not "Tabs") */
function TermTip({ term, plain = false, one = false }: { term: Term; plain?: boolean; one?: boolean }) {
  const t = useT();
  const name = t(`survey.termName.${term}${one && (term === "tab" || term === "codeList") ? "One" : ""}` as MessageKey);
  return (
    <Box component="span" sx={{ display: "inline-flex", alignItems: "center", whiteSpace: "nowrap", ...(plain ? {} : { color: "text.secondary", typography: "caption" }) }}>
      {name}
      <MoreInfo text={t(`survey.term.${term}` as MessageKey)} label={`${t("common.moreInfo")}: ${name}`} />
    </Box>
  );
}

/** A group of an item's settings in the panel: its title, and the terms it uses, each with its tip */
function Group({ title, tips = [], children }: { title: string; tips?: readonly Term[]; children: ReactNode }) {
  return (
    <Box component="section" sx={{ border: 1, borderColor: "divider", borderRadius: 1, p: 2, bgcolor: "background.paper" }}>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 2, rowGap: 0.5, mb: 1 }}>
        <Typography variant="h3" sx={{ flex: "1 1 auto", m: 0 }}>
          {title}
        </Typography>
        {tips.map((term) => (
          <TermTip key={term} term={term} one />
        ))}
      </Box>
      <Stack spacing={1}>{children}</Stack>
    </Box>
  );
}

/** What the panel is about: its kind in Collect's word (with its tip), then its label */
function PanelTitle({ term, kind, label, lang }: { term?: Term; kind?: string; label: string; lang?: string }) {
  return (
    <Box>
      <Typography variant="overline" component="div" sx={{ lineHeight: 1.6, color: "text.secondary" }}>
        {term ? <TermTip term={term} one /> : kind}
      </Typography>
      <Typography variant="h2" sx={{ overflowWrap: "anywhere" }} lang={lang}>
        {label}
      </Typography>
    </Box>
  );
}

/** A small mark beside an attribute of the outline: required, relevant under a condition, has checks… */
function Mark({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Tooltip title={title}>
      <Box component="span" role="img" aria-label={title} sx={{ display: "inline-flex", color: "text.secondary", "& .MuiSvgIcon-root": { fontSize: 16 } }}>
        {children}
      </Box>
    </Tooltip>
  );
}

/** A line of the outline: what it is (an icon), its label, its marks; chosen, it shows in the panel */
function OutlineRow({ chosen, onChoose, depth = 0, icon, label, lang, marks, before, after, name }: {
  chosen: boolean;
  onChoose: () => void;
  depth?: number;
  icon?: ReactNode;
  label: string;
  lang?: string;
  marks?: ReactNode;
  /** Before the line: the handle it is dragged by, the arrow that folds what is under it */
  before?: ReactNode;
  after?: ReactNode;
  /** What a screen reader says of it beyond its label ("Tab", "Code list") */
  name?: string;
}) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", pl: depth * 2.5, minWidth: 0 }}>
      {before}
      <ButtonBase
        onClick={onChoose}
        aria-current={chosen ? "true" : undefined}
        aria-label={name ? `${name}: ${label}` : undefined}
        sx={{
          flex: 1,
          minWidth: 0,
          justifyContent: "flex-start",
          textAlign: "left",
          gap: 1,
          px: 1,
          py: { xs: 1, md: 0.5 },
          borderRadius: 1,
          font: "inherit",
          typography: "body2",
          bgcolor: chosen ? "action.selected" : undefined,
          "&:hover": { bgcolor: chosen ? "action.selected" : "action.hover" },
          "&.Mui-focusVisible": { outline: (theme: Theme) => `2px solid ${theme.palette.primary.main}`, outlineOffset: -2 },
        }}
      >
        {icon && (
          <Box component="span" aria-hidden sx={{ display: "inline-flex", color: "action.active", "& .MuiSvgIcon-root": { fontSize: 18 } }}>
            {icon}
          </Box>
        )}
        <Box component="span" lang={lang} sx={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: chosen ? 600 : 400 }}>
          {label}
        </Box>
        {marks}
      </ButtonBase>
      {after}
    </Box>
  );
}

/** The arrow that folds and unfolds what is under a line of the outline */
function Fold({ open, onToggle, label }: { open: boolean; onToggle: () => void; label: string }) {
  return (
    <ButtonBase onClick={onToggle} aria-expanded={open} aria-label={label} sx={{ borderRadius: 1, p: 0.25, color: "action.active" }}>
      <ChevronRight fontSize="small" sx={{ transition: "transform 120ms", transform: open ? "rotate(90deg)" : "none" }} />
    </ButtonBase>
  );
}

/** A heading of the outline, with what is added under it; folding what is under it, and a line saying what that is */
function OutlineHeading({ children, action, fold, caption }: {
  children: ReactNode;
  action?: ReactNode;
  fold?: { open: boolean; onToggle: () => void; label: string };
  caption?: string;
}) {
  return (
    <Box sx={{ px: 1, pt: 1.5, pb: 0.5 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        {fold && <Fold open={fold.open} onToggle={fold.onToggle} label={fold.label} />}
        <Typography
          variant="overline"
          component="h3"
          onClick={fold?.onToggle}
          sx={{ flex: 1, m: 0, lineHeight: 1.6, color: "text.secondary", cursor: fold ? "pointer" : undefined, userSelect: fold ? "none" : undefined }}
        >
          {children}
        </Typography>
        {action}
      </Box>
      {caption && (
        <Typography variant="caption" component="p" sx={{ m: 0, lineHeight: 1.4, color: "text.secondary", pl: fold ? 3.5 : 0 }}>
          {caption}
        </Typography>
      )}
    </Box>
  );
}

/** What the outline's marks mean, under it, folded */
function MarksLegend({ w }: { w: Words }) {
  const { t } = w;
  const [open, setOpen] = useState(false);
  const marks: [ReactNode, MessageKey][] = [
    [<EmergencyOutlined key="r" />, "survey.designer.mark.required"],
    [<VisibilityOutlined key="v" />, "survey.designer.mark.relevant"],
    [<FactCheckOutlined key="c" />, "survey.designer.mark.checks"],
    [<CalculateOutlined key="f" />, "survey.designer.mark.calculated"],
    [<VisibilityOffOutlined key="h" />, "survey.designer.mark.hidden"],
    [<KeyOutlined key="k" />, "survey.termName.key"],
  ];
  return (
    <Box sx={{ px: 1, pt: 2 }}>
      <Button size="small" startIcon={<InfoOutlined />} aria-expanded={open} onClick={() => setOpen((o) => !o)} sx={{ color: "text.secondary" }}>
        {t("survey.outline.legend")}
      </Button>
      {open && (
        <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0, pl: 1 }}>
          {marks.map(([icon, key]) => (
            <Box component="li" key={key} sx={{ display: "flex", alignItems: "center", gap: 1, py: 0.25, color: "text.secondary", "& .MuiSvgIcon-root": { fontSize: 16 } }}>
              {icon}
              <Typography variant="caption">{t(key)}</Typography>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}

/** The marks of an attribute in the outline */
function marksOf(w: Words, q: DesignQuestion): ReactNode {
  const { t } = w;
  return (
    <>
      {q.required !== "never" && <Mark title={t("survey.designer.mark.required")}><EmergencyOutlined /></Mark>}
      {q.shownWhen && q.shownWhen.kind !== "never" && <Mark title={t("survey.designer.mark.relevant")}><VisibilityOutlined /></Mark>}
      {q.rules.length > 0 && <Mark title={t("survey.designer.mark.checks")}><FactCheckOutlined /></Mark>}
      {q.formulas && <Mark title={t("survey.designer.mark.calculated")}><CalculateOutlined /></Mark>}
      {q.hidden && !q.formulas && <Mark title={t("survey.designer.mark.hidden")}><VisibilityOffOutlined /></Mark>}
      {q.key && <Mark title={t(q.rowNumber ? "survey.key.numbered" : "survey.termName.key")}><KeyOutlined /></Mark>}
    </>
  );
}

/** An attribute the form works out and does not show: folded in its card or table, apart from what people answer */
const isWorkedOut = (q: DesignQuestion) => q.formulas !== null && q.hidden && !q.fixed;

/** Whether a page shows with the tabs: one with attributes people see, or a new one (the others are hidden tabs) */
const isHiddenTab = (page: { empty?: boolean; deletable?: boolean }) => page.empty === true && page.deletable !== true;

/** The survey as a tree: its tabs with their attributes and entities, its code lists, and what is hidden from the form */
const Outline = memo(function Outline({ w, selected, onSelect, missing, review }: {
  w: Words;
  selected: Selected;
  onSelect: (to: Selected) => void;
  /** Texts not translated into the language chosen */
  missing: number;
  /** The AI review's findings still to look at; null: no Review (the assistant is not set up on the server) */
  review: number | null;
}) {
  const { design, language, t } = w;
  const edit = useContext(EditContext);
  const assistant = useContext(HelpContext);
  // The plot files' columns no attribute takes: offered under "From the plot file" (stage 2 of docs/plans/2026-12-11-…)
  const plotColumns = useContext(PlotFileColumnsContext);
  const toAdd = plotColumns ? columnsToAdd(plotColumns) : null;
  const [addingFromFile, setAddingFromFile] = useState(false);
  const pages = shownPages(design, true);
  const tabs = pages.filter((p) => !isHiddenTab(p));
  const hiddenTabs = pages.filter(isHiddenTab);
  /** The tabs and groups folded, by name: the tabs start open, the advanced groups folded */
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const [addingPage, setAddingPage] = useState(false);
  const [addingList, setAddingList] = useState(false);
  const isFolded = (key: string, byDefault: boolean) => folded[key] ?? byDefault;
  const toggle = (key: string, byDefault: boolean) => setFolded((f) => ({ ...f, [key]: !(f[key] ?? byDefault) }));
  const text = (label: Record<string, string>, fallback: string) => textIn(label, language, design.languages) || fallback;
  const isNode = (id: number) => selected.kind === "node" && selected.id === id;
  if (!edit) return null;

  const question = (q: DesignQuestion, depth: number, place: DragPlace | null, order: readonly number[]) => (
    <DropBox key={q.id} dropKey={`n${q.id}`} to={place ? { place, order: [...order], on: q.id } : null}>
      <OutlineRow
        chosen={isNode(q.id)}
        onChoose={() => onSelect({ kind: "node", id: q.id })}
        depth={depth}
        icon={(() => { const Icon = TYPE_ICONS[q.type]; return <Icon />; })()}
        label={text(q.label, q.name)}
        lang={language}
        marks={marksOf(w, q)}
        before={place && !q.fixed ? <DragHandle from={{ place, id: q.id }} /> : <Box sx={{ width: 30, flex: "none" }} />}
      />
    </DropBox>
  );
  /** Folded at first, unless it holds the attribute chosen */
  const foldedFirst = (questions: readonly DesignQuestion[]) => !questions.some((q) => isNode(q.id));
  const group = (key: string, title: string, questions: DesignQuestion[], depth = 0, icon?: ReactNode, render = (q: DesignQuestion) => question(q, depth + 1, null, [])) => {
    if (questions.length === 0) return null;
    const byDefault = foldedFirst(questions);
    return (
      <Box key={key}>
        <OutlineRow
          chosen={false}
          onChoose={() => toggle(key, byDefault)}
          depth={depth}
          icon={icon}
          label={`${title} (${questions.length})`}
          before={<Fold open={!isFolded(key, byDefault)} onToggle={() => toggle(key, byDefault)} label={title} />}
        />
        {!isFolded(key, byDefault) && questions.map(render)}
      </Box>
    );
  };
  /**
   * The attributes of a card or a table, those the form works out and does not show folded in one line after the
   * others, so that what people answer stands out (stage 3 of docs/plans/2026-12-11-…); dragged as before, among all
   */
  const items = <T extends DesignQuestion | DesignTable>(key: string, list: readonly T[], depth: number, render: (item: T) => ReactNode) => {
    const workedOut = list.filter((i): i is T & DesignQuestion => i.kind !== "table" && isWorkedOut(i as DesignQuestion));
    if (workedOut.length < 2) return list.map(render);
    const folded = new Set(workedOut.map((q) => q.id));
    return [
      ...list.filter((i) => !folded.has(i.id)).map(render),
      group(key, t("survey.designer.group.advanced"), workedOut, depth, <CalculateOutlined />, (q) => <Box key={q.id} sx={{ pl: 2.5 }}>{render(q as T & DesignQuestion)}</Box>),
    ];
  };

  return (
    <Box component="nav" aria-label={t("survey.designer.outline")} sx={{ pb: 2 }}>
      <Box sx={{ px: 0.5, pt: 1 }}>
        <OutlineRow chosen={selected.kind === "survey"} onChoose={() => onSelect({ kind: "survey" })} icon={<ArticleOutlined />} label={text(design.title, t("survey.noLabel"))} lang={language} name={t("survey.designer.survey")} />
        <OutlineRow
          chosen={selected.kind === "translations"}
          onChoose={() => onSelect({ kind: "translations" })}
          icon={<Translate />}
          label={t("survey.translations.title")}
          marks={missing > 0 && (
            <Mark title={t("survey.untranslated", { count: missing })}>
              <Box component="span" sx={{ typography: "caption", fontWeight: 600, color: "warning.dark" }}>{missing}</Box>
            </Mark>
          )}
        />
        {review !== null && (
          <OutlineRow
            chosen={selected.kind === "review"}
            onChoose={() => onSelect({ kind: "review" })}
            icon={<AutoAwesome />}
            label={t("survey.review.title")}
            marks={review > 0 && (
              <Mark title={t("survey.review.toLookAt", { count: review })}>
                <Box component="span" sx={{ typography: "caption", fontWeight: 600, color: "primary.main" }}>{review}</Box>
              </Mark>
            )}
          />
        )}
      </Box>
      <OutlineHeading
        action={
          <Box sx={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end" }}>
            <Button size="small" startIcon={<Add />} disabled={edit.busy} onClick={() => setAddingPage(true)}>
              {t("survey.edit.addPage")}
            </Button>
            {assistant && (
              <Button size="small" startIcon={<AutoAwesome />} disabled={edit.busy} onClick={() => edit.describeSection(null, true)}>
                {t("survey.write.describeCard")}
              </Button>
            )}
          </Box>
        }
      >
        <TermTip term="tab" />
      </OutlineHeading>
      <Box sx={{ px: 0.5 }} lang={language}>
        {tabs.map((page) => {
          const open = !isFolded(`p${page.name}`, false);
          const place: DragPlace = { kind: "card", page: page.name };
          const order = page.items.map((i) => i.id);
          const label = text(page.label, t("survey.noLabel"));
          return (
            // An attribute or entity dropped on the tab but on none of its own goes last
            <DropBox key={page.name} dropKey={`p${page.name}`} to={{ place, order }} sx={{ borderRadius: 1, mb: 0.5 }}>
              <OutlineRow
                chosen={selected.kind === "page" && selected.name === page.name}
                onChoose={() => onSelect({ kind: "page", name: page.name })}
                icon={<TabOutlined />}
                label={label}
                name={t("survey.termName.tabOne")}
                marks={<Box component="span" sx={{ color: "text.secondary", typography: "caption" }}>{questionCount(page)}</Box>}
                before={<Fold open={open} onToggle={() => toggle(`p${page.name}`, false)} label={label} />}
              />
              {open && (
                <>
                  {items(`w${page.name}`, page.items, 1, (item) =>
                    item.kind === "table" ? (
                      <DropBox key={item.id} dropKey={`n${item.id}`} to={{ place, order, on: item.id }}>
                        <OutlineRow
                          chosen={isNode(item.id)}
                          onChoose={() => onSelect({ kind: "node", id: item.id })}
                          depth={1}
                          icon={<TableChartOutlined />}
                          label={text(item.label, item.name)}
                          name={t("survey.termName.entity")}
                          marks={item.shownWhen && <Mark title={t("survey.designer.mark.relevant")}><VisibilityOutlined /></Mark>}
                          before={<DragHandle from={{ place, id: item.id }} />}
                        />
                        {/* A column dropped here but on no other column goes last */}
                        <DropBox dropKey={`t${item.id}`} to={{ place: { kind: "table", table: item.id }, order: item.columns.map((c) => c.id) }}>
                          {items(`w${item.id}`, item.columns, 2, (c) => question(c, 2, { kind: "table", table: item.id }, item.columns.map((x) => x.id)))}
                          <Box sx={{ pl: 2.5 * 2 + 3.75 }}>
                            <Button size="small" startIcon={<Add />} disabled={edit.busy} onClick={() => edit.addQuestion({ table: item.id })} sx={{ color: "text.secondary" }}>
                              {t("survey.edit.addColumn")}
                            </Button>
                          </Box>
                        </DropBox>
                      </DropBox>
                    ) : (
                      question(item, 1, place, order)
                    ),
                  )}
                  <Box sx={{ pl: 2.5 + 3.75, display: "flex", flexWrap: "wrap", columnGap: 1 }}>
                    <Button size="small" startIcon={<Add />} disabled={edit.busy} onClick={() => edit.addQuestion({ page: page.name })} sx={{ color: "text.secondary" }}>
                      {t("survey.edit.addQuestion")}
                    </Button>
                    <Button size="small" startIcon={<Add />} disabled={edit.busy} onClick={() => edit.addTable(page.name)} sx={{ color: "text.secondary" }}>
                      {t("survey.table.add")}
                    </Button>
                    {assistant && (
                      <Button size="small" startIcon={<AutoAwesome />} disabled={edit.busy} onClick={() => edit.describeSection(page.name)} sx={{ color: "text.secondary" }}>
                        {t("survey.write.section")}
                      </Button>
                    )}
                  </Box>
                </>
              )}
            </DropBox>
          );
        })}
      </Box>
      <OutlineHeading
        action={
          <Button size="small" startIcon={<Add />} disabled={edit.busy} onClick={() => setAddingList(true)}>
            {t("survey.list.add")}
          </Button>
        }
      >
        <TermTip term="codeList" />
      </OutlineHeading>
      <Box sx={{ px: 0.5 }} lang={language}>
        {design.lists.map((l) => (
          <OutlineRow
            key={l.name}
            chosen={selected.kind === "list" && selected.name === l.name}
            onChoose={() => onSelect({ kind: "list", name: l.name })}
            icon={<ListAltOutlined />}
            label={text(l.label, l.name)}
            name={t("survey.termName.codeListOne")}
            marks={<Box component="span" sx={{ color: "text.secondary", typography: "caption" }}>{l.items.length}</Box>}
            before={<Box sx={{ width: 30, flex: "none" }} />}
          />
        ))}
      </Box>
      {/* What the form fills by itself, in three sections each saying what it is (stage 3 of docs/plans/2026-12-11-…) */}
      {(design.fromPlotFile.length > 0 || toAdd) && (
        <>
          <OutlineHeading
            fold={{ open: !isFolded("fromPlotFile", foldedFirst(design.fromPlotFile)), onToggle: () => toggle("fromPlotFile", foldedFirst(design.fromPlotFile)), label: t("survey.fromPlotFile.title") }}
            caption={t("survey.outline.fromPlotFile")}
          >
            {`${t("survey.fromPlotFile.title")} (${design.fromPlotFile.length})`}
          </OutlineHeading>
          <Box sx={{ px: 0.5 }} lang={language}>
            {!isFolded("fromPlotFile", foldedFirst(design.fromPlotFile)) && design.fromPlotFile.map((q) => question(q, 0, null, []))}
            {toAdd && (
              <Box sx={{ pl: 3.75 }}>
                <Button size="small" startIcon={<Add />} disabled={edit.busy} onClick={() => setAddingFromFile(true)} sx={{ color: "text.secondary" }}>
                  {t("survey.plotFile.addButton", { count: toAdd.columns.length })}
                </Button>
              </Box>
            )}
            {addingFromFile && <AddPlotFileDialog w={w} onClose={() => setAddingFromFile(false)} onAdd={(ops) => edit.submit(ops)} />}
          </Box>
        </>
      )}
      <OutlineHeading
        fold={design.calculated.length > 0 ? { open: !isFolded("calculated", foldedFirst(design.calculated)), onToggle: () => toggle("calculated", foldedFirst(design.calculated)), label: t("survey.designer.group.advanced") } : undefined}
        caption={t("survey.outline.workedOut")}
        action={tabs.length > 0 && (
          <Button size="small" startIcon={<Add />} disabled={edit.busy} onClick={() => edit.addQuestion({ page: tabs[0].name, calculated: true })}>
            {t("survey.outline.addWorkedOut")}
          </Button>
        )}
      >
        {`${t("survey.designer.group.advanced")} (${design.calculated.length})`}
      </OutlineHeading>
      <Box sx={{ px: 0.5 }} lang={language}>
        {!isFolded("calculated", foldedFirst(design.calculated)) && design.calculated.map((q) => question(q, 0, null, []))}
      </Box>
      {(hiddenTabs.length > 0 || design.hidden.length > 0) && (
        <>
          <OutlineHeading caption={t("survey.outline.notInForm")}>{t("survey.outline.notInFormTitle")}</OutlineHeading>
          <Box sx={{ px: 0.5 }} lang={language}>
            {group("byCollectEarth", t("survey.outline.byCollectEarth"), design.hidden.filter((q) => q.fixed))}
            {group("hidden", t("survey.hidden.title"), design.hidden.filter((q) => !q.fixed))}
            {hiddenTabs.length > 0 && (
              <Box>
                <OutlineRow
                  chosen={false}
                  onChoose={() => toggle("hiddenTabs", true)}
                  label={`${t("survey.designer.hiddenTabs")} (${hiddenTabs.length})`}
                  before={<Fold open={!isFolded("hiddenTabs", true)} onToggle={() => toggle("hiddenTabs", true)} label={t("survey.designer.hiddenTabs")} />}
                />
                {!isFolded("hiddenTabs", true) &&
                  hiddenTabs.map((page) => (
                    <OutlineRow
                      key={page.name}
                      chosen={selected.kind === "page" && selected.name === page.name}
                      onChoose={() => onSelect({ kind: "page", name: page.name })}
                      depth={1}
                      icon={<TabOutlined />}
                      label={text(page.label, t("survey.noLabel"))}
                      name={t("survey.termName.tabOne")}
                      before={<Box sx={{ width: 30, flex: "none" }} />}
                    />
                  ))}
              </Box>
            )}
          </Box>
        </>
      )}
      <MarksLegend w={w} />
      {addingPage && (
        <NameDialog
          title={t("survey.edit.addPage")}
          label={t("survey.edit.page")}
          onClose={() => setAddingPage(false)}
          onDone={(name) => edit.submit([{ op: "addPage", label: { [language]: name } }])}
        />
      )}
      {addingList && <AddListDialog w={w} onClose={() => setAddingList(false)} onAdd={(op) => edit.submit([op])} />}
    </Box>
  );
});

/** A tab's settings: its name, where it is among the tabs, and what is on it */
function PagePanel({ w, page, order, onSelect }: { w: Words; page: DesignPage & { empty?: boolean; deletable?: boolean }; order: string[]; onSelect: (to: Selected) => void }) {
  const edit = useContext(EditContext);
  const assistant = useContext(HelpContext);
  const { t } = w;
  if (!edit) return null;
  const label = textIn(page.label, w.language, w.design.languages) || t("survey.noLabel");
  return (
    <Stack spacing={2.5} data-focus-home>
      <PanelTitle term="tab" label={label} lang={w.language} />
      <ToolWords.Provider value>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
          <MoveButtons
            label={label}
            up={pageMoveTarget(order, page.name, -1)}
            down={pageMoveTarget(order, page.name, 1)}
            onMove={(to) => edit.change([{ op: "movePage", name: page.name, ...(to.before !== undefined ? { before: to.before as string } : {}) }])}
          />
          {page.empty && page.deletable && (
            <Button size="small" variant="outlined" color="error" startIcon={<DeleteOutline />} disabled={edit.busy} onClick={() => edit.change([{ op: "deletePage", name: page.name }], label)}>
              {t("survey.edit.deletePage")}
            </Button>
          )}
        </Stack>
      </ToolWords.Provider>
      <Group title={t("survey.designer.group.text")} tips={["label"]}>
        <Words target={{ kind: "page", name: page.name }} part="label" value={page.label} label={t("survey.edit.page")} keepOne>
          {null}
        </Words>
      </Group>
      <Group title={t("survey.designer.group.attributes")} tips={["attribute", "entity"]}>
        {page.items.length === 0 && <Typography color="text.secondary">{t("survey.edit.emptyPage")}</Typography>}
        <Box lang={w.language}>
          {page.items.map((item) => (
            <OutlineRow
              key={item.id}
              chosen={false}
              onChoose={() => onSelect({ kind: "node", id: item.id })}
              icon={item.kind === "table" ? <TableChartOutlined /> : (() => { const Icon = TYPE_ICONS[item.type]; return <Icon />; })()}
              label={textIn(item.label, w.language, w.design.languages) || item.name}
              marks={item.kind === "question" ? marksOf(w, item) : undefined}
            />
          ))}
        </Box>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
          <Button size="small" variant="outlined" startIcon={<Add />} disabled={edit.busy} onClick={() => edit.addQuestion({ page: page.name })}>
            {t("survey.edit.addQuestion")}
          </Button>
          <Button size="small" variant="outlined" startIcon={<Add />} disabled={edit.busy} onClick={() => edit.addTable(page.name)}>
            {t("survey.table.add")}
          </Button>
          {assistant && (
            <Button size="small" variant="outlined" startIcon={<AutoAwesome />} disabled={edit.busy} onClick={() => edit.describeSection(page.name)}>
              {t("survey.write.section")}
            </Button>
          )}
        </Stack>
      </Group>
    </Stack>
  );
}

/** How an entity gets its rows, in words; and, when the person collecting adds them, the key that numbers them */
function tableRows(w: Words, table: DesignTable): { kind: string; numbered: string | null } {
  const { t } = w;
  const list = table.rowsList ? w.lists.get(table.rowsList) : undefined;
  const listName = list ? textIn(list.label, w.language, w.design.languages) || list.name : (table.rowsList ?? "");
  const kind =
    table.layout === "group"
      ? t("survey.table.group")
      : table.layout === "table"
        ? table.rowsList ? t("survey.table.table", { list: listName }) : t("survey.table.tableFree")
        : table.rowsList ? t("survey.table.block", { list: listName }) : t("survey.table.blockFree");
  const number = table.layout === "group" ? undefined : table.columns.find((c) => c.rowNumber);
  return { kind, numbered: number ? t("survey.table.numbered", { key: textIn(number.label, w.language, w.design.languages) || number.name }) : null };
}

/** An entity's settings: its texts, its rows, when it is relevant, and its attributes */
function TablePanel({ w: survey, table, siblings, page, onSelect }: { w: Words; table: DesignTable; siblings: readonly DesignItem[]; page: string; onSelect: (to: Selected) => void }) {
  const edit = useContext(EditContext);
  const w = useMemo(() => tableWords(survey, table), [survey, table]);
  const { t } = w;
  if (!edit) return null;
  const list = table.rowsList ? w.lists.get(table.rowsList) : undefined;
  const key = table.columns.find((c) => c.key);
  const { kind, numbered } = tableRows(w, table);
  return (
    <ToolWords.Provider value>
      <Stack spacing={2.5} data-focus-home>
        <PanelTitle term="entity" label={textIn(table.label, w.language, w.design.languages) || table.name} lang={w.language} />
        <ItemTools w={w} item={table} siblings={siblings} page={page} part="actions" />
        <Group title={t("survey.designer.group.text")} tips={["label", "description"]}>
          <Words target={{ kind: "node", id: table.id }} part="label" value={table.label} label={t("survey.edit.label")} multiline>
            {null}
          </Words>
          <Words target={{ kind: "node", id: table.id }} part="help" value={table.help} label={t("survey.edit.help")} multiline>
            {null}
          </Words>
        </Group>
        <Group title={t("survey.designer.group.rows")} tips={list ? ["codeList", "name"] : ["name"]}>
          <Detail>{kind}</Detail>
          {numbered && <Detail>{numbered}</Detail>}
          {list && key && <Detail>{t("survey.table.keyOfList", { key: textIn(key.label, w.language, w.design.languages) || key.name })}</Detail>}
          {list && <Detail>{t("survey.answers", { items: answersText(w, list.items) })}</Detail>}
          {list && (
            <Box>
              <Button size="small" startIcon={<EditOutlined />} onClick={() => onSelect({ kind: "list", name: list.name })}>
                {t("survey.designer.openList")}
              </Button>
            </Box>
          )}
          <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>
            {t("survey.name", { name: table.name })}
          </Typography>
        </Group>
        <Group title={t("survey.designer.group.relevance")} tips={["relevant"]}>
          <ItemTools w={w} item={table} siblings={siblings} page={page} part="logic" />
          <Detail>{table.shownWhen ? t("survey.shownWhen", { condition: conditionWords(w, table.shownWhen) }) : t("survey.designer.relevantAlways")}</Detail>
        </Group>
        <Group title={t("survey.designer.group.attributes")} tips={["attribute"]}>
          <Box lang={w.language}>
            {table.columns.map((c) => {
              const Icon = TYPE_ICONS[c.type];
              return <OutlineRow key={c.id} chosen={false} onChoose={() => onSelect({ kind: "node", id: c.id })} icon={<Icon />} label={textIn(c.label, w.language, w.design.languages) || c.name} marks={marksOf(w, c)} />;
            })}
          </Box>
          <Box>
            <Button size="small" variant="outlined" startIcon={<Add />} disabled={edit.busy} onClick={() => edit.addQuestion({ table: table.id })}>
              {t("survey.edit.addColumn")}
            </Button>
          </Box>
        </Group>
      </Stack>
    </ToolWords.Provider>
  );
}

/** The settings of what the outline has chosen */
function DesignerPanel({ w, selected, onSelect, intro, translations, review }: { w: Words; selected: Selected; onSelect: (to: Selected) => void; intro: ReactNode; translations: ReactNode; review: ReactNode }) {
  const { design, language, t } = w;
  const edit = useContext(EditContext);
  const text = (label: Record<string, string>, fallback: string) => textIn(label, language, design.languages) || fallback;
  if (selected.kind === "translations") return <>{translations}</>;
  if (selected.kind === "review") return <>{review}</>;
  if (selected.kind === "page") {
    const pages = shownPages(design, true);
    const page = pages.find((p) => p.name === selected.name);
    if (page) return <PagePanel w={w} page={page} order={pages.map((p) => p.name)} onSelect={onSelect} />;
  }
  if (selected.kind === "list") {
    const list = design.lists.find((l) => l.name === selected.name);
    if (list) {
      return (
        <Stack spacing={2.5} lang={language}>
          <PanelTitle term="codeList" label={text(list.label, list.name)} lang={language} />
          <Group title={t("survey.designer.group.items")} tips={["item", "label", "name"]}>
            <ListView w={w} list={list} plain />
            {edit && !list.external && <ListHelp w={w} list={list} busy={edit.busy} onSave={edit.submit} />}
          </Group>
        </Stack>
      );
    }
  }
  if (selected.kind === "node") {
    const found = findNode(design, selected.id);
    if (found?.item.kind === "table" && found.page !== undefined) return <TablePanel w={w} table={found.item} siblings={found.siblings} page={found.page} onSelect={onSelect} />;
    if (found?.item.kind === "question") {
      const q = found.item;
      // A name an entity's conditions use is its own attribute first, as the server reads them
      const words = found.table ? tableWords(w, found.table) : w;
      return (
        <Stack spacing={2.5} lang={language}>
          <PanelTitle term={q.formulas ? "calculated" : q.key ? "key" : "attribute"} label={text(q.label, q.name)} lang={language} />
          <QuestionView w={words} q={q} inTable={found.table !== undefined} table={found.table} siblings={found.siblings} page={found.page} panel onList={(name) => onSelect({ kind: "list", name })} />
        </Stack>
      );
    }
  }
  // The survey itself: its title, and how changing it works
  return (
    <Stack spacing={2.5} data-focus-home>
      <PanelTitle kind={t("survey.designer.survey")} label={text(design.title, t("survey.noLabel"))} lang={language} />
      <Group title={t("survey.designer.group.text")}>
        <Words target={{ kind: "title" }} part="label" value={design.title} label={t("survey.edit.title")}>
          {null}
        </Words>
        <Typography color="text.secondary">{t("survey.counts", { pages: design.pages.length, questions: design.pages.reduce((n, p) => n + questionCount(p), 0), lists: design.lists.length })}</Typography>
      </Group>
      {intro}
      <Group title={t("survey.designer.terms")}>
        <Typography variant="body2" color="text.secondary">
          {t("survey.designer.termsIntro")}
        </Typography>
        <Box sx={{ display: "flex", flexWrap: "wrap", columnGap: 2, rowGap: 0.5 }}>
          {(["tab", "attribute", "entity", "codeList", "item", "check", "relevant", "required", "type", "name", "label", "description", "calculated", "key"] as const).map((term) => (
            <TermTip key={term} term={term} plain one />
          ))}
        </Box>
      </Group>
    </Stack>
  );
}

/** How many texts the Translations panel shows at first, and adds on request (each is a field) */
const TRANSLATIONS_SHOWN = 40;

/**
 * The survey's translations in one place: its languages with what each lacks, the texts left to translate into the
 * language chosen (each a field under its original), the AI assistant's drafts of them all at once, and the texts as
 * a spreadsheet. A draft is a text typed: it waits for Save, to be read first.
 */
function TranslationsPanel({ w, rows, ai, onLanguage, addLanguage, spreadsheet }: {
  w: Words;
  /** What is left to translate into the language chosen */
  rows: MissingText[];
  ai: AiState;
  onLanguage: (language: string) => void;
  addLanguage: () => void;
  spreadsheet: ReactNode;
}) {
  const { design, language, t } = w;
  const edit = useContext(EditContext);
  const store = useContext(PendingContext);
  const help = useContext(HelpContext);
  const { language: uiLanguage } = useApp();
  const names = useMemo(() => languageNames(uiLanguage), [uiLanguage]);
  const [shown, setShown] = useState(TRANSLATIONS_SHOWN);
  const [run, setRun] = useState<{ running: boolean; done: number; total: number; written: number | null; error: unknown }>({ running: false, done: 0, total: 0, written: null, error: null });
  const stop = useRef(false);
  // Another language chosen: its own list from the top, and what was said of the last run goes
  const [listed, setListed] = useState(language);
  if (listed !== language && !run.running) {
    setListed(language);
    setShown(TRANSLATIONS_SHOWN);
    setRun({ running: false, done: 0, total: 0, written: null, error: null });
  }
  const perLanguage = useMemo(() => design.languages.map((l) => ({ language: l, missing: l === language ? rows.length : missingTexts(design, l, t).length })), [design, language, rows, t]);
  if (!edit) return null;

  /** The assistant's draft of every text left, in turns; each is put in its field as if typed, and waits for Save */
  const translateAll = async () => {
    if (!help || run.running) return;
    // The fields write in the language chosen now, whatever is chosen while this runs
    const set = edit.set;
    // What was already typed stays as typed
    const todo = rows.filter((r) => !(store?.get(editKey(r.target, r.part, language))?.text ?? "").trim());
    stop.current = false;
    let done = 0;
    let written = 0;
    let error: unknown = null;
    setRun({ running: true, done, total: todo.length, written: null, error: null });
    for (const batch of translationBatches(todo)) {
      if (stop.current) break;
      try {
        const answer = await help.ask({ task: "translateTexts", language: help.language, from: batch[0].from, to: language, texts: batch.map((r) => ({ id: r.key, text: r.source })) });
        if (answer.task === "translateTexts") {
          for (const r of batch) {
            const text = answer.translations[r.key];
            if (text) {
              set(r.target, r.part, text, r.texts[language] ?? "", r.anchor);
              written += 1;
            }
          }
        }
      } catch (err) {
        error = err;
        break;
      }
      done += batch.length;
      setRun({ running: true, done, total: todo.length, written: null, error: null });
    }
    setRun({ running: false, done, total: todo.length, written, error });
  };

  return (
    <Stack spacing={2.5} data-focus-home>
      <PanelTitle kind={t("survey.designer.survey")} label={t("survey.translations.title")} />
      <Group title={t("survey.translations.languages")}>
        <Typography variant="body2" color="text.secondary">
          {t("survey.translations.intro", { first: names(design.languages[0]) })}
        </Typography>
        <Box>
          {perLanguage.map((l) => (
            <Box key={l.language} sx={{ display: "flex", alignItems: "center", gap: 1.5, py: 0.5, borderTop: 1, borderColor: "divider", flexWrap: "wrap" }}>
              <Typography sx={{ flex: "1 1 140px", fontWeight: l.language === language ? 600 : 400 }} lang={l.language}>
                {names(l.language)}
              </Typography>
              <Typography variant="body2" color={l.missing > 0 ? "warning.dark" : "text.secondary"} sx={{ flex: "1 1 140px" }}>
                {l.missing > 0 ? t("survey.translations.missing", { count: l.missing }) : t("survey.translations.complete")}
              </Typography>
              <Box sx={{ flex: "0 0 auto", minWidth: 150, textAlign: "right" }}>
                {l.language === language ? (
                  <Chip size="small" color="primary" variant="outlined" label={t("survey.translations.current")} />
                ) : (
                  <Button size="small" disabled={run.running} onClick={() => onLanguage(l.language)}>
                    {t("survey.translations.choose")}
                  </Button>
                )}
              </Box>
            </Box>
          ))}
        </Box>
        <Box>
          <Button size="small" variant="outlined" startIcon={<Translate />} disabled={run.running} onClick={addLanguage}>
            {t("survey.edit.addLanguage")}
          </Button>
        </Box>
      </Group>
      <Group title={rows.length > 0 ? t("survey.translations.left", { language: names(language), count: rows.length }) : t("survey.translations.none", { language: names(language) })}>
        {rows.length > 0 && (
          <>
            {ai === "on" ? (
              <Box>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                  {t("survey.translations.autoHelp")}
                </Typography>
                <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
                  <Button variant="contained" startIcon={run.running ? <CircularProgress size={16} color="inherit" /> : <AutoAwesome />} disabled={run.running || edit.busy} onClick={() => void translateAll()}>
                    {t("survey.translations.auto")}
                  </Button>
                  {run.running && (
                    <>
                      <Typography variant="body2" role="status">
                        {t("survey.translations.running", { done: run.done, total: run.total })}
                      </Typography>
                      <Button size="small" onClick={() => (stop.current = true)}>
                        {t("survey.translations.stop")}
                      </Button>
                    </>
                  )}
                </Stack>
              </Box>
            ) : (
              <Alert severity="info">{t(ai === "off" ? "ai.switchedOff" : "ai.unavailable")} {t("survey.translations.autoNeeds")}</Alert>
            )}
            {!run.running && run.written !== null && (
              <Alert severity={run.written > 0 ? "success" : "info"} role="status" onClose={() => setRun((r) => ({ ...r, written: null }))}>
                {run.written > 0 ? t("survey.translations.written", { count: run.written }) : t("survey.translations.writtenNone")}
              </Alert>
            )}
            {run.error !== null && <ErrorAlert error={run.error} />}
            <Stack spacing={1.5} lang={language} sx={{ pt: 1 }}>
              {rows.slice(0, shown).map((r) => (
                <Words key={r.key} target={r.target} part={r.part} value={r.texts} label={r.what} multiline={r.part !== "label" || r.source.length > 70} anchor={r.anchor} source={{ languageName: names(r.from), text: r.source }}>
                  {null}
                </Words>
              ))}
            </Stack>
            {rows.length > shown && (
              <Box>
                <Button size="small" onClick={() => setShown((n) => n + TRANSLATIONS_SHOWN * 2)}>
                  {t("survey.translations.more", { count: rows.length - shown })}
                </Button>
              </Box>
            )}
          </>
        )}
      </Group>
      <Group title={t("survey.translations.spreadsheet")}>
        <Typography variant="body2" color="text.secondary">
          {t("survey.translations.spreadsheetHelp")}
        </Typography>
        {spreadsheet}
      </Group>
    </Stack>
  );
}

/**
 * The designer, on a page of its own over the dashboard (which is put out of reach meanwhile): the outline on the
 * left, the settings of what is chosen on the right, the languages and the preview above, what is saved below.
 */
function Designer({ w, revision, discards, openNode, openReview, startReview: startReviewAsked = false, onLanguage, addLanguage, intro, bar, ai, spreadsheet }: {
  w: Words;
  /** The survey's revision: the AI review says when it reviewed another */
  revision: string | null;
  /** Changed by each Discard: the panel shown is made again */
  discards: number;
  /** An attribute or entity to choose, from the preview (a new one each time it is asked) */
  openNode: { id: number; at: number } | null;
  /** The Review panel asked for: chosen whenever this counts up (from 0: never) */
  openReview: number;
  /** Opened to review at once (the survey card's "Review the survey", a project never reviewed) */
  startReview?: boolean;
  onLanguage: (language: string) => void;
  addLanguage: () => void;
  ai: AiState;
  /** The texts as a spreadsheet, down and up: shown with the translations */
  spreadsheet: ReactNode;
  /** How changing the survey works, and the texts' spreadsheet: shown with the survey's own settings */
  intro: ReactNode;
  /** What is saved and what is not, with Save and Done */
  bar: ReactNode;
}) {
  const { design, language, t } = w;
  const { language: uiLanguage } = useApp();
  const names = useMemo(() => languageNames(uiLanguage), [uiLanguage]);
  // What is left to translate into the language chosen, as the Translations panel lists it
  const toTranslate = useMemo(() => missingTexts(design, language, t), [design, language, t]);
  const missing = toTranslate.length;
  // The AI review: kept here, so that it stays while the coordinator looks at what a finding is about
  const help = useContext(HelpContext);
  const edit = useContext(EditContext);
  // "?review=start" (New project › Import a survey, From Collect Earth Online): the Review panel open, a review started
  const [startReview] = useState(() => startReviewAsked || new URLSearchParams(window.location.search).get("review") === "start");
  const review = useSurveyReview(help, design, language, startReview);
  const [selected, setSelected] = useState<Selected>(startReview ? { kind: "review" } : { kind: "survey" });
  // On a narrow screen, one at a time: the outline, then the settings of what was chosen in it
  const narrow = useMediaQuery((theme: Theme) => theme.breakpoints.down("md"));
  const [showPanel, setShowPanel] = useState(startReview);
  const panelRef = useRef<HTMLDivElement>(null);
  const select = useCallback((to: Selected) => {
    setSelected(to);
    setShowPanel(true);
    panelRef.current?.scrollTo({ top: 0 });
  }, []);

  // Asked from a notice that a review ended ("Open the review"): the Review panel chosen
  useEffect(() => {
    if (openReview > 0) select({ kind: "review" });
  }, [openReview, select]);

  // Asked from the preview: that attribute or entity chosen, its panel shown (and the keyboard on its label)
  useEffect(() => {
    if (!openNode) return;
    const found = findNode(design, openNode.id);
    if (!found) return;
    select({ kind: "node", id: openNode.id });
    window.setTimeout(() => focusLabel(found.item.name), 50);
    // design read when asked only: a later change of the survey does not choose it again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openNode, select]);

  // The dashboard under the designer is out of reach of the keyboard and of screen readers, and does not scroll
  useEffect(() => {
    const root = document.getElementById("root");
    root?.setAttribute("inert", "");
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      root?.removeAttribute("inert");
      document.body.style.overflow = overflow;
    };
  }, []);

  // What was just added (a tab, an attribute, an entity, a code list, a copy) is chosen, its label ready to be typed
  const keys = useMemo(() => outlineKeys(design), [design]);
  const known = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    const before = known.current;
    known.current = new Set(keys);
    if (!before) return;
    const added = keys.filter((k) => !before.has(k));
    // An entity comes with its key column, an attribute sometimes with its code list: the first of them in the form
    const first = added.find((k) => k.startsWith("n")) ?? added.find((k) => k.startsWith("p")) ?? added[0];
    if (first === undefined || added.length > 3) return;
    if (first.startsWith("n")) {
      const id = Number(first.slice(1));
      select({ kind: "node", id });
      const found = findNode(design, id);
      if (found) focusLabel(found.item.name);
    } else if (first.startsWith("p")) select({ kind: "page", name: first.slice(1) });
    else select({ kind: "list", name: first.slice(1) });
  }, [keys, design, select]);

  // What was chosen and is no longer there (deleted, here or by someone else): the tab it was on, else the survey
  const found = selected.kind === "node" ? findNode(design, selected.id) : null;
  const lastTab = useRef<string | null>(null);
  if (found) lastTab.current = found.page ?? (found.table ? (design.pages.find((p) => p.items.includes(found.table))?.name ?? null) : null);
  const there =
    selected.kind === "survey" ||
    selected.kind === "translations" ||
    selected.kind === "review" ||
    (selected.kind === "page" && design.pageOrder.includes(selected.name)) ||
    (selected.kind === "list" && design.lists.some((l) => l.name === selected.name)) ||
    found !== null;
  if (!there) setSelected(selected.kind === "node" && lastTab.current !== null && design.pageOrder.includes(lastTab.current) ? { kind: "page", name: lastTab.current } : { kind: "survey" });

  return createPortal(
    <Box
      component="section"
      aria-labelledby="survey-designer-title"
      sx={{ position: "fixed", inset: 0, zIndex: (theme: Theme) => theme.zIndex.appBar + 50, bgcolor: "background.default", display: "flex", flexDirection: "column" }}
    >
      <Paper square elevation={1} component="header" sx={{ px: { xs: 1.5, sm: 3 }, py: 1, display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 2, rowGap: 1, zIndex: 1 }}>
        <Box sx={{ flex: "1 1 220px", minWidth: 0 }}>
          <Typography variant="overline" component="h1" id="survey-designer-title" sx={{ lineHeight: 1.4, color: "text.secondary", display: "block" }}>
            {t("survey.designer.title")}
          </Typography>
          <Typography sx={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} lang={language}>
            {textIn(design.title, language, design.languages) || t("survey.noLabel")}
          </Typography>
        </Box>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 1, rowGap: 0.5 }}>
          <Tooltip title={missing > 0 ? t("survey.untranslated", { count: missing }) : t("survey.allTranslated")}>
            <ToggleButtonGroup exclusive size="small" value={language} onChange={(_, v: string | null) => v && onLanguage(v)} aria-label={t("survey.language")} sx={{ flexWrap: "wrap" }}>
              {design.languages.map((l) => (
                <ToggleButton key={l} value={l} lang={l} sx={{ py: 0.25 }}>
                  {names(l)}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </Tooltip>
          <Button size="small" startIcon={<Translate />} onClick={addLanguage}>
            {t("survey.edit.addLanguage")}
          </Button>
        </Box>
      </Paper>
      <Box sx={{ flex: 1, minHeight: 0, display: "flex" }}>
        {(!narrow || !showPanel) && (
          <Box sx={{ width: { xs: "100%", md: 360 }, flex: "none", overflowY: "auto", borderRight: { md: 1 }, borderColor: { md: "divider" }, bgcolor: "background.paper" }}>
            <Outline w={w} selected={selected} onSelect={select} missing={missing} review={ai === "unavailable" ? null : review.open} />
          </Box>
        )}
        {(!narrow || showPanel) && (
          <Box ref={panelRef} sx={{ flex: 1, minWidth: 0, overflowY: "auto", p: { xs: 1.5, sm: 3 } }}>
            <Box sx={{ maxWidth: 860, mx: "auto" }}>
              {narrow && (
                <Button size="small" startIcon={<ArrowBack />} onClick={() => setShowPanel(false)} sx={{ mb: 1 }}>
                  {t("survey.designer.outline")}
                </Button>
              )}
              {/* What is left to translate in the language chosen (nothing said once everything is) */}
              <Typography variant="body2" color="text.secondary" role="status" sx={{ mb: missing > 0 && selected.kind !== "translations" ? 2 : 0 }}>
                {missing > 0 && selected.kind !== "translations" && (
                  <>
                    {t("survey.untranslated", { count: missing })}{" "}
                    <Button size="small" startIcon={<Translate />} onClick={() => select({ kind: "translations" })} sx={{ verticalAlign: "baseline" }}>
                      {t("survey.translations.title")}
                    </Button>
                  </>
                )}
              </Typography>
              <DesignerPanel
                key={discards}
                w={w}
                selected={selected}
                onSelect={select}
                intro={intro}
                translations={<TranslationsPanel w={w} rows={toTranslate} ai={ai} onLanguage={onLanguage} addLanguage={addLanguage} spreadsheet={spreadsheet} />}
                review={
                  <ReviewPanel
                    w={w}
                    state={review}
                    ai={ai}
                    revision={revision}
                    title={<PanelTitle kind={t("survey.designer.survey")} label={t("survey.review.title")} />}
                    Section={Group}
                    onSelect={select}
                    onApply={(ops) => (edit ? edit.submit(ops) : Promise.resolve({ saved: false }))}
                  />
                }
              />
            </Box>
          </Box>
        )}
      </Box>
      {bar}
    </Box>,
    document.body,
  );
}

/** "Someone else changed the survey": read it again, the texts typed staying */
function StaleAlert({ onReadAgain, change = false, dialog = false }: { onReadAgain: () => void; change?: boolean; dialog?: boolean }) {
  const t = useT();
  return (
    <Alert
      severity="warning"
      action={
        <Button color="inherit" size="small" onClick={onReadAgain}>
          {t("survey.edit.readAgain")}
        </Button>
      }
    >
      {t("survey.edit.stale")}
      {change && <Box>{t("survey.edit.staleChange")}</Box>}
      {dialog && <Box>{t("survey.edit.staleDialog")}</Box>}
    </Alert>
  );
}

/**
 * The bar under the survey while it is edited: the changes not saved, Discard (asked first), Preview, Close (asked
 * first when something is not saved) and Save, always in the same place, and how the last save went. It follows the
 * texts typed itself, so typing re-renders it and the field only.
 */
function ChangeBar({ drafts, design, added, saving, saved, undo, onUndo, onSave, onPreview, onDiscard, onSaveAndClose, onClose, children }: {
  /** Items typed in an add form but not added yet: Done would lose them too */
  drafts: number;
  design: SurveyDesign;
  added: readonly string[];
  saving: boolean;
  saved: boolean;
  /** The last change saved here, while it can be undone (or redone) */
  undo: Saved | null;
  onUndo: () => void;
  onSave: () => void;
  onPreview: () => void;
  /** The texts not saved dropped, the designer left open */
  onDiscard: () => void;
  onSaveAndClose: () => void;
  /** The designer closed, what is not saved dropped */
  onClose: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const store = useContext(PendingContext);
  const texts = useSyncExternalStore(store ? store.subscribe : noSubscribe, () => store?.all() ?? EMPTY);
  const count = useMemo(() => operationsOf(texts, added).length, [texts, added]);
  const tooLong = useMemo(() => changedTexts(texts).filter((p) => p.text.trim().length > MAX_TEXT).length, [texts]);
  const nameless = useMemo(() => namesEmptied(texts, design), [texts, design]);
  const [asking, setAsking] = useState(false);
  const [closing, setClosing] = useState(false);
  const waiting = count + drafts > 0;
  const canSave = !saving && count > 0 && tooLong === 0 && nameless === 0;
  return (
    // Under the designer, across its width: what waits for Save, and how the rest is saved
    <Paper
      square
      elevation={8}
      component="footer"
      sx={{ zIndex: 1, px: { xs: 1.5, sm: 3 }, py: { xs: 1, sm: 1.5 }, display: "flex", flexWrap: "wrap", alignItems: "center", gap: { xs: 1, sm: 1.5 }, maxHeight: "50vh", overflowY: "auto" }}
    >
      <Box sx={{ flex: { xs: "1 1 100%", lg: "1 1 0" }, minWidth: 0 }}>
      {/* On a phone one short line: what is not saved, then the buttons */}
      <Typography sx={{ display: "flex", alignItems: "center", gap: 1, typography: { xs: "body2", sm: "body1" }, fontWeight: count > 0 ? 600 : 400 }} role="status">
        {saving ? (
          <>
            <CircularProgress size={16} aria-hidden />
            {t("survey.edit.saving")}
          </>
        ) : count > 0 ? (
          t("survey.edit.pending", { count })
        ) : saved ? (
          <>
            <CheckCircleOutline color="success" fontSize="small" aria-hidden />
            <Box component="span" sx={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {undo ? t(undo.undone ? "survey.undo.undone" : "survey.undo.last", { what: undo.what }) : t("survey.edit.savedShort")}
            </Box>
          </>
        ) : (
          t("survey.edit.none")
        )}
      </Typography>
      <Typography variant="caption" color="text.secondary" sx={{ display: { xs: "none", sm: "block" } }}>
        {t("survey.designer.howSaved")}
      </Typography>
      </Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: 1.5, ml: "auto", "& > button": { flexGrow: { xs: 1, sm: 0 } } }}>
        {undo && (
          // Texts waiting for Save would be lost by bringing the survey back: saved or discarded first
          <Tooltip title={count > 0 ? t("survey.undo.textsFirst") : t(undo.undone ? "survey.undo.redoLabel" : "survey.undo.undoLabel", { what: undo.what })}>
            <span>
              <Button
                size="small"
                variant="outlined"
                startIcon={undo.undone ? <RedoIcon /> : <UndoIcon />}
                onClick={onUndo}
                disabled={saving || count > 0}
                aria-label={t(undo.undone ? "survey.undo.redoLabel" : "survey.undo.undoLabel", { what: undo.what })}
              >
                {t(undo.undone ? "survey.undo.redo" : "survey.undo.undo")}
              </Button>
            </span>
          </Tooltip>
        )}
        {waiting && (
          <Button color="error" onClick={() => setAsking(true)} disabled={saving}>
            {t("survey.edit.discard")}
          </Button>
        )}
        <Button size="large" variant="outlined" startIcon={<VisibilityOutlined />} onClick={onPreview}>
          {t("survey.preview.open")}
        </Button>
        <Button size="large" variant="outlined" startIcon={<Close />} onClick={() => (waiting ? setClosing(true) : onClose())} disabled={saving}>
          {t("survey.designer.close")}
        </Button>
        <Button size="large" variant="contained" startIcon={<Save />} onClick={onSave} disabled={!canSave}>
          {t("survey.edit.save")}
        </Button>
      </Box>
      {nameless > 0 && (
        <Typography variant="body2" color="error" sx={{ flexBasis: "100%" }}>
          {t("survey.edit.pageNameNeeded")}
        </Typography>
      )}
      {tooLong > 0 && (
        <Typography variant="body2" color="error" sx={{ flexBasis: "100%" }}>
          {t("survey.edit.tooLong", { count: tooLong, max: MAX_TEXT.toLocaleString() })}
        </Typography>
      )}
      {children}
      <Dialog open={asking} onClose={() => setAsking(false)} aria-labelledby="survey-discard-title" maxWidth="xs" fullWidth>
        <DialogTitle id="survey-discard-title">{t("survey.edit.discardTitle")}</DialogTitle>
        <DialogContent>
          <DialogContentText>{t("survey.edit.discardText", { count: count + drafts })}</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAsking(false)} autoFocus>{t("common.cancel")}</Button>
          <Button color="error" variant="contained" onClick={() => { setAsking(false); onDiscard(); }}>
            {t("survey.edit.discard")}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={closing} onClose={() => setClosing(false)} aria-labelledby="survey-close-title" maxWidth="sm" fullWidth>
        <DialogTitle id="survey-close-title">{t("server.leaveTitle")}</DialogTitle>
        <DialogContent>
          <DialogContentText>{t("survey.edit.leaveText")}</DialogContentText>
        </DialogContent>
        <DialogActions sx={{ flexWrap: "wrap", gap: 1 }}>
          <Button onClick={() => setClosing(false)} autoFocus>{t("server.leaveStay")}</Button>
          <Button color="error" onClick={() => { setClosing(false); onClose(); }}>
            {t("server.leaveGo")}
          </Button>
          {/* An item typed in an add form and not added cannot be saved from here: saving would lose it unsaid */}
          {canSave && drafts === 0 && (
            <Button variant="contained" onClick={() => { setClosing(false); onSaveAndClose(); }}>
              {t("survey.designer.saveClose")}
            </Button>
          )}
        </DialogActions>
      </Dialog>
    </Paper>
  );
}

const EMPTY: ReadonlyMap<string, PendingText> = new Map();

/**
 * A text of the survey: as it reads, or, while the words are changed, a field with it in the language chosen (the
 * survey's first language's under it when this is another)
 */
function Words({ target, part, value, label, multiline = false, anchor, keepOne = false, source, children }: {
  target: WordTarget;
  part: WordPart;
  /** The text in each language */
  value: Record<string, string>;
  label: string;
  multiline?: boolean;
  /** A rule's message: the rule (ruleAnchor), for the text to follow it */
  anchor?: string;
  /** A page's name: it keeps one in at least one language */
  keepOne?: boolean;
  /** The text it is translated from, shown under it, when that is not the survey's first language's (the Translations panel) */
  source?: { languageName: string; text: string };
  children: ReactNode;
}) {
  const edit = useContext(EditContext);
  const t = useT();
  const kept = usePendingText(edit ? editKey(target, part, edit.language) : null);
  if (!edit) return <>{children}</>;
  const current = value[edit.language] ?? "";
  const first = edit.language !== edit.firstLanguage ? (value[edit.firstLanguage] ?? "") : "";
  const text = kept ? kept.text : current;
  // Longer than the survey takes: said (not cut, a paste would lose its end without a word), and Save waits
  const tooLong = text.trim().length > MAX_TEXT;
  const nameless = keepOne && text.trim() === "" && Object.entries(value).every(([l, v]) => l === edit.language || v.trim() === "");
  return (
    <TextField
      size="small"
      fullWidth
      multiline={multiline}
      minRows={multiline ? 2 : undefined}
      label={label}
      value={text}
      onChange={(e) => edit.set(target, part, e.target.value, current, anchor)}
      error={tooLong || nameless}
      helperText={
        nameless
          ? t("survey.edit.pageNameNeeded")
          : tooLong
          ? t("survey.edit.textTooLong", { count: text.trim().length.toLocaleString(), max: MAX_TEXT.toLocaleString() })
          : first
            ? t("survey.edit.inFirst", { language: edit.firstLanguageName, text: first })
            : source
              ? t("survey.edit.inFirst", { language: source.languageName, text: source.text })
              : undefined
      }
      slotProps={{ htmlInput: { lang: edit.language }, formHelperText: { sx: { whiteSpace: "pre-line" } } }}
      sx={{ my: 0.5 }}
    />
  );
}

/** The survey's title, its languages and its pages (memo: typing re-renders the field, not the survey around it) */
const DesignView = memo(function DesignView({ w, onLanguage, addLanguage }: { w: Words; onLanguage: (language: string) => void; addLanguage?: () => void }) {
  const { design, language, t } = w;
  const { language: uiLanguage } = useApp();
  // What people read in the form and is not written in this language (as the designer's Translations lists it)
  const missing = useMemo(() => missingTexts(design, language).length, [design, language]);
  const names = useMemo(() => languageNames(uiLanguage), [uiLanguage]);
  const edit = useContext(EditContext);
  const assistant = useContext(HelpContext);
  const [addingPage, setAddingPage] = useState(false);
  const questions = design.pages.reduce((n, p) => n + questionCount(p), 0);
  const shown = shownPages(design, edit !== null);
  // The cards open, by name: each starts as it was first shown (the first, and while editing the empty ones, open)
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const unseen = shown.filter((p) => !(p.name in open));
  if (unseen.length > 0) setOpen({ ...Object.fromEntries(unseen.map((p) => [p.name, p === shown[0] || p.empty === true])), ...open });
  const cardsRef = useRef<HTMLDivElement>(null);
  const outlineId = useId();
  const openAll = (value: boolean) => setOpen((o) => ({ ...o, ...Object.fromEntries(shown.map((p) => [p.name, value])) }));
  /** A card of the outline clicked: opened, scrolled to, and the keyboard on its name */
  const goTo = (name: string) => {
    setOpen((o) => ({ ...o, [name]: true }));
    const card = cardsRef.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(name)}"]`);
    card?.scrollIntoView({ behavior: "smooth", block: "start" });
    card?.querySelector<HTMLElement>("button[aria-expanded]")?.focus({ preventScroll: true });
  };

  return (
    <Stack spacing={2}>
      <Box>
        <Words target={{ kind: "title" }} part="label" value={design.title} label={t("survey.edit.title")}>
          <Typography sx={{ fontWeight: 600 }}>{textIn(design.title, language, design.languages) || t("survey.noLabel")}</Typography>
        </Words>
        <Typography color="text.secondary">{t("survey.counts", { pages: design.pages.length, questions, lists: design.lists.length })}</Typography>
      </Box>
      {(design.languages.length > 1 || addLanguage) && (
        <Box>
          <Typography variant="body2" id="survey-language" sx={{ mb: 0.5 }}>
            {t("survey.language")}
          </Typography>
          <ToggleButtonGroup
            exclusive
            size="small"
            value={language}
            onChange={(_, v: string | null) => v && onLanguage(v)}
            aria-labelledby="survey-language"
            sx={{ flexWrap: "wrap" }}
          >
            {design.languages.map((l) => (
              <ToggleButton key={l} value={l} lang={l}>
                {names(l)}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          {addLanguage && (
            <Button size="small" startIcon={<Translate />} onClick={addLanguage} sx={{ ml: 1, verticalAlign: "top" }}>
              {t("survey.edit.addLanguage")}
            </Button>
          )}
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }} role="status">
            {missing > 0 ? t("survey.untranslated", { count: missing }) : t("survey.allTranslated")}
          </Typography>
        </Box>
      )}
      {shown.length > 1 && (
        <Stack component="nav" aria-labelledby={outlineId} direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
          <Typography variant="body2" color="text.secondary" id={outlineId} sx={{ mr: 0.5 }}>
            {t("survey.outline.label")}
          </Typography>
          {shown.map((p) => {
            const name = textIn(p.label, language, design.languages) || t("survey.noLabel");
            const count = questionCount(p);
            return (
              // A question dragged onto a card's name here goes last on that card
              <DropBox component="span" key={p.name} dropKey={`p${p.name}`} to={{ place: { kind: "card", page: p.name }, order: p.items.map((i) => i.id) }}
                sx={{ display: "inline-flex", maxWidth: "100%", borderRadius: 4 }}>
                <Chip size="small" variant={open[p.name] ? "filled" : "outlined"} onClick={() => goTo(p.name)} sx={{ maxWidth: "100%" }}
                  aria-label={t("survey.outline.go", { card: name, count })}
                  label={<><span lang={language}>{name}</span> <Box component="span" sx={{ color: "text.secondary" }}>{count}</Box></>} />
              </DropBox>
            );
          })}
          <Button size="small" onClick={() => openAll(true)}>{t("survey.outline.openAll")}</Button>
          <Button size="small" onClick={() => openAll(false)}>{t("survey.outline.closeAll")}</Button>
        </Stack>
      )}
      <Stack spacing={1.5} lang={language} ref={cardsRef}>
        {shown.map((page) => (
          <PageView key={page.name} w={w} page={page} open={open[page.name] ?? false}
            onToggle={() => setOpen((o) => ({ ...o, [page.name]: !o[page.name] }))} order={shown.map((p) => p.name)} />
        ))}
      </Stack>
      {edit && (
        <Box>
          <Button startIcon={<Add />} onClick={() => setAddingPage(true)} disabled={edit.busy}>
            {t("survey.edit.addPage")}
          </Button>
          {assistant && (
            <Button startIcon={<AutoAwesome />} onClick={() => edit.describeSection(null, true)} disabled={edit.busy}>
              {t("survey.write.describeCard")}
            </Button>
          )}
          {addingPage && (
            <NameDialog
              title={t("survey.edit.addPage")}
              label={t("survey.edit.page")}
              onClose={() => setAddingPage(false)}
              onDone={(text) => edit.submit([{ op: "addPage", label: { [language]: text } }])}
            />
          )}
        </Box>
      )}
    </Stack>
  );
});

/** How many questions a page has, a table's columns each counted */
const questionCount = (page: DesignPage): number => page.items.reduce((m, i) => m + (i.kind === "table" ? i.columns.length : 1), 0);

/** The pages shown: those with questions, and while the survey is edited the empty ones too, in the form's order */
function shownPages(design: SurveyDesign, editing: boolean): Array<DesignPage & { empty?: boolean; deletable?: boolean }> {
  if (!editing) return design.pages;
  return design.pageOrder
    .map((name) => {
      const empty = design.emptyPages.find((p) => p.name === name);
      return design.pages.find((p) => p.name === name) ?? (empty ? { ...empty, items: [], empty: true } : undefined);
    })
    .filter((p): p is DesignPage & { empty?: boolean; deletable?: boolean } => p !== undefined);
}

/** What the form fills itself, the hidden fields and the lists: folded cards under the survey */
const DesignCards = memo(function DesignCards({ w }: { w: Words }) {
  const { design, language, t } = w;
  const edit = useContext(EditContext);
  const [addingList, setAddingList] = useState(false);
  return (
    <>
      {design.fromPlotFile.length > 0 && (
        <FoldingCard keepFolded lazy title={t("survey.fromPlotFile.title")} summary={t("survey.fromPlotFile.summary", { count: design.fromPlotFile.length })}>
          <Explain variant="body2" sx={{ mb: 2 }} text={t("survey.fromPlotFile.explain")} />
          <QuestionList w={w} questions={design.fromPlotFile} />
        </FoldingCard>
      )}
      {design.calculated.length > 0 && (
        <FoldingCard
          keepFolded
          lazy
          title={t("survey.calculated.title")}
          summary={t("survey.calculated.summary", { count: design.calculated.length, formulas: design.counts.formulas })}
        >
          <Explain variant="body2" sx={{ mb: 2 }} text={t("survey.calculated.explain")} />
          <QuestionList w={w} questions={design.calculated} />
        </FoldingCard>
      )}
      <FoldingCard keepFolded lazy title={t("survey.hidden.title")} summary={t("survey.hidden.summary", { count: design.hidden.length })}>
        <Explain variant="body2" sx={{ mb: 2 }} text={t("survey.hidden.explain")} />
        <QuestionList w={w} questions={design.hidden} />
      </FoldingCard>
      <FoldingCard keepFolded lazy anchor="survey-lists" title={t("survey.lists.title")} summary={t("survey.lists.summary", { count: design.lists.length })}>
        <Explain variant="body2" sx={{ mb: 2 }} text={t("survey.lists.explain")} />
        {edit && (
          <Box sx={{ mb: 2 }}>
            <Button startIcon={<Add />} variant="outlined" disabled={edit.busy} onClick={() => setAddingList(true)}>
              {t("survey.list.add")}
            </Button>
            {addingList && <AddListDialog w={w} onClose={() => setAddingList(false)} onAdd={(op) => edit.submit([op])} />}
          </Box>
        )}
        <Stack spacing={2} lang={language} data-focus-home>
          {design.lists.map((l) => (
            <ListView key={l.name} w={w} list={l} />
          ))}
        </Stack>
      </FoldingCard>
    </>
  );
});

/**
 * What Collect or Collect Earth would refuse in the survey (the server's survey check): for a project file made in
 * Collect's designer, which the people collecting would then fail to open
 */
function Problems({ w, problems, title }: { w: Words; problems: SurveyProblem[]; title?: string }) {
  const { t } = w;
  return (
    <Alert severity="warning" role="alert">
      <Typography sx={{ fontWeight: 600 }}>{title ?? t("survey.problems.title")}</Typography>
      {!title && <Typography variant="body2" sx={{ mb: 1 }}>{t("survey.problems.explain")}</Typography>}
      <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
        {problems.map((p, i) => {
          const name = p.node?.split("/").pop() ?? "";
          const question = w.questions.get(name);
          const label = (question && textIn(question.label, w.language, w.design.languages)) || name;
          return (
            <Typography component="li" variant="body2" key={i} sx={{ overflowWrap: "anywhere" }}>
              {p.node && p.node !== "plot" && <>{t("survey.problems.where", { question: label, name })} </>}
              {checkWords(t, p.code, p.values)}
              {p.expression && (
                <Box component="code" sx={{ display: "block", fontSize: "0.8125rem", color: "text.secondary" }}>
                  {p.expression}
                </Box>
              )}
              {p.beyondCollect && (
                <Typography component="span" variant="caption" sx={{ display: "block" }}>
                  {t("survey.problems.beyondCollect")}
                </Typography>
              )}
            </Typography>
          );
        })}
      </Box>
    </Alert>
  );
}

/** A page of the form, folding under its name (open or not as the survey's outline says) */
function PageView({ w, page, open, onToggle, order }: {
  w: Words;
  page: DesignPage & { empty?: boolean; deletable?: boolean };
  open: boolean;
  onToggle: () => void;
  order: string[];
}) {
  const edit = useContext(EditContext);
  const assistant = useContext(HelpContext);
  // Its questions are made once it is first opened: a long survey shows, and changes language, sooner
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  const id = useId();
  const label = textIn(page.label, w.language, w.design.languages) || w.t("survey.noLabel");
  return (
    // A question or table dropped on the card but on none of its own (its name, its end) goes last
    <DropBox dropKey={`p${page.name}`} to={{ place: { kind: "card", page: page.name }, order: page.items.map((i) => i.id) }}
      sx={{ border: 1, borderColor: "divider", borderRadius: 1, scrollMarginTop: 72 }} data-focus-home data-card={page.name}>
      {/* The heading holds the button (not the other way round): a heading inside a button is no heading to a screen reader */}
      <Typography variant="h3" sx={{ m: 0 }}>
        <ButtonBase
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={`${id}-page`}
          sx={{ width: "100%", justifyContent: "flex-start", textAlign: "left", px: 2, py: 1.5, gap: 2, borderRadius: 1, font: "inherit" }}
        >
          <Box component="span" sx={{ flex: 1, minWidth: 0 }}>
            {label}
          </Box>
          <ExpandMore aria-hidden sx={{ transition: "transform 150ms", transform: open ? "rotate(180deg)" : "none", color: "action.active" }} />
        </ButtonBase>
      </Typography>
      <Collapse in={open} id={`${id}-page`}>
        {(open || opened) && (
        <Stack spacing={2} sx={{ px: 2, pb: 2 }}>
          <Words target={{ kind: "page", name: page.name }} part="label" value={page.label} label={w.t("survey.edit.page")} keepOne>
            {null}
          </Words>
          {edit && (
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
              <Button size="small" variant="outlined" startIcon={<Add />} disabled={edit.busy} onClick={() => edit.addQuestion({ page: page.name })}>
                {w.t("survey.edit.addQuestion")}
              </Button>
              <Button size="small" variant="outlined" startIcon={<Add />} disabled={edit.busy} onClick={() => edit.addTable(page.name)}>
                {w.t("survey.table.add")}
              </Button>
              {assistant && (
                <Button size="small" variant="outlined" startIcon={<AutoAwesome />} disabled={edit.busy} onClick={() => edit.describeSection(page.name)}>
                  {w.t("survey.write.section")}
                </Button>
              )}
              <MoveButtons
                label={label}
                up={pageMoveTarget(order, page.name, -1)}
                down={pageMoveTarget(order, page.name, 1)}
                onMove={(to) => edit.change([{ op: "movePage", name: page.name, ...(to.before !== undefined ? { before: to.before as string } : {}) }])}
              />
              {page.empty && page.deletable && (
                <Button size="small" color="error" startIcon={<DeleteOutline />} disabled={edit.busy} onClick={() => edit.change([{ op: "deletePage", name: page.name }], label)}>
                  {w.t("survey.edit.deletePage")}
                </Button>
              )}
            </Stack>
          )}
          {page.empty && <Typography color="text.secondary">{w.t("survey.edit.emptyPage")}</Typography>}
          {page.items.map((item) =>
            item.kind === "table" ? (
              <TableView key={item.name} w={w} table={item} siblings={page.items} page={page.name} />
            ) : (
              <QuestionView key={item.name} w={w} q={item} siblings={page.items} page={page.name} />
            ),
          )}
        </Stack>
        )}
      </Collapse>
    </DropBox>
  );
}

function QuestionList({ w, questions }: { w: Words; questions: DesignQuestion[] }) {
  return (
    <Stack spacing={2} lang={w.language}>
      {questions.map((q) => (
        <QuestionView key={q.name} w={w} q={q} />
      ))}
    </Stack>
  );
}

/** A line under a question: what decides when it is shown, required, its rules */
function Detail({ children, tone }: { children: ReactNode; tone?: "warning" }) {
  return (
    // A div: while editing it holds a text field, which a <p> cannot
    <Typography component="div" variant="body2" color={tone === "warning" ? "warning.main" : "text.secondary"} sx={{ overflowWrap: "anywhere" }}>
      {children}
    </Typography>
  );
}

function QuestionView({ w, q, inTable, table, siblings, page, panel = false, onList }: {
  w: Words;
  q: DesignQuestion;
  inTable?: boolean;
  /** In the designer's settings panel: its parts in groups, its tools in words */
  panel?: boolean;
  /** Opens its code list in the designer */
  onList?: (name: string) => void;
  /** The table it is a column of */
  table?: DesignTable;
  /** The items of its page or table, for moving it among them; none for the lists of hidden fields */
  siblings?: readonly DesignItem[];
  page?: string;
}) {
  const { t } = w;
  const help = textIn(q.help, w.language, w.design.languages);
  const required = requiredWords(w, q);
  const list = q.list ? w.lists.get(q.list) : undefined;
  const edit = useContext(EditContext);
  // While editing, the Required choice of the tools says it already
  const requiredBox = edit !== null && siblings !== undefined && canRequire(q);
  const kinds = edit && siblings ? ruleKinds(q, table ?? null, w.lists) : [];
  /** The rule dialog: a new rule, or the rule changed (found again by what it is when it is applied) */
  const [ruleOpen, setRuleOpen] = useState<{ index: number | null; anchor?: string } | null>(null);
  const [translating, setTranslating] = useState<{ index: number; anchor: string } | null>(null);
  const [editingFormulas, setEditingFormulas] = useState(false);
  /** The assistant writing its cases from words (stage 4 of docs/plans/2026-12-11-…) */
  const [assisting, setAssisting] = useState(false);
  // Outside the designer (the survey as it reads): who uses a calculated value, from the survey itself
  const allUsers = useMemo(() => (q.formulas && !edit ? questionUsers(w.design) : new Map<string, string[]>()), [q.formulas, edit, w.design]);
  /** The dialog changing its name, or its type and code list */
  const [retyping, setRetyping] = useState<"name" | "type" | null>(null);
  const assistant = useContext(HelpContext);
  const typedHelp = usePendingText(edit && panel && assistant ? editKey({ kind: "node", id: q.id }, "help", edit.language) : null);
  const candidates = useMemo(() => (ruleOpen ? conditionQuestions(w.design, table ?? null, null) : []), [ruleOpen, w.design, table]);
  const label = textIn(q.label, w.language, w.design.languages) || q.name;
  const TypeIcon = TYPE_ICONS[q.type];
  const place = siblings ? placeOf(page, table) : null;
  const labelPart = (
    <>
        <Words target={{ kind: "node", id: q.id }} part="label" value={q.label} label={t("survey.edit.label")} multiline>
          <Typography sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{label}</Typography>
        </Words>
    </>
  );
  const chipsPart = (
    <>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", my: 0.5 }}>
          <Chip size="small" icon={<TypeIcon />} label={t(TYPE_KEYS[q.type])} />
          {required && q.required === "always" && !requiredBox && <Chip size="small" color="primary" variant="outlined" icon={<EmergencyOutlined />} label={required} />}
          {/* A table's key column gives its rows: in the survey as it reads, said on the table already */}
          {q.key && !inTable && <Chip size="small" variant="outlined" icon={<KeyOutlined />} label={t("survey.key")} />}
          {/* The key of rows the person collecting adds: numbered by Collect (never asked), or typed */}
          {q.rowNumber && <Chip size="small" color="primary" variant="outlined" icon={<KeyOutlined />} label={t("survey.key.numbered")} />}
          {q.key && inTable && !q.rowNumber && table && (panel || table.rowsList === null) && table.layout !== "group" && <Chip size="small" variant="outlined" icon={<KeyOutlined />} label={t("survey.key.row")} />}
          {(q.hidden || q.rowNumber) && <Chip size="small" variant="outlined" icon={<VisibilityOffOutlined />} label={t("survey.notShown")} />}
          {q.formulas && <Chip size="small" variant="outlined" icon={<CalculateOutlined />} label={t("survey.isCalculated")} />}
          {q.layout && (
            <Chip size="small" variant="outlined" icon={q.layout === "buttons" ? <SmartButtonOutlined /> : <ArrowDropDownCircleOutlined />}
              label={t(q.layout === "buttons" ? "survey.layout.buttons" : "survey.layout.dropdown")} />
          )}
          {q.notExported && <Chip size="small" variant="outlined" icon={<FileDownloadOffOutlined />} label={t("survey.notExported")} />}
        </Stack>
    </>
  );
  const helpPart = (
    <>
        <Words target={{ kind: "node", id: q.id }} part="help" value={q.help} label={t("survey.edit.help")} multiline>
          {help && (
            <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: "pre-line", overflowWrap: "anywhere", mb: 0.5 }}>
              {help}
            </Typography>
          )}
        </Words>
        {/* The assistant's draft goes in the field as if typed: an existing one is replaced only on "Rewrite" */}
        {panel && edit && siblings && !q.fixed && !q.formulas && (
          <WriteDescription w={w} question={q.id} written={(typedHelp?.text ?? q.help[edit.language] ?? "").trim() !== ""}
            onText={(text) => edit.set({ kind: "node", id: q.id }, "help", text, q.help[edit.language] ?? "")} />
        )}
    </>
  );
  const relevancePart = (
    <>
        {q.shownWhen && q.shownWhen.kind !== "never" && <Detail>{t("survey.shownWhen", { condition: conditionWords(w, q.shownWhen) })}</Detail>}
        {q.shownWhen?.kind === "advanced" && <ExplainButton w={w} question={q.id} which="shownWhen" />}
    </>
  );
  const requiredPart = (
    <>
        {required && q.required !== "always" && <Detail>{required}</Detail>}
        {typeof q.required === "object" && q.required.when.kind === "advanced" && <ExplainButton w={w} question={q.id} which="required" />}
    </>
  );
  const sublistPart = (
    <>
        {q.parentQuestion && <Detail>{t("survey.subList", { question: textIn(w.questions.get(q.parentQuestion)?.label ?? {}, w.language, w.design.languages) || q.parentQuestion })}</Detail>}
    </>
  );
  const answersPart = (
    <>
        {list && !q.formulas && <Detail>{t("survey.answers", { items: answersText(w, list.items) })}</Detail>}
    </>
  );
  const rulesPart = (
    <>
        {q.rules.map((r, i) => (
          <Box key={i}>
            <Detail tone={r.flag === "warning" ? "warning" : undefined}>
              {ruleWords(w, r, q)}
              {edit && siblings && kinds.length + q.rules.length > 0 && (
                <Box component="span" sx={panel ? { display: "flex", flexWrap: "wrap", gap: 1, my: 0.75 } : undefined}>
                  {builderRule(r) && kinds.length > 0 && (
                    <ToolButton title={t("survey.logic.editRule")} label={`${t("survey.logic.editRule")}: ${ruleWords(w, r, q)}`} disabled={edit.busy} onClick={() => setRuleOpen({ index: i, anchor: ruleAnchor(r) })}>
                      <EditOutlined fontSize="small" />
                    </ToolButton>
                  )}
                  {assistant && w.design.languages.length > 1 && Object.values(r.message).some((m) => m) && (
                    <ToolButton title={t("survey.help.translate")} label={`${t("survey.help.translate")}: ${ruleWords(w, r, q)}`} disabled={edit.busy} onClick={() => setTranslating({ index: i, anchor: ruleAnchor(r) })}>
                      <Translate fontSize="small" />
                    </ToolButton>
                  )}
                  <ToolButton title={t("survey.logic.deleteRule")} label={`${t("survey.logic.deleteRule")}: ${ruleWords(w, r, q)}`} color="error" disabled={edit.busy}
                    onClick={() => edit.change([{ op: "deleteRule", id: q.id, index: i }], t("survey.logic.ruleWhat", { rule: `“${ruleWords(w, r, q)}”` }))}>
                    <DeleteOutline fontSize="small" />
                  </ToolButton>
                </Box>
              )}
              <Words target={{ kind: "rule", node: q.id, index: i }} part="message" value={r.message} label={t("survey.edit.message")} multiline anchor={ruleAnchor(r)}>
                {textIn(r.message, w.language, w.design.languages) && ` — ${t("survey.rule.message", { message: textIn(r.message, w.language, w.design.languages) })}`}
              </Words>
            </Detail>
            {r.kind === "advanced" && <ExplainButton w={w} question={q.id} which="rule" index={i} />}
          </Box>
        ))}
        {edit && kinds.length > 0 && (
          <Box sx={{ my: 0.5 }}>
            <Button size="small" startIcon={<Add />} disabled={edit.busy} onClick={() => setRuleOpen({ index: null })}>
              {t("survey.logic.addRule")}
            </Button>
          </Box>
        )}
        {edit && translating !== null && q.rules[translating.index] && (
          <TranslateDialog
            w={w}
            message={q.rules[translating.index].message}
            onClose={() => setTranslating(null)}
            onApply={(texts) => {
              // The rule where it is now (someone else may have changed the rules meanwhile)
              const index = ruleIndexOf(q.rules, translating.anchor);
              if (index === null) return Promise.resolve({ saved: false, problem: <Alert severity="warning">{t("survey.logic.ruleGone")}</Alert> });
              const ops: SurveyOperation[] = Object.entries(texts).map(([language, text]) => ({ op: "setText", target: { kind: "rule", node: q.id, index }, part: "message", language, text }));
              return edit.submit(ops);
            }}
          />
        )}
        {edit && ruleOpen && (
          <RuleDialog
            w={w}
            q={q}
            rule={ruleOpen.index === null ? null : (q.rules[ruleOpen.index] ?? null)}
            kinds={kinds}
            candidates={candidates}
            onClose={() => setRuleOpen(null)}
            onApply={(rule) => {
              if (ruleOpen.anchor === undefined) return edit.submit([{ op: "addRule", id: q.id, rule }]);
              // The rule where it is now (someone else may have changed the rules meanwhile)
              const index = ruleIndexOf(q.rules, ruleOpen.anchor);
              if (index === null) return Promise.resolve({ saved: false, problem: <Alert severity="warning">{t("survey.logic.ruleGone")}</Alert> });
              return edit.submit([{ op: "setRule", id: q.id, index, rule }]);
            }}
          />
        )}
    </>
  );
  const formulasPart = (
    <>
        {/* Its formulas as cases in words, changed one by one while the survey is edited (CalculatedCases) */}
        {q.formulas && panel && <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>{t("survey.cases.explain")}</Typography>}
        {q.formulas && (
          <CalculatedCases
            w={w}
            q={q}
            table={table ?? null}
            editable={edit !== null && panel}
            busy={edit?.busy ?? false}
            usedBy={usersOfQuestion(edit?.users ?? allUsers, q)}
            onSave={(formulas) => (edit ? edit.submit([{ op: "setFormulas", id: q.id, formulas }]) : Promise.resolve({ saved: false }))}
            onChange={(formulas) => edit?.change([{ op: "setFormulas", id: q.id, formulas }])}
          />
        )}
        {q.uses.length > 0 && <Detail>{t("survey.uses", { names: q.uses.join(", ") })}</Detail>}
        {edit && q.formulas && (
          <Stack direction="row" spacing={1} useFlexGap sx={{ my: 0.5, flexWrap: "wrap" }}>
            {assistant && panel && (
              <Button size="small" startIcon={<AutoAwesome />} disabled={edit.busy} onClick={() => setAssisting(true)}>
                {t("survey.assist.button")}
              </Button>
            )}
            {/* What the cases cannot say: the formulas as Collect writes them */}
            <Button size="small" color="inherit" startIcon={<EditOutlined />} disabled={edit.busy} onClick={() => setEditingFormulas(true)}>
              {t("survey.formulas.edit")}
            </Button>
          </Stack>
        )}
        {edit && assisting && (
          <WriteCalculatedDialog w={w} question={q} table={table ?? null} onClose={() => setAssisting(false)} onApply={(ops) => edit.submit(ops)} />
        )}
        {edit && editingFormulas && (
          <FormulasDialog
            w={w}
            q={q}
            onClose={() => setEditingFormulas(false)}
            onApply={(formulas) => edit.submit([{ op: "setFormulas", id: q.id, formulas }])}
          />
        )}
    </>
  );
  // What fills an asked question in advance: its defaults, read as a calculated value's cases (the row's number is said by its chip)
  const defaultsPart = q.defaults && !q.rowNumber && (
    <Box>
      <Detail>{t("survey.defaults.explain")}</Detail>
      <Box component="ol" sx={{ m: 0, pl: 3 }}>
        {q.defaults.map((f, i) => (
          <Typography component="li" variant="body2" key={i} sx={{ overflowWrap: "anywhere" }}>
            {conditionText(w, f)} → <Box component="span" sx={{ fontWeight: 600 }}>{resultWords(w, q, resultOf(f))}</Box>
          </Typography>
        ))}
      </Box>
    </Box>
  );
  // Left off the form (ui:hide) or back on it; not what Collect Earth fills, nor one hidden by a condition that never holds
  const hidePart = edit && !q.fixed && !q.fromPlotFile && !q.rowNumber && (q.uiHide || !q.hidden) && (
    <Box>
      <FormControlLabel
        control={<Switch checked={q.uiHide === true} disabled={edit.busy || (!q.uiHide && !q.formulas && q.required !== "never")}
          onChange={(e) => edit.change([{ op: "setHidden", id: q.id, hidden: e.target.checked }])} />}
        label={t("survey.hide.switch")}
      />
      {!q.uiHide && !q.formulas && q.required !== "never" && <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>{t("survey.hide.required")}</Typography>}
    </Box>
  );
  const namePart = (
    <>
        <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>
          {t("survey.name", { name: q.name })}
        </Typography>
    </>
  );
  if (panel) {
    // The settings panel of the designer: the same parts in groups, each tool saying what it does
    return (
      <ToolWords.Provider value>
        <Stack spacing={2.5} data-question={q.name} data-focus-home>
          {siblings && <ItemTools w={w} item={q} siblings={siblings} page={page} table={table} part="actions" />}
          <Group title={t("survey.designer.group.text")} tips={["label", "description"]}>
            {labelPart}
            {helpPart}
          </Group>
          <Group title={t("survey.designer.group.answer")} tips={list ? ["type", "codeList", "name"] : ["type", "name"]}>
            {chipsPart}
            {q.key && list && table?.rowsList === list.name && (
              <Detail>
                {t("survey.key.ofList", {
                  entity: textIn(table.label, w.language, w.design.languages) || table.name,
                  list: textIn(list.label, w.language, w.design.languages) || list.name,
                  choice: t("survey.table.rowsOfList"),
                })}
              </Detail>
            )}
            {sublistPart}
            {answersPart}
            {defaultsPart}
            {namePart}
            {hidePart}
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
              {edit && canRetype(q) && (
                <Button size="small" variant="outlined" startIcon={<EditOutlined />} disabled={edit.busy} onClick={() => setRetyping("type")}>
                  {t(list ? "survey.retype.typeOrList" : "survey.retype.type")}
                </Button>
              )}
              {edit && canRename(q) && (
                <Button size="small" variant="outlined" startIcon={<EditOutlined />} disabled={edit.busy} onClick={() => setRetyping("name")}>
                  {t("survey.retype.name")}
                </Button>
              )}
              {list && onList && (
                <Button size="small" startIcon={<ListAltOutlined />} onClick={() => onList(list.name)}>
                  {t("survey.designer.openList")}
                </Button>
              )}
            </Stack>
            {edit && retyping === "name" && (
              <RenameDialog w={w} q={q} onClose={() => setRetyping(null)} onDone={(name) => edit.submit([{ op: "renameQuestion", id: q.id, name }])} />
            )}
            {edit && retyping === "type" && (
              <TypeDialog w={w} q={q} onClose={() => setRetyping(null)} onDone={(type, listName) => edit.submit([{ op: "setType", id: q.id, type, ...(listName !== undefined ? { list: listName } : {}) }])} />
            )}
          </Group>
          {/* Nothing to set on a key or another field Collect Earth fills: no empty group */}
          {((siblings && !q.fixed) || kinds.length > 0 || q.shownWhen || q.rules.length > 0 || (!q.fixed && q.required !== "never")) && (
            <Group title={t("survey.designer.group.logic")} tips={["relevant", "required", "check"]}>
              {siblings && <ItemTools w={w} item={q} siblings={siblings} page={page} table={table} part="logic" />}
              {siblings && canShow(q) && !q.shownWhen && <Detail>{t("survey.designer.relevantAlways")}</Detail>}
              {relevancePart}
              {requiredPart}
              {q.rules.length === 0 && kinds.length > 0 && <Detail>{t("survey.designer.noChecks")}</Detail>}
              {rulesPart}
            </Group>
          )}
          {q.formulas && (
            <Group title={t("survey.designer.group.advanced")} tips={["calculated"]}>
              {formulasPart}
            </Group>
          )}
          {q.fromPlotFile && (
            <Group title={t("survey.plotFile.group")}>
              <PlotFileColumn w={w} q={q} editable={edit !== null} busy={edit?.busy ?? false} onChange={(ops) => edit?.change(ops)} />
            </Group>
          )}
        </Stack>
      </ToolWords.Provider>
    );
  }
  return (
    <DropBox data-question={q.name} data-focus-home dropKey={`n${q.id}`} to={place && siblings ? { place, order: siblings.map((s) => s.id), on: q.id } : null}
      sx={{ pl: 1.5, borderLeft: 3, borderColor: q.hidden || q.formulas ? "divider" : "primary.light", contentVisibility: "auto", containIntrinsicSize: "auto 160px" }}>
      {labelPart}
      {siblings && <ItemTools w={w} item={q} siblings={siblings} page={page} table={table} />}
      {chipsPart}
      {helpPart}
      {relevancePart}
      {requiredPart}
      {sublistPart}
      {answersPart}
      {rulesPart}
      {formulasPart}
      {defaultsPart}
      {namePart}
    </DropBox>
  );
}

function TableView({ w: survey, table, siblings, page }: { w: Words; table: DesignTable; siblings: readonly DesignItem[]; page: string }) {
  const edit = useContext(EditContext);
  // A name the table's conditions use is its own column first, as the server reads them (another table may have one alike)
  const w = useMemo(() => tableWords(survey, table), [survey, table]);
  const { t } = w;
  const list = table.rowsList ? w.lists.get(table.rowsList) : undefined;
  const { kind, numbered } = tableRows(w, table);
  const help = textIn(table.help, w.language, w.design.languages);
  return (
    <DropBox dropKey={`n${table.id}`} to={{ place: { kind: "card", page }, order: siblings.map((s) => s.id), on: table.id }}
      sx={{ p: 1.5, border: 1, borderColor: "divider", borderRadius: 1, bgcolor: "action.hover" }}>
      <Words target={{ kind: "node", id: table.id }} part="label" value={table.label} label={t("survey.edit.label")} multiline>
        <Typography sx={{ fontWeight: 600 }}>{textIn(table.label, w.language, w.design.languages) || table.name}</Typography>
      </Words>
      <ItemTools w={w} item={table} siblings={siblings} page={page} />
      <Detail>{kind}</Detail>
      {numbered && <Detail>{numbered}</Detail>}
      {list && <Detail>{t("survey.answers", { items: answersText(w, list.items) })}</Detail>}
      <Words target={{ kind: "node", id: table.id }} part="help" value={table.help} label={t("survey.edit.help")} multiline>
        {help && <Detail>{help}</Detail>}
      </Words>
      {table.shownWhen && <Detail>{t("survey.shownWhen", { condition: conditionWords(w, table.shownWhen) })}</Detail>}
      {/* A column dropped here but on no other column goes last */}
      <DropBox dropKey={`t${table.id}`} to={{ place: { kind: "table", table: table.id }, order: table.columns.map((c) => c.id) }} sx={{ mt: 1.5 }}>
        <Stack spacing={2}>
          {table.columns.map((c) => (
            <QuestionView key={c.name} w={w} q={c} inTable table={table} siblings={table.columns} />
          ))}
          {edit && (
            <Box>
              <Button size="small" variant="outlined" startIcon={<Add />} disabled={edit.busy} onClick={() => edit.addQuestion({ table: table.id })}>
                {t("survey.edit.addColumn")}
              </Button>
            </Box>
          )}
        </Stack>
      </DropBox>
    </DropBox>
  );
}

/** A list and its answers (memo: a list's fields are many, and typing elsewhere leaves them as they are) */
const ListView = memo(function ListView({ w, list, plain = false }: { w: Words; list: DesignList; /** In the designer's panel: no frame of its own */ plain?: boolean }) {
  const { t } = w;
  const edit = useContext(EditContext);
  // A list many attributes use (the IPCC one: over sixty) names the first of them, the others on request
  const [allUsers, setAllUsers] = useState(false);
  const users = allUsers || list.usedBy.length <= USERS_SHOWN + 2 ? list.usedBy : list.usedBy.slice(0, USERS_SHOWN);
  const more = list.usedBy.length - users.length;
  return (
    // Off screen, its layout is skipped (a long list's fields are many: typing elsewhere stays quick)
    <Box sx={plain ? undefined : { pl: 1.5, borderLeft: 3, borderColor: "divider", contentVisibility: "auto", containIntrinsicSize: "auto 240px" }} data-focus-home>
      <Words target={{ kind: "list", name: list.name }} part="label" value={list.label} label={t("survey.edit.list")}>
        <Typography sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{textIn(list.label, w.language, w.design.languages) || list.name}</Typography>
      </Words>
      <Detail>
        {[
          t("survey.list.count", { count: list.items.length }),
          list.usedBy.length > 0 ? t("survey.list.usedBy", { names: users.map((n) => questionLabel(w, n)).join(", ") }) + (more > 0 ? ` ${t("survey.designer.usedByMore", { count: more })}` : "") : t("survey.list.unused"),
          ...(list.external ? [t("survey.list.external")] : []),
        ].join(" · ")}
        {more > 0 && (
          <Button size="small" onClick={() => setAllUsers(true)} sx={{ ml: 0.5, verticalAlign: "baseline" }}>
            {t("survey.designer.showAll")}
          </Button>
        )}
      </Detail>
      {!list.external && <ListFileButtons w={w} list={list} />}
      <ItemTree w={w} list={list.name} items={list.items} />
      {edit && !list.external && <AddItemForm w={w} list={list} />}
      {edit && list.usedBy.length === 0 && (
        <Button size="small" color="error" startIcon={<DeleteOutline />} disabled={edit.busy} sx={{ mt: 0.5 }}
          onClick={() => edit.change([{ op: "deleteList", name: list.name }], textIn(list.label, w.language, w.design.languages) || list.name)}>
          {t("survey.list.delete")}
        </Button>
      )}
      <Typography variant="caption" color="text.secondary">
        {t("survey.name", { name: list.name })}
      </Typography>
    </Box>
  );
});

/** The list as an Excel file, and its items replaced by a file's (Collect's code list export and import) */
function ListFileButtons({ w, list }: { w: Words; list: DesignList }) {
  const { t, design } = w;
  const edit = useContext(EditContext);
  const { language: uiLanguage } = useApp();
  const names = useMemo(() => languageNames(uiLanguage), [uiLanguage]);
  const [read, setRead] = useState<{ file: string; result: CodeListRead } | null>(null);
  const listName = textIn(list.label, w.language, design.languages) || list.name;
  const download = () => {
    const blob = new Blob([codeListXlsx(list, design.languages) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${list.name}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const changes = read && read.result.problems.length === 0 ? codeListChanges(list, read.result) : null;
  const refused = changes !== null && changes.removedInUse.length > 0;
  const codes = (list: readonly string[]) => (list.length > 12 ? `${list.slice(0, 12).join(", ")}…` : list.join(", "));
  return (
    <>
      <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", mb: 0.5 }}>
        <Button size="small" startIcon={<Download />} onClick={download}>
          {t("survey.list.download")}
        </Button>
        {edit && (
          <Button size="small" component="label" startIcon={<Upload />} disabled={edit.busy}>
            {t("survey.list.upload")}
            <input
              hidden
              type="file"
              accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void file.arrayBuffer().then((bytes) => setRead({ file: file.name, result: readCodeListFile(new Uint8Array(bytes), file.name, design.languages) }));
              }}
            />
          </Button>
        )}
      </Stack>
      {read && edit && (
        <Dialog open onClose={() => setRead(null)} maxWidth="sm" fullWidth>
          <DialogTitle>{t("survey.listFile.title", { file: read.file })}</DialogTitle>
          <DialogContent>
            {read.result.problems.length > 0 ? (
              <>
                <DialogContentText>{t("survey.listFile.problems")}</DialogContentText>
                <Box component="ul" sx={{ pl: 3, mb: 0 }}>
                  {read.result.problems.map((p, i) => (
                    <Typography component="li" variant="body2" key={i}>
                      {codeListProblemText(t, p)}
                    </Typography>
                  ))}
                </Box>
                {read.result.moreProblems > 0 && (
                  <Typography variant="body2" color="text.secondary">
                    {t("survey.listFile.moreProblems", { count: read.result.moreProblems })}
                  </Typography>
                )}
              </>
            ) : changes ? (
              <Stack spacing={1}>
                <DialogContentText>{t("survey.listFile.replace", { count: changes.count, list: listName })}</DialogContentText>
                <Box component="ul" sx={{ pl: 3, my: 0 }}>
                  <Typography component="li" variant="body2">
                    {changes.added.length > 0 ? t("survey.listFile.added", { count: changes.added.length, codes: codes(changes.added) }) : t("survey.listFile.noneAdded")}
                  </Typography>
                  <Typography component="li" variant="body2">
                    {t("survey.listFile.changed", { count: changes.changed.length })}
                  </Typography>
                  <Typography component="li" variant="body2">
                    {changes.removed.length > 0 ? t("survey.listFile.removed", { count: changes.removed.length, codes: codes(changes.removed) }) : t("survey.listFile.noneRemoved")}
                  </Typography>
                </Box>
                <Typography variant="body2" color="text.secondary">
                  {t("survey.listFile.languages", { languages: read.result.labelLanguages.map(names).join(", ") })}
                </Typography>
                {read.result.windows && <Alert severity="info">{t("survey.texts.windows")}</Alert>}
                {refused && (
                  <Alert severity="error">
                    {t("survey.listFile.inUse", {
                      items: changes.removedInUse.map((r) => t("survey.listFile.inUseItem", { code: r.code, names: r.usedBy.map((n) => questionLabel(w, n)).join(", ") })).join("; "),
                    })}
                  </Alert>
                )}
              </Stack>
            ) : null}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setRead(null)}>{t(changes && !refused ? "common.cancel" : "common.close")}</Button>
            {changes && !refused && (
              <Button
                variant="contained"
                disabled={edit.busy}
                onClick={() => {
                  edit.change([setListItemsOp(list, read.result)], changes.removed.length > 0 ? listName : undefined);
                  setRead(null);
                }}
              >
                {t("survey.listFile.confirm")}
              </Button>
            )}
          </DialogActions>
        </Dialog>
      )}
    </>
  );
}

/** What is wrong in a code list file, in words */
function codeListProblemText(t: Words["t"], p: CodeListProblem): string {
  const row = "row" in p ? t("survey.listFile.row", { row: p.row }) + " " : "";
  switch (p.kind) {
    case "unreadable": return t("survey.listFile.unreadable");
    case "empty": return t("survey.listFile.empty");
    case "noCodeColumn": return t("survey.listFile.noCodeColumn");
    case "unknownColumn": return t("survey.listFile.unknownColumn", { column: p.column });
    case "unknownLanguage": return t("survey.listFile.unknownLanguage", { column: p.column, language: p.language });
    case "noLabelColumn": return t("survey.listFile.noLabelColumn", { level: p.level });
    case "emptyCode": return row + t("survey.listFile.emptyCode", { level: p.level });
    case "badCode": return row + t("survey.listFile.badCode", { code: p.code });
    case "tooLong": return row + t("survey.listFile.tooLong", { column: p.column, max: p.max });
    case "missingLabel": return row + t("survey.listFile.missingLabel", { code: p.code });
    case "differentLabel": return row + t("survey.listFile.differentLabel", { code: p.code });
    case "codeTwice": return row + t("survey.listFile.codeTwice", { code: p.code });
    case "tooManyLevels": return t("survey.listFile.tooManyLevels", { count: p.count, max: p.max });
    case "levelName": return t("survey.listFile.levelName", { level: p.level, max: p.max });
    case "tooManyItems": return t("survey.listFile.tooManyItems", { count: p.count, max: p.max });
  }
}

function ItemTree({ w, list, items, codes, parent }: { w: Words; list: string; items: DesignListItem[]; codes?: ReadonlySet<string>; parent?: string }) {
  const edit = useContext(EditContext);
  const editing = edit !== null;
  const [under, setUnder] = useState<DesignListItem | null>(null);
  // Every code of the list, at every level: a new one is none of them
  const taken = useMemo(() => codes ?? new Set(listOptions(w.lists.get(list)?.items ?? []).map((i) => i.code)), [codes, w.lists, list]);
  if (items.length === 0) return null;
  const order = items.map((x) => x.code);
  // An answer is dragged among those of its level: under the same answer, or none
  const place: DragPlace = { kind: "list", list, under: parent ?? null };
  return (
    <Box component="ul" sx={{ m: 0, pl: 3 }}>
      {under && edit && (
        <NameDialog
          title={w.t("survey.list.underTitle", { answer: textIn(under.label, w.language, w.design.languages) || under.code })}
          label={w.t("survey.list.itemLabel")}
          onClose={() => setUnder(null)}
          onDone={(text) => edit.submit([{ op: "addItem", list, under: under.code, item: { code: uniqueName(slugName(text, "answer"), taken), label: { [w.language]: text } } }])}
        />
      )}
      {items.map((i) => {
        const name = `${textIn(i.label, w.language, w.design.languages) || i.code} (${i.code})`;
        const why =
          i.usedBy.length > 0
            ? w.t("survey.edit.usedBy", { names: i.usedBy.map((n) => questionLabel(w, n)).join(", ") })
            : i.items.length > 0
              ? w.t("survey.list.hasUnder")
              : codes === undefined && items.length === 1
                ? w.t("survey.list.lastAnswer")
                : undefined;
        return (
        <Typography component="li" variant="body2" key={i.code} sx={{ overflowWrap: "anywhere" }}>
          <DropBox dropKey={`a${list} ${i.code}`} to={{ place, order, on: i.code }} sx={{ display: "flex", gap: 0.5, alignItems: "center" }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Words target={{ kind: "item", list, code: i.code }} part="label" value={i.label} label={w.t("survey.edit.answer", { code: i.code })}>
                {textIn(i.label, w.language, w.design.languages) || i.code}{" "}
              </Words>
            </Box>
            {edit && (
              <>
                <DragHandle from={{ place, id: i.code }} />
                <MoveButtons
                  label={name}
                  up={itemMoveTarget(order, i.code, -1)}
                  down={itemMoveTarget(order, i.code, 1)}
                  onMove={(to) => edit.change([{ op: "moveItem", list, code: i.code, ...(to.before !== undefined ? { before: to.before as string } : {}) }])}
                />
                <ToolButton title={w.t("survey.list.addUnder")} label={`${w.t("survey.list.addUnder")}: ${name}`} disabled={edit.busy} onClick={() => setUnder(i)}>
                  <SubdirectoryArrowRight fontSize="small" />
                </ToolButton>
                {/* An answer that conditions, rules or formulas name, or with answers under it, stays */}
                <ToolButton
                  title={why ?? w.t("survey.edit.delete")}
                  label={`${w.t("survey.edit.delete")}: ${name}`}
                  disabled={edit.busy || why !== undefined}
                  reason={why}
                  onClick={() => edit.change([{ op: "deleteItem", list, code: i.code }], name)}
                >
                  <DeleteOutline fontSize="small" />
                </ToolButton>
              </>
            )}
          </DropBox>
          {!editing && (
            <Typography component="span" variant="caption" color="text.secondary">
              ({i.code})
            </Typography>
          )}
          <ItemTree w={w} list={list} items={i.items} codes={taken} parent={i.code} />
        </Typography>
        );
      })}
    </Box>
  );
}

/** The versions kept before each change, any of them brought back */
function VersionsCard({ projectId, revision, disabled, onRestored, onStale }: {
  projectId: string;
  revision: string | null;
  /** Changes not saved: saved or discarded first */
  disabled: boolean;
  onRestored: (answer: SurveyDesignAnswer) => void;
  /** Someone else changed the survey since it was read: it is read again */
  onStale: () => void;
}) {
  const t = useT();
  const { language } = useApp();
  const versions = useLoad(["project", projectId, "listSurveyVersions"], () => listSurveyVersions(projectId));
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState(false);
  const [stale, setStale] = useState(false);
  const list = versions.data?.versions ?? [];

  const restore = async (id: string) => {
    if (!revision) return;
    setBusy(true);
    setError(null);
    setDone(false);
    setStale(false);
    try {
      onRestored(await restoreSurveyVersion(projectId, id, revision));
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.code === "stale") {
        // The survey and its versions as they are now: the version is chosen again on them
        setStale(true);
        onStale();
        versions.reload();
      } else setError(err);
    } finally {
      setBusy(false);
      setAsking(null);
    }
  };

  return (
    <FoldingCard keepFolded lazy anchor="survey-versions" title={t("survey.versions.title")} summary={t("survey.versions.summary", { count: list.length })}>
      <Explain variant="body2" sx={{ mb: 2 }} text={t("survey.versions.explain")} />
      {versions.error ? (
        <ErrorAlert error={versions.error} onRetry={versions.reload} />
      ) : !versions.data ? (
        <Loading />
      ) : list.length === 0 ? (
        <Typography color="text.secondary">{t("survey.versions.none")}</Typography>
      ) : (
        <Stack component="ul" spacing={1} sx={{ m: 0, p: 0, listStyle: "none" }}>
          {list.map((v) => {
            const by = v.by ?? t("survey.versions.someone");
            const date = formatDate(v.createdAt, language);
            return (
              <Stack component="li" key={v.id} direction="row" spacing={2} sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1 }}>
                <Typography variant="body2">
                  {v.restore ? t("survey.versions.beforeRestore", { by, date }) : t("survey.versions.before", { by, date, count: v.changes })}
                </Typography>
                <Button size="small" variant="outlined" disabled={disabled || busy || !revision} onClick={() => setAsking(v.id)}>
                  {t("survey.versions.restore")}
                </Button>
              </Stack>
            );
          })}
        </Stack>
      )}
      {disabled && list.length > 0 && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>{t("survey.versions.saveFirst")}</Typography>}
      {done && <Alert severity="success" role="status" sx={{ mt: 2 }}>{t("survey.versions.restored")}</Alert>}
      {stale && <Alert severity="warning" role="alert" sx={{ mt: 2 }} onClose={() => setStale(false)}>{t("survey.versions.stale")}</Alert>}
      {error !== null && <Box sx={{ mt: 2 }}><ChangeError error={error} /></Box>}
      <Dialog open={asking !== null} onClose={() => setAsking(null)} aria-labelledby="restore-title" maxWidth="sm" fullWidth>
        <DialogTitle id="restore-title">{t("survey.versions.restore")}</DialogTitle>
        <DialogContent>
          <DialogContentText>{t("survey.versions.confirm")}</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAsking(null)}>{t("common.cancel")}</Button>
          <Button variant="contained" disabled={busy} onClick={() => asking && void restore(asking)}>
            {t("survey.versions.restore")}
          </Button>
        </DialogActions>
      </Dialog>
    </FoldingCard>
  );
}

/** A language added to the survey: chosen among the common ones, or by its code */
function AddLanguageDialog({ open, present, names, onClose, onAdd }: {
  open: boolean;
  present: readonly string[];
  names: (code: string) => string;
  onClose: () => void;
  onAdd: (code: string) => void;
}) {
  const t = useT();
  const [picked, setPicked] = useState("");
  const [code, setCode] = useState("");
  const chosen = code.trim() || picked;
  const bad = code.trim() !== "" && !isLanguageCode(code.trim());
  const known = chosen !== "" && present.includes(chosen);
  const offered = COMMON_LANGUAGES.filter((l) => !present.includes(l)).sort((a, b) => names(a).localeCompare(names(b)));
  const close = () => {
    setPicked("");
    setCode("");
    onClose();
  };
  return (
    <Dialog open={open} onClose={close} aria-labelledby="add-language-title" maxWidth="xs" fullWidth>
      <DialogTitle id="add-language-title">{t("survey.edit.addLanguage.title")}</DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ mb: 2 }}>{t("survey.edit.addLanguage.explain")}</DialogContentText>
        <Stack spacing={2}>
          <TextField select label={t("survey.edit.addLanguage.choose")} value={picked} onChange={(e) => setPicked(e.target.value)} fullWidth>
            {offered.map((l) => (
              <MenuItem key={l} value={l}>
                {names(l)} ({l})
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label={t("survey.edit.addLanguage.other")}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            error={bad || known}
            helperText={bad ? t("survey.edit.addLanguage.bad") : known ? t("survey.edit.addLanguage.known") : " "}
            fullWidth
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close}>{t("common.cancel")}</Button>
        <Button
          variant="contained"
          disabled={chosen === "" || bad || known}
          onClick={() => {
            onAdd(chosen);
            setPicked("");
            setCode("");
          }}
        >
          {t("survey.edit.addLanguage.add")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** Up and down: one step among the items of a page, table or list, or among the pages */
function MoveButtons<T>({ label, up, down, onMove }: { label: string; up: T | null; down: T | null; onMove: (to: T) => void }) {
  const edit = useContext(EditContext);
  const t = useT();
  if (!edit) return null;
  return (
    <>
      <ToolButton title={t("survey.edit.moveUp")} label={`${t("survey.edit.moveUp")}: ${label}`} disabled={edit.busy || up === null} onClick={() => up && onMove(up)}>
        <ArrowUpward fontSize="small" />
      </ToolButton>
      <ToolButton title={t("survey.edit.moveDown")} label={`${t("survey.edit.moveDown")}: ${label}`} disabled={edit.busy || down === null} onClick={() => down && onMove(down)}>
        <ArrowDownward fontSize="small" />
      </ToolButton>
    </>
  );
}

/** What a drag of the designer carries: a file or a text dragged in is not dropped here */
const SURVEY_DRAG = "application/x-survey-design";
/** Where what is dragged would land: a line before or after an item, or a page or table outlined (last of it) */
type DropMark = "before" | "after" | "end";
/** The drag on its way (one at a time): what is dragged, and the one place showing where it would land */
const dragging: { from: Dragged | null; mark: { key: string; mark: DropMark } | null; listeners: Set<() => void> } = { from: null, mark: null, listeners: new Set() };
const subscribeDrag = (listener: () => void) => {
  dragging.listeners.add(listener);
  return () => void dragging.listeners.delete(listener);
};
function showDropMark(mark: { key: string; mark: DropMark } | null): void {
  if (mark?.key === dragging.mark?.key && mark?.mark === dragging.mark?.mark) return;
  dragging.mark = mark;
  for (const l of [...dragging.listeners]) l();
}
function endDrag(): void {
  dragging.from = null;
  showDropMark(null);
}
const MARK_SX = {
  before: { boxShadow: (theme: Theme) => `inset 0 2px 0 ${theme.palette.primary.main}` },
  after: { boxShadow: (theme: Theme) => `inset 0 -2px 0 ${theme.palette.primary.main}` },
  end: { outline: (theme: Theme) => `2px solid ${theme.palette.primary.main}` },
} as const;

/** The page or table a question or table moves among */
const placeOf = (page?: string, table?: DesignTable): DragPlace | null => (table ? { kind: "table", table: table.id } : page !== undefined ? { kind: "card", page } : null);

/**
 * A box what is dragged in the designer can be dropped on: an item of a page, table or list (`to.on`: before or after
 * it, by its half under the pointer), or a page or table (last of it). `dropKey` names the mark it shows.
 */
function DropBox({ dropKey, to, sx, ...props }: BoxProps & { dropKey: string; to: Omit<Drop, "after"> | null }) {
  const edit = useContext(EditContext);
  const mark = useSyncExternalStore(subscribeDrag, () => (dragging.mark?.key === dropKey ? dragging.mark.mark : null));
  const styles = [mark !== null && MARK_SX[mark], ...(Array.isArray(sx) ? sx : [sx])];
  if (!edit || !to) return <Box {...props} sx={styles} />;
  const drop = (e: DragEvent<HTMLElement>): Drop => {
    const r = e.currentTarget.getBoundingClientRect();
    return { ...to, after: to.on !== undefined && e.clientY > r.top + r.height / 2 };
  };
  // A drag it does not take (a column over the page around its table) goes on to the box around it
  const takes = (e: DragEvent) => dragging.from !== null && !edit.busy && e.dataTransfer.types.includes(SURVEY_DRAG) && canDropIn(dragging.from.place, to.place);
  return (
    <Box
      {...props}
      data-drop-item={to.on !== undefined || undefined}
      sx={styles}
      onDragOver={(e: DragEvent<HTMLElement>) => {
        if (!takes(e)) return;
        e.stopPropagation();
        const at = drop(e);
        // Where nothing would change, nothing is dropped
        const moves = dropChange(dragging.from!, at) !== null;
        if (moves) e.preventDefault();
        showDropMark(moves ? { key: dropKey, mark: at.on === undefined ? "end" : at.after ? "after" : "before" } : null);
      }}
      onDragLeave={(e: DragEvent<HTMLElement>) => {
        if (dragging.mark?.key === dropKey && !e.currentTarget.contains(e.relatedTarget as Node | null)) showDropMark(null);
      }}
      onDrop={(e: DragEvent<HTMLElement>) => {
        if (!takes(e)) return;
        e.preventDefault();
        e.stopPropagation();
        const op = dropChange(dragging.from!, drop(e));
        endDrag();
        if (op) edit.change([op]);
      }}
    />
  );
}

/** The handle a question, table or answer is dragged by: the mouse's way to move it (the keyboard's, ↑ ↓) */
function DragHandle({ from }: { from: Dragged }) {
  const edit = useContext(EditContext);
  const t = useT();
  if (!edit) return null;
  return (
    <Box
      component="span"
      draggable={!edit.busy}
      title={t("survey.edit.drag")}
      onDragStart={(e: DragEvent<HTMLElement>) => {
        e.dataTransfer.setData(SURVEY_DRAG, "");
        e.dataTransfer.effectAllowed = "move";
        // What is seen moving is the whole question, not the handle
        const box = e.currentTarget.closest<HTMLElement>("[data-drop-item]");
        const r = box?.getBoundingClientRect();
        if (box && r) e.dataTransfer.setDragImage(box, e.clientX - r.left, e.clientY - r.top);
        dragging.from = from;
      }}
      onDragEnd={endDrag}
      sx={{ display: "inline-flex", p: { xs: 1, sm: "5px" }, color: edit.busy ? "action.disabled" : "action.active", cursor: edit.busy ? "default" : "grab" }}
    >
      <DragIndicator fontSize="small" />
    </Box>
  );
}

/** Whether the editor offers the Required box: not on the fields Collect Earth fills in, nor on calculated answers */
const canRequire = (q: DesignQuestion) => !q.fixed && !q.formulas;
/** Whether the editor offers "When it is shown": a table, or a question asked in the form */
const canShow = (item: DesignItem) => item.kind === "table" || (canRequire(item) && !item.hidden);

/** What can be done with a question or table while the survey is edited: move it, require it, delete it */
function ItemTools({ w, item, siblings, page, table, part }: {
  w: Words;
  item: DesignItem;
  siblings: readonly DesignItem[];
  page?: string;
  table?: DesignTable;
  /** In the designer's panel, one half at a time: moving, copying and deleting it; or when it is relevant and required */
  part?: "actions" | "logic";
}) {
  const edit = useContext(EditContext);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [showing, setShowing] = useState(false);
  // The questions its conditions can name: a table's from the plot, a column's from its row and the plot
  const candidates = useMemo(
    () => (edit ? conditionQuestions(w.design, item.kind === "table" ? null : (table ?? null), item.name) : []),
    [edit, w.design, item, table],
  );
  if (!edit) return null;
  const { t } = w;
  const label = textIn(item.label, w.language, w.design.languages) || item.name;
  const question = item.kind === "question" ? item : null;
  const others = edit.pages.filter((p) => p.name !== page);
  const usedBy = item.kind === "table" ? usersOfTable(edit.users, item) : usersOfQuestion(edit.users, item);
  const place = placeOf(page, table);
  const actions = part !== "logic";
  const logic = part !== "actions";
  return (
    <Stack direction="row" spacing={part ? 1 : 0.5} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center", my: 0.5 }}>
      {/* The fields Collect Earth fills stay where they are (the server refuses moving them) */}
      {!part && place && (item.kind === "table" || !item.fixed) && <DragHandle from={{ place, id: item.id }} />}
      {actions && (item.kind === "table" || !item.fixed) && (
      <MoveButtons
        label={label}
        up={moveTarget(siblings, item.id, -1)}
        down={moveTarget(siblings, item.id, 1)}
        onMove={(to) => edit.change([{ op: "moveQuestion", id: item.id, ...(to.before !== undefined ? { before: to.before } : {}) }])}
      />
      )}
      {actions && (item.kind === "table" || !item.fixed) && page !== undefined && others.length > 0 && (
        <>
          <ToolButton title={t("survey.edit.moveTo")} label={`${t("survey.edit.moveTo")}: ${label}`} disabled={edit.busy} onClick={(e) => setMenu(e.currentTarget)}>
            <DriveFileMoveOutlined fontSize="small" />
          </ToolButton>
          <Menu anchorEl={menu} open={menu !== null} onClose={() => setMenu(null)}>
            {others.map((p) => (
              <MenuItem key={p.name} onClick={() => { setMenu(null); edit.change([{ op: "moveQuestion", id: item.id, page: p.name }]); }}>
                {p.label}
              </MenuItem>
            ))}
          </Menu>
        </>
      )}
      {logic && canShow(item) && (
        <ToolButton title={t("survey.logic.shown")} label={`${t(part ? "survey.designer.relevantChange" : "survey.logic.shown")}: ${label}`} disabled={edit.busy} onClick={() => setShowing(true)}>
          <VisibilityOutlined fontSize="small" />
        </ToolButton>
      )}
      {logic && question && canRequire(question) && (
        <RequiredControl w={w} q={question} candidates={candidates} busy={edit.busy}
          onChange={(required) => edit.change([{ op: "setRequired", id: question.id, required }])}
          onWhen={(required) => edit.submit([{ op: "setRequired", id: question.id, required }])}
          onText={(text) => edit.submit([{ op: "setExpression", id: question.id, part: "required", text }])} />
      )}
      {showing && (
        <ConditionDialog
          w={w}
          title={t("survey.logic.shownTitle", { question: label })}
          initial={item.shownWhen}
          candidates={candidates}
          allowAlways
          node={item.id}
          relevance
          onClose={() => setShowing(false)}
          onApply={(when) => edit.submit([{ op: "setShownWhen", id: item.id, when }])}
          onApplyText={(text) => edit.submit([{ op: "setExpression", id: item.id, part: "shownWhen", text }])}
        />
      )}
      {/* Right under this one: before the next question of its page or table */}
      {actions && (
      <ToolButton title={t(table ? "survey.edit.addColumnBelow" : "survey.edit.addBelow")} label={`${t(table ? "survey.edit.addColumnBelow" : "survey.edit.addBelow")}: ${label}`} disabled={edit.busy}
        onClick={() => edit.addQuestion({ ...(table ? { table: table.id } : { page }), before: siblings[siblings.findIndex((s) => s.id === item.id) + 1]?.id })}>
        <Add fontSize="small" />
      </ToolButton>
      )}
      {/* A copy right below, with its answers, conditions and rules: a table's questions are copied one by one */}
      {actions && question && !question.fixed && (
        <ToolButton title={t("survey.edit.duplicate")} label={`${t("survey.edit.duplicate")}: ${label}`} disabled={edit.busy}
          onClick={() => edit.change([{ op: "copyQuestion", id: question.id }])}>
          <ContentCopy fontSize="small" />
        </ToolButton>
      )}
      {actions && (item.kind === "table" || !item.fixed) && (
        // What other questions name stays until they no longer do (the server refuses it)
        <ToolButton
          title={usedBy.length > 0 ? t("survey.edit.usedBy", { names: usedBy.join(", ") }) : t("survey.edit.delete")}
          label={`${t("survey.edit.delete")}: ${label}`}
          color="error"
          disabled={edit.busy || usedBy.length > 0}
          reason={usedBy.length > 0 ? t("survey.edit.usedBy", { names: usedBy.join(", ") }) : undefined}
          onClick={() => edit.change([item.kind === "table" ? { op: "deleteTable", id: item.id } : { op: "deleteQuestion", id: item.id }], label)}
        >
          <DeleteOutline fontSize="small" />
        </ToolButton>
      )}
    </Stack>
  );
}

/** An answer added at the end of a list: its code and its text in the language chosen */
function AddItemForm({ w, list }: { w: Words; list: DesignList }) {
  const edit = useContext(EditContext);
  const [label, setLabel] = useState("");
  const [code, setCode] = useState("");
  // Emptied once the answer is saved; kept, with why, when it is not
  const submit = useSubmit(() => {
    setLabel("");
    setCode("");
  });
  useDraft(label.trim() !== "" || code.trim() !== "");
  if (!edit) return null;
  const { t } = w;
  // Every code of the list, at every level (as the answers under an answer are added)
  const taken = new Set(listOptions(list.items).map((i) => i.code));
  const proposed = code.trim() || uniqueName(slugName(label, "answer"), taken);
  const bad = code.trim() !== "" && (!isItemCode(code.trim()) || taken.has(code.trim()));
  const ready = !edit.busy && !submit.busy && label.trim() !== "" && !bad;
  const add = () => {
    if (ready) void submit.run(edit.submit([{ op: "addItem", list: list.name, item: { code: proposed, label: { [w.language]: label.trim() } } }]));
  };
  // Several lines pasted (a column or rows of a spreadsheet): all added in one save, or none when a code given cannot be
  const paste = (e: ClipboardEvent) => {
    const text = e.clipboardData.getData("text");
    const pasted = itemsFromLines(text, w.language, taken);
    if (pasted.items.length < 2 && !text.includes("	")) return;
    e.preventDefault();
    if (pasted.bad.length > 0) submit.setProblem(<Alert severity="error" sx={{ mt: 1 }}>{t("survey.list.codesBad", { codes: pasted.bad.join(", ") })}</Alert>);
    else if (!edit.busy && !submit.busy) void submit.run(edit.submit(pasted.items.map((item) => ({ op: "addItem", list: list.name, item }))));
  };
  return (
    <Box sx={{ mt: 1 }}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ alignItems: { sm: "flex-start" } }}>
        <TextField size="small" label={t("survey.list.itemLabel")} value={label} onChange={(e) => setLabel(e.target.value)} sx={{ flex: 2 }}
          helperText={`${writtenIn(edit, t)} ${t("survey.list.pasteHelp")}`} slotProps={{ htmlInput: { lang: w.language } }} onPaste={paste}
          onKeyDown={(e) => { if (enterPressed(e)) { e.preventDefault(); add(); } }} />
        <TextField size="small" label={t("survey.list.itemCode")} value={code} placeholder={label ? proposed : ""} onChange={(e) => setCode(e.target.value)}
          error={bad} helperText={bad ? t("survey.list.codeBad") : t("survey.list.codeHelp")} sx={{ flex: 1 }}
          onKeyDown={(e) => { if (enterPressed(e)) { e.preventDefault(); add(); } }} />
        <Button variant="outlined" startIcon={submit.busy ? <CircularProgress size={16} /> : <Add />} disabled={!ready} onClick={add}>
          {t("survey.list.addItem")}
        </Button>
      </Stack>
      {submit.problem}
    </Box>
  );
}

/** What a dialog adding to the survey says of the language its texts are written in */
function writtenIn(edit: Editing, t: (key: MessageKey, params?: Record<string, string | number>) => string): string {
  return edit.manyLanguages ? t("survey.add.languageMany", { language: edit.languageName }) : t("survey.add.language", { language: edit.languageName });
}

/** The help under the answers of a new list, or the codes given there that cannot be taken */
function answersHelp(t: (key: MessageKey, params?: Record<string, string | number>) => string, bad: readonly string[]): string {
  return bad.length > 0 ? t("survey.list.codesBad", { codes: bad.join(", ") }) : t("survey.add.answersHelp");
}

/**
 * A text asked for in a dialog: a new page's name, an answer under another. Made anew each time it opens; it closes
 * once what it adds is saved, and keeps what was typed, with why, when it is not. Enter adds.
 */
function NameDialog({ title, label, onClose, onDone }: { title: string; label: string; onClose: () => void; onDone: (text: string) => Promise<AddResult> }) {
  const t = useT();
  const edit = useContext(EditContext);
  const titleId = useId();
  const [text, setText] = useState("");
  const submit = useSubmit(onClose);
  const dirty = text.trim() !== "";
  useDraft(dirty);
  const ready = text.trim() !== "" && !submit.busy;
  const done = () => {
    if (ready) void submit.run(onDone(text.trim()));
  };
  return (
    <Dialog open onClose={submit.busy ? undefined : closeUnlessDraft(onClose, dirty)} aria-labelledby={titleId} maxWidth="xs" fullWidth>
      <DialogTitle id={titleId}>{title}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField autoFocus fullWidth label={label} value={text} onChange={(e) => setText(e.target.value)}
            helperText={edit ? writtenIn(edit, t) : undefined} slotProps={{ htmlInput: { lang: edit?.language } }}
            onKeyDown={(e) => { if (enterPressed(e)) { e.preventDefault(); done(); } }} />
          {submit.problem}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submit.busy}>{t("common.cancel")}</Button>
        <Button variant="contained" disabled={!ready} onClick={done}>
          {t("survey.add.add")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

const NEW_TYPES: NewQuestionType[] = ["choice", "choices", "yesNo", "integer", "decimal", "text", "memo", "date"];
/** The kinds of a value worked out by the form (the server's addQuestion takes no other) */
const CALCULATED_TYPES: NewQuestionType[] = ["choice", "yesNo", "integer", "decimal", "text"];
/** "A new list" in the list choice: no list name has a colon */
const NEW_LIST = "new:";
/** The value of "the answers under the answer to…" in the list choice: no list name has a colon */
const SUB_LIST = "sub:";

/** Whether the designer changes a question's name: not a key, a field Collect Earth fills, nor a value of the plot file */
const canRename = (q: DesignQuestion) => !q.fixed && !q.key && !q.fromPlotFile;
/** Whether it changes its type: one of the kinds the designer makes, not calculated, nor part of a hierarchical list */
const canRetype = (q: DesignQuestion) => canRename(q) && !q.formulas && !q.parentQuestion && (NEW_TYPES as QuestionType[]).includes(q.type);

/** A name as Collect and Collect Earth take it */
const NAME = /^[a-z][a-z0-9_]{0,62}$/;

/** An attribute's name changed: the expressions naming it follow; what it does to the plots collected is asked next */
function RenameDialog({ w, q, onClose, onDone }: { w: Words; q: DesignQuestion; onClose: () => void; onDone: (name: string) => Promise<AddResult> }) {
  const { t } = w;
  const titleId = useId();
  const [name, setName] = useState(q.name);
  const submit = useSubmit(onClose);
  const dirty = name !== q.name;
  useDraft(dirty);
  const bad = name !== "" && !NAME.test(name);
  const ready = NAME.test(name) && name !== q.name && !submit.busy;
  const done = () => {
    if (ready) void submit.run(onDone(name));
  };
  return (
    <Dialog open onClose={submit.busy ? undefined : closeUnlessDraft(onClose, dirty)} aria-labelledby={titleId} maxWidth="xs" fullWidth>
      <DialogTitle id={titleId}>{t("survey.retype.nameTitle", { question: textIn(q.label, w.language, w.design.languages) || q.name })}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField autoFocus fullWidth label={t("survey.termName.name")} value={name} onChange={(e) => setName(e.target.value.trim())} error={bad}
            helperText={t(bad ? "survey.retype.nameBad" : "survey.retype.nameHelp")} slotProps={{ htmlInput: { spellCheck: false, autoCapitalize: "none" } }}
            onKeyDown={(e) => { if (enterPressed(e)) { e.preventDefault(); done(); } }} />
          {submit.problem}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submit.busy}>{t("common.cancel")}</Button>
        <Button variant="contained" disabled={!ready} onClick={done}>
          {t("survey.logic.apply")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** An attribute's type changed, or a code attribute's list: what it does to the plots collected is asked next */
function TypeDialog({ w, q, onClose, onDone }: { w: Words; q: DesignQuestion; onClose: () => void; onDone: (type: NewQuestionType, list?: string) => Promise<AddResult> }) {
  const { t } = w;
  const titleId = useId();
  const [type, setType] = useState<NewQuestionType>(q.type as NewQuestionType);
  const lists = w.design.lists.filter((l) => !l.external);
  const [list, setList] = useState(q.list ?? lists[0]?.name ?? "");
  const submit = useSubmit(onClose);
  const isCode = type === "choice" || type === "choices";
  const changed = type !== q.type || (isCode && list !== (q.list ?? ""));
  useDraft(changed);
  const ready = changed && (!isCode || list !== "") && !submit.busy;
  return (
    <Dialog open onClose={submit.busy ? undefined : closeUnlessDraft(onClose, changed)} aria-labelledby={titleId} maxWidth="xs" fullWidth>
      <DialogTitle id={titleId}>{t("survey.retype.typeTitle", { question: textIn(q.label, w.language, w.design.languages) || q.name })}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField select fullWidth label={t("survey.add.type")} value={type} onChange={(e) => setType(e.target.value as NewQuestionType)}>
            {NEW_TYPES.map((k) => {
              const Icon = TYPE_ICONS[k];
              return (
                <MenuItem key={k} value={k}>
                  <ListItemIcon sx={{ minWidth: 36, verticalAlign: "middle" }}>
                    <Icon fontSize="small" />
                  </ListItemIcon>
                  {t(TYPE_KEYS[k])}
                </MenuItem>
              );
            })}
          </TextField>
          {isCode && (
            <TextField select fullWidth label={t("survey.add.list")} value={list} onChange={(e) => setList(e.target.value)} helperText={lists.length === 0 ? t("survey.retype.noList") : undefined}>
              {lists.map((l) => (
                <MenuItem key={l.name} value={l.name}>
                  {textIn(l.label, w.language, w.design.languages) || l.name} ({l.items.length})
                </MenuItem>
              ))}
            </TextField>
          )}
          <Typography variant="body2" color="text.secondary">
            {t("survey.retype.typeHelp")}
          </Typography>
          {submit.problem}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submit.busy}>{t("common.cancel")}</Button>
        <Button variant="contained" disabled={!ready} onClick={() => ready && void submit.run(onDone(type, isCode ? list : undefined))}>
          {t("survey.logic.apply")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * A question added to a page, or a column to a table: its text, its kind of answer, its list, required or not. Made
 * anew each time it opens; it closes once the question is saved, and keeps what was typed when it is not (the
 * "Before saving" question cancelled, or the save refused).
 */
function AddQuestionDialog({ w, where, onClose, onAdd }: {
  w: Words;
  where: QuestionPlace;
  onClose: () => void;
  onAdd: (ops: SurveyOperation[]) => Promise<AddResult>;
}) {
  const { t, design, language } = w;
  const edit = useContext(EditContext);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ReactNode>(null);
  const [label, setLabel] = useState("");
  const [type, setType] = useState<NewQuestionType>("choice");
  const [listName, setListName] = useState(NEW_LIST);
  const [lines, setLines] = useState("");
  const [required, setRequired] = useState(false);
  /** Worked out by the form, not answered (docs/plans/2026-12-11-…, stage 1): its value at first, and shown or not */
  const [calculated, setCalculated] = useState(where.calculated === true);
  const [firstValue, setFirstValue] = useState("");
  const [shownReadOnly, setShownReadOnly] = useState(false);
  /** "Add and write another": the last question added, said while the next is written */
  const [added, setAdded] = useState("");
  /** The assistant asked to write it from words instead (stage 4 of docs/plans/2026-12-11-…) */
  const help = useContext(HelpContext);
  const [assist, setAssist] = useState(false);
  /** The assistant asked to write an attribute that is asked, from words */
  const [describe, setDescribe] = useState(false);
  const labelRef = useRef<HTMLInputElement>(null);
  const dirty = label.trim() !== "" || lines.trim() !== "";
  useDraft(dirty);
  const choice = type === "choice" || type === "choices";
  const taken = new Set(w.questions.keys());
  const name = uniqueName(slugName(label, "question"), taken);
  const { items, bad } = itemsFromLines(lines, language);
  // A value worked out by the form starts with one case that always holds: one of its list's answers, yes or no, a
  // number or a text (its other cases are written in its panel)
  const firstItems = choice ? (listName === NEW_LIST ? items : (w.lists.get(listName)?.items ?? [])) : [];
  const startValue = calculated ? (choice ? (firstItems.some((i) => i.code === firstValue) ? firstValue : (firstItems[0]?.code ?? "")) : type === "yesNo" ? (firstValue || "false") : firstValue.trim()) : "";
  const calculatedReady = !calculated || (startValue !== "" && fitsType(type, startValue) && !listName.startsWith(SUB_LIST));
  const ready = label.trim() !== "" && (!choice || listName !== NEW_LIST || (items.length > 0 && bad.length === 0)) && !(listName.startsWith(SUB_LIST) && type !== "choice") && calculatedReady;
  const submit = async (ops: SurveyOperation[], another: boolean) => {
    setBusy(true);
    setProblem(null);
    const result = await onAdd(ops);
    setBusy(false);
    if (!result.saved) setProblem(result.problem ?? null);
    else if (!another) onClose();
    else {
      // The next one goes where this one went (before the same question, so after this one), of the same kind
      setAdded(label.trim());
      setLabel("");
      setLines("");
      labelRef.current?.focus();
    }
  };
  // A sub-list follows a choice of one answer of the same place: the plot's pages, or the same table
  const place = where.table !== undefined
    ? (design.pages.flatMap((p) => p.items).find((i): i is DesignTable => i.kind === "table" && i.id === where.table)?.columns ?? [])
    : design.pages.flatMap((p) => p.items).filter((i): i is DesignQuestion => i.kind === "question");
  // Only a question whose list has answers under its answers, at the level below its own (the server refuses others)
  const parents = subListParents(place, w.lists, w.questions);
  const subOf = listName.startsWith(SUB_LIST) ? listName.slice(SUB_LIST.length) : null;
  const add = (another = false) => {
    const ops: SurveyOperation[] = [];
    let list = listName;
    if (choice && subOf !== null) {
      ops.push({
        op: "addQuestion",
        type,
        label: { [language]: label.trim() },
        name,
        ...(where.page !== undefined ? { page: where.page } : {}),
        ...(where.table !== undefined ? { table: where.table } : {}),
        ...(where.before !== undefined ? { before: where.before } : {}),
        parent: subOf,
        ...(required ? { required: true } : {}),
      });
      void submit(ops, another);
      return;
    }
    if (choice && listName === NEW_LIST) {
      list = uniqueName(slugName(label, "list"), new Set(design.lists.map((l) => l.name)));
      ops.push({ op: "addList", name: list, label: { [language]: label.trim() }, items });
    }
    ops.push({
      op: "addQuestion",
      type,
      label: { [language]: label.trim() },
      name,
      ...(where.page !== undefined ? { page: where.page } : {}),
      ...(where.table !== undefined ? { table: where.table } : {}),
      ...(where.before !== undefined ? { before: where.before } : {}),
      ...(choice ? { list } : {}),
      ...(required && !calculated ? { required: true } : {}),
      ...(calculated ? { calculated: { formulas: [{ value: startValue }], ...(shownReadOnly ? { shown: true } : {}) } } : {}),
    });
    void submit(ops, another);
  };
  if (assist) {
    const table = where.table !== undefined ? design.pages.flatMap((p) => p.items).find((i): i is DesignTable => i.kind === "table" && i.id === where.table) ?? null : null;
    return <WriteCalculatedDialog w={w} page={where.page} table={table} onClose={onClose} onApply={(ops) => onAdd(ops)} />;
  }
  if (describe) {
    const table = where.table !== undefined ? design.pages.flatMap((p) => p.items).find((i): i is DesignTable => i.kind === "table" && i.id === where.table) ?? null : null;
    // A column's card: the one its entity is on
    const page = where.page ?? design.pages.find((p) => p.items.some((i) => i.kind === "table" && i.id === where.table))?.name ?? "";
    return (
      <WriteQuestionsDialog w={w} scope="attribute" page={page} table={table} {...(where.before !== undefined ? { before: where.before } : {})}
        revision={edit?.revision ?? null} onClose={onClose} onApply={(ops) => onAdd(ops)} />
    );
  }
  return (
    <Dialog open onClose={busy ? undefined : closeUnlessDraft(onClose, dirty)} aria-labelledby="add-question-title" maxWidth="sm" fullWidth>
      <DialogTitle id="add-question-title">{where.table !== undefined ? t("survey.add.columnTitle") : t("survey.add.title")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {/* One line: Enter adds the question (when it can be) */}
          {added && <Typography variant="body2" color="success.main" role="status">{t("survey.add.added", { label: added })}</Typography>}
          <ToggleButtonGroup size="small" exclusive value={calculated ? "calculated" : "asked"} aria-label={t("survey.add.who")}
            onChange={(_, v: "asked" | "calculated" | null) => {
              if (!v) return;
              setCalculated(v === "calculated");
              // Worked out: a choice, yes/no, a number or a short text, never a sub-list
              if (v === "calculated" && !CALCULATED_TYPES.includes(type)) setType("choice");
              if (v === "calculated" && listName.startsWith(SUB_LIST)) setListName(NEW_LIST);
            }}>
            <ToggleButton value="asked">{t("survey.add.asked")}</ToggleButton>
            <ToggleButton value="calculated">{t("survey.add.calculated")}</ToggleButton>
          </ToggleButtonGroup>
          {calculated && <Typography variant="body2" color="text.secondary">{t("survey.add.calculatedHelp")}</Typography>}
          {!calculated && help && (
            <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", columnGap: 1 }}>
              <Typography variant="body2" color="text.secondary">{t("survey.write.or")}</Typography>
              <Button size="small" startIcon={<AutoAwesome />} disabled={busy} onClick={() => setDescribe(true)}>{t("survey.write.button")}</Button>
            </Box>
          )}
          {calculated && help && (
            <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", columnGap: 1 }}>
              <Typography variant="body2" color="text.secondary">{t("survey.assist.or")}</Typography>
              <Button size="small" startIcon={<AutoAwesome />} disabled={busy} onClick={() => setAssist(true)}>{t("survey.assist.button")}</Button>
            </Box>
          )}
          <TextField autoFocus inputRef={labelRef} label={t("survey.add.label")} value={label} onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => { if (enterPressed(e)) { e.preventDefault(); if (ready && !busy) add(); } }}
            helperText={[edit ? writtenIn(edit, t) : "", label.trim() ? t("survey.add.name", { name }) : ""].filter(Boolean).join(" ") || " "}
            slotProps={{ htmlInput: { lang: language } }} />
          <TextField select label={t("survey.add.type")} value={type}
            onChange={(e) => {
              const next = e.target.value as NewQuestionType;
              setType(next);
              // The answers under another's follow a question of one answer: another kind takes a list of its own
              if (next !== "choice" && listName.startsWith(SUB_LIST)) setListName(NEW_LIST);
            }}>
            {NEW_TYPES.filter((k) => !calculated || CALCULATED_TYPES.includes(k)).map((k) => {
              const Icon = TYPE_ICONS[k];
              return (
                <MenuItem key={k} value={k}>
                  <ListItemIcon sx={{ verticalAlign: "middle" }}><Icon fontSize="small" /></ListItemIcon>
                  {t(TYPE_KEYS[k])}
                </MenuItem>
              );
            })}
          </TextField>
          {choice && (
            <TextField select label={t("survey.add.list")} value={listName} onChange={(e) => setListName(e.target.value)}
              helperText={type === "choices" && parents.length > 0 ? t("survey.add.subListOne") : undefined}>
              <MenuItem value={NEW_LIST}>{t("survey.add.newList")}</MenuItem>
              {design.lists.filter((l) => !l.external).map((l) => (
                <MenuItem key={l.name} value={l.name}>
                  {textIn(l.label, language, design.languages) || l.name} ({l.items.length})
                </MenuItem>
              ))}
              {type === "choice" && !calculated && parents.map((q) => (
                <MenuItem key={`sub-${q.name}`} value={`${SUB_LIST}${q.name}`}>
                  {t("survey.add.subList", { question: textIn(q.label, language, design.languages) || q.name })}
                </MenuItem>
              ))}
            </TextField>
          )}
          {choice && subOf !== null && <Typography variant="body2" color="text.secondary">{t("survey.add.subListHelp")}</Typography>}
          {choice && listName === NEW_LIST && (
            <TextField label={t("survey.add.answers")} value={lines} onChange={(e) => setLines(e.target.value)} multiline minRows={4}
              error={bad.length > 0} helperText={answersHelp(t, bad)} slotProps={{ htmlInput: { lang: language } }} />
          )}
          {calculated && choice && firstItems.length > 0 && (
            <TextField select label={t("survey.add.firstValue")} value={startValue} onChange={(e) => setFirstValue(e.target.value)}>
              {firstItems.map((i) => (
                <MenuItem key={i.code} value={i.code}>{textIn(i.label, language, design.languages) || i.code} ({i.code})</MenuItem>
              ))}
            </TextField>
          )}
          {calculated && type === "yesNo" && (
            <TextField select label={t("survey.add.firstValue")} value={startValue} onChange={(e) => setFirstValue(e.target.value)}>
              <MenuItem value="true">{t("common.yes")}</MenuItem>
              <MenuItem value="false">{t("common.no")}</MenuItem>
            </TextField>
          )}
          {calculated && !choice && type !== "yesNo" && (
            <TextField label={t("survey.add.firstValue")} value={firstValue} onChange={(e) => setFirstValue(e.target.value)}
              error={firstValue.trim() !== "" && !fitsType(type, firstValue.trim())} />
          )}
          {calculated ? (
            <FormControlLabel control={<Checkbox checked={shownReadOnly} onChange={(e) => setShownReadOnly(e.target.checked)} />} label={t("survey.add.shownReadOnly")} />
          ) : (
            <FormControlLabel control={<Checkbox checked={required} onChange={(e) => setRequired(e.target.checked)} />} label={t("survey.add.required")} />
          )}
          {problem}
        </Stack>
      </DialogContent>
      <DialogActions>
        {/* Once one is added, leaving keeps it: no "Cancel" */}
        <Button onClick={onClose} disabled={busy}>{t(added ? "common.close" : "common.cancel")}</Button>
        <Button variant="outlined" disabled={!ready || busy} onClick={() => add(true)}>
          {t("survey.add.another")}
        </Button>
        <Button variant="contained" disabled={!ready || busy} onClick={() => add()}>
          {t("survey.add.add")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * An entity on a page: its title and its rows. The person collecting adds them, numbered by the key (the choice made
 * already), or there is one per answer of a list (an existing one, or one written here)
 */
function AddTableDialog({ w, page, onClose, onAdd }: { w: Words; page: string; onClose: () => void; onAdd: (ops: SurveyOperation[]) => Promise<AddResult> }) {
  const { t, design, language } = w;
  const edit = useContext(EditContext);
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ReactNode>(null);
  const [label, setLabel] = useState("");
  /** Its rows: added by the person collecting and numbered, or one per item of a code list */
  const [ofList, setOfList] = useState(false);
  const [listName, setListName] = useState(NEW_LIST);
  const [lines, setLines] = useState("");
  const dirty = label.trim() !== "" || (ofList && lines.trim() !== "");
  useDraft(dirty);
  const name = uniqueName(slugName(label, "table"), new Set(w.questions.keys()));
  const { items, bad } = itemsFromLines(lines, language);
  const ready = label.trim() !== "" && (!ofList || listName !== NEW_LIST || (items.length > 0 && bad.length === 0));
  const add = async () => {
    const ops: SurveyOperation[] = [];
    if (!ofList) {
      ops.push({ op: "addTable", label: { [language]: label.trim() }, keyLabel: { [language]: t("survey.table.numberLabel", { label: label.trim() }) }, page, name });
    } else {
      let rows = listName;
      if (listName === NEW_LIST) {
        rows = uniqueName(slugName(label, "list"), new Set(design.lists.map((l) => l.name)));
        ops.push({ op: "addList", name: rows, label: { [language]: label.trim() }, items });
      }
      ops.push({ op: "addTable", label: { [language]: label.trim() }, page, rows, name });
    }
    setBusy(true);
    setProblem(null);
    const result = await onAdd(ops);
    setBusy(false);
    // Kept as typed when it was not saved
    if (result.saved) onClose();
    else setProblem(result.problem ?? null);
  };
  return (
    <Dialog open onClose={busy ? undefined : closeUnlessDraft(onClose, dirty)} aria-labelledby={titleId} maxWidth="sm" fullWidth>
      <DialogTitle id={titleId}>{t("survey.table.addTitle")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField autoFocus label={t("survey.table.label")} value={label} onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => { if (enterPressed(e)) { e.preventDefault(); if (ready && !busy) void add(); } }}
            helperText={[edit ? writtenIn(edit, t) : "", label.trim() ? t("survey.add.name", { name }) : ""].filter(Boolean).join(" ") || " "}
            slotProps={{ htmlInput: { lang: language } }} />
          <FormControl>
            <FormLabel id={`${titleId}-rows`}>{t("survey.table.rowsKind")}</FormLabel>
            <RadioGroup aria-labelledby={`${titleId}-rows`} value={ofList ? "list" : "added"} onChange={(e) => setOfList(e.target.value === "list")}>
              <FormControlLabel value="added" control={<Radio />} sx={{ alignItems: "flex-start", mt: 0.5 }} label={
                <Box sx={{ pt: 1 }}>
                  {t("survey.table.rowsAdded")}
                  <Typography variant="body2" color="text.secondary">{t("survey.table.rowsAddedHelp")}</Typography>
                </Box>
              } />
              <FormControlLabel value="list" control={<Radio />} sx={{ alignItems: "flex-start", mt: 0.5 }} label={
                <Box sx={{ pt: 1 }}>
                  {t("survey.table.rowsOfList")}
                  <Typography variant="body2" color="text.secondary">{t("survey.table.rowsHelp")}</Typography>
                </Box>
              } />
            </RadioGroup>
          </FormControl>
          {ofList && (
            <TextField select label={t("survey.table.rows")} value={listName} onChange={(e) => setListName(e.target.value)}>
              <MenuItem value={NEW_LIST}>{t("survey.add.newList")}</MenuItem>
              {design.lists.filter((l) => !l.external && l.items.length > 0).map((l) => (
                <MenuItem key={l.name} value={l.name}>
                  {textIn(l.label, language, design.languages) || l.name} ({l.items.length})
                </MenuItem>
              ))}
            </TextField>
          )}
          {ofList && listName === NEW_LIST && (
            <TextField label={t("survey.add.answers")} value={lines} onChange={(e) => setLines(e.target.value)} multiline minRows={4}
              error={bad.length > 0} helperText={answersHelp(t, bad)} slotProps={{ htmlInput: { lang: language } }} />
          )}
          {problem}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{t("common.cancel")}</Button>
        <Button variant="contained" disabled={!ready || busy} onClick={() => void add()}>
          {t("survey.add.add")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** A new answer list: its name and its answers, one per line. Made anew each time; closes once the list is saved */
function AddListDialog({ w, onClose, onAdd }: { w: Words; onClose: () => void; onAdd: (op: SurveyOperation) => Promise<AddResult> }) {
  const { t, language } = w;
  const edit = useContext(EditContext);
  const [label, setLabel] = useState("");
  const [lines, setLines] = useState("");
  const submit = useSubmit(onClose);
  const dirty = label.trim() !== "" || lines.trim() !== "";
  useDraft(dirty);
  // A list keeps at least one answer (the server refuses an empty one)
  const { items, bad } = itemsFromLines(lines, language);
  const ready = label.trim() !== "" && items.length > 0 && bad.length === 0 && !submit.busy;
  const add = () => {
    if (ready) void submit.run(onAdd({ op: "addList", label: { [language]: label.trim() }, items }));
  };
  return (
    <Dialog open onClose={submit.busy ? undefined : closeUnlessDraft(onClose, dirty)} aria-labelledby="add-list-title" maxWidth="sm" fullWidth>
      <DialogTitle id="add-list-title">{t("survey.list.addTitle")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField autoFocus label={t("survey.edit.list")} value={label} onChange={(e) => setLabel(e.target.value)}
            helperText={edit ? writtenIn(edit, t) : undefined} slotProps={{ htmlInput: { lang: language } }}
            onKeyDown={(e) => { if (enterPressed(e)) { e.preventDefault(); add(); } }} />
          <TextField label={t("survey.add.answers")} value={lines} onChange={(e) => setLines(e.target.value)} multiline minRows={4}
            error={bad.length > 0} helperText={answersHelp(t, bad)} slotProps={{ htmlInput: { lang: language } }} />
          {submit.problem}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submit.busy}>{t("common.cancel")}</Button>
        <Button variant="contained" disabled={!ready} onClick={add}>
          {t("survey.add.add")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** Before a change is saved: what it deletes, and what it does to the plots already collected */
function ConfirmChangeDialog({ w, pending, busy, onCancel, onConfirm }: {
  w: Words;
  pending: PendingChange | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = w;
  const questionLabel = (name: string) => {
    const q = w.questions.get(name);
    return `${(q && textIn(q.label, w.language, w.design.languages)) || name} (${name})`;
  };
  const tableLabel = (name: string) => {
    const table = w.design.pages.flatMap((p) => p.items).find((i): i is DesignTable => i.kind === "table" && i.name === name);
    return `${(table && textIn(table.label, w.language, w.design.languages)) || name} (${name})`;
  };
  const listLabel = (name: string) => {
    const list = w.lists.get(name);
    return (list && textIn(list.label, w.language, w.design.languages)) || name;
  };
  const itemLabel = (list: string, code: string) => {
    const item = listOptions(w.lists.get(list)?.items ?? []).find((i) => i.code === code);
    return `${(item && textIn(item.label, w.language, w.design.languages)) || code} (${code})`;
  };
  const effects = pending?.impact.effects ?? [];
  const effectWords = (e: SurveyEffect): string | undefined => {
    switch (e.kind) {
      case "newQuestions":
        return t("survey.confirm.newQuestions");
      case "questionDeleted":
        return t("survey.confirm.questionDeleted", { question: questionLabel(e.question), count: e.answered });
      case "answersLeft":
        return e.name !== undefined
          ? t("survey.confirm.renamed", { question: questionLabel(e.question), name: e.name, count: e.answered })
          : t("survey.confirm.typeChanged", { question: questionLabel(e.question), count: e.answered });
      case "codesUnmatched":
        return t("survey.confirm.codesUnmatched", { question: questionLabel(e.question), list: listLabel(e.list), count: e.chosen });
      case "tableDeleted":
        return t("survey.confirm.tableDeleted", { table: tableLabel(e.table), count: e.answered });
      case "itemDeleted":
        return t("survey.confirm.itemDeleted", { code: itemLabel(e.list, e.code), list: listLabel(e.list), count: e.chosen });
      case "nowRequired":
        return t("survey.confirm.nowRequired", { question: questionLabel(e.question), count: e.unanswered });
      case "hiddenAnswers":
        return t("survey.confirm.hiddenAnswers", { question: questionLabel(e.question), count: e.answered });
      case "ruleFlags":
        return e.checked === 0
          ? t("survey.confirm.ruleNone", { question: questionLabel(e.question) })
          : t("survey.confirm.ruleFlags", { question: questionLabel(e.question), count: e.flagged, checked: e.checked });
    }
  };
  return (
    // The keyboard goes back where it was by the change itself (keepFocus): the button may have moved or gone
    <Dialog open={pending !== null} onClose={onCancel} aria-labelledby="confirm-change-title" maxWidth="sm" fullWidth disableRestoreFocus>
      <DialogTitle id="confirm-change-title">
        {pending?.undo ? t(pending.undo.undone ? "survey.undo.redoTitle" : "survey.undo.title") : pending?.what !== undefined ? t("survey.confirm.deleteTitle") : t("survey.confirm.title")}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={1.5}>
          {pending?.undo && <DialogContentText>{t(pending.undo.undone ? "survey.undo.redoText" : "survey.undo.text", { what: pending.undo.what })}</DialogContentText>}
          {pending?.what !== undefined && <DialogContentText>{t("survey.confirm.delete", { what: pending.what })}</DialogContentText>}
          {effects.length > 0 && (
            <Alert severity="warning">
              <Typography sx={{ mb: 1 }}>{t("survey.confirm.effects", { plots: pending?.impact.plots ?? 0 })}</Typography>
              <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                {effects.map((e, i) => (
                  <Typography component="li" variant="body2" key={i}>
                    {effectWords(e)}
                    {e.kind === "ruleFlags" && e.examples.length > 0 && (
                      <Box component="span" sx={{ display: "block", overflowWrap: "anywhere" }}>
                        {t("survey.confirm.ruleExamples", { plots: e.examples.join(", ") + (e.flagged > e.examples.length ? ", …" : "") })}
                      </Box>
                    )}
                  </Typography>
                ))}
              </Box>
              {/* A question or table deleted says it already */}
              {effects.some((e) => e.kind === "itemDeleted") && !effects.some((e) => e.kind === "questionDeleted" || e.kind === "tableDeleted") && (
                <Typography variant="body2" sx={{ mt: 1 }}>{t("survey.confirm.copy")}</Typography>
              )}
            </Alert>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>{t("common.cancel")}</Button>
        <Button variant="contained" color={pending?.what !== undefined ? "error" : "primary"} disabled={busy} onClick={onConfirm}>
          {pending?.undo ? t(pending.undo.undone ? "survey.undo.redo" : "survey.undo.undo") : pending?.what !== undefined ? t("survey.edit.delete") : t("survey.confirm.save")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** A list's answers in one line, the first ones only */
function answersText(w: Words, items: DesignListItem[]): string {
  const shown = items.slice(0, INLINE_ANSWERS).map((i) => textIn(i.label, w.language, w.design.languages) || i.code);
  const more = items.length - shown.length;
  return more > 0 ? `${shown.join(", ")} ${w.t("survey.moreItems", { count: more })}` : shown.join(", ");
}
