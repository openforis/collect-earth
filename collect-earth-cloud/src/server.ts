import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGunzip } from 'node:zlib';
import fastifyStatic from '@fastify/static';
import { trustProxyOf } from './trustProxy.js';
import Fastify, { LogController, type FastifyBaseLogger, type FastifyInstance, type FastifyReply, type FastifyRequest, type RawRequestDefaultExpression } from 'fastify';
import type { Bindings, ChildLoggerOptions } from 'pino';
import { generateSetupCode } from './accountRules.js';
import { ActivityRecorder, registerActivity } from './activity.js';
import { registerCompression } from './compress.js';
import type { AiClient } from './ai/client.js';
import { createFakeClient } from './ai/fake.js';
import { createGeminiClient } from './ai/gemini.js';
import { AiRunService, type AiRunServiceOptions } from './ai/service.js';
import { DEFAULT_AI_MODEL, type Config } from './config.js';
import { QualityService, QualityWorker } from './qualityService.js';
import { RateLimiter } from './rateLimit.js';
import { redactUrl, redactUrlsIn, requestSerializer } from './logRedact.js';
import { logFormatters, MESSAGE_KEY, traceFields, whoOf } from './cloudLog.js';
import { mailerFrom, type Mailer } from './mail.js';
import type { KeySource } from './oidc.js';
import { ServerCounters } from './serverCounters.js';
import type { Store } from './store/store.js';
import { registerActivityRoutes } from './routes/activity.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerServerOpsRoutes } from './routes/serverOps.js';
import { telemetry } from './telemetry.js';
import { registerAiRoutes } from './routes/ai.js';
import { registerAssignmentRoutes, setServedCacheMb } from './routes/assignments.js';
import { registerProjectDivisionRoutes } from './routes/projectDivision.js';
import { setParsedCacheMb } from './plotFileCache.js';
import { twoFactorKey } from './twoFactor.js';
import { checkTwoFactorKeys } from './twoFactorCheck.js';
import { registerTwoFactorRoutes } from './routes/twoFactor.js';
import { registerFormerMemberRoutes } from './routes/formerMembers.js';
import { ErrorLog } from './errorLog.js';
import { alertForChannel, OwnerAlerts, ownerNotifier, thresholdsOf } from './ownerAlerts.js';
import { parseWebhookUrl, postWebhook, type Fetch } from './alertWebhook.js';
import { logServerAction } from './serverActivity.js';
import { requirePlatformAdmin } from './plugins/projectAuth.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerPlatformRoutes, setProjectFilesCacheMb } from './routes/platform.js';
import { registerOfferRoutes } from './routes/offers.js';
import { ProjectStateCache } from './projectState.js';
import { registerPeopleRoutes } from './routes/people.js';
import { registerTimeSpentRoutes } from './routes/timeSpent.js';
import { registerAnalysisRoutes } from './routes/analysis.js';
import { registerUncertaintyRoutes } from './routes/uncertainty.js';
import { registerAreaRoutes } from './routes/areas.js';
import { registerIpccRoutes } from './routes/ipcc.js';
import { PlotPlaceReader } from './routes/plotPlaces.js';
import { PlotIndexCache, registerPlotSearchRoutes } from './routes/plotSearch.js';
import { registerPlotsGeoRoutes } from './routes/plotsGeo.js';
import { registerProgressRoutes } from './routes/progress.js';
import { registerBackupImportRoutes } from './routes/backupImport.js';
import { registerUploadRoutes } from './routes/uploads.js';
import { registerSurveyGuideRoutes } from './routes/surveyGuide.js';
import { registerCeoImportRoutes } from './routes/ceoImport.js';
import { registerRepeatSurveyRoutes } from './routes/repeatSurvey.js';
import { registerPlotLayoutRoutes } from './routes/plotLayout.js';
import { registerCeoShapesRoutes } from './routes/ceoShapes.js';
import { registerProjectRoutes } from './routes/projects.js';
import { registerPlotDesignRoutes } from './routes/plotDesign.js';
import { registerGridRoutes } from './routes/grid.js';
import { registerSigridRoutes } from './routes/sigrid.js';
import { registerPublicProgressRoutes } from './routes/publicProgress.js';
import { registerCollectBackupRoutes } from './routes/collectBackup.js';
import { registerCollectImportRoutes } from './routes/collectImport.js';
import { registerMailRoutes, type AccountMailHooks } from './routes/mail.js';
import { registerQualityRoutes } from './routes/quality.js';
import { registerCorrectionRoutes } from './routes/corrections.js';
import { registerRecordRoutes } from './routes/records.js';
import { registerTrainingRoutes } from './routes/training.js';
import { referenceSyncer, registerReferenceRoutes } from './routes/reference.js';
import { registerSamplingRoutes } from './routes/sampling.js';
import { registerSurveyDesignRoutes } from './routes/surveyDesign.js';
import { registerSurveyHelpRoutes } from './routes/surveyHelp.js';
import { registerSurveyReviewRoutes } from './routes/surveyReview.js';
import { SamplingService } from './samplingService.js';
import { disableLocalOffRoutes, registerLocalRoutes, type LocalSetup } from './local.js';
import { InMemoryStore } from './store/memory.js';
import { DatabaseBusyError, isPoolWaitTimeout } from './store/busy.js';
import { databaseVitals, type DatabaseVitals } from './databaseVitals.js';
import type { AlertsMarkedAnswer, OwnerAlertsPage, WebhookTestAnswer } from './wire/serverAdmin.js';

export interface BuildServerOptions {
  store: Store;
  config: Config;
  /** true: log to stdout; an object: where and from which level (tests read the lines). Addresses are logged with their tokens redacted. */
  logger?: boolean | { stream?: NodeJS.WritableStream; level?: string };
  /**
   * Directory of the built dashboard (index.html + assets) served at `/`.
   * Defaults to `web/dist` of this package; null disables static serving. A
   * directory that does not exist is skipped (API-only server).
   */
  webDir?: string | null;
  /** For tests: the AI assistant's client (null = none) instead of the configured one, and the clock of its limits. */
  ai?: { client?: AiClient | null; now?: () => number; runs?: Partial<AiRunServiceOptions> };
  /** For tests: the mail transport (mail.ts's TestMailer) instead of SMTP or the log. */
  mailer?: Mailer;
  /** For tests: how the alerts' webhook is posted to (src/alertWebhook.ts); fetch by default. */
  webhookFetch?: Fetch;
  /** Where the database's waits and busy answers are counted (tests); the instance's own by default (src/databaseVitals.ts). */
  databaseVitals?: DatabaseVitals;
  /** For tests: a lower cap on confirmation mails per instance and hour. */
  mailLimits?: { perInstanceHour?: number };
  /** For tests: Google's keys for the weekly job's OIDC token. */
  oidcKeys?: KeySource;
  /** The local mode's account and project (src/local.ts, startLocal): required with config.localMode. */
  local?: LocalSetup;
}

/** How long the development fake (AI_FAKE=1) waits before each answer, so the panel's progress shows. */
const FAKE_AI_DELAY_MS = 700;

/** The AI client of this server: the development fake, Gemini on Agent Platform, or none. */
function aiClientOf(config: Config): AiClient | null {
  if (config.localMode) {
    return null;
  }
  if (config.aiFake) {
    return createFakeClient({ delayMs: FAKE_AI_DELAY_MS });
  }
  return createGeminiClient(config) ?? null;
}

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_WEB_DIR = join(PACKAGE_ROOT, 'web', 'dist');
const VERSION = readVersion();

// Set by the bundle's build (scripts/build-local.mjs), which has no package.json beside it.
declare const __COLLECT_EARTH_CLOUD_VERSION__: string | undefined;
/** When this process started (the server owner's panel). */
const STARTED_AT = Date.now();
// Per client IP. A training room joins from one office IP, so this is generous;
// password guessing is held back per account by LOGIN_FAILURES_PER_MINUTE instead.
const DEFAULT_RATE_LIMIT_PER_MINUTE = 60;
const LOGIN_FAILURES_PER_MINUTE = 10;
// Wrong passwords for one account from all addresses together, per 15 minutes: guessing from many
// addresses, each under the limit above, is stopped there (security review, 2026-11).
const ACCOUNT_LOGIN_FAILURES = 100;
/**
 * The requests not logged when they answer well and in time (the onResponse hook): Collect Earth's sync, a save every
 * few seconds and its settings every 2 minutes for each person working, and the platform's health checks.
 */
const QUIET_ROUTES = new Set([
  'POST /v1/projects/:pid/records:batch',
  'GET /v1/projects/:pid/plot-layout',
  'GET /v1/projects/:pid/imagery',
  'GET /health',
]);
/** A quiet request slower than this is logged all the same: something to look at */
const SLOW_REQUEST_MS = 1000;
const ACCOUNT_LOGIN_WINDOW_MS = 15 * 60_000;

/**
 * Builds the Fastify app around a Store. Kept free of process/network side effects
 * so tests can drive it with fastify.inject() and an in-memory store.
 */
export async function buildServer(options: BuildServerOptions): Promise<FastifyInstance> {
  const { store, config } = options;
  // The log's warnings and errors, also kept for the owner's "many server errors" mail (src/errorLog.ts)
  const errorLog = new ErrorLog();
  const loggerOptions = typeof options.logger === 'object' ? options.logger : {};
  const vitals = options.databaseVitals ?? databaseVitals;
  const app = Fastify({
    // A token in an address (progress links, invitations, reset pages, backup downloads) is never
    // written to the server's log (src/logRedact.ts).
    // As Google Cloud Logging reads them (src/cloudLog.ts): the severity, the message, the trace, an error's stack
    logger: options.logger
      ? { messageKey: MESSAGE_KEY, formatters: logFormatters, ...loggerOptions, stream: errorLog.tee(loggerOptions.stream ?? process.stdout), serializers: { req: requestSerializer } }
      : false,
    // Each request's lines carry its trace, so the log viewer shows them with Cloud Run's own line for the request
    ...(options.logger
      ? { childLoggerFactory: (logger: FastifyBaseLogger, bindings: Bindings, opts: ChildLoggerOptions, rawReq: RawRequestDefaultExpression) =>
          logger.child({ ...bindings, ...traceFields(rawReq.headers['x-cloud-trace-context'], config.googleCloudProject) }, opts) }
      : {}),
    // One line per request, after it (the onResponse hook below), instead of Fastify's two; none for Collect Earth's
    // routine sync calls that went well (QUIET_ROUTES)
    logController: new LogController({ disableRequestLogging: true }),
    // Record XML batches are small KBs each but a project sync can carry 50; allow headroom.
    bodyLimit: 32 * 1024 * 1024,
    // A plot id is a path parameter of the quality decisions (up to 1000 characters,
    // up to 9000 once URL-encoded as three-byte UTF-8); Fastify's default stops at 100.
    // find-my-way measures the decoded parameter, so this leaves room either way.
    routerOptions: { maxParamLength: 9000 },
    // Behind Cloud Run / Caddy: take the client IP (rate limiting) and the public
    // proto/host (derived join and reset links) from x-forwarded-*. Only the hops our
    // own proxies add are trusted, each from a proxy's address (src/trustProxy.ts): `true`,
    // or a bare count, would let a client pick its IP.
    trustProxy: trustProxyOf(config.trustProxyHops ?? 1, config.trustProxyAddresses),
  });

  // The database busy (no connection of the pool came free in time, PG_CONNECT_TIMEOUT_MS): 503 with Retry-After, which
  // Collect Earth and the dashboard try again after, instead of a 500. Every other error as Fastify answers it.
  app.setErrorHandler((err, request, reply) => {
    if (err instanceof DatabaseBusyError || isPoolWaitTimeout(err)) {
      vitals.noteBusy();
      request.log.warn({ url: request.url }, 'database busy: no connection of the pool came free in time');
      void reply.code(503).header('retry-after', '15').send({ error: 'busy', reason: 'The server is busy: try again in a moment.' });
      return;
    }
    void reply.send(err);
  });

  // The local mode (src/local.ts): before any route, so the routes about other people or the
  // server are seen as they are added and answer 404.
  const local = config.localMode ? localSetupOf(options) : null;
  if (local) {
    disableLocalOffRoutes(app);
  }

  // The Java client gzips the records:batch body (Content-Encoding: gzip). Fastify
  // does not decompress request bodies by default, so swap in a gunzip stream
  // before the JSON parser runs. Other requests pass through untouched.
  app.addHook('preParsing', async (request, _reply, payload) => {
    const encoding = request.headers['content-encoding'];
    if (encoding && encoding.toLowerCase() === 'gzip') {
      // Decompressed length differs from Content-Length; drop both headers so the
      // body parser reads the inflated stream to EOF instead of rejecting a size
      // mismatch (Fastify returns 400 before the route's preHandler otherwise).
      delete request.headers['content-encoding'];
      delete request.headers['content-length'];
      return payload.pipe(createGunzip());
    }
    return payload;
  });

  // No other site may show a page of this server in a frame (clickjacking): nothing embeds the dashboard.
  app.addHook('onSend', async (_request, reply, payload) => {
    if (String(reply.getHeader('content-type') ?? '').startsWith('text/html')) {
      reply.header('content-security-policy', "frame-ancestors 'self'").header('x-frame-options', 'SAMEORIGIN');
    }
    return payload;
  });

  // CEP uploads are raw zip bodies; buffer them so route handlers receive
  // request.body as a Buffer.
  const bufferBody = (_req: unknown, body: Buffer, done: (err: Error | null, body?: Buffer) => void): void =>
    done(null, body);
  app.addContentTypeParser('application/zip', { parseAs: 'buffer' }, bufferBody);
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, bufferBody);
  // a survey guide (PUT /survey-guide)
  app.addContentTypeParser('application/pdf', { parseAs: 'buffer' }, bufferBody);
  app.addContentTypeParser('text/csv', { parseAs: 'buffer' }, bufferBody);

  app.get('/health', async () => ({ status: 'ok' }));

  // The built dashboard: served at "/", and the template of the analysis's stand-alone file
  const webDir = options.webDir === undefined ? (config.webDir ?? DEFAULT_WEB_DIR) : options.webDir;

  // Failed logins and refused requests by hour since this process started (the server owner's panel).
  const counters = new ServerCounters();
  const limiter = new RateLimiter(config.rateLimitPerMinute ?? DEFAULT_RATE_LIMIT_PER_MINUTE, Date.now, {
    onRefused: () => counters.count('rateLimited'),
  });
  const loginFailures = new RateLimiter(config.rateLimitPerMinute === 0 ? 0 : LOGIN_FAILURES_PER_MINUTE);
  const accountFailures = new RateLimiter(config.rateLimitPerMinute === 0 ? 0 : ACCOUNT_LOGIN_FAILURES, Date.now, {
    windowMs: ACCOUNT_LOGIN_WINDOW_MS,
  });
  const setupCode = config.setupCode ?? generateSetupCode();

  // Members' activity (member_activity), coalesced; written when the app closes too.
  // No timers on Cloud Run, whose CPU is throttled once an answer is sent; nothing written while the database is busy.
  // A passing trouble of the database is a warning: what was noted is kept and written with the member's next call.
  registerActivity(app, new ActivityRecorder(store, {
    timers: !process.env.K_SERVICE,
    deferWhile: () => vitals.busyLately(),
    onError: (err, transient) =>
      transient ? app.log.warn({ err }, 'member activity write postponed: the database did not answer in time (kept for the next one)') : app.log.error({ err }, 'member activity write failed'),
  }));
  // The answers compressed for the clients that ask; not in local mode, where Collect Earth's dashboard is on the same computer
  if (!config.localMode) registerCompression(app);

  // The mail routes, registered later, put their confirmation sender and the password notice here.
  const accountMail: AccountMailHooks = {};
  // Email (Task 19): SMTP only when SMTP_URL is set, else nothing is sent (the log transport).
  const mailer = options.mailer ?? mailerFrom(config, app.log);
  // Alerts for the server's owner (src/ownerAlerts.ts): failed logins, server errors, records refused, storage. Not in
  // the local mode (one person, on their own computer: nobody else to tell).
  const ownerAlerts = new OwnerAlerts({
    notify: local ? undefined : ownerNotifier(store, mailer, app.log, async () => (await store.getSettings()).serverName ?? 'Collect Earth Cloud', options.webhookFetch, () => errorLog.text()),
    // The alerts about errors say how the database kept up meanwhile, and the wait a request is given for it
    database: () => ({ ...vitals.summary(), connectTimeoutMs: config.dbConnectTimeoutMs ?? 0 }),
  });
  app.decorate('ownerAlerts', ownerAlerts);
  // The thresholds are server settings: read at start and every five minutes (another instance may change them; this
  // one's settings route sets them at once)
  const readThresholds = () =>
    store.getSettings().then((s) => ownerAlerts.setThresholds(thresholdsOf(s)), (err) => app.log.warn({ err }, 'owner alerts: the thresholds could not be read'));
  if (!local) {
    void readThresholds();
    const thresholdTimer = setInterval(() => void readThresholds(), 5 * 60_000);
    thresholdTimer.unref();
    app.addHook('onClose', async () => clearInterval(thresholdTimer));
  }
  counters.onCount = (kind) => {
    if (kind === 'failedLogin') ownerAlerts.note('failedLogin');
  };
  app.addHook('onResponse', async (request, reply) => {
    if (reply.statusCode >= 500) ownerAlerts.note('serverError');
    if (!options.logger) return;
    const ms = reply.elapsedTime;
    // Every Collect Earth syncs every few seconds while its person works: hundreds of lines a minute in a mapathon, said
    // again by the activity they leave. Those are written only when they fail or are slow.
    if (reply.statusCode < 400 && ms < SLOW_REQUEST_MS && QUIET_ROUTES.has(`${request.method} ${request.routeOptions?.url ?? ''}`)) return;
    // a server error at error level: what the owner's alert mail attaches (src/errorLog.ts), and what a log alert looks for
    const level = reply.statusCode >= 500 ? 'error' : 'info';
    request.log[level]({ req: request, res: { statusCode: reply.statusCode }, responseTime: ms, ...whoOf(request) }, 'request completed');
  });
  if (!local) {
    // Each project's storage against the server's limit, every hour
    const storageCheck = setInterval(() => {
      void (async () => {
        const settings = await store.getSettings();
        if (!settings.maxProjectStorageMb) return;
        const stats = await store.platformStats({ activeSince: Date.now(), signupsFrom: Date.now(), receivedFrom: Date.now() });
        ownerAlerts.checkStorage(stats.projects, settings.maxProjectStorageMb);
      })().catch((err) => app.log.warn({ err }, 'owner alerts: the storage check failed'));
    }, 3_600_000);
    storageCheck.unref();
    app.addHook('onClose', async () => clearInterval(storageCheck));
  }
  // The alerts kept (owner_alerts), newest first, in pages: ?page=&pageSize=; with how many are not seen, the thresholds
  // in force and whether a webhook is set (its host only).
  app.get('/v1/admin/alerts', { preHandler: requirePlatformAdmin(store) }, async (request, reply) => {
    const q = (request.query ?? {}) as Record<string, unknown>;
    const num = (v: unknown, fallback: number, max: number) => (typeof v === 'string' && /^\d+$/.test(v) ? Math.max(1, Math.min(max, Number(v))) : fallback);
    const pageSize = num(q.pageSize, 20, 100);
    let page = num(q.page, 1, 1_000_000);
    let kept = await store.listOwnerAlerts({ offset: (page - 1) * pageSize, limit: pageSize });
    const pages = Math.max(1, Math.ceil(kept.total / pageSize));
    if (page > pages) {
      page = pages;
      kept = await store.listOwnerAlerts({ offset: (page - 1) * pageSize, limit: pageSize });
    }
    const settings = await store.getSettings();
    const webhook = settings.alertWebhookUrl ? parseWebhookUrl(settings.alertWebhookUrl) : null;
    return reply.header('cache-control', 'no-store').send({
      ...kept,
      page,
      pages,
      pageSize,
      thresholds: thresholdsOf(settings),
      webhook: webhook ? { kind: webhook.kind, host: webhook.host } : null,
    } satisfies OwnerAlertsPage);
  });
  // Marks alerts seen ({ids}), or every one not seen yet (no ids): the health line stops naming them.
  app.post('/v1/admin/alerts/seen', { preHandler: requirePlatformAdmin(store) }, async (request, reply) => {
    const ids = ((request.body ?? {}) as { ids?: unknown }).ids;
    if (ids !== undefined && (!Array.isArray(ids) || ids.length > 500 || ids.some((id) => typeof id !== 'string'))) {
      return reply.code(400).send({ error: 'bad_request', reason: 'ids must be a list of alert ids' });
    }
    const marked = await store.markOwnerAlertsSeen((ids as string[] | undefined) ?? null, request.userId!, Date.now());
    if (marked > 0) await logServerAction(store, request, { action: 'alerts.seen', details: { count: marked } });
    return reply.send({ marked } satisfies AlertsMarkedAnswer);
  });
  // A test message to the webhook given ({url}, before it is saved) or the one set: whether the channel got it.
  app.post('/v1/admin/alerts/webhook-test', { preHandler: requirePlatformAdmin(store) }, async (request, reply) => {
    const given = ((request.body ?? {}) as { url?: unknown }).url;
    const url = typeof given === 'string' && given.trim() !== '' ? given.trim() : (await store.getSettings()).alertWebhookUrl;
    if (!url) return reply.code(409).send({ error: 'no_webhook', reason: 'give a webhook address first' });
    if (!parseWebhookUrl(url)) return reply.code(400).send({ error: 'webhook_not_allowed', reason: 'a Slack or Microsoft Teams incoming webhook address (https)' });
    const server = (await store.getSettings()).serverName ?? 'Collect Earth Cloud';
    const { title } = alertForChannel({ kind: 'server_errors', count: 0 }, 'en', server);
    const posted = await postWebhook(url, title.replace(/:.*$/, ': a test of the alerts'), 'This is a test: the server\'s alerts will be posted here.', options.webhookFetch);
    if (!posted.sent) return reply.code(502).send({ error: 'webhook_refused', status: posted.status });
    return reply.send({ sent: true } satisfies WebhookTestAnswer);
  });
  const twoFactorKeyBuf = twoFactorKey(config);
  if (!local) {
    // Two-step sign-in's secrets that no key reads any more (src/twoFactorCheck.ts): said now, not by the first person
    // locked out. Off the start, which it must never hold up nor stop.
    void checkTwoFactorKeys(store, twoFactorKeyBuf).then((check) => {
      if (check.unreadable === 0) {
        app.log.info({ checked: check.checked, key: twoFactorKeyBuf.current.id }, 'two-factor: every secret checked is readable');
        return;
      }
      app.log.error({ ...check, keys: [twoFactorKeyBuf.current.id, ...twoFactorKeyBuf.older.map((k) => k.id)] }, 'two-factor: secrets that no key of this server reads');
      ownerAlerts.twoFactorUnreadable(check.unreadable);
    }, (err) => app.log.warn({ err }, 'two-factor: the check of the keys failed'));
  }
  await registerAuthRoutes(app, store, limiter, loginFailures, counters, accountMail, twoFactorKeyBuf, accountFailures);
  await registerTwoFactorRoutes(app, store, twoFactorKeyBuf, limiter, async () => (await store.getSettings()).serverName ?? 'Collect Earth Cloud');
  const now = options.ai?.now ?? Date.now;
  // Error reports, when the server is started with TELEMETRY=1 (src/telemetry.ts).
  if (config.telemetry) await telemetry.configure(config.telemetry, VERSION);
  app.addHook('onError', async (request, _reply, error) => {
    // A plain error thrown by a handler has no status yet (the reply's is still 200): it is a 500.
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) {
      // What failed, with its stack: the request's own line says only that it did (request logging is off, so Fastify
      // writes nothing of it)
      // its name, message, code and stack only, as the error reports have it: not a database error's detail, which holds
      // the values it was about (an address, a name)
      const failure = { type: error.name, message: redactUrlsIn(error.message), code: (error as { code?: unknown }).code, stack: error.stack ? redactUrlsIn(error.stack) : undefined };
      request.log.error({ failure, route: request.routeOptions?.url ?? 'unknown', method: request.method, url: redactUrl(request.url), ...whoOf(request) }, 'request failed');
      telemetry.captureError(error, { route: request.routeOptions?.url ?? 'unknown', method: request.method, project: request.membership?.projectId });
    }
  });
  await registerAdminRoutes(app, store, config, limiter, {
    setupCode,
    version: VERSION,
    dashboardBuild: dashboardBuildOf(webDir),
    now,
    counters,
    startedAt: STARTED_AT,
    accountMail,
    // "Forgot your password?" mails its link only where mail really goes out.
    selfServiceReset: mailer.delivers && !config.localMode,
  });
  await registerServerOpsRoutes(app, store, config, now);
  // Where plots are and what the project file says of them, shared by the map exports, the quality
  // routes, plot search, the map and order 'nearby' of a division (Task 15).
  const places = new PlotPlaceReader(store);
  await registerProjectRoutes(app, store, config, places);
  await registerCeoImportRoutes(app, store);
  await registerBackupImportRoutes(app, store);
  await registerUploadRoutes(app, store);
  await registerSurveyGuideRoutes(app, store, config);
  await registerRepeatSurveyRoutes(app, store);
  await registerCeoShapesRoutes(app, store);
  await registerCollectImportRoutes(app, store);
  await registerPlotDesignRoutes(app, store);
  await registerGridRoutes(app, store, config);
  await registerSurveyDesignRoutes(app, store, config);
  await registerSigridRoutes(app, store, places);
  await registerCollectBackupRoutes(app, store, config, limiter, now);
  await registerPlatformRoutes(app, store, config);
  await registerOfferRoutes(app, store, limiter, accountMail);
  await registerPlotLayoutRoutes(app, store, places);
  const quality = new QualityService(store, new QualityWorker({ maxOldGenerationSizeMb: config.qualityWorkerMaxMb }), {
    minIntervalMs: config.qualityMinIntervalMs,
  });
  // The Progress and People pages' project state, worked out once per project and kept.
  const states = new ProjectStateCache(store, { staleMs: config.stateStaleMs, ...(config.projectStatesKept ? { maxProjects: config.projectStatesKept } : {}) });
  // The plot files' caches are the process's: sized from the config when it says (DEPLOY.md, "Memory").
  if (config.parsedCacheMb) setParsedCacheMb(config.parsedCacheMb);
  if (config.servedCacheMb) setServedCacheMb(config.servedCacheMb);
  if (config.projectFilesCacheMb) setProjectFilesCacheMb(config.projectFilesCacheMb);
  // The automatic check sampling: drawn after first submissions and before a plot list, at most once per 10 min.
  const sampling = new SamplingService(store, states, { intervalMs: config.samplingIntervalMs, inlineMs: config.samplingInlineMs, now, onLate: () => counters.lateDraw() });
  // The plots sent back for another look compare answers as the figures do (by the survey's
  // outline) and resolve records with the project state's plot context.
  await registerAssignmentRoutes(app, store, config, { outline: (projectId, log) => quality.outline(projectId, log), states, sampling, places });
  await registerProjectDivisionRoutes(app, store, places);
  // The plot index of plot search, also what tells a decision's plot exists.
  const indexes = new PlotIndexCache(store, places);
  await registerQualityRoutes(app, store, quality, places, indexes);
  await registerCorrectionRoutes(app, store, quality);
  await registerPlotSearchRoutes(app, store, quality, places, indexes);
  await registerProgressRoutes(app, store, quality, states, now);
  await registerPeopleRoutes(app, store, quality, states, now);
  await registerTimeSpentRoutes(app, store, states);
  await registerAnalysisRoutes(app, store, states, webDir);
  await registerUncertaintyRoutes(app, store, states);
  await registerAreaRoutes(app, store, states);
  await registerIpccRoutes(app, store, states);
  await registerFormerMemberRoutes(app, store, states);
  await registerPlotsGeoRoutes(app, store, quality, states, places, config.mapBuildsKept ? { maxBuilds: config.mapBuildsKept } : {});
  await registerActivityRoutes(app, store, quality, states, places, now);
  // No check sampling in the local mode: there is no one else to check.
  await registerRecordRoutes(app, store, local ? undefined : sampling, { concurrency: config.recordsBatchConcurrency, now });
  await registerSamplingRoutes(app, store, sampling);
  await registerReferenceRoutes(app, store, quality, states, now);
  await registerTrainingRoutes(app, store, { outline: (projectId, log) => quality.outline(projectId, log), now });
  // Read-only progress links for funders (Task 18): the public page reads the Progress tab's figures.
  await registerPublicProgressRoutes(app, store, config, limiter, states, now);
  // Email digests (Task 19), confirmation links, "Forgot your password?" and the account's security notices.
  await registerMailRoutes(app, store, config, limiter, { mailer, quality, states, now, limits: options.mailLimits, oidcKeys: options.oidcKeys, accountMail });
  // Role changes, removals and disabled accounts keep the reference copies right (Task 14).
  app.decorate('referenceSync', referenceSyncer(store, states, now));
  const runs = new AiRunService(store, quality, app.log, {
    client: options.ai?.client !== undefined ? options.ai.client : aiClientOf(config),
    model: config.aiFake ? 'fake' : (config.aiModel ?? DEFAULT_AI_MODEL),
    now,
    ...options.ai?.runs,
  });
  app.decorate('aiRuns', runs);
  await registerAiRoutes(app, store, config, { runs });
  await registerSurveyHelpRoutes(app, store, config, { runs });
  await registerSurveyReviewRoutes(app, store, config, { runs });

  if (local) {
    await registerLocalRoutes(app, store as InMemoryStore, local);
  }

  await registerDashboard(app, webDir);

  // Until the first platform admin exists, say how to finish setup. A generated
  // code is only ever shown here, so it is printed once per boot.
  app.addHook('onReady', async () => {
    if (local) {
      // No setup in the local mode: its one account was made at start.
      return;
    }
    try {
      if (await store.hasPlatformAdmin()) {
        return;
      }
      app.log.warn(
        config.setupCode
          ? 'Server not set up yet: open the dashboard and enter the SETUP_CODE from the environment'
          : `Setup code: ${setupCode} (needed once, on the dashboard's first page)`,
      );
    } catch (err) {
      app.log.error({ err }, 'could not check whether first-run setup is needed');
    }
  });

  return app;
}

/**
 * Serves the built dashboard and makes client-side routes load it: any GET that
 * is not the API (/v1/...) or /health and accepts HTML gets index.html, so
 * /join/<token>, /setup, /reset/<token>, /projects/... work on a direct visit or
 * reload. Everything else that matches no route is a JSON 404, as before.
 */
/**
 * The served dashboard's build: a hash of its index.html, which names the build's files by their content's hash, so
 * it changes with every build. Read once: a new build comes with a new server process.
 */
export function dashboardBuildOf(webDir: string | null): string | null {
  if (webDir === null) return null;
  try {
    return createHash('sha256').update(readFileSync(join(webDir, 'index.html'))).digest('hex').slice(0, 16);
  } catch {
    return null;
  }
}

async function registerDashboard(app: FastifyInstance, webDir: string | null): Promise<void> {
  const serveSpa = webDir !== null && existsSync(join(webDir, 'index.html'));
  if (serveSpa) {
    await app.register(fastifyStatic, {
      root: webDir,
      prefix: '/',
      index: 'index.html',
      // The build writes a .gz beside each large file (web/vite.config.ts): sent to browsers that take gzip.
      // The analysis page's DuckDB is 36 MB, 8 MB gzipped.
      preCompressed: true,
      setHeaders: (reply, path) => {
        // The files under assets/ have their content's hash in their names: they never change, so they are kept
        if (/[\\/]assets[\\/]/.test(path)) reply.header('cache-control', 'public, max-age=31536000, immutable');
      },
    });
  }
  app.setNotFoundHandler(async (request: FastifyRequest, reply: FastifyReply) => {
    const path = request.url.split('?')[0];
    const isApi = path === '/v1' || path.startsWith('/v1/') || path === '/health';
    const wantsHtml = (request.headers.accept ?? '').includes('text/html');
    if (serveSpa && request.method === 'GET' && !isApi && wantsHtml) {
      if (path.startsWith('/p/') || path.startsWith('/unsubscribe/') || path.startsWith('/confirm-email/')) {
        // A progress link's page (Task 18), and the pages a mail's links open (Task 19): the token
        // is in the address, so it is not indexed, not sent on as a referrer, and not kept by a cache.
        return reply
          .header('cache-control', 'no-store')
          .header('x-robots-tag', 'noindex, nofollow')
          .header('referrer-policy', 'no-referrer')
          .sendFile('index.html', { cacheControl: false }); // the header above, not the plugin's own
      }
      return reply.header('cache-control', 'no-cache').sendFile('index.html', { cacheControl: false });
    }
    return reply.code(404).send({ error: 'not_found' });
  });
}

/** The local mode's setup, checked: the memory store, and startLocal's account and project. */
function localSetupOf(options: BuildServerOptions): LocalSetup {
  if (!(options.store instanceof InMemoryStore)) {
    throw new Error('LOCAL_MODE=1 runs on the memory store only');
  }
  if (!options.local) {
    throw new Error('LOCAL_MODE=1 needs the local account and project (startLocal) before the server is built');
  }
  return options.local;
}

function readVersion(): string {
  if (typeof __COLLECT_EARTH_CLOUD_VERSION__ === 'string') {
    return __COLLECT_EARTH_CLOUD_VERSION__;
  }
  try {
    const pkg = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')) as { version?: string };
    return pkg.version ?? 'unknown';
  } catch {
    return 'unknown';
  }
}
