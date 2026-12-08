import { trustedAddresses } from './trustProxy.js';
import { telemetryConfigOf, type TelemetryConfig } from './telemetry.js';
import { resolve } from 'node:path';
import { isUuid } from './accountRules.js';
import { isMailFrom, parseSmtpUrl } from './mail.js';
import type { DashboardTelemetry, MapTiles } from './wire/account.js';

/** How long a request waits for a database connection by default before 503 busy (PG_CONNECT_TIMEOUT_MS) */
export const DEFAULT_CONNECT_TIMEOUT_MS = 10_000;

export interface Config {
  port: number;
  host: string;
  storeBackend: 'memory' | 'postgres';
  databaseUrl?: string;
  /**
   * The owner's connection (MIGRATION_DATABASE_URL), used only to apply the migrations.
   * When set, DATABASE_URL names a separate app role, which the migrations create if
   * missing and grant table rights to, so Row-Level Security binds the server.
   */
  migrationDatabaseUrl?: string;
  /** Error reports (src/telemetry.ts): off unless TELEMETRY=1; absent in the local mode. */
  telemetry?: TelemetryConfig;
  /**
   * GOOGLE_CLOUD_PROJECT: the Google Cloud project the server runs in, which names each request's trace in its log lines
   * (src/cloudLog.ts) so Cloud Logging shows them together. deploy/gcp/deploy.sh sets it.
   */
  googleCloudProject?: string;
  /** When set, POST /v1/projects requires header `x-admin-key` to match. */
  adminApiKey?: string;
  /**
   * LINK_SECRET: signs the Collect Earth backup's download links (backupLink.ts). Optional: without
   * it the links are signed with a key worked out from DATABASE_URL, which every instance shares.
   */
  linkSecret?: string;
  /**
   * TWO_FACTOR_KEY: the key of two-step sign-in's secrets only (src/twoFactor.ts), set once and never changed, so that
   * a change of LINK_SECRET or of the database address locks nobody out. Optional: without it, the key comes from those.
   */
  twoFactorKey?: string;
  /** Public base URL (e.g. https://ce-cloud.example.org) for building invite/join links. */
  publicBaseUrl?: string;
  /** When true (and postgres), apply pending SQL migrations on boot before listening. */
  migrateOnBoot?: boolean;
  /** Render's own public URL (RENDER_EXTERNAL_URL): the fallback base for links when PUBLIC_BASE_URL is unset. */
  renderExternalUrl?: string;
  /**
   * First-run setup code (SETUP_CODE). When unset, buildServer generates a random
   * one and logs it at boot while the server still has no platform admin.
   */
  setupCode?: string;
  /**
   * Requests per minute per client IP on login/signup/setup/reset/register.
   * Undefined = the default (60); 0 disables the limiters (tests).
   */
  rateLimitPerMinute?: number;
  /**
   * Proxies in front of the server that append to x-forwarded-for (TRUST_PROXY_HOPS,
   * default 1). The client IP is taken that many entries from the right, so an
   * address the client writes itself never counts.
   */
  trustProxyHops?: number;
  /**
   * The addresses those proxies connect from (TRUST_PROXY_ADDRESSES: IPs, CIDR ranges or loopback, linklocal,
   * uniquelocal, by commas); undefined = this computer, link-local and the private networks (src/trustProxy.ts).
   */
  trustProxyAddresses?: string[];
  /** The quality worker's heap in MB (QUALITY_WORKER_MAX_MB); undefined = the default (256). */
  qualityWorkerMaxMb?: number;
  /**
   * The memory caches (Task 22 review, B6), sized for a 512 MiB instance by default; raise them
   * with the instance's memory (DEPLOY.md, "Memory"). Undefined = the default.
   * - parsedCacheMb: parsed plot files (PARSED_FILES_CACHE_MB, default 96);
   * - servedCacheMb: the plot files built for people (SERVED_FILES_CACHE_MB, default 32);
   * - mapBuildsKept: maps kept for their next pages (MAP_BUILDS_KEPT, default 4);
   * - projectStatesKept: projects whose state the Progress and People pages keep (PROJECT_STATES_KEPT, default 3).
   */
  parsedCacheMb?: number;
  servedCacheMb?: number;
  /** The project files people download, kept built (PROJECT_FILES_CACHE_MB, default 96) */
  projectFilesCacheMb?: number;
  /**
   * The most connections the server opens to PostgreSQL at once (PG_POOL_MAX); undefined = the driver's 10. Each
   * records:batch holds one while it is written, so a mapathon whose people sync at the same moment queues behind
   * them: raise it within what the database plan allows (its max_connections, less the other clients').
   */
  dbPoolMax?: number;
  /**
   * How long a request waits for a connection of the pool before it is answered 503 busy (PG_CONNECT_TIMEOUT_MS,
   * default 10 s; 0 waits for ever, as the driver does). Without a bound, a pool held by slow queries queues every
   * request that needs the database until the load stops: the proxy in front answers "upstream request timeout"
   * while /health still answers (cloud.collectearth.org, 17 Nov 2026). Collect Earth and the dashboard try again.
   */
  dbConnectTimeoutMs?: number;
  /** A statement of a project's transaction that runs longer is stopped (PG_STATEMENT_TIMEOUT_MS; off by default). */
  dbStatementTimeoutMs?: number;
  /**
   * Sync batches (records:batch) an instance takes at once (RECORDS_BATCH_CONCURRENCY, default 16; 0: no limit); the
   * others are answered 503 busy before their body is read, and Collect Earth sends them again later.
   */
  recordsBatchConcurrency?: number;
  mapBuildsKept?: number;
  projectStatesKept?: number;
  /**
   * The shortest time between two computations of a project's quality figures, in ms;
   * undefined = MIN_COMPUTE_INTERVAL_MS (30 s). Not read from the environment: tests set 0.
   */
  qualityMinIntervalMs?: number;
  /**
   * How long the Progress and People pages may serve a project's state whose records
   * changed, while a newer one is built, in ms; undefined = STATE_STALE_MS (30 s). Not
   * read from the environment: tests set 0.
   */
  stateStaleMs?: number;
  /**
   * The shortest time between two automatic check draws of a project, in ms; undefined =
   * SAMPLING_INTERVAL_MS (10 min). Not read from the environment: tests set it.
   */
  samplingIntervalMs?: number;
  /** How long a request waits for an automatic check draw; undefined = SAMPLING_INLINE_MS (5 s). Tests set it. */
  samplingInlineMs?: number;
  /**
   * An Agent Platform API key for the AI assistant (AI_VERTEX_API_KEY). A secret: it is
   * never sent in a response nor written to the log.
   */
  aiVertexApiKey?: string;
  /** The Google Cloud project for Agent Platform when the server logs in as its service account (AI_VERTEX_PROJECT). */
  aiVertexProject?: string;
  /** The Agent Platform location (AI_VERTEX_REGION); undefined = `global`. */
  aiVertexRegion?: string;
  /** The Gemini model id on Agent Platform (AI_MODEL); undefined = DEFAULT_AI_MODEL. */
  aiModel?: string;
  /** True when the assistant can reach Agent Platform: an API key, or a project (and region). */
  aiConfigured?: boolean;
  /**
   * Development only (AI_FAKE=1): the assistant answers with a scripted fake that calls
   * the real tools and writes a report from their results, so the dashboard's panel can
   * be tried without Agent Platform. Accepted only with the memory store; it makes
   * `aiConfigured` true and is used instead of Agent Platform even when a key is set.
   */
  aiFake?: boolean;
  /**
   * The map of progress's base map (MAP_TILE_URL, MAP_TILE_ATTRIBUTION, MAP_TILE_ATTRIBUTION_URL,
   * MAP_TILE_MAX_ZOOM); undefined = OSM_TILES. Sent to the dashboard in server-info.
   */
  mapTiles?: MapTiles;
  /**
   * The satellite pictures the analysis's map can be put on (MAP_SATELLITE_URL, MAP_SATELLITE_ATTRIBUTION,
   * MAP_SATELLITE_ATTRIBUTION_URL, MAP_SATELLITE_MAX_ZOOM); undefined = SATELLITE_TILES, null = none
   * (MAP_SATELLITE_URL=off). Sent to the dashboard in server-info.
   */
  mapSatellite?: MapTiles | null;
  /**
   * Email (Task 19, Decision 5): SMTP_URL (`smtps://user:password@host:465`, or `smtp://…:587` with
   * STARTTLS required; checked by parseSmtpUrl) and MAIL_FROM, required with it. Without SMTP_URL no
   * mail is sent: the log transport writes a summary to the log. A secret: never sent nor logged.
   */
  smtpUrl?: string;
  mailFrom?: string;
  /**
   * COLLECT_EARTH_LATEST_VERSION: the Collect Earth release the server page counts as the latest (older ones are flagged
   * outdated). Unset: the newest one the accounts use.
   */
  collectEarthLatestVersion?: string;
  /** DIGEST_SECRET: what the weekly job sends in `x-digest-secret` (POST /v1/internal/digest); unset: that way is off. */
  digestSecret?: string;
  /**
   * DIGEST_OIDC_AUDIENCE and DIGEST_OIDC_EMAIL: the weekly job may instead come with Cloud Scheduler's
   * OIDC token (Authorization: Bearer), signed by Google for this audience and this service account.
   */
  digestOidc?: { audience: string; email: string };
  /**
   * TRUST_FORWARDED_HOST: links derived from a request (no PUBLIC_BASE_URL) use X-Forwarded-Host. Only
   * behind a proxy that sets it: a client can write it itself (Cloud Run passes it on). Default false.
   */
  trustForwardedHost?: boolean;
  /**
   * LOCAL_MODE=1: the single-person dashboard Collect Earth runs on the desktop (src/local.ts). Binds
   * 127.0.0.1 only, memory store, one account and one project made at start; the routes about other
   * people or the server answer 404. The cloud-only settings (database, mail, AI, setup code, admin
   * key) are not read in this mode, so an environment variable a desktop happens to have set (such as
   * DATABASE_URL) can never turn them on.
   */
  localMode?: boolean;
  /** LOCAL_USER: the person's name, as the desktop knows it; the account's username is made from it (localUsername). */
  localUser?: string;
  /** LOCAL_PROJECT_ID: the project's id, a uuid the desktop keeps so the dashboard's links survive restarts. */
  localProjectId?: string;
  /** LOCAL_PROJECT_NAME: the project's name (default "My project"). */
  localProjectName?: string;
  /**
   * The local mode's error reports of the dashboard: LOCAL_SENTRY_DSN (the public DSN of Collect Earth's Sentry
   * project, which the desktop passes) and LOCAL_RELEASE (Collect Earth's version). The local server itself loads no
   * Sentry: only the pages get it, in server-info.
   */
  localTelemetry?: DashboardTelemetry | null;
  /** WEB_DIR: the built dashboard (index.html + assets); undefined = web/dist of this package. */
  webDir?: string;
  /**
   * EXPLORER_API_URL: the Explorer's server, which gives plot design its areas by name (and with the key, a plot file's
   * columns from Earth Engine) through src/routes/grid.ts. Unset: neither is offered. Never read in the local mode.
   */
  explorerApiUrl?: string;
  /** EXPLORER_GRID_KEY: the key of the Explorer's grid columns. A secret: never sent in a response nor logged. */
  explorerGridKey?: string;
}

/** The only address the local mode listens on. */
export const LOCAL_HOST = '127.0.0.1';

/** The shortest DIGEST_SECRET accepted. */
export const MIN_DIGEST_SECRET_LENGTH = 32;

/**
 * OpenStreetMap's own tiles: no key, with the attribution its tile usage policy asks for
 * (operations.osmfoundation.org/policies/tiles). Fine for a project's coordinators; heavy
 * use needs another tile source (DEPLOY.md).
 */
export const OSM_TILES: MapTiles = {
  url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: '© OpenStreetMap contributors',
  attributionUrl: 'https://www.openstreetmap.org/copyright',
  maxZoom: 19,
};

/**
 * Esri's World Imagery: satellite and aerial pictures of the whole world, with no key, as the Open Foris
 * tools already show them; the attribution is the one Esri asks for. Another source, or none: DEPLOY.md.
 */
export const SATELLITE_TILES: MapTiles = {
  url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  attribution: 'Imagery © Esri, Maxar, Earthstar Geographics and the GIS User Community',
  attributionUrl: 'https://www.esri.com/en-us/legal/terms/full-master-agreement',
  maxZoom: 18,
};

/**
 * Gemini 3.8 Flash, as Agent Platform names it: "Model ID: gemini-3.8-flash", GA since
 * 2 September 2026, on the global endpoint, with function calling, structured output
 * and system instructions (docs.cloud.google.com/gemini-enterprise-agent-platform/
 * models/gemini/3-8-flash, checked 30 October 2026). The only Gemini 3.8 text model.
 */
export const DEFAULT_AI_MODEL = 'gemini-3.8-flash';
export const DEFAULT_AI_REGION = 'global';

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const local = env.LOCAL_MODE?.trim() ?? '';
  if (local !== '' && local !== '0' && local !== '1') {
    throw new Error(`Invalid LOCAL_MODE "${env.LOCAL_MODE}" (expected 1, or 0 / unset)`);
  }
  if (local === '1') {
    return loadLocalConfig(env);
  }
  const storeBackend = (env.STORE_BACKEND ?? 'memory') as Config['storeBackend'];
  if (storeBackend !== 'memory' && storeBackend !== 'postgres') {
    throw new Error(`Invalid STORE_BACKEND "${storeBackend}" (expected "memory" or "postgres")`);
  }
  if (storeBackend === 'postgres' && !env.DATABASE_URL) {
    throw new Error('STORE_BACKEND=postgres requires DATABASE_URL to be set');
  }
  return {
    port: Number(env.PORT ?? 8080),
    host: env.HOST ?? '0.0.0.0',
    storeBackend,
    databaseUrl: env.DATABASE_URL,
    migrationDatabaseUrl: nonEmpty(env.MIGRATION_DATABASE_URL?.trim()),
    adminApiKey: env.ADMIN_API_KEY && env.ADMIN_API_KEY.length > 0 ? env.ADMIN_API_KEY : undefined,
    linkSecret: nonEmpty(env.LINK_SECRET?.trim()),
    twoFactorKey: twoFactorKeyOf(env),
    publicBaseUrl: env.PUBLIC_BASE_URL && env.PUBLIC_BASE_URL.length > 0 ? env.PUBLIC_BASE_URL : undefined,
    migrateOnBoot: env.MIGRATE_ON_BOOT === 'true' || env.MIGRATE_ON_BOOT === '1',
    renderExternalUrl: nonEmpty(env.RENDER_EXTERNAL_URL),
    setupCode: nonEmpty(env.SETUP_CODE?.trim()),
    rateLimitPerMinute: rateLimitOf(env.RATE_LIMIT_PER_MINUTE),
    trustProxyHops: trustProxyHopsOf(env.TRUST_PROXY_HOPS),
    trustProxyAddresses: trustProxyAddressesOf(env.TRUST_PROXY_ADDRESSES),
    qualityWorkerMaxMb: qualityWorkerMaxMbOf(env.QUALITY_WORKER_MAX_MB),
    parsedCacheMb: wholeAtLeast('PARSED_FILES_CACHE_MB', env.PARSED_FILES_CACHE_MB, 8),
    servedCacheMb: wholeAtLeast('SERVED_FILES_CACHE_MB', env.SERVED_FILES_CACHE_MB, 8),
    projectFilesCacheMb: wholeAtLeast('PROJECT_FILES_CACHE_MB', env.PROJECT_FILES_CACHE_MB, 8),
    mapBuildsKept: wholeAtLeast('MAP_BUILDS_KEPT', env.MAP_BUILDS_KEPT, 1),
    projectStatesKept: wholeAtLeast('PROJECT_STATES_KEPT', env.PROJECT_STATES_KEPT, 1),
    dbPoolMax: wholeAtLeast('PG_POOL_MAX', env.PG_POOL_MAX, 1),
    dbConnectTimeoutMs: env.PG_CONNECT_TIMEOUT_MS === undefined || env.PG_CONNECT_TIMEOUT_MS.trim() === '' ? DEFAULT_CONNECT_TIMEOUT_MS : wholeAtLeast('PG_CONNECT_TIMEOUT_MS', env.PG_CONNECT_TIMEOUT_MS, 0),
    dbStatementTimeoutMs: wholeAtLeast('PG_STATEMENT_TIMEOUT_MS', env.PG_STATEMENT_TIMEOUT_MS, 1000),
    recordsBatchConcurrency: wholeAtLeast('RECORDS_BATCH_CONCURRENCY', env.RECORDS_BATCH_CONCURRENCY, 0),
    ...aiConfigOf(env, storeBackend),
    mapTiles: mapTilesOf(env),
    mapSatellite: mapSatelliteOf(env),
    ...mailConfigOf(env),
    ...latestVersionOf(env),
    ...explorerOf(env),
    trustForwardedHost: env.TRUST_FORWARDED_HOST === 'true' || env.TRUST_FORWARDED_HOST === '1',
    webDir: webDirOf(env.WEB_DIR),
    telemetry: telemetryConfigOf(env),
    ...(env.GOOGLE_CLOUD_PROJECT?.trim() ? { googleCloudProject: env.GOOGLE_CLOUD_PROJECT.trim() } : {}),
  };
}

/** The local dashboard's error reports: off unless the desktop gives a DSN, which must be an https one. */
function localTelemetryOf(env: NodeJS.ProcessEnv): DashboardTelemetry | null {
  const dsn = nonEmpty(env.LOCAL_SENTRY_DSN?.trim());
  if (dsn === undefined) return null;
  let ok = false;
  try {
    ok = new URL(dsn).protocol === 'https:';
  } catch {
    ok = false;
  }
  if (!ok) throw new Error(`Invalid LOCAL_SENTRY_DSN "${dsn}" (expected an https Sentry DSN)`);
  const release = nonEmpty(env.LOCAL_RELEASE?.trim());
  return { sentryDsn: dsn, environment: 'production', release: `collect-earth@${release ?? 'unknown'}` };
}

/**
 * The local mode's settings. Only what a single-person dashboard on the desktop uses is read; the
 * database, mail, AI, setup code and admin key are left unset whatever the environment says.
 */
function loadLocalConfig(env: NodeJS.ProcessEnv): Config {
  const host = nonEmpty(env.HOST?.trim()) ?? LOCAL_HOST;
  if (host !== LOCAL_HOST) {
    throw new Error(`LOCAL_MODE=1 listens on ${LOCAL_HOST} only: HOST "${env.HOST}" is refused (leave HOST unset or set it to ${LOCAL_HOST})`);
  }
  const portText = nonEmpty(env.PORT?.trim()) ?? '0';
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid PORT "${env.PORT}" (expected a port number, or 0 for a free one)`);
  }
  const localProjectId = nonEmpty(env.LOCAL_PROJECT_ID?.trim());
  if (localProjectId !== undefined && !isUuid(localProjectId)) {
    throw new Error(`Invalid LOCAL_PROJECT_ID "${env.LOCAL_PROJECT_ID}" (expected a uuid)`);
  }
  const localProjectName = nonEmpty(env.LOCAL_PROJECT_NAME?.trim());
  if (localProjectName !== undefined && localProjectName.length > 200) {
    throw new Error('LOCAL_PROJECT_NAME must be at most 200 characters');
  }
  return {
    port,
    host,
    storeBackend: 'memory',
    localMode: true,
    localUser: nonEmpty(env.LOCAL_USER?.trim()),
    localProjectId: localProjectId?.toLowerCase(),
    localProjectName,
    localTelemetry: localTelemetryOf(env),
    webDir: webDirOf(env.WEB_DIR),
    qualityWorkerMaxMb: qualityWorkerMaxMbOf(env.QUALITY_WORKER_MAX_MB),
    parsedCacheMb: wholeAtLeast('PARSED_FILES_CACHE_MB', env.PARSED_FILES_CACHE_MB, 8),
    servedCacheMb: wholeAtLeast('SERVED_FILES_CACHE_MB', env.SERVED_FILES_CACHE_MB, 8),
    projectFilesCacheMb: wholeAtLeast('PROJECT_FILES_CACHE_MB', env.PROJECT_FILES_CACHE_MB, 8),
    mapBuildsKept: wholeAtLeast('MAP_BUILDS_KEPT', env.MAP_BUILDS_KEPT, 1),
    projectStatesKept: wholeAtLeast('PROJECT_STATES_KEPT', env.PROJECT_STATES_KEPT, 1),
    aiConfigured: false,
    mapTiles: mapTilesOf(env),
    mapSatellite: mapSatelliteOf(env),
  };
}

/** TWO_FACTOR_KEY, checked: a short one is refused at start, not taken for a key that guards the codes. */
function twoFactorKeyOf(env: NodeJS.ProcessEnv): string | undefined {
  const key = nonEmpty(env.TWO_FACTOR_KEY?.trim());
  if (key !== undefined && key.length < MIN_LINK_SECRET_LENGTH) {
    throw new Error(`TWO_FACTOR_KEY is under ${MIN_LINK_SECRET_LENGTH} characters: it encrypts two-step sign-in's secrets (openssl rand -base64 32)`);
  }
  return key;
}

/** The shortest LINK_SECRET accepted when mail is sent (it signs the mails' links). */
export const MIN_LINK_SECRET_LENGTH = 32;

/** SMTP_URL, MAIL_FROM, DIGEST_SECRET and DIGEST_OIDC_*, checked: a server never starts with mail half set up. */
function latestVersionOf(env: NodeJS.ProcessEnv): Pick<Config, 'collectEarthLatestVersion'> {
  const v = env.COLLECT_EARTH_LATEST_VERSION?.trim();
  if (!v) return {};
  if (!/^\d+(\.\d+){0,3}$/.test(v)) throw new Error('COLLECT_EARTH_LATEST_VERSION must be a version: 1.23.20');
  return { collectEarthLatestVersion: v };
}

function mailConfigOf(env: NodeJS.ProcessEnv): Pick<Config, 'smtpUrl' | 'mailFrom' | 'digestSecret' | 'digestOidc'> {
  const smtpUrl = nonEmpty(env.SMTP_URL?.trim());
  const mailFrom = nonEmpty(env.MAIL_FROM?.trim());
  const digestSecret = nonEmpty(env.DIGEST_SECRET?.trim());
  if (smtpUrl) {
    parseSmtpUrl(smtpUrl); // throws with the reason
    if (!mailFrom) throw new Error('SMTP_URL is set but MAIL_FROM is not: set the address the mails come from (Collect Earth Cloud <noreply@example.org>)');
    // The mails' links never come from a request (whose Host a client chooses).
    if (!nonEmpty(env.PUBLIC_BASE_URL?.trim()) && !nonEmpty(env.RENDER_EXTERNAL_URL?.trim())) {
      throw new Error('SMTP_URL is set but PUBLIC_BASE_URL is not: set the address people open the dashboard at (https://ce-cloud.example.org); the mails\' links use it');
    }
    // Their own key, never one worked out from DATABASE_URL (a password change would break sent links).
    const link = env.LINK_SECRET?.trim() ?? '';
    if (link.length < MIN_LINK_SECRET_LENGTH) {
      throw new Error(`SMTP_URL is set but LINK_SECRET is not, or is under ${MIN_LINK_SECRET_LENGTH} characters: it signs the mails' links (openssl rand -base64 32)`);
    }
  }
  const audience = nonEmpty(env.DIGEST_OIDC_AUDIENCE?.trim());
  const email = nonEmpty(env.DIGEST_OIDC_EMAIL?.trim());
  if ((audience === undefined) !== (email === undefined)) {
    throw new Error('DIGEST_OIDC_AUDIENCE and DIGEST_OIDC_EMAIL go together: the endpoint\'s address and the scheduler\'s service account');
  }
  if (mailFrom && !isMailFrom(mailFrom)) throw new Error('MAIL_FROM must be an address: noreply@example.org or Name <noreply@example.org>');
  if (digestSecret && digestSecret.length < MIN_DIGEST_SECRET_LENGTH) {
    throw new Error(`DIGEST_SECRET must be at least ${MIN_DIGEST_SECRET_LENGTH} characters (openssl rand -base64 32)`);
  }
  return { smtpUrl, mailFrom, digestSecret, ...(audience && email ? { digestOidc: { audience, email } } : {}) };
}

/** EXPLORER_API_URL (https, or http on this machine; no trailing /) and EXPLORER_GRID_KEY. */
function explorerOf(env: NodeJS.ProcessEnv): Pick<Config, 'explorerApiUrl' | 'explorerGridKey'> {
  const url = nonEmpty(env.EXPLORER_API_URL?.trim())?.replace(/\/$/, '');
  if (url !== undefined && !isWebUrl(url)) {
    throw new Error(`Invalid EXPLORER_API_URL "${url}" (expected the https address of the Explorer's server, such as https://explorer.example.org)`);
  }
  return { explorerApiUrl: url, explorerGridKey: nonEmpty(env.EXPLORER_GRID_KEY?.trim()) };
}

/** https, or http for a tile server on this machine. */
function isWebUrl(value: string): boolean {
  try {
    const url = new URL(value.replace(/\{-?[a-z]\}/g, '0'));
    return url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
  } catch {
    return false;
  }
}

function mapTilesOf(env: NodeJS.ProcessEnv): MapTiles {
  return tilesOf(env, 'MAP_TILE', OSM_TILES, 'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
}

/** The satellite pictures of the analysis's map: Esri's unless another source is set; MAP_SATELLITE_URL=off for none. */
function mapSatelliteOf(env: NodeJS.ProcessEnv): MapTiles | null {
  if (['off', 'none'].includes(env.MAP_SATELLITE_URL?.trim().toLowerCase() ?? '')) {
    for (const rest of ['ATTRIBUTION', 'ATTRIBUTION_URL', 'MAX_ZOOM']) {
      if (nonEmpty(env[`MAP_SATELLITE_${rest}`]?.trim()) !== undefined) throw new Error(`MAP_SATELLITE_${rest} goes with a MAP_SATELLITE_URL, which is off`);
    }
    return null;
  }
  return tilesOf(env, 'MAP_SATELLITE', SATELLITE_TILES, SATELLITE_TILES.url);
}

/** A tile source from `<prefix>_URL`, `_ATTRIBUTION`, `_ATTRIBUTION_URL` and `_MAX_ZOOM`; `fallback` when the URL is unset. */
function tilesOf(env: NodeJS.ProcessEnv, prefix: 'MAP_TILE' | 'MAP_SATELLITE', fallback: MapTiles, example: string): MapTiles {
  const url = nonEmpty(env[`${prefix}_URL`]?.trim());
  const attribution = nonEmpty(env[`${prefix}_ATTRIBUTION`]?.trim());
  const attributionUrl = nonEmpty(env[`${prefix}_ATTRIBUTION_URL`]?.trim());
  const zoom = nonEmpty(env[`${prefix}_MAX_ZOOM`]?.trim());
  if (url === undefined) {
    if (attribution !== undefined || attributionUrl !== undefined || zoom !== undefined) {
      throw new Error(`${prefix}_ATTRIBUTION, ${prefix}_ATTRIBUTION_URL and ${prefix}_MAX_ZOOM go with ${prefix}_URL, which is not set`);
    }
    return fallback;
  }
  const unknown = (url.match(/\{[^}]*\}/g) ?? []).some((p) => !['{z}', '{x}', '{y}', '{-y}', '{s}', '{r}'].includes(p));
  if (unknown || !['{z}', '{x}', '{y}'].every((part) => url.includes(part)) || !isWebUrl(url)) {
    throw new Error(`Invalid ${prefix}_URL "${url}" (expected an https URL with {z}, {x} and {y} and no other placeholder than {-y}, {s} or {r}, such as ${example})`);
  }
  if (attribution === undefined || attribution.length > 300) {
    throw new Error(`${prefix}_ATTRIBUTION is needed with ${prefix}_URL (the text the tile source asks to show, at most 300 characters)`);
  }
  if (attributionUrl !== undefined && !isWebUrl(attributionUrl)) {
    throw new Error(`Invalid ${prefix}_ATTRIBUTION_URL "${attributionUrl}" (expected an https URL)`);
  }
  const maxZoom = zoom === undefined ? fallback.maxZoom : Number(zoom);
  if (!Number.isInteger(maxZoom) || maxZoom < 1 || maxZoom > 22) {
    throw new Error(`Invalid ${prefix}_MAX_ZOOM "${zoom}" (expected a whole number from 1 to 22)`);
  }
  return { url, attribution, attributionUrl: attributionUrl ?? null, maxZoom };
}

function aiConfigOf(
  env: NodeJS.ProcessEnv,
  storeBackend: Config['storeBackend'],
): Pick<Config, 'aiVertexApiKey' | 'aiVertexProject' | 'aiVertexRegion' | 'aiModel' | 'aiConfigured' | 'aiFake'> {
  const aiVertexApiKey = nonEmpty(env.AI_VERTEX_API_KEY?.trim());
  const aiVertexProject = nonEmpty(env.AI_VERTEX_PROJECT?.trim());
  const aiVertexRegion = nonEmpty(env.AI_VERTEX_REGION?.trim()) ?? DEFAULT_AI_REGION;
  const fake = env.AI_FAKE?.trim() ?? '';
  if (fake !== '' && fake !== '0' && fake !== '1') {
    throw new Error(`Invalid AI_FAKE "${env.AI_FAKE}" (expected 1, or 0 / unset)`);
  }
  const aiFake = fake === '1';
  if (aiFake && storeBackend !== 'memory') {
    throw new Error('AI_FAKE=1 is for development only and needs STORE_BACKEND=memory');
  }
  // Never on a real deployment: Cloud Run sets K_SERVICE, and production NODE_ENV=production.
  if (aiFake && (nonEmpty(env.K_SERVICE?.trim()) !== undefined || env.NODE_ENV?.trim() === 'production')) {
    throw new Error('AI_FAKE=1 is for development only: it is refused on Cloud Run (K_SERVICE) and with NODE_ENV=production');
  }
  return {
    aiVertexApiKey,
    aiVertexProject,
    aiVertexRegion,
    aiModel: nonEmpty(env.AI_MODEL?.trim()) ?? DEFAULT_AI_MODEL,
    aiConfigured: aiFake || aiVertexApiKey !== undefined || aiVertexProject !== undefined,
    ...(aiFake ? { aiFake } : {}),
  };
}

function qualityWorkerMaxMbOf(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') {
    return undefined;
  }
  const n = Number(value);
  if (!Number.isInteger(n) || n < 64) {
    throw new Error(`Invalid QUALITY_WORKER_MAX_MB "${value}" (expected a whole number of MB, at least 64)`);
  }
  return n;
}

/** A whole number of at least `min` from the environment; undefined when unset or empty. */
function wholeAtLeast(name: string, value: string | undefined, min: number): number | undefined {
  if (value === undefined || value.trim() === '') {
    return undefined;
  }
  const n = Number(value);
  if (!Number.isInteger(n) || n < min) {
    throw new Error(`Invalid ${name} "${value}" (expected a whole number, at least ${min})`);
  }
  return n;
}

function nonEmpty(value: string | undefined): string | undefined {
  return value && value.length > 0 ? value : undefined;
}

function trustProxyHopsOf(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') {
    return undefined;
  }
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) {
    throw new Error(`Invalid TRUST_PROXY_HOPS "${value}" (expected a whole number, at least 1)`);
  }
  return n;
}

function trustProxyAddressesOf(value: string | undefined): string[] | undefined {
  const list = (value ?? '').split(',').map((part) => part.trim()).filter((part) => part !== '');
  if (list.length === 0) {
    return undefined;
  }
  try {
    trustedAddresses(list);
  } catch (err) {
    throw new Error(`Invalid TRUST_PROXY_ADDRESSES "${value}" (expected IPs, CIDR ranges, loopback, linklocal or uniquelocal, by commas): ${(err as Error).message}`);
  }
  return list;
}

function rateLimitOf(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') {
    return undefined;
  }
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(`Invalid RATE_LIMIT_PER_MINUTE "${value}" (expected a whole number, 0 = off)`);
  }
  return n;
}

/** WEB_DIR, from the working folder when relative: the static file server takes only absolute paths. */
function webDirOf(value: string | undefined): string | undefined {
  const dir = nonEmpty(value?.trim());
  return dir === undefined ? undefined : resolve(dir);
}
