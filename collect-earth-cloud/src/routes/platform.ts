import { idmlOfCep, MAX_LOSSES, surveyLosses, surveyUriOfIdml } from '../surveyReplace.js';
import type { SurveyReplaceRefusal } from '../wire/projects.js';
import { GUIDE_ENTRY, guideAddress, withoutBundledGuide } from '../surveyGuide.js';
import { cepWithGuide } from './surveyGuide.js';
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { invitePlotsRefusal } from '../invitePlots.js';
import type { InvitePlots } from '../types.js';
import { isUuid, publicBaseUrl } from '../accountRules.js';
import { audit, noteActivity } from '../activity.js';
import {
  addPeriodStatus, addNote, addRound, CepError, noteColumn, roundInfoOf, withBundledPlotFile, type NoteInfo, type NoteRefusal, type RefusalCode } from '../cep.js';
import type { Config } from '../config.js';
import { cepForCollector } from '../collectorCep.js';
import { checkUploadFits } from '../limits.js';
import { servedBundledPlotFile } from './assignments.js';
import { fileKeyCount } from '../rounds.js';
import { otherSrsOf } from './plotPlaces.js';
import { invitesFor } from './people.js';
import { storedWithoutSecrets, withoutSecrets } from '../cepSecrets.js';
import { requireProjectMembership, requireSession } from '../plugins/projectAuth.js';
import type { Store } from '../store/store.js';
import type { Role, RoundInfo } from '../types.js';
import type { CepUploadAnswer, MembersAnswer, ProjectListAnswer, RoundAnswer } from '../wire/projects.js';
import type { InvitesAnswer, JoinPreview, NewInvite } from '../wire/account.js';

interface InviteBody {
  role?: Role;
  maxUses?: number;
  expiresInDays?: number;
  /** The plots each person who joins with the link gets (src/invitePlots.ts) */
  plots?: unknown;
  /**
   * A link for someone already in the project, so Collect Earth downloads the project
   * file as it is now (File > Join cloud project..., then Log in: the link is not used
   * up and their role does not change). Such a link joins as a collector, for one
   * person, for a week, whatever else the body says: anyone else who opened it would
   * join as a collector.
   */
  forUserId?: string;
}

interface RoleBody {
  role?: Role;
}

/** Why the server could not add round to a file, in plain words. */
const CANNOT_ADD_ROUND: Record<RefusalCode, string> = {
  not_a_zip: 'it is not a zip file the server can read',
  too_large: 'it unzips to more than the server accepts',
  no_survey: 'it has no survey',
  survey_unreadable: 'its survey cannot be read',
  several_entities: 'its survey has more than one main entity',
  several_keys: 'its survey has more than one key',
  round_not_key: 'its survey has a round field that is not a key',
  balloon_missing: 'it has no balloon',
  balloon_marker_missing: 'its balloon lacks the line where the extra plot data goes',
  balloon_ids_missing: 'its balloon lacks the list of id fields (EXTRA_ID_ATTRIBUTES)',
  template_missing: 'it has no KML template',
  template_marker_missing: 'its KML template lacks the line where the extra plot data goes',
};

/** A survey's keys in plain words, for the key_shape_changed reason. */
function keysInWords(info: RoundInfo): string {
  if (info.keyCount === 0) return 'a survey the server cannot read';
  const keys = `${info.keyCount} key${info.keyCount === 1 ? '' : 's'}`;
  return info.roundIndex === null ? `${keys} and no round key` : `${keys}, round being key ${info.roundIndex + 1}`;
}

type StoredUpload = { served: Buffer; original: Buffer | null; info: RoundInfo };
type UploadRefusal = { error: 'round_removed' | 'round_codes_changed' | 'key_shape_changed'; reason: string };

/**
 * What to store for an upload once the project has records. Their keys (e.g. "17,1") come
 * from the served survey, so its key shape (how many keys, where round is) must stay:
 * - the server added round: an id-only file gets it added again, and the served file
 *   uploaded back (round as the second key, codes 1 and 2) keeps state 'added'; round as
 *   the second key without code 1 or 2 is refused (round_codes_changed);
 * - otherwise the file is stored as uploaded, unless its key shape differs.
 * A previous file whose survey could not be read (no keys) is not compared.
 */
function uploadOnceRecordsExist(cep: Buffer, previous: RoundInfo | null, date: Date): StoredUpload | UploadRefusal {
  let info: RoundInfo;
  if (previous?.state === 'added') {
    const result = addRound(cep, date);
    if (result.info.state === 'added') return { served: result.cep, original: cep, info: result.info };
    info = result.info;
    if (info.state === 'none') {
      return {
        error: 'round_removed',
        reason:
          'records were collected with the round key the server added, and the server cannot add it to this ' +
          `project file: ${CANNOT_ADD_ROUND[info.refusal ?? 'survey_unreadable']}. Upload a file whose survey ` +
          'keeps the round key, or an id-only file the server can add it to',
      };
    }
    if (info.keyCount === 2 && info.roundIndex === 1) {
      const codes = new Set(info.roundCodes.map((c) => c.code));
      if (!codes.has('1') || !codes.has('2')) {
        // The collected keys end in 1 or 2: they must keep meaning the same rounds.
        return {
          error: 'round_codes_changed',
          reason:
            'records were collected with the round key the server added, whose codes are 1 (First assessment) ' +
            'and 2 (Re-assessment), and the round in this project file lacks one of them: the round codes must ' +
            'stay 1 First assessment and 2 Re-assessment',
        };
      }
      // The served file uploaded back, or one like it: round stays the one the server added.
      return { served: cep, original: null, info: { ...info, state: 'added', reassessmentCode: '2' } };
    }
  } else {
    info = roundInfoOf(cep);
  }
  const shapeChanged =
    !!previous &&
    previous.keyCount > 0 &&
    (info.keyCount !== previous.keyCount || info.roundIndex !== previous.roundIndex);
  if (previous && shapeChanged) {
    return {
      error: 'key_shape_changed',
      reason:
        `records were collected with a survey of ${keysInWords(previous)}, and this project file has ` +
        `${keysInWords(info)}: the records would no longer match their plots. Upload a file whose survey ` +
        'has the same keys',
    };
  }
  return { served: cep, original: null, info };
}

/** Why the server cannot add the coordinator's note, in plain words (the note_removed reason). */
const CANNOT_ADD_NOTE: Record<NoteRefusal, string> = {
  not_a_zip: 'it is not a zip file Collect Earth can use',
  too_large: 'it is too large',
  no_survey: 'it has no survey',
  survey_unreadable: 'its survey cannot be read',
  several_entities: 'its survey has more than one root entity',
  note_name_taken: 'its survey has an attribute named coordinator_note of its own',
  note_mismatch:
    "its survey and its KML template do not agree on the coordinator's note (the template does not read it from " +
    'the column the plot files have it in, or reads one the survey does not have)',
  nested_plot_columns: 'its survey fills an attribute below the plot from the plot file',
  balloon_missing: 'it has no balloon',
  balloon_marker_missing: 'its balloon lacks the line where the extra plot data goes',
  template_missing: 'it has no KML template',
  template_marker_missing: 'its KML template lacks the line where the extra plot data goes',
  records_exist: 'records were collected already',
};

/**
 * The coordinator's note (Task 16) of the file about to be served: added before collection (no
 * records); once records exist, never added, but kept when the file served so far had it (the
 * records hold it), refused (409 note_removed) when it can no longer be. A file that has it already
 * is kept as it is.
 */
function withNote(
  served: Buffer,
  previous: RoundInfo | null,
  recordsExist: boolean,
  date: Date,
): { cep: Buffer; info: NoteInfo } | { error: 'note_removed'; reason: string } {
  const result = addNote(served, date);
  const hadNote = noteColumn(previous) !== null;
  if (result.info.state === 'added') {
    if (result.cep !== served && recordsExist && !hadNote) {
      return { cep: served, info: { state: 'none', refusal: 'records_exist', column: null } };
    }
    return result;
  }
  if (recordsExist && hadNote) {
    return {
      error: 'note_removed',
      reason:
        "records were collected with the coordinator's note the server added, and the server cannot add it to " +
        `this project file: ${CANNOT_ADD_NOTE[result.info.refusal ?? 'survey_unreadable']}. Upload a file the server ` +
        'can add it to, or the project file as the server serves it',
    };
  }
  return result;
}

const VALID_ROLES: Role[] = ['admin', 'reviewer', 'operator'];
/** The longest reason for leaving someone out of the results. */
const MAX_EXCLUDED_REASON = 500;

/**
 * Phase-A coordination routes: the caller's project list, invite creation and
 * public preview, CEP download/upload, and member management. All project-scoped
 * routes go through requireProjectMembership so the §4b tenant boundary holds.
 */
/** How long an invitation link lasts when its maker does not say (the dashboard's own default) */
export const DEFAULT_INVITE_DAYS = 30;

/**
 * The project files people download (GET /cep: the collectors' copy, the coordinators' whole file), kept per project by
 * the stored file's size and date (getCepInfo, which reads neither) and built once. A mapathon's people all join at 9:00,
 * and a project file is megabytes with its survey guide (8.6 MB for the IPCC demo survey): read from the database and
 * built once per person, it held the database's connections until requests were answered busy
 * (cloud.collectearth.org, 18 Nov 2026). A file changed meanwhile, on any instance, has another date and is read again.
 * Up to PROJECT_FILES_CACHE_MB in all (default 96: ten projects' collector copies of the demo survey), half of it for one.
 */
export const DEFAULT_PROJECT_FILES_CACHE_MB = 96;
let projectFilesBudget = DEFAULT_PROJECT_FILES_CACHE_MB * 1024 * 1024;
const projectFiles = new Map<string, Buffer>();
let projectFilesBytes = 0;

/** Sets the memory the kept project files may take (the server's config, PROJECT_FILES_CACHE_MB). */
export function setProjectFilesCacheMb(mb: number): void {
  projectFilesBudget = mb * 1024 * 1024;
}

/**
 * The copies being read and built, by the same key: the people joining at the same moment wait for the one read of the
 * first instead of each reading the file (20 downloads at once read it 20 times; on cloud.collectearth.org, 18 Nov 2026,
 * 200 joins read the 8.6 MB file 154 times while the first read was still on its way).
 */
const building = new Map<string, Promise<Buffer | null>>();

export async function servedProjectFile(store: Store, projectId: string, variant: 'whole' | 'collector', build: (stored: Buffer) => Buffer): Promise<Buffer | null> {
  const info = await store.getCepInfo(projectId);
  if (!info) return null;
  const version = `${projectId}\u0000${info.bytes}\u0000${info.updatedAt}\u0000`;
  const key = version + variant;
  const hit = projectFiles.get(key);
  if (hit) {
    projectFiles.delete(key);
    projectFiles.set(key, hit);
    return hit;
  }
  const pending = building.get(key);
  if (pending) return pending;
  const work = readAndKeep(store, projectId, info, version, key, build);
  building.set(key, work);
  try {
    return await work;
  } finally {
    building.delete(key);
  }
}

async function readAndKeep(
  store: Store, projectId: string, info: { bytes: number }, version: string, key: string, build: (stored: Buffer) => Buffer,
): Promise<Buffer | null> {
  const stored = await store.getCep(projectId);
  if (!stored) return null;
  const served = build(stored);
  // Changed between the two reads, or too big to keep: served, not kept
  if (stored.length !== info.bytes || served.length > projectFilesBudget / 2) return served;
  // The copies of an earlier version of this project's file go
  for (const k of [...projectFiles.keys()]) {
    if (k.startsWith(`${projectId}\u0000`) && !k.startsWith(version)) {
      projectFilesBytes -= projectFiles.get(k)!.length;
      projectFiles.delete(k);
    }
  }
  projectFiles.set(key, served);
  projectFilesBytes += served.length;
  while (projectFilesBytes > projectFilesBudget) {
    const [oldest, value] = projectFiles.entries().next().value as [string, Buffer];
    projectFiles.delete(oldest);
    projectFilesBytes -= value.length;
  }
  return served;
}

export async function registerPlatformRoutes(app: FastifyInstance, store: Store, config: Config): Promise<void> {
  // The logged-in user's projects (dashboard home). Session-only: returns strictly
  // the caller's memberships — there is no global project listing.
  app.get(
    '/v1/projects',
    { preHandler: requireSession(store) },
    async (request: FastifyRequest, reply: FastifyReply) => {
      return reply.send({ projects: await store.listMemberships(request.userId!) } satisfies ProjectListAnswer);
    },
  );

  // Create an invite (admin). Returns the token, the relative joinPath and an
  // absolute joinUrl (PUBLIC_BASE_URL, else RENDER_EXTERNAL_URL, else derived from
  // this request's host). The token is shown only here; listings carry an id.
  app.post(
    '/v1/projects/:pid/invites',
    { preHandler: requireProjectMembership(store, 'admin') },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const body = (request.body ?? {}) as InviteBody;
      let forUserId: string | null = null;
      if (body.forUserId !== undefined) {
        const members = await store.listMembers(request.membership!.projectId);
        if (typeof body.forUserId !== 'string' || !members.some((m) => m.userId === body.forUserId)) {
          return reply.code(400).send({ error: 'bad_request', reason: 'forUserId must be a member of the project' });
        }
        forUserId = body.forUserId;
      }
      const role: Role = forUserId !== null ? 'operator' : body.role && VALID_ROLES.includes(body.role) ? body.role : 'operator';
      const maxUses = forUserId !== null ? 1 : Number.isInteger(body.maxUses) && body.maxUses! > 0 ? body.maxUses! : 1;
      // A link lasts DEFAULT_INVITE_DAYS unless told otherwise; never to expire is asked for (0), not what silence gives:
      // a forgotten link that still lets anyone in is how a project gets people nobody invited
      // (at most ten years: a date beyond what the database holds is no 500)
      const days = forUserId !== null ? 7 : typeof body.expiresInDays === 'number' && body.expiresInDays >= 0 ? Math.min(body.expiresInDays, 3650) : DEFAULT_INVITE_DAYS;
      const expiresAt = days > 0 ? Date.now() + days * 24 * 60 * 60 * 1000 : null;
      // A person's own link (the new project file) gives no plots: they have theirs
      let plots: InvitePlots | null = null;
      if (forUserId === null && body.plots !== undefined && body.plots !== null) {
        // Plots are for the people who collect: a reviewer or a coordinator gets none from a link
        if (role !== 'operator') return reply.code(400).send({ error: 'bad_request', reason: 'plots: a link gives plots to collectors only' });
        const checked = await invitePlotsRefusal(store, request.membership!.projectId, body.plots);
        if ('error' in checked) return reply.code(checked.error === 'bad_request' ? 400 : 409).send(checked);
        plots = checked;
      }
      const { token, id: inviteId } = await store.createInvite({
        projectId: request.membership!.projectId,
        role,
        maxUses,
        expiresAt,
        // A Phase-0 project admin token has no user behind it: made by nobody.
        createdBy: request.userId ?? null,
        plots,
        forUserId,
      });
      await audit(store, request, 'invite.created', forUserId !== null ? { inviteId, role, maxUses, forUserId } : { inviteId, role, maxUses, ...(plots ? { plots: plots.mode, count: plots.count, csvFileId: plots.csvFileId } : {}) });
      const joinPath = `/join/${token}`;
      return reply.code(201).send({
        inviteToken: token,
        joinPath,
        joinUrl: `${publicBaseUrl(config, request)}${joinPath}`,
        role,
        maxUses,
        expiresAt,
        plots,
      } satisfies NewInvite);
    },
  );

  // Open invites of the project (admin): not revoked, expired or used up.
  app.get(
    '/v1/projects/:pid/invites',
    { preHandler: requireProjectMembership(store, 'admin') },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const projectId = request.membership!.projectId;
      const [invites, members] = await Promise.all([store.listInvites(projectId, Date.now()), store.listMembers(projectId)]);
      // A link made on a person's page (for the new project file) names whom it is for.
      const forOf = await invitesFor(store, projectId, invites, new Map(members.map((m) => [m.userId, m.username])));
      return reply.send({ invites: invites.map((i) => ({ ...i, forUsername: forOf.get(i.id) ?? null })) } satisfies InvitesAnswer);
    },
  );

  // Revoke an invite (admin). The store matches the id within THIS project only, so
  // an invite id of another project is a 404 like any unknown id.
  app.delete(
    '/v1/projects/:pid/invites/:id',
    { preHandler: requireProjectMembership(store, 'admin') },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const id = (request.params as { id: string }).id;
      if (!(await store.revokeInvite(request.membership!.projectId, id))) {
        return reply.code(404).send({ error: 'not_found' });
      }
      await audit(store, request, 'invite.revoked', { inviteId: id });
      return reply.code(204).send();
    },
  );

  // Public invite preview: the joining operator sees which project and role the
  // invite grants before registering. No auth (holding the token is the capability).
  app.get('/v1/join/:token', async (request: FastifyRequest, reply: FastifyReply) => {
    const token = (request.params as { token: string }).token;
    const invite = await store.getInvite(token);
    if (!invite) {
      return reply.code(404).send({ error: 'not_found' });
    }
    const expired = invite.expiresAt !== null && invite.expiresAt < Date.now();
    const exhausted = invite.usedCount >= invite.maxUses;
    const valid = !expired && !exhausted && !invite.revoked;
    // A link that no longer lets anybody in names no project either
    return reply.send({
      projectId: valid ? invite.projectId : '',
      projectName: valid ? invite.projectName : '',
      role: invite.role,
      valid,
    } satisfies JoinPreview);
  });

  // CEP upload (admin). Raw zip body (application/zip or octet-stream).
  // Before collection (no records, deleted ones included), an id-only survey gets a
  // hidden round key: the project serves that copy and keeps the upload. Once records
  // exist, the survey's key shape must stay (see uploadOnceRecordsExist): records keyed
  // "17,1" would not match a file that makes "17".
  //
  // The records check and the write are not one transaction: a record that arrives in
  // between (milliseconds) was collected with the previous served file, and the new one
  // is stored as if there were none. Closing that window would mean every record write
  // taking a per-project lock; it is left open, since records only come from Collect
  // Earth after it has downloaded a file, and coordinators upload before collecting.
  app.put(
    '/v1/projects/:pid/cep',
    { preHandler: requireProjectMembership(store, 'admin') },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const projectId = request.membership!.projectId;
      const cep = request.body;
      if (!Buffer.isBuffer(cep) || cep.length === 0) {
        return reply.code(400).send({ error: 'bad_request', reason: 'expected a non-empty zip body' });
      }
      const accepted = await acceptCep(store, projectId, cep, request.log, { guideBase: publicBaseUrl(config, request), by: request.membership!.userId ?? null });
      if (!accepted.ok) return reply.code(accepted.status).send(accepted.body);
      const { info, noteColumnChanged, removedSettings, keyInExtraMap, guideMoved } = accepted;
      await audit(store, request, 'cep.replaced', { bytes: cep.length });
      return reply.send({
        ok: true, bytes: cep.length, round: info, ...(noteColumnChanged ? { noteColumnChanged } : {}),
        ...(removedSettings.length > 0 ? { removedSettings } : {}), ...(keyInExtraMap ? { keyInExtraMap } : {}), ...(guideMoved ? { guideMoved } : {}),
      } satisfies CepUploadAnswer);
    },
  );

  // The project file as the coordinator uploaded it (admin), before the server added round.
  app.get(
    '/v1/projects/:pid/cep/original',
    { preHandler: requireProjectMembership(store, 'admin') },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const cep = await store.getOriginalCep(request.membership!.projectId);
      if (!cep) {
        return reply.code(404).send({ error: 'not_found' });
      }
      return reply.header('content-type', 'application/zip').send(storedWithoutSecrets(cep));
    },
  );

  // What the server did about round (admin): RoundInfo, or null before any upload.
  app.get(
    '/v1/projects/:pid/round',
    { preHandler: requireProjectMembership(store, 'admin') },
    async (request: FastifyRequest, reply: FastifyReply) => {
      return reply.send((await store.getRoundInfo(request.membership!.projectId)) satisfies RoundAnswer);
    },
  );

  // Which code of a survey's own round marks re-assessments (admin): one of its codes,
  // or null for none. Only for surveys with their own round; the added one is always 2.
  app.put(
    '/v1/projects/:pid/round',
    { preHandler: requireProjectMembership(store, 'admin') },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const projectId = request.membership!.projectId;
      const body = (request.body ?? {}) as { reassessmentCode?: unknown };
      const code = body.reassessmentCode;
      if (code !== null && typeof code !== 'string') {
        return reply.code(400).send({ error: 'bad_request', reason: 'reassessmentCode must be a code or null' });
      }
      const info = await store.getRoundInfo(projectId);
      if (info?.state !== 'own') {
        return reply.code(400).send({
          error: 'bad_request',
          reason: 'the re-assessment code can only be chosen for a survey with its own round',
        });
      }
      if (code !== null && !info.roundCodes.some((c) => c.code === code)) {
        return reply.code(400).send({ error: 'bad_request', reason: 'reassessmentCode is not one of the round codes' });
      }
      await store.setReassessmentCode(projectId, code);
      await audit(store, request, 'settings.changed', { setting: 'round' });
      return reply.send({ ...info, reassessmentCode: code } satisfies RoundInfo);
    },
  );

  // CEP download (any member) — the join flow fetches this to configure the client.
  // Coordinators and reviewers get the served file whole; collectors (and project tokens of the
  // operator role) get it with its plot files emptied to their header line (collectorCep.ts), so
  // Collect Earth shows them no plot until it opens a plot file assigned to them. The two differ
  // for one URL, so no shared cache may keep either (private, varying on the token).
  app.get(
    '/v1/projects/:pid/cep',
    { preHandler: requireProjectMembership(store) },
    async (request: FastifyRequest, reply: FastifyReply) => {
      // The whole file, with the plots it brings, for coordinators: a reviewer's has them emptied as a collector's (its
      // plot file lists every plot, the reference plots too; their own plots come as assigned plot files)
      const whole = config.localMode || request.membership!.role === 'admin';
      const unreadable = (err: CepError) => request.log.warn({ err, projectId: request.membership!.projectId }, 'cep: the stored project file cannot be read to clean its settings; served as it is');
      const cep = await servedProjectFile(store, request.membership!.projectId, whole ? 'whole' : 'collector', (stored) =>
        whole
          ? storedWithoutSecrets(stored, unreadable)
          : cepForCollector(stored, (err) =>
              request.log.warn({ err, projectId: request.membership!.projectId }, 'cep: the project file cannot be read to empty its plot files; a collector gets it as it is'),
            ),
      );
      if (!cep) {
        return reply.code(404).send({ error: 'not_found' });
      }
      noteActivity(request, { cepDownload: true }, { desktop: true });
      return reply
        .header('content-type', 'application/zip')
        .header('cache-control', 'private, no-cache')
        .header('vary', 'Authorization')
        .send(cep);
    },
  );

  // Member listing (admin).
  app.get(
    '/v1/projects/:pid/members',
    { preHandler: requireProjectMembership(store, 'admin') },
    async (request: FastifyRequest, reply: FastifyReply) => {
      return reply.send({ members: await store.listMembers(request.membership!.projectId) } satisfies MembersAnswer);
    },
  );

  // Change a member's role (admin). Demoting the last admin is refused so a project
  // can never be orphaned.
  app.put(
    '/v1/projects/:pid/members/:uid',
    { preHandler: requireProjectMembership(store, 'admin') },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const projectId = request.membership!.projectId;
      const uid = (request.params as { uid: string }).uid;
      const body = (request.body ?? {}) as RoleBody;
      if (!body.role || !VALID_ROLES.includes(body.role)) {
        return reply.code(400).send({ error: 'bad_request', reason: 'valid role required' });
      }
      const current = await store.getMembership(projectId, uid);
      if (!current) {
        return reply.code(404).send({ error: 'not_found' });
      }
      if (current.role === 'admin' && body.role !== 'admin' && (await store.countAdmins(projectId)) <= 1) {
        return reply.code(409).send({ error: 'last_admin' });
      }
      // Checked again by the store, atomically: two admins demoting each other at once
      if ((await store.setMemberRole(projectId, uid, body.role)) === 'last_admin') {
        return reply.code(409).send({ error: 'last_admin' });
      }
      await audit(store, request, 'member.role', { userId: uid, role: body.role });
      // A new collector gets the reference copies; someone no longer one loses those not started.
      await request.server.referenceSync?.(projectId, request.log);
      return reply.send({ ok: true });
    },
  );

  // Sign a member out everywhere (admin): a lost or shared laptop. Every session of the account ends, in Collect Earth
  // and in the dashboard; the person stays in the project and logs in again with their password. The server's
  // administrators are left to themselves (a coordinator cannot sign out the server's owner); oneself is fine.
  app.post(
    '/v1/projects/:pid/members/:uid/sign-out',
    { preHandler: requireProjectMembership(store, 'admin') },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const projectId = request.membership!.projectId;
      const uid = (request.params as { uid: string }).uid;
      if (!(await store.getMembership(projectId, uid))) {
        return reply.code(404).send({ error: 'not_found' });
      }
      const target = await store.getUserById(uid);
      if (target?.isPlatformAdmin && uid !== request.userId && !(await store.getUserById(request.userId ?? ''))?.isPlatformAdmin) {
        return reply.code(403).send({ error: 'forbidden', reason: 'a server administrator signs out by themselves' });
      }
      await store.deleteUserSessions(uid);
      await audit(store, request, 'member.signed_out', { userId: uid });
      return reply.code(204).send();
    },
  );

  // Leave a member's records out of the results (admin), or put them back: {excluded, reason?}.
  app.put(
    '/v1/projects/:pid/members/:uid/excluded',
    { preHandler: requireProjectMembership(store, 'admin') },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const projectId = request.membership!.projectId;
      const uid = (request.params as { uid: string }).uid;
      const body = (request.body ?? {}) as { excluded?: unknown; reason?: unknown };
      if (typeof body.excluded !== 'boolean') {
        return reply.code(400).send({ error: 'bad_request', reason: 'excluded must be true or false' });
      }
      const reason = typeof body.reason === 'string' && body.reason.trim() !== '' ? body.reason.trim() : null;
      if ((body.reason !== undefined && body.reason !== null && typeof body.reason !== 'string') || (reason?.length ?? 0) > MAX_EXCLUDED_REASON) {
        return reply.code(400).send({ error: 'bad_request', reason: `reason must be text of at most ${MAX_EXCLUDED_REASON} characters` });
      }
      if (!isUuid(uid) || !(await store.setMemberExcluded(projectId, uid, body.excluded ? { at: Date.now(), reason } : null))) {
        return reply.code(404).send({ error: 'not_found' });
      }
      await audit(store, request, 'member.excluded', { userId: uid, excluded: body.excluded });
      return reply.send({ ok: true });
    },
  );

  // Remove a member (admin). Removing the last admin is refused.
  app.delete(
    '/v1/projects/:pid/members/:uid',
    { preHandler: requireProjectMembership(store, 'admin') },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const projectId = request.membership!.projectId;
      const uid = (request.params as { uid: string }).uid;
      const current = await store.getMembership(projectId, uid);
      if (!current) {
        return reply.code(404).send({ error: 'not_found' });
      }
      if (current.role === 'admin' && (await store.countAdmins(projectId)) <= 1) {
        return reply.code(409).send({ error: 'last_admin' });
      }
      // Logged first: removeMember sets the actor of the member's own entries to null. The store
      // checks the last admin again, atomically (two admins removing each other at once): the entry
      // then says it was refused.
      await audit(store, request, 'member.removed', { userId: uid });
      if ((await store.removeMember(projectId, uid)) === 'last_admin') {
        await audit(store, request, 'member.removed', { userId: uid, refused: 'last_admin' });
        return reply.code(409).send({ error: 'last_admin' });
      }
      await request.server.referenceSync?.(projectId, request.log);
      return reply.code(204).send();
    },
  );
}

/** What storing an uploaded project file came to: the round information, or the refusal to answer. */
export type CepAcceptance =
  | { ok: true; info: RoundInfo; noteColumnChanged?: { from: number; to: number }; removedSettings: string[]; keyInExtraMap: boolean; guideMoved?: { bytes: number; url: string } }
  | { ok: false; status: number; body: object };

/**
 * Stores a project file uploaded for `projectId` (PUT /cep, and a project made from a Collect Earth Online project): the
 * round added before collection or the key shape kept once records exist, the coordinator's note, the project file's own
 * plot file given their columns, the space limit. A refusal is returned, not thrown, for the caller to answer.
 */
export async function acceptCep(
  store: Store,
  projectId: string,
  uploaded: Buffer,
  log: FastifyBaseLogger,
  /** `guideBase`: the server's public address, where the guide a project file brings inside (survey_guide.pdf) is then served from; without it, that guide stays inside. */
  options: { guideBase?: string; by?: string | null } = {},
): Promise<CepAcceptance> {
  const refuse = (status: number, body: object): CepAcceptance => ({ ok: false, status, body });
  const previous = await store.getRoundInfo(projectId);
  const date = new Date();
  // Before anything is kept (the file served, and the one "as uploaded"): the keys and passwords its settings carry
  // are no part of a file every person of the project downloads. A file that is no zip the server reads is refused.
  let cep = uploaded;
  let removedSettings: string[] = [];
  let keyInExtraMap = false;
  try {
    const clean = withoutSecrets(uploaded);
    ({ cep, keyInExtraMap } = clean);
    removedSettings = clean.removed;
    if (removedSettings.length > 0) log.info({ projectId, settings: removedSettings }, 'project file: keys and passwords left out of its settings');
  } catch (e) {
    if (!(e instanceof CepError)) throw e;
    if (e.code === 'too_large') return refuse(413, { error: 'too_large', reason: e.message });
    // No zip the server reads: its settings cannot be cleaned, and it would be handed to every person as it came
    return refuse(422, { error: 'not_a_project_file', reason: e.message });
  }
  // Plots are WGS84 latitude and longitude, in decimal degrees, everywhere: Collect Earth converts no other system, and
  // Google Earth Web, the imagery and the map take only that
  const otherSrs = otherSrsOf(cep);
  if (otherSrs !== null) {
    return refuse(422, {
      error: 'not_wgs84',
      srid: otherSrs,
      reason:
        `the survey's coordinates are in ${otherSrs}: Collect Earth takes plots only in WGS84 latitude and longitude, in ` +
        'decimal degrees (EPSG:4326). Set the survey\'s spatial reference system to EPSG:4326 and give the plot files ' +
        'their latitude and longitude, then upload it again',
    });
  }
  // The survey guide inside (megabytes, which every person would download with the project file and the server keep
  // twice) is kept apart and served from an address the project file then carries (src/surveyGuide.ts)
  let bundledGuide: Buffer | null = null;
  if (options.guideBase !== undefined) {
    try {
      ({ cep, guide: bundledGuide } = withoutBundledGuide(cep, date));
    } catch (e) {
      if (!(e instanceof CepError)) throw e;
    }
  }
  let served = cep;
  let original: Buffer | null = null;
  let info: RoundInfo;
  let noteColumnChanged: { from: number; to: number } | undefined;
  try {
    const recordsExist = await store.hasRecords(projectId);
    if (!recordsExist) {
      const result = addRound(cep, date);
      info = result.info;
      if (info.state === 'added') {
        served = result.cep;
        original = cep;
      }
    } else {
      const upload = uploadOnceRecordsExist(cep, previous, date);
      if ('error' in upload) return refuse(409, upload);
      ({ served, original, info } = upload);
    }
    // What this upload adds to the survey: its own plot file gets the same columns (below).
    const roundAdded = served !== cep;
    const note = withNote(served, previous, recordsExist, date);
    if ('error' in note) return refuse(409, note);
    const noteAdded = note.cep !== served;
    if (noteAdded) {
      served = note.cep;
      original ??= cep;
    }
    info = { ...info, note: note.info };
    // A repeat survey's period status (docs/plans/2026-11-11-repeat-survey.md): asked in the form's header
    if (await store.getRepeatSettings(projectId)) {
      const status = addPeriodStatus(served, date);
      if (status.added) {
        served = status.cep;
        original ??= cep;
      }
    }
    // The plot file the project file brings (Collect Earth opens it until an assigned one is
    // chosen) gets the round and note columns as the served plot files have them (Task 22's real run).
    // One that does not read back as it should is served as it came (logged): Collect Earth then only
    // warns that its columns do not match until an assigned plot file is chosen, as before this
    // rewrite existed; the survey, the balloons and every served plot file are right regardless.
    if (roundAdded || noteAdded) {
      const withColumns = info;
      try {
        served = withBundledPlotFile(served, (data) => servedBundledPlotFile(data, withColumns, { round: roundAdded, note: noteAdded }), date);
      } catch (err) {
        log.warn({ err, projectId }, "cep: the project file's own plot file could not be given the round and note columns; served as uploaded");
      }
    }
    // Records hold their note whatever its column; the files people get from now on carry it at the
    // new one (they have to Refresh their plot files). Said in the answer, and logged.
    const from = noteColumn(previous);
    const to = noteColumn(info);
    if (recordsExist && from !== null && to !== null && from !== to) {
      noteColumnChanged = { from, to };
      log.warn({ projectId, from, to }, "cep: the coordinator's note is read from another column of the plot files");
    }
  } catch (e) {
    // The message names the limit this upload had.
    if (e instanceof CepError && e.code === 'too_large') {
      return refuse(413, { error: 'too_large', reason: e.message });
    }
    throw e;
  }
  // Once records exist, the survey replaced is the same survey (its URI) and keeps every answer collected (its question,
  // the kind of answer and the options used): src/surveyReplace.ts
  if (await store.hasRecords(projectId)) {
    const current = await store.getCep(projectId);
    let idmls: [string, string] | null = null;
    try {
      if (current) idmls = [idmlOfCep(current), idmlOfCep(served)];
    } catch (e) {
      // A survey the server cannot read has no outline to compare: the checks above decided
      if (!(e instanceof CepError)) throw e;
    }
    if (idmls) {
      const [currentIdml, newIdml] = idmls;
      const [currentUri, uploadedUri] = [surveyUriOfIdml(currentIdml), surveyUriOfIdml(newIdml)];
      if (currentUri !== uploadedUri) {
        return refuse(409, {
          error: 'survey_other_uri',
          reason: `This project file holds another survey (${uploadedUri ?? 'no URI'}, not ${currentUri ?? 'no URI'}), and the project already has data: it cannot replace its survey.`,
          current: currentUri,
          uploaded: uploadedUri,
        } satisfies SurveyReplaceRefusal);
      }
      const losses = surveyLosses(currentIdml, newIdml, (await store.listRecordSummaries(projectId)).map((r) => r.summary));
      if (losses.length > 0) {
        log.info({ projectId, losses: losses.length }, 'cep: refused, the new survey would lose answers already collected');
        return refuse(409, {
          error: 'survey_data_loss',
          reason: `This survey would lose answers already collected (${losses.length} questions or options): it cannot replace the project's survey.`,
          losses: losses.slice(0, MAX_LOSSES),
          count: losses.length,
        } satisfies SurveyReplaceRefusal);
      }
    }
  }
  // A re-assessment code the coordinator chose stays while the new file still has it.
  const chosen = previous?.state === 'own' ? previous.reassessmentCode : null;
  if (info.state === 'own' && chosen !== null && info.roundCodes.some((c) => c.code === chosen)) {
    info = { ...info, reassessmentCode: chosen };
  }
  // Plot files are read with as many key columns as the survey has (less the round
  // the server added). A file that changes that would orphan the divided plots,
  // held by their old ids: refused while any file is divided.
  const keyCountBefore = fileKeyCount(previous);
  const keyCountAfter = fileKeyCount(info);
  if (keyCountBefore !== keyCountAfter) {
    const files = await store.listCsvFiles(projectId);
    if (files.some((f) => f.distribution)) {
      const columns = (n: number) => `${n} key column${n === 1 ? '' : 's'}`;
      return refuse(409, {
        error: 'plots_divided',
        reason:
          `This project file reads plots with ${columns(keyCountAfter)} instead of ${keyCountBefore}, ` +
          "which would undo how the plots are divided. Set the divided plot files back to 'whole file' first, " +
          'then upload it again.',
      });
    }
  }
  // The project's guide: the one this file brought (it replaces the one there was), else the one the project had
  const guideBefore = await store.getSurveyGuide(projectId);
  const over = await checkUploadFits(store, projectId, { kind: 'cep' }, served.length + (original?.length ?? 0) + Math.max(0, (bundledGuide?.length ?? 0) - (guideBefore?.bytes ?? 0)));
  if (over) {
    return refuse(413, over);
  }
  let guide = guideBefore;
  if (bundledGuide !== null) {
    const base = options.guideBase!;
    guide = await store.setSurveyGuide(projectId, { kind: 'file', filename: GUIDE_ENTRY, data: bundledGuide, urlOf: (token) => guideAddress(base, projectId, token) }, options.by ?? null);
    log.info({ projectId, bytes: bundledGuide.length }, 'project file: its survey guide is kept apart, served from an address');
  }
  if (guide !== null) {
    try {
      const withGuide = cepWithGuide(served, guide.url, date);
      if (original !== null) original = cepWithGuide(original, guide.url, date);
      served = withGuide;
    } catch (err) {
      log.warn({ err, projectId }, "cep: the survey guide's address could not be written into the project file");
    }
  }
  await store.putCep(projectId, served, info, original);
  // The survey designer's versions were of the file before: restoring one would bring its survey into this one
  await store.deleteSurveyVersions(projectId);
  if (keyCountBefore !== keyCountAfter) {
    await store.recountPlots(projectId, keyCountAfter);
  }
  return { ok: true, info, ...(noteColumnChanged ? { noteColumnChanged } : {}), removedSettings, keyInExtraMap, ...(bundledGuide !== null ? { guideMoved: { bytes: bundledGuide.length, url: guide!.url } } : {}) };
}
