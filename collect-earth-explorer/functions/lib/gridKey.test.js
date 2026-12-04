const { test } = require("node:test");
const assert = require("node:assert/strict");
const { checkGridKey } = require("./gridKey");
const { Unauthorized } = require("./errors");

test("the right key passes", () => {
  assert.doesNotThrow(() => checkGridKey("s3cret-key", "s3cret-key"));
});

test("a wrong, missing or unconfigured key is a 401", () => {
  for (const [given, expected] of [["wrong", "s3cret-key"], ["s3cret-key-longer", "s3cret-key"], [undefined, "s3cret-key"], ["", "s3cret-key"], ["", ""], ["s3cret-key", ""], ["s3cret-key", undefined], [undefined, undefined]]) {
    assert.throws(() => checkGridKey(given, expected), (err) => {
      assert.ok(err instanceof Unauthorized);
      assert.equal(err.status, 401);
      assert.equal(err.code, "unauthorized");
      assert.equal(err.retryable, undefined);
      assert.equal(err.message, "a valid key is required");
      return true;
    });
  }
});
