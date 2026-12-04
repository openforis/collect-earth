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

**Stages:** 1 is the Explorer's server (built), 2 the cloud server, 3 the dashboard and its documents.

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

## Stage 1 results (measured 4 December 2026)

- One batch of 2,000 points, all ten columns: 21 s the first time, 11 s repeated; three at once: 36 to 55 s each;
  25 batches three at a time (50,000 plots): 270 s, one batch failed with "Earth Engine memory capacity exceeded."
  (now answered as busy, to be retried).
- The names by a join take about 10 s a batch; from a rasterised code 28 to 42 s. The join is kept.
- Outlines from the full boundaries: Spain 2 s (100 m), Norway 16 s, Russia 31 s, Indonesia 73 s (all 1,600 m),
  Canada never. Countries now start from Earth Engine's ready-simplified 500 m boundaries (Russia 12 s, Indonesia
  13 s, Norway 6 s, Spain 2 s); Canada and Nunavut still never answer, so a step that is 60 s late is given up and
  they end in "upload its boundary instead".
- All four `users/...` images are readable by the Explorer's account.

So: the fill cannot run inside one request. It runs in the dashboard, batch by batch (design, "How the fill runs").

---

## Stage 2: the cloud server (`collect-earth-cloud`)

Read `collect-earth-cloud/CLAUDE.md` first. Commands: `npm test` (vitest; on this machine add
`-- --maxWorkers=6`), one file `npx vitest run test/<file>`, `npm run typecheck`.

### Task 7: the two settings

**Files:** `src/config.ts`, its test.

`EXPLORER_API_URL` → `config.explorerApiUrl`: trimmed, a trailing `/` dropped; must be an `https://` address
(or `http://localhost` / `http://127.0.0.1` for tests), else the server refuses to start with a message naming
the variable, as the other settings do. `EXPLORER_GRID_KEY` → `config.explorerGridKey`: trimmed, empty is unset.
Neither is read in local mode (`LOCAL_MODE=1`): Collect Earth's own dashboard never sends coordinates anywhere.

### Task 8: server info

**Files:** `src/routes/admin.ts` (`/v1/server-info`), the `ServerInfo` wire type, the web's copy of it.

Two booleans: `gridAreas` (the address is set) and `gridColumns` (the address and the key are set). Both false in
local mode. Never the address's key. Test both, and that the key's value is nowhere in the answer.

### Task 9: the three routes (`src/routes/grid.ts`)

Coordinators only (`requireProjectMembership(store, 'admin')`, as `src/routes/plotDesign.ts`):

| Route | Passed on to |
|---|---|
| `POST /v1/projects/:pid/grid/areas` `{ level, parent? }` | `<address>/api/grid/areas` |
| `POST /v1/projects/:pid/grid/outline` `{ level, code }` | `<address>/api/grid/outline` |
| `POST /v1/projects/:pid/grid/columns` `{ points, columns }` | `<address>/api/grid/columns`, with header `x-grid-key` |

- Not an open relay: build the outgoing body from the known fields only, after a light check of their shape
  (levels 0 to 2, whole-number codes, at most 2,000 `[lat, lng]` number pairs, column names as strings). The
  Explorer's server does the full check; its 400 comes back as a 400 with its message.
- `fetch` with `redirect: 'error'` and a time limit (`AbortSignal.timeout`): 60 s for areas, 280 s for an outline,
  150 s for columns. `fetch` is injectable for tests, the way the existing routes that call outside services are
  tested (see `src/routes/sigrid.ts`, `src/routes/ceoShapes.ts` and their tests).
- Answers: the Explorer's JSON as it is on success. Its errors are `{ error: { code, message, retryable } }`:
  - 400 → 400 `{ error: 'bad_request', reason: message }`; 404 → 404 `{ error: 'not_found', reason }`;
  - `retryable: true` (429, 503), a timeout or a network failure → 503 `{ error: 'explorer_busy', retryable: true, reason }`;
  - 401 (the keys differ) and anything else → 502 `{ error: 'explorer_failed', retryable: false }`, logged without
    the key and without the body.
  - A setting missing → 404 `{ error: 'not_available' }`.
- **No coordinate and no key in any log line.** Check what the server logs for a request by default and keep the
  body out of it.
- Register in `src/server.ts` next to `registerPlotDesignRoutes`. Not registered in local mode, or answering
  `not_available` there: whichever the code base does for other cloud-only routes.

**Tests** (fake `fetch`): a collector is refused (403); the key header goes only to the columns call; the body sent
on holds only the known fields; each error mapping above; a timeout is a retryable 503; with no address every route
is `not_available` and `fetch` is never called; the log holds no coordinate.

---

## Stage 3: the dashboard (`collect-earth-cloud/web`)

Commands, from `collect-earth-cloud/web`: `npm test` (vitest), `npm run build` (type check and build).

### Task 10: API functions

`web/src/api/plotFiles.ts` (or where `generatePlotDesign` lives): `gridAreas(projectId, level, parent?)`,
`gridOutline(projectId, level, code)`, `gridColumns(projectId, points, columns)`, using the existing transport.
The thrown error must let the caller see `retryable`.

### Task 11: filling a plot file (`web/src/project/fillColumns.ts`, pure, with tests)

- `fillableColumns(header)` → for each header cell that can be filled, its index and the Explorer's column name.
  Names without regard to case: `elevation`, `slope`, `aspect`, `climate`, `soil`, `gez`, `kapos`;
  country: `country`, `adm0nm`, `adm0_name`; province: `province`, `adm1nm`, `adm1_name`; district: `district`,
  `adm2nm`, `adm2_name` (`adm1nm`/`adm2nm` are what SIGRID writes, `ADMn_NAME` what the Earth Engine app wrote).
- The file must have a header row naming its columns, with the latitude and longitude columns found the same way
  the server finds them when it reads a plot file (`src/plots.ts`; `plotFileCsv` writes `YCoordinate`,
  `XCoordinate`). Use the web's existing plot-file/CSV reading and writing if it has one; do not add a CSV library.
  No header, or no fillable column, or no empty or 0 cell in them: nothing to fill, no question asked.
- `fillPlotFile(csv, fetchBatch, { onProgress, signal, done })` → the new CSV text.
  - Only rows that have at least one fillable cell empty or `0` are sent; a row whose coordinates are not numbers in
    range is skipped and left as it is.
  - Batches of 2,000, three at a time. A batch that fails with a retryable error is sent again after 2 s, then 5 s;
    then the whole fill rejects with an error that says whether trying again makes sense.
  - `done` is a map of finished batches the caller keeps: calling again with it sends only the missing ones.
  - Only empty or `0` cells are written; every other cell, the row order, the header and the line endings stay.
  - `onProgress(plotsDone, plotsTotal)`; `signal` stops it.
- **Tests:** 4,500 rows make three calls; a busy answer twice then success fills; three busy answers reject and a
  second call with the same `done` sends one batch only; a non-retryable error rejects at once; a cell with a value
  is never replaced; a quoted cell with a comma survives; a file without header is left alone; a bad coordinate row
  is skipped.

### Task 12: the question before upload

`web/src/project/PlotsTab.tsx` `uploadFiles` is where a designed file, a SIGRID grid and a dropped plot file all
pass. When server info says `gridColumns` and a file has something to fill, ask before uploading, with the house
dialog components: which columns, how many plots, the notice (the plots' coordinates are sent to Google Earth
Engine through the Explorer's server; nothing else is sent, nothing is kept), and two buttons: "Fill the columns"
and "Upload as it is". While filling: the count and a Cancel. On failure: the reason, "Try again" (only the missing
batches) and "Upload without the columns". Several files in one drop: one question for all of them.

### Task 13: the area picker

`web/src/project/PlotDesign.tsx`, shown when server info says `gridAreas`: country, then province, then district
(each list loaded when the one above is chosen; province and district optional), and a button that fetches the
outline and uses it as the area exactly as a dropped GeoJSON is used (`readDesignArea` and what follows). A first
outline of a large country can take a minute: show that it is working. When `toleranceM` is above 100, say that the
outline was simplified to about that many metres and plots near the border may fall just outside. On failure, say
so and point to uploading the boundary.

### Task 14: texts and documents

- Texts in en/es/fr/pt/tr in `web/src/i18n.ts`, real translations, terms as the existing texts use them.
- `collect-earth-cloud/DEPLOY.md` (the two variables in the settings table, and the key in Secret Manager as the
  AI key's steps show), `SELF-HOSTING.md` (the picker works with the address alone; the fill needs a key from the
  Explorer's operator), `CLAUDE.md` (the routes, the fill in the dashboard), and a short paragraph for
  `DATA-AGREEMENT.md` on the coordinates sent to Google Earth Engine after a yes.
