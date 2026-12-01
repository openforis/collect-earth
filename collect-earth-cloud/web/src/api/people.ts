// The People tab, a person's page and My work.

import type { NewOffer, OfferRow, OffersAnswer, PeopleAnswer, PersonAnswer, TimeSpent } from "../../../src/wire/people";
import { Invite, type Role } from "./common";
import { p, request, send } from "./transport";

// --- people (the People tab, a person's page, My work) ------------------------------

export type {
  InviteRow,
  NewOffer,
  OfferRow,
  PeopleAnswer,
  PersonAnswer,
  PersonDetail,
  PersonFile,
  PersonRow,
  PersonStatus,
  PersonTime,
  PlotStatus,
  QualityAtHand,
  QuickPlot,
  SentBack,
  Speed,
  SyncHealth,
  TimeSpent,
  WeekSummary,
} from "../../../src/wire/people";

/** An open invitation link as listInvites gives it; `forUsername`: made for someone already in the project, to get the new project file. */
export interface PeopleInvite extends Invite {
  forUsername: string | null;
}

/** The People tab's table (coordinators), with the days in the browser's time zone. */
export function getPeople(projectId: string, timeZone: string): Promise<PeopleAnswer> {
  return request("GET", `${p(projectId)}/people?${new URLSearchParams({ tz: timeZone })}`);
}

/** One person's page (coordinators). */
export function getPerson(projectId: string, userId: string, timeZone: string): Promise<PersonAnswer> {
  return request("GET", `${p(projectId)}/people/${encodeURIComponent(userId)}?${new URLSearchParams({ tz: timeZone })}`);
}

/** How long the interpreters take per plot, and the plots done much quicker than the team usually takes (coordinators). */
export function getTimeSpent(projectId: string, person?: string): Promise<TimeSpent> {
  const query = person === undefined ? "" : `?${new URLSearchParams({ person })}`;
  return request("GET", `${p(projectId)}/time-spent${query}`);
}

// --- people added by username or email, waiting to accept (the server's routes/offers.ts) ---------------

/** Adds an account (its username, or its confirmed email) to the project: a member once they accept. */
export function addPerson(projectId: string, who: string, role: Role): Promise<NewOffer> {
  return request<NewOffer>("POST", `${p(projectId)}/offers`, { json: { who, role } });
}

export async function listOffers(projectId: string): Promise<OfferRow[]> {
  return (await request<OffersAnswer>("GET", `${p(projectId)}/offers`)).offers;
}

/** Takes back the adding of someone who has not accepted yet. */
export async function cancelOffer(projectId: string, offerId: string): Promise<void> {
  await send("DELETE", `${p(projectId)}/offers/${encodeURIComponent(offerId)}`);
}
