// People added to a project by a coordinator, by their username or email, who accept before they are members
// (migration 055). The coordinator adds and takes back (People tab); the person answers in Collect Earth, which asks at
// its start and then downloads the project, or on the dashboard's projects page. Collect Earth's other way in, the
// invitation link (platform.ts, auth.ts), stays for people with no account yet.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { audit } from '../activity.js';
import { requireProjectMembership, requireSession } from '../plugins/projectAuth.js';
import type { RateLimiter } from '../rateLimit.js';
import type { Store } from '../store/store.js';
import type { Role } from '../types.js';
import type { JoinedProject, MyOffersAnswer } from '../wire/account.js';
import type { NewOffer, OffersAnswer } from '../wire/people.js';
import type { AccountMailHooks } from './mail.js';

const ROLES: readonly Role[] = ['admin', 'reviewer', 'operator'];
/** Longer than any username (64) or email address (320) */
const MAX_WHO = 320;
/** At most this many people waiting in one project: a coordinator adds a team, not a server's accounts */
export const MAX_OFFERS = 500;

/**
 * The enabled account a coordinator means by `who`: its username, else (with an @) the account whose CONFIRMED email it
 * is. An address anyone could have typed into their account is never trusted; two accounts with one address are
 * 'several' (the coordinator gives a username).
 */
export async function accountOf(store: Store, who: string): Promise<{ userId: string; username: string } | 'none' | 'several'> {
  const byName = await store.getUserByUsername(who);
  if (byName && !byName.disabledAt) return { userId: byName.id, username: byName.username };
  if (!who.includes('@')) return 'none';
  const ids = await store.listUserIdsByConfirmedEmail(who, 2);
  if (ids.length > 1) return 'several';
  const user = ids.length === 1 ? await store.getUserById(ids[0]) : null;
  return user && !user.disabledAt ? { userId: user.id, username: user.username } : 'none';
}

export async function registerOfferRoutes(app: FastifyInstance, store: Store, limiter: RateLimiter, accountMail: AccountMailHooks): Promise<void> {
  // Add someone (coordinators). Rate-limited: an answer tells whether an account has that name or confirmed address.
  app.post(
    '/v1/projects/:pid/offers',
    { preHandler: [limiter.guard('offers'), requireProjectMembership(store, 'admin')] },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const projectId = request.membership!.projectId;
      const body = (request.body ?? {}) as { who?: unknown; role?: unknown };
      const who = typeof body.who === 'string' ? body.who.trim() : '';
      if (!who || who.length > MAX_WHO) return reply.code(400).send({ error: 'bad_request', reason: 'who: a username or an email address' });
      const role = typeof body.role === 'string' && (ROLES as readonly string[]).includes(body.role) ? (body.role as Role) : null;
      if (!role) return reply.code(400).send({ error: 'bad_request', reason: 'role: admin, reviewer or operator' });
      const account = await accountOf(store, who);
      if (account === 'none') return reply.code(404).send({ error: 'no_account' });
      if (account === 'several') return reply.code(409).send({ error: 'several_accounts' });
      if (await store.getMembership(projectId, account.userId)) return reply.code(409).send({ error: 'already_member', username: account.username });
      const waiting = await store.listProjectOffers(projectId);
      if (waiting.length >= MAX_OFFERS && !waiting.some((o) => o.userId === account.userId)) {
        return reply.code(409).send({ error: 'too_many_offers', limit: MAX_OFFERS });
      }
      const offeredBy = request.userId ?? null;
      const { id, created } = await store.createOffer({ projectId, userId: account.userId, role, offeredBy });
      // Told once, when added: changing the role of someone waiting sends nothing more
      const mailed = created ? ((await accountMail.offered?.(request, projectId, account.userId, role, offeredBy)) ?? false) : false;
      await audit(store, request, 'offer.created', { offerId: id, userId: account.userId, role });
      const offer = (await store.listProjectOffers(projectId)).find((o) => o.id === id)!;
      return reply.code(created ? 201 : 200).send({ offer, mailed } satisfies NewOffer);
    },
  );

  app.get(
    '/v1/projects/:pid/offers',
    { preHandler: requireProjectMembership(store, 'admin') },
    async (request: FastifyRequest, reply: FastifyReply) => {
      return reply.send({ offers: await store.listProjectOffers(request.membership!.projectId) } satisfies OffersAnswer);
    },
  );

  // Take it back (coordinators): an id of another project is a 404 like any unknown one.
  app.delete(
    '/v1/projects/:pid/offers/:id',
    { preHandler: requireProjectMembership(store, 'admin') },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const id = (request.params as { id: string }).id;
      if (!(await store.cancelOffer(request.membership!.projectId, id))) return reply.code(404).send({ error: 'not_found' });
      await audit(store, request, 'offer.cancelled', { offerId: id });
      return reply.code(204).send();
    },
  );

  // The signed-in person's: the projects they were added to and have not answered.
  app.get('/v1/me/offers', { preHandler: requireSession(store) }, async (request: FastifyRequest, reply: FastifyReply) => {
    return reply.send({ offers: await store.listUserOffers(request.userId!) } satisfies MyOffersAnswer);
  });

  // Accepting makes them a member with the role they were added with (a member already keeps theirs).
  app.post('/v1/me/offers/:id/accept', { preHandler: requireSession(store) }, async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = request.userId!;
    const id = (request.params as { id: string }).id;
    const offer = (await store.listUserOffers(userId)).find((o) => o.id === id);
    if (!offer) return reply.code(404).send({ error: 'not_found' });
    // A member first, the offer taken after: a failure in between leaves the offer to accept again, never neither
    const member = await store.getMembership(offer.projectId, userId);
    if (!member) await store.addMembership(offer.projectId, userId, offer.role);
    // (taken meanwhile: a second click, which the first one answers)
    if (!(await store.takeOffer(userId, id))) return reply.code(404).send({ error: 'not_found' });
    // The coordinators are told as for a join with a link (those who want it)
    if (!member) accountMail.memberJoined?.(request, offer.projectId, userId, offer.role);
    await store.appendAudit(offer.projectId, { actorUserId: userId, action: 'offer.accepted', details: { userId, role: member ? member.role : offer.role } }).catch((err: unknown) => request.log.error({ err }, 'audit log write failed'));
    return reply.send({ projectId: offer.projectId, projectName: offer.projectName, role: member ? member.role : offer.role } satisfies JoinedProject);
  });

  app.post('/v1/me/offers/:id/decline', { preHandler: requireSession(store) }, async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = request.userId!;
    const taken = await store.takeOffer(userId, (request.params as { id: string }).id);
    if (!taken) return reply.code(404).send({ error: 'not_found' });
    await store.appendAudit(taken.projectId, { actorUserId: userId, action: 'offer.declined', details: { userId } }).catch((err: unknown) => request.log.error({ err }, 'audit log write failed'));
    return reply.code(204).send();
  });
}
