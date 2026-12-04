const { test } = require("node:test");
const assert = require("node:assert/strict");
const { parseAreasRequest, parseOutlineRequest, parseColumnsRequest, MAX_POINTS, COLUMNS } = require("./gridRequest");

const bad = (fn, re) => assert.throws(fn, { status: 400, code: "bad_request", message: re });

test("areas: level 0 without parent, levels 1 and 2 with one", () => {
  assert.deepEqual(parseAreasRequest({ level: 0 }), { level: 0, parent: null });
  assert.deepEqual(parseAreasRequest({ level: 1, parent: 229 }), { level: 1, parent: 229 });
  assert.deepEqual(parseAreasRequest({ level: 2, parent: 0 }), { level: 2, parent: 0 });
});

test("areas: refuses a bad level or parent", () => {
  bad(() => parseAreasRequest({}), /level/);
  bad(() => parseAreasRequest(null), /level/);
  bad(() => parseAreasRequest({ level: 3 }), /level/);
  bad(() => parseAreasRequest({ level: "1", parent: 1 }), /level/);
  bad(() => parseAreasRequest({ level: 0, parent: 229 }), /parent/);
  bad(() => parseAreasRequest({ level: 1 }), /parent/);
  bad(() => parseAreasRequest({ level: 1, parent: -1 }), /parent/);
  bad(() => parseAreasRequest({ level: 1, parent: 10_000_000 }), /parent/);
  bad(() => parseAreasRequest({ level: 1, parent: 1.5 }), /parent/);
  bad(() => parseAreasRequest({ level: 2, parent: "229" }), /parent/);
});

test("outline: a level and a code", () => {
  assert.deepEqual(parseOutlineRequest({ level: 0, code: 229 }), { level: 0, code: 229 });
  assert.deepEqual(parseOutlineRequest({ level: 2, code: 9_999_999 }), { level: 2, code: 9_999_999 });
  bad(() => parseOutlineRequest({ level: 0 }), /code/);
  bad(() => parseOutlineRequest({ level: 1, code: null }), /code/);
  bad(() => parseOutlineRequest({ level: 5, code: 1 }), /level/);
});

test("columns: accepts points and known columns", () => {
  const body = { points: [[45.8, 6.8], [-90, -180], [90, 180]], columns: ["elevation", "country"] };
  assert.deepEqual(parseColumnsRequest(body), body);
  assert.equal(MAX_POINTS, 2000);
  assert.deepEqual(COLUMNS, ["elevation", "slope", "aspect", "climate", "soil", "gez", "kapos", "country", "province", "district"]);
  const many = Array.from({ length: MAX_POINTS }, () => [0, 0]);
  assert.equal(parseColumnsRequest({ points: many, columns: COLUMNS }).points.length, MAX_POINTS);
});

test("columns: refuses bad point lists", () => {
  const cols = ["elevation"];
  bad(() => parseColumnsRequest({ columns: cols }), /points/);
  bad(() => parseColumnsRequest({ points: [], columns: cols }), /points/);
  bad(() => parseColumnsRequest({ points: Array.from({ length: MAX_POINTS + 1 }, () => [0, 0]), columns: cols }), /2000/);
});

test("columns: refuses a bad point without repeating it", () => {
  const cols = ["elevation"];
  for (const p of [[91, 0], [-91, 0], [0, 181], [0, -181], [1, 2, 3], [1], ["1", 2], [NaN, 0], [12.3456, null], { lat: 1, lng: 2 }, null]) {
    assert.throws(() => parseColumnsRequest({ points: [[0, 0], p], columns: cols }), (err) => {
      assert.equal(err.status, 400);
      assert.equal(err.message, "point 1 is not a [latitude, longitude] pair");
      return true;
    });
  }
});

test("columns: refuses bad column lists", () => {
  const points = [[0, 0]];
  bad(() => parseColumnsRequest({ points }), /columns/);
  bad(() => parseColumnsRequest({ points, columns: [] }), /columns/);
  bad(() => parseColumnsRequest({ points, columns: ["height"] }), /height/);
  bad(() => parseColumnsRequest({ points, columns: ["slope", "slope"] }), /twice/);
  bad(() => parseColumnsRequest({ points, columns: "slope" }), /columns/);
});
