const { ee } = require("./auth");
const { tileUrlUnlessEmpty, evaluate } = require("./promise");
const { SENSORS, sensorsForYear } = require("../lib/sensors");
const { notFoundIfEmpty } = require("../lib/errors");
const { landsatCompositeLabel } = require("../lib/labels");
const { maskAndScale } = require("./landsat");

/** Scenes with more cloud over land than this (percent) are dropped before compositing. */
const MAX_CLOUD_COVER = 50;
const COMPOSITE_BANDS = ["nir", "swir", "red"];
/**
 * False-colour stretch shared by the yearly composite and single scenes. The
 * gamma comes from the GEE app's scene view (its composite had none); one set
 * of parameters keeps a scene and the composite it came from comparable.
 */
const LANDSAT_VIZ = { bands: COMPOSITE_BANDS, min: 0, max: 0.3, gamma: [1.3, 1.3, 1.3] };
/** True-colour stretch for the yearly composite (the scene view stays false colour). */
const LANDSAT_TRUE_VIZ = { bands: ["red", "green", "blue"], min: 0, max: 0.3, gamma: [1.3, 1.3, 1.3] };

/**
 * One sensor's masked, scaled scenes over `plot` in `year`, with bands renamed to nir/swir/red
 * (red/green/blue for `bands: "true-colour"`); scenes cloudier than `maxCloud` percent are dropped.
 */
function sensorImages(id, plot, year, { bands, maxCloud = MAX_CLOUD_COVER } = {}) {
  const viz = bands === "true-colour" ? LANDSAT_TRUE_VIZ : LANDSAT_VIZ;
  const s = SENSORS[id];
  return ee.ImageCollection(s.collection)
    .filterBounds(plot)
    .filterDate(`${year}-01-01`, `${year + 1}-01-01`)
    .filter(ee.Filter.lt(s.cloudProperty, maxCloud))
    .map(maskAndScale)
    .select(bands === "true-colour" ? s.trueColour : s.falseColour, viz.bands);
}

/**
 * Median of every sensor flying in `year` (port of getImageForCollection's default branch).
 * Returns the unvisualised image, the merged collection it reduces and the
 * sensor names so callers and tests can inspect them.
 */
function buildYearlyComposite(plot, year, options) {
  const ids = sensorsForYear(year);
  const cols = ids.map((id) => sensorImages(id, plot, year, options));
  const merged = cols.slice(1).reduce((acc, c) => acc.merge(c), cols[0]);
  return { image: merged.median(), collection: merged, sensorNames: ids.map((id) => SENSORS[id].name) };
}

const noScenes = (year) => `no Landsat scenes for ${year}`;

/**
 * The unvisualised yearly composite with its label (options as sensorImages: `bands`, `maxCloud`);
 * 404 not_found when the year has no scene over the plot.
 */
async function landsatCompositeImage(plot, year, options = {}) {
  const { image, collection, sensorNames } = buildYearlyComposite(plot, year, options);
  notFoundIfEmpty(await evaluate(collection.size()), noScenes(year));
  return { image, sensorNames, label: landsatCompositeLabel(sensorNames, year) };
}

/** Tile URL for the yearly Landsat composite; options and 404 as landsatCompositeImage. */
async function landsatCompositeTiles(plot, year, options = {}) {
  const { image, collection, sensorNames } = buildYearlyComposite(plot, year, options);
  const viz = options.bands === "true-colour" ? LANDSAT_TRUE_VIZ : LANDSAT_VIZ;
  const tileUrl = await tileUrlUnlessEmpty(collection, image.visualize(viz), noScenes(year));
  return { tileUrl, sensor: sensorNames.join(" + "), label: landsatCompositeLabel(sensorNames, year) };
}

module.exports = { landsatCompositeTiles, landsatCompositeImage, buildYearlyComposite, sensorImages, LANDSAT_VIZ, LANDSAT_TRUE_VIZ, MAX_CLOUD_COVER };
