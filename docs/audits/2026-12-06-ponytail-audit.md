# Audit of the collect-earth repository, 6 December 2026

Ponytail audit of the whole repository (branch `ce-2026-GEW`, commit `17b1499ab`). Five read-only reviewers, one per part
(cloud accounts and isolation, cloud data, dashboard and shared form, desktop app, Explorer and deploy scripts), briefed
with the audit skill's rules restated, not with the skill loaded; the most serious findings re-checked in the code.
Status: **all 28 findings fixed on 7 December 2026, released in Collect Earth 2.0.2** (desktop) and on `ce-2026-GEW` (cloud, dashboard, Explorer; deployed separately). The fixes that differ from the ones proposed here are in the 2.0.2 commits.

**What this repo does:** Collect Earth is a desktop app (Java, with a built-in web server on the interpreter's computer) for
assessing satellite-image plots one by one. Collect Earth Cloud is a Node server and React dashboard that syncs the
answers of many interpreters and lets coordinators run a project. Collect Earth Explorer is a web app whose server fetches
Google Earth Engine statistics for each plot.

**Load assumed:** a public cloud server with many projects of up to 100,000 plots, dozens of collectors syncing at once,
and interpreters opening hundreds of plots a day, each one also opening the Explorer.

## Must fix

1. **A project file can change the computer's own settings** (`collect-earth/collect-earth-app/.../service/EarthProjectsService.java:253-262`)
   - **What this is:** when a project file (`.cep`) is opened, its settings are copied into the computer's `earth.properties`.
   - **Problem:** every known key is copied, including machine settings such as `server_bind_address`, the database
     settings (`db_*`), `cloud_*` and `operator`. A shared `.cep` with `server_bind_address=0.0.0.0` makes the app's
     server, which has no login, listen to the whole network. A `.cep` with `db_host`/`db_password` sends every answer to
     someone else's database.
   - **Fix:** in that loop, skip a short list of machine keys: `server_bind_address`, `host`, `port`, `local_port`,
     `operation_mode`, `db_*`, `cloud_*`, `operator`, `loaded_projects`, `automatic_backup`. Add one test.
   - **If we skip it:** any project file passed around can expose the computer to its network or divert its data.

2. **A page can run a program on the interpreter's computer** (`collect-earth-app/.../server/api/FilesController.java:106-111`, `:148-161`)
   - **What this is:** `files/open` opens a finished export with its usual program. `files/upload` saves a dropped file to
     the temporary folder.
   - **Problem:** `open` accepts any existing path, and `upload` accepts any file name, including `x.bat`. A project's own
     balloon page is served from the same address and is framed without a sandbox. Its script can upload a `.bat` and
     then open it, and Windows runs it when the interpreter opens a plot.
   - **Fix:** in `open` and `reveal`, accept only files in the export or temporary folders with an export extension (csv,
     kml, xml, zip, xlsx, html, json, pdf); answer 403 otherwise.
   - **If we skip it:** opening a project file can run any code. This is new in 2.0; older versions had no such endpoint.

3. **A boundaries file can take over a coordinator's session** (`collect-earth-cloud/web/src/components/analysis/MapExplorer.tsx:396`)
   - **What this is:** the Analysis map writes each region's name on the map, as a label (a Leaflet tooltip).
   - **Problem:** Leaflet puts a text label into the page as HTML (`innerHTML`). The name comes straight from the GeoJSON
     the coordinator opens. A name like `<img src=x onerror=…>` runs a script in the dashboard, which can read the session
     token from browser storage.
   - **Fix:** one line, `.bindTooltip(escapeHtml(regionLabel(cell)), …)`, using `escapeHtml` from `mapView.ts`.
   - **If we skip it:** opening a GeoJSON someone sent can hand them the coordinator's account.

4. **A removed member can get back in with their personal link** (`collect-earth-cloud/src/routes/auth.ts:107-118`)
   - **What this is:** a coordinator can make a link for one existing member, so they can fetch a new project file.
   - **Problem:** after that member is removed, the link still works. Because they are no longer a member, it adds them
     again as a collector. The dashboard then lists the link as an ordinary one, so the coordinator has no reason to
     revoke it.
   - **Fix:** in `takeInvite`, answer `invalid_invite` when the link names a person (`forUserId`) and that person is not a
     member.
   - **If we skip it:** for 7 days, a removed person can rejoin and read the project file and their plots.

5. **An account can take the name the server gave anonymised records** (`src/accountRules.ts:143`, `src/routes/auth.ts:121-147`)
   - **What this is:** anonymising renames a former member's records to `former-member-N`, and a CEO import names unknown
     collectors `ceo-collector-N`. These names are meant to belong to no account.
   - **Problem:** signup accepts these names. Someone registering `former-member-1` gets that person's records in "my
     records". They can then overwrite or delete those records, and the dashboard counts the work as theirs.
   - **Fix:** add `&& !isServerMadeName(u)` to `isValidUsername`, and answer 409 `username_taken` for such a name in
     `/v1/auth/register`.
   - **If we skip it:** a collector can read, change or delete someone else's work.

6. **A deleted account's name can be taken in other letter case** (`src/store/postgres.ts:1011`, and the same check in `memory.ts`)
   - **What this is:** a deleted account's name is retired, so nobody inherits its records.
   - **Problem:** the check compares exact letters. Someone registering "Marta" after "marta" was deleted, then syncing
     that record as `marta`, gets marta's record moved to them.
   - **Fix:** compare `lower(username) = lower($2)` in the retired-name check, in both stores.
   - **If we skip it:** a collector in the same project can take over a deleted member's records.

7. **Moving or dividing plots drops holdings written while it runs** (`src/routes/division.ts:219-229`, `:292-300`, `:342-358`; `src/store/postgres.ts:2738`)
   - **What this is:** a coordinator re-deals or moves a file's plots between people.
   - **Problem:** the route reads who holds what before taking any lock, works for a few seconds, then deletes and
     rewrites every holding of the file. Quality-check copies drawn by a sync in those seconds are deleted. Their draw is
     already marked as done, so they are not drawn again. The same happens to plots a new member claims on joining in
     that moment.
   - **Fix:** pass the time of the read to `setDivision`, and under the lock also keep rows added after it
     (`sampled_at > readAt`), as reference plots are already kept.
   - **If we skip it:** quality-check plots and joiners' plots go missing without any error; no test covers it.

8. **A wrong clock on one laptop freezes a record** (`src/lww.ts:20-24`)
   - **What this is:** last-write-wins keeps the newest save of each record, judged by the time the collector's computer
     gives.
   - **Problem:** that time is never checked. A laptop set to 2027 saves a plot; after the clock is fixed, every later save
     of that plot is refused as "stale". Collect Earth then stops sending it, and the wrong answers stay on the server.
   - **Fix:** refuse an envelope dated more than one day ahead with `status: 'error'`, so the client keeps it and resends.
   - **If we skip it:** corrections from a computer that once had a wrong clock are lost, and nobody is told.

## Should fix

9. **Exported coordinates get an apostrophe in the southern hemisphere** (`src/export.ts:168-171`)
   - **What this is:** the export guard that stops spreadsheet formulas, with an exception for plain numbers.
   - **Problem:** the exception matches one number, not a "lat,lon" pair. `-12.5,34.25` is exported as `'-12.5,34.25`,
     while `12.5,34.25` is not. One column mixes two forms. `test/export.test.ts:115` and `:121` expect the apostrophe, so
     the tests lock this in.
   - **Fix:** let the exception accept numbers joined by `,` or `;`, then update the two test expectations.
   - **If we skip it:** location columns break in Excel and in scripts for projects south of the equator.

10. **A photo or species question on the plot breaks the whole form** (`collect-earth-app/.../SurveyFormModelBuilder.java:217`)
    - **What this is:** builds the web form from the survey.
    - **Problem:** a file or taxon (species) question directly on the plot makes the builder throw, so no plot shows a form
      (error 500). Inside an entity it is handled.
    - **Fix:** before line 217, `if (!handled(def)) { unsupported(def, "attribute type"); return null; }`, plus one test.
    - **If we skip it:** such a survey cannot be collected at all.
    - Of the two known form-builder bugs, this one is real. The other, nested tabs falling back to one tab, is not a bug.

11. **Coordinates can be garbled when two plots are drawn at once** (`collect-earth-sampler/.../SimpleCoordinate.java`)
    - **What this is:** one shared number formatter writes every plot vertex as text.
    - **Problem:** Java's number formatter is not safe to use from two threads at once, and nothing guards it. Opening a
      plot and preparing the next one run at the same time, so a vertex can come out with wrong digits or be dropped.
    - **Fix:** one `private static synchronized String format(double)`, used by the three constructors.
    - **If we skip it:** now and then a plot outline is drawn in the wrong place.

12. **The survey version check unzips the whole project file** (`src/routes/surveyDesign.ts:614-625`)
    - **What this is:** Collect Earth asks every 10 minutes whether the survey changed.
    - **Problem:** each ask reads the whole project file from the database and unzips it, up to 64 MB, to hash one entry.
      300 collectors means about 30 such reads a minute, and the code already records memory failures from three such
      reads at once.
    - **Fix:** cache the revision by the file's size and `updated_at`, as `qualityService.ts:699-720` does.
    - **If we skip it:** steady database and memory load that grows with the number of collectors.

13. **One script, or a busy training day, can fill the Explorer** (`collect-earth-explorer/functions/index.js:32`, `lib/rateLimit.js`)
    - **What this is:** the Explorer's server, limited to 100 requests running at once (10 instances × 10), with a rate
      limit per address.
    - **Problem:** the limit counts requests started per minute, not requests running. One address can start 100 slow
      computations and hold every slot for up to 5 minutes. About 20 interpreters opening new plots together reach the
      same ceiling, since each plot starts 5 computations.
    - **Fix:** also cap how many computations one address has running (for example 20), releasing the count when each
      finishes. Raise `maxInstances` to suit the number of interpreters.
    - **If we skip it:** interpreters see errors on the charts. One person with a script can block the Explorer for
      everyone or use up the Earth Engine quota.

14. **A refused country outline is computed again on every call** (`collect-earth-explorer/functions/cache.js:52`)
    - **What this is:** the cache of the grid generator's outlines.
    - **Problem:** only "not found" is stored. Canada's "too detailed" answer costs about 2 minutes of a slot every time it
      is asked, and the route needs no key.
    - **Fix:** store the "too detailed" answer the way "not found" is stored, and answer it again as a 400.
    - **If we skip it:** wasted Earth Engine time, and a cheap way to fill the Explorer.

15. **An import while collecting can make two records for one plot** (`collect-earth-app/.../ImportService.java:257-291`)
    - **What this is:** the Data › Import job.
    - **Problem:** it does not hold the lock that the cloud fetcher holds. A plot answered during a long import, when it is
      in the file but not yet in the database, can be inserted twice.
    - **Fix:** wrap the import loop in `synchronized (surveys) { … }`, as `CloudOwnRecordsFetcher` does.
    - **If we skip it:** duplicate records, and the app picks one of them.
    - Medium confidence: it depends on Collect not re-checking for the record at write time, which was not verified.

16. **Some sync paths still do one database transaction per record** (`src/routes/records.ts:162`, `:203`)
    - **What this is:** the record sync.
    - **Problem:** training records are stored one transaction each, and records under an old typed name (not an
      account) each cost an extra read of their full XML. A mapathon's first sync, or a computer's 5,000 older records,
      gives 50 to 5,000 extra transactions at the busiest moment.
    - **Fix:** one batched read for the typed names, and a batched `putTrainingRecords` shaped like
      `putRecordsWithEvents`.
    - **If we skip it:** slow syncs and database pressure during trainings.

## Nice to have

17. **The new sampling design map does extra work per plot** (`collect-earth-cloud/web/src/components/DotMap.tsx:62`)
    - **What this is:** the map behind "See on a map", added on 5 December.
    - **Problem:** each plot gets its own popup object up front. At 100,000 plots the dialog freezes for a moment.
    - **Fix:** one click listener that builds the popup on demand, as `MapTab.tsx:239-299` does.
    - **If we skip it:** a short freeze when the map opens on very large projects.

18. **The form keeps saying "not saved" after a retry works** (`collect-earth-cloud/web/src/shared/form/store.ts:771`)
    - **What this is:** adding or deleting one entry of a repeated item, such as a land-cover row.
    - **Problem:** a failed add marks the form as not saved; a successful retry does not clear it. Until the next answer,
      the keyboard's move to the next question also stops.
    - **Fix:** add `saveState: this.dirty.size ? "unsaved" : "saved"` to the success branch.
    - **If we skip it:** a false "not saved" that worries collectors. No data is lost.

19. **Dead and duplicated code**
    - **What this is:** leftovers and copies across the desktop app and the cloud.
    - **Problem:** four places to delete or merge:
      - `GoogleEarthHeaderFilter.java:44-63` wraps requests only for the removed Google Earth Pro, and its date handling
        has no effect on Jetty 10.
      - `analysisReport.ts:58` copies `escapeHtml` from `mapView.ts`.
      - `routes/admin.ts:67` has a looser email check than `isEmailAddress`.
      - `twoFactor.ts:47` and `projectAuth.ts:127-131` compute the same two-step sign-in check.
    - **Fix:** delete the request wrapper, and keep one copy of each of the other three.
    - **If we skip it:** code that must be read and kept in step for nothing.

20. **Deploy and development hardening**
    - **What this is:** the cloud's Docker image, the local development database and the deploy script.
    - **Problem:** three separate gaps:
      - `collect-earth-cloud/Dockerfile` runs as root, so the process can overwrite its own dashboard files.
      - `docker-compose.yml:11` exposes the development database (user and password `ce`) to the whole network.
      - `deploy.sh:563,565` puts the database owner's password on the command line, where other users of the machine can
        see it.
    - **Fix:** add `USER node`, bind `127.0.0.1:5432:5432`, and send the password through standard input as the rest of
      the script does.
    - **If we skip it:** a separate file-write bug becomes a stored attack on the dashboard; a developer's test data is
      open on shared Wi-Fi.

One smaller finding was left out: each signed-in request first looks for an old-style project token, costing one extra
database query per call (`src/plugins/projectAuth.ts:179`; fix: look for the session first).

**Verdict:** fix 1 and 2 first. Together they let a shared project file take over the interpreter's computer. Then 3 to
8, which are account takeovers and silent loss of collected data.

**Lean:** about -35 lines possible, no dependencies.

**Not checked:**
- **Re-checked in the code:** findings 1, 2, 3, 4, 5, 6, 8, 9, 12, 13 and 14; the others are as the reviewers reported them.
- **Tests run:** findings 4, 5 and 6 were confirmed by probe tests on the in-memory store only, not on Postgres. Finding 9
  is shown by the existing tests' expectations. Nothing else was run.
- **Not read:** most Earth Engine computations of the Explorer and its web components; the IPCC export code,
  `collect-earth-grid`, and the desktop's cloud client classes other than the sync queue and fetcher; about half of the
  survey designer (`SurveyDesign.tsx`); the dashboard's quality, people and training screens, and the translations.
- **Never run:** `monthly-backups.sh`, by its own comment. Whether Cloud SQL's export can dump tables with Row-Level
  Security is not checked, so the monthly backups may be failing without anyone seeing it. Run it once by hand.

---

# Second pass: the desktop app audited with the skill loaded directly

Same day, same commit. One reviewer loaded `ponytail:ponytail-audit` itself, audited `collect-earth/` only, and was told
none of the findings above. Its eight findings are below as 21-28, in its order; 21, 23 and 24 were re-checked in the code.

## Comparison with the first pass (desktop part only)

| | First pass (rules restated in a brief) | Second pass (skill loaded directly) |
|---|---|---|
| Findings on the desktop | 6 (1, 2, 10, 11, 15, 19 in part) | 8 (21-28) |
| Found by both | Upload then open runs a program (2) | The same chain (22), reached from the network instead of from a balloon |
| Only the first | Project file sets machine settings (1); photo/species question on the plot breaks the form (10); shared number formatter (11); import race (15); dead Google Earth Pro request wrapper (19) | |
| Only the second | | Settings with accents broken by the move to Java 21 (21); client mode refused and open to the network (22); region areas inflated (23); "Do not remind me again" ignored (24); backup taken while the database may be written (25); plots map loads every record (26); `collect-earth-grid` unused (27); no network timeouts (28) |
| Brief | Pointed at areas to check (endpoints, saving, sync, the two known form bugs, the sampler) | Free choice, guided by the skill |

What the difference says: the two passes overlap on one finding out of thirteen. The first brief steered its reviewer
to security and saving, where it found more there; the free reviewer spread wider (upgrades, IPCC figures, backups,
start-up) and found the encoding and area bugs that no brief asked about. Neither pass is complete alone; the union is
the useful list. Findings 1 and 22 meet: a project file can set `server_bind_address=0.0.0.0` (1), and once the server
listens to the network, any caller can pass the filters with a `Host: localhost` header (22). Refusing `/api/*` and
`/generated/*` to callers that are not on this computer closes both chains, and finding 2's narrower `open` fixes the
balloon path.

## Findings of the second pass

21. **Settings with accents break when moving from Collect Earth 1 to 2 on Windows** (`collect-earth-core/.../service/LocalPropertiesService.java:622, 631, 647, 1175`; `EarthProjectsService.java:291`) — must fix
    - **What this is:** `earth.properties` (operator name, project paths, database password) is read with `FileReader` and written with `FileWriter`, which use the platform's default text encoding.
    - **Problem:** Collect Earth 1.x ran on Java 11, where that default on Windows is Windows-1252; 2.x bundles Java 21, where it is UTF-8, and no launcher sets `-Dfile.encoding`. "José" or `C:\Users\José\...` written by 1.x is read by 2.x as "Jos�", and the next save writes the broken text back for good. Developer runs on JDK 17 do not show it.
    - **Fix:** read the bytes as strict UTF-8, falling back to windows-1252; always write with an explicit UTF-8 writer. About 10 lines, plus a test with a cp1252 file.
    - **If we skip it:** users with accents in their name or folders lose their project and operator settings at the first start of 2.x.

22. **Client mode: refused for real clients, open to anyone else on the network** (`server/OwnPagesOnlyFilter.java:118`, `LocalPropertiesService.getHost():362-368`, `server/api/FilesController.java:106-160`) — must fix if client mode is used
    - **What this is:** `server_bind_address=0.0.0.0` lets client-mode computers use this one's server; `OwnPagesOnlyFilter` accepts only a `Host` of localhost or the configured host.
    - **Problem:** a real client's browser sends `Host: 192.168.x.x`, which is refused (the filter test passes the client's value, not the server's). Any program on the network can instead send `Host: localhost` and `X-Collect-Earth: 1`, pass both filters, upload a file and open it (a `.bat` or `.vbs` runs), or read `/generated/applicationContext.xml`, which holds the database password.
    - **Fix:** decide whether client mode still exists in 2.x. If not, delete `CLIENT_MODE` and `server_bind_address`. If yes, refuse `/api/*` and `/generated/*` when `request.getRemoteAddr()` is not loopback (`LocalClients` has that check), and accept the server's own network names as Host.
    - **If we skip it:** offices using client mode get a broken map, and their network can run programs on the server computer.

23. **Region areas give plots more total area than the region has** (`service/RegionCalculationUtils.java:136`) — must fix
    - **What this is:** for IPCC reports, `region_areas.csv` gives each region's hectares, divided by its plot count to get each plot's expansion factor.
    - **Problem:** the count uses `land_use_category != 'noData'`, which in SQL also drops plots whose category is empty (NULL), but the update still gives those plots the factor. Region of 90 ha with plots F, F and empty: factor 45, total 135 ha. The other method (`areas_per_attribute.csv`, line 279) counts empty plots on purpose and says it works "like addAreasPerRegion".
    - **Fix:** use line 279's filter at line 136: `( land_use_category IS NULL OR land_use_category != ? )`, plus one test with `region_areas.csv`.
    - **If we skip it:** IPCC area estimates are inflated whenever some plots have no land-use category.

24. **"Do not remind me again" does not stop the update reminder** (`service/UpdateIniUtils.java:72-77`) — should fix
    - **Problem:** the "installed build older than 30 days" branch never looks at the ignored update, so a user more than 30 days behind is asked at every start.
    - **Fix:** `isCurrentNewerThanIgnoredUpdate(...) && (isMajorUpdate() || isInstalledOlderThanOneMonth(...))`, plus a test in `UpdateServiceTest`.
    - **If we skip it:** users learn to ignore the offer, major ones included.

25. **The automatic backup copies the database while something may still write it** (`service/BackupSqlLiteService.java:50-58`, `desktop/EarthApp.java:492-569`) — should fix
    - **Problem:** a shutdown hook zips the SQLite file at exit. On restart the new Collect Earth is started first, then the old one exits and zips a file the new one may be writing; on quit, Jetty's hook runs in parallel. Collect Earth 2 restarts often, so the 10 kept copies may cover less than a day.
    - **Fix:** drop the hook; back up right after `serverController.stopServer()` in `quitServer()` and `restart()`, before relaunching; consider skipping restarts.
    - **If we skip it:** the backup restored after a bad import may be corrupt or already rotated away.
    - Medium confidence: whether it corrupts depends on size and timing.

26. **Opening the plots map loads every finished plot's full record** (`server/LeafletMapController.java:405-432`) — should fix
    - **Problem:** the first `/plotStatuses` poll after each load or restart calls `loadRecordOf` per plot with a record, a full load under the survey lock; with thousands of plots done, the map waits and form saves queue behind it.
    - **Fix:** keep `recordId -> (modifiedDate, status, period)` in the controller and reload only records whose date changed. About 10 lines.
    - **If we skip it:** big projects get a slow map at every start. The slowness is estimated, not measured.

27. **`collect-earth-grid` is code nobody ships or tests** (`collect-earth-grid/`, 9 files, 1,070 lines) — should fix
    - **Problem:** a developer tool with Hibernate and database drivers, no tests, nothing depending on it; its old dependencies keep raising Dependabot alerts.
    - **Fix:** move it to its own repository or a tag, or delete it, and remove its `<module>` line.
    - **If we skip it:** every build compiles it and every security review re-triages its alerts.

28. **Analytics and update checks have no network timeouts** (`logging/GAlogger.java:31-45`, `service/UpdateIniUtils.java:162`) — nice to have
    - **Problem:** each submitted plot starts a thread posting to Google Analytics with no read timeout, and the update check uses `URL.openStream()` (and downloads the manifest three times per start). On a network that never answers, threads hang for good.
    - **Fix:** `setConnectTimeout(5000)` and `setReadTimeout(5000)` in both, as the rest of the app does.
    - **If we skip it:** hung threads pile up on bad networks, and the start-up check can hang.

**Second pass verdict:** fix 22 first if client mode is in use anywhere, then 21 before 2.x reaches more 1.x users, then 23.
**Lean:** -1,070 lines and -3 dependencies possible (27).
**Not checked by the second pass:** nothing built or run; the browser automation (about 5,000 lines), the IPCC serializers, `MyPlotsService`, `CorrectionService`, `SurveyUpdateService`, `CloudOwnRecordsFetcher` and `LocalDashboardService` only skimmed; the installer and the sampler's shape code not read.
