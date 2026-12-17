const { ee } = require("./auth");
const { tileUrlUnlessEmpty, evaluate } = require("./promise");
const { landsatSceneCollection } = require("./landsat");
const { LANDSAT_VIZ, LANDSAT_TRUE_VIZ } = require("./landsatComposite");
const { sentinel2SceneCollection, sentinel2TrueColour, sharpenSwir, SENTINEL_FALSE_COLOUR } = require("./sentinel2");
const { hlsSceneCollection, HLS_FALSE_COLOUR } = require("./hls");
const { BadRequest, notFoundIfEmpty } = require("../lib/errors");

/**
 * Per request sensor (not the Landsat sensor table of lib/sensors.js): the scenes at an instant, their false-colour
 * visualisation, the false-colour and true-colour images (visualised), label prefix and near-infrared/red band names.
 */
const SCENES = {
  landsat: { collection: landsatSceneCollection, viz: LANDSAT_VIZ, falseColour: (i) => i.visualize(LANDSAT_VIZ), trueColour: (i) => i.visualize(LANDSAT_TRUE_VIZ), name: "Landsat", nirRed: ["nir", "red"] },
  // The Sentinel-2 scene keeps the product's band names.
  sentinel2: { collection: sentinel2SceneCollection, viz: SENTINEL_FALSE_COLOUR, falseColour: (i) => sharpenSwir(i).visualize(SENTINEL_FALSE_COLOUR), trueColour: (i) => sentinel2TrueColour(i, ["B4", "B3", "B2"]), name: "Sentinel-2", nirRed: ["B8", "B4"] },
  hls: { collection: hlsSceneCollection, viz: HLS_FALSE_COLOUR, falseColour: (i) => i.visualize(HLS_FALSE_COLOUR), trueColour: (i) => i.visualize({ ...HLS_FALSE_COLOUR, bands: ["red", "green", "blue"] }), name: "HLS", nirRed: ["nir", "red"] },
};
const SCENE_BANDS = ["false-colour", "true-colour"];
const SCENE_SENSORS = Object.keys(SCENES);

/**
 * Pure validation of the scene request fields. `timeStart` is epoch
 * milliseconds and may arrive as a numeric string; it is coerced with Number.
 * Throws BadRequest (400) so the route can answer before touching Earth Engine.
 */
function validateSceneRequest(body) {
  const { sensor, timeStart, bands } = body || {};
  if (!SCENE_SENSORS.includes(sensor)) throw new BadRequest(`sensor must be ${SCENE_SENSORS.join(" or ")}`);
  if (bands !== undefined && !SCENE_BANDS.includes(bands)) throw new BadRequest(`bands must be ${SCENE_BANDS.join(" or ")}`);
  const ms = typeof timeStart === "string" && timeStart.trim() === "" ? NaN : Number(timeStart);
  // A Date's getTime, not the number itself: 1e20 is finite but no date, and toISOString would throw a 500.
  if (!Number.isFinite(new Date(ms).getTime())) throw new BadRequest("timeStart (ms since epoch) is required");
  // Only a non-default bands joins the cache key, so a standard scene keeps the key it always had.
  return { sensor, timeStart: ms, ...(bands === "true-colour" && { bands }) };
}

/**
 * Tile URL for one scene (false colour, or true colour with `bands` "true-colour") identified by its system:time_start, as
 * returned in the NDVI series or the CCDC observed points: an unmasked Landsat
 * scene from any Landsat sensor (no per-sensor date windows, since the CCDC
 * collection has none: see landsatSceneCollection), the Sentinel-2 scene
 * (SR when available) or the HLS L30 or S30 scene. `start` and `end` are not used for the lookup: the
 * scene is identified by its instant alone. Rejects with a 404 not_found when
 * no scene has that system:time_start, whatever getMap made of the empty first().
 * `sensor`, `timeStart` and `bands` as validateSceneRequest returns them (the routes call it first).
 */
async function sceneTiles(plot, start, end, sensor, timeStart, bands) {
  const { scenes, image, label, empty } = sceneAt(plot, sensor, timeStart);
  const shown = SCENES[sensor][bands === "true-colour" ? "trueColour" : "falseColour"](image);
  return { tileUrl: await tileUrlUnlessEmpty(scenes, shown, empty), label, sensor };
}

/** The scenes at `timeStart`, the first of them, its visualisation, label and `nirRed`, and the 404's message. */
function sceneAt(plot, sensor, timeStart) {
  const iso = new Date(timeStart).toISOString();
  const { collection, viz, name, nirRed } = SCENES[sensor];
  const scenes = collection(plot, timeStart);
  return { scenes, image: ee.Image(scenes.first()), viz, label: `${name} ${iso.slice(0, 10)}`, nirRed, empty: `no ${sensor} scene at ${iso}` };
}

/**
 * The unvisualised scene sceneTiles shows, its visualisation and label, and `nirRed`, the names of its
 * near-infrared and red bands. Arguments and 404 as sceneTiles.
 */
async function sceneImage(plot, sensor, timeStart) {
  const { scenes, image, viz, label, nirRed, empty } = sceneAt(plot, sensor, timeStart);
  notFoundIfEmpty(await evaluate(scenes.size()), empty);
  return { image, viz, label, nirRed };
}

module.exports = { sceneTiles, sceneImage, validateSceneRequest };
