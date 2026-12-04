const { BadRequest } = require("./errors");

// A Firestore document holds at most 1 MiB, and the outline is cached as JSON text.
const MAX_OUTLINE_CHARS = 900_000;

/** GAUL's `[[code, name], ...]` as `[{ code, name }]` sorted by name, a repeated code once. */
function areaList(list) {
  const byCode = new Map(list.map(([code, name]) => [code, { code, name }]));
  return [...byCode.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** A geometry with only its polygons: simplifying can leave lines or points in a GeometryCollection. */
function polygonsOnly(geometry) {
  if (geometry.type !== "GeometryCollection") return geometry;
  const coordinates = geometry.geometries.flatMap((g) => g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []);
  return { type: "MultiPolygon", coordinates };
}

/** Tries `steps` (`[[toleranceM, () => geometry promise], ...]`) in turn until the outline fits the cache. */
async function outlineWithin(steps) {
  for (const [toleranceM, outline] of steps) {
    const geometry = polygonsOnly(await outline());
    if (JSON.stringify(geometry).length <= MAX_OUTLINE_CHARS) return { geometry, toleranceM };
  }
  throw new BadRequest("this area's outline is too detailed; upload its boundary instead");
}

module.exports = { areaList, polygonsOnly, outlineWithin };
