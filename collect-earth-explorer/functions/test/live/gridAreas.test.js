const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./loadSecret");
const { eeAuth } = require("../../ee/auth");
const { gridAreas, gridOutline } = require("../../ee/gridAreas");

const live = { skip: !process.env.EE_LIVE };
const SPAIN = 229;
const MADRID_REGION = 2729; // GAUL's "Comunidad de Madrid"

test("countries, Spain's provinces and Madrid's districts come from GAUL by name", live, async () => {
  await eeAuth();
  const countries = (await gridAreas(0, null)).areas;
  assert.deepEqual(countries.find((a) => a.name === "Spain"), { code: SPAIN, name: "Spain" });
  assert.ok(countries.length > 200);
  const provinces = (await gridAreas(1, SPAIN)).areas;
  assert.deepEqual(provinces.find((a) => a.code === MADRID_REGION), { code: MADRID_REGION, name: "Comunidad de Madrid" });
  assert.deepEqual(provinces.map((a) => a.name), provinces.map((a) => a.name).sort((a, b) => a.localeCompare(b)));
  const districts = (await gridAreas(2, MADRID_REGION)).areas;
  assert.ok(districts.some((a) => a.name === "Madrid"), districts.map((a) => a.name).join(", "));
});

test("a district's outline is a polygon simplified at 100 m", live, async () => {
  await eeAuth();
  const madrid = (await gridAreas(2, MADRID_REGION)).areas.find((a) => a.name === "Madrid");
  const t = Date.now();
  const f = await gridOutline(2, madrid.code);
  console.log("outline of Madrid's district", Date.now() - t, "ms,", JSON.stringify(f).length, "chars");
  assert.equal(f.type, "Feature");
  assert.deepEqual(f.properties, { level: 2, code: madrid.code, name: "Madrid", toleranceM: 100 });
  assert.match(f.geometry.type, /^(Multi)?Polygon$/);
});

test("a country's outline comes from the 500 m boundaries", live, async () => {
  await eeAuth();
  const f = await gridOutline(0, SPAIN);
  assert.equal(f.properties.name, "Spain");
  assert.ok([500, 1600].includes(f.properties.toleranceM), String(f.properties.toleranceM));
  assert.match(f.geometry.type, /^(Multi)?Polygon$/);
});

test("an unknown code is a NotFound", live, async () => {
  await eeAuth();
  await assert.rejects(gridAreas(1, 9_999_999), { status: 404 });
  await assert.rejects(gridOutline(0, 9_999_999), { status: 404 });
});
