# Grid generator Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Let the cloud dashboard's Plot design pick an area by country, province or district and, opt-in, fill the
plot file's columns from Earth Engine.

**Architecture:** Plots are still placed by the cloud server (`collect-earth-cloud/src/plotDesign.ts`, `sigrid.ts`).
The Explorer's server (`collect-earth-explorer/functions`) gains three `POST /api/grid/...` endpoints: two for GAUL
boundaries (open, cached) and one for plot columns (shared key, never cached). The cloud server calls them; the
dashboard never does. Design: `docs/plans/2026-12-04-grid-generator-design.md`.

**Tech Stack:** Node 22, Express 5, `@google/earthengine`, Firestore cache, `node:test` + supertest (Explorer);
Fastify, TypeScript, vitest (cloud server); React (dashboard).

**Stages:** 1 (below, in full) is the Explorer's server and ends with measurements. Stages 2-4 are outlined at the
end; their tasks are written after stage 1, because its timings decide whether the fill runs inside the request or
as a background job.

---

## Stage 1: the Explorer's server

Read `collect-earth-explorer/CLAUDE.md` first. Conventions that bind this stage: pure checks in `functions/lib/`
with a test next to the source; Earth Engine code in `functions/ee/` using `ee/promise.js` `evaluate`; routes in
`functions/routes.js`; one error shape (`app.js` `errorToResponse`); route tests in `functions/test/routes.test.js`
with the fake cache; live tests in `functions/test/live/`, skipped unless `EE_LIVE` is set.

Commands, from `collect-earth-explorer`: `npm --prefix functions test`; one file: `node --test <file>`; live:
`EE_LIVE=1 npm --prefix functions run test:live` (or one file with `EE_LIVE=1 node --test <file>`).

### The API

All three are `POST` with a JSON body, like the other endpoints.

| Path | Body | Answer |
|---|---|---|
| `/api/grid/areas` | `{ level: 0 }`, `{ level: 1, parent: <ADM0_CODE> }` or `{ level: 2, parent: <ADM1_CODE> }` | `{ areas: [{ code, name }] }` sorted by name |
| `/api/grid/outline` | `{ level: 0\|1\|2, code }` | a GeoJSON Feature: `properties: { level, code, name, toleranceM }`, `geometry` Polygon or MultiPolygon |
| `/api/grid/columns` | `{ points: [[lat, lng], ...], columns: [...] }`, header `x-grid-key` | `{ columns: [...], rows: [[...], ...] }`, one row per point in the order sent |

Column names: `elevation`, `slope`, `aspect`, `climate`, `soil`, `gez`, `kapos`, `country`, `province`, `district`.
The first seven are whole numbers (0 where there is no data), the last three are names (`""` where there is none).

### Task 1: request checks (`lib/gridRequest.js`)

**Files:** Create `functions/lib/gridRequest.js`, `functions/lib/gridRequest.test.js`.

Pure functions that throw `BadRequest` (`lib/errors.js`):

- `parseAreasRequest(body)` → `{ level, parent }`. `level` is 0, 1 or 2. `parent` is required for 1 and 2 and
  refused for 0; it is a whole number from 0 to 9,999,999 (GAUL codes are integers).
- `parseOutlineRequest(body)` → `{ level, code }`, same rules for `code`.
- `parseColumnsRequest(body)` → `{ points, columns }`.
  - `MAX_POINTS = 2000`, exported. `points` is an array of 1 to `MAX_POINTS` pairs `[lat, lng]`, each a finite
    number, `lat` in [-90, 90], `lng` in [-180, 180]. Anything else in a pair (a third element, a string) is refused.
  - `COLUMNS`, exported: the ten names above. `columns` is a non-empty array of distinct names from it.
  - The error message never repeats a coordinate (plot locations are confidential): say "point 17 is not a
    [latitude, longitude] pair", not the value.

**Steps:** write the tests first (one accepted body and each refusal above, including 2,001 points and a duplicate
column), run them to see them fail, write the functions, run again, commit
(`Explorer: checks for the grid requests`).

### Task 2: the key (`lib/gridKey.js`)

**Files:** Create `functions/lib/gridKey.js`, `functions/lib/gridKey.test.js`; modify `functions/lib/errors.js`
(add `Unauthorized`: status 401, code `unauthorized`, not retryable).

`checkGridKey(given, expected)` throws `Unauthorized("a valid key is required")` unless `expected` is a non-empty
string and `given` equals it. Compare SHA-256 digests of both with `crypto.timingSafeEqual` (equal lengths, constant
time). **No key configured means every request is refused**, never that all are allowed.

**Tests:** right key passes; wrong key, missing header, empty expected and undefined expected all throw with status
401. Commit (`Explorer: the shared key of the grid columns`).

### Task 3: boundaries in Earth Engine (`ee/gridAreas.js`)

**Files:** Create `functions/ee/gridAreas.js`, `functions/test/live/gridAreas.test.js`.

GAUL 2015: `FAO/GAUL/2015/level0`, `level1`, `level2`; properties `ADM0_CODE`/`ADM0_NAME`, `ADM1_CODE`/`ADM1_NAME`,
`ADM2_CODE`/`ADM2_NAME`.

- `gridAreas(level, parent)`: the collection of `level`, filtered by the parent's code at the level above
  (`ee.Filter.eq("ADM0_CODE", parent)` for level 1, `ADM1_CODE` for level 2), then
  `reduceColumns(ee.Reducer.toList(2), [codeProperty, nameProperty])` so no geometry is computed. Return
  `{ areas }` sorted by name (`localeCompare`), duplicates of a code dropped. An empty result for level 1 or 2 is a
  `NotFound("no such area")`.
- `gridOutline(level, code)`: filter the level's collection by its own code; none: `NotFound`. Take the union of
  the geometry and simplify it. The answer is cached in Firestore as JSON text and a Firestore document holds at
  most 1 MiB, so: try a tolerance of 100 m; if `JSON.stringify(geometry).length > 900_000`, try 400 m, then
  1,600 m; if still too large, throw a `BadRequest("this area's outline is too detailed; upload its boundary
  instead")`. Return the Feature of the table above with the tolerance used. A GeometryCollection (simplifying can
  leave lines or points) is reduced to its polygons.

**Live test** (`{ skip: !process.env.EE_LIVE }`, as in `test/live/auth.test.js`): level 0 contains Spain; Spain's
provinces contain Madrid... use whatever names GAUL really returns, read them first; the outline of one district is
a Polygon or MultiPolygon with `toleranceM` 100; an unknown code is a NotFound.

The live tests need the Earth Engine key. It is in the main checkout at
`C:\Users\sanch\code\collect-earth\collect-earth-explorer\functions\.secret.local` (ignored by git). Copy that file
to the same place in your worktree with `cp`; never print, log or commit it (`git check-ignore` must name it).

Commit (`Explorer: countries, provinces, districts and their outlines from GAUL`).

### Task 4: plot columns in Earth Engine (`ee/gridColumns.js`)

**Files:** Create `functions/ee/gridColumns.js`, `functions/test/live/gridColumns.test.js`.

`gridColumns(points, columns)` → `{ columns, rows }`. One Earth Engine request per call.

Sources, as in the Earth Engine app (`GEEAppsGrid/grid/systematicAndRandom`, `getStack`):

```js
const terrain = ee.Algorithms.Terrain(ee.Image("USGS/SRTMGL1_003")).select(["elevation", "slope", "aspect"]).toInt().unmask();
const climate = ee.Image("users/collectearth/IPCC/ipcc_climate_1985-2015_remapped_for_surveys").select(["remapped"], ["climate"]).toInt().unmask();
const soil = ee.Image("users/sanchezpaus/SOIL_TYPE_rst").select(["b1"], ["soil"]).toInt().unmask();
const gez = ee.Image("users/sanchezpaus/gez_2010_wgs84").select(["b1"], ["gez"]).toInt().unmask();
const kapos = ee.Image("users/collectearth/MountainGreenCoverIndex/k1classes").select(["b1"], ["kapos"]).unmask();
```

- Build the points on the client side with their position: `ee.Feature(ee.Geometry.Point([lng, lat]), { i })`.
- Stack only the wanted raster bands and read them with
  `stack.reduceRegions({ collection, reducer: ee.Reducer.first(), scale: 30 })`.
  **Gotcha:** with a single band the property is called `first`, not the band's name; use
  `ee.Reducer.first().setOutputs([band])` in that case.
- Names: a left join with `FAO/GAUL/2015/level2` (`ee.Join.saveFirst({ matchKey: "g", outer: true })` with
  `ee.Filter.intersects({ leftField: ".geo", rightField: ".geo" })`), then copy `ADM0_NAME`, `ADM1_NAME`,
  `ADM2_NAME` as `country`, `province`, `district`, `""` when there is no match. Skip the join when no name column
  is asked.
- Fetch compactly: `reduceColumns(ee.Reducer.toList(n), ["i", ...columns])` rather than whole features.
  **Gotcha:** `toList` drops a row that has a null in any column, so every value must be set (`unmask()` for
  rasters, `""` for names). Sort the rows by `i` in JavaScript, drop `i`, and check the count equals the number of
  points; if not, throw a plain `Error("the answer does not hold every point")` (500).
- Nothing here may log the points or put them in an error message.

**Live test:** three public test points, never real plot data: Mont Blanc (45.8326, 6.8652): elevation above 4,000;
Amsterdam (52.37, 4.89): elevation between -10 and 30, country as GAUL names the Netherlands; the mid-Atlantic
(0, -30): every number 0, every name `""`. Ask all ten columns once, a single column once (the `first` gotcha), and
only names once. The rows come back in the order sent. If an image cannot be read by the service account, do not
work around it: report which one.

Commit (`Explorer: plot columns read from Earth Engine`).

### Task 5: the routes

**Files:** Modify `functions/routes.js`, `functions/index.js`, `functions/test/routes.test.js`.

- `registerRoutes(app, { cache, rateLimit, gridKey = process.env.GRID_KEY })`.
- `/api/grid/areas` and `/api/grid/outline`: parse, then `cache.withCache(endpoint, { plot: null, start: null,
  end: null }, extras, TTL.series, compute, () => rateLimit.take(clientAddress(req)))`, with the parsed request as
  `extras` (`lib/cacheKey.js` keys on endpoint, plot, dates and extras). `eeAuth()` inside compute, as `plotRoute`
  does. These do not go through `plotRoute`: they have no plot.
- `/api/grid/columns`: `checkGridKey(req.get("x-grid-key"), gridKey)` first, then parse, then the rate limit, then
  `eeAuth()` and `gridColumns`. **Never through the cache.**
- `index.js`: `const GRID_KEY = defineSecret("GRID_KEY")` and `secrets: [EE_KEY, GRID_KEY]`. (The secret must exist
  before the next deploy: `firebase functions:secrets:set GRID_KEY`. Do not run it and do not deploy.)
- No CORS change: only servers call these.

**Route tests** (supertest, fake cache, Earth Engine never called: inject or stub the `ee/` functions the way the
existing route tests avoid Earth Engine; if they only test up to the cache, do the same and test what can be):
areas with a bad level is a 400 and never reaches the cache; areas reaches the cache with endpoint `grid/areas`;
columns without a key is a 401; with a wrong key a 401; with no key configured a 401 even when a key is sent;
with the right key and a bad body a 400; **columns never calls `withCache`**; a 401 or 400 logs nothing.

Commit (`Explorer: the grid endpoints`).

### Task 6: measure, then document

Not committed code: a scratch script outside the repository (your worktree's parent temp folder or the system temp
folder), run with the key, using random points over land boxes (for example Spain and Brazil), never real plots.

Measure and report, each as seconds (first call and a repeat):

1. One batch of 2,000 points with all ten columns; with the seven raster columns only; with the three names only.
2. Three such batches at once, and 25 batches three at a time (the 50,000-plot case): total time, and whether any
   failed and with what message.
3. If one batch with names takes more than about 30 s, try the names from a rasterised code instead of the join
   (`gaul2.reduceToImage(["ADM2_CODE"], ee.Reducer.first())` read in the same `reduceRegions`, then the names of the
   codes found with one small `inList` query) and keep whichever is faster; say which.
4. The outline of Russia, Canada, Indonesia, Norway, Spain, and one province and one district: seconds, the
   tolerance that was needed, and the size of the JSON text.
5. Whether all four `users/...` images were readable.

Then update `collect-earth-explorer/CLAUDE.md` (the endpoints list and one short paragraph on the key and on
"never cached, coordinates never logged"), run `npm --prefix functions test` (all must pass), and commit
(`Explorer: the grid endpoints documented`).

---

## Stages 2-4 (outline; tasks written after stage 1's measurements)

**Stage 2, cloud server (`collect-earth-cloud`):** two settings, environment variables in `src/config.ts`:
`EXPLORER_API_URL` (the Explorer server's address, e.g. `https://api-tyubmt7hlq-ew.a.run.app`, no trailing `/api`)
and `EXPLORER_GRID_KEY` (the key, trimmed when read: the same value as the Explorer's `GRID_KEY` secret); server info (`/v1/server-info`) tells the dashboard whether the picker and the
fill are available, never the key; routes that pass the boundaries through (list, outline) for the project's coordinators; a filler
(batches of 2,000, three at a time, two retries of a retryable 429/503, timeout or network error, all or nothing)
that sets `DesignedPlot.columns` only for the survey's matching extra columns and only where the cell is empty or 0;
used by the design route (`src/routes/plotDesign.ts`), the SIGRID route and the plot-file upload. Inside the request
or as a job, by the measured time; a job would follow the existing step-by-step pattern of
`src/routes/ceoShapes.ts` (the dashboard asks again and each call does a time-boxed part).

**Stage 3, dashboard (`collect-earth-cloud/web`):** the country / province / district picker in
`web/src/project/PlotDesign.tsx`; the tick box and its notice in Plot design, `SigridDesign` and the upload; the
failure notice with "try again" and "save without"; texts in en/es/fr/pt/tr.

**Stage 4, documents:** `collect-earth-cloud/DATA-AGREEMENT.md`, `SELF-HOSTING.md`, `DEPLOY.md` (the two settings,
the Firebase secret), the user guide.
