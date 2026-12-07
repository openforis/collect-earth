const { toError } = require("./eeError");
const { notFoundIfEmpty } = require("../lib/errors");

/** Promisified ee.ComputedObject.evaluate */
function evaluate(obj) {
  return new Promise((resolve, reject) => obj.evaluate((result, err) => (err ? reject(toError(err)) : resolve(result))));
}

/** Promisified ee.Image.getMap; returns the XYZ tile URL template. */
function getTileUrl(image, visParams) {
  return new Promise((resolve, reject) =>
    image.getMap(visParams || {}, (map, err) => (err ? reject(toError(err)) : resolve(map.urlFormat)))
  );
}

/**
 * The tile URL of `image`, asked for together with the size of `collection` (one round trip, not two in a row):
 * NotFound(`empty`) when the collection is empty, whatever the tile request did; else that request's answer or error.
 */
async function tileUrlUnlessEmpty(collection, image, empty) {
  const [size, tileUrl] = await Promise.allSettled([evaluate(collection.size()), getTileUrl(image)]);
  if (size.status === "rejected") throw size.reason;
  notFoundIfEmpty(size.value, empty);
  if (tileUrl.status === "rejected") throw tileUrl.reason;
  return tileUrl.value;
}

module.exports = { evaluate, getTileUrl, tileUrlUnlessEmpty };
