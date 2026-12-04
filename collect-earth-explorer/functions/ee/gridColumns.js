const { ee } = require("./auth");
const { evaluate } = require("./promise");

// 0 where there is no data, else toList would drop the point.
const zero = (image) => image.toInt().unmask();
const terrain = (band) => () => zero(ee.Algorithms.Terrain(ee.Image("USGS/SRTMGL1_003")).select(band));

/** The raster columns, as in the Earth Engine app (GEEAppsGrid grid/systematicAndRandom getStack). */
const RASTERS = {
  elevation: terrain("elevation"),
  slope: terrain("slope"),
  aspect: terrain("aspect"),
  climate: () => zero(ee.Image("users/collectearth/IPCC/ipcc_climate_1985-2015_remapped_for_surveys").select(["remapped"], ["climate"])),
  soil: () => zero(ee.Image("users/sanchezpaus/SOIL_TYPE_rst").select(["b1"], ["soil"])),
  gez: () => zero(ee.Image("users/sanchezpaus/gez_2010_wgs84").select(["b1"], ["gez"])),
  kapos: () => zero(ee.Image("users/collectearth/MountainGreenCoverIndex/k1classes").select(["b1"], ["kapos"])),
};
const NAMES = { country: "ADM0_NAME", province: "ADM1_NAME", district: "ADM2_NAME" };

/**
 * The `columns` (lib/gridRequest.js COLUMNS) at each of `points` ([lat, lng]), one Earth Engine request:
 * `{ columns, rows }`, a row per point in the order sent. Plot locations are confidential: never log `points`.
 */
async function gridColumns(points, columns) {
  const bands = columns.filter((c) => RASTERS[c]);
  const names = columns.filter((c) => NAMES[c]);
  let fc = ee.FeatureCollection(points.map(([lat, lng], i) => ee.Feature(ee.Geometry.Point([lng, lat]), { i })));
  if (bands.length) {
    // With one band, Reducer.first names its output "first", not the band.
    const reducer = bands.length === 1 ? ee.Reducer.first().setOutputs(bands) : ee.Reducer.first();
    fc = ee.Image.cat(bands.map((b) => RASTERS[b]())).reduceRegions({ collection: fc, reducer, scale: 30 });
  }
  if (names.length) {
    const join = ee.Join.saveFirst({ matchKey: "g", outer: true });
    const joined = join.apply(fc, ee.FeatureCollection("FAO/GAUL/2015/level2"), ee.Filter.intersects({ leftField: ".geo", rightField: ".geo" }));
    fc = ee.FeatureCollection(joined).map((f) => {
      const g = f.get("g");
      return f.set(Object.fromEntries(names.map((c) => [c, ee.Algorithms.If(g, ee.Feature(g).get(NAMES[c]), "")])));
    });
  }
  // toList drops a row holding a null, hence every value set above (0 or "").
  const { list } = await evaluate(fc.reduceColumns(ee.Reducer.toList(columns.length + 1), ["i", ...columns]));
  if (list.length !== points.length) throw new Error("the answer does not hold every point");
  return { columns, rows: list.sort((a, b) => a[0] - b[0]).map((row) => row.slice(1)) };
}

module.exports = { gridColumns };
