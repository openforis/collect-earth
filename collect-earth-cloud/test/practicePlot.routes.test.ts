import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { idOnlyCep } from './fixtures/cep.js';
import { batchRequest, bearer, createProject, envelope, makeContext, setupPlatformAdmin, type TestContext } from './helpers.js';

// Collect Earth's "Jump to plot": any plot of the project to practise on, with the answers given to it; nothing stored.

describe('a plot to practise on', () => {
  let ctx: TestContext;
  let pid: string;
  let projectToken: string;
  let owner: { token: string; userId: string };
  let fileId: string;
  const people: Record<string, { token: string; userId: string }> = {};
  const call = (method: 'GET' | 'PUT' | 'POST', path: string, token: string, payload?: unknown, headers: Record<string, string> = {}) =>
    ctx.app.inject({ method, url: `/v1/projects/${pid}${path}`, headers: { ...bearer(token), ...headers }, payload: payload as never });
  const join = async (username: string) => {
    const invite = await call('POST', '/invites', owner.token, { role: 'operator', maxUses: 1 });
    const res = await ctx.app.inject({ method: 'POST', url: '/v1/auth/register', payload: { username, password: 'password12', inviteToken: invite.json().inviteToken } });
    people[username] = { token: res.json().token as string, userId: res.json().userId as string };
  };
  const send = async (operator: string, plot: number, submitted: boolean, modifiedOn: number, xml = `<plot><id>${plot}</id><by>${operator}</by></plot>`) => {
    // each person's records sent as Collect Earth sends them, with their own account
    const res = await batchRequest(ctx.app, pid, people[operator]?.token ?? projectToken, [envelope({ recordKey: `${plot},1`, operator, modifiedOn, activelySaved: submitted, xml })]);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().results[0].status, res.body).toBe('stored');
  };
  const practise = (plot: string, token: string) => call('GET', `/plots/${encodeURIComponent(plot)}/practice`, token);

  beforeEach(async () => {
    ctx = await makeContext();
    owner = await setupPlatformAdmin(ctx.app);
    const created = await createProject(ctx.app, 'Practice');
    pid = created.projectId;
    projectToken = created.projectToken;
    await ctx.store.addMembership(pid, owner.userId, 'admin');
    for (const n of ['ana', 'jose', 'luz']) await join(n);
    await call('PUT', '/cep', owner.token, idOnlyCep(), { 'content-type': 'application/zip' });
    fileId = (await call('PUT', '/csv-files/north.csv', owner.token, 'id,lat,lon,elevation\n1,-10,20,100\n2,-10,21,200\n3,-10,22,300\n4,-10,23,400\n', { 'content-type': 'text/csv' })).json().id;
    // ana holds 1-2, jose 3-4; luz holds none
    const put = await call('PUT', `/csv-files/${fileId}/distribution`, owner.token, { mode: 'even', people: [people.ana.userId, people.jose.userId], order: 'file' });
    expect(put.statusCode, put.body).toBe(200);
  });
  afterEach(async () => ctx.app.close());

  it('gives any member the plot as a plot file of its own, with the round the server adds', async () => {
    const res = await practise('3', people.luz.token);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body.plot).toBe('3');
    expect(body.toDo).toBe(false);
    expect(body.answers).toEqual([]);
    const lines = (body.csv as string).trim().split(/\r?\n/);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('elevation');
    expect(lines[1]).toContain('300');
    expect(lines[1]).not.toContain('400');
  });

  it('shows the answers given, submitted first, to everyone but someone who still has the plot to do', async () => {
    await send('jose', 3, false, 2000);
    await send('ana', 3, true, 3000);
    // luz has no plot to do: she sees both, ana's submitted answer first
    const luz = (await practise('3', people.luz.token)).json();
    expect(luz.answers.map((a: { operator: string; submitted: boolean }) => [a.operator, a.submitted])).toEqual([['ana', true], ['jose', false]]);
    expect(luz.answers[0].xml).toContain('<by>ana</by>');
    // jose holds plot 3 and has not submitted it: no answers, toDo
    const jose = (await practise('3', people.jose.token)).json();
    expect(jose).toMatchObject({ toDo: true, answers: [] });
    // once he submits it, he sees them
    await send('jose', 3, true, 4000);
    expect((await practise('3', people.jose.token)).json().answers).toHaveLength(2);
    // the coordinator sees them too
    expect((await practise('3', owner.token)).json().answers).toHaveLength(2);
  });

  it('a reference plot\'s answers only to coordinators', async () => {
    const marked = await call('POST', '/reference/plots', owner.token, { csvFileId: fileId, assessorUserId: owner.userId, plots: ['1'] });
    expect(marked.statusCode, marked.body).toBe(200);
    await send('owner', 1, true, 1000);
    expect((await practise('1', people.luz.token)).json().answers).toEqual([]);
    expect((await practise('1', owner.token)).json().answers.map((a: { operator: string }) => a.operator)).toEqual(['owner']);
  });

  it('the holders of a plot with a quality-check copy see only their own answers', async () => {
    // luz gets plot 3 (jose's) as a check copy
    await ctx.store.setDivision(pid, fileId, { mode: 'manual' }, [
      { plotKey: '3', userId: people.jose.userId, overlap: false },
      { plotKey: '3', userId: people.luz.userId, overlap: true },
    ]);
    await send('jose', 3, true, 2000);
    await send('luz', 3, true, 3000);
    for (const n of ['jose', 'luz']) {
      expect((await practise('3', people[n].token)).json().answers.map((a: { operator: string }) => a.operator), n).toEqual([n]);
    }
    expect((await practise('3', owner.token)).json().answers).toHaveLength(2);
    // ana holds no part of plot 3: she sees both
    expect((await practise('3', people.ana.token)).json().answers).toHaveLength(2);
  });

  it('never hands on a record that declares a DOCTYPE; unknown plots and non-members are refused', async () => {
    // One stored before the server refused them (it refuses them on arrival now)
    await ctx.store.putRecord({ projectId: pid, recordKey: '1,1', operator: 'ana', modifiedOn: 3000, receivedAt: 3000, activelySaved: true, step: 1,
      xml: '<?xml version="1.0"?><!DOCTYPE plot [<!ENTITY x SYSTEM "file:///etc/passwd">]><plot>&x;</plot>', summary: {}, deleted: false, deletedOn: null });
    const res = await practise('1', people.luz.token);
    expect(res.statusCode).toBe(200);
    expect(res.json().answers).toEqual([]);
    expect((await practise('99', people.luz.token)).statusCode).toBe(404);
    const stranger = await createProject(ctx.app, 'Other');
    expect((await ctx.app.inject({ method: 'GET', url: `/v1/projects/${pid}/plots/1/practice`, headers: bearer(stranger.projectToken) })).statusCode).toBe(404);
  });
});
