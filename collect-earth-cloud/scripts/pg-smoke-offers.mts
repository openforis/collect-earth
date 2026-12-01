// Smoke test of people added by username or email (src/routes/offers.ts, migration 055) on a THROWAWAY PostgreSQL
// (drops and creates `ceoffers` and `ce_offers_app`), as the app role: added by name and by confirmed email, listed for
// the project and the person, the same offer when added again, accepted into a member, declined, taken back, an id of
// another project not found, and the offers gone with their project and their account.
//   npx tsx scripts/pg-smoke-offers.mts 55481        (the superuser is postgres / pw on localhost)
import pg from 'pg';
import { PostgresStore } from '../src/store/postgres.js';
import { runMigrations } from '../src/store/migrate.js';
import { buildServer } from '../src/server.js';

const port = process.argv[2] ?? '55481';
const host = `localhost:${port}`;
const ownerUrl = `postgres://ceown:pw@${host}/ceoffers`;
const appUrl = `postgres://ce_offers_app:apppw@${host}/ceoffers`;
let failures = 0;
const check = (what: string, ok: boolean, extra: unknown = '') => {
  if (!ok) failures += 1;
  console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : JSON.stringify(extra).slice(0, 600));
};
const sup = new pg.Client({ connectionString: `postgres://postgres:pw@${host}/postgres` });
await sup.connect();
await sup.query('DROP DATABASE IF EXISTS ceoffers');
await sup.query('DROP ROLE IF EXISTS ce_offers_app');
await sup.query("DO $$ BEGIN CREATE ROLE ceown LOGIN PASSWORD 'pw' CREATEROLE; EXCEPTION WHEN duplicate_object THEN NULL; END $$");
await sup.query('CREATE DATABASE ceoffers OWNER ceown');
await sup.end();
await runMigrations(ownerUrl, () => {}, { appDatabaseUrl: appUrl });
const store = new PostgresStore(appUrl);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const app = await buildServer({ store, config: { port: 0, host: '127.0.0.1', storeBackend: 'postgres', setupCode: 'X', rateLimitPerMinute: 0 } as any, webDir: null });
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const owner = (await app.inject({ method: 'POST', url: '/v1/setup', payload: { setupCode: 'X', username: 'owner', password: 'owner-password' } })).json();
const project = async (name: string) => (await app.inject({ method: 'POST', url: '/v1/projects', headers: bearer(owner.token), payload: { name } })).json().projectId as string;
const pid = await project('Forest 2026');
const other = await project('Other');
const account = async (username: string, email?: string) => {
  const user = await store.createUser({ username, passwordHash: 'not-used', email: null });
  if (email) {
    await store.setEmail(user.id, email);
    await store.confirmEmail(user.id, email, Date.now());
  }
  return { userId: user.id, token: await store.createSession(user.id) };
};
const add = (who: string, role = 'operator', p = pid) => app.inject({ method: 'POST', url: `/v1/projects/${p}/offers`, headers: bearer(owner.token), payload: { who, role } });
const mine = async (token: string) => (await app.inject({ method: 'GET', url: '/v1/me/offers', headers: bearer(token) })).json().offers as { id: string; projectName: string; role: string; offeredBy: string }[];

const ana = await account('ana');
const bea = await account('bea', 'bea@example.org');
const byName = await add('ana', 'reviewer');
check('added by username (201)', byName.statusCode === 201, byName.json());
const byMail = await add('BEA@example.org');
check('added by confirmed email', byMail.statusCode === 201 && byMail.json().offer.username === 'bea', byMail.json());
const again = await add('ana', 'admin');
check('added again: the same offer, its role changed (200)', again.statusCode === 200 && again.json().offer.id === byName.json().offer.id && again.json().offer.role === 'admin', again.json());
const listed = (await app.inject({ method: 'GET', url: `/v1/projects/${pid}/offers`, headers: bearer(owner.token) })).json().offers;
check('the project lists both, the oldest first', listed.map((o: { username: string }) => o.username).join() === 'ana,bea', listed);
const anas = await mine(ana.token);
check('the person sees the project, the role and who added them', anas.length === 1 && anas[0].projectName === 'Forest 2026' && anas[0].role === 'admin' && anas[0].offeredBy === 'owner', anas);
check('an offer id of another project is not found there', (await app.inject({ method: 'DELETE', url: `/v1/projects/${other}/offers/${anas[0].id}`, headers: bearer(owner.token) })).statusCode === 404);
check('an id that is no uuid is not found', (await app.inject({ method: 'POST', url: '/v1/me/offers/not-a-uuid/accept', headers: bearer(ana.token) })).statusCode === 404);
check('someone else cannot accept it', (await app.inject({ method: 'POST', url: `/v1/me/offers/${anas[0].id}/accept`, headers: bearer(bea.token) })).statusCode === 404);
const accepted = await app.inject({ method: 'POST', url: `/v1/me/offers/${anas[0].id}/accept`, headers: bearer(ana.token) });
check('accepted: a member with the role', accepted.statusCode === 200 && accepted.json().role === 'admin' && (await store.getMembership(pid, ana.userId))?.role === 'admin', accepted.json());
check('the project is on their list', (await store.listMemberships(ana.userId)).some((m) => m.projectId === pid));
const beas = await mine(bea.token);
check('declined: gone, no member', (await app.inject({ method: 'POST', url: `/v1/me/offers/${beas[0].id}/decline`, headers: bearer(bea.token) })).statusCode === 204 && (await store.getMembership(pid, bea.userId)) === null && (await mine(bea.token)).length === 0);
const third = (await add('bea')).json().offer.id as string;
check('taken back by the coordinator', (await app.inject({ method: 'DELETE', url: `/v1/projects/${pid}/offers/${third}`, headers: bearer(owner.token) })).statusCode === 204 && (await mine(bea.token)).length === 0);
const actions = (await store.listAudit(pid, { limit: 20 })).map((e) => e.action);
check('the log has the four actions', ['offer.created', 'offer.accepted', 'offer.declined', 'offer.cancelled'].every((a) => actions.includes(a as never)), actions);
await add('bea', 'operator', pid);
await add('bea', 'operator', other);
await store.deleteProject(other);
check('gone with its project', (await mine(bea.token)).map((o) => o.projectName).join() === 'Forest 2026');
await store.deleteUser(bea.userId);
check('gone with the account', (await store.listProjectOffers(pid)).length === 0);

await app.close();
await store.close?.();
console.log(failures === 0 ? 'ALL OK' : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
