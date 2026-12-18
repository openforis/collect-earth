const { ee } = require("./auth");

const CLOUD_SCORE_THRESHOLD = 0.6;
const CLOUD_PROBABILITY_THRESHOLD = 65;
// B5 and B7 (rededge1, rededge3) were added for index formulas; B6 keeps its name red2.
const COMMON_BANDS = ["B2", "B3", "B4", "B6", "B8", "B8A", "B9", "B11", "B12", "QA60", "B5", "B7"];
const RENAMED = ["blue", "green", "red", "red2", "nir", "red4", "h2o", "swir1", "swir2", "QA60", "rededge1", "rededge3"];

function rename(img) { return img.select(COMMON_BANDS, RENAMED); }

function cloudScoreMask(image) {
  const cloudScore = ee.Image(image.get("cloudScore"));
  return cloudScore.gt(CLOUD_SCORE_THRESHOLD).reduce(ee.Reducer.min());
}

function maskWithCloudScore(collection) {
  return ee.ImageCollection(
    ee.Join.saveFirst({ matchKey: "cloudScore", outer: true }).apply({
      primary: collection.linkCollection({ imageCollection: ee.ImageCollection("COPERNICUS/S2_CLOUD_PROBABILITY"), linkedBands: ["probability"] }),
      secondary: ee.ImageCollection("GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED"),
      condition: ee.Filter.equals({ leftField: "system:index", rightField: "system:index" }),
    })
  ).map((image) => {
    const mask = ee.Image(ee.Algorithms.If(image.get("cloudScore"), cloudScoreMask(image), image.select("probability").lt(CLOUD_PROBABILITY_THRESHOLD)));
    return rename(image).updateMask(mask);
  });
}

/** Sentinel-2 harmonized scenes over the plot (L1C, or `product` L2A_PRODUCT), bands renamed, optionally cloud-masked. */
function sentinel2Images(plot, start, end, { maxCloudyPercent = 70, mask = true, product = "COPERNICUS/S2_HARMONIZED" } = {}) {
  const filter = ee.Filter.and(ee.Filter.date(start, end), ee.Filter.bounds(plot), ee.Filter.lte("CLOUDY_PIXEL_PERCENTAGE", maxCloudyPercent));
  const col = ee.ImageCollection(product).filter(filter).select(COMMON_BANDS);
  return mask ? maskWithCloudScore(col) : col.map(rename);
}

/**
 * The SR scenes with the given system:time_start over the plot, plus the TOA
 * (L1C) scenes at that instant that have no SR counterpart. Port of
 * getImageTimeStart. The 1 ms filterDate lets Earth Engine prune by the
 * collection's date index before the exact-match filter runs; it is applied
 * to both products through the shared filter. Empty when there is no such
 * scene, so callers can evaluate size() and answer 404.
 */
function sentinel2SceneCollection(plot, timeStart) {
  const filter = ee.Filter.and(
    ee.Filter.bounds(plot),
    ee.Filter.date(timeStart, timeStart + 1),
    ee.Filter.equals("system:time_start", timeStart)
  );
  const sr = ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED").filter(filter);
  const toa = ee.ImageCollection(ee.Join.inverted().apply({
    primary: ee.ImageCollection("COPERNICUS/S2_HARMONIZED").filter(filter),
    secondary: sr,
    condition: ee.Filter.equals({ leftField: "system:index", rightField: "system:index" }),
  }));
  return sr.merge(toa);
}

const SENTINEL_FALSE_COLOUR = { bands: ["B8", "B11", "B4"], min: 0, max: 3000 };
const SENTINEL_FALSE_COLOUR_RENAMED = { bands: ["nir", "swir1", "red"], min: 0, max: 3000 };
const SENTINEL_TRUE_COLOUR_RENAMED = { bands: ["red", "green", "blue"], min: 0, max: 3000 };

/**
 * Natural colour of red/green/blue `bands` in DN (reflectance × 10000), visualised: reflectance 0..0.4 with gamma
 * 1.8 (forest about twice as bright as the linear 0..0.3 stretch, dry land keeps its contrast), then 30% more
 * saturation (each band pushed away from the pixel's grey). Chosen by eye against other curves on forest, cerrado and Sahel scenes.
 */
function sentinel2TrueColour(image, bands) {
  const toned = image.select(bands).multiply(1e-4).max(0).divide(0.4).min(1).pow(1 / 1.8);
  return toned.multiply(1.3).subtract(toned.reduce(ee.Reducer.mean()).multiply(0.3)).visualize({ min: 0, max: 1 });
}

/**
 * The scene with B11 (20 m) brought to 10 m: B11 plus the 10 m detail of B4 (B4 minus B4 averaged into B11's
 * pixels), scaled by the local fit of B11 on that average over 5 × 5 B11 pixels, so an edge where the two run
 * opposite ways is sharpened the right way. Worked on B11's own grid: per screen pixel it was 20× slower.
 */
function sharpenSwir(image) {
  const red = image.select("B4");
  const grid = image.select("B11").projection();
  const low = red.reduceResolution({ reducer: ee.Reducer.mean(), maxPixels: 4 }).reproject(grid);
  const fit = ee.Image.cat(low, image.select("B11")).reduceNeighborhood({ reducer: ee.Reducer.linearFit(), kernel: ee.Kernel.square(2) }).reproject(grid);
  const detail = red.subtract(low.resample("bilinear")).multiply(fit.select("scale").resample("bilinear"));
  return image.addBands(image.select("B11").resample("bilinear").add(detail).rename("B11"), null, true);
}

// Surface reflectance (atmosphere removed): worldwide from December 2018.
const L2A_PRODUCT = "COPERNICUS/S2_SR_HARMONIZED";
const L2A_FROM = "2019-01-01";

module.exports = {
  L2A_PRODUCT,
  L2A_FROM,
  sentinel2Images,
  sentinel2SceneCollection,
  sentinel2TrueColour,
  sharpenSwir,
  SENTINEL_FALSE_COLOUR,
  SENTINEL_FALSE_COLOUR_RENAMED,
  SENTINEL_TRUE_COLOUR_RENAMED,
};
