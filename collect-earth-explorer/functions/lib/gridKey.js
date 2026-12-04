const crypto = require("node:crypto");
const { Unauthorized } = require("./errors");

const digest = (s) => crypto.createHash("sha256").update(String(s)).digest();

/** Throws Unauthorized unless `given` equals the configured key; no key configured refuses every request. */
function checkGridKey(given, expected) {
  // Digests have equal lengths, so timingSafeEqual compares in constant time whatever the key's length.
  const ok = typeof expected === "string" && expected !== "" && typeof given === "string" && crypto.timingSafeEqual(digest(given), digest(expected));
  if (!ok) throw new Unauthorized("a valid key is required");
}

module.exports = { checkGridKey };
