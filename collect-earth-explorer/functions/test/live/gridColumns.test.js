const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./loadSecret");
const { eeAuth } = require("../../ee/auth");
const { gridColumns } = require("../../ee/gridColumns");
const { COLUMNS } = require("../../lib/gridRequest");

const live = { skip: !process.env.EE_LIVE };
// Public places, never plot data: a mountain, a lowland city, the open sea, and the Arctic beyond SRTM's 60°N.
const MONT_BLANC = [45.8326, 6.8652];
const AMSTERDAM = [52.37, 4.89];
const MID_ATLANTIC = [0, -30];
const ARCTIC_SEA = [80, 0];

test("all ten columns at a mountain, a lowland and the sea, in the order sent", live, async () => {
  await eeAuth();
  const t = Date.now();
  const r = await gridColumns([MID_ATLANTIC, MONT_BLANC, AMSTERDAM, ARCTIC_SEA], COLUMNS);
  console.log("grid columns, 4 points:", Date.now() - t, "ms");
  assert.deepEqual(r.columns, COLUMNS);
  const [sea, mountain, city, arctic] = r.rows.map((row) => Object.fromEntries(COLUMNS.map((c, i) => [c, row[i]])));
  for (const c of COLUMNS.slice(0, 7)) {
    assert.equal(sea[c], 0, c);
    assert.equal(arctic[c], 0, c);
    assert.ok(Number.isInteger(mountain[c]) && Number.isInteger(city[c]), c);
  }
  for (const c of ["country", "province", "district"]) {
    assert.equal(sea[c], "", c);
    assert.equal(arctic[c], "", c);
  }
  assert.ok(mountain.elevation > 4000, String(mountain.elevation));
  assert.ok(mountain.slope > 0 && mountain.kapos > 0);
  assert.ok(city.elevation >= -10 && city.elevation <= 30, String(city.elevation));
  assert.equal(city.country, "Netherlands");
  assert.ok(city.province && city.district);
  assert.ok(city.climate > 0 && city.gez > 0 && city.soil > 0);
});

test("a single raster column is named after its band", live, async () => {
  await eeAuth();
  const r = await gridColumns([MONT_BLANC, MID_ATLANTIC], ["elevation"]);
  assert.equal(r.rows.length, 2);
  assert.ok(r.rows[0][0] > 4000);
  assert.deepEqual(r.rows[1], [0]);
});

test("names only", live, async () => {
  await eeAuth();
  const r = await gridColumns([AMSTERDAM, MID_ATLANTIC], ["country", "district"]);
  assert.equal(r.rows[0][0], "Netherlands");
  assert.ok(r.rows[0][1]);
  assert.deepEqual(r.rows[1], ["", ""]);
});
