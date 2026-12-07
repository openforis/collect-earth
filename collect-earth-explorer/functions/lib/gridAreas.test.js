const { test } = require("node:test");
const assert = require("node:assert/strict");
const { areaList, polygonsOnly, outlineWithin } = require("./gridAreas");

test("areaList sorts by name and drops a repeated code", () => {
  assert.deepEqual(areaList([[3, "Zamora"], [1, "Ávila"], [2, "Burgos"], [1, "Ávila"]]), [
    { code: 1, name: "Ávila" }, { code: 2, name: "Burgos" }, { code: 3, name: "Zamora" },
  ]);
});

test("polygonsOnly keeps the polygons of a GeometryCollection", () => {
  const square = [[[0, 0], [1, 0], [1, 1], [0, 0]]];
  assert.deepEqual(polygonsOnly({ type: "Polygon", coordinates: square }), { type: "Polygon", coordinates: square });
  assert.deepEqual(polygonsOnly({ type: "GeometryCollection", geometries: [
    { type: "LineString", coordinates: [[0, 0], [1, 1]] },
    { type: "Polygon", coordinates: square },
    { type: "MultiPolygon", coordinates: [square, square] },
    { type: "Point", coordinates: [0, 0] },
  ] }), { type: "MultiPolygon", coordinates: [square, square, square] });
});

const geometry = (n) => ({ type: "Polygon", coordinates: [[["x".repeat(n)]]] });

test("outlineWithin takes the first step whose outline is small enough", async () => {
  const asked = [];
  const step = (tol, n) => [tol, async () => { asked.push(tol); return geometry(n); }];
  const r = await outlineWithin([step(100, 1_000_000), step(500, 500), step(1600, 10)]);
  assert.deepEqual(asked, [100, 500]);
  assert.equal(r.toleranceM, 500);
  assert.deepEqual(r.geometry, geometry(500));
});

test("outlineWithin refuses an outline too large at every step", async () => {
  await assert.rejects(outlineWithin([[500, async () => geometry(1_000_000)], [1600, async () => geometry(950_000)]]), {
    status: 400, message: "this area's outline is too detailed; upload its boundary instead",
  });
});

test("outlineWithin gives up a step that does not answer in time and takes the next", async () => {
  const never = () => new Promise(() => {});
  const r = await outlineWithin([[100, never], [500, async () => geometry(10)]], 20);
  assert.equal(r.toleranceM, 500);
  await assert.rejects(outlineWithin([[500, never], [1600, never]], 20), { status: 400 });
});

test("outlineWithin passes over a step that fails and throws the last failure when no step answered", async () => {
  const memory = async () => { throw new Error("User memory limit exceeded."); };
  const r = await outlineWithin([[100, memory], [500, async () => geometry(10)]], 20);
  assert.equal(r.toleranceM, 500);
  await assert.rejects(outlineWithin([[100, memory], [500, async () => { throw new Error("last"); }]], 20), { message: "last" });
  await assert.rejects(outlineWithin([[100, memory], [500, async () => geometry(1_000_000)]], 20), { status: 400 });
});
