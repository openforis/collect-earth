const { cacheKey } = require("./lib/cacheKey");
const { BadRequest, NotFound } = require("./lib/errors");

const COLLECTION = "cache";
/**
 * "No imagery here" and "outline too detailed" answers are kept for an hour: new scenes arrive, but asking again every
 * page view is waste (a refused outline costs about two minutes of a slot).
 */
const NOT_FOUND_TTL = 3600;

/** Milliseconds for an `expiresAt` read back from Firestore (Timestamp) or from a plain Date/number. */
function expiresAtMillis(expiresAt) {
  if (expiresAt && typeof expiresAt.toMillis === "function") return expiresAt.toMillis();
  const ms = new Date(expiresAt).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Builds a result cache on top of a Firestore-like client (`db.collection(name).doc(id).get()/set()`).
 * `now` and `warn` are injectable for tests. Cache failures never fail a request: a read error
 * is treated as a miss and a write error is only logged.
 */
function createCache(db, { now = Date.now, warn = (...args) => console.warn(...args) } = {}) {
  async function read(ref) {
    try {
      const snap = await ref.get();
      if (!snap.exists) return null;
      const data = snap.data();
      if (!data || expiresAtMillis(data.expiresAt) <= now()) return null;
      // JSON text since Firestore refused arrays in arrays (CCDC segments); older entries are plain objects.
      return typeof data.value === "string" ? JSON.parse(data.value) : data.value;
    } catch (err) {
      warn("cache read failed:", err && err.message ? err.message : String(err));
      return null;
    }
  }

  async function write(ref, endpoint, value, ttlSeconds) {
    // Awaited before the reply: Cloud Functions throttles the CPU once the response is sent, which can lose the write.
    try {
      await ref.set({ endpoint, value: JSON.stringify(value), expiresAt: new Date(now() + ttlSeconds * 1000) });
    } catch (err) {
      warn("cache write failed:", err && err.message ? err.message : String(err));
    }
  }

  /** Computes in flight in this instance, by cache key: a second identical request waits for the first. */
  const inFlight = new Map();

  async function computeAndStore(ref, endpoint, ttlSeconds, compute) {
    let value;
    try {
      value = await compute();
    } catch (err) {
      if (err instanceof NotFound) await write(ref, endpoint, { notFound: err.message }, NOT_FOUND_TTL);
      else if (err instanceof BadRequest) await write(ref, endpoint, { badRequest: err.message }, NOT_FOUND_TTL);
      throw err;
    }
    await write(ref, endpoint, value, ttlSeconds);
    return value;
  }

  /**
   * Returns the cached value (with `cached: true`) for this endpoint/plot/dates/extras, or runs
   * `compute` and stores its result for `ttlSeconds`. A cached NotFound or BadRequest is thrown again. `beforeCompute` (the rate
   * limit) runs only for the caller that starts a computation, so its error never reaches one that joins it; the
   * function it returns, if any, is called once the computation has finished.
   */
  async function withCache(endpoint, parsed, extras, ttlSeconds, compute, beforeCompute) {
    const key = cacheKey(endpoint, parsed, extras);
    const ref = db.collection(COLLECTION).doc(key);
    const hit = await read(ref);
    if (hit !== null) {
      if (typeof hit.notFound === "string") throw new NotFound(hit.notFound);
      if (typeof hit.badRequest === "string") throw new BadRequest(hit.badRequest);
      return { ...hit, cached: true };
    }
    if (!inFlight.has(key)) {
      const release = beforeCompute && beforeCompute(); // synchronous: nobody can join between the check and the set
      inFlight.set(key, computeAndStore(ref, endpoint, ttlSeconds, compute).finally(() => {
        inFlight.delete(key);
        if (release) release();
      }));
    }
    return inFlight.get(key);
  }

  return { withCache };
}

/**
 * The production cache, built on first use so that requiring this module (unit tests,
 * `node -e require`) never initialises firebase-admin or opens a Firestore connection.
 * Under `firebase emulators:start` firebase-admin picks up FIRESTORE_EMULATOR_HOST automatically.
 */
let defaultCache;
function getDefaultCache() {
  if (!defaultCache) {
    const { getApps, initializeApp } = require("firebase-admin/app");
    const { getFirestore } = require("firebase-admin/firestore");
    if (!getApps().length) initializeApp();
    // Named database: the project's (default) one is in Datastore mode and belongs to other services.
    defaultCache = createCache(getFirestore("explorer"));
  }
  return defaultCache;
}

const withCache = (...args) => getDefaultCache().withCache(...args);

module.exports = { createCache, withCache, getDefaultCache, COLLECTION };
