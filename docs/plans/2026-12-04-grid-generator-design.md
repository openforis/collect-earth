# Grid generator in the cloud dashboard — design

Date: 4 December 2026. Branch `ce-2026-GEW`. **Status: design agreed; nothing built.**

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
2. **Columns from Earth Engine are opt-in:** a tick box, off by default, with a notice that the plots' coordinates
   are sent to Google Earth Engine through the Explorer's server.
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

- Two settings, environment variables read in `src/config.ts` like the server's other keys: the Explorer server's
  address, and the shared key. No address: the picker and the tick box are hidden. Address without key: the picker
  shows, the tick box does not. The server info the dashboard reads says which are available, never the key.
- The dashboard never calls the Explorer's server itself. The cloud server does, so the key stays on the server and
  the usual project permissions apply (only who may design plots can cause a call).
- A filler takes the designed plots and sets their `columns` (`DesignedPlot.columns`, which `plotFileCsv` already
  writes by column name). It is used by the design route, the SIGRID route and the upload route.

### Dashboard

- Plot design gains the area picker next to the GeoJSON and shapefile inputs.
- Plot design, SIGRID and the plot-file upload gain the tick box and its notice, shown only when the survey has at
  least one column that can be filled.
- New texts in en/es/fr/pt/tr.

## Limits and failures

- **Batches:** 2,000 points per call, three calls at a time. 50,000 plots are 25 calls.
- **Access:** the columns endpoint refuses a request without the right key (sent in a header, compared in constant
  time). The boundaries endpoints are open: public data, cached.
- **Retry:** a batch that fails with an error the Explorer's server marks `retryable` (Earth Engine busy), a timeout
  or a network error is sent again up to two more times, with a pause. Other batches are not repeated. An error that
  is not retryable is not retried.
- **All or nothing:** if a batch still fails, nothing is stored. The dashboard shows a notice with two choices: try
  again, or save without the filled columns. A half-filled file is never stored. For an upload the choice is the
  same: upload unfilled, or try again.
- **Waiting:** the dialog shows that columns are being filled. How long 50,000 plots take is not known. Stage 1
  measures it; over about a minute, the fill runs as a background job with a count instead of inside the request.

## Privacy

Plot locations are confidential. With the tick box off, nothing leaves the cloud server, as today. With it on, the
coordinates (and nothing else) go to the Explorer's server and from there to Google Earth Engine, are not cached
and not logged. The notice says so, and `collect-earth-cloud/DATA-AGREEMENT.md` and `SELF-HOSTING.md` are updated.

## Testing

- **Explorer's server:** `node:test` for the request checks (at most 2,000 points, coordinate ranges, known column
  names, the key), with Earth Engine faked as in the existing tests. One live check, run by hand like the other live
  Earth Engine tests: a few known points (a mountain, a lowland, the sea) give plausible values, and a country's
  outline comes back.
- **Cloud server:** the filler against a fake Explorer: 4,500 points make three calls; a busy answer is retried
  twice and then fails; a refused request is not retried; one failed batch stores nothing; only empty or 0 cells of
  matching columns change. Route tests for design, SIGRID and upload, with and without the tick box, and with the
  settings empty.
- **Dashboard:** the picker and the tick box are hidden when the server reports the feature off; the notice shows.
- **By hand:** one real country end to end against the live Explorer, and the timing of a 50,000-plot design.

## Stages

1. Explorer's server: the two endpoints, their tests, the live check, and the timing that settles the batch size and
   whether the fill runs inside the request or as a job.
2. Cloud server: the settings, the filler, and its use in design, SIGRID and upload.
3. Dashboard: the picker, the tick box, the notices, the texts.
4. Documents: the data agreement, self-hosting, and the user guide.

## Open points

- The four `users/...` images must be readable by the Explorer's Earth Engine service account. If one is not, it has
  to be shared or copied first.
- The simplified outline moves the border slightly, so plots within the simplification distance of a border can fall
  on the wrong side. The tolerance is set in stage 1 from real outline sizes.
- Column names: the survey's columns are matched by name without regard to case. The exact accepted names for the
  administrative columns (`adm1nm` and `adm2nm` as SIGRID writes them, and the GAUL names) are fixed in the plan.
