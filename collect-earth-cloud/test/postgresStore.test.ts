import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

// A stand-in for pg's Pool: the options it was made with, its listeners, and every
// query run on its clients, in order.
const pools: { options: Record<string, unknown>; listeners: Map<string, (err: Error) => void> }[] = [];
const queries: { sql: string; params?: unknown[] }[] = [];
// Queries containing `match` throw a Postgres error with `code`, `times` times.
const failing: { match: string; code: string; times: number } = { match: '', code: '', times: 0 };
// What each checked-out client was released with, and a hook run on every query (to make a client fail).
const releases: unknown[] = [];
const hooks: { onQuery: ((client: import('node:events').EventEmitter, sql: string) => void) | null } = { onQuery: null };
// The row of a sync's intake (syncIntake: an aggregate with no FROM, so always one row)
const intake: { row: Record<string, unknown> } = { row: { status: 'active', open: [], closed: [], round_info: null } };

vi.mock('pg', async () => {
  const { EventEmitter } = await import('node:events');
  class Pool {
    private readonly listeners = new Map<string, (err: Error) => void>();
    constructor(options: Record<string, unknown>) {
      pools.push({ options, listeners: this.listeners });
    }
    on(event: string, listener: (err: Error) => void) {
      this.listeners.set(event, listener);
      return this;
    }
    async connect() {
      const client = Object.assign(new EventEmitter(), {
        async query(sql: string, params?: unknown[]): Promise<unknown> {
          // A project's setting and one statement in one message (oneTrip): each its result, as pg answers it
          const together = /^SELECT set_config\('app\.current_project', '[^']*', true\)[^;]*; ([\s\S]*)$/.exec(sql);
          if (together) {
            queries.push({ sql: sql.slice(0, sql.indexOf('; ')), params });
            return [{ rows: [{}], rowCount: 1 }, await client.query(together[1].trim())];
          }
          queries.push({ sql, params });
          hooks.onQuery?.(client, sql);
          if (failing.times > 0 && failing.match && sql.includes(failing.match)) {
            failing.times -= 1;
            throw Object.assign(new Error('deadlock detected'), { code: failing.code });
          }
          if (sql.includes('records_version')) return { rows: [{ records_version: '7' }], rowCount: 1 };
          if (sql.includes('AS open') && sql.includes('AS round_info')) return { rows: [intake.row], rowCount: 1 };
          if (sql.includes('FROM project_tokens')) return { rows: [{ project_id: PROJECT }, { project_id: PROJECT_B }], rowCount: 2 };
          if (sql.includes('FROM records WHERE')) return { rows: [{ bytes: '10' }], rowCount: 1 };
          // Training sets and records (025): none in these projects.
          if (sql.includes('FROM training_sets WHERE')) return { rows: [{ bytes: '0' }], rowCount: 1 };
          // The survey guide (054): none in these projects.
          if (sql.includes('FROM survey_guides WHERE')) return { rows: [{ bytes: '0' }], rowCount: 1 };
          // Was the record submitted before (asked by itself when it has no row yet).
          if (sql.includes('AS submitted_before') && !sql.includes('FROM records')) return { rows: [{ submitted_before: true }], rowCount: 1 };
          return { rows: [], rowCount: 0 };
        },
        release(err?: unknown) {
          releases.push(err);
        },
      });
      return client;
    }
    // Global tables (users, sessions) are read on the pool itself, with no project setting.
    async query(sql: string, params?: unknown[]) {
      queries.push({ sql: `POOL ${sql}`, params });
      if (sql.includes('AS admins')) return { rows: [{ total: 3, disabled: 1, admins: 1 }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    }
    async end() {}
  }
  // pg's own quoting of a literal (standard_conforming_strings), for the start of a project transaction
  const escapeLiteral = (value: string) => `'${value.replace(/'/g, "''")}'`;
  return { default: { Pool, escapeLiteral } };
});

const { PostgresStore } = await import('../src/store/postgres.js');
const { InvalidCursorError } = await import('../src/store/store.js');
const PROJECT = '00000000-0000-0000-0000-000000000001';
/** The project a query sets for RLS (app.current_project), or null: as a parameter, or as the literal of a transaction's start */
const projectSetBy = (q: { sql: string; params?: unknown[] }): string | null => {
  if (q.params?.[0] === 'app.current_project') return q.params[1] as string;
  return /set_config\('app\.current_project', '([^']*)', true\)/.exec(q.sql)?.[1] ?? null;
};
const PROJECT_B = '00000000-0000-0000-0000-000000000002';

describe('PostgresStore pool', () => {
  afterEach(() => {
    pools.length = 0;
    queries.length = 0;
    vi.restoreAllMocks();
  });

  it('passes the pool size and connection timeout to the pool', () => {
    new PostgresStore('postgres://x', { max: 2, connectionTimeoutMillis: 10_000 });
    expect(pools[0].options).toMatchObject({ connectionString: 'postgres://x', max: 2, connectionTimeoutMillis: 10_000 });
  });

  it('logs an idle connection that fails instead of crashing the process', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    new PostgresStore('postgres://x');
    pools[0].listeners.get('error')!(new Error('connection reset'));
    expect(errors).toHaveBeenCalledTimes(1);
    expect(String(errors.mock.calls[0].join(' '))).toContain('connection reset');

    const seen: unknown[] = [];
    new PostgresStore('postgres://x', { onPoolError: (err) => seen.push(err) });
    pools[1].listeners.get('error')!(new Error('gone'));
    expect(seen).toHaveLength(1);
  });

  it('sets a statement timeout in each transaction when asked to', async () => {
    const store = new PostgresStore('postgres://x', { statementTimeoutMs: 90_000 });
    expect(await store.qualityVersion(PROJECT)).toBe('7');
    // In the transaction's start, one message with BEGIN and the project
    expect(queries[0].sql).toMatch(/^BEGIN; SELECT set_config\('app\.current_project', '[^']+', true\), set_config\('statement_timeout', '90000', true\)$/);

    queries.length = 0;
    await new PostgresStore('postgres://x').qualityVersion(PROJECT);
    expect(queries.some((q) => q.sql.includes('statement_timeout'))).toBe(false);
  });

  it('setDivision (and so move-unfinished) takes the check sampling lock before touching the holdings', async () => {
    await new PostgresStore('postgres://x').setDivision(PROJECT, '00000000-0000-0000-0000-0000000000f1', { mode: 'manual' }, []);
    const sqls = queries.map((q) => q.sql);
    const lock = sqls.findIndex((s) => s.includes("'collect-earth-cloud:sampling:'"));
    expect(lock).toBeGreaterThan(-1);
    expect(lock).toBeLessThan(sqls.findIndex((s) => s.startsWith('DELETE FROM plot_assignments')));
  });

  it('a checked-out client that fails (Postgres ends an idle transaction) is logged, not an uncaught error; its ROLLBACK failing does not hide the first error; it is destroyed on release', async () => {
    releases.length = 0;
    const seen: Error[] = [];
    const store = new PostgresStore('postgres://x', { onPoolError: (err) => seen.push(err) });
    const fatal = new Error('terminating connection due to idle-in-transaction timeout');
    // Between two statements the server ends the connection: an 'error' event, then every query fails.
    let dead = false;
    hooks.onQuery = (client, sql) => {
      if (sql.includes('records_version')) {
        dead = true;
        // With no listener this would throw (an uncaught 'error' event ends the process).
        client.emit('error', fatal);
      }
      if (dead && sql === 'COMMIT') throw new Error('Connection terminated');
      if (dead && sql === 'ROLLBACK') throw new Error('Client was closed and is not queryable');
    };
    try {
      await expect(store.qualityVersion(PROJECT)).rejects.toThrow('Connection terminated');
    } finally {
      hooks.onQuery = null;
    }
    expect(seen).toEqual([fatal]);
    // Released with the error: pg-pool destroys it instead of putting it back.
    expect(releases).toEqual([fatal]);

    // A healthy client is put back (released with nothing), and no longer listened to.
    releases.length = 0;
    await store.qualityVersion(PROJECT);
    expect(releases).toEqual([undefined]);
  });

  it('removeMember and putCsvFile take the check sampling lock before touching the holdings', async () => {
    const lockedBefore = (first: string) => {
      const sqls = queries.map((q) => q.sql);
      const lock = sqls.findIndex((s) => s.includes("'collect-earth-cloud:sampling:'"));
      expect(lock).toBeGreaterThan(-1);
      expect(lock).toBeLessThan(sqls.findIndex((s) => s.includes(first)));
    };
    await new PostgresStore('postgres://x').removeMember(PROJECT, '00000000-0000-0000-0000-0000000000a1');
    lockedBefore('DELETE FROM plot_assignments');
    queries.length = 0;
    await new PostgresStore('postgres://x').putCsvFile(PROJECT, 'a.csv', Buffer.from('id\n1\n'), ['1']).catch(() => {});
    lockedBefore('INSERT INTO csv_files');
  });

  it("a draw's transaction bounds its statements and pauses before the sampling lock (B5); eachProject has the store's statement timeout (M-6)", async () => {
    const draw = { at: 1, byUserId: null, automatic: true, drawn: 0, firstN: 0, percent: 0, noChecker: 0 };
    await new PostgresStore('postgres://x').addSampledCopies(PROJECT, [], [], draw, 1).catch(() => {});
    const sqls = queries.map((q) => q.sql);
    const bound = sqls.findIndex((s) => s.includes("set_config('idle_in_transaction_session_timeout'"));
    expect(bound).toBeGreaterThan(-1);
    expect(queries[bound].params).toEqual(['30000', '10000']);
    expect(bound).toBeLessThan(sqls.findIndex((s) => s.includes("'collect-earth-cloud:sampling:'")));

    queries.length = 0;
    await new PostgresStore('postgres://x', { statementTimeoutMs: 90_000 }).aiUsageSince(0).catch(() => {});
    const begin = queries.findIndex((q) => q.sql === 'BEGIN READ ONLY');
    expect(begin).toBeGreaterThan(-1);
    expect(queries[begin + 1].sql).toContain("set_config('statement_timeout'");
    expect(queries[begin + 1].params).toEqual(['90000']);
  });

  it('listRecordsByKeys filters by operator in the query when one is given', async () => {
    await new PostgresStore('postgres://x').listRecordsByKeys(PROJECT, ['1', '1'], 'ana');
    const q = queries.find((x) => x.sql.includes('record_key = ANY'))!;
    expect(q.sql).toContain('r.operator = $3');
    expect(q.params).toEqual([PROJECT, ['1'], 'ana']);
  });

  it('deleteProject retries a deadlock after a random pause of 10-50 ms, at most three times', async () => {
    const pauses: number[] = [];
    const realSetTimeout = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
      pauses.push(ms ?? 0);
      return realSetTimeout(fn, 0);
    }) as typeof setTimeout);
    Object.assign(failing, { match: 'FOR UPDATE', code: '40P01', times: 2 });
    await new PostgresStore('postgres://x').deleteProject(PROJECT);
    expect(pauses).toHaveLength(2);
    expect(pauses.every((ms) => ms >= 10 && ms <= 50)).toBe(true);
    expect(queries.filter((q) => q.sql.startsWith('DELETE FROM projects'))).toHaveLength(1);

    Object.assign(failing, { match: 'FOR UPDATE', code: '40P01', times: 3 });
    await expect(new PostgresStore('postgres://x').deleteProject(PROJECT)).rejects.toMatchObject({ code: '40P01' });
    Object.assign(failing, { match: 'FOR UPDATE', code: '23505', times: 1 });
    pauses.length = 0;
    await expect(new PostgresStore('postgres://x').deleteProject(PROJECT)).rejects.toMatchObject({ code: '23505' });
    expect(pauses).toHaveLength(0);
    failing.times = 0;
  });

  it("deleteProject deletes the activity data under the project's setting, member_activity before the members", async () => {
    await new PostgresStore('postgres://x').deleteProject(PROJECT);
    const deleted = queries.filter((q) => q.sql.startsWith('DELETE FROM')).map((q) => q.sql.split(' ')[2]);
    for (const table of ['record_events', 'member_activity', 'audit_log', 'attention_reads', 'sampling_rules']) {
      expect(deleted).toContain(table);
    }
    expect(deleted.indexOf('member_activity')).toBeLessThan(deleted.indexOf('project_members'));
  });

  it('removeMember drops their activity and keeps their audit entries with no actor', async () => {
    await new PostgresStore('postgres://x').removeMember(PROJECT, '00000000-0000-0000-0000-0000000000aa');
    const sqls = queries.map((q) => q.sql);
    expect(sqls.some((s) => s.startsWith('DELETE FROM member_activity'))).toBe(true);
    expect(sqls.some((s) => s.startsWith('DELETE FROM attention_reads'))).toBe(true);
    expect(sqls.some((s) => s.startsWith('UPDATE audit_log SET actor_user_id = NULL'))).toBe(true);
    expect(sqls.findIndex((s) => s.startsWith('DELETE FROM member_activity'))).toBeLessThan(
      sqls.findIndex((s) => s.startsWith('DELETE FROM project_members')),
    );
  });

  it('writes member activity only for a member, and pages events by (time, id)', async () => {
    const store = new PostgresStore('postgres://x');
    await store.touchMemberActivity(PROJECT, '00000000-0000-0000-0000-0000000000aa', { lastSeenAt: 1 });
    expect(queries.find((q) => q.sql.includes('INSERT INTO member_activity'))!.sql).toContain('WHERE EXISTS (SELECT 1 FROM project_members');
    await store.touchMemberActivity(PROJECT, 'not-a-uuid', { lastSeenAt: 1 });
    expect(queries.filter((q) => q.sql.includes('INSERT INTO member_activity'))).toHaveLength(1);
    await store.listRecordEvents(PROJECT, { from: 0, to: 10, limit: 5, operator: 'maria', before: { at: 5, id: '7' } });
    const list = queries.find((q) => q.sql.includes('FROM record_events'))!;
    expect(list.sql).toContain('(modified_on, id) < ($6::timestamptz, $7::bigint)');
    expect(list.params).toEqual([PROJECT, new Date(0), new Date(10), 5, 'maria', new Date(5), '7']);
  });

  it('counts how long each transaction waited for a connection (the owner\'s alerts say it)', async () => {
    const { DatabaseVitals } = await import('../src/databaseVitals.js');
    const vitals = new DatabaseVitals();
    const store = new PostgresStore('postgres://x', { vitals });
    await store.qualityVersion(PROJECT);
    await store.syncIntake(PROJECT);
    expect(vitals.summary()).toMatchObject({ waits: 2, slow: 0, busy: 0 });
  });

  it('syncIntake reads the status, the training plots and the round info in one statement under the project setting', async () => {
    const store = new PostgresStore('postgres://x');
    intake.row = { status: 'draft', open: [], closed: [], round_info: null };
    expect(await store.syncIntake(PROJECT)).toEqual({ status: 'draft', open: [], closed: [], roundInfo: null });
    // the project's setting and the statement in one message (one round trip, PostgreSQL's one transaction): nothing else
    expect(queries.map((q) => q.sql.trim().slice(0, 30))).toEqual(["SELECT set_config('app.current", 'SELECT (SELECT status FROM pro']);
    expect(projectSetBy(queries[0])).toBe(PROJECT);
    // the project written into it as a literal (a simple query has no parameters); no BEGIN or COMMIT round trips
    expect(queries[1].sql).toContain(`WHERE id = '${PROJECT}'`);
    expect(queries.some((q) => q.sql.startsWith('BEGIN') || q.sql === 'COMMIT')).toBe(false);
    // With trainings: the round info as stored
    queries.length = 0;
    const info = { keyColumns: ['id'], roundIndex: null };
    intake.row = { status: 'active', open: ['a'], closed: ['b', 'c'], round_info: info };
    expect(await store.syncIntake(PROJECT)).toEqual({ status: 'active', open: ['a'], closed: ['b', 'c'], roundInfo: info });
    expect(queries).toHaveLength(2);
    // ...or read as getRoundInfo reads it when it was never stored (a project file kept before it was), in a transaction
    queries.length = 0;
    intake.row = { status: 'active', open: ['a'], closed: [], round_info: null };
    expect((await store.syncIntake(PROJECT)).roundInfo).toBeNull();
    expect(queries.some((q) => q.sql.includes('CASE WHEN round_info IS NULL THEN data END'))).toBe(true);
    expect(queries.filter((q) => q.sql.startsWith('BEGIN'))).toHaveLength(1);
    intake.row = { status: 'active', open: [], closed: [], round_info: null };
  });

  it('putRecordWithEvent stores the record and its event in one transaction, after the record lock and the locked read', async () => {
    const store = new PostgresStore('postgres://x');
    const seen: unknown[] = [];
    const stored = await store.putRecordWithEvent(PROJECT, 'k', 'maria', (existing, submittedBefore) => {
      seen.push([existing, submittedBefore]);
      const row = { projectId: PROJECT, recordKey: 'k', operator: 'maria', modifiedOn: 1, receivedAt: 2, activelySaved: true, step: 1, xml: null, summary: {}, deleted: false, deletedOn: null };
      return { row, event: { ...row, change: 'resubmitted' as const, summary: {} } };
    });
    expect(stored).toBe(true);
    expect(seen).toEqual([[null, true]]);
    const sqls = queries.map((q) => q.sql.trim().split(/\s+/).slice(0, 3).join(' '));
    expect(sqls.filter((q) => q.startsWith('BEGIN'))).toHaveLength(1);
    const at = (prefix: string) => queries.findIndex((q) => q.sql.trim().startsWith(prefix));
    expect(queries[at('SELECT pg_advisory_xact_lock')].params).toEqual([PROJECT, 'k', 'maria']);
    expect(queries.find((q) => q.sql.includes('FROM records'))!.sql).toContain('FOR UPDATE');
    expect(at('SELECT pg_advisory_xact_lock')).toBeLessThan(at('SELECT project_id, record_key'));
    expect(at('INSERT INTO records')).toBeLessThan(at('INSERT INTO record_events'));
    expect(at('INSERT INTO record_events')).toBeLessThan(at('COMMIT'));

    queries.length = 0;
    expect(await store.putRecordWithEvent(PROJECT, 'k', 'maria', () => null)).toBe(false);
    expect(queries.some((q) => q.sql.includes('INSERT INTO'))).toBe(false);
  });

  it('putRecordsWithEvents: the lock, one locked read (rows and whether submitted before), one statement writing records and events', async () => {
    const store = new PostgresStore('postgres://x');
    const row = { projectId: PROJECT, recordKey: 'k', operator: 'maria', modifiedOn: 1, receivedAt: 2, activelySaved: true, step: 1, xml: null, summary: {}, deleted: false, deletedOn: null };
    const seen: unknown[] = [];
    const stored = await store.putRecordsWithEvents(PROJECT, [
      { recordKey: 'k', operator: 'maria', apply: (existing, before) => (seen.push([existing, before]), { row, event: { ...row, change: 'submitted' as const, summary: {} } }) },
    ]);
    expect(stored).toEqual([true]);
    expect(seen).toEqual([[null, false]]);
    const firsts = queries.map((q) => q.sql.trim().split(/\s+/).slice(0, 3).join(' '));
    expect(firsts).toEqual(["BEGIN; SELECT set_config('app.current_project',", 'SELECT pg_advisory_xact_lock(h) FROM', 'WITH stored AS', 'WITH written AS', 'COMMIT']);
    expect(queries[2].sql).toContain('FOR UPDATE');
    expect(queries[2].sql).toContain('AS submitted_before');
    expect(queries[3].sql).toMatch(/INSERT INTO records[\s\S]*INSERT INTO record_events/);
    // 1 + 11 record arrays + 9 event arrays
    expect(queries[3].params).toHaveLength(21);
    // Nothing changed: no write at all
    queries.length = 0;
    expect(await store.putRecordsWithEvents(PROJECT, [{ recordKey: 'k', operator: 'maria', apply: () => null }])).toEqual([false]);
    expect(queries.some((q) => q.sql.includes('INSERT INTO'))).toBe(false);
  });

  it('claims a check-sampling draw in one message: the project and server-made values written as literals', async () => {
    const store = new PostgresStore('postgres://x');
    await store.claimSamplingDraw(PROJECT, { now: Date.UTC(2026, 11, 14), markDue: true, minIntervalMs: 600_000 });
    expect(queries.map((q) => q.sql.slice(0, 13))).toEqual(["SELECT set_co", 'UPDATE sampli']);
    expect(projectSetBy(queries[0])).toBe(PROJECT);
    expect(queries[1].sql).not.toMatch(/\$\d/);
    expect(queries[1].sql).toContain(`project_id = '${PROJECT}'`);
    expect(queries[1].sql).toContain("'2026-12-14T00:00:00.000Z'::timestamptz");
    expect(queries[1].sql).toContain('TRUE');
    // Only a uuid is taken as a project: anything else is refused before the database is asked
    queries.length = 0;
    await expect(store.claimSamplingDraw("x'; DROP TABLE records; --", { now: 1, markDue: true, minIntervalMs: 1 })).rejects.toThrow(/uuid/);
    expect(queries).toHaveLength(0);
  });

  it('reads a session and its role in the project in one statement', async () => {
    const store = new PostgresStore('postgres://x');
    expect(await store.resolveSessionInProject('token', PROJECT)).toBeNull();
    const read = queries.find((q) => q.sql.includes('WITH hit AS'))!;
    expect(read.sql).toContain('FROM project_members m WHERE m.project_id = $5::uuid');
    expect(read.params?.[4]).toBe(PROJECT);
    // Not a project id: no role asked (null), never a cast error
    queries.length = 0;
    await store.resolveSessionInProject('token', 'not-a-uuid');
    expect(queries.find((q) => q.sql.includes('WITH hit AS'))!.params?.[4]).toBeNull();
  });

  it('refuses a cursor that is no cursor before querying, as the memory store does', async () => {
    const store = new PostgresStore('postgres://x');
    await expect(store.listRecordEvents(PROJECT, { from: 0, to: 1, limit: 1, before: { at: 1, id: '1; DROP' } })).rejects.toThrow(InvalidCursorError);
    await expect(store.listAudit(PROJECT, { limit: 1, before: { at: 1, id: '99999999999999999999' } })).rejects.toThrow(InvalidCursorError);
    // Times Postgres's timestamptz cannot hold (a 500 before): refused before any query.
    const asked = queries.length;
    await expect(store.listRecordEvents(PROJECT, { from: 0, to: 1, limit: 1, before: { at: 9e15, id: '1' } })).rejects.toThrow(InvalidCursorError);
    await expect(store.listAudit(PROJECT, { limit: 1, before: { at: -3e14, id: '1' } })).rejects.toThrow(InvalidCursorError);
    await expect(store.listRecordEvents(PROJECT, { from: 0, to: 9e15, limit: 1 })).rejects.toThrow(InvalidCursorError);
    await expect(store.listAudit(PROJECT, { limit: 1, from: -8e15 })).rejects.toThrow(InvalidCursorError);
    expect(queries.length).toBe(asked);
    expect(queries).toHaveLength(0);
  });

  it("getRecordXml reads the asked records' XML in one query under the project's setting, and nothing for no keys", async () => {
    const store = new PostgresStore('postgres://x');
    expect(await store.getRecordXml(PROJECT, [])).toEqual([]);
    expect(queries).toHaveLength(0);
    await store.getRecordXml(PROJECT, [
      { recordKey: '1,1', operator: 'ana' },
      { recordKey: '1,2', operator: 'ben' },
    ]);
    const setting = queries.findIndex((q) => projectSetBy(q) === PROJECT);
    const read = queries.findIndex((q) => q.sql.includes('r.xml'));
    expect(setting).toBeGreaterThanOrEqual(0);
    expect(read).toBeGreaterThan(setting);
    expect(queries[read].sql).toMatch(/SELECT r\.record_key, r\.operator, r\.step, r\.xml, r\.deleted\s+FROM records r\s+JOIN \(SELECT DISTINCT \* FROM unnest/);
    expect(queries[read].params).toEqual([PROJECT, ['1,1', '1,2'], ['ana', 'ben']]);
  });

  it('listRecordKeysWithoutXml reads the keys of live records without XML under the project setting', async () => {
    await new PostgresStore('postgres://x').listRecordKeysWithoutXml(PROJECT);
    const setting = queries.findIndex((q) => projectSetBy(q) === PROJECT);
    const read = queries.findIndex((q) => q.sql.includes('xml IS NULL'));
    expect(read).toBeGreaterThan(setting);
    expect(setting).toBeGreaterThanOrEqual(0);
    expect(queries[read].sql).toMatch(/NOT deleted AND xml IS NULL/);
  });

  it('reads the quality version from the project counter the triggers bump', async () => {
    await new PostgresStore('postgres://x').qualityVersion(PROJECT);
    const read = queries.find((q) => q.sql.includes('records_version'))!;
    expect(read.sql).not.toMatch(/hashtextextended|count\(/);
  });

  it("platformStats reads each project's data under that project's setting, read-only, and accounts as counts", async () => {
    const stats = await new PostgresStore('postgres://x').platformStats({ activeSince: 0, signupsFrom: 0, receivedFrom: 0 });
    expect(stats).toMatchObject({ users: 3, disabledUsers: 1, platformAdmins: 1, activeUsers: 0 });
    expect(stats.projects).toEqual([
      { projectId: PROJECT, storageBytes: 10, active: false },
      { projectId: PROJECT_B, storageBytes: 10, active: false },
    ]);
    const sqls = queries.map((q) => q.sql);
    expect(sqls[sqls.findIndex((s) => !s.startsWith('POOL'))]).toBe('BEGIN READ ONLY');
    // Every project-scoped read comes after its own project's setting.
    let current: unknown = null;
    for (const q of queries) {
      current = projectSetBy(q) ?? current;
      for (const table of ['member_activity', 'record_events', 'records', 'csv_files', 'project_ceps', 'training_sets', 'training_records', 'survey_guides']) {
        if (q.sql.includes(`FROM ${table} WHERE`)) {
          expect(q.params![0]).toBe(current);
        }
      }
    }
    // users and sessions only on the pool, as counts or ids that never leave the store.
    expect(sqls.filter((s) => /FROM (users|sessions)/.test(s)).every((s) => s.startsWith('POOL'))).toBe(true);
  });

  it('disableUser takes the platform admins lock before reading the account, and stops at an unknown one', async () => {
    const store = new PostgresStore('postgres://x');
    expect(await store.disableUser('not-a-uuid', PROJECT)).toBe('not_found');
    expect(queries).toHaveLength(0);
    expect(await store.disableUser('00000000-0000-0000-0000-0000000000aa', PROJECT)).toBe('not_found');
    const sqls = queries.map((q) => q.sql);
    expect(sqls[0]).toBe('BEGIN');
    expect(sqls[1]).toContain('pg_advisory_xact_lock');
    expect(sqls[2]).toContain('FOR UPDATE');
    expect(sqls.at(-1)).toBe('ROLLBACK');
  });

  it('deleteUser counts the enabled platform admins again under the same lock, before deleting anything', async () => {
    await new PostgresStore('postgres://x').deleteUser('00000000-0000-0000-0000-0000000000aa');
    const sqls = queries.map((q) => q.sql);
    expect(sqls[0]).toBe('BEGIN');
    expect(sqls[1]).toContain("hashtext('collect-earth-cloud:platform-admins')");
    expect(sqls[2]).toContain('FOR UPDATE');
    expect(sqls.findIndex((s) => s.startsWith('DELETE'))).toBeGreaterThan(2);
  });

  it('createPasswordReset makes a link only for an enabled account, in one statement', async () => {
    expect(await new PostgresStore('postgres://x').createPasswordReset('00000000-0000-0000-0000-0000000000aa', 1)).toBeNull();
    const insert = queries.find((q) => q.sql.includes('INSERT INTO password_resets'))!;
    expect(insert.sql).toMatch(/SELECT \$1, id, \$3 FROM users WHERE id = \$2 AND disabled_at IS NULL/);
  });

  it('progress links: found by the hash through share_link_lookup, everything else under the project setting', async () => {
    const store = new PostgresStore('postgres://x');
    const token = 'A'.repeat(43);
    expect(await store.findShareLink(token)).toBeNull();
    expect(queries).toEqual([{ sql: 'POOL SELECT link_id, link_project FROM share_link_lookup($1)', params: [createHash('sha256').update(token).digest('hex')] }]);
    queries.length = 0;
    expect(await store.revokeShareLink(PROJECT, 'not-a-uuid')).toBeNull();
    await store.touchShareLink(PROJECT, 'not-a-uuid', 1);
    expect(queries).toHaveLength(0);
    await store.listShareLinks(PROJECT);
    await store.revokeShareLink(PROJECT, '00000000-0000-0000-0000-0000000000aa');
    await store.touchShareLink(PROJECT, '00000000-0000-0000-0000-0000000000aa', 1);
    let current: unknown = null;
    let reads = 0;
    for (const q of queries) {
      current = projectSetBy(q) ?? current;
      if (q.sql.includes('share_links')) {
        reads += 1;
        expect(current).toBe(PROJECT);
        expect(q.sql).toContain('project_id = $');
        expect(q.sql.startsWith('POOL')).toBe(false);
      }
    }
    expect(reads).toBe(3);
  });

  it('a progress link is counted and inserted under the project lock, in one statement; the figure only moves forward', async () => {
    const store = new PostgresStore('postgres://x');
    // The mock returns no row: the cap is reached.
    expect(await store.createShareLink(PROJECT, { label: 'x', createdBy: null, max: 20 })).toBeNull();
    const lock = queries.findIndex((q) => q.sql.includes("collect-earth-cloud:share-links:"));
    const insert = queries.findIndex((q) => q.sql.includes('INSERT INTO share_links'));
    expect(lock).toBeGreaterThan(queries.findIndex((q) => q.params?.[0] === 'app.current_project'));
    expect(insert).toBeGreaterThan(lock);
    expect(queries[insert].sql).toMatch(/WHERE \(SELECT count\(\*\) FROM share_links WHERE project_id = \$2 AND revoked_at IS NULL\) < \$6/);
    expect(queries[insert].params?.[5]).toBe(20);
    queries.length = 0;
    await store.setPublicQuality(PROJECT, { compared: 1, agreeing: 1, rate: null, computedAt: 5 });
    const update = queries.find((q) => q.sql.includes('public_quality'))!;
    expect(update.sql).toMatch(/public_quality IS NULL OR \(public_quality->>'computedAt'\)::bigint <= \$3/);
  });
});
