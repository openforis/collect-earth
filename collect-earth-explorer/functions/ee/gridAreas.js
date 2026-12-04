const { ee } = require("./auth");
const { evaluate } = require("./promise");
const { NotFound } = require("../lib/errors");
const { areaList, outlineWithin } = require("../lib/gridAreas");

const gaul = (level, dataset = "GAUL") => ee.FeatureCollection(`FAO/${dataset}/2015/level${level}`);
const CODE = ["ADM0_CODE", "ADM1_CODE", "ADM2_CODE"];
const NAME = ["ADM0_NAME", "ADM1_NAME", "ADM2_NAME"];

/** The areas of `level` inside the area `parent` of the level above (all countries for level 0), sorted by name. */
async function gridAreas(level, parent) {
  const areas = level === 0 ? gaul(0) : gaul(level).filter(ee.Filter.eq(CODE[level - 1], parent));
  // reduceColumns reads properties only, so no geometry is computed.
  const { list } = await evaluate(areas.reduceColumns(ee.Reducer.toList(2), [CODE[level], NAME[level]]));
  if (list.length === 0) throw new NotFound("no such area");
  return { areas: areaList(list) };
}

/**
 * One area's outline as a GeoJSON Feature, simplified enough to be cached (lib/gridAreas.js outlineWithin): a province
 * or district from the full GAUL at 100 m, else GAUL's ready-simplified 500 m copy as it is, else that at 1,600 m.
 * Countries skip the full GAUL (slow for the large ones); a step that is late is given up for the next.
 */
async function gridOutline(level, code) {
  const areas = gaul(level).filter(ee.Filter.eq(CODE[level], code));
  const name = await evaluate(areas.aggregate_first(NAME[level]));
  if (name === null || name === undefined) throw new NotFound("no such area");
  const simplified = gaul(level, "GAUL_SIMPLIFIED_500m").filter(ee.Filter.eq(CODE[level], code)).union(1).geometry();
  const { geometry, toleranceM } = await outlineWithin([
    ...(level > 0 ? [[100, () => evaluate(areas.union(100).geometry().simplify(100))]] : []),
    [500, () => evaluate(simplified)],
    [1600, () => evaluate(simplified.simplify(1600))],
  ]);
  return { type: "Feature", properties: { level, code, name, toleranceM }, geometry: { type: geometry.type, coordinates: geometry.coordinates } };
}

module.exports = { gridAreas, gridOutline };
