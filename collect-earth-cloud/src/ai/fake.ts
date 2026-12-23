// A scripted stand-in for Gemini, for development only (AI_FAKE=1 with the memory store,
// Task 15; the dashboard's Chrome run in Task 20 uses it). It plays the model's part with
// the real tools: in a report it calls get_agreement, get_differences and
// get_survey_health, then writes a report from what they returned (the question that
// differs most, its plots and the people who assessed them; the question most often left
// empty or answered "other", with its figures), so the run's own checks accept it as they
// would Gemini's.
// Follow-ups and questions read the finding or the report they are given. Its texts are
// in English only and say they come from the test assistant. It never calls the network.
import type { AiCall, AiClient, AiRequest, AiResponse } from './client.js';
import { ANSWER_CHECK_SYSTEM, TOPIC_CHECK_SYSTEM } from './prompts.js';
import { CHECK_SCHEMA } from './check.js';
import { ANSWER_SCHEMA, REPORT_SCHEMA } from './run.js';
import { REPORT_DRAFT_SCHEMA } from './analysisReports.js';
import { VIEWS_SCHEMA, type AnalysisStructure } from './analysisViews.js';
import { SURVEY_ASK_SCHEMA, SURVEY_REVIEW_SCHEMA, SURVEY_SUMMARY_SCHEMA } from './surveyReview.js';
import {
  DESCRIBE_SCHEMA,
  DESCRIPTION_SCHEMA,
  EXPLAIN_SCHEMA,
  ITEM_DESCRIPTIONS_SCHEMA,
  ITEMS_SCHEMA,
  RELEVANCE_SCHEMA,
  REVIEW_SCHEMA,
  SUGGEST_RELEVANCE_SCHEMA,
  SUGGEST_SCHEMA,
  TRANSLATE_SCHEMA,
  TRANSLATE_TEXTS_SCHEMA,
  WRITE_CALCULATED_SCHEMA,
  WRITE_QUESTIONS_SCHEMA,
  type HelpList,
  type HelpStructure,
} from './surveyHelp.js';

export interface FakeClientOptions {
  /** Waited before each answer, so the panel's progress can be seen (0 in tests). */
  delayMs?: number;
}

/** What the fake understands as a free question about data quality. */
const ON_TOPIC = /quality|agree|differ|check|plot|question|answer|collector|person|note|survey|mistake|error|confus|mix|calidad|parcela|qualit|parcelle|qualidade|kalite|parsel|anket/i;
/** ...unless it also asks for something else. */
const OFF_TOPIC = /poem|recipe|code|essay|translat|weather|joke|ignore|story|song/i;

const PREFIX = 'Test assistant (no AI model): ';

interface AgreementQuestion {
  key: string;
  label?: string;
  checks: number;
  agreeing: number;
}
interface HealthQuestion {
  key: string;
  label?: string;
  reasons?: { reason: string }[];
  saysIfEmpty?: number;
  emptyPercent?: number | null;
  answered?: number;
  otherLike?: { plots: number; percentOfAnswered: number | null };
}
interface Difference {
  plot: string;
  firstAssessor?: string;
  answers?: { question: string }[];
}

export function createFakeClient(options: FakeClientOptions = {}): AiClient {
  const delay = options.delayMs ?? 0;
  return {
    async generate(req: AiRequest): Promise<AiResponse> {
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
      const answer = respond(req);
      const out = answer.text ?? JSON.stringify(answer.calls);
      const input = req.system.length + JSON.stringify(req.turns).length + JSON.stringify(req.tools ?? []).length;
      return { text: answer.text, calls: answer.calls, inputTokens: Math.ceil(input / 4), outputTokens: Math.ceil(out.length / 4) + 10, blocked: false };
    },
  };
}

function respond(req: AiRequest): { text: string | null; calls: AiCall[] } {
  const json = (v: unknown) => ({ text: JSON.stringify(v), calls: [] });
  if (req.system === TOPIC_CHECK_SYSTEM) {
    const question = firstText(req).replace(/^Question: /, '');
    return json({ on_topic: ON_TOPIC.test(question) && !OFF_TOPIC.test(question) });
  }
  if (req.system === ANSWER_CHECK_SYSTEM) return json({ on_topic: true });
  if (req.responseSchema === CHECK_SCHEMA) return json({ ok: true });
  if (req.responseSchema === REPORT_SCHEMA) return json(report(req));
  if (req.responseSchema === ANSWER_SCHEMA) return json(answer(req));
  if (req.responseSchema === VIEWS_SCHEMA) return json(views(structureOf(req)));
  if (req.responseSchema === REPORT_DRAFT_SCHEMA) return json(reportDraft(req));
  if (req.responseSchema === DESCRIBE_SCHEMA) return json(describeRule(req));
  if (req.responseSchema === SUGGEST_SCHEMA) return json(suggestRules(req));
  if (req.responseSchema === TRANSLATE_SCHEMA) return json(translate(req));
  if (req.responseSchema === TRANSLATE_TEXTS_SCHEMA) return json(translateTexts(req));
  if (req.responseSchema === EXPLAIN_SCHEMA) return json(explain(req));
  if (req.responseSchema === RELEVANCE_SCHEMA) return json(describeRelevance(req));
  if (req.responseSchema === SUGGEST_RELEVANCE_SCHEMA) return json(suggestRelevance(req));
  if (req.responseSchema === WRITE_CALCULATED_SCHEMA) return json(writeCalculated(req));
  if (req.responseSchema === WRITE_QUESTIONS_SCHEMA) return json(writeQuestions(req));
  if (req.responseSchema === ITEMS_SCHEMA) return json(suggestItems(req));
  if (req.responseSchema === REVIEW_SCHEMA) return json(reviewList(req));
  if (req.responseSchema === DESCRIPTION_SCHEMA) return json(describeQuestion(req));
  if (req.responseSchema === ITEM_DESCRIPTIONS_SCHEMA) return json(describeItems(req));
  if (req.responseSchema === SURVEY_REVIEW_SCHEMA) return json({ findings: reviewSurvey(req).findings.map(flatFinding) });
  if (req.responseSchema === SURVEY_SUMMARY_SCHEMA) return json({ summary: 'A survey of land use and its changes, plot by plot, read from the imagery. (The development stand-in for the AI assistant wrote this.)' });
  if (req.responseSchema === SURVEY_ASK_SCHEMA) {
    const asked = askSurvey(req);
    return json({ reply: asked.reply, findings: asked.findings.map(flatFinding) });
  }
  // The tool loop: call the tools once, then say it is done.
  if (req.turns.some((t) => t.role === 'tool')) return { text: 'I have read what I need.', calls: [] };
  const finding = findingOf(req);
  if (finding && finding.questions.length > 0) {
    return { text: null, calls: [{ id: 'fake-1', name: 'get_confusions', args: { question: finding.questions[0] } }] };
  }
  if (finding) return { text: null, calls: [{ id: 'fake-1', name: 'get_differences', args: { limit: 10 } }] };
  if (firstText(req).includes('The coordinator asks')) return { text: null, calls: [{ id: 'fake-1', name: 'get_agreement', args: {} }] };
  return {
    text: null,
    calls: [
      { id: 'fake-1', name: 'get_agreement', args: {} },
      { id: 'fake-2', name: 'get_differences', args: { limit: 20 } },
      { id: 'fake-3', name: 'get_survey_health', args: {} },
    ],
  };
}

/** Views of the analysis page: the survey's first two code questions, counted and side by side. */
function views(structure: AnalysisStructure | undefined): { views: Record<string, unknown>[] } {
  const codes = (structure?.columns ?? []).filter((c) => c.type === 'code' && c.source === 'answer');
  const out: Record<string, unknown>[] = [];
  if (codes[0]) {
    out.push({ title: `${PREFIX}${codes[0].label}`, why: 'How many plots have each answer.', rows: [codes[0].id], columns: [], measures: ['plots'], chart: 'hbars', filters: [], order: 'largest' });
  }
  if (codes[0] && codes[1]) {
    out.push({ title: `${PREFIX}${codes[0].label} by ${codes[1].label}`, why: 'The two questions side by side.', rows: [codes[0].id], columns: [codes[1].id], measures: ['plots'], chart: 'stacked', filters: [], order: 'name' });
  }
  return { views: out };
}

/** The structure of the survey in a turn of the analysis (one table's, or a report's list of them). */
function structureOf<T = AnalysisStructure>(req: AiRequest): T | undefined {
  const line = firstText(req).split('\n').find((l) => l.startsWith('{')) ?? '{}';
  return (JSON.parse(line) as { survey_structure?: T }).survey_structure;
}

/** A report of those views, over the plots. */
function reportDraft(req: AiRequest): unknown {
  const { views: sections } = views(structureOf<AnalysisStructure[]>(req)?.[0]);
  return { title: `${PREFIX}Results of the survey`, text: `${PREFIX}the main questions of the survey, one by one.`, sections: sections.map((s) => ({ ...s, table: 'plot', text: `${PREFIX}${String(s.why)}` })) };
}

/** The survey designer's help: the structure and the JSON lines of the first turn */
function helpTurn(req: AiRequest): { structure: HelpStructure; lines: string[] } {
  const lines = firstText(req).split('\n');
  const line = lines.find((l) => l.startsWith('{"survey_structure"')) ?? '{}';
  const structure = (JSON.parse(line) as { survey_structure?: HelpStructure }).survey_structure ?? { languages: [], questions: [], lists: [] };
  return { structure, lines };
}

/** A rule from the numbers of the description: a range for a number, a length for a text; else not possible */
function describeRule(req: AiRequest): unknown {
  const { structure, lines } = helpTurn(req);
  const name = /^The question the rule is for: "([^"]+)"/.exec(lines.find((l) => l.startsWith('The question the rule is for')) ?? '')?.[1];
  const description = (JSON.parse(lines.find((l) => l.startsWith('{"description"')) ?? '{"description":""}') as { description: string }).description;
  const q = structure.questions.find((x) => x.name === name);
  const numbers = (description.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  const message = `${PREFIX}check the answer`;
  if (q && (q.type === 'integer' || q.type === 'decimal') && numbers.length > 0) {
    const below = /most|under|below|less|max|menos|moins|máximo|en çok/i.test(description);
    const rule =
      numbers.length >= 2
        ? { kind: 'range', flag: 'error', message, min: { number: numbers[0], inclusive: true }, max: { number: numbers[1], inclusive: true } }
        : below
          ? { kind: 'range', flag: 'error', message, max: { number: numbers[0], inclusive: true } }
          : { kind: 'range', flag: 'error', message, min: { number: numbers[0], inclusive: true } };
    return { possible: true, why: `${PREFIX}a range made from the numbers of the description.`, rule };
  }
  if (q && (q.type === 'text' || q.type === 'memo') && numbers.length > 0) {
    return { possible: true, why: `${PREFIX}a length made from the description.`, rule: { kind: 'length', flag: 'error', message, minChars: numbers[0] } };
  }
  return { possible: false, why: `${PREFIX}this cannot be said with the designer's rules.` };
}

/** For questions without rules: a warning against negative numbers, a total of 100 for a table, a length for a text */
function suggestRules(req: AiRequest): unknown {
  const { structure } = helpTurn(req);
  const out: unknown[] = [];
  const tables = new Set<string>();
  for (const q of structure.questions) {
    if (out.length >= 3 || q.calculated || q.fromPlotFile || q.rules) continue;
    if (q.type === 'text' || q.type === 'memo') {
      out.push({ question: q.name, why: `${PREFIX}${q.label} should stay short.`, rule: { kind: 'length', flag: 'warning', message: 'At most 500 characters', maxChars: 500 } });
      continue;
    }
    if (q.type !== 'integer' && q.type !== 'decimal') continue;
    if (q.place !== 'plot' && !tables.has(q.place)) {
      tables.add(q.place);
      out.push({ question: q.name, why: `${PREFIX}the rows of ${q.place} should add up to 100.`, rule: { kind: 'total', flag: 'warning', message: 'The rows add up to more than 100', totalTest: 'atMost', total: 100 } });
    } else {
      out.push({ question: q.name, why: `${PREFIX}${q.label} cannot be negative.`, rule: { kind: 'range', flag: 'warning', message: 'The answer cannot be negative', min: { number: 0, inclusive: true } } });
    }
  }
  return { suggestions: out };
}

function translate(req: AiRequest): unknown {
  const lines = firstText(req).split('\n');
  const to = [...(lines[0] ?? '').replace(/^.*into each of: /, '').matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const text = (JSON.parse(lines[1] ?? '{"text":""}') as { text: string }).text;
  return { translations: to.map((language) => ({ language, text: `[${language}] ${text}` })) };
}

/** Each text with its target language before it ("[es] Land use"), so a test or a try-out sees what was translated */
function translateTexts(req: AiRequest): unknown {
  const lines = firstText(req).split('\n');
  const to = /into the language "([^"]+)"/.exec(lines[0] ?? '')?.[1] ?? '';
  const texts = (JSON.parse(lines[1] ?? '{"texts":[]}') as { texts: Array<{ n: number; text: string }> }).texts;
  return { translations: texts.map((t) => ({ n: t.n, text: `[${to}] ${t.text}` })) };
}

function explain(req: AiRequest): unknown {
  const { structure, lines } = helpTurn(req);
  const expression = (JSON.parse(lines.find((l) => l.startsWith('{"expression"')) ?? '{"expression":""}') as { expression: string }).expression;
  const named = structure.questions.filter((q) => new RegExp(`\\b${q.name}\\b`).test(expression)).map((q) => `${q.label} (${q.name})`);
  return { text: `${PREFIX}it depends on ${named.length > 0 ? named.join(', ') : 'no question of the survey'}.` };
}

/** What a line of the turn holds under its one key ({"code_list": …}) */
function jsonLine<T>(lines: string[], key: string): T | undefined {
  const line = lines.find((l) => l.startsWith(`{"${key}"`));
  return line ? (JSON.parse(line) as Record<string, T>)[key] : undefined;
}

/** From the words: items of a list named by their labels ("Forest or Wetland"), a yes/no named, a number above or below */
function describeRelevance(req: AiRequest): unknown {
  const { structure, lines } = helpTurn(req);
  const name = /^The question or table the condition is for: "([^"]+)"/.exec(lines.find((l) => l.startsWith('The question or table')) ?? '')?.[1];
  const words = (jsonLine<string>(lines, 'description') ?? '').toLowerCase();
  const others = structure.questions.filter((q) => q.name !== name);
  for (const q of others) {
    const named = (structure.lists.find((l) => l.name === q.list)?.codes ?? []).filter((c) => c.label.length > 2 && words.includes(c.label.toLowerCase()));
    if (named.length > 0) {
      return {
        possible: true,
        why: `${PREFIX}shown when ${q.label} is ${named.map((c) => c.label).join(' or ')}.`,
        when: { kind: 'any', parts: named.map((c) => ({ question: q.name, test: 'is', value: c.code })) },
      };
    }
  }
  const number = /-?\d+(\.\d+)?/.exec(words)?.[0];
  for (const q of others.filter((x) => words.includes(x.label.toLowerCase()))) {
    if (q.type === 'yesNo') return { possible: true, why: `${PREFIX}shown after ${q.label}.`, when: { kind: 'all', parts: [{ question: q.name, test: 'is', value: !/\b(no|not)\b/.test(words) }] } };
    if ((q.type === 'integer' || q.type === 'decimal') && number !== undefined) {
      const test = /below|under|less|menos|moins|altında/.test(words) ? 'lt' : 'gt';
      return { possible: true, why: `${PREFIX}a number of the description.`, when: { kind: 'all', parts: [{ question: q.name, test, value: Number(number) }] } };
    }
  }
  return { possible: false, why: `${PREFIX}this cannot be said with the builder's conditions.` };
}

/**
 * A calculated attribute from the words: classes of a number the description names (by its label or name), every N
 * (the description's number, else 500): a new list of three classes, or the existing attribute's list's first three
 * codes; "unknown" in the description adds a case naming a question the survey lacks, which the checks leave out
 */
function writeCalculated(req: AiRequest): unknown {
  const { structure, lines } = helpTurn(req);
  const words = (jsonLine<string>(lines, 'description') ?? '').toLowerCase();
  const existingJson = /^The calculated attribute to write the cases of: (\{.*?\})\. Its label/.exec(lines.find((l) => l.startsWith('The calculated attribute to write')) ?? '')?.[1];
  const existing = existingJson ? (JSON.parse(existingJson) as { name: string; label: string; type: string; list?: string }) : null;
  const none = { label: '', valueType: 'text', list: '', newList: [], cases: [], tryWith: [] };
  const numbers = structure.questions.filter((q) => (q.type === 'integer' || q.type === 'decimal') && q.name !== existing?.name);
  const q = numbers.find((x) => words.includes(x.label.toLowerCase()) || words.includes(x.name.toLowerCase()));
  if (!q) return { possible: false, why: `${PREFIX}name a number of the survey to make classes of it.`, ...none };
  const step = Number(/\d+(\.\d+)?/.exec(words)?.[0] ?? 500);
  const when = (parts: object[]) => JSON.stringify({ kind: 'all', parts });
  const tryWith = [step / 2, step, step * 2].map((v, i) => ({ example: i + 1, question: q.name, answer: String(v) }));
  if (existing && existing.type !== 'choice') {
    return {
      possible: true,
      why: `${PREFIX}${q.label} in steps of ${step}.`,
      ...none,
      label: existing.label,
      valueType: existing.type,
      cases: [{ condition: when([{ question: q.name, test: 'answered' }]), conditionExpression: '', result: 'expression', value: `floor(${q.name} div ${step})` }],
      tryWith,
    };
  }
  const codes = existing ? (structure.lists.find((l) => l.name === existing.list)?.codes.map((c) => c.code) ?? []) : ['LOW', 'MID', 'HIGH'];
  if (codes.length < 3) return { possible: false, why: `${PREFIX}its list has fewer than three answers.`, ...none };
  const cases = [
    { condition: when([{ question: q.name, test: 'lt', value: step }]), conditionExpression: '', result: 'value', value: codes[0] },
    { condition: when([{ question: q.name, test: 'gte', value: step }, { question: q.name, test: 'lt', value: step * 2 }]), conditionExpression: '', result: 'value', value: codes[1] },
    { condition: when([{ question: q.name, test: 'gte', value: step * 2 }]), conditionExpression: '', result: 'value', value: codes[2] },
  ];
  if (words.includes('unknown')) cases.splice(1, 0, { condition: when([{ question: 'no_such_question', test: 'answered' }]), conditionExpression: '', result: 'value', value: codes[0] });
  return {
    possible: true,
    why: `${PREFIX}${q.label} in three classes of ${step}.`,
    label: existing ? existing.label : `${q.label} class`,
    valueType: 'choice',
    list: '',
    newList: existing ? [] : [{ code: 'LOW', label: `Below ${step}` }, { code: 'MID', label: `${step} to ${step * 2}` }, { code: 'HIGH', label: `${step * 2} or more` }],
    cases,
    tryWith,
  };
}

/**
 * New attributes from the words. One: a year (a number from 2000 to 2024) when the description says "year", a
 * percentage (0 to 100) for "percent", "%" or "cover", a choice of three new classes for "class", else a yes/no; shown
 * only when the plot's first choice is its list's first answer for "only", and naming a question the survey lacks for
 * "unknown" (which the checks leave out). A section: a yes/no, then a table of the changes (person-added rows, shown
 * when it is yes) with their year, kind (a new list) and share of the plot (adding up to 100). "impossible": none.
 */
function writeQuestions(req: AiRequest): unknown {
  const { structure, lines } = helpTurn(req);
  const words = (jsonLine<string>(lines, 'description') ?? '').toLowerCase();
  const none = { cardLabel: '', tableLabel: '', tableRows: '', tableShownWhen: '', lists: [], answers: [], attributes: [] };
  if (words.includes('impossible')) return { possible: false, why: `${PREFIX}a person collecting cannot answer this on the imagery.`, ...none };
  const attribute = (a: Record<string, unknown>) => ({
    name: '', label: '', valueType: 'yesNo', list: '', subListOf: '', inTable: false, mandatory: false, shownWhen: '', lowest: '', highest: '',
    totalTest: 'none', total: '', message: '', helpText: '', ...a,
  });
  const when = (parts: object[]) => JSON.stringify({ kind: 'all', parts });
  const classes = [{ list: 'classes', code: 'LOW', label: 'Low', under: '' }, { list: 'classes', code: 'MID', label: 'Medium', under: '' }, { list: 'classes', code: 'HIGH', label: 'High', under: '' }];
  const newCard = lines.some((l) => l.startsWith('They go on a new card'));
  if (!req.system.includes('ONE new attribute') && words.includes('subdivision')) {
    // A list with answers under its answers, and the attribute asking the answer under the one given
    const lu = (code: string, label: string, under = '') => ({ list: 'lu', code, label, under });
    return {
      possible: true,
      why: `${PREFIX}the land use and its subdivision.`,
      ...none,
      cardLabel: newCard ? 'Land use now' : '',
      lists: [{ list: 'lu', label: 'Land use now' }],
      answers: [lu('F', 'Forest'), lu('FN', 'Natural forest', 'F'), lu('FP', 'Plantation', 'F'), lu('C', 'Cropland'), lu('CA', 'Annual crops', 'C'), lu('XX', 'Lost', 'nowhere')],
      attributes: [
        attribute({ name: 'lu_now', label: 'Land use now', valueType: 'choice', list: 'lu', mandatory: true }),
        attribute({ name: 'lu_sub_now', label: 'Subdivision now', valueType: 'choice', list: 'lu', subListOf: 'lu_now', mandatory: true }),
      ],
    };
  }
  if (!req.system.includes('ONE new attribute')) {
    return {
      possible: true,
      why: `${PREFIX}whether the plot changed, and a table of its changes.`,
      cardLabel: newCard ? 'Changes' : '',
      tableLabel: 'Changes',
      tableRows: '',
      tableShownWhen: when([{ question: 'changed', test: 'is', value: true }]),
      lists: [{ list: 'kinds', label: 'Kind of change' }],
      answers: [{ list: 'kinds', code: 'DEF', label: 'Deforestation', under: '' }, { list: 'kinds', code: 'DEG', label: 'Degradation', under: '' }, { list: 'kinds', code: 'REG', label: 'Regrowth', under: '' }],
      attributes: [
        attribute({ name: 'changed', label: 'Did the plot change?', mandatory: true, helpText: 'Compare the oldest and the latest images.' }),
        attribute({ name: 'change_year', label: 'Year of the change', valueType: 'integer', inTable: true, mandatory: true, lowest: '2000', highest: '2024', message: 'A year from 2000 to 2024' }),
        attribute({ name: 'change_kind', label: 'Kind of change', valueType: 'choice', list: 'kinds', inTable: true, mandatory: true }),
        attribute({ name: 'change_share', label: 'Share of the plot (%)', valueType: 'integer', inTable: true, lowest: '0', highest: '100', totalTest: 'atMost', total: '100', message: 'At most 100 %' }),
      ],
    };
  }
  const choice = structure.questions.find((q) => q.type === 'choice' && q.place === 'plot' && !q.calculated && !q.fromPlotFile && q.list);
  const first = choice ? structure.lists.find((l) => l.name === choice.list)?.codes[0] : undefined;
  const shownWhen = words.includes('unknown')
    ? when([{ question: 'no_such_question', test: 'answered' }])
    : words.includes('only') && choice && first ? when([{ question: choice.name, test: 'is', value: first.code }]) : '';
  const label = (jsonLine<string>(lines, 'description') ?? 'New attribute').replace(/[,.;:].*$/, '').slice(0, 60);
  const base = { name: 'new_attribute', label, shownWhen, mandatory: true, helpText: `${PREFIX}read it on the latest image.` };
  if (words.includes('year')) return { possible: true, why: `${PREFIX}a year.`, ...none, attributes: [attribute({ ...base, valueType: 'integer', lowest: '2000', highest: '2024', message: 'A year from 2000 to 2024' })] };
  if (/percent|%|cover/.test(words)) return { possible: true, why: `${PREFIX}a percentage.`, ...none, attributes: [attribute({ ...base, valueType: 'integer', lowest: '0', highest: '100', message: 'From 0 to 100' })] };
  if (words.includes('class')) {
    return { possible: true, why: `${PREFIX}three classes.`, ...none, lists: [{ list: 'classes', label: `${label} classes` }], answers: classes, attributes: [attribute({ ...base, valueType: 'choice', list: 'classes' })] };
  }
  return { possible: true, why: `${PREFIX}a yes or no.`, ...none, attributes: [attribute(base)] };
}

/** The question after a yes/no or a choice, shown only when it is yes or the list's first item */
function suggestRelevance(req: AiRequest): unknown {
  const { structure } = helpTurn(req);
  const asked = structure.questions.filter((q) => !q.calculated && !q.fromPlotFile);
  const out: Array<{ question: string; why: string; when: unknown }> = [];
  asked.forEach((c, i) => {
    const next = asked.slice(i + 1).find((q) => !q.shownWhen && q.place === c.place && !out.some((o) => o.question === q.name));
    if (!next || out.length >= 2) return;
    if (c.type === 'yesNo') {
      out.push({ question: next.name, why: `${PREFIX}${next.label} looks like a follow-up of ${c.label}.`, when: { kind: 'all', parts: [{ question: c.name, test: 'is', value: true }] } });
    } else if (c.type === 'choice') {
      const code = structure.lists.find((l) => l.name === c.list)?.codes[0];
      if (code) out.push({ question: next.name, why: `${PREFIX}${next.label} may matter only when ${c.label} is ${code.label}.`, when: { kind: 'all', parts: [{ question: c.name, test: 'is', value: code.code }] } });
    }
  });
  return { suggestions: out };
}

const IPCC = [
  ['FL', 'Forest land', 'Land with trees over 5 m and a canopy cover over 10 % on more than 0.5 ha.'],
  ['CL', 'Cropland', 'Land with crops, fields in rows or bare between seasons.'],
  ['GL', 'Grassland', 'Pastures and rangelands, grass or shrubs below the forest thresholds.'],
  ['WL', 'Wetlands', 'Land covered or saturated by water for all or part of the year.'],
  ['SL', 'Settlements', 'Buildings, roads and other built-up land.'],
  ['OL', 'Other land', 'Bare soil, rock, ice and land in none of the other categories.'],
];
const CATCH_ALL = [
  ['OTH', 'Other', 'None of the items above.'],
  ['NS', 'Not sure', 'The imagery does not allow a decision.'],
];

/** The six IPCC categories for an empty list or one asked for so, else a catch-all; numbers after numbers */
function suggestItems(req: AiRequest): unknown {
  const { lines } = helpTurn(req);
  const existing = jsonLine<HelpList>(lines, 'code_list')?.items ?? [];
  const asked = (jsonLine<string>(lines, 'description') ?? '').toLowerCase();
  const under = /^Propose items under the item "([^"]+)"/.exec(lines.find((l) => l.startsWith('Propose items under')) ?? '')?.[1];
  const numbers = existing.length > 0 && existing.every((i) => /^\d+$/.test(i.code));
  const next = numbers ? Math.max(...existing.map((i) => Number(i.code))) + 1 : 0;
  const items = !under && (existing.length === 0 || asked.includes('ipcc')) ? IPCC : CATCH_ALL;
  return {
    why: `${PREFIX}items made from a fixed list.`,
    // Codes are unique in the whole list, labels only among siblings: "Other" again under an item, with a code of its own
    items: items.map(([code, label, description], n) => ({ code: numbers ? String(next + n) : under ? `${under}_${code}` : code, label, description: `${PREFIX}${description}` })),
  };
}

function reviewList(req: AiRequest): unknown {
  const items = jsonLine<HelpList>(helpTurn(req).lines, 'code_list')?.items ?? [];
  const findings: Array<{ text: string; codes: string[] }> = [];
  if (!items.some((i) => /other|otr|autre|outr|diğer|sure|unknown/i.test(i.label))) findings.push({ text: `${PREFIX}the list has no catch-all item such as “Other”.`, codes: [] });
  const words = items.filter((i) => !/^\d+$/.test(i.code));
  if (words.length > 0 && words.length < items.length) findings.push({ text: `${PREFIX}some codes are numbers and others are not.`, codes: words.map((i) => i.code) });
  return { findings };
}

function describeQuestion(req: AiRequest): unknown {
  const q = jsonLine<{ label: string }>(helpTurn(req).lines, 'question');
  return { text: `${PREFIX}Look at the plot on the most recent very high resolution image and choose what best describes ${q?.label ?? 'it'}. When the images disagree, use the latest clear one.` };
}

function describeItems(req: AiRequest): unknown {
  const { lines } = helpTurn(req);
  const items = jsonLine<HelpList>(lines, 'code_list')?.items ?? [];
  const codes = jsonLine<string[]>(lines, 'codes') ?? [];
  return { descriptions: codes.map((code) => ({ code, text: `${PREFIX}${items.find((i) => i.code === code)?.label ?? code} covers most of the plot on the most recent image.` })) };
}

function firstText(req: AiRequest): string {
  return req.turns.find((t) => t.role === 'user')?.text ?? '';
}

/** What a tool sent in this conversation (its project_data), by tool name; the last call wins. */
function toolData(req: AiRequest, name: string): Record<string, unknown> | null {
  let found: Record<string, unknown> | null = null;
  for (const t of req.turns) {
    for (const r of t.results ?? []) {
      const data = (r.result as { project_data?: unknown } | null)?.project_data;
      if (r.name === name && data && typeof data === 'object') found = data as Record<string, unknown>;
    }
  }
  return found;
}

/** The finding a follow-up is about (pasted as data in its first turn), or null. */
function findingOf(req: AiRequest): { questions: string[]; plots: string[] } | null {
  const text = firstText(req);
  if (!text.startsWith('A finding of')) return null;
  try {
    const f = (JSON.parse(text.split('\n')[1]) as { project_data?: { questions?: unknown; plots?: unknown } }).project_data ?? {};
    const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
    return { questions: strings(f.questions), plots: strings(f.plots) };
  } catch {
    return { questions: [], plots: [] };
  }
}

function report(req: AiRequest) {
  const agreement = toolData(req, 'get_agreement') ?? {};
  const questions = (Array.isArray(agreement.questions) ? agreement.questions : []) as AgreementQuestion[];
  const differences = (toolData(req, 'get_differences')?.differences ?? []) as Difference[];
  const worst = questions
    .filter((q) => q.checks > 0 && q.agreeing < q.checks)
    .sort((a, b) => a.agreeing / a.checks - b.agreeing / b.checks || b.checks - a.checks)[0];
  const checked = typeof agreement.plotsChecked === 'number' ? agreement.plotsChecked : 0;
  const differing = typeof agreement.plotsDiffering === 'number' ? agreement.plotsDiffering : 0;
  const health = healthFinding(req);
  if (!worst) {
    return {
      summary: `${PREFIX}${checked} plots were checked, and the checks agree with the first assessments on every question.`,
      findings: health ? [health.finding] : [],
      recheckPlots: [],
      surveyChanges: health ? [health.change] : [],
    };
  }
  // Questions are named by their label in texts (as the system instruction asks), the key only in the lists.
  const name = typeof worst.label === 'string' && worst.label !== '' ? worst.label : worst.key;
  const ofWorst = differences.filter((d) => (d.answers ?? []).some((a) => a.question === worst.key));
  const plots = ofWorst.map((d) => d.plot).slice(0, 5);
  const persons = [...new Set(ofWorst.map((d) => d.firstAssessor).filter((p): p is string => typeof p === 'string' && p.length > 0))].slice(0, 2);
  return {
    summary: `${PREFIX}${differing} of ${checked} checked plots have an answer that differs between the first assessment and the check. The question that differs most is ${name}.`,
    findings: [
      {
        title: `Checks often disagree on ${name}`,
        explanation: `${worst.checks - worst.agreeing} of ${worst.checks} checks of this question give another answer than the first assessment.`,
        cause: 'unclear_question',
        questions: [worst.key],
        persons,
        plots,
        suggestedNote: `Before you answer ${name}, read its help text and compare the options with what you see on the plot.`,
      },
      ...(health ? [health.finding] : []),
    ],
    recheckPlots: plots,
    surveyChanges: [
      { question: worst.key, suggestion: 'Say more clearly in the help text how to choose between the options.' },
      ...(health && health.change.question !== worst.key ? [health.change] : []),
    ],
  };
}

/** From get_survey_health: the first question often left empty or answered "other", with its figures. */
function healthFinding(req: AiRequest) {
  const rows = (toolData(req, 'get_survey_health')?.questions ?? []) as HealthQuestion[];
  for (const q of rows) {
    const name = typeof q.label === 'string' && q.label !== '' ? q.label : q.key;
    const reasons = (q.reasons ?? []).map((r) => r.reason);
    let explanation: string | null = null;
    if (reasons.includes('often_empty') && typeof q.emptyPercent === 'number') {
      explanation = `It is left empty on ${q.emptyPercent} % of the ${q.saysIfEmpty} plots that say whether it was.`;
    } else if (reasons.includes('often_other') && q.otherLike && typeof q.otherLike.percentOfAnswered === 'number') {
      explanation = `${q.otherLike.plots} of ${q.answered} plots (${q.otherLike.percentOfAnswered} %) answer it with an option like "other" or "unknown".`;
    }
    if (explanation === null) continue;
    return {
      finding: { title: `${name} may need rewording`, explanation, cause: 'unclear_question', questions: [q.key], persons: [], plots: [], suggestedNote: null },
      change: { question: q.key, suggestion: 'Check whether the options cover what collectors see, and say when the question applies.' },
    };
  }
  return null;
}

function answer(req: AiRequest) {
  const first = firstText(req);
  const finding = findingOf(req);
  if (!finding) {
    return { text: `${PREFIX}the agreement figures were read to answer this question. Look at the findings of the report for the details.`, plots: [], note: null };
  }
  // The question by its label, as get_confusions gave it (the key only when it gave none).
  const confusions = toolData(req, 'get_confusions');
  const question = typeof confusions?.label === 'string' && confusions.label !== '' ? confusions.label : (finding.questions[0] ?? 'this question');
  if (first.includes('Draft a guidance note')) {
    return {
      text: `${PREFIX}a short note can help collectors tell the options apart.`,
      plots: [],
      note: `When you answer ${question}, read the help text first and choose the option that fits most of the plot.`,
    };
  }
  if (first.includes('checked again')) {
    return { text: `${PREFIX}these plots have answers that differ between the first assessment and the check.`, plots: finding.plots, note: null };
  }
  return {
    text: `${PREFIX}this finding is about ${question}. The first assessments and the checks of its plots choose different options, which often means the options are hard to tell apart.`,
    plots: finding.plots,
    note: null,
  };
}

interface ReviewedQuestion {
  name: string;
  /** A table's column: table/column */
  ref?: string;
  kind: 'question' | 'table';
  type?: string;
  label?: Record<string, string>;
  checks?: unknown[];
  columns?: ReviewedQuestion[];
}
interface ReviewedList {
  name: string;
  items: Array<{ code: string; label?: Record<string, string> }>;
}

/**
 * A review of one part of the survey, the same every time: in a part with cards, a label written again in the second
 * language for the first question with one, a range for the first number with no check (else the first number), and advice to rename a
 * question (no change); in a part with lists, an item added to the first list; in every part, a finding about a
 * question the survey does not have (the server drops it) and a show-when of a question on itself (the server refuses
 * the change and keeps the finding as advice).
 */
function reviewSurvey(req: AiRequest): { findings: unknown[] } {
  const line = firstText(req).split('\n').find((l) => l.startsWith('{"review_part"')) ?? '{}';
  const part = (JSON.parse(line) as { review_part?: { cards?: Array<{ items: ReviewedQuestion[] }>; lists?: ReviewedList[] } }).review_part ?? {};
  const questions = (part.cards ?? []).flatMap((c) => c.items).flatMap((i) => (i.kind === 'table' ? (i.columns ?? []) : [i]));
  const findings: unknown[] = [];
  const labelled = questions.find((q) => q.label && Object.keys(q.label).length > 1);
  if (labelled?.label) {
    const language = Object.keys(labelled.label)[1]!;
    findings.push({
      about: { kind: 'question', name: labelled.ref ?? labelled.name },
      category: 'translation',
      importance: 'high',
      text: `${PREFIX}the label in "${language}" could say the same as in the other languages more closely.`,
      change: { kind: 'text', part: 'label', language, text: `${labelled.label[language]} (test)` },
    });
  }
  const numbers = questions.filter((q) => q.type === 'integer' || q.type === 'decimal');
  const number = numbers.find((q) => !(q.checks ?? []).length) ?? numbers[0];
  if (number) {
    findings.push({
      about: { kind: 'question', name: number.ref ?? number.name },
      category: 'check',
      importance: 'medium',
      text: `${PREFIX}a number with no range: 0 to 100 is likely.`,
      change: { kind: 'rule', rule: JSON.stringify({ kind: 'range', flag: 'warning', message: 'Between 0 and 100 (test)', min: { number: 0, inclusive: true }, max: { number: 100, inclusive: true } }) },
    });
  }
  const first = questions[0];
  if (first) {
    findings.push({ about: { kind: 'question', name: first.ref ?? first.name }, category: 'wording', importance: 'low', text: `${PREFIX}its name could say more about what it asks (rename it by hand).` });
    findings.push({
      about: { kind: 'question', name: first.ref ?? first.name },
      category: 'relevance',
      importance: 'low',
      text: `${PREFIX}shown only when it is answered (a condition the survey check refuses).`,
      change: { kind: 'shownWhen', when: JSON.stringify({ kind: 'all', parts: [{ question: first.name, test: 'answered' }] }) },
    });
  }
  const list = (part.lists ?? [])[0];
  if (list) {
    findings.push({
      about: { kind: 'list', name: list.name },
      category: 'structure',
      importance: 'medium',
      text: `${PREFIX}no catch-all item for an answer the list does not have.`,
      change: { kind: 'item', code: 'fake_other', label: 'Other (test)', description: 'Anything the other items do not cover (test).' },
    });
  }
  findings.push({ about: { kind: 'question', name: 'no_such_question' }, category: 'mistake', importance: 'high', text: `${PREFIX}about a question the survey does not have.` });
  return { findings };
}

/**
 * A change asked for, the same every time: a request about labels gets the first question's label, in every language
 * it has, ending in " (shorter)"; a request about a check gets a range of 0 to 100 on the first number; anything else
 * a reply that nothing can be proposed.
 */
function askSurvey(req: AiRequest): { reply: string; findings: unknown[] } {
  const lines = firstText(req).split('\n');
  const partsLine = lines.find((l) => l.startsWith('{"survey_parts"')) ?? '{}';
  const requestLine = lines.find((l) => l.startsWith('{"request"')) ?? '{}';
  const parts = (JSON.parse(partsLine) as { survey_parts?: Array<{ cards?: Array<{ items: ReviewedQuestion[] }> }> }).survey_parts ?? [];
  const request = (JSON.parse(requestLine) as { request?: string }).request ?? '';
  const questions = parts.flatMap((p) => p.cards ?? []).flatMap((c) => c.items).flatMap((i) => (i.kind === 'table' ? (i.columns ?? []) : [i]));
  if (/label/i.test(request)) {
    const q = questions.find((x) => x.label && Object.keys(x.label).length > 0);
    if (q?.label) {
      return {
        reply: `${PREFIX}the first question's label, shorter, in each language.`,
        findings: Object.entries(q.label).map(([language, text]) => ({
          about: { kind: 'question', name: q.ref ?? q.name },
          category: 'wording',
          importance: 'medium',
          text: `${PREFIX}a shorter label in "${language}".`,
          change: { kind: 'text', part: 'label', language, text: `${text} (shorter)` },
        })),
      };
    }
  }
  const number = questions.find((q) => q.type === 'integer' || q.type === 'decimal');
  if (/check|range/i.test(request) && number) {
    return {
      reply: `${PREFIX}a range of 0 to 100.`,
      findings: [{ about: { kind: 'question', name: number.ref ?? number.name }, category: 'check', importance: 'medium', text: `${PREFIX}between 0 and 100.`, change: { kind: 'rule', rule: JSON.stringify({ kind: 'range', flag: 'warning', message: 'Between 0 and 100 (test)', min: { number: 0, inclusive: true }, max: { number: 100, inclusive: true } }) } }],
    };
  }
  return { reply: `${PREFIX}nothing can be proposed for this request.`, findings: [] };
}

/** A finding written nested, as the model writes it: one flat object, "none", "" or 0 where a field does not apply */
function flatFinding(raw: unknown): Record<string, unknown> {
  const f = raw as { about: { kind: string; name?: string; check?: number; code?: string }; category: string; importance: string; text: string; change?: Record<string, unknown> };
  const c = f.change ?? {};
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    about: f.about.kind,
    name: f.about.name ?? '',
    check: f.about.check ?? 0,
    code: f.about.code ?? '',
    category: f.category,
    importance: f.importance,
    text: f.text,
    change: f.change ? str(c.kind) : 'none',
    part: str(c.part) || 'none',
    language: str(c.language),
    value: str(c.text) || str(c.label),
    rule: str(c.rule),
    when: str(c.when),
    answer: str(c.answer) || 'none',
    newCode: str(c.code),
    description: str(c.description),
    under: str(c.under),
  };
}
