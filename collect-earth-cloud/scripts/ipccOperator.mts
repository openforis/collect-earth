// A person answering the IPCC template's form (templates/collect_earth_ipcc.idm.xml) in Collect Earth, for the stress
// runs (stress-mapathons.mts): the form's own server stand-in (the designer's preview, web/src/project/previewFormServer.ts),
// which settles the record as Collect does (relevance, calculated values, checks), is sent the answers one after the
// other as the form sends them, and what it answers decides the next one: a question shown and required, the items its
// sub-list offers. The record's summary is then what Collect Earth sends (BalloonInputFieldsUtils: every attribute by its
// parameter name, the empty ones too), and its XML is laid out as Collect writes a record.
//
// The choices are a person's: the land use of the plot drawn from the country's shares, land cover that matches it,
// mostly no change since the first year, a forest's dynamics, a few plots of several land uses, some comments.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { surveyDesign } from '../src/survey/design.js';
import { formModel } from '../src/survey/formModel.js';
import { translator } from '../web/src/i18n.js';
import { itemFields, type Field } from '../web/src/shared/form/model.js';
import { PREVIEW_PLOT, previewFormServer } from '../web/src/project/previewFormServer.js';
import { words } from '../web/src/project/surveyDesignView.js';

// The form reads its page's origin when it is in a frame: here it is no page
(globalThis as { window?: unknown }).window ??= { location: { origin: 'http://localhost' } };

/** The shares of the land uses (IPCC categories) of a country's plots, in percent */
export type LandUseShares = Record<'F' | 'C' | 'G' | 'S' | 'W' | 'O', number>;

/** A plot of the plot file: its keys and the values Collect Earth reads from its row */
export interface PlotRow {
  id: string;
  round: string;
  lat: number;
  lon: number;
  /** The plot file's other columns by name (elevation, slope, aspect, climate, soil, gez, country, province, district) */
  values: Record<string, string>;
}

export interface Answered {
  summary: Record<string, string>;
  xml: string;
  /** The summary of a moment halfway, as a sync catches a plot being answered (a draft) */
  draft: Record<string, string>;
  submitted: boolean;
  problems: string[];
}

const TEMPLATE = fileURLToPath(new URL('../templates/collect_earth_ipcc.idm.xml', import.meta.url));

/** The form of the IPCC survey, read once: its fields, their kinds, the calculated ones */
export function ipccForm(surveyXml: Uint8Array = readFileSync(TEMPLATE), language = 'en') {
  const design = surveyDesign(surveyXml);
  const w = words(design, language, translator('en'));
  const model = formModel(design, language, PREVIEW_PLOT);
  const fields: Field[] = model.tabs.flatMap((t) => t.items.flatMap((i) => itemFields(i, 0)));
  const calculated = new Set(design.calculated.map((q) => q.name));
  return { design, w, model, fields, calculated };
}
export type IpccForm = ReturnType<typeof ipccForm>;

const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)];
const chance = (p: number) => Math.random() < p;
function weighted<K extends string>(shares: Record<K, number>): K {
  const entries = Object.entries(shares) as [K, number][];
  let r = Math.random() * entries.reduce((s, [, v]) => s + v, 0);
  for (const [k, v] of entries) if ((r -= v) <= 0) return k;
  return entries[entries.length - 1][0];
}

/** The land cover of a land use, as percent per element, adding up to 80-100 (the survey's check) */
type Cover = Record<string, number>;
const COVER: Record<string, () => Cover> = {
  F: () => pick<Cover>([{ trees: 70, shrubs: 10, grass: 10, bareSoil: 2 }, { trees: 80, shrubs: 10, grass: 6 }, { trees: 60, shrubs: 20, grass: 10, bareSoil: 4 }, { trees: 90, grass: 6 }]),
  C: () => pick<Cover>([{ crops: 70, tof: 10, bareSoil: 10, housing: 2 }, { crops: 80, grass: 10, tof: 4 }, { crops: 60, bareSoil: 20, tof: 6, shrubs: 4 }]),
  G: () => pick<Cover>([{ grass: 60, shrubs: 20, trees: 6, bareSoil: 10 }, { grass: 80, shrubs: 10, bareSoil: 6 }, { grass: 50, shrubs: 30, trees: 8, bareSoil: 10 }]),
  S: () => pick<Cover>([{ housing: 50, infrastucture: 20, grass: 10, tof: 10 }, { housing: 70, infrastucture: 20, bareSoil: 6 }]),
  W: () => pick<Cover>([{ water_body: 80, grass: 10, shrubs: 6 }, { water_body: 60, grass: 20, trees: 10, shrubs: 4 }]),
  O: () => pick<Cover>([{ bareSoil: 80, shrubs: 10, grass: 4 }, { bareSoil: 60, shrubs: 20, grass: 10, trees: 2 }, { bareSoil: 90, shrubs: 4 }]),
};
const ELEMENTS = ['trees', 'tof', 'crops', 'grass', 'shrubs', 'housing', 'infrastucture', 'water_body', 'bareSoil'];

/**
 * One plot answered as a person answers it and submitted. `operator` is the person's name, `shares` the country's land
 * uses, `firstYear` the survey's first year (a change happens after it).
 */
export async function answerPlot(form: IpccForm, plot: PlotRow, operator: string, shares: LandUseShares, savedOn: Date = new Date()): Promise<Answered> {
  const server = previewFormServer(form.w);
  let infos: Record<string, { value?: string | null; visible?: boolean; inError?: boolean; errorMessage?: string | null; possibleCodedItems?: { code: string }[] | null }> = {};
  let submitted = false;
  const save = async (values: Record<string, string>, submit = false) => {
    const body = new URLSearchParams({ placemarkId: PREVIEW_PLOT });
    for (const [k, v] of Object.entries(values)) body.set(`values[${k}]`, v);
    if (submit) body.set('values[collect_boolean_actively_saved]', 'true');
    const answer = await (await server.fetch('save-data-expanded', { method: 'POST', body: body.toString() })).json();
    infos = answer.inputFieldInfoByParameterName ?? infos;
    if (submit) submitted = answer.activelySaved === true;
  };
  const options = (name: string): string[] => {
    const field = form.fields.find((f) => f.name === name);
    return (infos[name]?.possibleCodedItems ?? field?.code?.items ?? []).map((o) => o.code);
  };
  const shown = (name: string) => infos[name]?.visible === true;

  // The plot as Collect Earth opens it: its keys and its plot file's values
  const fromFile: Record<string, string> = {};
  for (const f of form.fields) {
    const column = /^collect_(?:text|integer|real|code)_(.+)$/.exec(f.name)?.[1];
    if (column && plot.values[column] !== undefined && form.design.fromPlotFile.some((q) => q.name === column)) fromFile[f.name] = plot.values[column];
  }
  // fromPlotFile attributes are not form fields: written by their parameter names as Collect Earth does
  for (const q of form.design.fromPlotFile) {
    const v = plot.values[q.name];
    if (v === undefined || v === '') continue;
    const prefix = q.type === 'integer' ? 'integer' : q.type === 'decimal' ? 'real' : q.type === 'choice' ? 'code' : 'text';
    fromFile[`collect_${prefix}_${q.name}`] = v;
  }
  await save({ collect_text_id: plot.id, collect_code_round: plot.round, ...fromFile });

  // What the plot is now, and was in the first year
  const now = weighted(shares);
  const changed = chance(0.12);
  const before = changed ? weighted({ ...shares, [now]: 0 }) : now;

  // The land cover: what the land use looks like from above
  const cover = COVER[now]();
  // One land use, or several (a plot on a border): then the trees are no more than the forest's share (the survey's check)
  const several = chance(0.08);
  const other = weighted({ ...shares, [now]: 0 });
  const main = pick([60, 70, 80]);
  if (several) {
    // The other land use shows in the land cover too (the survey asks for it: crops on a cultivated part)
    const sign: Record<string, string> = { F: 'trees', C: 'crops', G: 'grass', S: 'housing', W: 'water_body', O: 'bareSoil' };
    const largest = Object.entries(cover).sort((a, b) => b[1] - a[1])[0][0];
    if (!cover[sign[other]]) {
      cover[sign[other]] = 10;
      cover[largest] -= 10;
    }
    const forest = now === 'F' ? main : other === 'F' ? 100 - main : 0;
    const trees = cover.trees ?? 0;
    if (trees > forest) {
      const kept = [0, 2, 4, 6, 8, 10, 20, 30, 40, 50, 60, 70, 80, 90].filter((c) => c <= forest).pop() ?? 0;
      cover.shrubs = (cover.shrubs ?? 0) + trees - kept;
      cover.trees = kept;
      if (cover.shrubs > 90) cover.shrubs = 90;
    }
  }
  const coverCode = (n: number | undefined) => (n ? String([2, 4, 6, 8, 10, 20, 30, 40, 50, 60, 70, 80, 90].reduce((b, c) => (Math.abs(c - n) < Math.abs(b - n) ? c : b))) : 'na');
  await save(Object.fromEntries(ELEMENTS.map((e) => [`collect_entity_land_cover[${e}].code_coverage`, coverCode(cover[e])])));
  const treeCover = Number(infos['collect_entity_land_cover[trees].code_coverage']?.value) || 0;

  if (several) {
    await save({ collect_code_plot_distribution: 'multiple' });
    await save(Object.fromEntries(['F', 'C', 'G', 'S', 'W', 'O'].map((u) => [`collect_entity_land_use[${u}].code_coverage`, u === now ? String(main) : u === other ? String(100 - main) : 'na'])));
  } else {
    await save({ collect_code_plot_distribution: 'single' });
    await save({ collect_code_land_use_whole_plot: now });
  }
  const draft = summaryOf(form, infos, operator, plot, false, savedOn);

  // The conversion since the first year: the category's own (no change) or from the land use it was
  const conversions = options('collect_code_land_use_subcategory');
  const conversion = conversions.find((c) => c === `${before}${now}`) ?? conversions.find((c) => c[0] === c[1]) ?? pick(conversions);
  if (conversion) await save({ collect_code_land_use_subcategory: conversion });

  const dynamics = () => infos.collect_code_forest_dynamics?.value ?? '';
  for (let round = 0; round < 6; round++) {
    // The rest: each question shown and required in its turn, as the form asks for it
    for (let i = 0; i < 40; i++) {
      const field = form.fields.find((f) => !f.calculated && !f.readOnly && shown(f.name) && (infos[f.name]?.value ?? '') === '' && infos[f.name]?.inError);
      if (!field) break;
      await save({ [field.name]: choose(field, options(field.name), treeCover, dynamics()) });
    }
    // What a check refuses is answered again, as a person changes an answer the form marks (which may ask for more)
    const wrong = form.fields.filter((f) => !f.calculated && !f.readOnly && shown(f.name) && infos[f.name]?.inError && options(f.name).length > 1);
    if (wrong.length === 0) break;
    for (const f of wrong) await save({ [f.name]: choose(f, options(f.name).filter((o) => o !== infos[f.name]?.value), treeCover, dynamics()) });
  }
  // What the last change asked for
  for (let i = 0; i < 40; i++) {
    const field = form.fields.find((f) => !f.calculated && !f.readOnly && shown(f.name) && (infos[f.name]?.value ?? '') === '' && infos[f.name]?.inError);
    if (!field) break;
    await save({ [field.name]: choose(field, options(field.name), treeCover, dynamics()) });
  }
  if (chance(0.05)) await save({ collect_text_comments: pick(['Cloud cover in the recent imagery', 'Not sure about the year of change', 'Small settlement at the edge of the plot', 'Seasonal water body', 'Checked with the historical imagery']) });
  await save({}, true);
  const problems = Object.entries(infos)
    .filter(([, i]) => i.visible && i.inError)
    .map(([n, i]) => `${n}: ${i.errorMessage ?? 'in error'}`);
  return { summary: summaryOf(form, infos, operator, plot, submitted, savedOn), xml: xmlOf(form, infos, operator, plot, submitted, savedOn), draft, submitted, problems };
}

/** An answer a person gives a question the form asks for */
function choose(field: Field, options: string[], treeCover = 0, dynamics = ''): string {
  const name = field.name;
  // The tree cover before: more than now after a degradation, less after a reforestation (the survey's checks)
  if (name.endsWith('previous_tree_cover')) {
    const numbers = options.filter((o) => /^\d+$/.test(o));
    const fits = numbers.filter((o) => (dynamics === 'degradation' ? Number(o) > treeCover : dynamics === 'reforestation' ? Number(o) < treeCover : true));
    if (fits.length) return pick(fits);
  }
  if (field.type === 'boolean') {
    if (name.endsWith('assessment_confidence')) return chance(0.85) ? 'true' : 'false';
    if (name.endsWith('second_lu_change')) return chance(0.03) ? 'true' : 'false';
    if (name.endsWith('subdivision_change')) return chance(0.06) ? 'true' : 'false';
    return chance(0.5) ? 'true' : 'false';
  }
  if (options.length === 0) return field.type === 'integer' || field.type === 'real' ? String(Math.floor(Math.random() * 100)) : 'n/a';
  if (name.endsWith('forest_dynamics')) {
    // A forest whose trees cover all they can was not degraded; one with few trees did not grow back
    const w = { none: 70, degradation: treeCover >= 90 ? 0 : 20, reforestation: treeCover <= 2 ? 0 : 10 };
    const allowed = options.filter((o) => o in w);
    if (allowed.length) return weighted(Object.fromEntries(allowed.map((o) => [o, w[o as keyof typeof w]])) as Record<string, number>);
  }
  // Years: recent changes more often than old ones
  if (options.every((o) => /^\d{4}$/.test(o))) {
    const years = options.map(Number).filter((y) => y < new Date().getFullYear()).sort((a, b) => b - a);
    if (years.length) return String(years[Math.min(years.length - 1, Math.floor(Math.random() ** 1.5 * years.length))]);
  }
  return pick(options);
}

/** The flat answers Collect Earth sends with a record: every attribute of the form by its parameter name */
function summaryOf(form: IpccForm, infos: Record<string, { value?: string | null }>, operator: string, plot: PlotRow, submitted: boolean, savedOn: Date): Record<string, string> {
  const summary: Record<string, string> = {};
  for (const [name, info] of Object.entries(infos)) summary[name] = info.value ?? '';
  summary.collect_text_operator = operator;
  summary.collect_boolean_actively_saved = submitted ? 'true' : 'false';
  summary.collect_date_actively_saved_on = submitted ? `${savedOn.getMonth() + 1}/${savedOn.getDate()}/${savedOn.getFullYear()}` : '';
  summary.collect_coord_location = `${plot.lat},${plot.lon}`;
  summary.collect_text_plot_file = 'my-plots.csv';
  return summary;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The record as Collect writes it (DataMarshaller): the attributes answered, not the calculated ones, in the form's order */
function xmlOf(form: IpccForm, infos: Record<string, { value?: string | null }>, operator: string, plot: PlotRow, submitted: boolean, savedOn: Date): string {
  const at = savedOn.toISOString().replace('Z', '+00:00');
  const lines = [`<?xml version='1.0' standalone='yes' ?>`, `<plot step="1" created="${at}" modified="${at}">`];
  const value = (tag: string, v: string, indent = '  ') => lines.push(`${indent}<${tag}>`, `${indent}  <value>${esc(v)}</value>`, `${indent}</${tag}>`);
  const code = (tag: string, v: string, indent = '  ') => lines.push(`${indent}<${tag}>`, `${indent}  <code>${esc(v)}</code>`, `${indent}</${tag}>`);
  value('id', plot.id);
  code('round', plot.round);
  value('operator', operator);
  value('actively_saved', submitted ? 'true' : 'false');
  if (submitted) lines.push('  <actively_saved_on>', `    <year>${savedOn.getFullYear()}</year>`, `    <month>${savedOn.getMonth() + 1}</month>`, `    <day>${savedOn.getDate()}</day>`, '  </actively_saved_on>');
  lines.push('  <location>', `    <x>${plot.lon}</x>`, `    <y>${plot.lat}</y>`, '    <srs>EPSG:4326</srs>', '  </location>');
  const entities = new Map<string, Map<string, [string, string][]>>();
  for (const [name, info] of Object.entries(infos)) {
    const v = info.value ?? '';
    if (v === '') continue;
    const entity = /^collect_entity_([^[]+)\[([^\]]*)\]\.([a-z]+)_(.+)$/.exec(name);
    if (entity) {
      const rows = entities.get(entity[1]) ?? new Map<string, [string, string][]>();
      const row = rows.get(entity[2]) ?? [];
      row.push([entity[3], entity[4]]);
      (row as unknown as Record<string, string>)[entity[4]] = v;
      rows.set(entity[2], row);
      entities.set(entity[1], rows);
      continue;
    }
    const plain = /^collect_([a-z]+)_(.+)$/.exec(name);
    if (!plain || form.calculated.has(plain[2]) || ['id', 'round', 'operator', 'actively_saved', 'actively_saved_on', 'location'].includes(plain[2])) continue;
    (plain[1] === 'code' ? code : value)(plain[2], v);
  }
  for (const [entity, rows] of entities) {
    for (const row of rows.values()) {
      lines.push(`  <${entity}>`);
      for (const [type, attr] of row) {
        if (form.design.calculated.some((q) => q.name === attr)) continue;
        const v = (row as unknown as Record<string, string>)[attr];
        (type === 'code' ? code : value)(attr, v, '    ');
      }
      lines.push(`  </${entity}>`);
    }
  }
  lines.push('</plot>');
  return lines.join('\n');
}
