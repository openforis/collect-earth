// The AI review of a whole survey in the designer (docs/plans/2026-12-08-survey-review.md, stage 1). POST reviews the
// survey served: it is sent to the model in parts (src/ai/surveyReview.ts), all in one run of the AI assistant; each
// finding is kept only when it names something of the survey, and its change only when it is one the designer makes
// (a text, a rule, a show-when, required, an item added), checked as a coordinator's on the survey reviewed and tried
// on the plots collected (tried, as the designer's other help). Nothing is saved to the survey here: the coordinator
// applies a change in the designer, which saves it as any change. GET gives the project's last review.
import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { aiAvailable } from '../ai/available.js';
import { AI_LANGUAGES, type AiLanguage } from '../ai/prompts.js';
import { REVIEW_TIMEOUT_MS, type AiRunService, type HelpCall, type ReviewCallOutcome } from '../ai/service.js';
import { conditionOfModel, MAX_CODE_LENGTH, MAX_ITEM_DESCRIPTION, MAX_ITEM_LABEL, plain, ruleOfModel, translatedText } from '../ai/surveyHelp.js';
import {
  askParts,
  MAX_ASK_FINDINGS,
  MAX_ASK_REQUEST,
  MAX_FINDINGS,
  MAX_PART_FINDINGS,
  REVIEW_CATEGORIES,
  REVIEW_IMPORTANCE,
  reviewOutline,
  reviewParts,
  type ReviewPart,
  salvageFindings,
  SURVEY_ASK_SCHEMA,
  SURVEY_REVIEW_SCHEMA,
  surveyAskSystem,
  surveyAskTurn,
  surveyReviewSystem,
  surveySummarySystem,
  surveySummaryTurn,
  SURVEY_SUMMARY_SCHEMA,
  SUMMARY_OUTPUT_TOKENS,
  MAX_SUMMARY_CHARS,
  surveyReviewTurn,
} from '../ai/surveyReview.js';
import { readCep } from '../cep.js';
import type { Config } from '../config.js';
import { requireProjectMembership } from '../plugins/projectAuth.js';
import type { Store } from '../store/store.js';
import { AI_INTERRUPTED } from '../types.js';
import { checkSurvey } from '../survey/check.js';
import { surveyDesign } from '../survey/design.js';
import { MAX_TEXT } from '../survey/edit.js';
import type { ImpactRecord } from '../survey/impact.js';
import type {
  DesignList,
  DesignListItem,
  DesignQuestion,
  DesignTable,
  ReviewAbout,
  ReviewCategory,
  ReviewChange,
  ReviewFinding,
  SurveyDesign,
  SurveyAskAnswer,
  SurveyLastReviewAnswer,
  SurveyOperation,
  SurveyProblem,
  SurveyReviewAnswer,
  SurveyReviewRunning,
  WordTarget,
} from '../wire/survey.js';
import { NOT_ENABLED, SESSION_REQUIRED, sendOneCallRefusal, UNAVAILABLE } from './ai.js';
import { FAILURE_MESSAGES } from '../ai/run.js';
import { revisionOf } from './surveyDesign.js';
import { questionsOf, tried } from './surveyHelp.js';

const bad = (reason: string) => ({ error: 'bad_request', reason });
/** The longest text of a finding kept */
const MAX_FINDING_TEXT = 400;
/**
 * The output tokens of one part's call, its thinking included: 25 findings are some 3,000 to 4,000, and the model's
 * (medium) thinking on a part in four languages can be as many again, which 8,192 did not always leave room for. At
 * Flash's speed 16,384 are written within the deadline; a model that keeps writing is cut there, and the findings
 * written whole are kept (salvageFindings) rather than asked again.
 */
export const PART_OUTPUT_TOKENS = 16_384;
/** The runs looked through for the last review */
const RUNS_LOOKED_AT = 50;
/** The output tokens of a request's call (more once when the model's thinking used them all) */
const ASK_OUTPUT_TOKENS = 12_288;
/** A request sends the whole survey: Gemini took more than the help's 90 s (504) on the multipurpose template */
const ASK_TIMEOUT_MS = 170_000;

const allItems = (items: readonly DesignListItem[]): DesignListItem[] => items.flatMap((i) => [i, ...allItems(i.items)]);
const same = (a: string | undefined, b: string) => (a ?? '').replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();

/** The survey reviewed, what the findings can name in it, and what their changes are tried on */
export interface Reviewed {
  design: SurveyDesign;
  survey: Buffer;
  records: readonly ImpactRecord[];
  problems: SurveyProblem[];
  surveyLanguage: string;
  /** Questions and tables by name; the ones the form asks (what a rule, a show-when or required can be given to) */
  nodes: Map<string, DesignQuestion | DesignTable>;
  shown: Set<number>;
}

export function reviewed(design: SurveyDesign, survey: Buffer, records: readonly ImpactRecord[], surveyLanguage: string): Reviewed {
  // A name is a question's own in its table only (two tables can each have a "coverage"): a column is named
  // table/column, as the parts sent give it ("ref"); a name alone only when one question or table has it
  const nodes = new Map<string, DesignQuestion | DesignTable>();
  const byName = new Map<string, Array<DesignQuestion | DesignTable>>();
  const add = (node: DesignQuestion | DesignTable) => byName.set(node.name, [...(byName.get(node.name) ?? []), node]);
  const shown = new Set<number>();
  const asked = (q: DesignQuestion) => !q.fixed && !q.formulas && !q.hidden && !q.key;
  const inTables = new Set<number>();
  for (const item of design.pages.flatMap((p) => p.items)) {
    if (item.kind === 'table') {
      add(item);
      shown.add(item.id);
      for (const c of item.columns) {
        inTables.add(c.id);
        add(c);
        nodes.set(`${item.name}/${c.name}`, c);
        if (asked(c)) shown.add(c.id);
      }
    } else if (asked(item)) shown.add(item.id);
  }
  for (const q of questionsOf(design)) if (!inTables.has(q.id) && !(byName.get(q.name) ?? []).includes(q)) add(q);
  for (const [name, all] of byName) if (all.length === 1) nodes.set(name, all[0]!);
  return { design, survey, records, problems: checkSurvey(survey), surveyLanguage, nodes, shown };
}

/** What a finding of the model names, in the survey; null when it names nothing of it */
function aboutOf(raw: unknown, r: Reviewed): ReviewAbout | null {
  const a = (raw ?? {}) as { kind?: unknown; name?: unknown; check?: unknown; code?: unknown };
  const name = typeof a.name === 'string' ? a.name.trim() : '';
  switch (a.kind) {
    case 'survey':
      return { kind: 'survey' };
    case 'card':
      return [...r.design.pages, ...r.design.emptyPages].some((p) => p.name === name) ? { kind: 'page', name } : null;
    case 'question':
    case 'table': {
      const node = r.nodes.get(name);
      return node ? { kind: 'node', id: node.id, name: node.name } : null;
    }
    case 'check': {
      const node = r.nodes.get(name);
      const n = typeof a.check === 'number' && Number.isInteger(a.check) ? a.check - 1 : -1;
      return node && node.kind === 'question' && n >= 0 && n < node.rules.length ? { kind: 'rule', id: node.id, name: node.name, index: n } : null;
    }
    case 'list':
      return r.design.lists.some((l) => l.name === name && !l.external) ? { kind: 'list', name } : null;
    case 'item': {
      const list = r.design.lists.find((l) => l.name === name && !l.external);
      const code = typeof a.code === 'string' ? a.code.trim() : '';
      return list && allItems(list.items).some((i) => i.code === code) ? { kind: 'item', list: name, code } : null;
    }
    default:
      return null;
  }
}

/** A text of what a finding is about, as the survey has it now, and where a new one is written */
function textOf(about: ReviewAbout, part: 'label' | 'help' | 'message', language: string, r: Reviewed): { target: WordTarget; current: string } | null {
  const node = (id: number) => [...r.nodes.values()].find((n) => n.id === id);
  switch (about.kind) {
    case 'survey':
      return part === 'label' ? { target: { kind: 'title' }, current: r.design.title[language] ?? '' } : null;
    case 'page': {
      const page = [...r.design.pages, ...r.design.emptyPages].find((p) => p.name === about.name);
      return page && part === 'label' ? { target: { kind: 'page', name: about.name }, current: page.label[language] ?? '' } : null;
    }
    case 'node': {
      const n = node(about.id);
      return n && part !== 'message' ? { target: { kind: 'node', id: about.id }, current: (part === 'label' ? n.label : n.help)[language] ?? '' } : null;
    }
    case 'rule': {
      const n = node(about.id);
      return n?.kind === 'question' && part === 'message' ? { target: { kind: 'rule', node: about.id, index: about.index }, current: n.rules[about.index]?.message[language] ?? '' } : null;
    }
    case 'list': {
      const list = r.design.lists.find((l) => l.name === about.name);
      return list && part === 'label' ? { target: { kind: 'list', name: about.name }, current: list.label[language] ?? '' } : null;
    }
    case 'item': {
      const item = allItems(r.design.lists.find((l) => l.name === about.list)?.items ?? []).find((i) => i.code === about.code);
      return item && part !== 'message' ? { target: { kind: 'item', list: about.list, code: about.code }, current: (part === 'label' ? item.label : item.help)[language] ?? '' } : null;
    }
  }
}

/**
 * The model's change as the designer's operations, for what the finding is about: null when it is none of the changes
 * the review may propose there, or changes nothing. Checked after (tried).
 */
function operationsOf(raw: unknown, about: ReviewAbout, r: Reviewed): Omit<ReviewChange, 'effects'> | null {
  const c = (raw ?? {}) as Record<string, unknown>;
  // A rule and a condition come as JSON text (an object is taken too); an item's fields beside them (or in "item")
  const json = (v: unknown): unknown => {
    if (typeof v !== 'string') return v;
    try {
      return JSON.parse(v);
    } catch {
      return null;
    }
  };
  const itemOf = (c.item ?? c) as Record<string, unknown>;
  const answer = c.answer ?? c.required;
  const question = about.kind === 'node' ? [...r.nodes.values()].find((n) => n.id === about.id) : undefined;
  const askedQuestion = question?.kind === 'question' && r.shown.has(question.id) ? question : undefined;
  switch (c.kind) {
    case 'text': {
      const part = c.part === 'label' ? 'label' : c.part === 'description' ? 'help' : c.part === 'message' ? 'message' : null;
      const language = typeof c.language === 'string' && r.design.languages.includes(c.language) ? c.language : null;
      if (!part || !language) return null;
      const written = translatedText(c.text, MAX_TEXT);
      const text = part === 'label' ? written.replace(/\s+/g, ' ') : written;
      const at = textOf(about, part, language, r);
      if (!at || !text || same(at.current, text)) return null;
      return { kind: 'text', operations: [{ op: 'setText', target: at.target, part, language, text }], language, before: at.current, after: text };
    }
    case 'rule': {
      const rule = askedQuestion ? ruleOfModel(json(c.rule), r.surveyLanguage) : null;
      return askedQuestion && rule ? { kind: 'rule', operations: [{ op: 'addRule', id: askedQuestion.id, rule }] } : null;
    }
    case 'shownWhen': {
      const when = conditionOfModel(json(c.when));
      return question && r.shown.has(question.id) && when ? { kind: 'shownWhen', operations: [{ op: 'setShownWhen', id: question.id, when }] } : null;
    }
    case 'required': {
      if (!askedQuestion) return null;
      const now = askedQuestion.required;
      if (answer === 'always') return now === 'always' ? null : { kind: 'required', operations: [{ op: 'setRequired', id: askedQuestion.id, required: true }] };
      if (answer === 'never') return now === 'never' ? null : { kind: 'required', operations: [{ op: 'setRequired', id: askedQuestion.id, required: false }] };
      const when = answer === 'when' ? conditionOfModel(json(c.when)) : null;
      return when ? { kind: 'required', operations: [{ op: 'setRequired', id: askedQuestion.id, required: when }] } : null;
    }
    case 'item': {
      const listName = about.kind === 'list' ? about.name : about.kind === 'item' ? about.list : null;
      const list: DesignList | undefined = listName ? r.design.lists.find((l) => l.name === listName && !l.external) : undefined;
      const i = itemOf;
      const code = typeof i.code === 'string' ? i.code.trim() : '';
      const label = translatedText(i.label, MAX_ITEM_LABEL).replace(/\s+/g, ' ');
      if (!list || !code || code.length > MAX_CODE_LENGTH || !label) return null;
      const under = typeof i.under === 'string' && i.under.trim() ? i.under.trim() : undefined;
      if (under && !allItems(list.items).some((x) => x.code === under)) return null;
      const operations: SurveyOperation[] = [{ op: 'addItem', list: list.name, item: { code, label: { [r.surveyLanguage]: label } }, ...(under ? { under } : {}) }];
      const description = translatedText(i.description, MAX_ITEM_DESCRIPTION);
      if (description) operations.push({ op: 'setText', target: { kind: 'item', list: list.name, code }, part: 'help', language: r.surveyLanguage, text: description });
      return { kind: 'item', operations, language: r.surveyLanguage, after: label };
    }
    default:
      return null;
  }
}

/**
 * A finding as the model writes it (one flat object, src/ai/surveyReview.ts FINDING: "none", "" or 0 where a field does
 * not apply) read as the nested finding the checks take; one already nested is taken as it is
 */
export function findingOfModel(raw: unknown): Record<string, unknown> {
  const f = (raw ?? {}) as Record<string, unknown>;
  if (typeof f.about !== 'string') return f;
  const given = (v: unknown) => (typeof v === 'string' && v.trim() !== '' && v !== 'none' ? v : undefined);
  const about = { kind: f.about, name: given(f.name), check: typeof f.check === 'number' && f.check > 0 ? f.check : undefined, code: given(f.code) };
  const kind = given(f.change);
  const change = kind
    ? {
        kind,
        part: given(f.part),
        language: given(f.language),
        text: f.value,
        rule: given(f.rule),
        when: given(f.when),
        answer: given(f.answer),
        code: given(f.newCode),
        label: f.value,
        description: f.description,
        under: given(f.under),
      }
    : undefined;
  return { about, category: f.category, importance: f.importance, text: f.text, ...(change ? { change } : {}) };
}

const IMPORTANCE_ORDER = { high: 0, medium: 1, low: 2 } as const;
const CATEGORY_ORDER: Record<ReviewCategory, number> = { mistake: 0, translation: 1, check: 2, relevance: 3, wording: 4, structure: 5 };

/**
 * The findings of every part answered (null: a part that got no answer), checked: each names something of the
 * survey, says something, and is said once; its change, when it has one, is tried alone on the survey reviewed (a
 * change the survey check refuses leaves the finding as advice, with why). A text is not tried: what it is written on
 * and its language are the survey's (textOf), it is never empty nor too long, and a text changes no answer and no
 * expression. A try takes some tens of milliseconds on a large survey: the server's other requests go between them.
 * The most important first, numbered.
 */
export async function reviewFindings(
  outputs: ReadonlyArray<unknown | null>,
  r: Reviewed,
  options: { perOutput?: number; prefix?: string; tried?: Map<string, ReturnType<typeof tried>> } = {},
): Promise<ReviewFinding[]> {
  const perOutput = options.perOutput ?? MAX_PART_FINDINGS;
  const prefix = options.prefix ?? 'f';
  const kept: Array<Omit<ReviewFinding, 'id'>> = [];
  const seen = new Set<string>();
  for (const output of outputs) {
    const list = (output as { findings?: unknown } | null)?.findings;
    for (const raw of (Array.isArray(list) ? list : []).slice(0, perOutput)) {
      const f = findingOfModel(raw);
      const about = aboutOf(f.about, r);
      // "<" and ">" kept: a finding quotes conditions (change_yr < base_year) and placeholders (<Forest type I>)
      const text = translatedText(f.text, MAX_FINDING_TEXT).replace(/\s+/g, ' ');
      if (!about || !text) continue;
      const category = (REVIEW_CATEGORIES as readonly string[]).includes(f.category as string) ? (f.category as ReviewCategory) : 'wording';
      const importance = (REVIEW_IMPORTANCE as readonly string[]).includes(f.importance as string) ? (f.importance as ReviewFinding['importance']) : 'medium';
      const proposed = f.change ? operationsOf(f.change, about, r) : null;
      // Said once: a text written again of the same thing in the same language (from a card's part and the checks'
      // part) is the first one's
      const op = proposed?.operations[0];
      const key = op?.op === 'setText' ? JSON.stringify(['text', op.target, op.part, op.language]) : JSON.stringify([about, proposed?.operations ?? text]);
      if (seen.has(key)) continue;
      seen.add(key);
      let change: ReviewChange | null = null;
      let refused: string | undefined;
      if (proposed?.kind === 'text') change = { ...proposed, effects: [] };
      else if (proposed) {
        // Tried once in a review: its findings are put together again after each part (options.tried)
        const triedKey = JSON.stringify(proposed.operations);
        let effects = options.tried?.get(triedKey);
        if (effects === undefined) {
          await new Promise((resolve) => setImmediate(resolve));
          effects = tried(r.survey, proposed.operations, r.records, r.problems);
          options.tried?.set(triedKey, effects);
        }
        if (typeof effects === 'string') refused = effects;
        else change = { ...proposed, effects };
      }
      kept.push({ about, category, importance, text, change, ...(refused ? { refused } : {}) });
    }
  }
  // A stable sort: within the same importance and kind, the parts' order (the form's)
  return kept
    .map((f, i) => ({ f, i }))
    .sort((a, b) => IMPORTANCE_ORDER[a.f.importance] - IMPORTANCE_ORDER[b.f.importance] || CATEGORY_ORDER[a.f.category] - CATEGORY_ORDER[b.f.category] || a.i - b.i)
    .slice(0, MAX_FINDINGS)
    .map(({ f }, i) => ({ id: `${prefix}${i + 1}`, ...f }));
}

/** A review run's result as stored: the answer so far, and what a later review of the same survey can take from it */
interface StoredReview {
  result: SurveyReviewAnswer;
  pseudonyms: Record<string, never>;
  plots: Record<string, never>;
  reuse: {
    revision: string;
    language: string;
    surveyLanguage: string;
    /** Each part by the hash of what it is asked with (reviewHashes), and the model's answer to it (null: none) */
    parts: Array<{ hash: string; output: unknown | null }>;
    summary: string | null;
    /** The hash of what the summary is asked with: kept when the same (absent: a review stored before it was) */
    outline?: string;
  };
}

/** A review left running past its deadline (and a margin) by a server that stopped: ended as interrupted */
const REVIEW_STALE_MS = REVIEW_TIMEOUT_MS + 60_000;

/**
 * How much the model thinks over a part: medium, unless a review asks otherwise (`thinking`, to compare the two on a
 * survey with known mistakes before changing it; docs/plans/2026-12-08-survey-review.md, "Faster")
 */
export type ReviewThinking = 'low' | 'medium';
export const REVIEW_THINKING: ReviewThinking = 'medium';

const hashOf = (...texts: string[]) => {
  const h = createHash('sha256');
  for (const t of texts) h.update(t).update('\u0000');
  return h.digest('hex').slice(0, 24);
};

/** The outline without its labels: the survey's names, kinds, lists and fields not asked, which checks and conditions use */
function structureOf(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(structureOf);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([k]) => k !== 'label').map(([k, v]) => [k, structureOf(v)]));
  return value;
}

/**
 * What a review's calls are asked with, as hashes: an answer is kept for a part asked with the same (docs/plans/
 * 2026-12-08-survey-review.md, "Only what changed"). A part's is its instructions (they name the languages), the
 * survey's structure (its outline without labels: a name, a kind or a list changed, every part is asked again, since
 * checks and conditions name them) and its own content; a label changed elsewhere keeps it. The summary's is its
 * instructions and the whole outline.
 */
export function reviewHashes(
  design: SurveyDesign,
  parts: readonly ReviewPart[],
  language: AiLanguage,
  surveyLanguage: string,
  thinking: ReviewThinking = REVIEW_THINKING,
): { parts: string[]; outline: string } {
  const outline = reviewOutline(design);
  // How much the model thinks is part of how it was asked (the default's answers are those kept)
  const system = `${thinking === REVIEW_THINKING ? '' : `thinking ${thinking}\n`}${surveyReviewSystem(language, surveyLanguage)}`;
  const structure = JSON.stringify(structureOf(outline));
  return {
    parts: parts.map((part) => hashOf(system, structure, JSON.stringify(part.content))),
    outline: hashOf(surveySummarySystem(language), JSON.stringify(outline)),
  };
}

/** A review that stopped before every part was reviewed: those parts said failed, with why it stopped */
function stopped(answer: SurveyReviewAnswer, reuse: StoredReview['reuse'] | null, code: string): SurveyReviewAnswer {
  const failedAlready = new Set((answer.partFailures ?? []).map((f) => f.part));
  const notReviewed = (reuse?.parts ?? []).flatMap((p, i) => (p.output === null && !failedAlready.has(i + 1) ? [{ part: i + 1, failed: code }] : []));
  const { pendingParts: _pending, ...rest } = answer;
  return {
    ...rest,
    failedParts: answer.failedParts + (answer.pendingParts ?? 0),
    partFailures: [...(answer.partFailures ?? []), ...notReviewed].sort((a, b) => a.part - b.part),
  };
}

export async function registerSurveyReviewRoutes(app: FastifyInstance, store: Store, config: Config, options: { runs: AiRunService }): Promise<void> {
  const admin = { preHandler: requireProjectMembership(store, 'admin') };
  const { runs } = options;

  /** The survey served, read; or the refusal sent */
  async function served(projectId: string, reply: FastifyReply): Promise<{ survey: Buffer; design: SurveyDesign } | null> {
    const cep = await store.getCep(projectId);
    if (!cep) {
      await reply.code(404).send({ error: 'no_project_file', reason: 'Upload the project file first.' });
      return null;
    }
    try {
      const files = readCep(cep);
      const survey = Buffer.from(files.entries.get(files.surveyPath)!);
      return { survey, design: surveyDesign(survey) };
    } catch {
      // A project file or a survey that cannot be read (CepError, or the survey's own reading)
      await reply.code(409).send({ error: 'survey_unreadable', reason: 'The survey of the project file cannot be read.' });
      return null;
    }
  }

  /**
   * The project's review on its way, else its last one with something reviewed (one interrupted is kept, its parts not
   * reviewed said failed); and the newest one's failure when it reviewed nothing. A review left running past its
   * deadline by a server that stopped is ended here as interrupted (one run at a time in a project: it is the one).
   */
  async function lastReview(projectId: string): Promise<SurveyLastReviewAnswer> {
    const now = Date.now();
    const runsSeen = (await store.listAiRuns(projectId, RUNS_LOOKED_AT)).filter((x) => x.kind === 'survey_review');
    const newest = runsSeen[0];
    if (newest?.status === 'running' && newest.startedAt < now - REVIEW_STALE_MS && !runs.isRunningHere(newest.id)) {
      await store.failStaleAiRuns(projectId, now - REVIEW_STALE_MS, AI_INTERRUPTED.code, AI_INTERRUPTED.message, now);
      return lastReview(projectId);
    }
    let review: SurveyReviewAnswer | null = null;
    let running: SurveyReviewRunning | null = null;
    let failed: SurveyLastReviewAnswer['failed'] = null;
    for (const [n, run] of runsSeen.entries()) {
      const row = await store.getAiRun(projectId, run.id);
      const stored = (row?.result ?? null) as Partial<StoredReview> | null;
      const answer = stored?.result ?? null;
      if (run.status === 'running') {
        review = answer;
        running = { startedAt: run.startedAt, startedBy: run.startedBy, parts: answer?.parts ?? 0, done: answer ? answer.parts - (answer.pendingParts ?? 0) : 0 };
        break;
      }
      const reviewedParts = answer ? answer.parts - answer.failedParts - (answer.pendingParts ?? 0) : 0;
      if (answer && reviewedParts > 0) {
        review = answer.pendingParts ? stopped(answer, stored?.reuse ?? null, run.errorCode ?? AI_INTERRUPTED.code) : answer;
        break;
      }
      if (n === 0 && run.status === 'failed') {
        const status = answer?.partFailures?.find((f) => f.status !== undefined)?.status;
        failed = { code: run.errorCode ?? 'server_error', reason: row?.error ?? FAILURE_MESSAGES.server_error, ...(status !== undefined ? { modelStatus: status } : {}), at: run.finishedAt ?? run.startedAt };
      }
    }
    let current = false;
    if (review) {
      const cep = await store.getCep(projectId);
      if (cep) {
        try {
          const files = readCep(cep);
          current = revisionOf(files.entries.get(files.surveyPath)!) === review.revision;
        } catch {
          current = false;
        }
      }
    }
    return { review, current, running, failed };
  }

  app.post('/v1/projects/:pid/survey/review', admin, async (request: FastifyRequest, reply: FastifyReply) => {
    const { projectId, userId } = request.membership!;
    if (!userId) return reply.code(403).send(SESSION_REQUIRED);
    const [settings, enabled] = await Promise.all([store.getSettings(), store.isAiEnabled(projectId)]);
    if (!aiAvailable(config, settings) || !runs.hasClient) return reply.code(409).send(UNAVAILABLE);
    if (!enabled) return reply.code(409).send(NOT_ENABLED);
    const body = (request.body ?? {}) as Record<string, unknown>;
    const language = (AI_LANGUAGES as readonly string[]).includes(body.language as string) ? (body.language as AiLanguage) : null;
    if (!language) return reply.code(400).send(bad(`language must be one of ${AI_LANGUAGES.join(', ')}`));
    const read = await served(projectId, reply);
    if (!read) return reply;
    const { survey, design } = read;
    const surveyLanguage = typeof body.surveyLanguage === 'string' && design.languages.includes(body.surveyLanguage) ? body.surveyLanguage : design.languages[0]!;
    const { parts, left } = reviewParts(design);
    if (parts.length === 0) return reply.code(409).send({ error: 'nothing_to_review', reason: 'The survey asks nothing yet: add a question first.' });
    await runs.failStale(projectId);
    // The parts asked as the last review asked them keep its answers, and only the others are asked: after a review
    // that stopped before the end (interrupted, or parts that failed), and after a change of the survey. A review of the
    // survey as the last one reviewed it whole, or one asked `fresh`, asks every part.
    const before = await lastReview(projectId);
    if (before.running) return sendOneCallRefusal(reply, { limit: 'busy' }, settings);
    const revision = revisionOf(survey);
    const reuse = body.fresh === true ? null : await reusable(projectId, revision, language, surveyLanguage);
    const thinking: ReviewThinking = body.thinking === 'low' || body.thinking === 'medium' ? body.thinking : REVIEW_THINKING;
    const hashed = reviewHashes(design, parts, language, surveyLanguage, thinking);
    const hashes = hashed.parts;
    const kept = hashes.map((hash) => reuse?.parts.find((p) => p.hash === hash && p.output !== null)?.output ?? null);
    const reusedParts = kept.filter((k) => k !== null).length;
    // Its outline the same (not a label changed): the summary too
    const keptSummary = reuse && reuse.outline === hashed.outline ? reuse.summary : null;
    const outline = reviewOutline(design);
    const system = surveyReviewSystem(language, surveyLanguage);
    const calls: Array<HelpCall | null> = parts.map((part, i) =>
      kept[i] !== null ? null : { system, turn: surveyReviewTurn(outline, part), schema: SURVEY_REVIEW_SCHEMA, maxOutputTokens: PART_OUTPUT_TOKENS, withoutSchemaIfRefused: true, salvage: salvageFindings, thinking },
    );
    // And the survey summed up, from its outline, in the same run (last): none when that call fails
    calls.push(keptSummary !== null ? null : { system: surveySummarySystem(language), turn: surveySummaryTurn(outline), schema: SURVEY_SUMMARY_SCHEMA, maxOutputTokens: SUMMARY_OUTPUT_TOKENS });
    const records = (await store.listRecordSummaries(projectId)) as ImpactRecord[];
    const r = reviewed(design, survey, records, surveyLanguage);
    const triedOnce = new Map<string, ReturnType<typeof tried>>();
    const startedAt = Date.now();
    const build = async (ended: ReadonlyArray<ReviewCallOutcome | null>): Promise<StoredReview> => {
      const outputs = parts.map((_, i) => kept[i] ?? ended[i]?.json ?? null);
      const summary = keptSummary ?? (plain((ended[parts.length]?.json as { summary?: unknown } | null)?.summary, MAX_SUMMARY_CHARS) || null);
      const failures = parts.map((_, i) => (kept[i] === null ? (ended[i]?.failure ?? null) : null));
      const pending = parts.filter((_, i) => kept[i] === null && ended[i] === null).length;
      return {
        result: {
          revision,
          reviewedAt: startedAt,
          surveyLanguage,
          summary,
          findings: await reviewFindings(outputs, r, { tried: triedOnce }),
          parts: parts.length,
          failedParts: failures.filter((f) => f !== null).length,
          partFailures: failures.flatMap((f, i) => (f ? [{ part: i + 1, ...f }] : [])),
          leftParts: left,
          ...(pending > 0 ? { pendingParts: pending } : {}),
          ...(reusedParts > 0 ? { reusedParts } : {}),
        },
        pseudonyms: {},
        plots: {},
        reuse: { revision, language, surveyLanguage, parts: hashes.map((hash, i) => ({ hash, output: outputs[i] ?? null })), summary, outline: hashed.outline },
      };
    };
    const out = await runs.startSurveyReview(projectId, userId, settings, {
      calls,
      update: build,
      end: async (ended) => {
        const result = await build(ended);
        // Every part failed (the summary alone may have answered): no review, said as a failure of the model
        const nothing = result.reuse.parts.every((p) => p.output === null);
        const first = parts.map((_, i) => ended[i]?.failure ?? null).find((f) => f !== null) ?? { failed: 'invalid_answer' as const };
        return { result, failed: nothing ? first : null };
      },
    });
    if (!out.ok) return sendOneCallRefusal(reply, out, settings);
    return reply.code(202).header('cache-control', 'no-store').send(await lastReview(projectId));
  });

  /**
   * What a new review, in these languages, takes from the last one (its parts' answers by hash): the last one stopped
   * before the end, or the survey changed since. Of the survey as it reviewed it whole: nothing (reviewed afresh).
   */
  async function reusable(projectId: string, revision: string, language: string, surveyLanguage: string): Promise<StoredReview['reuse'] | null> {
    const last = (await store.listAiRuns(projectId, RUNS_LOOKED_AT)).find((x) => x.kind === 'survey_review');
    if (!last || last.status === 'running') return null;
    const reuse = ((await store.getAiRun(projectId, last.id))?.result as Partial<StoredReview> | null)?.reuse;
    if (!reuse || reuse.language !== language || reuse.surveyLanguage !== surveyLanguage || !reuse.parts.some((p) => p.output !== null)) return null;
    const whole = reuse.parts.every((p) => p.output !== null);
    return reuse.revision === revision && whole ? null : reuse;
  }

  app.post('/v1/projects/:pid/survey/ask', admin, async (request: FastifyRequest, reply: FastifyReply) => {
    const { projectId, userId } = request.membership!;
    if (!userId) return reply.code(403).send(SESSION_REQUIRED);
    const [settings, enabled] = await Promise.all([store.getSettings(), store.isAiEnabled(projectId)]);
    if (!aiAvailable(config, settings) || !runs.hasClient) return reply.code(409).send(UNAVAILABLE);
    if (!enabled) return reply.code(409).send(NOT_ENABLED);
    const body = (request.body ?? {}) as Record<string, unknown>;
    const language = (AI_LANGUAGES as readonly string[]).includes(body.language as string) ? (body.language as AiLanguage) : null;
    if (!language) return reply.code(400).send(bad(`language must be one of ${AI_LANGUAGES.join(', ')}`));
    const asked = typeof body.text === 'string' ? plain(body.text, MAX_ASK_REQUEST + 1) : '';
    if (!asked || asked.length > MAX_ASK_REQUEST) return reply.code(400).send(bad(`text: what to change, at most ${MAX_ASK_REQUEST} characters`));
    const read = await served(projectId, reply);
    if (!read) return reply;
    const { survey, design } = read;
    const surveyLanguage = typeof body.surveyLanguage === 'string' && design.languages.includes(body.surveyLanguage) ? body.surveyLanguage : design.languages[0]!;
    const { parts, partial } = askParts(design);
    if (parts.length === 0) return reply.code(409).send({ error: 'nothing_to_review', reason: 'The survey asks nothing yet: add a question first.' });
    await runs.failStale(projectId);
    const out = await runs.surveyHelp(
      projectId,
      userId,
      { system: surveyAskSystem(language, surveyLanguage), turn: surveyAskTurn(reviewOutline(design), parts, asked), schema: SURVEY_ASK_SCHEMA, maxOutputTokens: ASK_OUTPUT_TOKENS, withoutSchemaIfRefused: true, timeoutMs: ASK_TIMEOUT_MS },
      settings,
    );
    if (!out.ok) return sendOneCallRefusal(reply, out, settings);
    const records = (await store.listRecordSummaries(projectId)) as ImpactRecord[];
    const findings = await reviewFindings([out.json], reviewed(design, survey, records, surveyLanguage), { perOutput: MAX_ASK_FINDINGS, prefix: 'a' });
    const answer: SurveyAskAnswer = { revision: revisionOf(survey), request: asked, reply: plain((out.json as { reply?: unknown }).reply, 600), findings, partial };
    return reply.header('cache-control', 'no-store').send(answer);
  });

  app.get('/v1/projects/:pid/survey/review', admin, async (request: FastifyRequest, reply: FastifyReply) => {
    const { projectId, userId } = request.membership!;
    if (!userId) return reply.code(403).send(SESSION_REQUIRED);
    return reply.header('cache-control', 'no-store').send(await lastReview(projectId));
  });
}
