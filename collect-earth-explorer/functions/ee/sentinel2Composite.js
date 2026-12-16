const { ee } = require("./auth");
const { tileUrlUnlessEmpty, evaluate } = require("./promise");
const { notFoundIfEmpty } = require("../lib/errors");
const { sentinel2CompositeLabel } = require("../lib/labels");
const { sentinel2Images, SENTINEL_FALSE_COLOUR_RENAMED, SENTINEL_TRUE_COLOUR_RENAMED, L2A_PRODUCT, L2A_FROM } = require("./sentinel2");

function sharpen(image) {
  const log = image.convolve(ee.Kernel.gaussian(10, 7, "meters")).convolve(ee.Kernel.laplacian8(0.5));
  return image.subtract(log);
}

function monthsBefore(isoDate, months) {
  const d = new Date(isoDate);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 10);
}

/**
 * Cloud-masked median of `[start, end)` (by default the 12 months ending at `end`), sharpened,
 * limited to the bands of the chosen combination (selected before sharpening: identical result,
 * fewer bands convolved). `maxCloud` is the scene-level cloudy-pixel limit (percent). True colour from L2A_FROM uses
 * L2A, without the haze that turns L1C forest blue-grey; false colour (little hazed) and earlier windows keep L1C.
 * Returns the unvisualised image, the collection it reduces and its visualisation so callers and tests can inspect them.
 */
function buildComposite(plot, end, { bands, maxCloud, start = monthsBefore(end, 12) } = {}) {
  const viz = bands === "true-colour" ? SENTINEL_TRUE_COLOUR_RENAMED : SENTINEL_FALSE_COLOUR_RENAMED;
  const l2a = bands === "true-colour" && start >= L2A_FROM;
  const collection = sentinel2Images(plot, start, end, { maxCloudyPercent: maxCloud, ...(l2a && { product: L2A_PRODUCT }) });
  return { image: sharpen(collection.median().select(viz.bands)), collection, start, viz };
}

const noScenes = (start, end) => `no Sentinel-2 scenes from ${start} to ${end}`;

/** The unvisualised composite ending at `end` with its label; options as buildComposite. 404 not_found when the window has no scene (an `end` before Sentinel-2, a plot outside its coverage). */
async function sentinel2CompositeImage(plot, end, options) {
  const { image, collection, start, viz } = buildComposite(plot, end, options);
  notFoundIfEmpty(await evaluate(collection.size()), noScenes(start, end));
  return { image, start, viz, label: sentinel2CompositeLabel(start, end) };
}

/** Tile URL for the composite ending at `end`; options and 404 as sentinel2CompositeImage. */
async function sentinel2CompositeTiles(plot, end, options) {
  const { image, collection, start, viz } = buildComposite(plot, end, options);
  const tileUrl = await tileUrlUnlessEmpty(collection, image.visualize(viz), noScenes(start, end));
  return { tileUrl, label: sentinel2CompositeLabel(start, end), dateRange: { start, end } };
}

module.exports = { sentinel2CompositeTiles, sentinel2CompositeImage, buildComposite, monthsBefore };
