const { BadRequest } = require("./errors");

const MAX_POINTS = 2000;
const COLUMNS = ["elevation", "slope", "aspect", "climate", "soil", "gez", "kapos", "country", "province", "district"];
const MAX_CODE = 9_999_999;

function level(body) {
  const l = body && body.level;
  if (l !== 0 && l !== 1 && l !== 2) throw new BadRequest("level must be 0, 1 or 2");
  return l;
}

// GAUL codes are whole numbers.
function code(value, name) {
  if (!Number.isInteger(value) || value < 0 || value > MAX_CODE) throw new BadRequest(`${name} must be a whole number from 0 to ${MAX_CODE}`);
  return value;
}

/** `{ level: 0 }`, or `{ level: 1|2, parent }` with the GAUL code of the area above. */
function parseAreasRequest(body) {
  const l = level(body);
  if (l === 0) {
    if (body.parent !== undefined) throw new BadRequest("parent is not allowed for level 0");
    return { level: 0, parent: null };
  }
  return { level: l, parent: code(body.parent, "parent") };
}

/** `{ level, code }` of one GAUL area. */
function parseOutlineRequest(body) {
  return { level: level(body), code: code(body.code, "code") };
}

const isPair = (p) => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])
  && p[0] >= -90 && p[0] <= 90 && p[1] >= -180 && p[1] <= 180;

/** `{ points: [[lat, lng], ...], columns }`. Messages never repeat a coordinate: plot locations are confidential. */
function parseColumnsRequest(body) {
  const points = body && body.points;
  if (!Array.isArray(points) || points.length === 0) throw new BadRequest("points must be a non-empty array");
  if (points.length > MAX_POINTS) throw new BadRequest(`at most ${MAX_POINTS} points per request`);
  points.forEach((p, i) => {
    if (!isPair(p)) throw new BadRequest(`point ${i} is not a [latitude, longitude] pair`);
  });
  const columns = body.columns;
  if (!Array.isArray(columns) || columns.length === 0) throw new BadRequest("columns must be a non-empty array");
  columns.forEach((c, i) => {
    if (!COLUMNS.includes(c)) throw new BadRequest(`unknown column ${JSON.stringify(c)}; known: ${COLUMNS.join(", ")}`);
    if (columns.indexOf(c) !== i) throw new BadRequest(`column ${c} is asked twice`);
  });
  return { points, columns };
}

module.exports = { parseAreasRequest, parseOutlineRequest, parseColumnsRequest, MAX_POINTS, COLUMNS };
