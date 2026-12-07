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

// GAUL's Canada never answers: a step this late is given up, so the caller hears "upload" within the function's 300 s.
const STEP_MS = 60_000;

/**
 * Tries `steps` (`[[toleranceM, () => geometry promise], ...]`) in turn until an outline comes within `stepMs` and
 * fits the cache. A step that fails (e.g. Earth Engine's memory limit) is passed over like a late one; when no step
 * answered at all, the last failure is thrown.
 */
async function outlineWithin(steps, stepMs = STEP_MS) {
  let answered = false, failure;
  for (const [toleranceM, outline] of steps) {
    let timer, answer;
    const late = new Promise((resolve) => { timer = setTimeout(resolve, stepMs); });
    try {
      answer = await Promise.race([outline(), late]);
    } catch (err) {
      failure = err;
    } finally {
      clearTimeout(timer);
    }
    if (!answer) continue;
    answered = true;
    const geometry = polygonsOnly(answer);
    if (JSON.stringify(geometry).length <= MAX_OUTLINE_CHARS) return { geometry, toleranceM };
  }
  if (failure && !answered) throw failure;
  throw new BadRequest("this area's outline is too detailed; upload its boundary instead");
}

module.exports = { areaList, polygonsOnly, outlineWithin };
