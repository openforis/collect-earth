// Mapathons at once on a Collect Earth Cloud server, through its own API as the dashboard and Collect Earth call it, with
// the IPCC survey answered as people answer it (scripts/ipccOperator.mts: the form settles each record as Collect does),
// and everything left on the server afterwards to look at, the analysis first.
//
// For each country: a coordinator signs up, makes a project from the IPCC template, makes its plots from SIGRID (the
// country's grid at the spacing nearest PLOTS plots), fills the plot file's extra columns from Earth Engine (the
// Explorer, as the dashboard does before an upload), uploads it, invites its operators (each signs up from the link),
// divides the plots between them (nearby plots together) and publishes it. With CHECK_ALL the project's check sampling is
// "100% of the submitted plots": every plot a person submits goes to another person too. Each coordinator also makes a
// coordinator's invitation link (OUT/links.txt), for the person who wants to look at the projects with their own account.
//
// Then each mapathon runs in a process of its own (one per core): every operator does what Collect Earth does in a cloud
// project (signs in, reads the project, its survey and the person's plots, every two minutes the plot layout and the
// imagery settings, every five minutes the person's plots again; each plot answered, a quarter of them caught halfway by
// a sync as a draft, sent gzipped in records:batch, a busy answer sent again later), until every plot the person holds is
// done and no new one comes; the coordinator clicks through the dashboard's pages meanwhile. A process stopped halfway
// goes on where it was when started again (OUT/progress-<m>.json).
//
//   BASE=https://cloud.example.org OUT=stress-run npx tsx scripts/stress-mapathons.mts            # all of it
//   BASE=https://cloud.example.org STEP=collect OUT=stress-run npx tsx scripts/stress-mapathons.mts  # again from the collection
//
// Settings (environment): BASE (required, no default: the run makes accounts and projects there); OUT (the folder of
// the run: state.json and accounts.csv, both private, the reports);
// COUNTRIES (Mali:fr,Colombia:es,Uzbekistan:en, the survey's language after the colon); CHECK_ALL (the country whose
// plots are all done twice: Colombia); PEOPLE per mapathon (12); PLOTS per mapathon (10000); PACE_S seconds between two
// plots of an operator (2-5); YEARS of the survey (2000-2025); AUTH_PER_MINUTE (20: the server's limit per address is 60).
//
// Nothing is deleted at the end. Plot locations are not written to the logs or the reports.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { strFromU8, unzipSync } from 'fflate';
import { answerPlot, ipccForm, type IpccForm, type LandUseShares, type PlotRow } from './ipccOperator.mjs';

const env = process.env;
if (!env.BASE) {
  console.error('BASE is not set: give the server to load, e.g. BASE=https://cloud.example.org');
  process.exit(1);
}
const BASE = env.BASE.replace(/\/+$/, '');
const OUT = resolve(env.OUT ?? 'stress-run');
const STEP = env.STEP ?? 'all';
const COUNTRIES = (env.COUNTRIES ?? 'Mali:fr,Colombia:es,Uzbekistan:en').split(',').map((c) => {
  const [name, language] = c.split(':');
  return { name: name.trim(), language: (language ?? 'en').trim() };
});
const CHECK_ALL = env.CHECK_ALL ?? 'Colombia';
const PEOPLE = Number(env.PEOPLE ?? 12);
const PLOTS = Number(env.PLOTS ?? 10_000);
const [PACE_LO, PACE_HI] = (env.PACE_S ?? '2-5').split('-').map(Number);
const [FIRST_YEAR, LAST_YEAR] = (env.YEARS ?? '2000-2025').split('-').map(Number);
const AUTH_PER_MINUTE = Number(env.AUTH_PER_MINUTE ?? 20);
/** Seconds between two pages a coordinator opens (15-30); COORD_ANALYSIS=0 leaves the analysis page out */
const [COORD_LO, COORD_HI] = (env.COORD_S ?? '15-30').split('-').map(Number);
const COORD_ANALYSIS = env.COORD_ANALYSIS !== '0';
/** The share of the plots a sync catches halfway, sent as a draft before the plot is finished (0.25) */
const DRAFT_SHARE = Number(env.DRAFT_SHARE ?? 0.25);
const MAPATHON = env.MAPATHON; // set in a mapathon's own process
/** FILL=0: the plot file's columns are left as SIGRID gives them (a server without the Explorer's grid key) */
const FILL = env.FILL !== '0';

/** The land uses of each country's plots, roughly as its land is (percent) */
const SHARES: Record<string, LandUseShares> = {
  Mali: { F: 5, C: 18, G: 45, S: 1, W: 2, O: 29 },
  Colombia: { F: 52, C: 8, G: 33, S: 1, W: 3, O: 3 },
  Uzbekistan: { F: 3, C: 20, G: 47, S: 2, W: 3, O: 25 },
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const between = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
const log = (msg: string) => console.log(`${new Date().toISOString()} ${MAPATHON ? `[${MAPATHON}] ` : ''}${msg}`);

interface Account { username: string; password: string; role: 'coordinator' | 'operator'; userId?: string }
interface Mapathon {
  country: string; language: string; checkAll: boolean;
  projectId: string; name: string; fileId: string; plots: number; spacingKm: number;
  coordinator: Account; operators: Account[];
  coordinatorLink?: string;
}
interface State { runId: string; base: string; mapathons: Mapathon[] }

mkdirSync(OUT, { recursive: true, mode: 0o700 });
const STATE = join(OUT, 'state.json');
const readState = (): State => JSON.parse(readFileSync(STATE, 'utf8'));
const writeState = (s: State) => writeFileSync(STATE, JSON.stringify(s, null, 1), { mode: 0o600 });

// --- requests ------------------------------------------------------------------------------------------------------

interface Sample { ms: number; status: number }
const samples = new Map<string, Sample[]>();
const errors: string[] = [];
/** The failed requests by endpoint and status, all of them */
const errorCounts = new Map<string, number>();
const authTimes: number[] = [];
async function authSlot() {
  for (;;) {
    const now = Date.now();
    while (authTimes.length && authTimes[0] <= now - 60_000) authTimes.shift();
    if (authTimes.length < AUTH_PER_MINUTE) return void authTimes.push(now);
    await sleep(authTimes[0] + 60_000 - now + 100);
  }
}

interface Answer { status: number; text: string; json: () => any; retryAfter: string | null; headers: Headers | null }
async function call(label: string, method: string, path: string, token: string | null, body?: unknown, raw?: { data: Buffer; type: string; gzip?: boolean }, timeoutMs = 120_000): Promise<Answer> {
  if (/^(login|register|signup)$/.test(label)) await authSlot();
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  let payload: BodyInit | undefined;
  if (raw) {
    headers['content-type'] = raw.type;
    if (raw.gzip) headers['content-encoding'] = 'gzip';
    payload = new Uint8Array(raw.data);
  } else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const started = performance.now();
  let status = 0;
  let text = '';
  let retryAfter: string | null = null;
  let resHeaders: Headers | null = null;
  try {
    const res = await fetch(BASE + path, { method, headers, body: payload, signal: AbortSignal.timeout(timeoutMs) });
    status = res.status;
    retryAfter = res.headers.get('retry-after');
    resHeaders = res.headers;
    text = await res.text();
  } catch (err) {
    text = err instanceof Error ? (err.cause instanceof Error ? err.cause.message : err.message) : String(err);
  }
  const key = label;
  if (!samples.has(key)) samples.set(key, []);
  samples.get(key)!.push({ ms: performance.now() - started, status });
  // No body in the errors: a plot file or a record holds plot locations
  if (status === 0 || status >= 400) {
    const line = `${new Date().toISOString()} ${label} ${status} ${status === 0 ? text.slice(0, 120) : safeReason(text)}`;
    if (errors.length < 300) errors.push(line);
    errorCounts.set(`${label} ${status}`, (errorCounts.get(`${label} ${status}`) ?? 0) + 1);
    // As they happen, so a long run can be looked at while it goes
    appendFileSync(join(OUT, `errors-${MAPATHON ?? 'setup'}.log`), line + '\n');
  }
  return { status, text, retryAfter, headers: resHeaders, json: () => { try { return JSON.parse(text); } catch { return {}; } } };
}
/** An error answer's reason, without anything else it carries */
function safeReason(text: string): string {
  try {
    const j = JSON.parse(text);
    return `${j.error ?? ''} ${j.code ?? ''} ${typeof j.reason === 'string' ? j.reason.slice(0, 160) : ''}`.trim();
  } catch {
    return text.slice(0, 80).replace(/[-\d.]{6,}/g, '…');
  }
}
function must(what: string, a: Answer, ok = [200, 201]): Answer {
  if (!ok.includes(a.status)) throw new Error(`${what}: ${a.status} ${safeReason(a.text)}`);
  return a;
}
async function login(a: Account): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    const r = await call('login', 'POST', '/v1/auth/login', null, { username: a.username, password: a.password });
    if (r.status === 200) return r.json().token as string;
    if (attempt >= 8) throw new Error(`sign-in of ${a.username}: ${r.status} ${safeReason(r.text)}`);
    await sleep((r.status === 429 ? Number(r.retryAfter ?? 30) : 10) * 1000);
  }
}

// --- setup ---------------------------------------------------------------------------------------------------------

const password = () => `St-${randomBytes(12).toString('base64url')}`;

/** A plot file's columns filled from Earth Engine through the server (grid/columns), as the dashboard does before an upload */
const FILLS: Record<string, string> = { elevation: 'elevation', slope: 'slope', aspect: 'aspect', climate: 'climate', soil: 'soil', gez: 'gez', country: 'country', province: 'province', district: 'district' };
async function fillColumns(projectId: string, token: string, csv: string): Promise<{ csv: string; filled: number; calls: number }> {
  const lines = csv.replace(/\n$/, '').split('\n');
  const header = lines[0].split(',');
  const lat = header.indexOf('YCoordinate');
  const lon = header.indexOf('XCoordinate');
  const fill = header.flatMap((h, index) => (FILLS[h.toLowerCase()] ? [{ index, column: FILLS[h.toLowerCase()] }] : []));
  const columns = [...new Set(fill.map((f) => f.column))];
  const rows = lines.slice(1).map((l) => l.split(','));
  let filled = 0;
  let calls = 0;
  const batches: number[][] = [];
  for (let i = 0; i < rows.length; i += 2000) batches.push(Array.from({ length: Math.min(2000, rows.length - i) }, (_, k) => i + k));
  let next = 0;
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (next < batches.length) {
      const batch = batches[next++];
      const points = batch.map((r) => [Number(rows[r][lat]), Number(rows[r][lon])]);
      let answer: Answer | null = null;
      for (let attempt = 0; attempt < 6; attempt++) {
        answer = await call('dashboard: fill columns (Earth Engine)', 'POST', `/v1/projects/${projectId}/grid/columns`, token, { points, columns }, undefined, 200_000);
        calls++;
        if (answer.status === 200) break;
        await sleep([2000, 5000, 10000, 20000, 30000, 60000][attempt]);
      }
      if (answer?.status !== 200) throw new Error(`grid/columns: ${answer?.status} ${safeReason(answer?.text ?? '')}`);
      const a = answer.json() as { columns: string[]; rows: (string | number)[][] };
      batch.forEach((r, n) => {
        for (const f of fill) {
          const cell = rows[r][f.index];
          if (cell !== '' && !/^[-+]?0+(\.0*)?$/.test(cell)) continue;
          const v = a.rows[n]?.[a.columns.indexOf(f.column)];
          if (v === undefined || v === null || v === '') continue;
          const text = String(v);
          rows[r][f.index] = /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
          filled++;
        }
      });
    }
  }));
  return { csv: [lines[0], ...rows.map((r) => r.join(','))].join('\n') + '\n', filled, calls };
}

async function setup(): Promise<State> {
  const runId = new Date().toISOString().slice(5, 10).replace('-', '') + randomBytes(2).toString('hex');
  const state: State = { runId, base: BASE, mapathons: [] };
  const accounts: Account[] = [];
  const writeAccounts = () => writeFileSync(join(OUT, 'accounts.csv'), ['username,password,role,project', ...state.mapathons.flatMap((m) => [m.coordinator, ...m.operators].map((a) => `${a.username},${a.password},${a.role},${m.country}`))].join('\n') + '\n', { mode: 0o600 });
  for (const c of COUNTRIES) {
    const short = c.name.toLowerCase().slice(0, 3);
    const coordinator: Account = { username: `stress-${runId}-${short}-coord`, password: password(), role: 'coordinator' };
    const operators: Account[] = Array.from({ length: PEOPLE }, (_, i) => ({ username: `stress-${runId}-${short}-op${String(i + 1).padStart(2, '0')}`, password: password(), role: 'operator' }));
    accounts.push(coordinator, ...operators);
    const m: Mapathon = { country: c.name, language: c.language, checkAll: c.name === CHECK_ALL, projectId: '', name: `Stress test ${new Date().toISOString().slice(0, 10)}: ${c.name} mapathon (IPCC, SIGRID)`, fileId: '', plots: 0, spacingKm: 0, coordinator, operators };
    state.mapathons.push(m);
    // Written before anything is made: a run stopped halfway leaves usable accounts
    writeAccounts();
    log(`${c.name}: the coordinator signs up`);
    const signed = must('signup', await call('signup', 'POST', '/v1/auth/signup', null, { username: coordinator.username, password: coordinator.password, acceptTerms: true }));
    const token = (signed.json().token as string) || (await login(coordinator));
    m.projectId = must('create the project', await call('dashboard: create project', 'POST', '/v1/projects', token, { name: m.name })).json().projectId;
    writeState(state);
    must('the survey from the IPCC template', await call('dashboard: survey from template', 'POST', `/v1/projects/${m.projectId}/survey/new`, token, { template: 'ipcc', title: m.name, language: c.language, years: { first: FIRST_YEAR, last: LAST_YEAR } }));
    // SIGRID: the spacing whose plots in the whole country are nearest the number wanted
    const facts = must('SIGRID country', await call('dashboard: SIGRID facts', 'POST', `/v1/projects/${m.projectId}/sigrid`, token, { country: c.name }, undefined, 300_000)).json() as { spacings: number[]; selected: number[] };
    let best = 0;
    facts.spacings.forEach((s, i) => { if (Math.abs(facts.selected[i] - PLOTS) < Math.abs(facts.selected[best] - PLOTS)) best = i; });
    m.spacingKm = facts.spacings[best];
    log(`${c.name}: SIGRID ${m.spacingKm} km gives ${facts.selected[best]} plots (spacings ${facts.spacings.map((s, i) => `${s}km=${facts.selected[i]}`).join(' ')})`);
    const generated = must('SIGRID plots', await call('dashboard: SIGRID generate', 'POST', `/v1/projects/${m.projectId}/sigrid`, token, { country: c.name, spacingKm: m.spacingKm, generate: true }, undefined, 300_000));
    log(`${c.name}: filling the plot file's columns from Earth Engine`);
    const filled = FILL ? await fillColumns(m.projectId, token, generated.text) : { csv: generated.text, filled: 0, calls: 0 };
    log(`${c.name}: ${filled.filled} cells filled in ${filled.calls} calls`);
    const up = must('upload the plots', await call('dashboard: upload plot file', 'PUT', `/v1/projects/${m.projectId}/csv-files/sigrid-${short}-${m.spacingKm}km.csv`, token, undefined, { data: Buffer.from(filled.csv), type: 'text/csv' }, 300_000)).json();
    m.fileId = up.id;
    m.plots = up.plotCount ?? filled.csv.split('\n').length - 2;
    writeState(state);
    // The operators sign up from the invitation link
    const invite = must('invite', await call('dashboard: invite', 'POST', `/v1/projects/${m.projectId}/invites`, token, { role: 'operator', maxUses: PEOPLE, expiresInDays: 7 })).json().inviteToken as string;
    for (const o of operators) {
      const r = must(`register ${o.username}`, await call('register', 'POST', '/v1/auth/register', null, { username: o.username, password: o.password, inviteToken: invite }));
      o.userId = r.json().userId;
    }
    writeState(state);
    // Nearby plots together, as a coordinator divides them for people working in the field of view of each other
    let divided = await call('dashboard: divide plots', 'PUT', `/v1/projects/${m.projectId}/csv-files/${m.fileId}/distribution`, token, { mode: 'even', people: operators.map((o) => o.userId), order: 'nearby' }, undefined, 300_000);
    if (divided.status === 400) divided = await call('dashboard: divide plots', 'PUT', `/v1/projects/${m.projectId}/csv-files/${m.fileId}/distribution`, token, { mode: 'even', people: operators.map((o) => o.userId), order: 'file' }, undefined, 300_000);
    must('divide the plots', divided);
    if (m.checkAll) must('check sampling 100%', await call('dashboard: check sampling', 'PUT', `/v1/projects/${m.projectId}/sampling`, token, { checkers: null, firstN: null, percent: 100 }));
    const published = await call('dashboard: publish', 'PUT', `/v1/projects/${m.projectId}/status`, token, { status: 'active' });
    if (!(published.status === 409 && published.json().status === 'active')) must('publish', published);
    const link = must('coordinator link', await call('dashboard: invite', 'POST', `/v1/projects/${m.projectId}/invites`, token, { role: 'admin', maxUses: 1, expiresInDays: 30 })).json();
    m.coordinatorLink = link.joinUrl ?? `${BASE}${link.joinPath}`;
    writeState(state);
    log(`${c.name}: ready, ${m.plots} plots, ${PEOPLE} operators${m.checkAll ? ', every submitted plot checked by another operator' : ''}`);
  }
  writeFileSync(join(OUT, 'links.txt'), state.mapathons.map((m) => `${m.name}\n  ${BASE}/projects/${m.projectId}\n  coordinator invitation (open it signed in with your own account): ${m.coordinatorLink}\n`).join('\n'), { mode: 0o600 });
  return state;
}

// --- one mapathon (its own process) --------------------------------------------------------------------------------

interface Operator {
  account: Account; token: string;
  plots: PlotRow[]; version?: string;
  /** The plots the server took (stored), by record key: only these are kept in OUT/progress-<m>.json */
  done: Record<string, { at: number; submitted: boolean }>;
  /** The plots answered and on their way to the server (a batch waiting, or sent again after a busy answer) */
  inFlight: Set<string>;
  sent: number; drafts: number; notSubmitted: number;
}

async function runMapathon(m: Mapathon) {
  const progressFile = join(OUT, `progress-${m.country}.json`);
  const progress: Record<string, Operator['done']> = existsSync(progressFile) ? JSON.parse(readFileSync(progressFile, 'utf8')) : {};
  const coordinatorToken = await login(m.coordinator);
  // The survey as the server serves it (its years as the project made it)
  const cepAnswer = await fetch(`${BASE}/v1/projects/${m.projectId}/cep`, { headers: { authorization: `Bearer ${coordinatorToken}` } });
  if (!cepAnswer.ok) throw new Error(`project file: ${cepAnswer.status}`);
  const files = unzipSync(new Uint8Array(await cepAnswer.arrayBuffer()));
  const surveyPath = Object.keys(files).find((f) => f.endsWith('placemark.idm.xml')) ?? Object.keys(files).find((f) => f.endsWith('.idm.xml'))!;
  const form: IpccForm = ipccForm(files[surveyPath], m.language);
  const surveyUri = /<uri>([^<]+)<\/uri>/.exec(strFromU8(files[surveyPath]))?.[1] ?? '';
  const operators: Operator[] = [];
  for (const a of m.operators) operators.push({ account: a, token: await login(a), plots: [], done: progress[a.username] ?? {}, inFlight: new Set(), sent: 0, drafts: 0, notSubmitted: 0 });
  log(`${operators.length} operators signed in; ${Object.values(progress).reduce((n, d) => n + Object.keys(d).length, 0)} plots done before`);
  // A run stopped halfway (a restart of the machine) took with it the batches on their way: a plot is done only if the
  // server has its last save, as Collect Earth finds out from my-records at its start
  let redo = 0;
  for (const o of operators) {
    const r = await call('Collect Earth: my-records', 'GET', `/v1/projects/${m.projectId}/my-records`, o.token);
    if (r.status !== 200) throw new Error(`my-records of ${o.account.username}: ${r.status}`);
    const mine = r.json() as { keys: string[]; modifiedOn: number[] };
    const saved = new Map(mine.keys.map((k, i) => [k, mine.modifiedOn[i]]));
    for (const [k, d] of Object.entries(o.done)) {
      if ((saved.get(k) ?? -1) < d.at) { delete o.done[k]; redo++; }
    }
  }
  if (redo) log(`${redo} plots done before are not on the server (sends a stop took with it): done again`);
  const saveProgress = () => writeFileSync(progressFile, JSON.stringify(Object.fromEntries(operators.map((o) => [o.account.username, o.done]))), { mode: 0o600 });
  const timer = setInterval(saveProgress, 15_000);
  let batchRetries = 0;

  /** The person's plots, as Collect Earth asks for them (MyPlotsService) */
  async function readMyPlots(o: Operator) {
    const r = await call('Collect Earth: my-plots', 'GET', `/v1/projects/${m.projectId}/my-plots`, o.token);
    if (r.status === 401) o.token = await login(o.account);
    if (r.status !== 200) return;
    const a = r.json() as { version: string; plots: number; downloadPath: string };
    if (a.version === o.version) return;
    const file = await call('Collect Earth: my-plots.csv', 'GET', `${a.downloadPath}&plotFile=1`, o.token, undefined, undefined, 300_000);
    if (file.status !== 200) return;
    const lines = file.text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
    const header = lines[0].split(',');
    const at = (n: string) => header.findIndex((h) => h.toLowerCase() === n.toLowerCase());
    const [id, round, lat, lon] = [0, at('round'), at('YCoordinate'), at('XCoordinate')];
    o.plots = lines.slice(1).map((l) => {
      const cells = l.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.map((c) => c.replace(/,$/, '').replace(/^"(.*)"$/, '$1').replace(/""/g, '"'));
      return { id: cells[id], round: round >= 0 ? cells[round] : '1', lat: Number(cells[lat]), lon: Number(cells[lon]), values: Object.fromEntries(header.map((h, i) => [h.toLowerCase(), cells[i] ?? ''])) };
    });
    o.version = a.version;
  }

  async function send(o: Operator, envelopes: object[]) {
    const data = gzipSync(Buffer.from(JSON.stringify({ records: envelopes }), 'utf8'));
    let r = await call('Collect Earth: records:batch', 'POST', `/v1/projects/${m.projectId}/records:batch`, o.token, undefined, { data, type: 'application/json', gzip: true });
    for (let attempt = 1; (r.status === 503 || r.status === 429 || r.status === 0 || r.status >= 500 || r.status === 401) && attempt <= 30; attempt++) {
      batchRetries++;
      if (r.status === 401) o.token = await login(o.account);
      await sleep(Number(r.retryAfter ?? 15) * 1000 * between(1, 2));
      r = await call('Collect Earth: records:batch (sent again)', 'POST', `/v1/projects/${m.projectId}/records:batch`, o.token, undefined, { data, type: 'application/json', gzip: true });
    }
    return r.status === 200 ? (r.json().results as { recordKey: string; status: string }[]) : null;
  }

  /** The people with no plot in hand at the moment, and the checks the sampling has yet to hand out (checkAll) */
  const idle = new Set<Operator>();
  let checksPending = m.checkAll ? -1 : 0;
  async function operate(o: Operator) {
    await call('Collect Earth: project', 'GET', `/v1/projects/${m.projectId}`, o.token);
    await call('Collect Earth: my-assignment', 'GET', `/v1/projects/${m.projectId}/my-assignment`, o.token);
    await readMyPlots(o);
    let settingsAt = Date.now() + 120_000;
    let plotsAt = Date.now() + 300_000;
    let idleChecks = 0;
    const pending: Promise<unknown>[] = [];
    for (;;) {
      const key = (p: PlotRow) => `${p.id},${p.round}`;
      const next = o.plots.find((p) => !o.done[key(p)] && !o.inFlight.has(key(p)));
      if (!next) {
        // Nothing in hand: Collect Earth looks again at its next check; the person stops once nothing more comes
        // (with every plot checked by another person: once everyone is waiting and no check is left to hand out)
        idle.add(o);
        const waiting = m.checkAll && !(idle.size === operators.length && checksPending === 0);
        if (idleChecks >= 2 && !waiting) break;
        await sleep(60_000);
        idleChecks++;
        await readMyPlots(o);
        continue;
      }
      idle.delete(o);
      idleChecks = 0;
      const started = Date.now();
      await sleep(between(PACE_LO, PACE_HI) * 1000);
      const answered = await answerPlot(form, next, o.account.username, SHARES[m.country] ?? SHARES.Mali);
      const envelope = (summary: Record<string, string>, xml: string, submitted: boolean, at: number) => ({
        recordKey: key(next), surveyUri, operator: o.account.username, modifiedOn: at, activelySaved: submitted, step: 1,
        xml, summary, deleted: false, payloadVersion: 1, activeSeconds: Math.round((Date.now() - started) / 1000) + Math.floor(between(30, 240)),
      });
      // A sync catching the plot halfway: a draft first
      if (Math.random() < DRAFT_SHARE) {
        o.drafts++;
        pending.push(send(o, [envelope({ ...answered.draft, collect_text_operator: o.account.username }, answered.xml.replace('<value>true</value>', '<value>false</value>'), false, Date.now() - 1000)]));
      }
      const at = Date.now();
      if (!answered.submitted) o.notSubmitted++;
      // Done once the server took it, not before: a stop meanwhile leaves it to do again
      const k = key(next);
      o.inFlight.add(k);
      pending.push(sleep(2000).then(() => send(o, [envelope(answered.summary, answered.xml, answered.submitted, at)])).then((results) => {
        o.inFlight.delete(k);
        if (results?.[0]?.status === 'error') errors.push(`record ${o.account.username}: ${JSON.stringify(results[0]).slice(0, 160)}`);
        if (results && results[0]?.status !== 'error') {
          o.sent++;
          o.done[k] = { at, submitted: answered.submitted };
        }
      }));
      if (pending.length > 20) await Promise.all(pending.splice(0));
      if (Date.now() > settingsAt) {
        settingsAt = Date.now() + 120_000;
        // The project's settings (plot layout, imagery) and whether the survey changed
        await call('Collect Earth: project', 'GET', `/v1/projects/${m.projectId}`, o.token);
        await call('Collect Earth: survey revision', 'GET', `/v1/projects/${m.projectId}/survey/revision`, o.token);
      }
      if (Date.now() > plotsAt) {
        plotsAt = Date.now() + 300_000;
        await readMyPlots(o);
      }
    }
    await Promise.all(pending);
    log(`${o.account.username} finished: ${Object.keys(o.done).length} plots (${o.notSubmitted} left as drafts the form would not submit)`);
  }

  let running = true;
  async function coordinate() {
    const pages: [string, string][] = [
      ['dashboard: progress', `/v1/projects/${m.projectId}/progress`],
      ['dashboard: people', `/v1/projects/${m.projectId}/people`],
      ['dashboard: quality', `/v1/projects/${m.projectId}/quality`],
      ['dashboard: map', `/v1/projects/${m.projectId}/map/plots`],
      ['dashboard: review queue', `/v1/projects/${m.projectId}/quality/queue`],
      ['dashboard: plot file', `/v1/projects/${m.projectId}/csv-files/${m.fileId}/distribution`],
      ...(COORD_ANALYSIS ? [['dashboard: analysis', `/v1/projects/${m.projectId}/analysis`] as [string, string]] : []),
    ];
    let token = coordinatorToken;
    let samplingAt = 0;
    for (let i = 0; running; i++) {
      const [label, path] = pages[i % pages.length];
      const r = await call(label, 'GET', path, token, undefined, undefined, 300_000);
      if (r.status === 401) token = await login(m.coordinator);
      // Every plot checked by another person: the coordinator looks at the checks to hand out, and draws them now
      if (m.checkAll && Date.now() > samplingAt) {
        samplingAt = Date.now() + (idle.size === operators.length ? 30_000 : 180_000);
        const view = (await call('dashboard: check sampling', 'GET', `/v1/projects/${m.projectId}/sampling`, token)).json() as { pending?: { drawn: number } };
        const pending = view.pending?.drawn ?? -1;
        if (pending > 0) {
          await call('dashboard: check sampling, draw now', 'POST', `/v1/projects/${m.projectId}/sampling/draw`, token);
          checksPending = -1;
        } else checksPending = pending;
      }
      await sleep(between(COORD_LO, COORD_HI) * 1000);
    }
  }
  const coordinating = coordinate();
  const t0 = Date.now();
  const watch = setInterval(() => {
    const done = operators.reduce((n, o) => n + Object.keys(o.done).length, 0);
    log(`${done} plots done (${Math.round((Date.now() - t0) / 60000)} min), ${errors.length} errors so far`);
  }, 300_000);
  await Promise.all(operators.map((o) => operate(o)));
  running = false;
  clearInterval(watch);
  clearInterval(timer);
  saveProgress();
  await coordinating;
  writeFileSync(join(OUT, `report-${m.country}.json`), JSON.stringify({
    country: m.country, minutes: (Date.now() - t0) / 60000, batchRetries,
    plots: operators.reduce((n, o) => n + Object.keys(o.done).length, 0),
    submitted: operators.reduce((n, o) => n + Object.values(o.done).filter((d) => d.submitted).length, 0),
    drafts: operators.reduce((n, o) => n + o.drafts, 0),
    people: operators.map((o) => ({ username: o.account.username, plots: Object.keys(o.done).length, submitted: Object.values(o.done).filter((d) => d.submitted).length })),
    endpoints: timings(), errorCounts: Object.fromEntries(errorCounts), errors: errors.slice(0, 100),
  }, null, 1));
  log('done');
}

function timings() {
  const pct = (s: number[], p: number) => (s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] : 0);
  return Object.fromEntries([...samples].map(([k, list]) => {
    const ms = list.map((s) => s.ms).sort((a, b) => a - b);
    return [k, { calls: list.length, errors: list.filter((s) => s.status === 0 || s.status >= 400).length, p50: Math.round(pct(ms, 50)), p95: Math.round(pct(ms, 95)), max: Math.round(ms[ms.length - 1] ?? 0) }];
  }));
}

// --- the check and the report --------------------------------------------------------------------------------------

async function check(state: State) {
  const lines: string[] = [`Stress test on ${state.base}, run ${state.runId}`, ''];
  for (const m of state.mapathons) {
    const report = existsSync(join(OUT, `report-${m.country}.json`)) ? JSON.parse(readFileSync(join(OUT, `report-${m.country}.json`), 'utf8')) : null;
    const token = await login(m.coordinator);
    let people: { username: string; plots: { submitted: number } }[] = [];
    for (let attempt = 0; attempt < 60; attempt++) {
      const r = (await call('dashboard: people', 'GET', `/v1/projects/${m.projectId}/people`, token)).json() as { asOf: number | null; people: typeof people };
      people = r.people ?? [];
      if (r.asOf === null) break;
      await sleep(5000);
    }
    const sent = new Map<string, number>((report?.people ?? []).map((p: { username: string; submitted: number }) => [p.username, p.submitted]));
    // The People tab counts a person's own plots; with every plot checked, the checks done for others are on top
    const shownTotal = m.operators.reduce((n, o) => n + (people.find((p) => p.username === o.username)?.plots.submitted ?? 0), 0);
    const wrong = m.checkAll ? [] : m.operators.filter((o) => (people.find((p) => p.username === o.username)?.plots.submitted ?? -1) !== (sent.get(o.username) ?? 0));
    if (m.checkAll && report) lines.push(`  People tab: ${shownTotal} plots submitted by the person they were given to, ${report.submitted - shownTotal} checks by another person on top`);
    lines.push(`${m.name}`, `  ${state.base}/projects/${m.projectId}`, `  SIGRID ${m.spacingKm} km: ${m.plots} plots; ${m.operators.length} operators${m.checkAll ? '; every submitted plot checked by another operator' : ''}`);
    if (report) lines.push(`  ${report.plots} plots answered (${report.submitted} submitted, ${report.plots - report.submitted} left as drafts), ${report.drafts} drafts caught halfway, in ${report.minutes.toFixed(0)} min; batches sent again: ${report.batchRetries}`);
    lines.push(`  People tab: each operator's submitted plots as sent: ${wrong.length === 0 ? 'yes' : `NO for ${wrong.length}: ${wrong.slice(0, 3).map((o) => o.username).join(', ')}`}`);
    if (report) {
      lines.push('  endpoint                                      calls  errors   p50    p95     max (ms)');
      for (const [k, t] of Object.entries(report.endpoints as Record<string, { calls: number; errors: number; p50: number; p95: number; max: number }>).sort()) {
        lines.push(`  ${k.padEnd(44)} ${String(t.calls).padStart(6)} ${String(t.errors).padStart(6)} ${String(t.p50).padStart(6)} ${String(t.p95).padStart(6)} ${String(t.max).padStart(7)}`);
      }
      if (report.errors.length) lines.push(`  first errors: ${report.errors.slice(0, 8).join(' | ')}`);
    }
    lines.push('');
  }
  writeFileSync(join(OUT, 'report.txt'), lines.join('\n'));
  console.log(lines.join('\n'));
}

// --- the run -------------------------------------------------------------------------------------------------------

if (MAPATHON) {
  const m = readState().mapathons.find((x) => x.country === MAPATHON);
  if (!m) throw new Error(`no mapathon ${MAPATHON} in ${STATE}`);
  await runMapathon(m);
  process.exit(0);
}
const state = STEP === 'all' || STEP === 'setup' ? await setup() : readState();
if (STEP === 'all' || STEP === 'setup') log(`set up; the coordinator links are in ${join(OUT, 'links.txt')}`);
if (STEP === 'all' || STEP === 'collect') {
  await Promise.all(state.mapathons.map((m) => new Promise<void>((done) => {
    const child = spawn(process.execPath, ['--import', 'tsx', new URL(import.meta.url).pathname], { env: { ...env, MAPATHON: m.country, OUT }, stdio: 'inherit' });
    child.on('exit', (code) => {
      if (code !== 0) log(`${m.country}: its process ended with ${code}`);
      done();
    });
  })));
}
if (STEP !== 'setup') await check(state);
