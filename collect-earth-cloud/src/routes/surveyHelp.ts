// The survey designer's help from the AI assistant (docs/plans/2026-11-18-survey-designer.md, stage 4b): a rule
// described in words, rules suggested, a message translated, an advanced condition or formula explained; since
// 4 December 2026 also show-whens (from words, suggested), a list's items (suggested, reviewed, described) and a
// question's description. The model is
// sent the survey's structure only (src/ai/surveyHelp.ts); every rule it answers is checked as a coordinator's
// (SurveyEdit) and tried on the plots collected (surveyImpact) before the coordinator sees it, and is only offered:
// nothing is saved here.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { aiAvailable } from '../ai/available.js';
import { AI_LANGUAGES, type AiLanguage } from '../ai/prompts.js';
import type { AiRunService } from '../ai/service.js';
import {
  conditionOfModel,
  DESCRIBE_SCHEMA,
  describeSystem,
  describeTurn,
  DESCRIPTION_SCHEMA,
  descriptionSystem,
  descriptionTurn,
  EXPLAIN_SCHEMA,
  explainSystem,
  explainTurn,
  helpList,
  helpQuestion,
  helpStructure,
  ITEM_DESCRIPTIONS_SCHEMA,
  itemDescriptionsSystem,
  itemDescriptionsTurn,
  ITEMS_SCHEMA,
  itemsSystem,
  itemsTurn,
  MAX_CODE_LENGTH,
  MAX_DESCRIPTION,
  MAX_EXPLAIN,
  MAX_ITEM_DESCRIPTION,
  MAX_ITEM_LABEL,
  MAX_ITEM_SUGGESTIONS,
  MAX_ITEMS_DESCRIBED,
  MAX_REQUEST,
  MAX_SUGGESTIONS,
  MAX_TEXTS_CHARS,
  MAX_TEXTS_PER_CALL,
  MAX_WHY_TEXT,
  plain,
  RELEVANCE_SCHEMA,
  relevanceSystem,
  relevanceTurn,
  REVIEW_SCHEMA,
  reviewSystem,
  reviewTurn,
  ruleOfModel,
  SUGGEST_RELEVANCE_SCHEMA,
  suggestRelevanceSystem,
  suggestRelevanceTurn,
  translatedText,
  SUGGEST_SCHEMA,
  suggestSystem,
  suggestTurn,
  TRANSLATE_SCHEMA,
  TRANSLATE_TEXTS_SCHEMA,
  translateSystem,
  translateTextsSystem,
  translateTextsTurn,
  translateTurn,
  translationsOfModel,
  calculatedOfModel,
  caseOfModel,
  examplesOfModel,
  MAX_CASES,
  WRITE_CALCULATED_SCHEMA,
  writeCalculatedSystem,
  writeCalculatedTurn,
  WRITE_QUESTIONS_SCHEMA,
  writeQuestionsSystem,
  writeQuestionsTurn,
  typedRows,
  type CalculatedTarget,
} from '../ai/surveyHelp.js';
import { CepError, readCep, type CepFiles } from '../cep.js';
import type { Config } from '../config.js';
import { requireProjectMembership } from '../plugins/projectAuth.js';
import type { Store } from '../store/store.js';
import { checkSurvey, newProblems } from '../survey/check.js';
import { surveyDesign } from '../survey/design.js';
import { MAX_TEXT, slugName, SurveyEdit, SurveyEditError, uniqueName } from '../survey/edit.js';
import { surveyImpact, type ImpactRecord } from '../survey/impact.js';
import { proposeQuestions } from '../survey/writeQuestions.js';
import { revisionOf } from './surveyDesign.js';
import type {
  ConditionRows,
  DesignList,
  DesignListItem,
  DesignQuestion,
  DesignTable,
  NewRule,
  SuggestedItem,
  SuggestedRelevance,
  SuggestedRule,
  SurveyDesign,
  SurveyEffect,
  NewFormula,
  QuestionType,
  SurveyHelpAnswer,
  SurveyOperation,
  SurveyProblem,
} from '../wire/survey.js';
import { NOT_ENABLED, SESSION_REQUIRED, sendOneCallRefusal, UNAVAILABLE } from './ai.js';

/**
 * The calculated attribute's call: more room than the other help's, since its thinking can take the 8,192 output
 * tokens before the answer (and asked again with more, it ran past the help's 90 s: "classes of 500 m" on Demo 2)
 */
const WRITE_CALCULATED_TIMEOUT_MS = 120_000;
// With low thinking: the rules it needs are written in the prompt (an earlier year's value, the labels' lookup text,
// the IPCC conversion), and "the IPCC conversion in 2024, as a choice" thought through all 16,384 output tokens at
// medium (twice, 107 and 111 s on Demo 2) and gave nothing

/**
 * The model's examples for a calculated attribute as it would be: its row's answers (its own table's and the plot's)
 * and the rows of the tables its cases read, only the answers its cases use
 */
function examplesOf(design: SurveyDesign, q: DesignQuestion, raw: unknown) {
  const tables = design.pages.flatMap((p) => p.items).filter((i): i is DesignTable => i.kind === 'table');
  const ownTable = tables.find((t) => t.columns.some((c) => c.id === q.id));
  const plot = [...design.pages.flatMap((p) => p.items).filter((i): i is DesignQuestion => i.kind === 'question'), ...design.fromPlotFile, ...design.calculated, ...design.hidden];
  const uses = new Set(q.uses);
  const own = new Map<string, QuestionType>();
  for (const x of [...plot, ...(ownTable?.columns ?? [])]) if (uses.has(x.name)) own.set(x.name, x.type);
  const read = new Map(tables.filter((t) => uses.has(t.name)).map((t) => [t.name, new Map(t.columns.filter((c) => uses.has(c.name)).map((c) => [c.name, c.type]))]));
  return examplesOfModel(raw, own, read);
}

const bad = (reason: string) => ({ error: 'bad_request', reason });
const isString = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= max;
const LANGUAGE = /^[a-z]{2,3}(_[A-Z]{2})?$/;

/** Every question of the survey, a table's columns among them */
export function questionsOf(design: SurveyDesign): DesignQuestion[] {
  return [
    ...design.pages.flatMap((p) => p.items.flatMap((i) => (i.kind === 'table' ? i.columns : [i]))),
    ...design.fromPlotFile,
    ...design.calculated,
    ...design.hidden,
  ];
}

/** A change checked as a coordinator's on the survey, and what it does to the plots collected; the reason when it fails */
export function tried(survey: Buffer, change: SurveyOperation | readonly SurveyOperation[], records: readonly ImpactRecord[], before?: SurveyProblem[]): SurveyEffect[] | string {
  const ops = Array.isArray(change) ? [...change] : [change as SurveyOperation];
  try {
    const edit = new SurveyEdit(survey);
    for (const op of ops) edit.apply(op);
    // Only problems it brings: a survey uploaded with known ones takes rules as the save does
    if (newProblems(before ?? checkSurvey(survey), edit.problems()).length > 0) return 'The survey check refuses it.';
    return surveyImpact(survey, ops, records, edit.bytes()).effects;
  } catch (err) {
    if (err instanceof SurveyEditError) return err.message;
    throw err;
  }
}

/** A rule tried: the plots it would flag, of those where it applies */
function triedRule(survey: Buffer, id: number, rule: NewRule, records: readonly ImpactRecord[]): { flagged: number; checked: number } | string {
  const effects = tried(survey, { op: 'addRule', id, rule }, records);
  if (typeof effects === 'string') return effects;
  const effect = effects.find((e) => e.kind === 'ruleFlags');
  return effect?.kind === 'ruleFlags' ? { flagged: effect.flagged, checked: effect.checked } : { flagged: 0, checked: 0 };
}

/** A show-when tried: the plots with an answer it would hide (the same count the save's confirmation gives) */
function triedRelevance(survey: Buffer, id: number, when: ConditionRows, records: readonly ImpactRecord[]): number | string {
  const effects = tried(survey, { op: 'setShownWhen', id, when }, records);
  if (typeof effects === 'string') return effects;
  const effect = effects.find((e) => e.kind === 'hiddenAnswers');
  return effect?.kind === 'hiddenAnswers' ? effect.answered : 0;
}

/** A list's items at every level */
const allItems = (items: readonly DesignListItem[]): DesignListItem[] => items.flatMap((i) => [i, ...allItems(i.items)]);
const sameText = (s: string) => s.trim().toLocaleLowerCase();

export async function registerSurveyHelpRoutes(app: FastifyInstance, store: Store, config: Config, options: { runs: AiRunService }): Promise<void> {
  const admin = { preHandler: requireProjectMembership(store, 'admin') };
  const { runs } = options;

  app.post('/v1/projects/:pid/survey/help', admin, async (request: FastifyRequest, reply: FastifyReply) => {
    const { projectId, userId } = request.membership!;
    if (!userId) return reply.code(403).send(SESSION_REQUIRED);
    const [settings, enabled] = await Promise.all([store.getSettings(), store.isAiEnabled(projectId)]);
    if (!aiAvailable(config, settings) || !runs.hasClient) return reply.code(409).send(UNAVAILABLE);
    if (!enabled) return reply.code(409).send(NOT_ENABLED);
    const body = (request.body ?? {}) as Record<string, unknown>;
    const language = (AI_LANGUAGES as readonly string[]).includes(body.language as string) ? (body.language as AiLanguage) : null;
    if (!language) return reply.code(400).send(bad(`language must be one of ${AI_LANGUAGES.join(', ')}`));
    const cep = await store.getCep(projectId);
    if (!cep) return reply.code(404).send({ error: 'no_project_file', reason: 'Upload the project file first.' });
    let files: CepFiles;
    try {
      files = readCep(cep);
    } catch (err) {
      if (err instanceof CepError) return reply.code(409).send({ error: 'survey_unreadable', reason: 'The survey of the project file cannot be read.' });
      throw err;
    }
    const survey = Buffer.from(files.entries.get(files.surveyPath)!);
    let design: SurveyDesign;
    try {
      design = surveyDesign(survey);
    } catch {
      return reply.code(409).send({ error: 'survey_unreadable', reason: 'The survey of the project file cannot be read.' });
    }
    const questions = questionsOf(design);
    const byId = new Map(questions.map((q) => [q.id, q]));
    const byName = new Map(questions.map((q) => [q.name, q]));
    const surveyLanguage = typeof body.surveyLanguage === 'string' && design.languages.includes(body.surveyLanguage) ? body.surveyLanguage : design.languages[0];
    const structure = (withFormulas = false) => helpStructure(design, surveyLanguage, { withFormulas });
    await runs.failStale(projectId);
    const call = (system: string, turn: string, schema: object, maxOutputTokens: number, timeoutMs?: number, thinking?: 'low' | 'medium') =>
      runs.surveyHelp(projectId, userId, { system, turn, schema, maxOutputTokens, ...(timeoutMs ? { timeoutMs } : {}), ...(thinking ? { thinking } : {}) }, settings);
    const records = async () => (await store.listRecordSummaries(projectId)) as ImpactRecord[];
    const send = (answer: SurveyHelpAnswer) => reply.header('cache-control', 'no-store').send(answer);
    // What the form shows and a coordinator can give a show-when: tables, and questions nobody fills by themselves
    const shownNodes = new Map<number, DesignQuestion | DesignTable>();
    const asked = (q: DesignQuestion) => !q.fixed && !q.formulas && !q.hidden;
    for (const item of design.pages.flatMap((p) => p.items)) {
      if (item.kind === 'question' && asked(item)) shownNodes.set(item.id, item);
      if (item.kind === 'table') for (const c of [item, ...item.columns.filter(asked)]) shownNodes.set(c.id, c);
    }
    // The list the request names (never one of a lookup table, whose items are not the survey's)
    const list = typeof body.list === 'string' ? design.lists.find((l) => l.name === body.list && !l.external) : undefined;
    const listItems = list ? allItems(list.items) : [];
    const listFor = (l: DesignList) => helpList(design, l, questions.filter((q) => q.list === l.name), surveyLanguage);

    switch (body.task) {
      case 'describe': {
        const q = Number.isInteger(body.question) ? byId.get(body.question as number) : undefined;
        if (!q || !isString(body.text, MAX_REQUEST)) return reply.code(400).send(bad(`question must be a question's id, text at most ${MAX_REQUEST} characters`));
        const out = await call(describeSystem(language, surveyLanguage), describeTurn(structure(), q.name, plain(body.text, MAX_REQUEST)), DESCRIBE_SCHEMA, 2048);
        if (!out.ok) return sendOneCallRefusal(reply, out, settings);
        const json = out.json as { possible?: unknown; why?: unknown; rule?: unknown };
        const why = plain(json.why, MAX_WHY_TEXT);
        const rule = json.possible === true ? ruleOfModel(json.rule, surveyLanguage) : null;
        if (!rule) return reply.header('cache-control', 'no-store').send({ task: 'describe', rule: null, why, flagged: 0, checked: 0 } satisfies SurveyHelpAnswer);
        const result = triedRule(survey, q.id, rule, await records());
        if (typeof result === 'string') {
          return reply.header('cache-control', 'no-store').send({ task: 'describe', rule: null, why: `${why} ${result}`.trim(), flagged: 0, checked: 0 } satisfies SurveyHelpAnswer);
        }
        return reply.header('cache-control', 'no-store').send({ task: 'describe', rule, why, ...result } satisfies SurveyHelpAnswer);
      }
      case 'suggest': {
        const out = await call(suggestSystem(language, surveyLanguage), suggestTurn(structure()), SUGGEST_SCHEMA, 6144);
        if (!out.ok) return sendOneCallRefusal(reply, out, settings);
        const list = (out.json as { suggestions?: unknown }).suggestions;
        const collected = await records();
        const suggestions: SuggestedRule[] = [];
        const seen = new Set<string>();
        for (const raw of Array.isArray(list) ? list : []) {
          if (suggestions.length >= MAX_SUGGESTIONS) break;
          const s = (raw ?? {}) as { question?: unknown; why?: unknown; rule?: unknown };
          const q = typeof s.question === 'string' ? byName.get(s.question) : undefined;
          const rule = q ? ruleOfModel(s.rule, surveyLanguage) : null;
          if (!q || !rule) continue;
          const key = JSON.stringify([q.name, { ...rule, message: {} }]);
          if (seen.has(key)) continue;
          seen.add(key);
          // What does not pass the coordinator's checks is not offered
          const result = triedRule(survey, q.id, rule, collected);
          if (typeof result === 'string') continue;
          suggestions.push({ question: q.id, questionName: q.name, rule, why: plain(s.why, MAX_WHY_TEXT), ...result });
        }
        return reply.header('cache-control', 'no-store').send({ task: 'suggest', suggestions } satisfies SurveyHelpAnswer);
      }
      case 'translate': {
        const from = typeof body.from === 'string' && design.languages.includes(body.from) ? body.from : null;
        const to = Array.isArray(body.to) ? [...new Set(body.to.filter((l): l is string => typeof l === 'string' && LANGUAGE.test(l) && design.languages.includes(l) && l !== from))] : [];
        if (!from || to.length === 0 || !isString(body.text, MAX_REQUEST)) {
          return reply.code(400).send(bad(`from and to must be languages of the survey, text at most ${MAX_REQUEST} characters`));
        }
        const out = await call(translateSystem(), translateTurn(plain(body.text, MAX_REQUEST), from, to), TRANSLATE_SCHEMA, 2048);
        if (!out.ok) return sendOneCallRefusal(reply, out, settings);
        const list = (out.json as { translations?: unknown }).translations;
        const translations: Record<string, string> = {};
        for (const raw of Array.isArray(list) ? list : []) {
          const t = (raw ?? {}) as { language?: unknown; text?: unknown };
          const text = plain(t.text, MAX_REQUEST);
          if (typeof t.language === 'string' && to.includes(t.language) && text && !(t.language in translations)) translations[t.language] = text;
        }
        return reply.header('cache-control', 'no-store').send({ task: 'translate', translations } satisfies SurveyHelpAnswer);
      }
      case 'translateTexts': {
        // Into a language of the survey, or one being added to it (its texts are translated before it is saved)
        const from = typeof body.from === 'string' && design.languages.includes(body.from) ? body.from : null;
        const to = typeof body.to === 'string' && LANGUAGE.test(body.to) && body.to !== from ? body.to : null;
        const texts: Array<{ id: string; text: string }> = [];
        let characters = 0;
        for (const raw of Array.isArray(body.texts) ? body.texts.slice(0, MAX_TEXTS_PER_CALL + 1) : []) {
          const t = (raw ?? {}) as { id?: unknown; text?: unknown };
          if (!isString(t.id, 200) || !isString(t.text, MAX_TEXT)) return reply.code(400).send(bad(`each text has an id and a text of at most ${MAX_TEXT} characters`));
          texts.push({ id: t.id, text: t.text.trim() });
          characters += t.text.length;
        }
        if (!from || !to || texts.length === 0 || texts.length > MAX_TEXTS_PER_CALL || characters > MAX_TEXTS_CHARS) {
          return reply.code(400).send(bad(`from must be a language of the survey, to another language, texts at most ${MAX_TEXTS_PER_CALL} of at most ${MAX_TEXTS_CHARS} characters in all`));
        }
        const out = await call(translateTextsSystem(), translateTextsTurn(texts.map((t) => t.text), from, to), TRANSLATE_TEXTS_SCHEMA, 8192);
        if (!out.ok) return sendOneCallRefusal(reply, out, settings);
        const translations: Record<string, string> = {};
        for (const [i, text] of translationsOfModel(out.json, texts.length, MAX_TEXT)) translations[texts[i].id] = text;
        return reply.header('cache-control', 'no-store').send({ task: 'translateTexts', translations } satisfies SurveyHelpAnswer);
      }
      case 'explain': {
        const q = Number.isInteger(body.question) ? byId.get(body.question as number) : undefined;
        const index = body.index === undefined ? 0 : body.index;
        if (!q || !Number.isInteger(index)) return reply.code(400).send(bad('question must be a question\'s id'));
        // The expression is the survey's own, never one sent by the dashboard
        let expression: string | null = null;
        let what = 'condition';
        if (body.which === 'shownWhen' && q.shownWhen?.kind === 'advanced') expression = q.shownWhen.text;
        else if (body.which === 'required' && typeof q.required === 'object' && q.required.when.kind === 'advanced') expression = q.required.when.text;
        else if (body.which === 'rule') {
          const r = q.rules[index as number];
          if (r?.kind === 'advanced') expression = r.when?.kind === 'advanced' ? `${r.text} (applies when: ${r.when.text})` : r.text;
          what = 'rule (the answer must make it true)';
        } else if (body.which === 'formula') {
          const f = q.formulas?.[index as number];
          if (f) expression = `${f.expression ?? JSON.stringify(f.value)}${f.when ? ` if ${f.when}` : ''}`;
          what = 'formula of a calculated value (its value, when its condition holds)';
        }
        if (!expression) return reply.code(400).send(bad('the question has no such advanced condition, rule or formula'));
        const out = await call(explainSystem(language), explainTurn(structure(), q.name, what, expression), EXPLAIN_SCHEMA, 1536);
        if (!out.ok) return sendOneCallRefusal(reply, out, settings);
        return reply.header('cache-control', 'no-store').send({ task: 'explain', text: plain((out.json as { text?: unknown }).text, MAX_EXPLAIN) } satisfies SurveyHelpAnswer);
      }
      case 'writeCalculated': {
        if (!isString(body.text, MAX_REQUEST)) return reply.code(400).send(bad(`text at most ${MAX_REQUEST} characters`));
        const tables = design.pages.flatMap((p) => p.items).filter((i): i is DesignTable => i.kind === 'table');
        const existing = body.question !== undefined && Number.isInteger(body.question) ? byId.get(body.question as number) : undefined;
        const table = existing ? undefined : tables.find((t) => t.id === body.table);
        const page = existing || table ? undefined : design.pages.find((p) => p.name === body.page)?.name;
        if (body.question !== undefined ? !existing?.formulas : !table && !page) {
          return reply.code(400).send(bad("question must be a calculated attribute's id; else page a card's name or table a table's id"));
        }
        const target: CalculatedTarget = existing
          ? {
              kind: 'existing',
              name: existing.name,
              label: existing.label[surveyLanguage] || Object.values(existing.label)[0] || existing.name,
              type: existing.type,
              ...(existing.list ? { list: existing.list } : {}),
              place: tables.find((t) => t.columns.some((c) => c.id === existing.id))?.name ?? 'plot',
              cases: existing.formulas!.map((f) => `${f.when ? `when ${f.when}` : 'otherwise'} -> ${f.expression ?? JSON.stringify(f.value)}`),
            }
          : { kind: 'new', place: table ? table.name : 'plot' };
        const out = await call(writeCalculatedSystem(language, surveyLanguage), writeCalculatedTurn(structure(true), target, plain(body.text, MAX_REQUEST)), WRITE_CALCULATED_SCHEMA, 16384, WRITE_CALCULATED_TIMEOUT_MS, 'low');
        if (!out.ok) return sendOneCallRefusal(reply, out, settings);
        const json = out.json as { possible?: unknown; why?: unknown; cases?: unknown; tryWith?: unknown };
        const why = plain(json.why, MAX_WHY_TEXT);
        const none = (more = '') => send({ task: 'writeCalculated', why: `${why} ${more}`.trim(), proposal: null });
        if (json.possible !== true) return none();
        // A new attribute: its name, and its new list's, free in the survey
        let name = existing?.name ?? '';
        let prefix: SurveyOperation[] = [];
        let newList: string | null = null;
        let attribute: ReturnType<typeof calculatedOfModel> = null;
        if (!existing) {
          attribute = calculatedOfModel(json, new Set(design.lists.filter((l) => !l.external).map((l) => l.name)));
          if (!attribute) return none('The assistant gave no attribute the designer can add.');
          const taken = new Set([...questions.map((q) => q.name), ...tables.map((t) => t.name), ...design.lists.map((l) => l.name), ...design.pages.map((p) => p.name)]);
          name = uniqueName(slugName(attribute.label, 'value'), taken);
          if (attribute.newItems) {
            newList = uniqueName(slugName(attribute.label, 'list'), new Set(design.lists.map((l) => l.name)));
            prefix = [{ op: 'addList', name: newList, label: { [surveyLanguage]: attribute.label }, items: attribute.newItems.map((i) => ({ code: i.code, label: { [surveyLanguage]: i.label } })) }];
          }
        }
        const operations = (formulas: NewFormula[]): SurveyOperation[] =>
          existing
            ? [{ op: 'setFormulas', id: existing.id, formulas }]
            : [
                ...prefix,
                {
                  op: 'addQuestion',
                  type: attribute!.type,
                  label: { [surveyLanguage]: attribute!.label },
                  name,
                  ...(table ? { table: table.id } : { page: page! }),
                  ...(attribute!.type === 'choice' ? { list: newList ?? attribute!.list! } : {}),
                  calculated: { formulas },
                },
              ];
        // Each case checked alone as the coordinator's, then all of them together
        const before = checkSurvey(survey);
        const check = (formulas: NewFormula[]): SurveyEdit | string => {
          try {
            const edit = new SurveyEdit(survey);
            for (const op of operations(formulas)) edit.apply(op);
            return newProblems(before, edit.problems()).length > 0 ? 'The survey check refuses it.' : edit;
          } catch (err) {
            if (err instanceof SurveyEditError) return err.message;
            throw err;
          }
        };
        const kept: NewFormula[] = [];
        const dropped: Array<{ case: number; reason: string }> = [];
        (Array.isArray(json.cases) ? json.cases.slice(0, MAX_CASES) : []).forEach((raw, i) => {
          const c = caseOfModel(raw);
          if (typeof c !== 'string' && c.whenRows) c.whenRows = typedRows(c.whenRows, (n) => byName.get(n)?.type);
          const result = typeof c === 'string' ? c : check([c]);
          if (typeof result === 'string') dropped.push({ case: i + 1, reason: result });
          else kept.push(c as NewFormula);
        });
        if (kept.length === 0) {
          return none(dropped.length > 0 ? `No case the assistant wrote passed the checks (${dropped.slice(0, 3).map((d) => `case ${d.case}: ${d.reason}`).join(' ')})` : 'The assistant wrote no case.');
        }
        const all = check(kept);
        if (typeof all === 'string') return none(all);
        const after = surveyDesign(all.bytes());
        const question = questionsOf(after).find((q) => q.name === name);
        if (!question) return none('The attribute could not be read back.');
        return send({
          task: 'writeCalculated',
          why,
          proposal: {
            question,
            list: newList ? (after.lists.find((l) => l.name === newList) ?? null) : null,
            operations: operations(kept),
            dropped,
            examples: examplesOf(after, question, json.tryWith),
          },
        });
      }
      case 'writeQuestions': {
        const scope = body.scope === 'attribute' || body.scope === 'section' ? body.scope : null;
        // A new card is a section's, after the card it was asked from (or the form's last)
        const newCard = body.newCard === true && scope === 'section';
        const page = body.page === undefined && newCard ? null : [...design.pages, ...design.emptyPages].find((p) => p.name === body.page);
        const table = body.table === undefined ? null : design.pages.flatMap((p) => p.items).find((i): i is DesignTable => i.kind === 'table' && i.id === body.table);
        const before = body.before === undefined ? undefined : Number.isInteger(body.before) ? (body.before as number) : null;
        if (!scope || page === undefined || (body.newCard !== undefined && typeof body.newCard !== 'boolean') || (newCard && table) || table === undefined || before === null || !isString(body.text, MAX_REQUEST)) {
          return reply.code(400).send(bad(`scope must be attribute or section, page a card's name (or none for a new card), newCard a section's, table a table's id, before a question's id, text at most ${MAX_REQUEST} characters`));
        }
        const target = {
          page: page ? { name: page.name, label: page.label[surveyLanguage] || Object.values(page.label)[0] || page.name } : null,
          ...(newCard ? { newCard: true } : {}),
          ...(table ? { table: { name: table.name, label: table.label[surveyLanguage] || Object.values(table.label)[0] || table.name, rowsList: table.rowsList, columns: table.columns.map((c) => c.name) } } : {}),
        };
        const out = await call(writeQuestionsSystem(language, surveyLanguage, scope), writeQuestionsTurn(structure(), target, plain(body.text, MAX_REQUEST)), WRITE_QUESTIONS_SCHEMA, 16384, WRITE_CALCULATED_TIMEOUT_MS, 'low');
        if (!out.ok) return sendOneCallRefusal(reply, out, settings);
        const json = out.json as { possible?: unknown; why?: unknown };
        const why = plain(json.why, MAX_WHY_TEXT);
        if (json.possible !== true) return send({ task: 'writeQuestions', why, proposal: null });
        const result = proposeQuestions(survey, json, { scope, page: page?.name ?? null, newCard, table, ...(before !== undefined ? { before } : {}) }, surveyLanguage, revisionOf(survey));
        return send({ task: 'writeQuestions', why: result.proposal ? why : `${why} ${result.why}`.trim(), proposal: result.proposal });
      }
      case 'describeRelevance': {
        const node = Number.isInteger(body.question) ? shownNodes.get(body.question as number) : undefined;
        if (!node || !isString(body.text, MAX_REQUEST)) return reply.code(400).send(bad(`question must be the id of a question or table of the form, text at most ${MAX_REQUEST} characters`));
        const out = await call(relevanceSystem(language, surveyLanguage), relevanceTurn(structure(), node.name, plain(body.text, MAX_REQUEST)), RELEVANCE_SCHEMA, 2048);
        if (!out.ok) return sendOneCallRefusal(reply, out, settings);
        const json = out.json as { possible?: unknown; why?: unknown; when?: unknown };
        const why = plain(json.why, MAX_WHY_TEXT);
        const when = json.possible === true ? conditionOfModel(json.when) : null;
        const hidden = when ? triedRelevance(survey, node.id, when, await records()) : '';
        if (!when || typeof hidden === 'string') return send({ task: 'describeRelevance', when: null, why: `${why} ${hidden}`.trim(), hidden: 0 });
        return send({ task: 'describeRelevance', when, why, hidden });
      }
      case 'suggestRelevance': {
        const out = await call(suggestRelevanceSystem(language, surveyLanguage), suggestRelevanceTurn(structure()), SUGGEST_RELEVANCE_SCHEMA, 6144);
        if (!out.ok) return sendOneCallRefusal(reply, out, settings);
        const proposed = (out.json as { suggestions?: unknown }).suggestions;
        const collected = await records();
        const suggestions: SuggestedRelevance[] = [];
        for (const raw of Array.isArray(proposed) ? proposed : []) {
          if (suggestions.length >= MAX_SUGGESTIONS) break;
          const s = (raw ?? {}) as { question?: unknown; why?: unknown; when?: unknown };
          const q = typeof s.question === 'string' ? byName.get(s.question) : undefined;
          // Only a question shown always, once
          if (!q || !shownNodes.has(q.id) || q.shownWhen || suggestions.some((x) => x.question === q.id)) continue;
          const when = conditionOfModel(s.when);
          const hidden = when ? triedRelevance(survey, q.id, when, collected) : '';
          if (!when || typeof hidden === 'string') continue;
          suggestions.push({ question: q.id, questionName: q.name, when, why: plain(s.why, MAX_WHY_TEXT), hidden });
        }
        return send({ task: 'suggestRelevance', suggestions });
      }
      case 'suggestItems': {
        const under = body.under === undefined ? null : listItems.find((i) => i.code === body.under);
        const request = body.text === undefined || body.text === '' ? '' : isString(body.text, MAX_REQUEST) ? plain(body.text, MAX_REQUEST) : null;
        if (!list || under === undefined || request === null) return reply.code(400).send(bad(`list must be a code list of the survey, under one of its codes, text at most ${MAX_REQUEST} characters`));
        const out = await call(itemsSystem(language, surveyLanguage), itemsTurn(structure(), listFor(list), under?.code ?? null, request), ITEMS_SCHEMA, 4096);
        if (!out.ok) return sendOneCallRefusal(reply, out, settings);
        const json = out.json as { items?: unknown; why?: unknown };
        // Each item added as a coordinator's typed one, after those before it: its code valid and new in the list
        const edit = new SurveyEdit(survey);
        // A label is new among its siblings only ("Other" under each item is usual); a code in the whole list (SurveyEdit)
        const labels = new Set((under ? under.items : list.items).flatMap((i) => Object.values(i.label)).map(sameText));
        const items: SuggestedItem[] = [];
        for (const raw of Array.isArray(json.items) ? json.items : []) {
          if (items.length >= MAX_ITEM_SUGGESTIONS) break;
          const i = (raw ?? {}) as { code?: unknown; label?: unknown; description?: unknown };
          const code = typeof i.code === 'string' ? i.code.trim() : '';
          const label = translatedText(i.label, MAX_ITEM_LABEL).replace(/\s+/g, ' ');
          if (!code || code.length > MAX_CODE_LENGTH || !label || labels.has(sameText(label))) continue;
          try {
            edit.apply({ op: 'addItem', list: list.name, item: { code, label: { [surveyLanguage]: label } }, ...(under ? { under: under.code } : {}) });
          } catch (err) {
            if (err instanceof SurveyEditError) continue;
            throw err;
          }
          labels.add(sameText(label));
          const description = translatedText(i.description, MAX_ITEM_DESCRIPTION);
          items.push({ code, label, ...(description ? { description } : {}) });
        }
        return send({ task: 'suggestItems', items, why: plain(json.why, MAX_WHY_TEXT) });
      }
      case 'reviewList': {
        if (!list) return reply.code(400).send(bad('list must be a code list of the survey'));
        const out = await call(reviewSystem(language, surveyLanguage), reviewTurn(structure(), listFor(list)), REVIEW_SCHEMA, 3072);
        if (!out.ok) return sendOneCallRefusal(reply, out, settings);
        const codes = new Set(listItems.map((i) => i.code));
        const findings: Array<{ text: string; codes: string[] }> = [];
        for (const raw of Array.isArray((out.json as { findings?: unknown }).findings) ? (out.json as { findings: unknown[] }).findings : []) {
          if (findings.length >= MAX_SUGGESTIONS) break;
          const f = (raw ?? {}) as { text?: unknown; codes?: unknown };
          const text = plain(f.text, MAX_WHY_TEXT);
          if (text) findings.push({ text, codes: [...new Set(Array.isArray(f.codes) ? f.codes.filter((c): c is string => typeof c === 'string' && codes.has(c)) : [])] });
        }
        return send({ task: 'reviewList', findings });
      }
      case 'writeDescription': {
        const q = Number.isInteger(body.question) ? shownNodes.get(body.question as number) : undefined;
        if (!q || q.kind !== 'question') return reply.code(400).send(bad("question must be a question's id"));
        const used = q.list ? design.lists.find((l) => l.name === q.list) : undefined;
        const question = { ...helpQuestion(design, q, surveyLanguage), ...(used ? { list: listFor(used) } : {}) };
        const out = await call(descriptionSystem(language, surveyLanguage), descriptionTurn(structure(), question), DESCRIPTION_SCHEMA, 1536);
        if (!out.ok) return sendOneCallRefusal(reply, out, settings);
        return send({ task: 'writeDescription', text: translatedText((out.json as { text?: unknown }).text, MAX_DESCRIPTION) });
      }
      case 'describeItems': {
        if (!list) return reply.code(400).send(bad('list must be a code list of the survey'));
        const missing = listItems.filter((i) => !(i.help[surveyLanguage] ?? '').trim()).slice(0, MAX_ITEMS_DESCRIBED);
        if (missing.length === 0) return send({ task: 'describeItems', descriptions: {} });
        const out = await call(itemDescriptionsSystem(language, surveyLanguage), itemDescriptionsTurn(structure(), listFor(list), missing.map((i) => i.code)), ITEM_DESCRIPTIONS_SCHEMA, 6144);
        if (!out.ok) return sendOneCallRefusal(reply, out, settings);
        const wanted = new Set(missing.map((i) => i.code));
        const descriptions: Record<string, string> = {};
        for (const raw of Array.isArray((out.json as { descriptions?: unknown }).descriptions) ? (out.json as { descriptions: unknown[] }).descriptions : []) {
          const d = (raw ?? {}) as { code?: unknown; text?: unknown };
          const text = translatedText(d.text, MAX_ITEM_DESCRIPTION);
          if (typeof d.code === 'string' && wanted.has(d.code) && !(d.code in descriptions) && text) descriptions[d.code] = text;
        }
        return send({ task: 'describeItems', descriptions });
      }
      default:
        return reply.code(400).send(bad('task must be describe, suggest, translate, translateTexts, explain, describeRelevance, suggestRelevance, suggestItems, reviewList, writeDescription, describeItems, writeCalculated or writeQuestions'));
    }
  });
}
