# Grid generator in the cloud dashboard — design

Date: 4 December 2026. Branch `ce-2026-GEW`. **Status: all three stages built, not deployed. Revised after stage 1's measurements, see "How the fill runs".**

## What is asked

The Earth Engine app "Grid Generator" (`GEEAppsGrid/GridGenerator`, logic in `grid/systematicAndRandom` and
`grid/toolGrid`) makes a plot file for Collect Earth: plots placed systematically or at random over a country,
province, district, asset or drawn area, with columns read from Earth Engine (elevation, slope, aspect, IPCC climate,
soil and ecological zone, mountain class, land productivity, administrative names), downloaded as a CSV.

The same is wanted for cloud projects, built the way the Explorer was: our own pages and server, Earth Engine only
where it is needed.

## Does it need Earth Engine?

Only for the columns.

- **Placing the plots** does not. The cloud server already does it (`collect-earth-cloud/src/plotDesign.ts`: random,
  grid and stratified designs over a GeoJSON or zipped shapefile, up to 50,000 plots; `src/sigrid.ts`: SIGRID grids
  per country, province or district). That code stays the only place plots are made.
- **The area by name** (country, province, district) needs boundaries. They come from the GAUL 2015 dataset in Earth
  Engine, fetched once per area and cached, so no boundary files are shipped with the server.
- **The columns** are read from global rasters that exist ready-made in Earth Engine. Reading them anywhere else
  means hosting those rasters ourselves. So this part goes through Earth Engine, on the Explorer's server, which
  already holds the Earth Engine account.

## Decisions

1. **Where it lives:** in the cloud dashboard's Plot design (`web/src/project/PlotDesign.tsx`, `SigridDesign`). No
   separate page, nothing in the desktop app.
2. **Columns from Earth Engine are opt-in:** asked each time a plot file with fillable columns is added, with a
   notice that the plots' coordinates are sent to Google Earth Engine through the Explorer's server. Nothing is sent
   without a yes.
3. **Area picker:** country, then province, then district. No drawing on a map and no asset id: the existing GeoJSON
   and shapefile inputs stay for any other area.
4. **Where columns can be filled:** new designs, SIGRID grids, and a plot file at the moment it is uploaded. Not for
   files already stored.
5. **What is filled:** only the survey's extra columns whose names match, and only cells that are empty or 0. A value
   the file already has is never replaced.
6. **Left out:** choice of projection (EPSG), asset ids, extra shapefile columns, area tables, drawing, and the
   "fill an existing grid" tool (`sigridFiller`), which decision 4 covers for uploads.

## Parts

### Explorer's server (`collect-earth-explorer/functions`)

Two new endpoints, following the existing layout (`routes.js`, pure checks in `lib/`, Earth Engine code in `ee/`).

- **Boundaries** (open, cached like the other endpoints):
  - the list of countries; the provinces of a country; the districts of a province (names and GAUL codes);
  - the outline of one area as GeoJSON, simplified in Earth Engine so that a whole country stays a few megabytes.
- **Plot columns** (needs the key, never cached, coordinates never logged):
  - takes up to 2,000 points (latitude and longitude only, no ids, no project name) and the list of wanted columns;
  - returns the values in the same order, from one Earth Engine request: a stack of the rasters read at each point,
    plus the GAUL names by a spatial join.

Columns and their sources, as in the Earth Engine app:

| Column | Source |
|---|---|
| `elevation`, `slope`, `aspect` | `USGS/SRTMGL1_003` through `ee.Algorithms.Terrain`, whole numbers |
| `climate` | `users/collectearth/IPCC/ipcc_climate_1985-2015_remapped_for_surveys` |
| `soil` | `users/sanchezpaus/SOIL_TYPE_rst` |
| `gez` | `users/sanchezpaus/gez_2010_wgs84` |
| `kapos` | `users/collectearth/MountainGreenCoverIndex/k1classes` |
| country, province, district names | `FAO/GAUL/2015/level2` |

A point with no data (sea, outside a dataset) gets 0 for the raster columns and an empty name. That is not an error.

Land productivity is computed in the app by a script of the Earth Map repository
(`users/openforisinitiative/EarthMap:Utils/LandProductivityMap`), not read from one image. It is added only once
that script's source is at hand to port; the first version leaves the column out.

### Cloud server (`collect-earth-cloud`)

- Two settings, environment variables read in `src/config.ts` like the server's other keys: `EXPLORER_API_URL`
  (the Explorer server's address) and `EXPLORER_GRID_KEY` (the shared key). No address: the picker and the fill are
  hidden. Address without key: the picker shows, the fill does not. The server info the dashboard reads says which
  are available, never the key. Collect Earth's local dashboard never has them.
- Three routes for a project's coordinators that pass a request on to the Explorer's server: the areas, an outline,
  and the columns of up to 2,000 points (the only one that adds the key). The dashboard never calls the Explorer's
  server itself, so the key stays on the server and the project's permissions apply.
- Nothing is stored and no coordinate is logged.

### Dashboard

- Plot design gains the area picker next to the GeoJSON and shapefile inputs. The outline it gets is used as the
  area exactly as an uploaded GeoJSON is; when it had to be simplified beyond 100 m the dashboard says so.
- A designed file, a SIGRID grid and a dropped plot file all reach the server through the same upload
  (`web/src/project/PlotsTab.tsx` `uploadFiles`). Just before it, when the server offers the fill and the file has
  fillable columns with empty or 0 cells, the dashboard asks: fill them from Earth Engine, or upload as it is.
- New texts in en/es/fr/pt/tr.

## How the fill runs

Stage 1 measured a batch of 2,000 points at 20 to 45 seconds and 50,000 plots at about four and a half minutes:
too long for one request. A designed file is in the browser before it is uploaded, so the dashboard runs the fill
itself, batch by batch, through the cloud server. No job is kept on the server and no half-filled file can be stored,
because the file is uploaded only once every batch is in.

- **Batches:** 2,000 points per call, three calls at a time. 50,000 plots are 25 calls. The dashboard shows a count.
- **Access:** the Explorer's columns endpoint refuses a request without the right key (sent in a header, compared
  in constant time). The boundaries endpoints are open: public data, cached. The cloud server's routes need a
  coordinator of the project.
- **Retry:** a batch that fails with an error marked retryable (Earth Engine busy or out of memory, too many
  requests), a timeout or a network error is sent again up to two more times, after 2 and 5 seconds. Other batches
  are not repeated. An error that is not retryable is not retried.
- **If a batch still fails:** the dashboard shows a notice with two choices: try again, which sends only the batches
  still missing, or upload without the filled columns.
- **Only empty or 0 cells** of the matching columns are written. A row whose coordinates cannot be read is left
  as it is.

## Privacy

Plot locations are confidential. Unless the coordinator answers yes, nothing leaves the cloud server, as today. After a yes, the
coordinates (and nothing else) go to the Explorer's server and from there to Google Earth Engine, are not cached
and not logged. The notice says so, and `collect-earth-cloud/DATA-AGREEMENT.md` and `SELF-HOSTING.md` are updated.

## Testing

- **Explorer's server:** `node:test` for the request checks (at most 2,000 points, coordinate ranges, known column
  names, the key), with Earth Engine faked as in the existing tests. One live check, run by hand like the other live
  Earth Engine tests: a few known points (a mountain, a lowland, the sea) give plausible values, and a country's
  outline comes back.
- **Cloud server:** the filler against a fake Explorer: 4,500 points make three calls; a busy answer is retried
  twice and then fails; a refused request is not retried; only empty or 0 cells of matching columns change; "try
  again" sends only the missing batches. Route tests for the three routes: coordinators only, the key added only
  to the columns call, the settings empty, the Explorer's errors passed on with whether they can be retried.
- **Dashboard:** the picker and the question are absent when the server reports the feature off; the notice shows.
- **By hand:** one real country end to end against the live Explorer, and the timing of a 50,000-plot design.

## Stages

1. Explorer's server: the endpoints, their tests, the live check and the timings. Done.
2. Cloud server: the settings and the three routes. Done.
3. Dashboard: the picker, the fill before upload, the notices, the texts. Done.
4. Documents: the data agreement, self-hosting, and the user guide.

## Open points

- GAUL's Canada and its province Nunavut never give an outline in Earth Engine (even the 500 m copy). They end, after
  two or three minutes, in "upload its boundary instead". Other very large areas answer in seconds.
- Land productivity is not filled (see above).
- The simplified outline moves the border slightly, so plots within the simplification distance of a border can fall
  on the wrong side: 100 m for provinces and districts, 500 m or 1,600 m for countries and very large provinces.
- Column names: the survey's columns are matched by name without regard to case. The exact accepted names for the
  administrative columns (`adm1nm` and `adm2nm` as SIGRID writes them, and the GAUL names) are fixed in the plan.
