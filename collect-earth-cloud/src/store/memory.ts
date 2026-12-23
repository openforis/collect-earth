import type { UploadInfo } from '../uploads.js';
import type { SurveyGuide } from '../surveyGuide.js';
import { renameOperatorInSummary, renameOperatorInXml } from '../anonymize.js';
import { randomUUID } from 'node:crypto';
import { generateShareToken, generateToken, hashToken, SESSION_IDLE_MS, SESSION_TOUCH_MS } from '../auth.js';
import { legacyRoundInfo } from '../cep.js';
import { checksumOf, plotCountOf } from '../csv.js';
import { fileKeyCount, unitOfRecord } from '../rounds.js';
import { addedSinceRead } from '../division.js';
import {
  AI_INTERRUPTED,
  aiLimitReached,
  personOverMonth,
  DEFAULT_PROGRESS_SETTINGS,
  DEFAULT_SETTINGS,
  totalStorageBytes,
  type AiRunEnd,
  type AiRunProgress,
  type AiRunRow,
  type AiRunStart,
  type AiRunStartResult,
  type AiRunSummary,
  type AiRunWindow,
  type AiUsage,
  type Assignment,
  type AssignmentDetail,
  type AuditEntry,
  type AuditInput,
  type AuditQuery,
  type CepInfo,
  type EventCursor,
  type CsvFile,
  type DatabaseHealth,
  type DecisionKind,
  type DigestKind,
  type DigestState,
  type AdminProject,
  type StoredOwnerAlert,
  type ClientUse,
  type ServerActivityEntry,
  type ServerActivityInput,
  type ServerActivityQuery,
  type StoppedDigest,
  serverActionKind,
  type DueDigest,
  type AccountMail,
  type MailLanguage,
  type GuidanceNote,
  type GuidanceNoteInput,
  type Invite,
  type InviteSummary,
  type Member,
  type MemberActivity,
  type MemberActivityPatch,
  type Membership,
  type MyOffer,
  type OfferRow,
  type PlatformStats,
  type PlotAssignment,
  type ProgressSettings,
  type AnalysisReport,
  type SharedAnalysisView,
  type TwoFactorState,
  type PublicQuality,
  type ProjectRow,
  type ProjectStatus,
  type ProjectStorage,
  type QualityCorrection,
  type QualityDecision,
  type QualitySettings,
  type RecordEvent,
  type RecordEventCount,
  type RecordEventInput,
  type RecordEventQuery,
  type RecordRow,
  type RecordState,
  type RecordXml,
  type ReferenceChange,
  type ReferenceChangeResult,
  type ReferencePlot,
  type PeriodAnswer,
  type ReferenceAnswer,
  type RepeatSettings,
  type RoundInfo,
  type Role,
  type SampledCopy,
  type SamplingDraw,
  type SamplingRule,
  type SamplingState,
  type ServerSettings,
  type ShareLink,
  type StoredDistribution,
  type User,
  type UserSummary,
  TrainingAttempt,
  TrainingGolden,
  TrainingSet,
  QueuedJoin,
  type SurveyVersion,
  type SurveyVersionInput,
  SURVEY_VERSIONS_KEPT,
} from '../types.js';
import type { OwnerAlertKind } from '../wire/serverAdmin.js';
import type { InvitePlots } from '../wire/account.js';
import {
  checkCursor,
  type CreateInviteInput,
  type CreateProjectResult,
  type Store,
  type TokenMembership,
  type TrainingFinish,
  type TrainingSetChange,
  type TrainingSetInput,
  type UserPlots,
  type RecordUpload,
  type CepReplaced,
  type SyncIntake,
} from './store.js';
import type { UncertaintySettings } from '../uncertainty.js';
import type { AreaSettings } from '../areas.js';
import type { CeoShapesJob } from '../ceo/shapes.js';

/** The UTC month of a time, YYYY-MM (the AI token ledger's key). */
const monthOf = (ms: number): string => new Date(ms).toISOString().slice(0, 7);
const DAY_MS = 86_400_000;

interface CsvFileEntry extends CsvFile {
  data: Buffer;
  distribution: StoredDistribution | null;
}

interface ProjectEntry {
  project: ProjectRow;
  /** projects.created_at */
  createdAt: number;
  records: Map<string, RecordRow>; // key = recordKey + ' ' + operator
  /** The survey revision each record was last stored with, same key */
  recordSurveyRevisions: Map<string, string>;
  cep: Buffer | null;
  cepUpdatedAt: number | null;
  /** The upload, when the server serves a changed copy of it. */
  cepOriginal: Buffer | null;
  roundInfo: RoundInfo | null;
  /** The survey designer's kept versions, newest first */
  surveyVersions: Array<SurveyVersion & { survey: Buffer; original: Buffer | null }>;
  csvFiles: Map<string, CsvFileEntry>; // key = csvFileId
  assignments: Set<string>; // `${userId} ${csvFileId}`
  plotAssignments: Map<string, PlotAssignment[]>; // key = csvFileId (divided files)
  /** Bumped on every stored record / every change of the holdings (qualityVersion). */
  recordsGeneration: number;
  holdingsGeneration: number;
  qualitySettings: QualitySettings | null;
  progressSettings: ProgressSettings | null;
  analysisViews: SharedAnalysisView[];
  analysisReports: AnalysisReport[];
  uncertaintySettings: UncertaintySettings | null;
  areaSettings: AreaSettings | null;
  ceoShapes: CeoShapesJob | null;
  /** The progress link's quality figure (projects.public_quality). */
  publicQuality: PublicQuality | null;
  aiEnabled: boolean;
  /** Oldest first; `startedBy` holds the user id (the username is read when listed). */
  aiRuns: AiRunRow[];
  decisions: Map<string, StoredDecision>; // key = plot
  corrections: Map<string, StoredCorrection>; // key = plot
  notes: Map<string, StoredNote>; // key = id
  /** Oldest first (by id). */
  recordEvents: RecordEvent[];
  memberActivity: Map<string, MemberActivity>; // key = userId
  /** Oldest first (by id); `actorUserId` is set to null when the actor leaves (removeMember, deleteUser). */
  audit: Omit<AuditEntry, 'actor'>[];
  /** userId -> the keys of the bell's items they have read. */
  attentionReads: Map<string, Set<string>>;
  /** The check sampling (sampling_rules); null until a rule is saved. */
  sampling: (SamplingState & { active: boolean; lastMarkedAt: number | null }) | null;
  /** Reference plots (reference_plots), key = `${csvFileId} ${plotKey}`. */
  references: Map<string, StoredReference>;
  /** Reference answers uploaded, by plot unit. */
  referenceAnswers: Map<string, ReferenceAnswer>;
  /** A repeat survey's earlier answers, by label then plot (migration 037) */
  periodAnswers: Map<string, Map<string, PeriodAnswer>>;
  repeatSettings: RepeatSettings | null;
}

interface StoredReference {
  csvFileId: string;
  plotKey: string;
  assessorUserId: string;
  addedAt: number;
  addedBy: string | null;
}

interface StoredCorrection {
  assignedTo: string | null; // user id
  assignedBy: string | null; // user id
  assignedAt: number;
  correctedBy: string | null; // user id
  correctedAt: number | null;
  baseOperator: string | null;
  recordKey: string | null;
  xml: string | null;
  summary: Record<string, string> | null;
}

interface StoredDecision {
  decision: DecisionKind;
  comment: string | null;
  decidedBy: string | null; // user id
  decidedAt: number;
  seen: { operator: string; hash: number; full?: number }[] | null;
  batch: string | null;
}

interface StoredNote extends GuidanceNoteInput {
  id: string;
  updatedBy: string | null; // user id
  updatedAt: number;
}

interface InviteEntry {
  id: string;
  projectId: string;
  role: Role;
  maxUses: number;
  usedCount: number;
  expiresAt: number | null;
  createdAt: number;
  revokedAt: number | null;
  plots: InvitePlots | null;
  forUserId: string | null;
}

interface ShareLinkEntry {
  id: string;
  projectId: string;
  label: string;
  createdBy: string | null;
  createdAt: number;
  revokedAt: number | null;
  lastUsedAt: number | null;
}

interface ResetEntry {
  userId: string;
  expiresAt: number;
  usedAt: number | null;
}

/**
 * Non-persistent Store used for local development and the test suite. It holds
 * the exact same tenant semantics as the Postgres store so the isolation tests
 * exercise the real authorization path.
 */
export class InMemoryStore implements Store {
  private readonly projects = new Map<string, ProjectEntry>();
  private readonly tokens = new Map<string, TokenMembership>(); // key = project token hash

  private readonly users = new Map<string, User>(); // key = userId
  private readonly usersByName = new Map<string, string>(); // username -> userId
  /** Usernames of deleted accounts with records in one of their projects: never given out again (records keep the name). */
  private readonly retiredUsernames = new Set<string>();
  private readonly sessions = new Map<string, string>(); // session token hash -> userId
  /** When each session was made (active accounts on the server owner's panel). */
  private readonly sessionCreatedAt = new Map<string, number>(); // session token hash -> epoch ms
  private readonly sessionLastUsedAt = new Map<string, number>(); // session token hash -> epoch ms (SESSION_TOUCH_MS)
  /** `${userId} YYYY-MM` -> AI tokens spent that month (UTC), deleted projects included (migration 034) */
  private readonly aiTokenLedger = new Map<string, number>();
  /** When each account was made (sign-ups per week) and who disabled it. */
  private readonly userCreatedAt = new Map<string, number>();
  /** When each account last signed in or used a session (users.last_active_at, migration 040). */
  private readonly userLastActiveAt = new Map<string, number>();
  private readonly userDisabledBy = new Map<string, string>();
  private readonly memberships = new Map<string, Role>(); // `${projectId} ${userId}` -> role
  private readonly joinedAt = new Map<string, number>(); // the same key -> when they joined (ms)
  /** `${projectId} ${userId}` -> left out of the results (Member.excluded). */
  private readonly excludedMembers = new Map<string, { at: number; reason: string | null }>();
  private readonly invites = new Map<string, InviteEntry>(); // invite token hash -> entry
  /** People added by a coordinator who have not accepted (project_offers, migration 055): offer id -> offer. */
  private readonly offers = new Map<string, { id: string; projectId: string; userId: string; role: Role; offeredBy: string | null; createdAt: number }>();
  private readonly resets = new Map<string, ResetEntry>(); // reset token hash -> entry
  private readonly guides = new Map<string, { kind: 'file' | 'link'; url: string; filename: string; data: Buffer | null; token: string; updatedAt: number }>(); // project id -> its survey guide
  private readonly uploads = new Map<string, { userId: string; bytes: number; partBytes: number; name: string; createdAt: number; parts: Map<number, Buffer> }>(); // upload id -> a file in parts
  /** Progress links (share_links): token hash -> link. */
  private readonly shareLinks = new Map<string, ShareLinkEntry>();
  /** Email digests (Task 19): userId -> confirmation and the mails' language and zone. */
  private readonly accountMail = new Map<string, { emailConfirmedAt: number | null; language: MailLanguage | null; timeZone: string | null; joinMail: boolean }>();
  /** `${userId} ${kind}` -> the subscription (digest_subscriptions). */
  private readonly digests = new Map<string, { userId: string } & DigestState>();
  /** userId -> when confirmation mails were sent (email_confirmation_sends), the last day's. */
  private readonly confirmationSends = new Map<string, number[]>();
  /** The owner alerts (owner_alerts, migration 042), oldest first. */
  private readonly ownerAlerts: (Omit<StoredOwnerAlert, 'seenBy'> & { seenByUserId: string | null })[] = [];
  /** users.failed_logins and users.locked_until (migration 042). */
  private readonly loginFailures = new Map<string, { count: number; lockedUntil: number | null }>();
  /** The server activity log (server_activity, migration 041), oldest first. */
  private readonly serverActivity: ServerActivityEntry[] = [];
  private settings: ServerSettings = { ...DEFAULT_SETTINGS };
  /** Ids of record events and audit entries: increasing, as Postgres's BIGSERIAL. */
  private nextEventId = 1;

  /** Training sets by project (025_training): the set with its data, golden answers by plot, attempts. */
  private readonly training = new Map<
    string,
    {
      sets: Map<string, { set: TrainingSet; data: Buffer; golden: Map<string, TrainingGolden>; attempts: TrainingAttempt[]; results: unknown | null }>;
      records: Map<string, RecordRow>;
      /** Plot ids of deleted sets (listRetiredTrainingPlots) */
      retired: Set<string>;
    }
  >();

  private trainingOf(projectId: string) {
    this.requireProject(projectId);
    let t = this.training.get(projectId);
    if (!t) {
      t = { sets: new Map(), records: new Map(), retired: new Set() };
      this.training.set(projectId, t);
    }
    return t;
  }

  /** A set as read: a set given to everyone has every member who is not disabled and is no coordinator, or is one chosen by name, by user id. */
  private copySet(set: TrainingSet): TrainingSet {
    let memberIds = [...set.memberIds];
    if (set.everyone) {
      memberIds = [];
      for (const [key, role] of this.memberships) {
        const [projectId, userId] = key.split(' ');
        if (projectId === set.projectId && (role !== 'admin' || set.memberIds.includes(userId)) && !this.users.get(userId)?.disabledAt) memberIds.push(userId);
      }
      memberIds.sort();
    }
    return { ...set, plotKeys: [...set.plotKeys], memberIds };
  }

  async listTrainingSets(projectId: string): Promise<TrainingSet[]> {
    return [...(this.training.get(projectId)?.sets.values() ?? [])].map((e) => this.copySet(e.set));
  }

  async getTrainingSet(projectId: string, setId: string): Promise<(TrainingSet & { data: Buffer }) | null> {
    const e = this.training.get(projectId)?.sets.get(setId);
    return e ? { ...this.copySet(e.set), data: Buffer.from(e.data) } : null;
  }

  async createTrainingSet(projectId: string, input: TrainingSetInput): Promise<TrainingSet> {
    const t = this.trainingOf(projectId);
    const set: TrainingSet = {
      id: randomUUID(),
      projectId,
      kind: input.kind,
      name: input.name,
      filename: input.filename,
      checksum: checksumOf(input.data),
      plotCount: input.plotKeys.length,
      plotKeys: [...input.plotKeys],
      passMark: input.passMark,
      createdAt: input.at,
      createdBy: input.createdBy,
      updatedAt: input.at,
      memberIds: input.everyone ? [] : [...new Set(input.memberIds)],
      everyone: input.everyone === true,
      finishedAt: null,
      finishedBy: null,
    };
    t.sets.set(set.id, {
      set,
      data: Buffer.from(input.data),
      golden: new Map(),
      attempts: set.memberIds.map((userId) => ({ userId, number: 1, startedAt: input.at, results: null })),
      results: null,
    });
    for (const plot of set.plotKeys) t.retired.delete(plot);
    return this.copySet(set);
  }

  async updateTrainingSet(projectId: string, setId: string, change: TrainingSetChange): Promise<TrainingSet | null> {
    const e = this.training.get(projectId)?.sets.get(setId);
    if (!e) return null;
    if (change.name !== undefined) e.set.name = change.name;
    if (change.kind !== undefined) e.set.kind = change.kind;
    if (change.passMark !== undefined) e.set.passMark = change.passMark;
    if (change.everyone !== undefined) e.set.everyone = change.everyone;
    e.set.updatedAt = Date.now();
    return this.copySet(e.set);
  }

  async deleteTrainingSet(projectId: string, setId: string): Promise<boolean> {
    const t = this.training.get(projectId);
    const e = t?.sets.get(setId);
    if (!t || !e) return false;
    t.sets.delete(setId);
    for (const plot of e.set.plotKeys) t.retired.add(plot);
    await this.deleteTrainingRecordsOf(projectId, e.set.plotKeys);
    return true;
  }

  private async deleteTrainingRecordsOf(projectId: string, plotKeys: readonly string[]): Promise<void> {
    const t = this.training.get(projectId);
    if (!t) return;
    const units = new Set(plotKeys);
    const info = await this.getRoundInfo(projectId);
    for (const [id, r] of t.records) {
      if (unitOfRecord(r.recordKey, units, info) !== null) t.records.delete(id);
    }
  }

  async finishTrainingSet(projectId: string, setId: string, finish: TrainingFinish): Promise<boolean> {
    const e = this.training.get(projectId)?.sets.get(setId);
    if (!e || e.set.finishedAt !== null) return false;
    for (const { userId, results } of finish.closing) {
      const open = e.attempts.find((a) => a.userId === userId && a.results === null);
      if (open) open.results = results ?? {};
      else if (!e.attempts.some((a) => a.userId === userId)) e.attempts.push({ userId, number: 1, startedAt: finish.at, results: results ?? {} });
    }
    e.results = finish.results;
    e.set.finishedAt = finish.at;
    e.set.finishedBy = finish.by;
    e.set.updatedAt = finish.at;
    await this.deleteTrainingRecordsOf(projectId, e.set.plotKeys);
    return true;
  }

  async getTrainingResults(projectId: string, setId: string): Promise<unknown | null> {
    return this.training.get(projectId)?.sets.get(setId)?.results ?? null;
  }

  async syncIntake(projectId: string): Promise<SyncIntake> {
    const open: string[] = [];
    const closed = await this.listRetiredTrainingPlots(projectId);
    for (const set of await this.listTrainingSets(projectId)) (set.finishedAt === null ? open : closed).push(...set.plotKeys);
    const status = await this.getProjectStatus(projectId);
    return { status, open, closed, roundInfo: open.length + closed.length > 0 ? await this.getRoundInfo(projectId) : null };
  }

  async listRetiredTrainingPlots(projectId: string): Promise<string[]> {
    return [...(this.training.get(projectId)?.retired ?? [])];
  }

  async setTrainingMembers(projectId: string, setId: string, userIds: readonly string[], at: number): Promise<void> {
    const e = this.training.get(projectId)?.sets.get(setId);
    if (!e) return;
    e.set.memberIds = [...new Set(userIds)];
    for (const userId of e.set.memberIds) {
      if (!e.attempts.some((a) => a.userId === userId)) e.attempts.push({ userId, number: 1, startedAt: at, results: null });
    }
  }

  async listTrainingGolden(projectId: string, setId: string): Promise<TrainingGolden[]> {
    const e = this.training.get(projectId)?.sets.get(setId);
    return e ? [...e.golden.values()].map((g) => ({ ...g, answers: { ...g.answers } })) : [];
  }

  async putTrainingGolden(projectId: string, setId: string, rows: readonly TrainingGolden[]): Promise<void> {
    const e = this.training.get(projectId)?.sets.get(setId);
    if (!e) return;
    for (const row of rows) {
      if (Object.keys(row.answers).length === 0 && !row.note) e.golden.delete(row.plotKey);
      else e.golden.set(row.plotKey, { ...row, answers: { ...row.answers } });
    }
  }

  async listTrainingAttempts(projectId: string, setId: string): Promise<TrainingAttempt[]> {
    const e = this.training.get(projectId)?.sets.get(setId);
    return e ? e.attempts.map((a) => ({ ...a })) : [];
  }

  async startTrainingAttempts(projectId: string, setId: string, closing: readonly { userId: string; results: unknown }[], at: number): Promise<void> {
    const e = this.training.get(projectId)?.sets.get(setId);
    if (!e) return;
    for (const { userId, results } of closing) {
      const mine = e.attempts.filter((a) => a.userId === userId);
      const open = mine.find((a) => a.results === null);
      if (open) open.results = results ?? {};
      e.attempts.push({ userId, number: mine.reduce((n, a) => Math.max(n, a.number), 0) + 1, startedAt: at, results: null });
    }
  }

  async putTrainingRecords(projectId: string, items: readonly { recordKey: string; operator: string; apply: (existing: RecordRow | null) => RecordRow | null }[]): Promise<boolean[]> {
    const t = this.trainingOf(projectId);
    return items.map(({ recordKey, operator, apply }) => {
      const existing = t.records.get(InMemoryStore.recordId(recordKey, operator)) ?? null;
      const row = apply(existing ? { ...existing } : null);
      if (row === null) return false;
      t.records.set(InMemoryStore.recordId(row.recordKey, row.operator), { ...row, projectId });
      return true;
    });
  }

  async anonymizeOperator(projectId: string, from: string, to: string, userId: string | null = null): Promise<number> {
    const entry = this.requireProject(projectId);
    const training = this.training.get(projectId);
    // A record under the new name would be overwritten (Postgres refuses it by its unique key): nothing changes then
    const clashes = (rows: Map<string, RecordRow>) => [...rows.values()].some((r) => r.operator === from && rows.has(InMemoryStore.recordId(r.recordKey, to)));
    if (clashes(entry.records) || (training && clashes(training.records))) throw new Error(`Operator ${to} already has records in project ${projectId}`);
    let renamed = 0;
    const renameRows = (rows: Map<string, RecordRow>) => {
      for (const [id, r] of [...rows]) {
        if (r.operator !== from) continue;
        rows.delete(id);
        rows.set(InMemoryStore.recordId(r.recordKey, to), { ...r, operator: to, xml: renameOperatorInXml(r.xml, from, to), summary: renameOperatorInSummary(r.summary, from, to) });
        if (rows === entry.records) {
          renamed++;
          InMemoryStore.moveRevision(entry, r.recordKey, from, to);
        }
      }
    };
    renameRows(entry.records);
    if (training) renameRows(training.records);
    entry.recordEvents = entry.recordEvents.map((e) => (e.operator === from ? { ...e, operator: to, summary: renameOperatorInSummary(e.summary, from, to) } : e));
    for (const byPlot of entry.periodAnswers.values()) {
      for (const [plot, a] of byPlot) if (a.operator === from) byPlot.set(plot, { ...a, operator: to, answers: renameOperatorInSummary(a.answers, from, to) });
    }
    for (const d of entry.decisions.values()) {
      if (d.seen) d.seen = d.seen.map((s) => (s.operator === from ? { ...s, operator: to } : s));
    }
    for (const c of entry.corrections.values()) if (c.baseOperator === from) c.baseOperator = to;
    if (userId) {
      for (const a of entry.audit) {
        if (a.details && a.details.userId === userId) {
          const { userId: _gone, ...rest } = a.details;
          a.details = rest;
        }
      }
    }
    entry.recordsGeneration++;
    return renamed;
  }

  async giveOperatorRecords(projectId: string, from: string, to: string): Promise<{ moved: number; kept: number }> {
    const entry = this.requireProject(projectId);
    if (from === to) return { moved: 0, kept: 0 };
    const give = (rows: Map<string, RecordRow>) => {
      const keys = new Set<string>();
      let kept = 0;
      for (const [id, r] of [...rows]) {
        if (r.operator !== from) continue;
        if (rows.has(InMemoryStore.recordId(r.recordKey, to))) {
          kept++;
          continue;
        }
        rows.delete(id);
        rows.set(InMemoryStore.recordId(r.recordKey, to), { ...r, operator: to, xml: renameOperatorInXml(r.xml, from, to), summary: renameOperatorInSummary(r.summary, from, to) });
        if (rows === entry.records) InMemoryStore.moveRevision(entry, r.recordKey, from, to);
        keys.add(r.recordKey);
      }
      return { keys, kept };
    };
    const { keys, kept } = give(entry.records);
    const training = this.training.get(projectId);
    if (training) give(training.records);
    entry.recordEvents = entry.recordEvents.map((e) =>
      e.operator === from && keys.has(e.recordKey) ? { ...e, operator: to, summary: renameOperatorInSummary(e.summary, from, to) } : e,
    );
    // A review's "seen" names whose plot it saw: the name follows, where the account was not seen there already
    for (const d of entry.decisions.values()) {
      if (d.seen && !d.seen.some((s) => s.operator === to)) d.seen = d.seen.map((s) => (s.operator === from ? { ...s, operator: to } : s));
    }
    // The answer a correction started from goes by the account's name too, where that answer moved
    for (const c of entry.corrections.values()) if (c.baseOperator === from && c.recordKey !== null && keys.has(c.recordKey)) c.baseOperator = to;
    entry.recordsGeneration++;
    return { moved: keys.size, kept };
  }

  async listTrainingRecords(projectId: string): Promise<RecordRow[]> {
    return [...(this.training.get(projectId)?.records.values() ?? [])].map((r) => ({ ...r, xml: null, summary: { ...r.summary } }));
  }

  private static recordId(recordKey: string, operator: string): string {
    return `${recordKey} ${operator}`;
  }

  /** A record's survey revision follows it to its new operator (one there already stays). */
  private static moveRevision(entry: ProjectEntry, recordKey: string, from: string, to: string): void {
    const revisions = entry.recordSurveyRevisions;
    const rev = revisions.get(InMemoryStore.recordId(recordKey, from));
    if (rev === undefined || revisions.has(InMemoryStore.recordId(recordKey, to))) return;
    revisions.delete(InMemoryStore.recordId(recordKey, from));
    revisions.set(InMemoryStore.recordId(recordKey, to), rev);
  }

  private static memberId(projectId: string, userId: string): string {
    return `${projectId} ${userId}`;
  }

  /** `projectId`: the local mode's stable id (src/local.ts); otherwise a new one. */
  async createProject(input: { name: string; projectId?: string; status?: ProjectStatus }): Promise<CreateProjectResult> {
    const projectId = input.projectId ?? randomUUID();
    if (this.projects.has(projectId)) {
      throw new Error(`Project ${projectId} already exists`);
    }
    const project: ProjectRow = {
      projectId,
      name: input.name,
      surveyUri: null,
      surveyName: null,
      idmlBase64: null,
      status: input.status ?? 'active',
    };
    this.projects.set(projectId, {
      project,
      createdAt: Date.now(),
      records: new Map(),
      recordSurveyRevisions: new Map(),
      cep: null,
      cepUpdatedAt: null,
      cepOriginal: null,
      surveyVersions: [],
      roundInfo: null,
      csvFiles: new Map(),
      assignments: new Set(),
      plotAssignments: new Map(),
      recordsGeneration: 0,
      holdingsGeneration: 0,
      qualitySettings: null,
      progressSettings: null,
      analysisViews: [],
      analysisReports: [],
      uncertaintySettings: null,
      areaSettings: null,
      ceoShapes: null,
      publicQuality: null,
      aiEnabled: false,
      aiRuns: [],
      decisions: new Map(),
      corrections: new Map(),
      notes: new Map(),
      recordEvents: [],
      memberActivity: new Map(),
      audit: [],
      attentionReads: new Map(),
      sampling: null,
      references: new Map(),
      referenceAnswers: new Map(),
      periodAnswers: new Map(),
      repeatSettings: null,
    });

    const adminToken = generateToken();
    const projectToken = generateToken();
    this.tokens.set(hashToken(adminToken), { projectId, role: 'admin' });
    this.tokens.set(hashToken(projectToken), { projectId, role: 'operator' });

    return { projectId, adminToken, projectToken };
  }

  async getProject(projectId: string): Promise<ProjectRow | null> {
    return this.projects.get(projectId)?.project ?? null;
  }

  async getProjectStatus(projectId: string): Promise<ProjectStatus | null> {
    return this.projects.get(projectId)?.project.status ?? null;
  }

  async setProjectStatus(projectId: string, status: ProjectStatus): Promise<void> {
    this.requireProject(projectId).project.status = status;
  }

  async renameProject(projectId: string, name: string): Promise<void> {
    this.requireProject(projectId).project.name = name;
  }

  async deleteProject(projectId: string): Promise<void> {
    this.projects.delete(projectId);
    this.training.delete(projectId);
    for (const [hash, t] of this.tokens) {
      if (t.projectId === projectId) {
        this.tokens.delete(hash);
      }
    }
    for (const key of this.memberships.keys()) {
      if (key.startsWith(`${projectId} `)) {
        this.memberships.delete(key);
      }
    }
    for (const [hash, invite] of this.invites) {
      if (invite.projectId === projectId) {
        this.invites.delete(hash);
      }
    }
    for (const [id, offer] of this.offers) {
      if (offer.projectId === projectId) this.offers.delete(id);
    }
    for (const [hash, link] of this.shareLinks) {
      if (link.projectId === projectId) {
        this.shareLinks.delete(hash);
      }
    }
    // as Postgres's ON DELETE CASCADE: the guide's public address stops answering
    this.guides.delete(projectId);
    for (const k of this.excludedMembers.keys()) if (k.startsWith(`${projectId} `)) this.excludedMembers.delete(k);
    for (const [k, q] of this.joinMailQueue) if (q.projectId === projectId) this.joinMailQueue.delete(k);
  }

  async getProjectStorage(projectId: string): Promise<ProjectStorage> {
    const entry = this.projects.get(projectId);
    const storage: ProjectStorage = { cepBytes: 0, csvBytesByFilename: {}, recordBytes: 0 };
    if (!entry) {
      return storage;
    }
    storage.cepBytes = (entry.cep?.length ?? 0) + (entry.cepOriginal?.length ?? 0);
    for (const f of entry.csvFiles.values()) {
      storage.csvBytesByFilename[f.filename] = f.data.length;
    }
    for (const r of entry.records.values()) {
      storage.recordBytes += Buffer.byteLength(r.xml ?? '', 'utf8') + Buffer.byteLength(JSON.stringify(r.summary), 'utf8');
    }
    const training = this.training.get(projectId);
    storage.guideBytes = this.guides.get(projectId)?.data?.length ?? 0;
    storage.trainingBytes = 0;
    for (const e of training?.sets.values() ?? []) storage.trainingBytes += e.data.length;
    for (const r of training?.records.values() ?? []) {
      storage.trainingBytes += Buffer.byteLength(r.xml ?? '', 'utf8') + Buffer.byteLength(JSON.stringify(r.summary), 'utf8');
    }
    return storage;
  }

  async resolveToken(token: string): Promise<TokenMembership | null> {
    return this.tokens.get(hashToken(token)) ?? null;
  }

  async setSurvey(projectId: string, surveyUri: string, surveyName: string | null, idmlBase64: string): Promise<void> {
    const entry = this.requireProject(projectId);
    entry.project.surveyUri = surveyUri;
    entry.project.surveyName = surveyName;
    entry.project.idmlBase64 = idmlBase64;
  }

  async putCep(projectId: string, served: Buffer, info: RoundInfo, original: Buffer | null): Promise<void> {
    this.putCepNow(this.requireProject(projectId), served, info, original);
  }

  private putCepNow(entry: ProjectEntry, served: Buffer, info: RoundInfo, original: Buffer | null): void {
    entry.cep = Buffer.from(served);
    entry.cepOriginal = original === null ? null : Buffer.from(original);
    entry.roundInfo = structuredClone(info);
    // Always later than the last one (two uploads in one millisecond): caches key on it.
    entry.cepUpdatedAt = Math.max(Date.now(), (entry.cepUpdatedAt ?? 0) + 1);
  }

  async replaceCep(projectId: string, expected: Buffer, served: Buffer, info: RoundInfo, original: Buffer | null, then: CepReplaced = {}): Promise<boolean> {
    const entry = this.requireProject(projectId);
    if (!entry.cep || !entry.cep.equals(expected)) return false;
    // Nothing awaited between the check and the writes: no other change comes between them
    this.putCepNow(entry, served, info, original);
    if (then.dropVersions) entry.surveyVersions = [];
    if (then.version) this.addVersionNow(entry, then.version);
    return true;
  }

  private addVersionNow(entry: ProjectEntry, input: SurveyVersionInput): SurveyVersion {
    const before = entry.surveyVersions[0]?.createdAt ?? 0;
    const version: SurveyVersion = {
      id: randomUUID(),
      // Always later than the one before (two saves in one millisecond): the list's order holds
      createdAt: Math.max(Date.now(), before + 1),
      createdBy: input.createdBy,
      changes: input.changes,
      restoredFrom: input.restoredFrom,
      revisionAfter: input.revisionAfter,
    };
    entry.surveyVersions.unshift({ ...version, survey: Buffer.from(input.survey), original: input.original === null ? null : Buffer.from(input.original) });
    // The last ones stay, and the first: the survey before any change
    if (entry.surveyVersions.length > SURVEY_VERSIONS_KEPT + 1) entry.surveyVersions.splice(SURVEY_VERSIONS_KEPT, entry.surveyVersions.length - SURVEY_VERSIONS_KEPT - 1);
    return { ...version };
  }

  async listSurveyVersions(projectId: string): Promise<SurveyVersion[]> {
    return (this.projects.get(projectId)?.surveyVersions ?? []).map(({ id, createdAt, createdBy, changes, restoredFrom, revisionAfter }) => {
      const user = createdBy === null ? undefined : this.users.get(createdBy);
      return { id, createdAt, createdBy: user ? createdBy : null, changes, restoredFrom, revisionAfter };
    });
  }

  async getSurveyVersionData(projectId: string, versionId: string): Promise<{ survey: Buffer; original: Buffer | null } | null> {
    const v = this.projects.get(projectId)?.surveyVersions.find((x) => x.id === versionId);
    return v ? { survey: Buffer.from(v.survey), original: v.original === null ? null : Buffer.from(v.original) } : null;
  }

  async setRecordSurveyRevisions(projectId: string, entries: readonly { recordKey: string; operator: string; revision: string }[]): Promise<void> {
    const entry = this.requireProject(projectId);
    for (const e of entries) entry.recordSurveyRevisions.set(`${e.recordKey} ${e.operator}`, e.revision);
  }

  async listRecordSurveyRevisions(projectId: string): Promise<Map<string, string>> {
    return new Map(this.projects.get(projectId)?.recordSurveyRevisions ?? []);
  }

  async deleteSurveyVersions(projectId: string): Promise<void> {
    const entry = this.projects.get(projectId);
    if (entry) entry.surveyVersions = [];
  }

  async getOriginalCep(projectId: string): Promise<Buffer | null> {
    const entry = this.projects.get(projectId);
    return entry?.cepOriginal ?? entry?.cep ?? null;
  }

  async getRoundInfo(projectId: string): Promise<RoundInfo | null> {
    const entry = this.projects.get(projectId);
    if (entry && !entry.roundInfo && entry.cep) {
      // A project file stored before round info was kept: read it once, as postgres.ts does.
      const info = legacyRoundInfo(entry.cep);
      if (info) {
        entry.roundInfo = info;
        if (fileKeyCount(info) !== 1) await this.recountPlots(projectId, fileKeyCount(info));
      }
    }
    const info = entry?.roundInfo;
    return info ? structuredClone(info) : null;
  }

  async setReassessmentCode(projectId: string, code: string | null): Promise<void> {
    const entry = this.projects.get(projectId);
    if (entry?.roundInfo) entry.roundInfo.reassessmentCode = code;
  }

  async hasRecords(projectId: string): Promise<boolean> {
    return (this.projects.get(projectId)?.records.size ?? 0) > 0;
  }

  async getCepInfo(projectId: string): Promise<CepInfo | null> {
    const entry = this.projects.get(projectId);
    if (!entry?.cep) {
      return null;
    }
    return { bytes: entry.cep.length, updatedAt: entry.cepUpdatedAt ?? 0 };
  }

  async getCep(projectId: string): Promise<Buffer | null> {
    return this.projects.get(projectId)?.cep ?? null;
  }

  async getRecord(projectId: string, recordKey: string, operator: string): Promise<RecordRow | null> {
    const entry = this.projects.get(projectId);
    if (!entry) {
      return null;
    }
    return entry.records.get(InMemoryStore.recordId(recordKey, operator)) ?? null;
  }

  async putRecord(row: RecordRow): Promise<void> {
    const entry = this.requireProject(row.projectId);
    entry.records.set(InMemoryStore.recordId(row.recordKey, row.operator), { ...row });
    entry.recordsGeneration += 1;
  }

  async renameRecordOperator(projectId: string, recordKey: string, from: string, to: string, notNewerThan?: number): Promise<boolean> {
    const entry = this.projects.get(projectId);
    const old = entry?.records.get(InMemoryStore.recordId(recordKey, from));
    if (!entry || !old || from === to) {
      return false;
    }
    if (notNewerThan !== undefined && old.modifiedOn > notNewerThan) {
      return false;
    }
    // The account has the record already: both are kept. Merging them deleted one, and a forged
    // operator name made that someone else's record.
    if (entry.records.has(InMemoryStore.recordId(recordKey, to))) {
      return false;
    }
    entry.records.delete(InMemoryStore.recordId(recordKey, from));
    entry.records.set(InMemoryStore.recordId(recordKey, to), { ...old, operator: to });
    // its submission history and survey revision go with it
    entry.recordEvents = entry.recordEvents.map((e) => (e.recordKey === recordKey && e.operator === from ? { ...e, operator: to } : e));
    InMemoryStore.moveRevision(entry, recordKey, from, to);
    entry.recordsGeneration += 1;
    return true;
  }

  async listRecords(projectId: string, includeDeleted = false): Promise<RecordRow[]> {
    const entry = this.projects.get(projectId);
    if (!entry) {
      return [];
    }
    return [...entry.records.values()].filter((r) => includeDeleted || !r.deleted);
  }

  async listRecordSummaries(projectId: string, options: { firstSubmissions?: boolean; operator?: string; keys?: readonly string[] } = {}): Promise<RecordRow[]> {
    const { keys } = options;
    const cut = (summary: Record<string, string>) => (keys ? Object.fromEntries(keys.filter((k) => k in summary).map((k) => [k, summary[k]])) : summary);
    const rows = (await this.listRecords(projectId)).filter((r) => options.operator === undefined || r.operator === options.operator).map((r) => ({ ...r, xml: null, summary: cut(r.summary) }));
    if (!options.firstSubmissions) return rows;
    const first = this.firstSubmissions(projectId);
    return rows.map((r) => ({ ...r, firstSubmittedOn: first.get(`${r.recordKey} ${r.operator}`) ?? null }));
  }

  async getRecordSummaries(projectId: string, keys: readonly { recordKey: string; operator: string }[]): Promise<RecordRow[]> {
    const entry = this.projects.get(projectId);
    if (!entry) return [];
    const out: RecordRow[] = [];
    for (const k of keys) {
      const r = entry.records.get(InMemoryStore.recordId(k.recordKey, k.operator));
      if (r) out.push({ ...r, xml: null });
    }
    return out;
  }

  async getRecordXml(projectId: string, keys: readonly { recordKey: string; operator: string }[]): Promise<RecordXml[]> {
    const entry = this.projects.get(projectId);
    if (!entry) return [];
    const out: RecordXml[] = [];
    const seen = new Set<string>();
    for (const k of keys) {
      const id = InMemoryStore.recordId(k.recordKey, k.operator);
      const r = entry.records.get(id);
      if (r && !seen.has(id)) {
        seen.add(id);
        out.push({ recordKey: r.recordKey, operator: r.operator, step: r.step, xml: r.xml, deleted: r.deleted });
      }
    }
    return out;
  }

  async listRecordKeysWithoutXml(projectId: string): Promise<{ recordKey: string; operator: string }[]> {
    return (await this.listRecords(projectId)).filter((r) => r.xml === null).map((r) => ({ recordKey: r.recordKey, operator: r.operator }));
  }

  async listOperatorRecordKeys(projectId: string, operator: string): Promise<{ recordKey: string; modifiedOn: number }[]> {
    return (await this.listRecords(projectId))
      .filter((r) => r.operator === operator && r.xml !== null)
      .map((r) => ({ recordKey: r.recordKey, modifiedOn: r.modifiedOn }))
      .sort((a, b) => (a.recordKey < b.recordKey ? -1 : a.recordKey > b.recordKey ? 1 : 0));
  }

  async listOperatorDeletedKeys(projectId: string, operator: string): Promise<{ recordKey: string; deletedOn: number }[]> {
    return (await this.listRecords(projectId, true))
      .filter((r) => r.operator === operator && r.deleted)
      .map((r) => ({ recordKey: r.recordKey, deletedOn: r.deletedOn ?? r.modifiedOn }))
      .sort((a, b) => (a.recordKey < b.recordKey ? -1 : a.recordKey > b.recordKey ? 1 : 0));
  }

  async listRecordsByKeys(projectId: string, recordKeys: readonly string[], operator?: string): Promise<RecordRow[]> {
    const entry = this.projects.get(projectId);
    if (!entry || recordKeys.length === 0) return [];
    const wanted = new Set(recordKeys);
    const out: RecordRow[] = [];
    for (const r of entry.records.values()) {
      if (wanted.has(r.recordKey) && (operator === undefined || r.operator === operator)) out.push({ ...r, xml: null });
    }
    return out;
  }

  /** `${recordKey} ${operator}` -> the modifiedOn of its first event `submitted`. */
  private firstSubmissions(projectId: string): Map<string, number> {
    const first = new Map<string, number>();
    for (const e of this.projects.get(projectId)?.recordEvents ?? []) {
      if (e.change === 'submitted') {
        const key = `${e.recordKey} ${e.operator}`;
        first.set(key, Math.min(first.get(key) ?? Infinity, e.modifiedOn));
      }
    }
    return first;
  }

  async listRecordOperators(projectId: string): Promise<string[]> {
    const rows = [...(this.projects.get(projectId)?.records.values() ?? []), ...(this.training.get(projectId)?.records.values() ?? [])];
    return [...new Set(rows.map((r) => r.operator))];
  }

  async listRecordStates(projectId: string): Promise<RecordState[]> {
    const first = this.firstSubmissions(projectId);
    return (await this.listRecords(projectId)).map((r) => ({
      recordKey: r.recordKey,
      operator: r.operator,
      activelySaved: r.activelySaved,
      deleted: r.deleted,
      modifiedOn: r.modifiedOn,
      firstSubmittedOn: first.get(`${r.recordKey} ${r.operator}`) ?? null,
      activeSeconds: r.activeSeconds ?? null,
    }));
  }

  // --- Users & sessions ---

  async createUser(input: {
    username: string;
    passwordHash: string;
    email: string | null;
    termsAcceptedAt?: number | null;
  }): Promise<User> {
    return this.insertUser({ ...input, termsAcceptedAt: input.termsAcceptedAt ?? null, isPlatformAdmin: false });
  }

  private insertUser(input: Omit<User, 'id'>): User {
    // A retired name is taken in any letter case (records.ts, ownNameInOtherCase)
    const lower = input.username.toLowerCase();
    if (this.usersByName.has(input.username) || [...this.retiredUsernames].some((n) => n.toLowerCase() === lower)) {
      throw new UsernameTakenError(input.username);
    }
    const user: User = { id: randomUUID(), disabledAt: null, ...input };
    this.users.set(user.id, user);
    this.userCreatedAt.set(user.id, Date.now());
    this.usersByName.set(user.username, user.id);
    return user;
  }

  async getUserByUsername(username: string): Promise<User | null> {
    const id = this.usersByName.get(username);
    return id ? this.users.get(id) ?? null : null;
  }

  async isAccountUsername(username: string): Promise<boolean> {
    const names = [username, username.toLowerCase()];
    return names.some((n) => this.usersByName.has(n) || this.retiredUsernames.has(n));
  }

  async getUserById(userId: string): Promise<User | null> {
    return this.users.get(userId) ?? null;
  }

  private readonly twoFactor = new Map<string, TwoFactorState>();

  async getTwoFactor(userId: string): Promise<TwoFactorState | null> {
    const s = this.twoFactor.get(userId);
    return s ? { ...s, recoveryHashes: [...s.recoveryHashes] } : null;
  }

  private twoFactorOf(userId: string): TwoFactorState {
    let s = this.twoFactor.get(userId);
    if (!s) this.twoFactor.set(userId, (s = { secretEnc: null, pendingEnc: null, enabledAt: null, lastStep: null, recoveryHashes: [] }));
    return s;
  }

  async setTwoFactorPending(userId: string, pendingEnc: string | null): Promise<void> {
    this.twoFactorOf(userId).pendingEnc = pendingEnc;
  }

  async enableTwoFactor(userId: string, secretEnc: string, recoveryHashes: string[]): Promise<void> {
    Object.assign(this.twoFactorOf(userId), { secretEnc, pendingEnc: null, enabledAt: Date.now(), lastStep: null, recoveryHashes: [...recoveryHashes] });
  }

  async disableTwoFactor(userId: string): Promise<void> {
    this.twoFactor.delete(userId);
  }

  async setRecoveryHashes(userId: string, recoveryHashes: string[]): Promise<void> {
    this.twoFactorOf(userId).recoveryHashes = [...recoveryHashes];
  }

  async updateTwoFactorSecret(userId: string, secretEnc: string): Promise<void> {
    const s = this.twoFactor.get(userId);
    if (s?.enabledAt) s.secretEnc = secretEnc;
  }

  async sampleTwoFactorSecrets(limit: number): Promise<string[]> {
    return [...this.twoFactor.values()]
      .filter((s) => s.enabledAt && s.secretEnc)
      .sort((a, b) => (b.enabledAt ?? 0) - (a.enabledAt ?? 0))
      .slice(0, limit)
      .map((s) => s.secretEnc as string);
  }

  async claimTwoFactorStep(userId: string, step: number): Promise<boolean> {
    const s = this.twoFactor.get(userId);
    if (!s || (s.lastStep !== null && s.lastStep >= step)) return false;
    s.lastStep = step;
    return true;
  }

  async claimRecoveryCode(userId: string, hash: string): Promise<boolean> {
    const s = this.twoFactor.get(userId);
    if (!s || !s.recoveryHashes.includes(hash)) return false;
    s.recoveryHashes = s.recoveryHashes.filter((h) => h !== hash);
    return true;
  }

  async createSession(userId: string): Promise<string> {
    const token = generateToken();
    this.sessions.set(hashToken(token), userId);
    this.sessionCreatedAt.set(hashToken(token), Date.now());
    this.userLastActiveAt.set(userId, Date.now());
    return token;
  }

  async resolveSessionInProject(token: string, projectId: string, now = Date.now()): Promise<{ userId: string; username: string; role: Role | null } | null> {
    const session = await this.resolveSession(token, now);
    if (!session) return null;
    return { ...session, role: (await this.getMembership(projectId, session.userId))?.role ?? null };
  }

  async resolveSession(token: string, now = Date.now()): Promise<{ userId: string; username: string } | null> {
    const hash = hashToken(token);
    const userId = this.sessions.get(hash);
    // A disabled account's sessions are deleted; this also covers one made meanwhile. (No account: none, as the
    // PostgreSQL store's join with users.)
    const user = userId ? this.users.get(userId) : undefined;
    if (!userId || !user || user.disabledAt) return null;
    const lastUsed = this.sessionLastUsedAt.get(hash) ?? this.sessionCreatedAt.get(hash) ?? now;
    if (now - lastUsed > SESSION_IDLE_MS) {
      // Unused for too long: gone
      this.sessions.delete(hash);
      this.sessionCreatedAt.delete(hash);
      this.sessionLastUsedAt.delete(hash);
      return null;
    }
    if (now - lastUsed >= SESSION_TOUCH_MS) {
      this.sessionLastUsedAt.set(hash, now);
      this.userLastActiveAt.set(userId, now);
    }
    return { userId, username: user.username };
  }

  async deleteSession(token: string): Promise<void> {
    this.sessions.delete(hashToken(token));
    this.sessionCreatedAt.delete(hashToken(token));
    this.sessionLastUsedAt.delete(hashToken(token));
  }

  async deleteUserSessions(userId: string): Promise<void> {
    for (const [hash, owner] of this.sessions) {
      if (owner === userId) {
        this.sessions.delete(hash);
        this.sessionCreatedAt.delete(hash);
        this.sessionLastUsedAt.delete(hash);
      }
    }
  }

  async deleteUserSessionsExcept(userId: string, keepToken: string): Promise<void> {
    const keep = hashToken(keepToken);
    for (const [hash, owner] of this.sessions) {
      if (owner === userId && hash !== keep) {
        this.sessions.delete(hash);
        this.sessionCreatedAt.delete(hash);
        this.sessionLastUsedAt.delete(hash);
      }
    }
  }

  async setPassword(userId: string, passwordHash: string): Promise<void> {
    const user = this.users.get(userId);
    if (user) {
      user.passwordHash = passwordHash;
    }
    for (const [hash, reset] of this.resets) {
      if (reset.userId === userId) {
        this.resets.delete(hash);
      }
    }
  }

  async deleteUser(userId: string): Promise<'ok' | 'last_platform_admin'> {
    const user = this.users.get(userId);
    if (!user) {
      return 'ok';
    }
    // Checked and done with no await in between, so two deletions cannot both pass the check.
    if (user.isPlatformAdmin && !user.disabledAt && this.enabledPlatformAdmins() <= 1) {
      return 'last_platform_admin';
    }
    void this.deleteUserSessions(userId); // synchronous inside
    let hasRecords = false;
    for (const key of this.memberships.keys()) {
      if (key.endsWith(` ${userId}`)) {
        const entry = this.projects.get(key.slice(0, -userId.length - 1));
        hasRecords ||= [...(entry?.records.values() ?? [])].some((r) => r.operator === user.username);
        this.memberships.delete(key);
      }
    }
    for (const entry of this.projects.values()) {
      for (const a of entry.assignments) {
        if (a.startsWith(`${userId} `)) {
          entry.assignments.delete(a);
        }
      }
      InMemoryStore.dropPlotAssignments(entry, userId);
      // member_activity goes with the account; audit_log.actor_user_id is ON DELETE SET NULL.
      InMemoryStore.dropActivity(entry, userId);
      // decided_by / updated_by are ON DELETE SET NULL.
      for (const d of entry.decisions.values()) {
        if (d.decidedBy === userId) d.decidedBy = null;
      }
      for (const n of entry.notes.values()) {
        if (n.updatedBy === userId) n.updatedBy = null;
      }
      // reference_plots: assessor_user_id is ON DELETE CASCADE, added_by ON DELETE SET NULL.
      for (const [key, r] of entry.references) {
        if (r.assessorUserId === userId) {
          entry.references.delete(key);
          entry.holdingsGeneration += 1;
        } else if (r.addedBy === userId) r.addedBy = null;
      }
    }
    // invites.for_user_id is ON DELETE CASCADE: a person's own link never becomes anyone's.
    for (const [hash, invite] of this.invites) {
      if (invite.forUserId === userId) this.invites.delete(hash);
    }
    // project_offers.user_id is ON DELETE CASCADE, offered_by ON DELETE SET NULL.
    for (const [id, offer] of this.offers) {
      if (offer.userId === userId) this.offers.delete(id);
      else if (offer.offeredBy === userId) offer.offeredBy = null;
    }
    // share_links.created_by is ON DELETE SET NULL.
    for (const link of this.shareLinks.values()) {
      if (link.createdBy === userId) link.createdBy = null;
    }
    // digest_subscriptions go with the account (ON DELETE CASCADE), and its mail settings with the row.
    for (const [key, d] of this.digests) {
      if (d.userId === userId) this.digests.delete(key);
    }
    this.accountMail.delete(userId);
    this.confirmationSends.delete(userId);
    for (const [hash, reset] of this.resets) {
      if (reset.userId === userId) {
        this.resets.delete(hash);
      }
    }
    this.usersByName.delete(user.username);
    if (hasRecords) {
      this.retiredUsernames.add(user.username);
    }
    this.users.delete(userId);
    this.userCreatedAt.delete(userId);
    this.userLastActiveAt.delete(userId);
    this.userDisabledBy.delete(userId);
    return 'ok';
  }

  // --- Email digests (Task 19) ---

  private mailOf(userId: string) {
    return this.accountMail.get(userId) ?? { emailConfirmedAt: null, language: null, timeZone: null, joinMail: true };
  }

  async getAccountMail(userId: string): Promise<AccountMail | null> {
    const user = this.users.get(userId);
    if (!user) return null;
    const mail = this.mailOf(userId);
    const digests = [...this.digests.values()]
      .filter((d) => d.userId === userId)
      .sort((a, b) => (a.kind < b.kind ? -1 : 1))
      .map(({ kind, createdAt, lastSentWeek, lastMailedWeek, lastSentAt, failures, stoppedAt }) => ({ kind, createdAt, lastSentWeek, lastMailedWeek, lastSentAt, failures, stoppedAt }));
    return { email: user.email, ...mail, digests };
  }

  async setEmail(userId: string, email: string | null): Promise<boolean> {
    const user = this.users.get(userId);
    if (!user) return false;
    if (user.email !== email) {
      user.email = email;
      this.accountMail.set(userId, { ...this.mailOf(userId), emailConfirmedAt: null });
      // A reset link mailed to the old address stops working with it.
      for (const [hash, reset] of this.resets) if (reset.userId === userId) this.resets.delete(hash);
    }
    return true;
  }

  async listUserIdsByConfirmedEmail(email: string, limit: number): Promise<string[]> {
    const wanted = email.toLowerCase();
    const ids: string[] = [];
    for (const user of this.users.values()) {
      if (ids.length >= limit) break;
      if (user.disabledAt || user.email === null || user.email.toLowerCase() !== wanted) continue;
      if (this.mailOf(user.id).emailConfirmedAt !== null) ids.push(user.id);
    }
    return ids;
  }

  async confirmEmail(userId: string, email: string, at: number): Promise<boolean> {
    const user = this.users.get(userId);
    if (!user || user.email !== email) return false;
    const mail = this.mailOf(userId);
    if (mail.emailConfirmedAt === null) this.accountMail.set(userId, { ...mail, emailConfirmedAt: at });
    return true;
  }

  async setMailPreferences(userId: string, prefs: { language: MailLanguage | null; timeZone: string | null }): Promise<void> {
    if (!this.users.has(userId)) return;
    this.accountMail.set(userId, { ...this.mailOf(userId), language: prefs.language, timeZone: prefs.timeZone });
  }

  private readonly joinMailQueue = new Map<string, { coordinatorId: string; projectId: string; lastSentAt: number; pending: QueuedJoin[] }>();

  async noteJoinForMail(coordinatorId: string, projectId: string, join: QueuedJoin, at: number, windowMs: number): Promise<'now' | 'queued'> {
    const key = `${coordinatorId} ${projectId}`;
    const row = this.joinMailQueue.get(key);
    if (!row || (row.pending.length === 0 && row.lastSentAt <= at - windowMs)) {
      this.joinMailQueue.set(key, { coordinatorId, projectId, lastSentAt: at, pending: [] });
      return 'now';
    }
    row.pending.push({ ...join });
    return 'queued';
  }

  async takeDueJoinMails(at: number, windowMs: number): Promise<{ coordinatorId: string; projectId: string; joins: QueuedJoin[] }[]> {
    const due: { coordinatorId: string; projectId: string; joins: QueuedJoin[] }[] = [];
    for (const row of this.joinMailQueue.values()) {
      if (row.pending.length === 0 || row.lastSentAt > at - windowMs) continue;
      due.push({ coordinatorId: row.coordinatorId, projectId: row.projectId, joins: row.pending });
      row.pending = [];
      row.lastSentAt = at;
    }
    return due;
  }

  async setJoinMail(userId: string, on: boolean): Promise<void> {
    if (!this.users.has(userId)) return;
    this.accountMail.set(userId, { ...this.mailOf(userId), joinMail: on });
  }

  async setDigest(userId: string, kind: DigestKind, on: boolean, at: number): Promise<boolean> {
    const key = `${userId} ${kind}`;
    if (!on) return this.digests.delete(key);
    if (!this.users.has(userId)) return false;
    const d = this.digests.get(key);
    if (!d) {
      this.digests.set(key, { userId, kind, createdAt: at, lastSentWeek: null, lastMailedWeek: null, lastSentAt: null, failures: 0, stoppedAt: null });
    } else if (d.stoppedAt !== null) {
      d.stoppedAt = null;
      d.failures = 0;
    }
    return true;
  }

  async listDueDigests(q: { before: string; after: { userId: string; kind: DigestKind } | null; limit: number }): Promise<DueDigest[]> {
    const after = q.after ? `${q.after.userId} ${q.after.kind}` : null;
    return [...this.digests.entries()]
      .filter(([key, d]) => (after === null || key > after) && d.stoppedAt === null && (d.lastSentWeek === null || d.lastSentWeek < q.before))
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .slice(0, q.limit)
      .flatMap(([, d]) => {
        const user = this.users.get(d.userId);
        if (!user) return [];
        const mail = this.mailOf(d.userId);
        return [{
          userId: d.userId,
          kind: d.kind,
          createdAt: d.createdAt,
          lastSentWeek: d.lastSentWeek,
          username: user.username,
          email: user.email,
          emailConfirmed: mail.emailConfirmedAt !== null,
          disabled: !!user.disabledAt,
          language: mail.language,
          timeZone: mail.timeZone,
        }];
      });
  }

  async claimDigest(userId: string, kind: DigestKind, week: string, previous: string | null): Promise<boolean> {
    const d = this.digests.get(`${userId} ${kind}`);
    if (!d || d.lastSentWeek !== previous) return false;
    d.lastSentWeek = week;
    return true;
  }

  async markDigestSent(userId: string, kind: DigestKind, week: string, at: number): Promise<void> {
    const d = this.digests.get(`${userId} ${kind}`);
    if (!d) return;
    d.lastMailedWeek = week;
    d.lastSentAt = at;
    d.failures = 0;
  }

  async noteDigestFailure(userId: string, kind: DigestKind, at: number, max: number): Promise<boolean> {
    const d = this.digests.get(`${userId} ${kind}`);
    if (!d) return false;
    d.failures += 1;
    if (d.failures >= max && d.stoppedAt === null) d.stoppedAt = at;
    return d.stoppedAt !== null;
  }

  async releaseDigest(userId: string, kind: DigestKind, week: string, previous: string | null): Promise<void> {
    const d = this.digests.get(`${userId} ${kind}`);
    if (d && d.lastSentWeek === week) d.lastSentWeek = previous;
  }

  async reserveConfirmationSend(userId: string, at: number, limits: { perHour: number; perDay: number }): Promise<boolean> {
    const sends = (this.confirmationSends.get(userId) ?? []).filter((t) => t > at - 86_400_000);
    const lastHour = sends.filter((t) => t > at - 3_600_000).length;
    if (lastHour >= limits.perHour || sends.length >= limits.perDay) {
      this.confirmationSends.set(userId, sends);
      return false;
    }
    sends.push(at);
    this.confirmationSends.set(userId, sends);
    return true;
  }

  private enabledPlatformAdmins(): number {
    return [...this.users.values()].filter((u) => u.isPlatformAdmin && !u.disabledAt).length;
  }

  // --- Platform administration ---

  async hasPlatformAdmin(): Promise<boolean> {
    return [...this.users.values()].some((u) => u.isPlatformAdmin);
  }

  async countPlatformAdmins(): Promise<number> {
    return this.enabledPlatformAdmins();
  }

  async disableUser(userId: string, disabledBy: string): Promise<'ok' | 'last_platform_admin' | 'not_found'> {
    const user = this.users.get(userId);
    if (!user) {
      return 'not_found';
    }
    // Counted and written with no await between them: two admins disabling each other at once
    // cannot both pass the count (Postgres holds a lock for that).
    if (user.isPlatformAdmin && !user.disabledAt && this.enabledPlatformAdmins() <= 1) {
      return 'last_platform_admin';
    }
    if (!user.disabledAt) {
      user.disabledAt = Date.now();
      this.userDisabledBy.set(userId, disabledBy);
    }
    await this.deleteUserSessions(userId);
    for (const [hash, entry] of this.resets) {
      if (entry.userId === userId) {
        this.resets.delete(hash);
      }
    }
    return 'ok';
  }

  async enableUser(userId: string): Promise<'ok' | 'not_found'> {
    const user = this.users.get(userId);
    if (!user) {
      return 'not_found';
    }
    user.disabledAt = null;
    this.userDisabledBy.delete(userId);
    return 'ok';
  }

  async platformStats(q: { activeSince: number; signupsFrom: number; receivedFrom: number }): Promise<PlatformStats> {
    const users = [...this.users.values()];
    const active = new Set<string>();
    for (const [hash, userId] of this.sessions) {
      if ((this.sessionCreatedAt.get(hash) ?? 0) >= q.activeSince) {
        active.add(userId);
      }
    }
    const signups = new Map<number, number>();
    for (const u of users) {
      const at = this.userCreatedAt.get(u.id) ?? 0;
      if (at >= q.signupsFrom) {
        const day = Math.floor(at / DAY_MS) * DAY_MS;
        signups.set(day, (signups.get(day) ?? 0) + 1);
      }
    }
    const received = new Map<number, number>();
    const projects: PlatformStats['projects'] = [];
    for (const [projectId, entry] of this.projects) {
      let isActive = false;
      for (const a of entry.memberActivity.values()) {
        if (a.lastSeenAt !== null && a.lastSeenAt >= q.activeSince) {
          active.add(a.userId);
          isActive = true;
        }
      }
      for (const e of entry.recordEvents) {
        if (e.receivedAt >= q.activeSince) {
          isActive = true;
        }
        if (e.receivedAt >= q.receivedFrom) {
          const day = Math.floor(e.receivedAt / DAY_MS) * DAY_MS;
          received.set(day, (received.get(day) ?? 0) + 1);
        }
      }
      projects.push({ projectId, storageBytes: totalStorageBytes(await this.getProjectStorage(projectId)), active: isActive });
    }
    const byDay = (m: Map<number, number>) => [...m].map(([day, count]) => ({ day, count })).sort((a, b) => a.day - b.day);
    return {
      users: users.length,
      disabledUsers: users.filter((u) => u.disabledAt).length,
      platformAdmins: await this.countPlatformAdmins(),
      // Disabled accounts are not active, whatever they did before.
      activeUsers: [...active].filter((id) => this.users.has(id) && !this.users.get(id)!.disabledAt).length,
      signupsByDay: byDay(signups),
      projects: projects.sort((a, b) => (a.projectId < b.projectId ? -1 : a.projectId > b.projectId ? 1 : 0)),
      receivedByDay: byDay(received),
    };
  }

  async listAdminProjects(activeSince: number): Promise<AdminProject[]> {
    const out: AdminProject[] = [];
    for (const [projectId, entry] of this.projects) {
      let last: number | null = null;
      const later = (t: number | null) => {
        if (t !== null && (last === null || t > last)) last = t;
      };
      for (const a of entry.memberActivity.values()) {
        later(a.lastSeenAt);
        later(a.lastSyncAt);
      }
      for (const e of entry.recordEvents) later(e.receivedAt);
      let people = 0;
      let coordinators = 0;
      let activeCoordinators = 0;
      for (const [key, role] of this.memberships) {
        const [pid, userId] = key.split(' ');
        if (pid !== projectId) continue;
        people += 1;
        const user = this.users.get(userId);
        if (role !== 'admin' || !user || user.disabledAt) continue;
        coordinators += 1;
        if ((this.userLastActiveAt.get(userId) ?? -1) >= activeSince) activeCoordinators += 1;
      }
      out.push({
        projectId,
        status: entry.project.status,
        createdAt: entry.createdAt,
        lastActivityAt: last,
        storageBytes: totalStorageBytes(await this.getProjectStorage(projectId)),
        people,
        coordinators,
        activeCoordinators,
      });
    }
    return out.sort((a, b) => (a.projectId < b.projectId ? -1 : a.projectId > b.projectId ? 1 : 0));
  }

  async appendServerActivity(entry: ServerActivityInput): Promise<void> {
    this.serverActivity.push({
      id: String(this.serverActivity.length + 1),
      at: Date.now(),
      actorUserId: entry.actorUserId,
      actor: entry.actorUserId ? (this.users.get(entry.actorUserId)?.username ?? null) : null,
      action: entry.action,
      targetUserId: entry.targetUserId ?? null,
      target: entry.targetName ?? null,
      projectId: entry.projectId ?? null,
      details: { ...(entry.details ?? {}) },
    });
  }

  async listServerActivity(q: ServerActivityQuery): Promise<{ entries: ServerActivityEntry[]; total: number }> {
    const kept = this.serverActivity
      .filter((e) => (q.actor === null || e.actor === q.actor) && (q.kind === null || serverActionKind(e.action) === q.kind))
      .reverse()
      // An account deleted since: its id goes (ON DELETE SET NULL), its name stays.
      .map((e) => ({
        ...e,
        actorUserId: e.actorUserId && this.users.has(e.actorUserId) ? e.actorUserId : null,
        targetUserId: e.targetUserId && this.users.has(e.targetUserId) ? e.targetUserId : null,
      }));
    return { entries: kept.slice(q.offset, q.offset + q.limit), total: kept.length };
  }

  async appendOwnerAlert(alert: { kind: OwnerAlertKind; at: number; count: number; projectId: string | null }): Promise<string> {
    const id = String(this.ownerAlerts.length + 1);
    this.ownerAlerts.push({ id, ...alert, seenAt: null, seenByUserId: null });
    return id;
  }

  async listOwnerAlerts(q: { offset: number; limit: number }): Promise<{ alerts: StoredOwnerAlert[]; total: number; unseen: number }> {
    const all = [...this.ownerAlerts].reverse();
    return {
      alerts: all.slice(q.offset, q.offset + q.limit).map(({ seenByUserId, ...a }) => ({ ...a, seenBy: seenByUserId ? (this.users.get(seenByUserId)?.username ?? null) : null })),
      total: all.length,
      unseen: all.filter((a) => a.seenAt === null).length,
    };
  }

  async markOwnerAlertsSeen(ids: readonly string[] | null, userId: string, at: number): Promise<number> {
    let n = 0;
    for (const a of this.ownerAlerts) {
      if (a.seenAt !== null || (ids !== null && !ids.includes(a.id))) continue;
      a.seenAt = at;
      a.seenByUserId = userId;
      n += 1;
    }
    return n;
  }

  async noteLoginFailure(userId: string, at: number, max: number, lockMs: number): Promise<number | null> {
    if (!this.users.has(userId)) return null;
    const f = this.loginFailures.get(userId) ?? { count: 0, lockedUntil: null };
    f.count += 1;
    let locked: number | null = null;
    if (max > 0 && f.count >= max) {
      f.lockedUntil = at + lockMs;
      f.count = 0;
      locked = f.lockedUntil;
    }
    this.loginFailures.set(userId, f);
    return locked;
  }

  async loginLockedUntil(userId: string, at: number): Promise<number | null> {
    const until = this.loginFailures.get(userId)?.lockedUntil ?? null;
    return until !== null && until > at ? until : null;
  }

  async clearLoginFailures(userId: string): Promise<boolean> {
    const f = this.loginFailures.get(userId);
    this.loginFailures.delete(userId);
    return !!f && f.lockedUntil !== null && f.lockedUntil > Date.now();
  }

  async listServerActivityActors(): Promise<string[]> {
    return [...new Set(this.serverActivity.map((e) => e.actor).filter((a): a is string => a !== null))].sort((a, b) => a.localeCompare(b));
  }

  async listClientUses(since: number): Promise<ClientUse[]> {
    const out: ClientUse[] = [];
    for (const entry of this.projects.values()) {
      for (const a of entry.memberActivity.values()) {
        const at = a.lastSyncAt ?? a.lastSeenAt;
        if (a.clientAgent && at !== null && at >= since) out.push({ userId: a.userId, agent: a.clientAgent, at });
      }
    }
    return out;
  }

  async listStoppedDigests(): Promise<StoppedDigest[]> {
    const out: StoppedDigest[] = [];
    for (const d of this.digests.values()) {
      const user = this.users.get(d.userId);
      if (d.stoppedAt === null || !user) continue;
      out.push({ userId: d.userId, username: user.username, email: user.email, kind: d.kind, failures: d.failures, stoppedAt: d.stoppedAt });
    }
    return out.sort((a, b) => b.stoppedAt - a.stoppedAt || a.username.localeCompare(b.username));
  }

  async databaseHealth(): Promise<DatabaseHealth> {
    return { sizeBytes: null, version: null, migrations: null };
  }

  async createFirstPlatformAdmin(input: { username: string; passwordHash: string }): Promise<User | null> {
    // No await before the insert: another setup cannot come in between.
    if ([...this.users.values()].some((u) => u.isPlatformAdmin)) {
      return null;
    }
    return this.insertUser({ ...input, email: null, termsAcceptedAt: null, isPlatformAdmin: true });
  }

  async getSettings(): Promise<ServerSettings> {
    return { ...this.settings };
  }

  async updateSettings(patch: Partial<ServerSettings>): Promise<ServerSettings> {
    this.settings = { ...this.settings, ...patch };
    return { ...this.settings };
  }

  async listUsers(): Promise<UserSummary[]> {
    const counts = new Map<string, number>();
    const coordinated = new Map<string, number>();
    for (const [key, role] of this.memberships) {
      const userId = key.split(' ')[1];
      counts.set(userId, (counts.get(userId) ?? 0) + 1);
      if (role === 'admin') {
        coordinated.set(userId, (coordinated.get(userId) ?? 0) + 1);
      }
    }
    return [...this.users.values()]
      .map((u) => ({
        userId: u.id,
        username: u.username,
        isPlatformAdmin: u.isPlatformAdmin,
        projects: counts.get(u.id) ?? 0,
        coordinatedProjects: coordinated.get(u.id) ?? 0,
        disabledAt: u.disabledAt ?? null,
        disabledBy: u.disabledAt ? (this.users.get(this.userDisabledBy.get(u.id) ?? '')?.username ?? null) : null,
        twoFactor: !!(this.twoFactor.get(u.id)?.enabledAt && this.twoFactor.get(u.id)?.secretEnc),
        createdAt: this.userCreatedAt.get(u.id) ?? 0,
        lastActiveAt: this.userLastActiveAt.get(u.id) ?? null,
        email: u.email,
        emailConfirmed: this.mailOf(u.id).emailConfirmedAt !== null,
        lockedUntil: this.loginFailures.get(u.id)?.lockedUntil ?? null,
      }))
      .sort((a, b) => a.username.localeCompare(b.username));
  }

  async setPlatformAdmin(userId: string, on: boolean): Promise<'ok' | 'last_platform_admin' | 'not_found'> {
    const user = this.users.get(userId);
    if (!user) return 'not_found';
    if (!on && user.isPlatformAdmin && !user.disabledAt) {
      const others = [...this.users.values()].filter((u) => u.id !== userId && u.isPlatformAdmin && !u.disabledAt).length;
      if (others === 0) return 'last_platform_admin';
    }
    user.isPlatformAdmin = on;
    return 'ok';
  }

  async getSurveyGuide(projectId: string): Promise<SurveyGuide | null> {
    const g = this.guides.get(projectId);
    return g ? { kind: g.kind, url: g.url, filename: g.filename, bytes: g.data?.length ?? 0, token: g.token, updatedAt: g.updatedAt } : null;
  }

  async getSurveyGuideFile(projectId: string): Promise<Buffer | null> {
    return this.guides.get(projectId)?.data ?? null;
  }

  async setSurveyGuide(projectId: string, input: { kind: 'link'; url: string } | { kind: 'file'; filename: string; data: Buffer; urlOf: (token: string) => string }, _by: string | null): Promise<SurveyGuide> {
    this.requireProject(projectId);
    const token = this.guides.get(projectId)?.token ?? generateToken();
    this.guides.set(
      projectId,
      input.kind === 'link'
        ? { kind: 'link', url: input.url, filename: '', data: null, token, updatedAt: Date.now() }
        : { kind: 'file', url: input.urlOf(token), filename: input.filename, data: Buffer.from(input.data), token, updatedAt: Date.now() },
    );
    return (await this.getSurveyGuide(projectId))!;
  }

  async deleteSurveyGuide(projectId: string): Promise<boolean> {
    return this.guides.delete(projectId);
  }

  async createUpload(userId: string, input: { bytes: number; partBytes: number; name: string }, expiredBefore: number): Promise<string> {
    for (const [id, u] of this.uploads) if (u.userId === userId || u.createdAt < expiredBefore) this.uploads.delete(id);
    const id = randomUUID();
    this.uploads.set(id, { userId, ...input, createdAt: Date.now(), parts: new Map() });
    return id;
  }

  async getUpload(uploadId: string, userId: string): Promise<UploadInfo | null> {
    const u = this.uploads.get(uploadId);
    if (!u || u.userId !== userId) return null;
    return { id: uploadId, bytes: u.bytes, partBytes: u.partBytes, name: u.name, parts: [...u.parts].map(([n, data]) => ({ n, bytes: data.length })).sort((a, b) => a.n - b.n) };
  }

  async putUploadPart(uploadId: string, userId: string, n: number, data: Buffer): Promise<boolean> {
    const u = this.uploads.get(uploadId);
    if (!u || u.userId !== userId) return false;
    u.parts.set(n, Buffer.from(data));
    return true;
  }

  async readUploadPart(uploadId: string, n: number): Promise<Buffer | null> {
    return this.uploads.get(uploadId)?.parts.get(n) ?? null;
  }

  async deleteUpload(uploadId: string, userId: string): Promise<void> {
    if (this.uploads.get(uploadId)?.userId === userId) this.uploads.delete(uploadId);
  }

  async createPasswordReset(userId: string, expiresAt: number): Promise<string | null> {
    const user = this.users.get(userId);
    if (!user || user.disabledAt) {
      return null;
    }
    const token = generateToken();
    this.resets.set(hashToken(token), { userId, expiresAt, usedAt: null });
    return token;
  }

  async checkPasswordReset(token: string, now: number): Promise<boolean> {
    const entry = this.resets.get(hashToken(token));
    return !!entry && entry.usedAt === null && entry.expiresAt > now && this.users.has(entry.userId);
  }

  async consumePasswordReset(token: string, now: number): Promise<string | null> {
    const entry = this.resets.get(hashToken(token));
    if (!entry || entry.usedAt !== null || entry.expiresAt <= now || !this.users.has(entry.userId)) {
      return null;
    }
    entry.usedAt = now;
    return entry.userId;
  }

  // --- Memberships ---

  async addMembership(projectId: string, userId: string, role: Role): Promise<void> {
    const id = InMemoryStore.memberId(projectId, userId);
    // Joined when first added (a member again after being removed joins anew); a new role keeps the day
    if (!this.memberships.has(id)) this.joinedAt.set(id, Date.now());
    this.memberships.set(id, role);
  }

  async getMembership(projectId: string, userId: string): Promise<TokenMembership | null> {
    const role = this.memberships.get(InMemoryStore.memberId(projectId, userId));
    return role ? { projectId, role } : null;
  }

  async listMemberships(userId: string): Promise<Membership[]> {
    const result: Membership[] = [];
    for (const [key, role] of this.memberships) {
      const [projectId, memberUserId] = key.split(' ');
      if (memberUserId === userId) {
        const entry = this.projects.get(projectId);
        if (entry) {
          result.push({ projectId, projectName: entry.project.name, role, status: entry.project.status, createdAt: entry.createdAt, joinedAt: this.joinedAt.get(key) ?? entry.createdAt });
        }
      }
    }
    return result;
  }

  async listMembers(projectId: string): Promise<Member[]> {
    const result: Member[] = [];
    for (const [key, role] of this.memberships) {
      const [memberProjectId, userId] = key.split(' ');
      if (memberProjectId === projectId) {
        const user = this.users.get(userId);
        if (user) {
          const excluded = this.excludedMembers.get(key);
          result.push({ userId, username: user.username, role, disabled: !!user.disabledAt, ...(excluded ? { excluded: { ...excluded } } : {}) });
        }
      }
    }
    return result;
  }

  async setMemberExcluded(projectId: string, userId: string, excluded: { at: number; reason: string | null } | null): Promise<boolean> {
    const id = InMemoryStore.memberId(projectId, userId);
    if (!this.memberships.has(id)) return false;
    if (excluded) this.excludedMembers.set(id, { ...excluded });
    else this.excludedMembers.delete(id);
    return true;
  }

  /** Whether taking userId's admin role away would leave the project with none (no await: atomic here). */
  private lastAdmin(projectId: string, userId: string): boolean {
    if (this.memberships.get(InMemoryStore.memberId(projectId, userId)) !== 'admin') return false;
    let admins = 0;
    for (const [key, role] of this.memberships) {
      if (key.startsWith(`${projectId} `) && role === 'admin') admins += 1;
    }
    return admins <= 1;
  }

  async setMemberRole(projectId: string, userId: string, role: Role): Promise<'ok' | 'last_admin'> {
    const id = InMemoryStore.memberId(projectId, userId);
    if (role !== 'admin' && this.lastAdmin(projectId, userId)) return 'last_admin';
    if (this.memberships.has(id)) {
      this.memberships.set(id, role);
    }
    return 'ok';
  }

  async removeMember(projectId: string, userId: string): Promise<'ok' | 'last_admin'> {
    if (this.lastAdmin(projectId, userId)) return 'last_admin';
    this.memberships.delete(InMemoryStore.memberId(projectId, userId));
    this.excludedMembers.delete(InMemoryStore.memberId(projectId, userId));
    const entry = this.projects.get(projectId);
    if (entry) {
      for (const a of entry.assignments) {
        if (a.startsWith(`${userId} `)) {
          entry.assignments.delete(a);
        }
      }
      InMemoryStore.dropPlotAssignments(entry, userId);
      InMemoryStore.dropActivity(entry, userId);
      // As deleteUser does: records left behind here keep the name retired once the account goes
      const username = this.users.get(userId)?.username;
      if (username !== undefined && [...entry.records.values()].some((r) => r.operator === username)) this.retiredUsernames.add(username);
    }
    return 'ok';
  }

  /** The member's activity goes; their audit entries stay, with no actor. */
  private static dropActivity(entry: ProjectEntry, userId: string): void {
    entry.memberActivity.delete(userId);
    entry.attentionReads.delete(userId);
    for (const e of entry.audit) {
      if (e.actorUserId === userId) e.actorUserId = null;
    }
  }

  private static dropPlotAssignments(entry: ProjectEntry, userId: string): void {
    for (const [csvFileId, list] of entry.plotAssignments) {
      entry.plotAssignments.set(csvFileId, list.filter((a) => a.userId !== userId));
    }
    entry.holdingsGeneration += 1;
  }

  async countAdmins(projectId: string): Promise<number> {
    let count = 0;
    for (const [key, role] of this.memberships) {
      if (key.startsWith(`${projectId} `) && role === 'admin') {
        count += 1;
      }
    }
    return count;
  }

  async countCoordinatedProjects(userId: string): Promise<number> {
    let count = 0;
    for (const [key, role] of this.memberships) {
      if (key.endsWith(` ${userId}`) && role === 'admin') {
        count += 1;
      }
    }
    return count;
  }

  // --- Invites ---

  async createInvite(input: CreateInviteInput): Promise<{ token: string; id: string }> {
    // As Postgres' invites.created_by REFERENCES users(id): a user, or nobody.
    if (input.createdBy !== null && !this.users.has(input.createdBy)) {
      throw new Error('invites.created_by must be a user id or null');
    }
    const token = generateToken();
    const id = randomUUID();
    this.invites.set(hashToken(token), {
      id,
      projectId: input.projectId,
      role: input.role,
      maxUses: input.maxUses,
      usedCount: 0,
      expiresAt: input.expiresAt,
      createdAt: Date.now(),
      revokedAt: null,
      plots: input.plots ? { ...input.plots } : null,
      forUserId: input.forUserId ?? null,
    });
    return { token, id };
  }

  async getInvite(token: string): Promise<Invite | null> {
    const entry = this.invites.get(hashToken(token));
    if (!entry) {
      return null;
    }
    const project = this.projects.get(entry.projectId)?.project;
    if (!project) {
      return null;
    }
    return {
      projectId: entry.projectId,
      projectName: project.name,
      role: entry.role,
      maxUses: entry.maxUses,
      usedCount: entry.usedCount,
      expiresAt: entry.expiresAt,
      revoked: entry.revokedAt !== null,
      plots: entry.plots ? { ...entry.plots } : null,
      forUserId: entry.forUserId,
    };
  }

  async listInvites(projectId: string, now: number): Promise<InviteSummary[]> {
    return [...this.invites.values()]
      .filter((e) => e.projectId === projectId && isOpen(e, now))
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((e) => ({
        id: e.id,
        role: e.role,
        maxUses: e.maxUses,
        usedCount: e.usedCount,
        expiresAt: e.expiresAt,
        createdAt: e.createdAt,
        plots: e.plots ? { ...e.plots } : null,
      }));
  }

  async revokeInvite(projectId: string, inviteId: string): Promise<boolean> {
    for (const entry of this.invites.values()) {
      // Matching on projectId too: an id from another project is "not found" here.
      if (entry.id === inviteId && entry.projectId === projectId && entry.revokedAt === null) {
        entry.revokedAt = Date.now();
        return true;
      }
    }
    return false;
  }

  async consumeInvite(token: string, now: number): Promise<boolean> {
    const entry = this.invites.get(hashToken(token));
    if (!entry || entry.revokedAt !== null) {
      return false;
    }
    if (entry.expiresAt !== null && entry.expiresAt < now) {
      return false;
    }
    if (entry.usedCount >= entry.maxUses) {
      return false;
    }
    entry.usedCount += 1;
    return true;
  }

  // --- Progress links (Task 18) ---

  private shareLinkOf(e: ShareLinkEntry): ShareLink {
    return {
      id: e.id,
      label: e.label,
      createdAt: e.createdAt,
      createdBy: e.createdBy === null ? null : (this.users.get(e.createdBy)?.username ?? null),
      lastUsedAt: e.lastUsedAt,
    };
  }

  async createOffer(input: { projectId: string; userId: string; role: Role; offeredBy: string | null }): Promise<{ id: string; created: boolean }> {
    for (const offer of this.offers.values()) {
      if (offer.projectId === input.projectId && offer.userId === input.userId) {
        offer.role = input.role;
        offer.offeredBy = input.offeredBy;
        return { id: offer.id, created: false };
      }
    }
    const id = randomUUID();
    this.offers.set(id, { id, projectId: input.projectId, userId: input.userId, role: input.role, offeredBy: input.offeredBy, createdAt: Date.now() });
    return { id, created: true };
  }

  async listProjectOffers(projectId: string): Promise<OfferRow[]> {
    const nameOf = (userId: string | null) => (userId === null ? null : (this.users.get(userId)?.username ?? null));
    return [...this.offers.values()]
      .filter((o) => o.projectId === projectId && this.users.has(o.userId))
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((o) => ({ id: o.id, userId: o.userId, username: nameOf(o.userId)!, role: o.role, offeredBy: nameOf(o.offeredBy), createdAt: o.createdAt }));
  }

  async listUserOffers(userId: string): Promise<MyOffer[]> {
    const out: MyOffer[] = [];
    for (const o of [...this.offers.values()].sort((a, b) => a.createdAt - b.createdAt)) {
      const project = this.projects.get(o.projectId)?.project;
      if (o.userId !== userId || !project) continue;
      const by = o.offeredBy === null ? null : (this.users.get(o.offeredBy)?.username ?? null);
      out.push({ id: o.id, projectId: o.projectId, projectName: project.name, role: o.role, offeredBy: by, createdAt: o.createdAt });
    }
    return out;
  }

  async cancelOffer(projectId: string, offerId: string): Promise<boolean> {
    const offer = this.offers.get(offerId);
    if (!offer || offer.projectId !== projectId) return false;
    return this.offers.delete(offerId);
  }

  async takeOffer(userId: string, offerId: string): Promise<{ projectId: string; role: Role } | null> {
    const offer = this.offers.get(offerId);
    if (!offer || offer.userId !== userId) return null;
    this.offers.delete(offerId);
    return { projectId: offer.projectId, role: offer.role };
  }

  async createShareLink(projectId: string, input: { label: string; createdBy: string | null; max: number }): Promise<{ token: string; link: ShareLink } | null> {
    this.requireProject(projectId);
    // Counted and added with no await in between: links made at once never pass the cap.
    if ([...this.shareLinks.values()].filter((e) => e.projectId === projectId && e.revokedAt === null).length >= input.max) {
      return null;
    }
    // As Postgres' share_links.created_by REFERENCES users(id): a user, or nobody.
    if (input.createdBy !== null && !this.users.has(input.createdBy)) {
      throw new Error('share_links.created_by must be a user id or null');
    }
    const token = generateShareToken();
    const entry: ShareLinkEntry = { id: randomUUID(), projectId, label: input.label, createdBy: input.createdBy, createdAt: Date.now(), revokedAt: null, lastUsedAt: null };
    this.shareLinks.set(hashToken(token), entry);
    return { token, link: this.shareLinkOf(entry) };
  }

  async listShareLinks(projectId: string): Promise<ShareLink[]> {
    return [...this.shareLinks.values()]
      .filter((e) => e.projectId === projectId && e.revokedAt === null)
      .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
      .map((e) => this.shareLinkOf(e));
  }

  async revokeShareLink(projectId: string, linkId: string): Promise<ShareLink | null> {
    for (const e of this.shareLinks.values()) {
      // Matching on projectId too: a link of another project is "not found" here.
      if (e.id === linkId && e.projectId === projectId && e.revokedAt === null) {
        e.revokedAt = Date.now();
        return this.shareLinkOf(e);
      }
    }
    return null;
  }

  async findShareLink(token: string): Promise<{ linkId: string; projectId: string } | null> {
    const e = this.shareLinks.get(hashToken(token));
    if (!e || e.revokedAt !== null || !this.projects.has(e.projectId)) {
      return null;
    }
    return { linkId: e.id, projectId: e.projectId };
  }

  async setPublicQuality(projectId: string, quality: PublicQuality): Promise<void> {
    const entry = this.requireProject(projectId);
    if (entry.publicQuality === null || entry.publicQuality.computedAt <= quality.computedAt) {
      entry.publicQuality = { ...quality };
    }
  }

  async getPublicQuality(projectId: string): Promise<PublicQuality | null> {
    const q = this.projects.get(projectId)?.publicQuality ?? null;
    return q ? { ...q } : null;
  }

  async touchShareLink(projectId: string, linkId: string, at: number): Promise<void> {
    for (const e of this.shareLinks.values()) {
      if (e.id === linkId && e.projectId === projectId && (e.lastUsedAt === null || e.lastUsedAt < at - 60_000)) {
        e.lastUsedAt = at;
      }
    }
  }

  // --- CSV files & assignments ---

  async putCsvFile(projectId: string, filename: string, data: Buffer, plotKeys?: string[]): Promise<CsvFile> {
    const entry = this.requireProject(projectId);
    // Replace by filename if it already exists, keeping a stable id.
    let existingId: string | null = null;
    for (const [id, file] of entry.csvFiles) {
      if (file.filename === filename) {
        existingId = id;
        break;
      }
    }
    const id = existingId ?? randomUUID();
    const meta: CsvFileEntry = {
      id,
      filename,
      checksum: checksumOf(data),
      // The route passes the plot ids it read with the survey's key count.
      plotCount: plotKeys ? plotKeys.length : plotCountOf(data),
      data: Buffer.from(data),
      distribution: existingId ? entry.csvFiles.get(existingId)!.distribution : null,
    };
    entry.csvFiles.set(id, meta);
    // A replaced file keeps the holdings of the plot ids it still has.
    const held = entry.plotAssignments.get(id);
    if (held && plotKeys) {
      const keep = new Set(plotKeys);
      entry.plotAssignments.set(id, held.filter((a) => keep.has(a.plotKey)));
      for (const [key, r] of entry.references) {
        if (r.csvFileId === id && !keep.has(r.plotKey)) entry.references.delete(key);
      }
      entry.holdingsGeneration += 1;
    }
    return InMemoryStore.csvMeta(meta);
  }

  private static csvMeta(f: CsvFileEntry): CsvFile {
    return {
      id: f.id,
      filename: f.filename,
      checksum: f.checksum,
      plotCount: f.plotCount,
      distribution: f.distribution ? structuredClone(f.distribution) : null,
    };
  }

  async listCsvFiles(projectId: string): Promise<CsvFile[]> {
    const entry = this.projects.get(projectId);
    if (!entry) {
      return [];
    }
    // By name, character by character, as PostgresStore (ORDER BY filename COLLATE "C"): the order decides which file
    // sets the project's columns, which file a plot two files have is counted in, and the order plots are given in
    return [...entry.csvFiles.values()]
      .map((f) => InMemoryStore.csvMeta(f))
      .sort((a, b) => (a.filename < b.filename ? -1 : a.filename > b.filename ? 1 : 0));
  }

  async recountPlots(projectId: string, keyCount: number): Promise<void> {
    for (const file of this.projects.get(projectId)?.csvFiles.values() ?? []) {
      file.plotCount = plotCountOf(file.data, keyCount);
    }
  }

  async getCsvFile(projectId: string, csvFileId: string): Promise<(CsvFile & { data: Buffer }) | null> {
    const file = this.projects.get(projectId)?.csvFiles.get(csvFileId);
    if (!file) {
      return null;
    }
    return { ...InMemoryStore.csvMeta(file), data: file.data };
  }

  async setAssignments(projectId: string, assignments: Assignment[]): Promise<void> {
    const entry = this.requireProject(projectId);
    entry.assignments.clear();
    for (const a of assignments) {
      // Ignore pairs referencing unknown csv files, to keep the set consistent, and
      // divided files: their plots are given out one by one (plotAssignments).
      if (entry.csvFiles.has(a.csvFileId) && !entry.csvFiles.get(a.csvFileId)!.distribution) {
        entry.assignments.add(`${a.userId} ${a.csvFileId}`);
      }
    }
  }

  async listAssignments(projectId: string): Promise<AssignmentDetail[]> {
    const entry = this.projects.get(projectId);
    if (!entry) {
      return [];
    }
    const result: AssignmentDetail[] = [];
    for (const key of entry.assignments) {
      const [userId, csvFileId] = key.split(' ');
      const file = entry.csvFiles.get(csvFileId);
      const user = this.users.get(userId);
      result.push({
        userId,
        username: user?.username ?? userId,
        csvFileId,
        filename: file?.filename ?? csvFileId,
      });
    }
    return result;
  }

  async listAssignmentsForUser(projectId: string, userId: string): Promise<CsvFile[]> {
    const entry = this.projects.get(projectId);
    if (!entry) {
      return [];
    }
    const files: CsvFile[] = [];
    for (const key of entry.assignments) {
      const [assignedUserId, csvFileId] = key.split(' ');
      if (assignedUserId === userId) {
        const file = entry.csvFiles.get(csvFileId);
        if (file) {
          files.push({ id: file.id, filename: file.filename, checksum: file.checksum, plotCount: file.plotCount });
        }
      }
    }
    return files;
  }

  async isAssigned(projectId: string, csvFileId: string, userId: string): Promise<boolean> {
    return this.projects.get(projectId)?.assignments.has(`${userId} ${csvFileId}`) ?? false;
  }

  async addAssignment(projectId: string, csvFileId: string, userId: string): Promise<boolean> {
    const entry = this.projects.get(projectId);
    const file = entry?.csvFiles.get(csvFileId);
    if (!entry || !file || file.distribution) return false;
    entry.assignments.add(`${userId} ${csvFileId}`);
    return true;
  }

  async claimUnheldPlots(projectId: string, csvFileId: string, userId: string, candidates: readonly string[], count: number): Promise<number | 'whole_assigned' | 'not_found'> {
    const entry = this.projects.get(projectId);
    const file = entry?.csvFiles.get(csvFileId);
    if (!entry || !file) return 'not_found';
    if (!file.distribution) {
      if ([...entry.assignments].some((a) => a.endsWith(` ${csvFileId}`))) return 'whole_assigned';
      file.distribution = { mode: 'manual' };
    }
    const plots = entry.plotAssignments.get(csvFileId) ?? [];
    const held = new Set(plots.map((a) => a.plotKey));
    const taken = candidates.filter((k) => !held.has(k)).slice(0, Math.max(0, count));
    entry.plotAssignments.set(csvFileId, [...plots, ...taken.map((plotKey) => ({ plotKey, userId, overlap: false }))]);
    entry.holdingsGeneration += 1;
    return taken.length;
  }

  async setDivisions(projectId: string, divisions: readonly { csvFileId: string; distribution: StoredDistribution; plots: PlotAssignment[] }[]): Promise<void> {
    // No await in between: nothing else runs before the last file is written
    for (const d of divisions) this.applyDivision(projectId, d.csvFileId, d.distribution, d.plots);
  }

  async setDivision(
    projectId: string,
    csvFileId: string,
    distribution: StoredDistribution | null,
    plots: PlotAssignment[],
    read?: readonly PlotAssignment[],
  ): Promise<void> {
    this.applyDivision(projectId, csvFileId, distribution, plots, read);
  }

  private applyDivision(
    projectId: string,
    csvFileId: string,
    distribution: StoredDistribution | null,
    plots: PlotAssignment[],
    read?: readonly PlotAssignment[],
  ): void {
    const entry = this.requireProject(projectId);
    const file = entry.csvFiles.get(csvFileId);
    if (!file) {
      return;
    }
    file.distribution = distribution ? structuredClone(distribution) : null;
    entry.holdingsGeneration += 1;
    if (distribution) {
      // Reference plots (Task 14) keep their holdings as stored now (the Postgres store reads them under the lock).
      const refs = new Set([...entry.references.values()].filter((r) => r.csvFileId === csvFileId).map((r) => r.plotKey));
      if (refs.size > 0) {
        const kept = (entry.plotAssignments.get(csvFileId) ?? []).filter((a) => refs.has(a.plotKey));
        plots = [...plots.filter((a) => !refs.has(a.plotKey)), ...kept];
      }
      if (read) plots = [...plots, ...addedSinceRead(entry.plotAssignments.get(csvFileId) ?? [], read, plots)];
      entry.plotAssignments.set(csvFileId, plots.map((a) => ({ ...a })));
      for (const a of entry.assignments) {
        if (a.endsWith(` ${csvFileId}`)) {
          entry.assignments.delete(a);
        }
      }
    } else {
      entry.plotAssignments.delete(csvFileId);
      // Whole files hold no copies: their reference plots go too.
      for (const [key, r] of entry.references) {
        if (r.csvFileId === csvFileId) entry.references.delete(key);
      }
    }
  }

  async listPlotAssignments(projectId: string, csvFileId: string): Promise<PlotAssignment[]> {
    return (this.projects.get(projectId)?.plotAssignments.get(csvFileId) ?? []).map((a) => ({ ...a }));
  }

  private static emptySampling(): SamplingState & { active: boolean; lastMarkedAt: number | null } {
    return { rule: null, dueSince: null, lastAutoDrawAt: null, lastDraw: null, lastCheckedAt: null, active: false, lastMarkedAt: null };
  }

  async getSampling(projectId: string): Promise<SamplingState> {
    const s = this.projects.get(projectId)?.sampling ?? InMemoryStore.emptySampling();
    return structuredClone({ rule: s.rule, dueSince: s.dueSince, lastAutoDrawAt: s.lastAutoDrawAt, lastDraw: s.lastDraw, lastCheckedAt: s.lastCheckedAt });
  }

  async setSamplingRule(projectId: string, rule: SamplingRule, active: boolean): Promise<void> {
    const entry = this.requireProject(projectId);
    const s = entry.sampling ?? InMemoryStore.emptySampling();
    entry.sampling = { ...s, rule: structuredClone(rule), active, dueSince: active ? s.dueSince : null };
  }

  async claimSamplingDraw(projectId: string, q: { now: number; markDue: boolean; minIntervalMs: number }): Promise<boolean> {
    const s = this.projects.get(projectId)?.sampling;
    if (!s?.active) {
      return false;
    }
    const claim = (s.dueSince !== null || q.markDue) && (s.lastAutoDrawAt === null || s.lastAutoDrawAt <= q.now - q.minIntervalMs);
    if (q.markDue) {
      s.dueSince ??= q.now;
      s.lastMarkedAt = Math.max(s.lastMarkedAt ?? q.now, q.now);
    }
    if (claim) {
      s.lastAutoDrawAt = q.now;
    }
    return claim;
  }

  async addSampledCopies(
    projectId: string,
    copies: readonly SampledCopy[],
    drop: readonly { csvFileId: string; plotKey: string; userId: string }[],
    draw: SamplingDraw,
    dueBefore: number,
  ): Promise<SampledCopy[]> {
    const entry = this.requireProject(projectId);
    let changed = false;
    for (const d of drop) {
      const list = entry.plotAssignments.get(d.csvFileId);
      const i = list?.findIndex((a) => a.plotKey === d.plotKey && a.userId === d.userId && a.overlap && a.sampledAt !== undefined) ?? -1;
      if (list && i >= 0) {
        list.splice(i, 1);
        changed = true;
      }
    }
    const added: SampledCopy[] = [];
    for (const c of copies) {
      const file = entry.csvFiles.get(c.csvFileId);
      const list = entry.plotAssignments.get(c.csvFileId);
      if (!file?.distribution || !list || !this.memberships.has(InMemoryStore.memberId(projectId, c.userId))) {
        continue;
      }
      if (list.some((a) => a.plotKey === c.plotKey && (a.overlap || a.userId === c.userId))) {
        continue;
      }
      list.push({ plotKey: c.plotKey, userId: c.userId, overlap: true, sampledAt: draw.at });
      added.push({ ...c });
    }
    if (added.length > 0 || changed) {
      entry.holdingsGeneration += 1;
    }
    const s = entry.sampling ?? InMemoryStore.emptySampling();
    const count = (reason: SampledCopy['reason']) => added.filter((c) => c.reason === reason).length;
    entry.sampling = {
      ...s,
      // The last draw that added copies; every draw, empty ones too, is when it last looked.
      lastDraw: added.length > 0 ? { ...draw, drawn: added.length, firstN: count('firstN'), percent: count('percent') } : s.lastDraw,
      lastCheckedAt: draw.at,
      // Due ends only when nothing was marked due after the draw's inputs were read.
      dueSince: s.dueSince !== null && (s.lastMarkedAt ?? s.dueSince) <= dueBefore ? null : s.dueSince,
    };
    return added;
  }

  async listReferenceAnswers(projectId: string): Promise<ReferenceAnswer[]> {
    return [...(this.projects.get(projectId)?.referenceAnswers.values() ?? [])].map((r) => ({ ...r, answers: { ...r.answers } }));
  }

  async replacePeriodAnswers(projectId: string, label: string, rows: readonly Omit<PeriodAnswer, 'label'>[]): Promise<void> {
    const entry = this.requireProject(projectId);
    entry.periodAnswers.set(label, new Map(rows.map((r) => [r.plotKey, { ...r, label, answers: { ...r.answers } }])));
  }

  async listPeriodAnswers(projectId: string, label?: string): Promise<PeriodAnswer[]> {
    const periods = this.projects.get(projectId)?.periodAnswers;
    if (!periods) return [];
    const of = label === undefined ? [...periods.values()] : periods.has(label) ? [periods.get(label)!] : [];
    return of.flatMap((byPlot) => [...byPlot.values()].map((r) => ({ ...r, answers: { ...r.answers } })));
  }

  async getPlotPeriodAnswers(projectId: string, plotKey: string): Promise<PeriodAnswer[]> {
    const periods = this.projects.get(projectId)?.periodAnswers;
    const found = [...(periods?.values() ?? [])].map((byPlot) => byPlot.get(plotKey)).filter((r): r is PeriodAnswer => r !== undefined);
    return found.map((r) => ({ ...r, answers: { ...r.answers } })).sort((a, b) => a.savedAt - b.savedAt || a.label.localeCompare(b.label));
  }

  async getRepeatSettings(projectId: string): Promise<RepeatSettings | null> {
    return structuredClone(this.projects.get(projectId)?.repeatSettings ?? null);
  }

  async setRepeatSettings(projectId: string, settings: RepeatSettings): Promise<void> {
    this.requireProject(projectId).repeatSettings = structuredClone(settings);
  }

  async replaceReferenceAnswers(projectId: string, rows: readonly { plotKey: string; answers: Record<string, string> }[], at: number): Promise<void> {
    const entry = this.requireProject(projectId);
    entry.referenceAnswers = new Map(rows.map((r) => [r.plotKey, { plotKey: r.plotKey, answers: { ...r.answers }, uploadedAt: at }]));
    // The quality figures' version follows the set, as Postgres's trigger (033).
    entry.holdingsGeneration += 1;
  }

  async listReferencePlots(projectId: string): Promise<ReferencePlot[]> {
    const entry = this.projects.get(projectId);
    const result: ReferencePlot[] = [];
    for (const r of entry?.references.values() ?? []) {
      const user = this.users.get(r.assessorUserId);
      if (entry!.csvFiles.get(r.csvFileId)?.distribution && user) result.push({ ...r, assessor: user.username });
    }
    return result;
  }

  async changeReferencePlots(projectId: string, change: ReferenceChange): Promise<ReferenceChangeResult> {
    const entry = this.requireProject(projectId);
    const key = (csvFileId: string, plotKey: string) => `${csvFileId} ${plotKey}`;
    const isMember = (userId: string) => this.memberships.has(InMemoryStore.memberId(projectId, userId));
    const result: ReferenceChangeResult = { unmarked: 0, marked: 0, copiesAdded: 0, copiesDropped: 0 };
    for (const u of change.unmark) {
      if (entry.references.delete(key(u.csvFileId, u.plotKey))) result.unmarked += 1;
    }
    for (const d of change.dropCopies) {
      const list = entry.plotAssignments.get(d.csvFileId);
      const i = list?.findIndex((a) => a.plotKey === d.plotKey && a.userId === d.userId && a.overlap) ?? -1;
      if (list && i >= 0) {
        list.splice(i, 1);
        result.copiesDropped += 1;
      }
    }
    for (const m of change.mark) {
      const list = entry.plotAssignments.get(m.csvFileId);
      if (!entry.csvFiles.get(m.csvFileId)?.distribution || !list || !isMember(m.assessorUserId)) continue;
      const k = key(m.csvFileId, m.plotKey);
      const before = entry.references.get(k);
      entry.references.set(k, {
        csvFileId: m.csvFileId,
        plotKey: m.plotKey,
        assessorUserId: m.assessorUserId,
        addedAt: before?.addedAt ?? change.at,
        addedBy: before?.addedBy ?? change.by,
      });
      result.marked += 1;
      // The assessor holds it as main; everyone else holding it there keeps a copy (no longer drawn).
      let held = false;
      for (const a of list) {
        if (a.plotKey !== m.plotKey) continue;
        a.overlap = a.userId !== m.assessorUserId;
        held ||= a.userId === m.assessorUserId;
        delete a.sampledAt;
      }
      if (!held) list.push({ plotKey: m.plotKey, userId: m.assessorUserId, overlap: false });
    }
    for (const c of change.addCopies) {
      const ref = entry.references.get(key(c.csvFileId, c.plotKey));
      const list = entry.plotAssignments.get(c.csvFileId);
      if (!ref || !list || !entry.csvFiles.get(c.csvFileId)?.distribution || ref.assessorUserId === c.userId || !isMember(c.userId)) continue;
      if (list.some((a) => a.plotKey === c.plotKey && a.userId === c.userId)) continue;
      list.push({ plotKey: c.plotKey, userId: c.userId, overlap: true });
      result.copiesAdded += 1;
    }
    if (result.unmarked + result.marked + result.copiesAdded + result.copiesDropped > 0) entry.holdingsGeneration += 1;
    return result;
  }

  async listPlotHoldings(projectId: string, userId: string): Promise<({ csvFileId: string } & UserPlots)[]> {
    const entry = this.projects.get(projectId);
    if (!entry) {
      return [];
    }
    const result: ({ csvFileId: string; filename: string } & UserPlots)[] = [];
    for (const [csvFileId, list] of entry.plotAssignments) {
      const file = entry.csvFiles.get(csvFileId);
      const mine = list.filter((a) => a.userId === userId);
      if (file?.distribution && mine.length > 0) {
        result.push({
          csvFileId,
          filename: file.filename,
          plotKeys: mine.map((a) => a.plotKey),
          copyKeys: mine.filter((a) => a.overlap).map((a) => a.plotKey),
        });
      }
    }
    return result
      .sort((a, b) => (a.filename < b.filename ? -1 : a.filename > b.filename ? 1 : 0))
      .map(({ csvFileId, plotKeys, copyKeys }) => ({ csvFileId, plotKeys, copyKeys }));
  }

  async listDividedHoldings(projectId: string): Promise<PlotAssignment[]> {
    const entry = this.projects.get(projectId);
    const result: PlotAssignment[] = [];
    for (const [csvFileId, list] of entry?.plotAssignments ?? []) {
      if (entry!.csvFiles.get(csvFileId)?.distribution) {
        for (const a of list) {
          result.push({ plotKey: a.plotKey, userId: a.userId, overlap: a.overlap });
        }
      }
    }
    return result;
  }

  async listPlotHolders(projectId: string, csvFileIds: readonly string[], plotKeys: readonly string[]): Promise<(PlotAssignment & { csvFileId: string })[]> {
    const entry = this.projects.get(projectId);
    const keys = new Set(plotKeys);
    const result: (PlotAssignment & { csvFileId: string })[] = [];
    for (const csvFileId of new Set(csvFileIds)) {
      for (const a of entry?.plotAssignments.get(csvFileId) ?? []) {
        if (keys.has(a.plotKey)) result.push({ csvFileId, plotKey: a.plotKey, userId: a.userId, overlap: a.overlap });
      }
    }
    return result;
  }

  async countPlotHolders(projectId: string): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    for (const [csvFileId, list] of this.projects.get(projectId)?.plotAssignments ?? []) {
      if (this.projects.get(projectId)!.csvFiles.get(csvFileId)?.distribution) {
        result.set(csvFileId, new Set(list.map((a) => a.userId)).size);
      }
    }
    return result;
  }

  async listUserPlots(projectId: string, csvFileId: string, userId: string): Promise<UserPlots> {
    const entry = this.projects.get(projectId);
    if (!entry?.csvFiles.get(csvFileId)?.distribution) {
      return { plotKeys: [], copyKeys: [] };
    }
    const mine = (entry.plotAssignments.get(csvFileId) ?? []).filter((a) => a.userId === userId);
    return { plotKeys: mine.map((a) => a.plotKey), copyKeys: mine.filter((a) => a.overlap).map((a) => a.plotKey) };
  }

  // --- Quality review ---

  async qualityVersion(projectId: string): Promise<string> {
    const entry = this.projects.get(projectId);
    return entry ? `${entry.records.size}:${entry.recordsGeneration}:${entry.holdingsGeneration}` : '';
  }

  recordsSource(): { databaseUrl: string } | null {
    return null;
  }

  async getQualitySettings(projectId: string): Promise<QualitySettings> {
    const settings = this.projects.get(projectId)?.qualitySettings;
    return settings ? structuredClone(settings) : { margins: {} };
  }

  async setQualitySettings(projectId: string, settings: QualitySettings): Promise<void> {
    this.requireProject(projectId).qualitySettings = structuredClone(settings);
  }

  async patchQualitySettings(projectId: string, patch: Partial<QualitySettings>): Promise<QualitySettings> {
    const entry = this.requireProject(projectId);
    entry.qualitySettings = structuredClone({ margins: {}, ...(entry.qualitySettings ?? {}), ...patch });
    return structuredClone(entry.qualitySettings);
  }

  async isAiEnabled(projectId: string): Promise<boolean> {
    return this.projects.get(projectId)?.aiEnabled ?? false;
  }

  async setAiEnabled(projectId: string, enabled: boolean): Promise<void> {
    this.requireProject(projectId).aiEnabled = enabled;
  }

  async listQualityDecisions(projectId: string): Promise<QualityDecision[]> {
    const entry = this.projects.get(projectId);
    return [...(entry?.decisions ?? [])]
      .map(([plot, d]) => this.decisionOf(plot, d))
      .sort((a, b) => (a.plot < b.plot ? -1 : a.plot > b.plot ? 1 : 0));
  }

  async setQualityDecision(
    projectId: string,
    plot: string,
    decision: DecisionKind,
    comment: string | null,
    userId: string | null,
    seen: { operator: string; hash: number; full?: number }[] | null = null,
  ): Promise<QualityDecision> {
    const entry = this.requireProject(projectId);
    const stored: StoredDecision = { decision, comment, decidedBy: this.requireUserOrNull(userId), decidedAt: Date.now(), seen: seen ? structuredClone(seen) : null, batch: null };
    entry.decisions.set(plot, stored);
    return this.decisionOf(plot, stored);
  }

  async addQualityDecisions(
    projectId: string,
    decisions: readonly { plot: string; decision: DecisionKind; seen: { operator: string; hash: number; full?: number }[] | null }[],
    comment: string | null,
    userId: string | null,
    batch: string,
    options?: { replace?: boolean },
  ): Promise<string[]> {
    const entry = this.requireProject(projectId);
    const decidedBy = this.requireUserOrNull(userId);
    const decidedAt = Date.now();
    const added: string[] = [];
    for (const d of decisions) {
      if (entry.decisions.has(d.plot) && !options?.replace) continue;
      entry.decisions.set(d.plot, { decision: d.decision, comment, decidedBy, decidedAt, seen: d.seen ? structuredClone(d.seen) : null, batch });
      added.push(d.plot);
    }
    return added;
  }

  async listCorrections(projectId: string, options: { withRecords?: boolean | 'summary' } = {}): Promise<QualityCorrection[]> {
    const entry = this.projects.get(projectId);
    if (!entry) return [];
    const name = (id: string | null) => (id ? (this.users.get(id)?.username ?? null) : null);
    return [...entry.corrections]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([plot, c]) => ({
        plot,
        assignedTo: c.assignedTo,
        assignedToName: name(c.assignedTo),
        assignedBy: name(c.assignedBy),
        assignedAt: c.assignedAt,
        correctedBy: name(c.correctedBy),
        correctedAt: c.correctedAt,
        baseOperator: c.baseOperator,
        recordKey: c.recordKey,
        ...(options.withRecords ? { xml: options.withRecords === 'summary' ? null : c.xml, summary: c.summary ? { ...c.summary } : null } : {}),
      }));
  }

  async assignCorrections(projectId: string, assignments: readonly { plot: string; userId: string | null }[], by: string | null, at: number): Promise<void> {
    const entry = this.requireProject(projectId);
    for (const a of assignments) {
      const before = entry.corrections.get(a.plot);
      entry.corrections.set(a.plot, {
        correctedBy: null,
        correctedAt: null,
        baseOperator: null,
        recordKey: null,
        xml: null,
        summary: null,
        ...before,
        assignedTo: a.userId,
        assignedBy: by,
        assignedAt: at,
      });
    }
  }

  async saveCorrection(
    projectId: string,
    plot: string,
    userId: string,
    correction: { recordKey: string; xml: string; summary: Record<string, string>; baseOperator: string | null; at: number },
  ): Promise<'saved' | 'not_assigned'> {
    const c = this.projects.get(projectId)?.corrections.get(plot);
    if (!c || c.assignedTo !== userId) return 'not_assigned';
    Object.assign(c, { correctedBy: userId, correctedAt: correction.at, baseOperator: correction.baseOperator, recordKey: correction.recordKey, xml: correction.xml, summary: { ...correction.summary } });
    return 'saved';
  }

  async deleteQualityDecision(projectId: string, plot: string): Promise<boolean> {
    return this.projects.get(projectId)?.decisions.delete(plot) ?? false;
  }

  async listGuidanceNotes(projectId: string): Promise<GuidanceNote[]> {
    const entry = this.projects.get(projectId);
    // By question, then pair, as Postgres orders them (code-point order).
    const keyOf = (n: GuidanceNote) => [n.questionKey, n.firstValue ?? '', n.checkValue ?? '', n.id];
    return [...(entry?.notes.values() ?? [])]
      .map((n) => this.noteOf(n))
      .sort((a, b) => {
        const x = keyOf(a);
        const y = keyOf(b);
        for (let i = 0; i < x.length; i++) {
          if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
        }
        return 0;
      });
  }

  async createGuidanceNote(projectId: string, note: GuidanceNoteInput, userId: string | null): Promise<GuidanceNote> {
    const entry = this.requireProject(projectId);
    const stored: StoredNote = { ...InMemoryStore.noteInput(note), id: randomUUID(), updatedBy: this.requireUserOrNull(userId), updatedAt: Date.now() };
    entry.notes.set(stored.id, stored);
    return this.noteOf(stored);
  }

  async updateGuidanceNote(projectId: string, id: string, note: GuidanceNoteInput, userId: string | null): Promise<GuidanceNote | null> {
    const entry = this.projects.get(projectId);
    if (!entry?.notes.has(id)) {
      return null;
    }
    const stored: StoredNote = { ...InMemoryStore.noteInput(note), id, updatedBy: this.requireUserOrNull(userId), updatedAt: Date.now() };
    entry.notes.set(id, stored);
    return this.noteOf(stored);
  }

  async deleteGuidanceNote(projectId: string, id: string): Promise<boolean> {
    return this.projects.get(projectId)?.notes.delete(id) ?? false;
  }

  private static noteInput(n: GuidanceNoteInput): GuidanceNoteInput {
    return { questionKey: n.questionKey, firstValue: n.firstValue, checkValue: n.checkValue, text: n.text };
  }

  async startAiRun(projectId: string, start: AiRunStart, w: AiRunWindow): Promise<AiRunStartResult> {
    const entry = this.requireProject(projectId);
    this.requireUserOrNull(start.startedBy);
    const coordinated = start.startedBy ? await this.countCoordinatedProjects(start.startedBy) : 0;
    // From here to the push nothing awaits, so no other start can come between the checks and the insert (the lock in Postgres).
    this.failStale(entry, w.staleBefore, AI_INTERRUPTED.code, AI_INTERRUPTED.message, w.now);
    const runs = entry.aiRuns;
    const limit = aiLimitReached(
      start.kind,
      {
        running: runs.some((r) => r.status === 'running'),
        reportsToday: runs.filter((r) => r.kind === 'report' && r.status === 'done' && r.startedAt >= w.dayStart).length,
        answersToday: runs.filter((r) => r.kind !== 'report' && (r.status === 'done' || r.status === 'refused') && r.startedAt >= w.dayStart).length,
        tokensThisMonth: runs.filter((r) => r.startedAt >= w.monthStart).reduce((n, r) => n + r.inputTokens + r.outputTokens, 0),
      },
      w,
    );
    if (limit) {
      return { ok: false, limit };
    }
    // The person's month across projects, deleted ones included (ai_token_ledger, migration 034)
    if (start.startedBy) {
      const used = this.aiTokenLedger.get(`${start.startedBy} ${monthOf(w.monthStart)}`) ?? 0;
      if (personOverMonth(used, coordinated, w)) {
        return { ok: false, limit: 'monthly' };
      }
    }
    const run: AiRunRow = {
      id: randomUUID(),
      kind: start.kind,
      status: 'running',
      startedBy: start.startedBy,
      startedAt: w.now,
      finishedAt: null,
      model: start.model,
      inputTokens: 0,
      outputTokens: 0,
      parentRun: start.parentRun ?? null,
      findingIndex: start.findingIndex ?? null,
      action: start.action ?? null,
      errorCode: null,
      toolCalls: [],
      result: null,
      error: null,
      question: start.question ?? null,
      questionNames: start.questionNames ?? null,
    };
    runs.push(run);
    return { ok: true, run: this.aiRunOf(run) };
  }

  async updateAiRun(projectId: string, runId: string, progress: AiRunProgress): Promise<void> {
    const run = this.projects.get(projectId)?.aiRuns.find((r) => r.id === runId);
    if (run?.status === 'running') {
      Object.assign(run, structuredClone({ inputTokens: progress.inputTokens, outputTokens: progress.outputTokens, toolCalls: progress.toolCalls, ...('result' in progress ? { result: progress.result ?? null } : {}) }));
    }
  }

  async finishAiRun(projectId: string, runId: string, end: AiRunEnd): Promise<boolean> {
    const run = this.projects.get(projectId)?.aiRuns.find((r) => r.id === runId);
    if (run?.status !== 'running') {
      return false;
    }
    Object.assign(run, structuredClone(end));
    this.spend(run);
    return true;
  }

  /** Adds an ended run's tokens to its starter's month (ai_token_ledger): once, as it leaves 'running'. */
  private spend(run: AiRunRow): void {
    const tokens = run.inputTokens + run.outputTokens;
    if (run.startedBy && tokens > 0) {
      const key = `${run.startedBy} ${monthOf(run.startedAt)}`;
      this.aiTokenLedger.set(key, (this.aiTokenLedger.get(key) ?? 0) + tokens);
    }
  }

  async failStaleAiRuns(projectId: string, before: number, code: string, message: string, now: number): Promise<number> {
    const entry = this.projects.get(projectId);
    return entry ? this.failStale(entry, before, code, message, now) : 0;
  }

  async listAiRuns(projectId: string, limit: number, options: { exceptViews?: boolean; kind?: AiRunSummary['kind'] } = {}): Promise<AiRunSummary[]> {
    const runs = this.projects.get(projectId)?.aiRuns ?? [];
    return runs
      .filter((r) => !options.exceptViews || (r.kind !== 'views' && r.kind !== 'survey' && r.kind !== 'survey_review'))
      .filter((r) => options.kind === undefined || r.kind === options.kind)
      .reverse()
      .slice(0, limit)
      .map((r) => {
        const { toolCalls: _t, result: _r, error: _e, question: _q, questionNames: _n, ...summary } = this.aiRunOf(r);
        return summary;
      });
  }

  async getAiRun(projectId: string, runId: string): Promise<AiRunRow | null> {
    const run = this.projects.get(projectId)?.aiRuns.find((r) => r.id === runId);
    return run ? this.aiRunOf(run) : null;
  }

  async aiUsageSince(from: number): Promise<AiUsage[]> {
    const out: AiUsage[] = [];
    for (const [projectId, entry] of this.projects) {
      const runs = entry.aiRuns.filter((r) => r.startedAt >= from);
      if (runs.length === 0) {
        continue;
      }
      out.push({
        projectId,
        runs: runs.length,
        reports: runs.filter((r) => r.kind === 'report').length,
        followUps: runs.filter((r) => r.kind === 'follow_up').length,
        questions: runs.filter((r) => r.kind === 'question').length,
        failed: runs.filter((r) => r.status === 'failed').length,
        refused: runs.filter((r) => r.status === 'refused').length,
        inputTokens: runs.reduce((n, r) => n + r.inputTokens, 0),
        outputTokens: runs.reduce((n, r) => n + r.outputTokens, 0),
      });
    }
    return out.sort((a, b) => (a.projectId < b.projectId ? -1 : a.projectId > b.projectId ? 1 : 0));
  }

  // --- Activity data ---

  async putRecordsWithEvents(projectId: string, items: RecordUpload[]): Promise<boolean[]> {
    // One after the other, each seeing the ones before: what the transaction of the Postgres store does
    const stored: boolean[] = [];
    for (const item of items) stored.push(await this.putRecordWithEvent(projectId, item.recordKey, item.operator, item.apply));
    return stored;
  }

  async putRecordWithEvent(
    projectId: string,
    recordKey: string,
    operator: string,
    apply: (existing: RecordRow | null, submittedBefore: boolean) => { row: RecordRow; event: RecordEventInput | null } | null,
  ): Promise<boolean> {
    // No await between the read and the writes: atomic, as the transaction in Postgres.
    const entry = this.requireProject(projectId);
    const existing = entry.records.get(InMemoryStore.recordId(recordKey, operator)) ?? null;
    const submittedBefore = entry.recordEvents.some(
      (e) => e.recordKey === recordKey && e.operator === operator && (e.change === 'submitted' || e.change === 'resubmitted'),
    );
    const out = apply(existing ? { ...existing } : null, submittedBefore);
    if (out === null) {
      return false;
    }
    entry.records.set(InMemoryStore.recordId(out.row.recordKey, out.row.operator), { ...out.row, projectId });
    entry.recordsGeneration += 1;
    if (out.event) {
      entry.recordEvents.push({ ...out.event, summary: out.event.summary ? { ...out.event.summary } : null, id: String(this.nextEventId++) });
    }
    return true;
  }

  async appendRecordEvent(event: RecordEventInput): Promise<void> {
    const entry = this.requireProject(event.projectId);
    entry.recordEvents.push({ ...event, summary: event.summary ? { ...event.summary } : null, id: String(this.nextEventId++) });
  }

  async listRecordEvents(projectId: string, q: RecordEventQuery): Promise<RecordEvent[]> {
    checkCursor(q.before, q);
    const events = this.projects.get(projectId)?.recordEvents ?? [];
    return events
      .filter(
        (e) =>
          e.modifiedOn >= q.from &&
          e.modifiedOn < q.to &&
          (q.operator === undefined || e.operator === q.operator) &&
          (q.changes === undefined || q.changes.includes(e.change)) &&
          (q.before === undefined || isBefore(e.modifiedOn, e.id, q.before)),
      )
      .sort((x, y) => y.modifiedOn - x.modifiedOn || Number(y.id) - Number(x.id))
      .slice(0, q.limit)
      .map((e) => ({ ...e, summary: e.summary ? { ...e.summary } : null }));
  }

  async recordEventCounts(projectId: string, q: { from: number; to: number }): Promise<RecordEventCount[]> {
    const counts = new Map<string, RecordEventCount>();
    for (const e of this.projects.get(projectId)?.recordEvents ?? []) {
      if (e.modifiedOn < q.from || e.modifiedOn >= q.to) continue;
      const at = Math.floor(e.modifiedOn / QUARTER_HOUR_MS) * QUARTER_HOUR_MS;
      const key = `${e.operator}\u0000${e.change}\u0000${at}`;
      const c = counts.get(key);
      if (c) c.count += 1;
      else counts.set(key, { operator: e.operator, change: e.change, at, count: 1 });
    }
    return [...counts.values()].sort((a, b) => a.at - b.at || (a.operator < b.operator ? -1 : a.operator > b.operator ? 1 : 0) || (a.change < b.change ? -1 : a.change > b.change ? 1 : 0));
  }

  async touchMemberActivity(projectId: string, userId: string, patch: MemberActivityPatch): Promise<void> {
    const entry = this.projects.get(projectId);
    if (!entry || !this.memberships.has(InMemoryStore.memberId(projectId, userId))) {
      return;
    }
    const a: MemberActivity = entry.memberActivity.get(userId) ?? {
      userId,
      lastSeenAt: null,
      lastSyncAt: null,
      lastPlotsDownloadAt: null,
      lastCepDownloadAt: null,
      syncsCount: 0,
      recordsReceived: 0,
      clientAgent: null,
    };
    const later = (stored: number | null, given: number | undefined) =>
      given === undefined ? stored : stored === null ? given : Math.max(stored, given);
    a.lastSeenAt = later(a.lastSeenAt, patch.lastSeenAt);
    a.lastSyncAt = later(a.lastSyncAt, patch.lastSyncAt);
    a.lastPlotsDownloadAt = later(a.lastPlotsDownloadAt, patch.lastPlotsDownloadAt);
    a.lastCepDownloadAt = later(a.lastCepDownloadAt, patch.lastCepDownloadAt);
    a.syncsCount += patch.syncs ?? 0;
    a.recordsReceived += patch.recordsReceived ?? 0;
    if (patch.clientAgent !== undefined) a.clientAgent = patch.clientAgent;
    entry.memberActivity.set(userId, a);
  }

  async listMemberActivity(projectId: string): Promise<MemberActivity[]> {
    const activity = this.projects.get(projectId)?.memberActivity ?? new Map<string, MemberActivity>();
    return [...activity.values()].map((a) => ({ ...a })).sort((x, y) => (x.userId < y.userId ? -1 : x.userId > y.userId ? 1 : 0));
  }

  async unsentDelays(projectId: string, since: number): Promise<{ operator: string; medianMs: number; uploads: number }[]> {
    const waits = new Map<string, number[]>();
    for (const e of this.projects.get(projectId)?.recordEvents ?? []) {
      if (e.change !== 'deleted' && e.receivedAt >= since) {
        const list = waits.get(e.operator) ?? [];
        list.push(e.receivedAt - e.modifiedOn);
        waits.set(e.operator, list);
      }
    }
    // As Postgres's percentile_cont(0.5): the middle one, or halfway between the two middle ones.
    return [...waits]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([operator, list]) => {
        list.sort((a, b) => a - b);
        const mid = (list.length - 1) / 2;
        return { operator, medianMs: (list[Math.floor(mid)] + list[Math.ceil(mid)]) / 2, uploads: list.length };
      });
  }

  async getProgressSettings(projectId: string): Promise<ProgressSettings> {
    return { ...(this.projects.get(projectId)?.progressSettings ?? DEFAULT_PROGRESS_SETTINGS) };
  }

  async setProgressSettings(projectId: string, settings: ProgressSettings): Promise<void> {
    this.requireProject(projectId).progressSettings = { ...settings };
  }

  async getAnalysisViews(projectId: string): Promise<SharedAnalysisView[]> {
    return structuredClone(this.projects.get(projectId)?.analysisViews ?? []);
  }

  async setAnalysisViews(projectId: string, views: SharedAnalysisView[]): Promise<void> {
    this.requireProject(projectId).analysisViews = structuredClone(views);
  }

  async getAnalysisReports(projectId: string): Promise<AnalysisReport[]> {
    return structuredClone(this.projects.get(projectId)?.analysisReports ?? []);
  }

  async changeAnalysisReports(projectId: string, change: (reports: AnalysisReport[]) => AnalysisReport[] | null): Promise<AnalysisReport[]> {
    const project = this.requireProject(projectId);
    const next = change(structuredClone(project.analysisReports));
    if (next) project.analysisReports = structuredClone(next);
    return structuredClone(project.analysisReports);
  }

  async getUncertaintySettings(projectId: string): Promise<UncertaintySettings | null> {
    return structuredClone(this.projects.get(projectId)?.uncertaintySettings ?? null);
  }

  async setUncertaintySettings(projectId: string, settings: UncertaintySettings): Promise<void> {
    this.requireProject(projectId).uncertaintySettings = structuredClone(settings);
  }

  async getAreaSettings(projectId: string): Promise<AreaSettings | null> {
    return structuredClone(this.projects.get(projectId)?.areaSettings ?? null);
  }

  async setAreaSettings(projectId: string, settings: AreaSettings | null): Promise<void> {
    this.requireProject(projectId).areaSettings = structuredClone(settings);
  }

  async getCeoShapes(projectId: string): Promise<CeoShapesJob | null> {
    return structuredClone(this.projects.get(projectId)?.ceoShapes ?? null);
  }

  async setCeoShapes(projectId: string, job: CeoShapesJob): Promise<void> {
    this.requireProject(projectId).ceoShapes = structuredClone(job);
  }

  async appendAudit(projectId: string, input: AuditInput): Promise<void> {
    const entry = this.requireProject(projectId);
    entry.audit.push({
      id: String(this.nextEventId++),
      projectId,
      at: Date.now(),
      actorUserId: this.requireUserOrNull(input.actorUserId),
      action: input.action,
      details: { ...input.details },
    });
  }

  async listAudit(projectId: string, q: AuditQuery): Promise<AuditEntry[]> {
    checkCursor(q.before, q);
    const audit = this.projects.get(projectId)?.audit ?? [];
    return audit
      .filter(
        (e) =>
          (q.actor === undefined || e.actorUserId === q.actor) &&
          (q.action === undefined || e.action === q.action) &&
          (q.actions === undefined || q.actions.includes(e.action)) &&
          (q.from === undefined || e.at >= q.from) &&
          (q.to === undefined || e.at < q.to) &&
          (q.before === undefined || isBefore(e.at, e.id, q.before)),
      )
      .sort((x, y) => y.at - x.at || Number(y.id) - Number(x.id))
      .slice(0, q.limit)
      .map((e) => ({ ...e, details: { ...e.details }, actor: this.usernameOf(e.actorUserId) }));
  }

  async listAttentionReads(projectId: string, userId: string): Promise<string[]> {
    return [...(this.projects.get(projectId)?.attentionReads.get(userId) ?? [])].sort();
  }

  async setAttentionReads(projectId: string, userId: string, keys: readonly string[]): Promise<void> {
    const entry = this.projects.get(projectId);
    if (!entry || !this.memberships.has(InMemoryStore.memberId(projectId, userId))) return;
    entry.attentionReads.set(userId, new Set(keys));
  }

  private failStale(entry: ProjectEntry, before: number, code: string, message: string, now: number): number {
    let n = 0;
    for (const r of entry.aiRuns) {
      if (r.status === 'running' && r.startedAt < before) {
        Object.assign(r, { status: 'failed', errorCode: code, error: message, finishedAt: now });
        this.spend(r);
        n++;
      }
    }
    return n;
  }

  /** A copy, with the username of who started it. */
  private aiRunOf(r: AiRunRow): AiRunRow {
    return { ...structuredClone(r), startedBy: this.usernameOf(r.startedBy) };
  }

  private decisionOf(plot: string, d: StoredDecision): QualityDecision {
    return { plot, decision: d.decision, comment: d.comment, decidedBy: this.usernameOf(d.decidedBy), decidedAt: d.decidedAt, seen: d.seen ? structuredClone(d.seen) : null, batch: d.batch ?? null };
  }

  private noteOf(n: StoredNote): GuidanceNote {
    return { ...InMemoryStore.noteInput(n), id: n.id, updatedBy: this.usernameOf(n.updatedBy), updatedAt: n.updatedAt };
  }

  private usernameOf(userId: string | null): string | null {
    return userId === null ? null : (this.users.get(userId)?.username ?? null);
  }

  /** As the users foreign key in Postgres: a maker who is not a user is refused. */
  private requireUserOrNull(userId: string | null): string | null {
    if (userId !== null && !this.users.has(userId)) {
      throw new Error(`Unknown user ${userId}`);
    }
    return userId;
  }

  async close(): Promise<void> {
    this.projects.clear();
    this.tokens.clear();
    this.users.clear();
    this.usersByName.clear();
    this.sessions.clear();
    this.sessionCreatedAt.clear();
    this.aiTokenLedger.clear();
    this.userCreatedAt.clear();
    this.userLastActiveAt.clear();
    this.userDisabledBy.clear();
    this.memberships.clear();
    this.invites.clear();
    this.offers.clear();
    this.resets.clear();
    this.settings = { ...DEFAULT_SETTINGS };
  }

  private requireProject(projectId: string): ProjectEntry {
    const entry = this.projects.get(projectId);
    if (!entry) {
      throw new Error(`Unknown project ${projectId}`);
    }
    return entry;
  }
}

/** record_events are counted by quarter of an hour (recordEventCounts). */
const QUARTER_HOUR_MS = 900_000;

/** Whether (at, id) comes after the cursor in a newest-first list (as Postgres's row comparison). */
function isBefore(at: number, id: string, cursor: EventCursor): boolean {
  return at < cursor.at || (at === cursor.at && Number(id) < Number(cursor.id));
}

/** An invite still usable: not revoked, not expired, uses left. */
function isOpen(e: InviteEntry, now: number): boolean {
  return e.revokedAt === null && (e.expiresAt === null || e.expiresAt >= now) && e.usedCount < e.maxUses;
}

/** Thrown by createUser when the username is already registered. */
export class UsernameTakenError extends Error {
  constructor(username: string) {
    super(`Username already taken: ${username}`);
    this.name = 'UsernameTakenError';
  }
}
