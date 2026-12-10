// Smoke test of the survey review in the background (docs/plans/2026-12-08-survey-review.md, "In the background") on
// a THROWAWAY PostgreSQL (it drops and creates the database `cereview` and the role `ce_review_app`), as the app role
// under Row-Level Security (JSONB keeps a result's values, not the order of its keys): a running run's progress stores its result so far (updateAiRun with `result`), a progress
// without one keeps it, a run failed as stale keeps it (what a review interrupted had reviewed), and its end replaces it.
//
//   docker run -d --rm --name ce-pg-smoke -e POSTGRES_PASSWORD=pw -p 55488:5432 postgres:16
//   npm run smoke:pg:review -- 55488        (the superuser is postgres / pw on localhost)
import { isDeepStrictEqual } from 'node:util';
import pg from 'pg';
import { PostgresStore } from '../src/store/postgres.js';
import { runMigrations } from '../src/store/migrate.js';
import type { AiRunWindow } from '../src/types.js';

const port = process.argv[2] ?? '55488';
const host = `localhost:${port}`;
const superUrl = `postgres://postgres:pw@${host}/postgres`;
const ownerUrl = `postgres://cereviewown:pw@${host}/cereview`;
const appUrl = `postgres://ce_review_app:apppw@${host}/cereview`;
let failures = 0;
const check = (what: string, ok: boolean, extra: unknown = '') => {
  if (!ok) failures += 1;
  console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : JSON.stringify(extra).slice(0, 700));
};

const sup = new pg.Client({ connectionString: superUrl });
await sup.connect();
await sup.query('DROP DATABASE IF EXISTS cereview');
await sup.query('DROP ROLE IF EXISTS ce_review_app');
await sup.query("DO $$ BEGIN CREATE ROLE cereviewown LOGIN PASSWORD 'pw' CREATEROLE; EXCEPTION WHEN duplicate_object THEN NULL; END $$");
await sup.query('CREATE DATABASE cereview OWNER cereviewown');
await sup.end();

await runMigrations(ownerUrl, () => {}, { appDatabaseUrl: appUrl });
const store = new PostgresStore(appUrl, { statementTimeoutMs: 60_000 });

const now = Date.now();
const w: AiRunWindow = { now: now - 600_000, staleBefore: 0, dayStart: 0, monthStart: 0, reportsPerDay: 50, followUpsPerDay: 50, monthlyTokens: 1e9 };
const coord = await store.createUser({ username: 'coord', passwordHash: 'x', email: null });
const p = await store.createProject({ name: 'P' });
await store.addMembership(p.projectId, coord.id, 'admin');
const started = await store.startAiRun(p.projectId, { kind: 'survey_review', startedBy: coord.id, model: 'm' }, w);
check('a review starts', started.ok, started);
if (!started.ok) process.exit(1);
const id = started.run.id;
const partial = { result: { parts: 2, pendingParts: 1, findings: [{ id: 'f1', text: 'Ça « marche » <ok>' }] }, reuse: { parts: [{ hash: 'a', output: { findings: [] } }, { hash: 'b', output: null }] } };
await store.updateAiRun(p.projectId, id, { inputTokens: 10, outputTokens: 20, toolCalls: [], result: partial });
let row = await store.getAiRun(p.projectId, id);
check('its progress stores the result so far', row?.status === 'running' && isDeepStrictEqual(row.result, partial) && row.inputTokens === 10, row);
await store.updateAiRun(p.projectId, id, { inputTokens: 11, outputTokens: 21, toolCalls: [] });
row = await store.getAiRun(p.projectId, id);
check('a progress without a result keeps it', isDeepStrictEqual(row?.result, partial) && row?.outputTokens === 21, row);
await store.updateAiRun(p.projectId, id, { inputTokens: 11, outputTokens: 21, toolCalls: [], result: null });
row = await store.getAiRun(p.projectId, id);
check('a null result empties it', row?.result === null, row);
await store.updateAiRun(p.projectId, id, { inputTokens: 12, outputTokens: 22, toolCalls: [], result: partial });
const failed = await store.failStaleAiRuns(p.projectId, now - 60_000, 'interrupted', 'stopped', now);
row = await store.getAiRun(p.projectId, id);
check('a review failed as stale keeps what it had', failed === 1 && row?.status === 'failed' && row.errorCode === 'interrupted' && isDeepStrictEqual(row.result, partial), row);
await store.updateAiRun(p.projectId, id, { inputTokens: 99, outputTokens: 99, toolCalls: [], result: { late: true } });
row = await store.getAiRun(p.projectId, id);
check('a run ended takes no more progress', row?.inputTokens === 12 && isDeepStrictEqual(row.result, partial), row);

const next = await store.startAiRun(p.projectId, { kind: 'survey_review', startedBy: coord.id, model: 'm' }, { ...w, now });
if (next.ok) {
  await store.updateAiRun(p.projectId, next.run.id, { inputTokens: 1, outputTokens: 1, toolCalls: [], result: partial });
  await store.finishAiRun(p.projectId, next.run.id, { status: 'done', finishedAt: now, inputTokens: 5, outputTokens: 5, toolCalls: [], result: { done: true }, error: null, errorCode: null });
  row = await store.getAiRun(p.projectId, next.run.id);
  check('its end replaces the result so far', row?.status === 'done' && isDeepStrictEqual(row.result, { done: true }), row);
} else check('a second review starts once the first ended', false, next);

await store.close();
console.log(failures === 0 ? 'ALL OK' : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
