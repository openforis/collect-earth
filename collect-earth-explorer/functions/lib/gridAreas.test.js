const { test } = require("node:test");
const assert = require("node:assert/strict");
const { areaList, polygonsOnly, outlineWithin, TOLERANCES_M } = require("./gridAreas");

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

test("outlineWithin takes the first tolerance whose outline is small enough", async () => {
  const asked = [];
  const sizes = { 100: 1_000_000, 400: 500, 1600: 10 };
  const geometry = (n) => ({ type: "Polygon", coordinates: [[["x".repeat(n)]]] });
  const r = await outlineWithin(async (tol) => { asked.push(tol); return geometry(sizes[tol]); });
  assert.deepEqual(asked, [100, 400]);
  assert.equal(r.toleranceM, 400);
  assert.deepEqual(r.geometry, geometry(500));
});

test("outlineWithin refuses an outline too large at every tolerance", async () => {
  await assert.rejects(outlineWithin(async () => ({ type: "Polygon", coordinates: [["x".repeat(1_000_000)]] })), {
    status: 400, message: "this area's outline is too detailed; upload its boundary instead",
  });
  assert.deepEqual(TOLERANCES_M, [100, 400, 1600]);
});
