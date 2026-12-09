const { test } = require("node:test");
const assert = require("node:assert/strict");
const { catalogue, paramOf } = require("./catalogue");

/** Asserts fn throws a 400 bad_request whose message matches `re`. */
function assert400(fn, re) {
  assert.throws(fn, (err) => {
    assert.equal(err.status, 400);
    assert.equal(err.code, "bad_request");
    assert.match(err.message, re);
    return true;
  });
}

test("an undefined value returns the default, or undefined when there is none", () => {
  assert.equal(paramOf("layers", "sentinel2", "maxCloud"), 70);
  assert.equal(paramOf("layers", "landsat", "maxCloud"), 50);
  assert.equal(paramOf("charts", "ccdc", "band"), "NDFI");
  assert.equal(paramOf("charts", "modis", "collapsed"), false);
  assert.equal(paramOf("layers", "sentinel2", "start"), undefined);
});

test("choice accepts a listed value and names the allowed values otherwise", () => {
  assert.equal(paramOf("charts", "ccdc", "band", "NDVI"), "NDVI");
  assert400(() => paramOf("charts", "ccdc", "band", "EVI"), /band.*NDFI, NDVI/);
  assert400(() => paramOf("charts", "ccdc", "band", 1), /band/);
});

test("int accepts an integer in [min, max] and rejects strings, floats and out-of-range values", () => {
  assert.equal(paramOf("layers", "sentinel2", "maxCloud", 1), 1);
  assert.equal(paramOf("layers", "sentinel2", "maxCloud", 100), 100);
  for (const bad of ["70", "abc", 70.5, 0, 101, null, NaN]) {
    assert400(() => paramOf("layers", "sentinel2", "maxCloud", bad), /maxCloud.*1.*100/);
  }
});

test("date accepts a real YYYY-MM-DD and rejects impossible or malformed dates", () => {
  assert.equal(paramOf("layers", "sentinel2", "start", "2024-02-29"), "2024-02-29");
  for (const bad of ["2021-02-30", "2021-13-01", "2021-1-01", "2021-01-01T00:00", 20210101]) {
    assert400(() => paramOf("layers", "sentinel2", "start", bad), /start.*YYYY-MM-DD/);
  }
});

test("year is an integer in [min, maxYear]", () => {
  assert.equal(paramOf("layers", "landsat", "year", 1984, { maxYear: 2030 }), 1984);
  assert.equal(paramOf("layers", "landsat", "year", 2030, { maxYear: 2030 }), 2030);
  assert400(() => paramOf("layers", "landsat", "year", 1983, { maxYear: 2030 }), /year.*1984.*2030/);
  assert400(() => paramOf("layers", "landsat", "year", 2031, { maxYear: 2030 }), /year.*1984.*2030/);
  assert400(() => paramOf("layers", "landsat", "year", "2020"), /year/);
  const thisYear = new Date().getUTCFullYear();
  assert.equal(paramOf("layers", "landsat", "year", thisYear), thisYear);
  assert400(() => paramOf("layers", "landsat", "year", thisYear + 1), /year/);
});

test("yearRange is two years in range with from <= to", () => {
  assert.deepEqual(paramOf("layers", "landsat", "years", [2000, 2010], { maxYear: 2030 }), [2000, 2010]);
  assert.deepEqual(paramOf("layers", "landsat", "years", [2005, 2005], { maxYear: 2030 }), [2005, 2005]);
  for (const bad of [[2010, 2000], [1983, 2000], [2000, 2031], [2000], [2000, 2001, 2002], ["2000", "2010"], "2000-2010"]) {
    assert400(() => paramOf("layers", "landsat", "years", bad, { maxYear: 2030 }), /years.*1984.*2030/);
  }
});

test("text rejects < and >: a chart name reaches Plotly's legend, which renders some HTML", () => {
  assert.throws(() => paramOf("layers", "sentinel2", "label", "<a href='x'>y</a>"), /without < or >/);
  assert.throws(() => paramOf("charts", "landsat-series", "name", "a > b"), /without < or >/);
});

test("bool accepts only true and false; text is a string no longer than max", () => {
  assert.equal(paramOf("charts", "modis", "collapsed", true), true);
  assert.equal(paramOf("charts", "modis", "collapsed", false), false);
  for (const bad of ["true", 1, 0, null]) assert400(() => paramOf("charts", "modis", "collapsed", bad), /collapsed.*true or false/);
  assert.equal(paramOf("layers", "sentinel2", "label", "Dry season"), "Dry season");
  assert.equal(paramOf("layers", "sentinel2", "label", "x".repeat(60)), "x".repeat(60));
  assert400(() => paramOf("layers", "sentinel2", "label", "x".repeat(61)), /label.*60/);
  assert400(() => paramOf("layers", "sentinel2", "label", 5), /label/);
});

test("formula is a string no longer than max; its content is checked by lib/formula.js", () => {
  assert.equal(paramOf("charts", "landsat-series", "formula", "nir / red"), "nir / red");
  assert.equal(paramOf("charts", "sentinel2-series", "formula", "x".repeat(200)), "x".repeat(200));
  assert400(() => paramOf("charts", "landsat-series", "formula", "x".repeat(201)), /formula.*200/);
  assert400(() => paramOf("charts", "landsat-series", "formula", 5), /formula/);
  assert.equal(paramOf("charts", "landsat-series", "formula"), undefined);
  assert400(() => paramOf("charts", "landsat-series", "name", "x".repeat(31)), /name.*30/);
});

test("both series types list exactly the named indices of the catalogue, NDVI first and default", () => {
  const names = Object.keys(catalogue.indices);
  assert.deepEqual(names, ["NDVI", "EVI", "EVI2", "SAVI", "MSAVI", "GNDVI", "NDMI", "NBR", "NBR2", "NDWI", "MNDWI", "NDSI", "NDBI", "BSI"]);
  for (const type of ["landsat-series", "sentinel2-series", "hls-series"]) {
    assert.deepEqual(catalogue.charts[type].params.index.values, names, type);
    assert.equal(paramOf("charts", type, "index"), "NDVI");
  }
  assert.deepEqual(catalogue.bands["landsat-series"], ["blue", "green", "red", "nir", "swir1", "swir2"]);
  assert.deepEqual(catalogue.bands["sentinel2-series"], ["blue", "green", "red", "nir", "swir1", "swir2", "rededge1", "rededge2", "rededge3"]);
  assert.deepEqual(catalogue.bands["hls-series"], catalogue.bands["landsat-series"]);
  // Apart from Landsat's start in 2000 (Landsat 5 was not gathered everywhere before); HLS begins in 2013.
  const { from, ...landsatStart } = catalogue.charts["landsat-series"].params.startYear;
  assert.equal(from, 2000);
  const landsat = { ...catalogue.charts["landsat-series"].params, startYear: landsatStart };
  assert.deepEqual(catalogue.charts["hls-series"].params, landsat, "the HLS chart takes the Landsat chart's parameters");
});

test("the HLS chart is opt-in: not in the standard configuration or any preset", () => {
  for (const doc of [catalogue.standard, ...Object.values(catalogue.presets)]) assert.ok(!doc.charts.some((c) => c.type === "hls-series"));
});

test("an unknown kind, type or parameter name is a 400", () => {
  assert400(() => paramOf("widgets", "sentinel2", "maxCloud", 5), /widgets/);
  assert400(() => paramOf("layers", "planet", "maxCloud", 5), /planet/);
  assert400(() => paramOf("layers", "sentinel2", "gamma", 5), /gamma/);
  assert400(() => paramOf("layers", "toString", "x", 5), /toString/);
});

test("every entry of the standard configuration names a catalogue type", () => {
  assert.ok(catalogue.standard.layers.length > 0);
  assert.ok(catalogue.standard.charts.length > 0);
  for (const kind of ["layers", "charts"]) {
    for (const entry of catalogue.standard[kind]) assert.ok(Object.hasOwn(catalogue[kind], entry.type), kind + " " + entry.type);
  }
});
