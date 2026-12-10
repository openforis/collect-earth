// What the real Collect Earth answers to the form, step by step, recorded for the preview's tests
// (web/src/project/previewRecord.test.ts): the preview's record must settle as Collect's does.
//
//   npx tsx scripts/record-form-answers.mts <fixture.json> [plot index]
//
// The fixture (collect-earth/collect-earth-app/src/test/resources/designer/form-answers/<survey>.json) holds the steps
// (a save's values, a row added, a row taken off) and, after this ran, what Collect Earth answered to each: every
// attribute's value, and for what it reports so, whether it is shown and in error. Before running it: start Collect
// Earth (2.0, on :8028) with a project whose survey is the fixture's (templates/collect_earth_<survey>.idm.xml in a
// project file), type an operator name, and choose a plot nobody answered (the index in its plot file, 0 by default).
// The steps are kept as they are; only the answers are written again.
import { readFileSync, writeFileSync } from 'node:fs';

const DESK = process.env.COLLECT_EARTH ?? 'http://localhost:8028/earth';
const [fixturePath, plotIndex = '0'] = process.argv.slice(2);
if (!fixturePath) throw new Error('usage: record-form-answers.mts <fixture.json> [plot index]');

interface Step { say: string; op: 'save' | 'add' | 'delete'; values?: Record<string, string>; entity?: string; infos?: unknown }
const steps: Step[] = JSON.parse(readFileSync(fixturePath, 'utf8'));
const PATHS = { save: 'save-data-expanded', add: 'create-entity', delete: 'delete-entity' };
/** What Collect Earth fills itself, or reads from the plot file: not the survey's logic */
const SYSTEM = /^collect_(boolean_actively_saved|date_actively_saved_on|coord_location|text_(id|operator|plot_file))$/;

const plot = (await (await fetch(`${DESK}/plotsGeoJson`)).json()).features[Number(plotIndex)].properties;
const model = await (await fetch(`${DESK}/surveyForm`)).json();
const base: Record<string, string> = { collect_coord_location: `${plot.latitude},${plot.longitude}` };
const keys = String(plot.id).split(',');
(model.keys as string[]).forEach((name, i) => (base[name] = keys[i]));
const fromPlotFile = new Set<string>([...(model.keys as string[]), ...(model.csvFields as string[])]);

for (const step of steps) {
  const body = new URLSearchParams({ placemarkId: plot.id, currentStep: '0', partialUpdate: 'true' });
  for (const [k, v] of Object.entries({ ...base, ...(step.values ?? {}) })) body.append(`values[${encodeURIComponent(k)}]`, v);
  if (step.entity) body.append('entityName', step.entity);
  const answer = await (await fetch(`${DESK}/${PATHS[step.op]}`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8', Accept: 'application/json' },
    body,
  })).json();
  if (!answer.success) throw new Error(`${step.say}: Collect Earth refused it: ${answer.message}`);
  const infos: Record<string, { value: string; visible: boolean; inError: boolean }> = {};
  for (const [name, info] of Object.entries(answer.inputFieldInfoByParameterName as Record<string, { value?: string; visible?: boolean; inError?: boolean }>).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (SYSTEM.test(name) || fromPlotFile.has(name)) continue;
    infos[name] = { value: info.value ?? '', visible: !!info.visible, inError: !!info.visible && !!info.inError };
  }
  step.infos = infos;
  console.log(`${step.say}: ${Object.keys(infos).length} attributes`);
}
// one line for a step's question, one per attribute answered: a change of Collect's answers reads in a diff
const lines = steps.map((step) => {
  const { infos, ...asked } = step;
  const answered = Object.entries((infos ?? {}) as Record<string, unknown>).map(([name, info]) => `  ${JSON.stringify(name)}: ${JSON.stringify(info)}`);
  return `${JSON.stringify(asked).slice(0, -1)}, "infos": {\n${answered.join(',\n')}\n }}`;
});
writeFileSync(fixturePath, `[\n${lines.join(',\n')}\n]\n`);
