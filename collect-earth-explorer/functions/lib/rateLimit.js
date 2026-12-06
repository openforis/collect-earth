const { RateLimited } = require("./errors");

/**
 * Fixed one-minute windows in this instance's memory: `take(address)` counts one computation for the address and
 * throws RateLimited past `limit` in its window, or while the address has `running` computations not yet finished.
 * It returns the function to call when the computation finishes (also when it fails). Expired windows are dropped
 * once a window, so the map stays small.
 */
function createRateLimit({ limit = 600, running = 8, windowMs = 60_000, now = Date.now } = {}) {
  const windows = new Map();
  const busy = new Map();
  let swept = now();
  function take(address) {
    const t = now();
    if (t - swept >= windowMs) {
      for (const [a, w] of windows) if (t - w.start >= windowMs) windows.delete(a);
      swept = t;
    }
    // Slow computations hold an instance's 10 slots (index.js concurrency) for minutes, and each instance counts on its
    // own: 8 leaves one interpreter's new plot (about 5 at once) alone but keeps one address from holding them all.
    if ((busy.get(address) ?? 0) >= running) throw new RateLimited("too many computations running from this address; try again shortly");
    const w = windows.get(address);
    if (!w || t - w.start >= windowMs) windows.set(address, { start: t, count: 1 });
    else if (w.count >= limit) throw new RateLimited("too many computations from this address; try again in a minute");
    else w.count++;
    busy.set(address, (busy.get(address) ?? 0) + 1);
    return () => {
      const left = busy.get(address) - 1;
      if (left > 0) busy.set(address, left);
      else busy.delete(address);
    };
  }
  return { take, size: () => windows.size };
}

/**
 * The client's address: Google's front end appends it as the last X-Forwarded-For entry (the earlier ones are
 * whatever the client sent), else the socket's peer.
 */
function clientAddress(req) {
  const forwarded = req.headers["x-forwarded-for"];
  const last = typeof forwarded === "string" ? forwarded.split(",").pop().trim() : "";
  return last || (req.socket && req.socket.remoteAddress) || "unknown";
}

module.exports = { createRateLimit, clientAddress };
