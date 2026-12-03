// People added to a project by a coordinator, by username or email, who accept before they are members
// (src/routes/offers.ts, src/offerMail.ts, migration 055).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestMailer } from '../src/mail.js';
import { OFFER_WORDS, offerMail } from '../src/offerMail.js';
import { MAIL_LANGUAGES } from '../src/types.js';
import { bearer, makeContext, setupPlatformAdmin, type TestContext } from './helpers.js';

const BASE = 'https://ce.example.org';

describe('adding people by username or email', () => {
  let ctx: TestContext;
  let mailer: TestMailer;
  let coordinator: { token: string; userId: string };
  let projectId: string;

  const settled = async () => ctx.app.mailWork?.idle();
  const account = async (username: string, email?: string, confirmed = true) => {
    const user = await ctx.store.createUser({ username, passwordHash: 'not-used', email: null });
    if (email) {
      await ctx.store.setEmail(user.id, email);
      if (confirmed) await ctx.store.confirmEmail(user.id, email, Date.now());
    }
    return { userId: user.id, token: await ctx.store.createSession(user.id) };
  };
  const add = (who: string, role = 'operator', token = coordinator.token, pid = projectId) =>
    ctx.app.inject({ method: 'POST', url: `/v1/projects/${pid}/offers`, headers: bearer(token), payload: { who, role } });
  const mine = async (token: string) => (await ctx.app.inject({ method: 'GET', url: '/v1/me/offers', headers: bearer(token) })).json().offers;
  const answer = (token: string, id: string, how: 'accept' | 'decline') =>
    ctx.app.inject({ method: 'POST', url: `/v1/me/offers/${id}/${how}`, headers: bearer(token) });
  const offerMails = () => mailer.sent.filter((m) => m.tag === 'project.offer');

  beforeEach(async () => {
    mailer = new TestMailer();
    ctx = await makeContext({ publicBaseUrl: BASE, linkSecret: 'a-link-secret-of-at-least-32-characters!' }, { mailer });
    coordinator = await setupPlatformAdmin(ctx.app, 'coordinator', 'coordinator-pw');
    projectId = (await ctx.app.inject({ method: 'POST', url: '/v1/projects', headers: bearer(coordinator.token), payload: { name: 'Land use 2026' } })).json().projectId;
  });
  afterEach(async () => ctx.app.close());

  it('adds an account by its username as waiting: listed for both, a member only once they accept', async () => {
    const ana = await account('ana');
    const res = await add('ana', 'reviewer');
    expect(res.statusCode).toBe(201);
    const { offer, mailed } = res.json();
    expect(offer).toMatchObject({ userId: ana.userId, username: 'ana', role: 'reviewer', offeredBy: 'coordinator' });
    expect(mailed).toBe(false);
    const listed = (await ctx.app.inject({ method: 'GET', url: `/v1/projects/${projectId}/offers`, headers: bearer(coordinator.token) })).json().offers;
    expect(listed.map((o: { username: string }) => o.username)).toEqual(['ana']);
    expect(await mine(ana.token)).toEqual([expect.objectContaining({ id: offer.id, projectId, projectName: 'Land use 2026', role: 'reviewer', offeredBy: 'coordinator' })]);
    // Not in the project yet
    expect(await ctx.store.getMembership(projectId, ana.userId)).toBeNull();
    expect((await ctx.app.inject({ method: 'GET', url: `/v1/projects/${projectId}/overview`, headers: bearer(ana.token) })).statusCode).toBe(404);

    const accepted = await answer(ana.token, offer.id, 'accept');
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toEqual({ projectId, projectName: 'Land use 2026', role: 'reviewer' });
    expect(await ctx.store.getMembership(projectId, ana.userId)).toEqual({ projectId, role: 'reviewer' });
    expect(await mine(ana.token)).toEqual([]);
    expect((await ctx.app.inject({ method: 'GET', url: `/v1/projects/${projectId}/offers`, headers: bearer(coordinator.token) })).json().offers).toEqual([]);
    // Answered once
    expect((await answer(ana.token, offer.id, 'accept')).statusCode).toBe(404);
    const log = await ctx.store.listAudit(projectId, { limit: 10 });
    expect(log.map((e) => e.action)).toEqual(expect.arrayContaining(['offer.created', 'offer.accepted']));
  });

  it('an accepting that fails halfway leaves the offer to accept again', async () => {
    const ana = await account('ana');
    const { offer } = (await add('ana', 'reviewer')).json();
    const addMembership = ctx.store.addMembership.bind(ctx.store);
    ctx.store.addMembership = async () => {
      throw new Error('connection lost');
    };
    expect((await answer(ana.token, offer.id, 'accept')).statusCode).toBe(500);
    ctx.store.addMembership = addMembership;
    expect((await answer(ana.token, offer.id, 'accept')).statusCode).toBe(200);
    expect(await ctx.store.getMembership(projectId, ana.userId)).toEqual({ projectId, role: 'reviewer' });
  });

  it('finds an account by its confirmed email only, and asks for a username when two accounts share one', async () => {
    const bruno = await account('bruno', 'Bruno@Example.org');
    await account('carla', 'carla@example.org', false);
    expect((await add('bruno@example.org')).json().offer.username).toBe('bruno');
    // An address nobody confirmed could be anyone's
    expect((await add('carla@example.org')).json()).toEqual({ error: 'no_account' });
    await account('dora', 'shared@example.org');
    await account('eva', 'shared@example.org');
    const several = await add('shared@example.org');
    expect(several.statusCode).toBe(409);
    expect(several.json().error).toBe('several_accounts');
    expect(bruno.userId).toBeTruthy();
  });

  it('refuses names of no account, disabled accounts, members, and a bad role', async () => {
    expect((await add('nobody')).statusCode).toBe(404);
    const gone = await account('gone');
    await ctx.store.disableUser(gone.userId, coordinator.userId);
    expect((await add('gone')).json().error).toBe('no_account');
    expect((await add('coordinator')).json()).toMatchObject({ error: 'already_member' });
    await account('fede');
    expect((await add('fede', 'owner')).statusCode).toBe(400);
    expect((await add('  ')).statusCode).toBe(400);
  });

  it('adding someone again changes the role of the same offer, with no second mail', async () => {
    await account('gil', 'gil@example.org');
    const first = await add('gil');
    const again = await add('gil', 'admin');
    expect(again.statusCode).toBe(200);
    expect(again.json().offer).toMatchObject({ id: first.json().offer.id, role: 'admin' });
    await settled();
    expect(offerMails()).toHaveLength(1);
  });

  it('mails the confirmed address: the project, the role, who added them and where to answer', async () => {
    await account('hana', 'hana@example.org');
    const res = await add('hana');
    expect(res.json().mailed).toBe(true);
    await settled();
    const [mail] = offerMails();
    expect(mail.to).toBe('hana@example.org');
    expect(mail.subject).toContain('you were added to Land use 2026');
    expect(mail.text).toContain('coordinator added your account hana to the project Land use 2026');
    expect(mail.text).toContain('as a collector');
    expect(mail.text).toContain('Open Collect Earth to answer');
    expect(mail.text).toContain(`${BASE}/`);
  });

  it('accepting tells the coordinators as a join does', async () => {
    await ctx.store.setEmail(coordinator.userId, 'coord@example.org');
    await ctx.store.confirmEmail(coordinator.userId, 'coord@example.org', Date.now());
    const ivo = await account('ivo');
    const { offer } = (await add('ivo')).json();
    await answer(ivo.token, offer.id, 'accept');
    await settled();
    expect(mailer.sent.filter((m) => m.tag === 'project.joined').map((m) => m.subject)).toEqual([expect.stringContaining('ivo joined Land use 2026')]);
  });

  it('declining forgets it; only the person can answer it, and a coordinator can take it back', async () => {
    const jon = await account('jon');
    const kim = await account('kim');
    const { offer } = (await add('jon')).json();
    // Someone else's offer is as unknown
    expect((await answer(kim.token, offer.id, 'accept')).statusCode).toBe(404);
    expect((await answer(jon.token, offer.id, 'decline')).statusCode).toBe(204);
    expect(await ctx.store.getMembership(projectId, jon.userId)).toBeNull();
    expect(await mine(jon.token)).toEqual([]);

    const second = (await add('kim')).json().offer;
    const cancel = await ctx.app.inject({ method: 'DELETE', url: `/v1/projects/${projectId}/offers/${second.id}`, headers: bearer(coordinator.token) });
    expect(cancel.statusCode).toBe(204);
    expect(await mine(kim.token)).toEqual([]);
    expect((await answer(kim.token, second.id, 'accept')).statusCode).toBe(404);
    const actions = (await ctx.store.listAudit(projectId, { limit: 10 })).map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['offer.declined', 'offer.cancelled']));
  });

  it('only a coordinator of the project adds people', async () => {
    const lia = await account('lia');
    const { offer } = (await add('lia')).json();
    await answer(lia.token, offer.id, 'accept');
    await account('max');
    const byCollector = await add('max', 'operator', lia.token);
    expect(byCollector.statusCode).toBeGreaterThanOrEqual(400);
    expect(await ctx.store.listProjectOffers(projectId)).toEqual([]);
  });

  it('goes with the project and with the account', async () => {
    const ned = await account('ned');
    await add('ned');
    const other = (await ctx.app.inject({ method: 'POST', url: '/v1/projects', headers: bearer(coordinator.token), payload: { name: 'Other' } })).json().projectId;
    await add('ned', 'operator', coordinator.token, other);
    expect(await ctx.store.listUserOffers(ned.userId)).toHaveLength(2);
    await ctx.store.deleteProject(other);
    expect((await ctx.store.listUserOffers(ned.userId)).map((o) => o.projectName)).toEqual(['Land use 2026']);
    await ctx.store.deleteUser(ned.userId);
    expect(await ctx.store.listProjectOffers(projectId)).toEqual([]);
  });
});

describe('the mail "you were added to a project"', () => {
  it('is written in every language, for a coordinator pointing to the website', () => {
    for (const language of MAIL_LANGUAGES) {
      const words = OFFER_WORDS[language];
      expect(Object.keys(words).sort()).toEqual(Object.keys(OFFER_WORDS.en).sort());
      const mail = offerMail({ serverName: 'CE', language, baseUrl: BASE }, { projectName: 'P', username: 'u', role: 'admin', by: 'c' }, 'u@example.org');
      expect(mail.text).toContain(words.coordinate);
      expect(mail.text).not.toContain(words.collect);
      expect(mail.html).toContain(BASE);
    }
  });
});
