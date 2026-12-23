import type { UploadInfo } from '../uploads.js';
import type { SurveyGuide } from '../surveyGuide.js';
import type {
  AiRunEnd,
  AiRunProgress,
  AiRunRow,
  AiRunStart,
  AiRunStartResult,
  AiRunSummary,
  AiRunWindow,
  AiUsage,
  Assignment,
  AssignmentDetail,
  AuditEntry,
  AuditInput,
  AuditQuery,
  AccountMail,
  CepInfo,
  SurveyVersion,
  SurveyVersionInput,
  CsvFile,
  DatabaseHealth,
  DecisionKind,
  DigestKind,
  DueDigest,
  EventCursor,
  GuidanceNote,
  GuidanceNoteInput,
  Invite,
  MailLanguage,
  InviteSummary,
  Member,
  MemberActivity,
  MemberActivityPatch,
  Membership,
  MyOffer,
  OfferRow,
  PlatformStats,
  InvitePlots,
  PlotAssignment,
  QueuedJoin,
  ProgressSettings,
  TwoFactorState,
  AnalysisReport,
  SharedAnalysisView,
  PublicQuality,
  ProjectRow,
  ProjectStatus,
  ProjectStorage,
  QualityCorrection,
  QualityDecision,
  QualitySettings,
  RecordEvent,
  RecordEventCount,
  RecordEventInput,
  RecordEventQuery,
  RecordRow,
  RecordState,
  RecordXml,
  ReferenceChange,
  ReferenceChangeResult,
  ReferencePlot,
  PeriodAnswer,
  ReferenceAnswer,
  RepeatSettings,
  TrainingAttempt,
  TrainingGolden,
  TrainingKind,
  TrainingSet,
  RoundInfo,
  Role,
  SampledCopy,
  SamplingDraw,
  SamplingRule,
  SamplingState,
  ServerSettings,
  ShareLink,
  StoredDistribution,
  User,
  UserSummary,
  AdminProject,
  StoredOwnerAlert,
  ClientUse,
  ServerActivityEntry,
  ServerActivityInput,
  ServerActivityQuery,
  StoppedDigest,
} from '../types.js';
import type { OwnerAlertKind } from '../wire/serverAdmin.js';
import type { UncertaintySettings } from '../uncertainty.js';
import type { AreaSettings } from '../areas.js';
import type { CeoShapesJob } from '../ceo/shapes.js';

/** What a sync needs to know of the project (syncIntake) */
export interface SyncIntake {
  status: ProjectStatus | null;
  open: string[];
  closed: string[];
  roundInfo: RoundInfo | null;
}

export interface TrainingSetInput {
  kind: TrainingKind;
  name: string;
  filename: string;
  data: Buffer;
  plotKeys: string[];
  passMark: number | null;
  memberIds: string[];
  /** Given to everyone in the project, and whoever joins (memberIds left empty). */
  everyone?: boolean;
  createdBy: string | null;
  at: number;
}

export interface TrainingSetChange {
  name?: string;
  kind?: TrainingKind;
  passMark?: number | null;
  everyone?: boolean;
}

/** A training finished (finishTrainingSet): when, by whom, what is kept of it, and each participant's closing snapshot. */
export interface TrainingFinish {
  at: number;
  by: string | null;
  /** The set's results as they were (its figures and scores), shown from then on: its records are gone. */
  results: unknown;
  /** The open attempt of each participant, closed with this snapshot. */
  closing: readonly { userId: string; results: unknown }[];
}

export interface CreateProjectResult {
  projectId: string;
  adminToken: string;
  projectToken: string;
}

/** Resolved identity of a bearer token: which project it belongs to and its role. */
export interface TokenMembership {
  projectId: string;
  role: Role;
}

/** The plots one person holds in a divided file; copyKeys are those given as quality-check copies. */
export interface UserPlots {
  plotKeys: string[];
  copyKeys: string[];
}

export interface CreateInviteInput {
  projectId: string;
  role: Role;
  maxUses: number;
  expiresAt: number | null;
  /** The user who made it; null when made with a Phase-0 project admin token (no user). */
  createdBy: string | null;
  /** The plots the link gives each person who joins with it */
  plots?: InvitePlots | null;
  /** A person's own link: only that account may use it (Invite.forUserId). */
  forUserId?: string | null;
}

/**
 * Persistence boundary. Every method that touches project data takes a projectId
 * and never returns anything outside it — the tenant boundary lives here as well
 * as in the auth middleware. Two implementations exist: an in-memory store for
 * development and tests, and a PostgreSQL store for deployment.
 */
/** One upload of a batch (putRecordsWithEvents): the record and how to apply it, as putRecordWithEvent takes them. */
export interface RecordUpload {
  recordKey: string;
  operator: string;
  apply: (existing: RecordRow | null, submittedBefore: boolean) => { row: RecordRow; event: RecordEventInput | null } | null;
}

export interface Store {
  /** A new project is active unless `status` says otherwise (a copy starts as a draft). */
  createProject(input: { name: string; status?: ProjectStatus }): Promise<CreateProjectResult>;
  getProject(projectId: string): Promise<ProjectRow | null>;
  /** The project's status alone (checked on every change and sync); null for an unknown project. */
  getProjectStatus(projectId: string): Promise<ProjectStatus | null>;
  setProjectStatus(projectId: string, status: ProjectStatus): Promise<void>;
  renameProject(projectId: string, name: string): Promise<void>;
  /**
   * Deletes a project and everything in it: records, CEP, plot files, assignments,
   * invites, memberships, activity data and its Phase-0 tokens. One transaction (Postgres).
   */
  deleteProject(projectId: string): Promise<void>;
  /** Bytes the project uses (CEP, plot files, stored records). */
  getProjectStorage(projectId: string): Promise<ProjectStorage>;

  /**
   * Resolves a plaintext PROJECT-scoped token (Phase 0 admin/operator tokens) to
   * its single project membership, or null. User session tokens are resolved via
   * resolveSession + getMembership instead.
   */
  resolveToken(token: string): Promise<TokenMembership | null>;

  setSurvey(projectId: string, surveyUri: string, surveyName: string | null, idmlBase64: string): Promise<void>;

  /**
   * Stores the CEP the project serves (overwrites), what the server did about round,
   * and the uploaded file when it differs from the served one (else null).
   */
  putCep(projectId: string, served: Buffer, info: RoundInfo, original: Buffer | null): Promise<void>;
  /**
   * putCep, only while the served CEP is still `expected` (what the change was made on): false, and nothing written,
   * when another change came first
   */
  replaceCep(projectId: string, expected: Buffer, served: Buffer, info: RoundInfo, original: Buffer | null, then?: CepReplaced): Promise<boolean>;
  /** The CEP the project serves. */
  getCep(projectId: string): Promise<Buffer | null>;
  /** The CEP as uploaded: the original when the server changed it, else the served one. */
  getOriginalCep(projectId: string): Promise<Buffer | null>;
  getRoundInfo(projectId: string): Promise<RoundInfo | null>;
  /** Sets the code that marks re-assessments in the stored round info (no-op without one). */
  setReassessmentCode(projectId: string, code: string | null): Promise<void>;
  /** Whether the project has any record, deleted ones included. */
  hasRecords(projectId: string): Promise<boolean>;
  /** Size and last upload time of the CEP, without loading it; null if none uploaded. */
  getCepInfo(projectId: string): Promise<CepInfo | null>;

  /** The survey's kept versions, newest first. */
  listSurveyVersions(projectId: string): Promise<SurveyVersion[]>;
  /** A kept version's surveys; null when the project has none of that id. */
  getSurveyVersionData(projectId: string, versionId: string): Promise<{ survey: Buffer; original: Buffer | null } | null>;
  /** Forgets the kept versions: they were of another project file. */
  deleteSurveyVersions(projectId: string): Promise<void>;
  /** Keeps the survey revision each record was last stored with (RecordEnvelope.surveyRevision) */
  setRecordSurveyRevisions(projectId: string, entries: readonly { recordKey: string; operator: string; revision: string }[]): Promise<void>;
  /** The survey revision each record was last stored with, where it is known, by `${recordKey} ${operator}` */
  listRecordSurveyRevisions(projectId: string): Promise<Map<string, string>>;

  // --- Users & sessions (Phase A) ---

  /** Creates a user; rejects if the username already exists. */
  createUser(input: { username: string; passwordHash: string; email: string | null; termsAcceptedAt?: number | null }): Promise<User>;
  getUserByUsername(username: string): Promise<User | null>;
  /** Whether a name is an account's username, a live account's or a deleted one's (retired, migration 010). */
  isAccountUsername(username: string): Promise<boolean>;
  getUserById(userId: string): Promise<User | null>;

  /** Issues an opaque session token for a user and returns the plaintext token. */
  createSession(userId: string): Promise<string>;
  /** Resolves a session token to its user id, or null if unknown/expired or the account is disabled. */
  /**
   * The account of a session token, or null: unknown, deleted, its account disabled, or unused for longer than
   * SESSION_IDLE_MS (src/auth.ts), when it is deleted. A use is written down at most once per SESSION_TOUCH_MS.
   */
  resolveSession(token: string, now?: number): Promise<{ userId: string; username: string } | null>;
  /**
   * resolveSession with the account's role in the project (null when it is no member), read together: every request
   * of a project's routes asks both (one round trip to the database, not two).
   */
  resolveSessionInProject(token: string, projectId: string, now?: number): Promise<{ userId: string; username: string; role: Role | null } | null>;
  deleteSession(token: string): Promise<void>;
  /** Revokes every session of a user (password reset). */
  deleteUserSessions(userId: string): Promise<void>;
  /** Revokes every session of a user but the one of `keepToken` (a password change: the other sessions, the desktop's included, end). */
  deleteUserSessionsExcept(userId: string, keepToken: string): Promise<void>;
  /** The account's two-step sign-in (src/twoFactor.ts), or null when it never started setting it up. */
  getTwoFactor(userId: string): Promise<TwoFactorState | null>;
  /** Keeps a secret being set up (or forgets it: null), until its first code is confirmed. */
  setTwoFactorPending(userId: string, pendingEnc: string | null): Promise<void>;
  /** Turns two-step sign-in on with this secret and these recovery codes (hashed); the pending secret is dropped. */
  enableTwoFactor(userId: string, secretEnc: string, recoveryHashes: string[]): Promise<void>;
  /** Turns it off: the secret and the recovery codes are deleted. */
  disableTwoFactor(userId: string): Promise<void>;
  /** The same secret saved again, encrypted otherwise (under the current key): nothing else of the account changes. */
  updateTwoFactorSecret(userId: string, secretEnc: string): Promise<void>;
  /** Up to `limit` secrets of accounts with two-step sign-in on, the latest first, for the check at start (src/twoFactorCheck.ts). */
  sampleTwoFactorSecrets(limit: number): Promise<string[]>;
  setRecoveryHashes(userId: string, recoveryHashes: string[]): Promise<void>;
  /** Marks a time step used; false when it (or a later one) was used already: a code works once. */
  claimTwoFactorStep(userId: string, step: number): Promise<boolean>;
  /** Uses up a recovery code; false when it is not one of the account's (or was used). */
  claimRecoveryCode(userId: string, hash: string): Promise<boolean>;
  /** Also cancels every reset link of the user: an older, leaked one must not work afterwards. */
  setPassword(userId: string, passwordHash: string): Promise<void>;
  /**
   * Deletes an account: its sessions, memberships, assignments, activity, bell read state and reset
   * links. Records it uploaded (and their events) stay in their projects (they belong
   * to the project); its audit entries stay with no actor. Refused, changing nothing, for the
   * last enabled platform admin (counted again inside the deletion, under the lock disableUser
   * takes).
   */
  deleteUser(userId: string): Promise<'ok' | 'last_platform_admin'>;

  // --- Email digests (Task 19): account data, global as users ---

  /** The account's email, whether it is confirmed, the mails' language and time zone and its subscriptions; null for an unknown id. */
  getAccountMail(userId: string): Promise<AccountMail | null>;
  /** Sets (or, with null, removes) the account's email; a new one is not confirmed. False for an unknown id. */
  /** Sets the address (a new one is not confirmed) and, when it changes, ends the account's reset links. */
  setEmail(userId: string, email: string | null): Promise<boolean>;
  /**
   * The enabled accounts whose CONFIRMED email is `email` (compared without case), at most `limit`
   * ("Forgot your password?" by address).
   */
  listUserIdsByConfirmedEmail(email: string, limit: number): Promise<string[]>;
  /** Marks the email confirmed when it is still `email` (a link for an address changed since does nothing). */
  confirmEmail(userId: string, email: string, at: number): Promise<boolean>;
  /** The language and time zone the mails are written in. */
  setMailPreferences(userId: string, prefs: { language: MailLanguage | null; timeZone: string | null }): Promise<void>;
  /**
   * A join to tell a coordinator of (join_mail_queue): 'now' when no mail about the project went to them in the last
   * `windowMs` and none waits (the mail is to go at once, and is noted as sent at `at`); otherwise it waits for the
   * next grouped mail ('queued').
   */
  noteJoinForMail(coordinatorId: string, projectId: string, join: QueuedJoin, at: number, windowMs: number): Promise<'now' | 'queued'>;
  /** The grouped mails due (the window over since the last), taken: their joins are cleared and they count as sent at `at`. */
  takeDueJoinMails(at: number, windowMs: number): Promise<{ coordinatorId: string; projectId: string; joins: QueuedJoin[] }[]>;
  /** Turns the mail "someone joined your project" on or off for the account (AccountMail.joinMail). */
  setJoinMail(userId: string, on: boolean): Promise<void>;
  /**
   * Turns a digest on (created `at`; one already on is kept as it was, one stopped after failures starts
   * again) or off; off returns whether one was on.
   */
  setDigest(userId: string, kind: DigestKind, on: boolean, at: number): Promise<boolean>;
  /**
   * The subscriptions not stopped and not yet marked sent for `week` or later (last_sent_week null or before it),
   * in (user id, kind) order after `after`, at most `limit`, with what the job needs of each account.
   */
  listDueDigests(q: { before: string; after: { userId: string; kind: DigestKind } | null; limit: number }): Promise<DueDigest[]>;
  /**
   * Marks a subscription done for `week` when its last week is still `previous` (compare and set,
   * so two runs at once never both send it). False when someone else did, or the subscription is gone.
   */
  claimDigest(userId: string, kind: DigestKind, week: string, previous: string | null): Promise<boolean>;
  /** The claimed week's mail went out: last_mailed_week, last_sent_at, and the failures start again. */
  markDigestSent(userId: string, kind: DigestKind, week: string, at: number): Promise<void>;
  /** A refusal for good: counted; at `max` in a row the subscription stops (`at`). Returns whether it stopped. */
  noteDigestFailure(userId: string, kind: DigestKind, at: number, max: number): Promise<boolean>;
  /**
   * Counts a confirmation mail for the account when fewer than `perHour` went in the hour before `at`
   * and fewer than `perDay` in the day before (checked and counted at once); false otherwise.
   */
  reserveConfirmationSend(userId: string, at: number, limits: { perHour: number; perDay: number }): Promise<boolean>;
  /** Puts back `previous` after a mail could not be sent (only if the week is still `week`), so the next run tries again. */
  releaseDigest(userId: string, kind: DigestKind, week: string, previous: string | null): Promise<void>;

  // --- Platform administration (dashboard) ---
  // Global, not project-scoped: none of these return project data.

  /** Whether a platform admin exists, enabled or not (first-run setup never opens again). */
  hasPlatformAdmin(): Promise<boolean>;
  /** Enabled platform admins: those who can still run the server. */
  countPlatformAdmins(): Promise<number>;
  /**
   * Disables an account (`disabledBy` = the platform admin doing it): it can no longer log in
   * and its sessions and reset links go. Refused, changing nothing, when it is the last
   * enabled platform admin (checked atomically). 'not_found' for an unknown id.
   */
  disableUser(userId: string, disabledBy: string): Promise<'ok' | 'last_platform_admin' | 'not_found'>;
  /** Enables a disabled account again (it logs in anew). */
  enableUser(userId: string): Promise<'ok' | 'not_found'>;
  /**
   * Makes an account a server administrator, or not. Taking it from the last enabled one is refused, changing nothing
   * (checked atomically, as disableUser); 'not_found' for an unknown id.
   */
  setPlatformAdmin(userId: string, on: boolean): Promise<'ok' | 'last_platform_admin' | 'not_found'>;
  /**
   * The server owner's figures (Task 11): totals across projects, each project read under its
   * own RLS setting; projects by id only (§4b).
   */
  platformStats(q: { activeSince: number; signupsFrom: number; receivedFrom: number }): Promise<PlatformStats>;
  /**
   * Every project for the server administrator's directory (by id: no names, §4b), each read under its own RLS
   * setting; `activeSince` says which coordinators count as active.
   */
  listAdminProjects(activeSince: number): Promise<AdminProject[]>;
  /** Keeps a server administrator's action in the server activity log (at the current time). */
  appendServerActivity(entry: ServerActivityInput): Promise<void>;
  /** The log, newest first, filtered, with how many entries match. */
  listServerActivity(q: ServerActivityQuery): Promise<{ entries: ServerActivityEntry[]; total: number }>;
  /** The actors' usernames in the log, in name order (its filter by person). */
  listServerActivityActors(): Promise<string[]>;
  /** The Collect Earth each account used in each project, synced or seen since `since`. */
  listClientUses(since: number): Promise<ClientUse[]>;
  /** The weekly mails stopped because the mail server refused the address, newest first. */
  listStoppedDigests(): Promise<StoppedDigest[]>;
  /** Keeps an alert raised for the server's administrators; its id. */
  appendOwnerAlert(alert: { kind: OwnerAlertKind; at: number; count: number; projectId: string | null }): Promise<string>;
  /** The alerts kept, newest first, with how many there are and how many are not seen. */
  listOwnerAlerts(q: { offset: number; limit: number }): Promise<{ alerts: StoredOwnerAlert[]; total: number; unseen: number }>;
  /** Marks these alerts (null: every one not seen) seen by `userId` at `at`; how many were marked. */
  markOwnerAlertsSeen(ids: readonly string[] | null, userId: string, at: number): Promise<number>;
  /**
   * A failed sign-in of the account: counted; at `max` in a row (max > 0) the account is locked until `at + lockMs` and
   * the count starts again. Returns the lock's end when this failure set it, else null.
   */
  noteLoginFailure(userId: string, at: number, max: number, lockMs: number): Promise<number | null>;
  /** When the account's lock ends, if it is locked at `at`; else null. */
  loginLockedUntil(userId: string, at: number): Promise<number | null>;
  /** The failed sign-ins forgotten and any lock lifted (a right password, a reset link, an administrator). Whether it was locked. */
  clearLoginFailures(userId: string): Promise<boolean>;
  /** The database's size, version and the migrations recorded as applied. */
  databaseHealth(): Promise<DatabaseHealth>;
  /**
   * Creates the first platform admin atomically: returns null (and creates nothing)
   * if a platform admin already exists. Throws UsernameTakenError on a duplicate.
   */
  createFirstPlatformAdmin(input: { username: string; passwordHash: string }): Promise<User | null>;
  getSettings(): Promise<ServerSettings>;
  updateSettings(patch: Partial<ServerSettings>): Promise<ServerSettings>;
  /** All accounts with their project count (no project names: §4b), when made and last active, and their address. */
  listUsers(): Promise<UserSummary[]>;
  /** Issues a single-use password-reset token and returns the plaintext token; null for a disabled (or unknown) account. */
  createPasswordReset(userId: string, expiresAt: number): Promise<string | null>;
  /** Atomically marks a reset token used; returns its user id, or null if unknown/used/expired. */
  consumePasswordReset(token: string, now: number): Promise<string | null>;
  /** Whether a reset token would be taken now (known, not used, not expired), without using it. */
  checkPasswordReset(token: string, now: number): Promise<boolean>;

  // --- The survey guide (src/surveyGuide.ts): a project's ---
  /** The project's guide, without the PDF's bytes; null when it has none. */
  getSurveyGuide(projectId: string): Promise<SurveyGuide | null>;
  /** The PDF of a guide the server keeps; null for a link, or without a guide. */
  getSurveyGuideFile(projectId: string): Promise<Buffer | null>;
  /**
   * Sets the project's guide (one per project: it replaces the one there was). `urlOf` gives the address of a PDF from
   * its token, which is kept when the project had a guide already (the address in the project files people hold stays good).
   */
  setSurveyGuide(projectId: string, input: { kind: 'link'; url: string } | { kind: 'file'; filename: string; data: Buffer; urlOf: (token: string) => string }, by: string | null): Promise<SurveyGuide>;
  /** Removes the guide; false when there was none. */
  deleteSurveyGuide(projectId: string): Promise<boolean>;

  // --- A large file sent in parts (src/uploads.ts): an account's, never a project's ---
  /** A new upload of this account, which replaces the ones it had; the expired ones of anyone (made before `expiredBefore`) go too. Its id. */
  createUpload(userId: string, input: { bytes: number; partBytes: number; name: string }, expiredBefore: number): Promise<string>;
  /** An upload of this account with the parts it has so far; null when it is not theirs or not there. */
  getUpload(uploadId: string, userId: string): Promise<UploadInfo | null>;
  /** Stores (or replaces) part `n` of an upload of this account; false when the upload is not theirs or not there. */
  putUploadPart(uploadId: string, userId: string, n: number, data: Buffer): Promise<boolean>;
  /** One part's bytes; null when it is not there. */
  readUploadPart(uploadId: string, n: number): Promise<Buffer | null>;
  /** Deletes an upload of this account with its parts (nothing when it is not theirs or not there). */
  deleteUpload(uploadId: string, userId: string): Promise<void>;

  // --- Memberships (Phase A, tenancy model §4b) ---

  addMembership(projectId: string, userId: string, role: Role): Promise<void>;
  getMembership(projectId: string, userId: string): Promise<TokenMembership | null>;
  listMemberships(userId: string): Promise<Membership[]>;
  listMembers(projectId: string): Promise<Member[]>;
  /** 'last_admin', changing nothing, when it would leave the project without an admin (checked atomically). */
  setMemberRole(projectId: string, userId: string, role: Role): Promise<'ok' | 'last_admin'>;
  /** Leaves a member's records out of the results (Member.excluded), or with null puts them back; false when not a member. */
  setMemberExcluded(projectId: string, userId: string, excluded: { at: number; reason: string | null } | null): Promise<boolean>;
  /**
   * Also drops the member's assignments, plot holdings, activity and bell read state in the project;
   * its audit entries there stay with no actor. 'last_admin', changing nothing, when it would leave the project
   * without an admin (checked atomically).
   */
  removeMember(projectId: string, userId: string): Promise<'ok' | 'last_admin'>;
  /**
   * Renames an operator on everything of the project (src/anonymize.ts): the records (their key, summary and XML), the
   * record history, the training records, the earlier periods' answers and the quality decisions' "seen", in one transaction. Gives the number of
   * records renamed. The caller checks the person is no longer a member and that `to` is a free pseudonym. With the
   * account's id (when the name is still an account's), the project's log entries about it (removed, role changed) no
   * longer point at the account, so the log cannot name them either.
   */
  anonymizeOperator(projectId: string, from: string, to: string, userId?: string | null): Promise<number>;
  /**
   * Gives the plots under a name typed in Collect Earth to an account (`to`, its username), as anonymizeOperator renames
   * (the records' key, summary and XML, their history, the training records, the quality decisions' "seen"), in one
   * transaction, except a plot the account has its own record of: both are kept, the typed name's untouched. The caller
   * checks the name is no account's and `to` is a member. Gives how many were moved and how many kept.
   */
  giveOperatorRecords(projectId: string, from: string, to: string): Promise<{ moved: number; kept: number }>;
  countAdmins(projectId: string): Promise<number>;
  /** How many projects the user coordinates (admin role). */
  countCoordinatedProjects(userId: string): Promise<number>;

  // --- Invites (Phase A) ---

  /** The new invite's token (shown once) and id (in listings). */
  createInvite(input: CreateInviteInput): Promise<{ token: string; id: string }>;
  getInvite(token: string): Promise<Invite | null>;
  /** Open invites of one project: not revoked, not expired, not exhausted. */
  listInvites(projectId: string, now: number): Promise<InviteSummary[]>;
  /** Revokes an invite of THIS project; returns false if no such open invite in it. */
  revokeInvite(projectId: string, inviteId: string): Promise<boolean>;
  /** Atomically records one use of an invite; returns false if it is exhausted/expired/revoked. */
  consumeInvite(token: string, now: number): Promise<boolean>;

  // --- People added by a coordinator, waiting to accept (migration 055) ---

  /**
   * Adds the account to the project as waiting to accept, with this role. One per project and person: when they were
   * added already, the role and who added them change and the offer keeps its id (`created` false).
   */
  createOffer(input: { projectId: string; userId: string; role: Role; offeredBy: string | null }): Promise<{ id: string; created: boolean }>;
  /** The project's people waiting to accept, the oldest first. */
  listProjectOffers(projectId: string): Promise<OfferRow[]>;
  /** The projects the account was added to and has not answered, the oldest first. */
  listUserOffers(userId: string): Promise<MyOffer[]>;
  /** A coordinator takes an offer of THIS project back; false when there is no such offer in it. */
  cancelOffer(projectId: string, offerId: string): Promise<boolean>;
  /** The account answers its own offer (accepted or declined): it is deleted and given back, or null when not theirs or gone. */
  takeOffer(userId: string, offerId: string): Promise<{ projectId: string; role: Role } | null>;

  // --- Progress links for funders (Task 18) ---

  /**
   * A new link of the project: its token (shown once; only its sha256 is kept) and the link as listed;
   * null when the project already has `max` links not revoked (counted and inserted atomically).
   */
  createShareLink(projectId: string, input: { label: string; createdBy: string | null; max: number }): Promise<{ token: string; link: ShareLink } | null>;
  /** The project's links not revoked, oldest first. */
  listShareLinks(projectId: string): Promise<ShareLink[]>;
  /** Revokes a link of THIS project; the revoked link as it was, or null if no such link (or revoked already) in it. */
  revokeShareLink(projectId: string, linkId: string): Promise<ShareLink | null>;
  /**
   * The link a token opens, before any project is known: its id and project, or null for an unknown
   * or revoked token (the same answer). Postgres reads it through share_link_lookup (SECURITY DEFINER,
   * migration 021), which returns only these two for a hash; the table stays under RLS.
   */
  findShareLink(token: string): Promise<{ linkId: string; projectId: string } | null>;
  /** Notes that the link was used at `at` (written at most once a minute). */
  touchShareLink(projectId: string, linkId: string, at: number): Promise<void>;
  /** Stores the progress link's quality figure (Decision 9); one older than the stored one is ignored. */
  setPublicQuality(projectId: string, quality: PublicQuality): Promise<void>;
  /** The stored figure, or null when the figures were never worked out for the project. */
  getPublicQuality(projectId: string): Promise<PublicQuality | null>;

  // --- CSV files & assignments (Phase B) ---

  /**
   * Stores (or replaces, by filename) a plot CSV and returns its metadata. A replaced
   * file keeps its division; given `plotKeys` (the new content's plot ids), holdings
   * of plots no longer in it are dropped, and so are its reference plots that are gone.
   */
  putCsvFile(projectId: string, filename: string, data: Buffer, plotKeys?: string[]): Promise<CsvFile>;
  listCsvFiles(projectId: string): Promise<CsvFile[]>;
  /** Counts every plot file's plots again with `keyCount` key columns (a new project file changed it). */
  recountPlots(projectId: string, keyCount: number): Promise<void>;
  getCsvFile(projectId: string, csvFileId: string): Promise<(CsvFile & { data: Buffer }) | null>;

  /** Replaces the project's whole assignment set with the given pairs (pairs of divided files are ignored). */
  setAssignments(projectId: string, assignments: Assignment[]): Promise<void>;
  listAssignments(projectId: string): Promise<AssignmentDetail[]>;
  listAssignmentsForUser(projectId: string, userId: string): Promise<CsvFile[]>;
  isAssigned(projectId: string, csvFileId: string, userId: string): Promise<boolean>;
  /** Gives a whole file to one person more (an invitation link's plots): false when the file is gone or divided. */
  addAssignment(projectId: string, csvFileId: string, userId: string): Promise<boolean>;
  /**
   * An invitation link's share: gives the person the first `count` of `candidates` (plot keys in the file's order, the
   * plots nobody has done) that nobody holds, in one transaction under the division's lock, so two people joining at
   * once never take the same plots. A whole file nobody has becomes divided (manual); one people have whole is left
   * as it is ('whole_assigned'). The number of plots given, or 'not_found'.
   */
  claimUnheldPlots(projectId: string, csvFileId: string, userId: string, candidates: readonly string[], count: number): Promise<number | 'whole_assigned' | 'not_found'>;

  /**
   * Divides a file (distribution set): its holdings become `plots` and its whole-file
   * assignments are deleted. With null the file is whole again and its holdings go, with its
   * reference plots (whole files hold no copies). With `read`, the holdings the caller read: those stored since are
   * kept too (addedSinceRead).
   */
  setDivision(projectId: string, csvFileId: string, distribution: StoredDistribution | null, plots: PlotAssignment[], read?: readonly PlotAssignment[]): Promise<void>;
  /**
   * setDivision of several files at once, all or none (a division over the project's plots, src/routes/projectDivision.ts):
   * under one lock, so a draw or another division is before or after it.
   */
  setDivisions(projectId: string, divisions: readonly { csvFileId: string; distribution: StoredDistribution; plots: PlotAssignment[] }[]): Promise<void>;
  /** Who holds which plot of a file (a copy drawn by the check sampling with its sampledAt). */
  listPlotAssignments(projectId: string, csvFileId: string): Promise<PlotAssignment[]>;

  // --- Check sampling (Task 13: sampling_rules, plot_assignments.sampled_at) ---

  /** The project's sampling rule and its draws' state (nothing stored: no rule). */
  getSampling(projectId: string): Promise<SamplingState>;
  /**
   * Stores the rule (`active`: it can draw something). A draw due stays due while it is
   * active; saving makes none due ("Draw now" applies it to the plots already submitted).
   */
  setSamplingRule(projectId: string, rule: SamplingRule, active: boolean): Promise<void>;
  /**
   * The intake's coalescing, in one statement: with `markDue`, a draw becomes due (when the
   * rule is active) and the time of the mark is kept (every mark: a draw running meanwhile then
   * leaves the draw due). Claims the automatic draw (true) when one is due and
   * the last automatic one is at least `minIntervalMs` old, and records it as started now; so
   * at most one automatic draw per project per interval, across server instances.
   */
  claimSamplingDraw(projectId: string, q: { now: number; markDue: boolean; minIntervalMs: number }): Promise<boolean>;
  /**
   * In one transaction, under the project's sampling lock: drops the drawn copies `drop` (stale:
   * their holder can no longer do them, and their plots are drawn again), then adds drawn copies
   * (overlap, sampled_at = draw.at), each only while its file is divided, its holder a member, the
   * plot has no copy in the file and the holder does not hold it yet; keeps the draw as the last
   * one when it added copies (its counts are those added), when it last looked in any case, and
   * ends the due draw unless a mark came after `dueBefore` (when the draw's inputs were read).
   * Gives the copies added.
   */
  addSampledCopies(
    projectId: string,
    copies: readonly SampledCopy[],
    drop: readonly { csvFileId: string; plotKey: string; userId: string }[],
    draw: SamplingDraw,
    dueBefore: number,
  ): Promise<SampledCopy[]>;
  // --- Training: calibration and learning plots (025_training) ---

  /** The project's training sets, oldest first (no data). */
  listTrainingSets(projectId: string): Promise<TrainingSet[]>;
  getTrainingSet(projectId: string, setId: string): Promise<(TrainingSet & { data: Buffer }) | null>;
  /** Adds a set, with attempt 1 of each participant started at its creation; its plot ids are no longer retired. */
  createTrainingSet(projectId: string, input: TrainingSetInput): Promise<TrainingSet>;
  /** Changes a set's name, kind or pass mark; null when there is no such set. */
  updateTrainingSet(projectId: string, setId: string, change: TrainingSetChange): Promise<TrainingSet | null>;
  /**
   * Deletes a set with its participants, golden answers, attempts and the training records of its plots. Its plot ids
   * are retired (listRetiredTrainingPlots): a record of them sent later is discarded, never stored as the project's.
   */
  deleteTrainingSet(projectId: string, setId: string): Promise<boolean>;
  /**
   * Finishes a set: closes each participant's open attempt with its snapshot, deletes the training records of its plots
   * and keeps `results`; false when there is no such set or it is finished already. Its plot ids stay the set's, so a
   * record of them sent later is discarded.
   */
  finishTrainingSet(projectId: string, setId: string, finish: TrainingFinish): Promise<boolean>;
  /** What finishTrainingSet kept of a set, or null. */
  getTrainingResults(projectId: string, setId: string): Promise<unknown | null>;
  /** Plot ids of training sets deleted: never a plot of the project (a new set may take them again). */
  listRetiredTrainingPlots(projectId: string): Promise<string[]>;
  /**
   * What a sync needs to know of the project, read together (one transaction, every sync): its status (null: no such
   * project), the plot ids of the training sets running (`open`), those of the sets finished and the retired ones
   * (`closed`), and the round info when there is any of them (null otherwise, as for a project without trainings).
   */
  syncIntake(projectId: string): Promise<SyncIntake>;
  /** Replaces the participants; a new participant's attempt 1 starts at `at`. */
  setTrainingMembers(projectId: string, setId: string, userIds: readonly string[], at: number): Promise<void>;
  listTrainingGolden(projectId: string, setId: string): Promise<TrainingGolden[]>;
  /** Writes golden answers (whole rows, by plot); an empty `answers` with no note deletes the plot's. */
  putTrainingGolden(projectId: string, setId: string, rows: readonly TrainingGolden[]): Promise<void>;
  listTrainingAttempts(projectId: string, setId: string): Promise<TrainingAttempt[]>;
  /** Closes each person's open attempt with its snapshot and opens the next one at `at`, in one transaction. */
  startTrainingAttempts(projectId: string, setId: string, closing: readonly { userId: string; results: unknown }[], at: number): Promise<void>;
  /**
   * Stores a batch's training records (training_records) as putRecordsWithEvents stores records, without events, in one
   * transaction: each item's `apply` gets the row stored before (an earlier item's for the same record) and gives the row
   * to store, or null (stale). Whether each item was stored, in order.
   */
  putTrainingRecords(projectId: string, items: readonly { recordKey: string; operator: string; apply: (existing: RecordRow | null) => RecordRow | null }[]): Promise<boolean[]>;
  /** The project's training records, without their XML. */
  listTrainingRecords(projectId: string): Promise<RecordRow[]>;

  // --- Reference plots (Task 14: reference_plots) ---

  /** The project's reference plots, with their assessors' usernames (whole files hold none). */
  listReferencePlots(projectId: string): Promise<ReferencePlot[]>;
  /**
   * Marks and unmarks reference plots and adds or drops their copies (ReferenceChange, in that
   * order), in one transaction under the check sampling's lock (no draw nor division meanwhile).
   */
  changeReferencePlots(projectId: string, change: ReferenceChange): Promise<ReferenceChangeResult>;
  /** A repeat survey's earlier answers (migration 037): one period's, written once (replacing any of that label). */
  replacePeriodAnswers(projectId: string, label: string, rows: readonly Omit<PeriodAnswer, 'label'>[]): Promise<void>;
  /** The earlier answers of a repeat survey: one period's, or all of them. */
  listPeriodAnswers(projectId: string, label?: string): Promise<PeriodAnswer[]>;
  /** One plot's earlier answers, in every period, oldest first. */
  getPlotPeriodAnswers(projectId: string, plotKey: string): Promise<PeriodAnswer[]>;
  getRepeatSettings(projectId: string): Promise<RepeatSettings | null>;
  setRepeatSettings(projectId: string, settings: RepeatSettings): Promise<void>;
  /** The reference answers a coordinator uploaded (migration 033), by plot unit. */
  listReferenceAnswers(projectId: string): Promise<ReferenceAnswer[]>;
  /** Replaces the whole set of reference answers (none: deletes it); the quality figures' version changes. */
  replaceReferenceAnswers(projectId: string, rows: readonly { plotKey: string; answers: Record<string, string> }[], at: number): Promise<void>;
  /**
   * The divided files where the user holds plots, with those plots, by filename.
   * `copyKeys` are the ones among them given as quality-check copies (overlap).
   */
  listPlotHoldings(projectId: string, userId: string): Promise<({ csvFileId: string } & UserPlots)[]>;
  /**
   * Every holding (main and quality-check copy) of the project's divided files, in
   * one list: for copyHoldersOf across files (the export).
   */
  listDividedHoldings(projectId: string): Promise<PlotAssignment[]>;
  /** Who holds some plots (main or copy) in some plot files, divided or not: the plot page's people. */
  listPlotHolders(projectId: string, csvFileIds: readonly string[], plotKeys: readonly string[]): Promise<(PlotAssignment & { csvFileId: string })[]>;
  /** How many people hold at least one plot, by csv file id (divided files only). */
  countPlotHolders(projectId: string): Promise<Map<string, number>>;
  /** The user's plots of one divided file (none for a whole file), and which of them are copies. */
  listUserPlots(projectId: string, csvFileId: string, userId: string): Promise<UserPlots>;

  getRecord(projectId: string, recordKey: string, operator: string): Promise<RecordRow | null>;
  putRecord(row: RecordRow): Promise<void>;
  /**
   * Moves the record (recordKey, from) to (recordKey, to), in one transaction. When
   * (recordKey, to) exists too, the newer one (modifiedOn; the `to` row on a tie) is
   * kept under `to` and the other deleted. False when there is no (recordKey, from).
   */
  /**
   * Moves a record kept under a legacy operator name to the account's username: false when there is no
   * such row, or when the account already has the record (both are then kept as they are, never deleted).
   */
  /** `notNewerThan`: only a row last modified at or before it (the save that moves it is no older than the row). */
  renameRecordOperator(projectId: string, recordKey: string, from: string, to: string, notNewerThan?: number): Promise<boolean>;

  /** All records for a project (deleted excluded unless includeDeleted). For stats/export/tests. */
  listRecords(projectId: string, includeDeleted?: boolean): Promise<RecordRow[]>;
  /**
   * As listRecords without deleted ones and with xml left null: for the overview and the
   * export. With firstSubmissions, each record also says when it was first submitted
   * (firstSubmittedOn, as listRecordStates): for the quality figures' pattern flags. With `operator`, only that
   * person's (filtered in the query): a collector's own analysis. With `keys`, each summary holds only those of its
   * keys (cut in the query): what a page needs of every record, not their every answer.
   */
  listRecordSummaries(projectId: string, options?: { firstSubmissions?: boolean; operator?: string; keys?: readonly string[] }): Promise<RecordRow[]>;
  /**
   * Some records by key and operator, with their summaries and without XML (deleted ones
   * too; those that do not exist are left out): the review queue's plots beyond the listed
   * differences, in one read.
   */
  getRecordSummaries(projectId: string, keys: readonly { recordKey: string; operator: string }[]): Promise<RecordRow[]>;
  /**
   * The stored XML of some records by key and operator (deleted ones too; those that do not
   * exist are left out), in one read: the Collect Earth backup (Task 17) reads its records a
   * page at a time, so 100,000 records' XML is never held at once.
   */
  getRecordXml(projectId: string, keys: readonly { recordKey: string; operator: string }[]): Promise<RecordXml[]>;
  /** The records (not deleted) the server has no XML for: the Collect Earth backup cannot carry them. */
  listRecordKeysWithoutXml(projectId: string): Promise<{ recordKey: string; operator: string }[]>;
  /**
   * The keys of one person's records (`operator`, their username) that are not deleted and have their XML, with when each
   * was last saved, in key order:
   * what GET my-records answers, asked by each Collect Earth every few minutes (only those rows are read).
   */
  listOperatorRecordKeys(projectId: string, operator: string): Promise<{ recordKey: string; modifiedOn: number }[]>;
  /**
   * The keys of the records of one person that are deleted (their tombstones), with when each was: GET my-records
   * gives them, so the person's other computer takes the plots away too.
   */
  listOperatorDeletedKeys(projectId: string, operator: string): Promise<{ recordKey: string; deletedOn: number }[]>;
  /**
   * Every record (any operator) whose key is one of `recordKeys`, with its summary and without
   * XML, deleted ones too: one plot's records for the plot page (rounds.recordKeysOfUnit), in
   * one read of the primary key. With `operator`, only that person's (filtered in the query).
   */
  listRecordsByKeys(projectId: string, recordKeys: readonly string[], operator?: string): Promise<RecordRow[]>;

  /**
   * Which records there are, whether each is submitted and when it was first submitted
   * (deleted ones left out; no answers): for the Progress tab.
   */
  listRecordStates(projectId: string): Promise<RecordState[]>;

  /** Every name on a record of the project, deleted and training records included (each once). */
  listRecordOperators(projectId: string): Promise<string[]>;

  // --- Quality review (decisions, notes, margins) ---

  /**
   * Changes whenever the records or the divided files' holdings change: with the round
   * info, the CEP, the plot files and the settings, the version of the quality figures'
   * inputs (their cache key). Cheap: no records are loaded.
   */
  qualityVersion(projectId: string): Promise<string>;
  /**
   * How another thread can read this store's records itself (a quality figures worker):
   * the database URL, or null when only this thread holds them (the memory store).
   */
  recordsSource(): { databaseUrl: string } | null;
  /** The settings, `{ margins: {} }` when none were saved. */
  getQualitySettings(projectId: string): Promise<QualitySettings>;
  setQualitySettings(projectId: string, settings: QualitySettings): Promise<void>;
  /** Replaces the settings given (margins as a whole, fastSeconds) and keeps the others, in one write; gives them all as stored. */
  patchQualitySettings(projectId: string, patch: Partial<QualitySettings>): Promise<QualitySettings>;
  /** The project's AI assistant switch (off by default; false for an unknown project). */
  isAiEnabled(projectId: string): Promise<boolean>;
  setAiEnabled(projectId: string, enabled: boolean): Promise<void>;
  listQualityDecisions(projectId: string): Promise<QualityDecision[]>;
  /** Sets (or replaces) the decision on a plot unit. `userId` null for a project token. */
  setQualityDecision(
    projectId: string,
    plot: string,
    decision: DecisionKind,
    comment: string | null,
    userId: string | null,
    seen?: { operator: string; hash: number; full?: number }[] | null,
  ): Promise<QualityDecision>;
  /**
   * Decides several plots at once (the bulk decisions), in one transaction: each plot only
   * when it has no decision yet (one made meanwhile is kept). Gives the plots decided.
   * `replace`: a plot's decision is replaced too (one decision for plots picked in the list, decisions:apply).
   */
  addQualityDecisions(
    projectId: string,
    decisions: readonly { plot: string; decision: DecisionKind; seen: { operator: string; hash: number; full?: number }[] | null }[],
    comment: string | null,
    userId: string | null,
    batch: string,
    options?: { replace?: boolean },
  ): Promise<string[]>;
  /** False when the plot had no decision. */
  deleteQualityDecision(projectId: string, plot: string): Promise<boolean>;
  /**
   * The plots to correct and their corrections, by plot (docs/plans/2026-11-20-review-at-scale.md, B2); `withRecords`:
   * the corrected records' XML and summary (true), or their summary only ('summary')
   */
  listCorrections(projectId: string, options?: { withRecords?: boolean | 'summary' }): Promise<QualityCorrection[]>;
  /**
   * Assigns plots to people to correct (userId null: to nobody), in one transaction; a plot's correction already made is
   * kept. `by`: who assigned them (null for a project token).
   */
  assignCorrections(projectId: string, assignments: readonly { plot: string; userId: string | null }[], by: string | null, at: number): Promise<void>;
  /**
   * Keeps a plot's correction, made by `userId`: only when the plot is assigned to them ('not_assigned' otherwise). A
   * correction made before is replaced (the person corrected it again).
   */
  saveCorrection(
    projectId: string,
    plot: string,
    userId: string,
    correction: { recordKey: string; xml: string; summary: Record<string, string>; baseOperator: string | null; at: number },
  ): Promise<'saved' | 'not_assigned'>;
  listGuidanceNotes(projectId: string): Promise<GuidanceNote[]>;
  createGuidanceNote(projectId: string, note: GuidanceNoteInput, userId: string | null): Promise<GuidanceNote>;
  /** Null when the project has no note with that id. */
  updateGuidanceNote(projectId: string, id: string, note: GuidanceNoteInput, userId: string | null): Promise<GuidanceNote | null>;
  /** False when the project has no note with that id. */
  deleteGuidanceNote(projectId: string, id: string): Promise<boolean>;

  // --- The AI assistant's runs (ai_runs) ---

  /**
   * Starts a run if the limits allow it, atomically per project (two requests at once
   * cannot both pass): rows still running that started before `window.staleBefore` are
   * failed as `interrupted` first, then the limits are checked in AiRunWindow's order
   * (aiLimitReached), then the run is stored as running with `startedAt = window.now`.
   */
  startAiRun(projectId: string, start: AiRunStart, window: AiRunWindow): Promise<AiRunStartResult>;
  /** Stores a running run's progress (tokens, tool calls); nothing when it is no longer running. */
  updateAiRun(projectId: string, runId: string, progress: AiRunProgress): Promise<void>;
  /** Ends a running run; false (and nothing changed) when it is no longer running. */
  finishAiRun(projectId: string, runId: string, end: AiRunEnd): Promise<boolean>;
  /**
   * Fails the runs still running that started before `before` (crashed or cut off) with
   * `code` and `message`, of one project. How many.
   */
  failStaleAiRuns(projectId: string, before: number, code: string, message: string, now: number): Promise<number>;
  /**
   * The project's runs, newest first, at most `limit`; `exceptViews`: without the analysis page's view proposals and the
   * survey designer's help and reviews (the AI tab); `kind`: of that kind only.
   */
  listAiRuns(projectId: string, limit: number, options?: { exceptViews?: boolean; kind?: AiRunSummary['kind'] }): Promise<AiRunSummary[]>;
  /** Null when the project has no run with that id. */
  getAiRun(projectId: string, runId: string): Promise<AiRunRow | null>;
  /** Every project's AI use for runs started at or after `from`, by project id only; projects without runs are left out. */
  aiUsageSince(from: number): Promise<AiUsage[]>;

  // --- Activity data (record_events, member_activity, audit_log) ---

  /**
   * Stores an upload of the record (projectId, recordKey, operator) and its event in one
   * transaction. Uploads of the same record are serialised: `apply` gets the row stored
   * before (read under a lock) and whether the record was ever submitted (an event
   * `submitted` or `resubmitted`), and gives the row to store with its event (null for
   * none), or null to store nothing (stale). True when stored.
   */
  putRecordWithEvent(
    projectId: string,
    recordKey: string,
    operator: string,
    apply: (existing: RecordRow | null, submittedBefore: boolean) => { row: RecordRow; event: RecordEventInput | null } | null,
  ): Promise<boolean>;
  /**
   * putRecordWithEvent for a batch of uploads at once, in one transaction (records:batch): each item gets the row
   * stored before it, including one stored by an earlier item of the batch for the same record, and whether that
   * record was ever submitted, and gives its row and event as there. Whether each item was stored, in order.
   */
  putRecordsWithEvents(projectId: string, items: RecordUpload[]): Promise<boolean[]>;
  /** Logs one record event by itself (putRecordWithEvent is the intake's way). */
  appendRecordEvent(event: RecordEventInput): Promise<void>;
  /**
   * The project's record events in the query's window, newest first (modifiedOn, then
   * id). Throws InvalidCursorError for a `before` that is no cursor (checkCursor).
   */
  listRecordEvents(projectId: string, query: RecordEventQuery): Promise<RecordEvent[]>;
  /**
   * The record events with modifiedOn in [from, to), counted by person, change and quarter of an
   * hour (the daily activity download: the days are worked out in the viewer's zone from these).
   */
  recordEventCounts(projectId: string, query: { from: number; to: number }): Promise<RecordEventCount[]>;
  /**
   * Adds to a member's activity (MemberActivityPatch), creating the row on first use.
   * Nothing for a user who is not a member of the project (removed meanwhile).
   */
  touchMemberActivity(projectId: string, userId: string, patch: MemberActivityPatch): Promise<void>;
  /** The activity of the project's members who have any, by user id. */
  listMemberActivity(projectId: string): Promise<MemberActivity[]>;
  /**
   * Per operator, the median of receivedAt − modifiedOn over their record events
   * received at or after `since` (deletions left out): how long saved work waits before
   * it reaches the server.
   */
  unsentDelays(projectId: string, since: number): Promise<{ operator: string; medianMs: number; uploads: number }[]>;
  /** The progress settings; DEFAULT_PROGRESS_SETTINGS when none were saved. */
  getProgressSettings(projectId: string): Promise<ProgressSettings>;
  setProgressSettings(projectId: string, settings: ProgressSettings): Promise<void>;
  /** The analysis views shared with the team, in name order; none when none were saved. */
  getAnalysisViews(projectId: string): Promise<SharedAnalysisView[]>;
  /** Replaces the shared analysis views. */
  setAnalysisViews(projectId: string, views: SharedAnalysisView[]): Promise<void>;
  /**
   * The reports saved in the project (Data > Reports). `change` is given them as they are now, with no other change
   * between the reading and the writing, and answers what they become, or null to leave them; the reports after it.
   */
  getAnalysisReports(projectId: string): Promise<AnalysisReport[]>;
  changeAnalysisReports(projectId: string, change: (reports: AnalysisReport[]) => AnalysisReport[] | null): Promise<AnalysisReport[]>;
  /** The uncertainty analysis's setup (src/uncertainty.ts); null when none was saved. */
  getUncertaintySettings(projectId: string): Promise<UncertaintySettings | null>;
  setUncertaintySettings(projectId: string, settings: UncertaintySettings): Promise<void>;
  /** The strata and their areas, or one total area (src/areas.ts); null: the project file's areas file is read. */
  getAreaSettings(projectId: string): Promise<AreaSettings | null>;
  setAreaSettings(projectId: string, settings: AreaSettings | null): Promise<void>;
  /** The copy of a CEO project's shapes (src/ceo/shapes.ts); null when there is none. */
  getCeoShapes(projectId: string): Promise<CeoShapesJob | null>;
  setCeoShapes(projectId: string, job: CeoShapesJob): Promise<void>;
  /** Logs a coordinator action at the current time. */
  appendAudit(projectId: string, entry: AuditInput): Promise<void>;
  /** The project's audit log, newest first (at, then id). Throws InvalidCursorError as listRecordEvents. */
  listAudit(projectId: string, query: AuditQuery): Promise<AuditEntry[]>;

  // --- The bell: which "needs attention" items each coordinator has read (attention_reads) ---

  /** The keys of the items the member has read (an item's key changes with its content). */
  listAttentionReads(projectId: string, userId: string): Promise<string[]>;
  /** Replaces the member's read keys with these (nothing for someone not a member). */
  setAttentionReads(projectId: string, userId: string, keys: readonly string[]): Promise<void>;

  close(): Promise<void>;
}

/** A page cursor that is not one: its id is not a whole number, or its time not a number. */
export class InvalidCursorError extends Error {
  constructor() {
    super('invalid cursor');
    this.name = 'InvalidCursorError';
  }
}

/** The earliest time Postgres's timestamptz holds (4714-11-24 BC), in ms since 1970. */
export const MIN_STORED_TIME = -210_866_803_200_000;
/** The latest time a JS Date holds (Postgres holds later ones). */
export const MAX_STORED_TIME = 8.64e15;

/** Whether a time (ms) is one both a JS Date and Postgres's timestamptz hold. */
export function isStoredTime(ms: unknown): ms is number {
  return typeof ms === 'number' && Number.isFinite(ms) && ms >= MIN_STORED_TIME && ms <= MAX_STORED_TIME && !Number.isNaN(new Date(ms).getTime());
}

/**
 * Both stores check a cursor the same way before using it (ids are BIGSERIAL), and its time
 * and a window's bounds against what timestamptz holds (Postgres would refuse it with a 500).
 */
export function checkCursor(cursor: EventCursor | undefined, window: { from?: number; to?: number } = {}): void {
  if (cursor !== undefined && (!/^\d{1,18}$/.test(cursor.id) || !isStoredTime(cursor.at))) {
    throw new InvalidCursorError();
  }
  for (const t of [window.from, window.to]) {
    if (t !== undefined && !isStoredTime(t)) throw new InvalidCursorError();
  }
}

/** What goes with a project file replaced (replaceCep), in the same transaction: the survey before kept, or the versions dropped */
export interface CepReplaced {
  version?: SurveyVersionInput;
  dropVersions?: boolean;
}
