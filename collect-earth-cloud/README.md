# Collect Earth Cloud

Cloud sync + coordination backend for [Collect Earth](../collect-earth). This is
**Phase 0**: the minimal viable record-sync service the Java desktop client talks
to. The management platform (projects dashboard, assignments, review) layers on
top later — see [`../docs/plans/2026-07-06-collect-earth-cloud-platform-plan.md`](../docs/plans/2026-07-06-collect-earth-cloud-platform-plan.md).

> This directory is self-contained (its own `package.json`) and is intended to be
> split into its own repository / release train once it stabilises. It pins an API
> version contract (`/v1`) that the Java client depends on.

## Stack

- **Fastify** (TypeScript, run directly via `tsx` — no build step)
- **PostgreSQL** for projects/records (Cloud SQL in production)
- Deploys as a single **Cloud Run** container; scales horizontally, one shared
  multi-tenant instance hosted by FAO/OpenForis.

An **in-memory store** (`STORE_BACKEND=memory`) is provided for development and
the test suite, so the API and its tenancy rules can be exercised without a
database.

## Quick start (no database)

```bash
npm install
npm test          # isolation + sync behaviour, against the in-memory store
npm run dev       # STORE_BACKEND defaults to "memory"
```

## Local mode (the dashboard inside Collect Earth)

`LOCAL_MODE=1` runs the server for one person on their own computer: Collect Earth starts it and
feeds it (docs/plans/2026-11-03-desktop-dashboard.md, `src/local.ts`). It listens on 127.0.0.1
only (any other `HOST` is refused), keeps everything in memory, and makes at start one account
(`LOCAL_USER`, the person's name; the username is made from it) and one project (`LOCAL_PROJECT_ID`,
a uuid the desktop keeps; `LOCAL_PROJECT_NAME`) with the account as its coordinator. The routes
about other people or the server (sign-up, invitations, roles, division, assignments, checks,
reference plots, the review queue, progress links, mail, the AI, `/v1/admin/*`) answer 404
(`LOCAL_OFF_ROUTES`); `/v1/server-info` says `localMode: true`. The database, mail and AI
settings are not read in this mode.

Once listening it prints one JSON line on stdout (its log goes to stderr):
`{"ready":true,"port":…,"projectId":…,"username":…,"signInUrl":…,"apiToken":…}`. `PORT=0`
(the default here) picks a free port. `apiToken` is the account's session: Collect Earth sends
records:batch, the CEP and the plot files with it (`Authorization: Bearer`). `signInUrl`
(`/local-sign-in/<token>`) opens the dashboard in the browser, signed in, once, within 15 minutes;
`POST /v1/local/sign-in-links` (with `apiToken`) gives a new one.

```bash
npm run build:local                         # dist/server.mjs + dist/qualityWorker.mjs (esbuild)
LOCAL_MODE=1 LOCAL_USER="Ana María" WEB_DIR=web/dist node dist/server.mjs
```

The bundle needs no node_modules: the Postgres store, the migrations, the AI client and SMTP
mail are replaced by the stand-ins of `src/localBuild/`, so it runs the memory store only.
`WEB_DIR` says where the built dashboard is (default: `web/dist` beside the package).

`LOCAL_EXIT_WITH_STDIN=1` makes the server end when its stdin ends. Collect Earth sets it and keeps the
stdin open as a pipe, so the dashboard ends with Collect Earth, even when Collect Earth is killed.

## Deployment

To run your own server on Google Cloud without technical knowledge, follow
[`SELF-HOSTING.md`](SELF-HOSTING.md): one button and one script.

For production (Cloud Run + Cloud SQL, or any Docker host + managed Postgres),
required env vars, and how to onboard projects, see [`DEPLOY.md`](DEPLOY.md).
Before a real project starts, agree on its data with the owner: [`DATA-AGREEMENT.md`](DATA-AGREEMENT.md) is a one-page
template (who owns it, where it is stored, who sees and downloads what, how long it is kept).

**Emails** are optional (`SMTP_URL`, DEPLOY.md "Weekly emails (optional)", which covers every mail). With mail set up the
server sends: the link that confirms an account's address; the weekly emails people turn on
(with one-click unsubscribe); the password reset link of "Forgot your password?" (1 hour,
single use); and two security notices, only to a confirmed address: "your password was
changed" (account page or any reset link) and, to the **old** address, "the email address
of your account was changed/removed" (the new one shown only in part). Without
`SMTP_URL` none is sent, and "Forgot your password?" says to ask the server's administrator.

## With PostgreSQL

```bash
docker compose up -d
cp .env.example .env            # sets DATABASE_URL for the compose Postgres
STORE_BACKEND=postgres DATABASE_URL=postgres://ce:ce@localhost:5432/collect_earth_cloud npm run migrate
STORE_BACKEND=postgres DATABASE_URL=postgres://ce:ce@localhost:5432/collect_earth_cloud npm run dev
```

Smoke tests on a throwaway PostgreSQL (the activity data of migration 012, then one
per later feature): each creates and drops its own database and roles, so never point
one at a real server. They take the container's port as their argument, so one
container serves them all, run one after the other (each script's own default port,
used when none is given, differs: 55481 to 55486).

```bash
docker run -d --rm --name ce-pg-smoke -e POSTGRES_PASSWORD=pw -p 55481:5432 postgres:16
npm run smoke:pg -- 55481      # the port; prints one line per check, then ALL OK
npm run smoke:pg:progress -- 55481   # the Progress and People tabs (migration 013), with GET /progress, /people and /people/:userId on 100,000 records and 20,000 checks, then the Quality tab's answers per person and pattern flags on them
npm run smoke:pg:activity -- 55481   # the Activity tab (migration 017): the bell's read state with RLS, the log on 100,000 record events paged by cursor (timings), the weekly summary and the daily activity download
npm run smoke:pg:panel -- 55481      # the server owner's panel (migration 018): GET /v1/admin/overview on 100,000 records in 5 projects (totals against SQL, no names, timings), RLS still binding the app role, disabling and enabling an account, two admins disabling each other at once
npm run smoke:pg:sampling -- 55481   # the automatic checks (migration 019): a first submission draws, the 10 minutes' coalescing, the checker's round-2 file, two draws at once, RLS of sampling_rules, a draw on 100,000 plots timed
npm run smoke:pg:reference -- 55481  # reference plots (migration 020): marking, every collector's copy, the worker's accuracy, removing, a newcomer's copies, RLS of reference_plots, 50 reference plots × 40 collectors on 100,000 plots timed
npm run smoke:pg:backup -- 55481     # the Collect Earth backup: getRecordXml and the records without XML under RLS (another project invisible), the summary, a link used once, then 100,000 records of 17 KB streamed and timed
npm run smoke:pg:links -- 55481      # progress links (migration 021): RLS of share_links, share_link_lookup (SECURITY DEFINER) giving only ids, the token kept hashed, the public page without names, revoked and unknown alike, the lookup and the page on 100,000 records timed
npm run smoke:pg:mail -- 55481       # weekly emails (migration 023): the account tables global as users, the address confirmed by its link, two instances at once sending each mail once, a failed mail put back, one-click unsubscribe, a run timed over 40 subscribers of 100,000 records and 10,000 unconfirmed
npm run smoke:pg:security -- 55481   # the security review's fixes (migration 034): account usernames live and retired, a legacy record moved but never deleted, two admins demoting or removing each other at once, the AI token ledger kept when a project is deleted
npm run smoke:pg:ceo -- 55481        # a project from Collect Earth Online through the app role: the round added, its coordinator, 'project.imported' allowed by the audit constraint, its plot file from CEO's plot list, its answers as records (counted, exported, received when saved), a simplified project and another project's plots refused with nothing left behind
npm run smoke:pg:final -- 55481      # the final review's fixes (migration 024): migrations skipped when unchanged, an edited one run again, 015 widening an older constraint, lock_timeout on a busy table, listRecordsByKeys by operator under RLS, removeMember and putCsvFile waiting for the sampling lock, a draw's timeouts
docker stop ce-pg-smoke
```

## Plot coordinates: WGS84 latitude and longitude only

Plots are given by their latitude and longitude in decimal degrees, WGS84 (EPSG:4326), everywhere: in the plot files
(the column right after the id columns is the latitude, −90 to 90, the next the longitude, −180 to 180), in the survey
(its first spatial reference system: EPSG:4326, WGS84, LATLONG or none), on the maps and in Collect Earth, which
converts no other coordinate system (Google Earth Web and the imagery take only this one). A project file whose survey
has another system is refused, however it comes in (upload, an import, a new period, the survey designer: `acceptCep`),
with 422 `not_wgs84` and its `srid`: set the survey's spatial reference system to EPSG:4326 and give the plot files
their latitude and longitude. A plot file's rows without a usable latitude and longitude are reported when it is
uploaded and left out of what Collect Earth gets. A project a server took before this rule keeps its survey; its plots
have no place on the maps (`unsupportedSrs`), and Collect Earth says it cannot open them.

## API (v1)

All project-scoped routes require `Authorization: Bearer <token>`.

Two token kinds are accepted interchangeably on project-scoped routes: **Phase-0
project tokens** (`adminToken`/`projectToken` from provisioning) and **Phase-A user
session tokens** (from login, access via `project_members`).

**Sync & provisioning (Phase 0)**

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `POST` | `/v1/projects` | `x-admin-key`, session, or none (dev) | With `x-admin-key` = `ADMIN_API_KEY`: provision → `{projectId, adminToken, projectToken}`. With a session: see the dashboard table. With neither: only when `ADMIN_API_KEY` is unset **and** `STORE_BACKEND=memory`, else 401 |
| `GET`  | `/v1/projects/:pid` | member | Ping / metadata (desktop "Test connection") |
| `PUT`  | `/v1/projects/:pid/survey` | admin | Upload survey IDML `{surveyUri, surveyName?, idmlBase64}` |
| `POST` | `/v1/projects/:pid/records:batch` | member | Upload record/tombstone envelopes (gzip body) → per-record `stored\|stale\|conflict\|error` |
| `GET`  | `/health` | none | Liveness |

**Accounts, invites & coordination (Phase A)**

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `POST` | `/v1/auth/register` | invite token in body | Create account + membership, auto-login |
| `POST` | `/v1/auth/login` | none | `{username, password, code?, inviteToken?}` → `{token, userId, username}`. With `inviteToken` (someone with an account taking an invitation: Collect Earth's Join cloud project, then Log in), checked once the password and code are right: the account joins the invitation's project with its role and one of its uses, as `register` does for a new account (a member already keeps their role, and the invitation is not used up), and the answer adds `{projectId, projectName, role}`; 400 `invalid_invite`, 410 `invite_exhausted` |
| `POST` | `/v1/auth/join` | session | `{inviteToken}` → `{projectId, projectName, role}`. Collect Earth already signed in to this server takes an invitation with its session, with no password: the session's account joins as with `login`'s `inviteToken`; 401 for no or an ended session (Collect Earth then asks for the password), 400 `invalid_invite`, 410 `invite_exhausted` |
| `POST` | `/v1/auth/logout` | session | Revoke the session |
| `GET`  | `/v1/me` | session | Profile + memberships |
| `GET`  | `/v1/projects` | session | The caller's projects (only) |
| `POST` | `/v1/projects/:pid/invites` | admin | Mint a join invite `{role?, maxUses?, expiresInDays?, forUserId?, plots?}` → `{inviteToken, joinPath, joinUrl, role, maxUses, expiresAt, plots}`; `plots` (collectors' links only, else 400): `{csvFileId, mode: 'whole'}` gives each person who joins the whole plot file, `{csvFileId, mode: 'share', count}` the next `count` plots of it nobody holds or submitted (src/invitePlots.ts; 400 `file_divided` for a whole divided file, `file_whole_assigned` for a share of a file given whole) (`joinUrl` always absolute, see below). With `forUserId` (a member): a link for that person to get the new project file (Collect Earth: Join cloud project, then Log in: not used up, role unchanged), always a collector link, 1 use, 7 days; audited with `forUserId`; register and login refuse it (400 `invalid_invite`) to any other account |
| `GET`  | `/v1/join/:token` | none | Invite preview `{projectId, projectName, role, valid}` (`valid:false` when expired, used up or revoked, and then `projectId` and `projectName` empty) |
| `PUT`  | `/v1/projects/:pid/cep` | admin | Upload the CEP zip (raw `application/zip` body) → `{ok, bytes, round}` (`round`: what the server did about round, see `GET /round`). With no records yet, an id-only survey gets a hidden `round` key added and the upload is kept as the original. 413 `storage_limit_reached` over the project's space limit, 413 `too_large` for a zip that unzips too big; 409 `round_removed` / `round_codes_changed` / `key_shape_changed` when records exist and the new file would change the key shape they were collected with, 409 `plots_divided` when it would change how divided plot files are read; 422 `not_wgs84` (with `srid`) when the survey's coordinates are not WGS84 latitude and longitude (see "Plot coordinates") |
| `GET`  | `/v1/projects/:pid/cep` | member | Download the CEP zip (join bootstrap): the served version, with `round` when the server added it. Coordinators get it whole; reviewers, like collectors, with its plot files emptied (they list every plot, reference plots too); collectors (role `operator`, project tokens included) get it with its plot files emptied to their header line: the file `csv` names in `project_definition.properties` (any extension) and every `.csv`/`.ced` at the top of the zip or under `grid/`, column names, BOM and line ending kept, dated 2 s earlier than the original entry (Collect Earth caches a plot file by path and date). Every other entry is copied as packed, bytes and date unchanged. Each copy (the collectors', the coordinators') is kept built in memory per project by the stored file's size and date (`PROJECT_FILES_CACHE_MB`, 96 MB), so a mapathon's people joining at once read it from the database once; a file the server's zip reader cannot open goes to collectors as it is (logged). `cache-control: private, no-cache`, `vary: Authorization`. Local mode serves it whole |
| `POST` | `/v1/projects/:pid/records/import/preview` | admin | A Collect Earth XML export (raw `application/zip` body: `idml.xml`, then `<step>/<n>.xml`, or Collect's `data/<step>/<n>.xml`; or `?upload=<id>` in place of the body: the backup sent in parts with `POST /v1/uploads`, the asker's own, deleted once imported) read against the served survey (`src/collectImport.ts`), nothing stored → `{records, submitted, drafts, newRecords, newerThere, olderThere, operators: [{name, username, records, member}], problems, problemCount}`. `?operators={"name":"username"}` keeps an operator's records under that account, a member of the project (any other answers `unknown_account`, whether it exists or not). 400 `backup_unreadable`, `survey_mismatch` (another survey URI), `unknown_account`; 409 `no_project_file` |
| `POST` | `/v1/projects/:pid/records/import` | admin | The same, stored as a sync stores records (last write wins: a newer record in the project stays; record events), each under its operator (nobody is made a member), with its step and submitted state; without round in the record, the first round's code when the server added round. The summary is the one Collect Earth would send (BalloonInputFieldsUtils). → the preview's counts with `{stored, kept}`; audited as `project.imported {source: 'collect-earth'}`. 413 `storage_limit_reached` |
| `GET`  | `/v1/projects/:pid/cep/original` | admin | The CEP as uploaded (404 when the served file is the upload) |
| `GET`  | `/v1/projects/:pid/round` | admin | `{state: 'added' \| 'own' \| 'none', refusal, keyCount, roundIndex, roundCodes, reassessmentCode}`, or `null` before any upload |
| `PUT`  | `/v1/projects/:pid/round` | admin | `{reassessmentCode: code \| null}`: which code of a survey's own round marks a re-assessment (400 unless `state` is `own` and the code is one of its codes) |
| `GET`  | `/v1/projects/:pid/plot-layout` | member | `{layout, recordsExist}`: the plot layout keys (Settings > Plot: `sample_shape`, `number_of_sampling_points_in_plot`...) the served project file's `project_definition.properties` has; Collect Earth asks every few minutes during its sync and applies a change. 404 without a project file. Cloud only
| `PUT`  | `/v1/projects/:pid/plot-layout` | admin | `{key: value}` of those keys (choices and ranges of Collect Earth's settings, a reference area that holds the plot; 400 otherwise): rewrites them in the served project file and the one as uploaded, every other byte kept, and answers `{layout}`. Audited as `settings.changed` `{setting: 'plotLayout'}`. Cloud only
| `GET`  | `/v1/projects/:pid/imagery` | member | `{imagery}`: the imagery window keys (Settings > Imagery: `open_gee_app`, `geeapp_date_from/to`, `open_earth_map`, `open_esri_wayback`, `open_planet_maps`, `planet_maps_use_tfo`, `planet_tfo_date_from/to`, `extra_map_url`, `explorer_config`; not the Planet key, each person's own) the served project file has; Collect Earth asks every few minutes during its sync and applies a change. 404 without a project file. Cloud only
| `PUT`  | `/v1/projects/:pid/imagery` | admin | `{key: value}` of those keys (switches `true`/`false`, dates `yyyy-mm-dd` from 2000-01-01 to today in order, Planet mosaics `2021-03` or `2019-12_2020-05`, an http(s) extra map, `explorer_config` a JSON object of at most 2,000 characters once compacted, with `v` 1 and `layers`/`charts` arrays when present and no control characters, stored compacted, `''` for the standard configuration; the server checks only that shape, the Explorer reads the rest; 400 otherwise): rewritten like the plot layout, answers `{imagery}`. Audited as `settings.changed` `{setting: 'imagery'}`. Cloud only
| `GET`  | `/v1/projects/:pid/members` | admin | List members |
| `PUT`  | `/v1/projects/:pid/members/:uid` | admin | Change role (last-admin demotion refused) |
| `DELETE` | `/v1/projects/:pid/members/:uid` | admin | Remove member (last-admin removal refused) |
| `PUT`  | `/v1/projects/:pid/members/:uid/excluded` | admin | `{excluded: boolean, reason?: text ≤ 500}`: leaves the member's records out of the results (migration 032) or puts them back. Their records stay stored and on their own pages (plot page, My work, the person's page with `person.excluded`); they are left out of every quality figure (agreement, answers per person, flags, survey health, reference accuracy, the review queue, the progress link's figure), whose cached versions are worked out again, and of `export.csv` unless `?excluded=include`. `GET /members` and `GET /people` give `excluded: {at, reason}`, `GET /quality` `excluded: [{username, reason}]`; audited `member.excluded`. 400 bad body, 404 not a member. Not in the local mode |

**Web dashboard & server administration**

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET`  | `/v1/server-info` | none | `{needsSetup, signupOpen, projectCreation, version, termsUrl, contactEmail, serverName, aiAvailable, selfServiceReset}` (`termsUrl`, `contactEmail`, `serverName` `null` when not set; `aiAvailable`: the AI assistant is configured and allowed on this server; `selfServiceReset`: the server sends email, so "Forgot your password?" mails a reset link) |
| `POST` | `/v1/setup` | setup code in body | `{setupCode, username, password}` → 201 `{token, userId, username}` (the platform admin, logged in); 403 `bad_setup_code`; 409 `already_set_up` / `username_taken`; 400 `bad_username` / `weak_password` |
| `POST` | `/v1/auth/signup` | none | `{username, password, email?, acceptTerms?}` → 201 `{token, userId, username}`; 403 `signup_closed`; 409 `username_taken`; 400 `bad_username` / `weak_password` / `terms_not_accepted` (when `termsUrl` is set and `acceptTerms` is not `true`; the acceptance time is stored as `users.terms_accepted_at`) |
| `POST` | `/v1/auth/forgot` | none | `{login, language?}` (a username or an email address) → always 202 `{accepted: true}`, answered before anything is looked up. When mail delivers and the account (or each enabled account whose **confirmed** address it is, at most 5) has a confirmed address and is not disabled, a reset link (`/reset/<token>`, single use, **1 hour**) is mailed to it in `language` (else the account's mail language). Quiet limits: 3 mails an hour per account, 10 requests an hour per client IP, 100 mails an hour per instance; plus the shared per-minute limit (429). 400 `bad_request` (no login, or over 254 characters); 409 `not_available` where the server sends no email |
| `POST` | `/v1/auth/reset` | reset token in body | `{token, newPassword, language?}` → 204, revokes all the user's sessions and mails the "password changed" notice to the confirmed address; 410 `invalid_reset_token` (unknown, used or expired); 400 `weak_password` |
| `PUT`  | `/v1/me/email` | session | `{email \| null, currentPassword, language?}`: a change or removal needs the account's password (401 `invalid_credentials`), since reset links go to that address; the same address again needs none. See "Emails" |
| `PUT`  | `/v1/me/password` | session | `{currentPassword, newPassword, language?}` → 204: every **other** session of the account ends (Collect Earth's too: it signs in again), the one making the change stays, and the "password changed" notice goes to the confirmed address; 401 `invalid_credentials`; 400 `weak_password` |
| `GET`  | `/v1/me/deletion` | session | What deleting the account would do: `{soleCoordinator: [{projectId, name}], deletedWithAccount: [{projectId, name}], lastPlatformAdmin}` |
| `DELETE` | `/v1/me` | session | `{password}` → 204: deletes the account (sessions, memberships, assignments, reset links) and the projects where it is the only member and coordinator. Records it uploaded stay in their projects. 401 `invalid_credentials`; 409 `last_platform_admin`; 409 `sole_coordinator` `{projects: [{projectId, name}]}` (only coordinator of a project others are in: hand it over or delete it first) |
| `POST` | `/v1/projects` | session | Allowed when `projectCreation` is `anyone` or the caller is a platform admin (else 403 `project_creation_restricted`); the caller becomes its admin → 201 `{projectId, name}`. 403 `project_limit_reached` `{limit}` when the caller already coordinates `maxProjectsPerUser` projects (platform admins exempt) |
| `PATCH` | `/v1/projects/:pid` | admin | `{name}` → `{projectId, name}` |
| `PUT` | `/v1/projects/:pid/status` | admin | `{status}` → `{projectId, status}`: the project's lifecycle (migration 029). `draft` → `active` → `closed`, `closed` → `active` (reopen) or `archived`, `archived` → `closed` (restore); any other move 409 `bad_transition`. Logged as `settings.changed` `{setting: 'status', from, status}`. Projects are `active` unless made as a copy (a `draft`). A draft takes the records of a running training's plots (stored as training records, `docs/plans/2026-11-17-training-the-team.md`) and keeps the others out: a batch with none of a training's answers 409 `project_draft`, otherwise each other record answers `error` with the draft's reason and Collect Earth sends it again later; a closed or archived project refuses every change (any method but GET/HEAD, except this route, the deletion and the reading or personal POSTs) with 409 `project_closed` `{error, reason}`: Collect Earth shows the reason and keeps the records to send later. `GET /v1/projects`, `/v1/me` memberships and `GET /v1/projects/:pid` carry `status`; the dashboard hides archived projects unless asked |
| `POST` | `/v1/projects/:pid/copy` | admin, session | `{name, members?}` → 201 `{projectId, name, status: 'draft'}`: a new project from this one (a template, `src/projectCopy.ts`), the caller its coordinator: the survey, the CEP (served and as uploaded, with its round info), the plot files, the progress and quality settings; with `members: true` also the members (same roles), whole-file assignments and divisions (the dealt plots, not the copies drawn by the checks or of reference plots). Never records, decisions, notes, flags, reference plots or training sets; the AI switch stays off. The rules of `POST /v1/projects` apply (403 `project_creation_restricted` / `project_limit_reached`); 403 `user_session_required` with a project token. Logged in the copy as `settings.changed` `{setting: 'copy', from}`. Works from a closed or archived project |
| `POST` | `/v1/projects/from-ceo/preview` | session | `{ceoProject, ceoPlots?, ceoAnswers?}` (the files saved from Collect Earth Online: `get-project-by-id` and `get-project-plots` as JSON or text, "Download Sample Data" as CSV text) → `{name, ceoProjectId, counts: {questions, questionsChanged, questionsSkipped, rules, rulesSkipped, plots}, answers: {plots, flagged, collectors: [{email, plots}]} \| null, report: [{area, subject, outcome, message}]}`: what the import would make (`src/ceo`), nothing stored; `plots` is null without the plot list. 400 `ceo_unreadable` (with `reason`) for a file that is no CEO project, a simplified one, a plot list or sample data that is not one or is another project's, or answers without the plot list. Off in local mode |
| `POST` | `/v1/projects/from-ceo` | session | `{ceoProject, ceoPlots?, ceoAnswers?, collectors?, name?}` → 201 `{projectId, name, round, plotFile, doneFile, records, collectors, reportText, ceoProjectId, counts, answers, report}`: a new project from a CEO project's survey, rules, plots and answers (`docs/plans/2026-11-09-ceo-bridge.md`, B3–C), the caller its coordinator. Its project file goes through the path of `PUT /cep` (`acceptCep`), with CEO's plot shape, size and samples in its properties; a refusal deletes the project again. With the plot list, its plots become the plot file `ceo_<id>_plots.csv` under CEO's plot ids (`plotFile: {csvFileId, filename, plots}`), logged as `csv.uploaded`; with the answers, the plots answered in CEO go in `ceo_<id>_plots_done.csv` (`doneFile`) instead, and the answers become records (`records`), one per plot and CEO collector (the answer of most samples), stored as `records:batch` stores them (`applyLww`, record events; received at their CEO save time) with the XML and summary Collect Earth would send: under the account `collectors` names for a CEO email (one sharing a project with the caller; it is not made a member; 400 `unknown_account`, for any other account as for none, before anything is made), else `ceo-collector-N`; `collectors: [{email, plots, username}]` says which. No email is stored. A flagged plot, or one that lacks a needed answer, is kept not submitted; `ceo_flagged` and `ceo_confidence` are hidden attributes of the survey. 413 `storage_limit_reached` deletes the project too. The rules of `POST /v1/projects` apply. Logged as `project.imported` with the report's counts (and `records`, `collectors`); the whole report is `ceo_import_report.txt` in the project file. Off in local mode |
| `GET` | `/v1/projects/:pid/survey-guide` | member | The project's survey guide (`docs/plans/2026-11-25-survey-guide.md`) → `{guide: {kind: 'file'\|'link', url, filename, bytes, updatedAt} \| null, properties: {survey_guide_url}}`; `properties` is what Collect Earth writes into its settings during its sync (`""` without a guide). Off in local mode |
| `PUT` | `/v1/projects/:pid/survey-guide` | admin | `{url}` for a link to a guide kept elsewhere (`http(s)`), or the PDF as the body (`application/pdf`, `?filename=`; 25 MB at most) for the server to keep → the same answer. Rewrites `survey_guide_url` in the stored project file. 400 `not_a_pdf` / `bad_request`, 413 `guide_too_large` / `storage_limit_reached`. Logged as `settings.changed` (`surveyGuide`) |
| `DELETE` | `/v1/projects/:pid/survey-guide` | admin | Removes the guide → 204 |
| `GET` | `/guide/:pid/:token` | none | The PDF the server keeps, for whoever holds its address (the project file, Collect Earth, the dashboard): `application/pdf`, inline. 404 for anything else |
| `POST` | `/v1/uploads` | session | `{bytes, name?}` → 201 `{uploadId, partBytes, parts}`: a file to send in parts (`src/uploads.ts`), for a backup larger than one request holds (32 MB; 23 MB of file in base64). 70 MB at most (413 `upload_too_large` with `maxBytes`). An upload is its account's only (another account's id answers 404), one per account (a new one replaces it), kept three hours at most and deleted by the import that uses it. Migration 053 |
| `PUT` | `/v1/uploads/:id/parts/:n` | session | Part `n` (from 0), the bytes as `application/octet-stream`: `partBytes` (4 MB) each, the rest for the last one (400 for another size or number); sent again, it replaces itself → 204 |
| `DELETE` | `/v1/uploads/:id` | session | Deletes the account's upload → 204 |
| `POST` | `/v1/projects/from-backup/preview` | session | `{backup \| upload, plotFile?}` (a Collect Earth backup: the zip of its XML export, or Collect's own `.collect`, `.collect-backup` or `.collect-data`; in base64 as `backup`, or `upload`: the id of an upload that holds it, 404 `upload_not_found`, 409 `upload_incomplete`: `idml.xml` and one `<step>/<n>.xml` per record; the project's plot file as CSV text) → `{name, surveyName, surveyUri, records: {total, submitted, drafts, steps, unreadable, unreadableExamples}, collectors: [{name, records}], plots: {withRecords, done, withoutPlace, withoutPlaceExamples, inFile, toDo, notInFile}, layout, survey: {plotAreaHa, samplePoints, plotColumns}}`: what the import would make (`src/backupImport.ts`), nothing stored; `layout` is the plot layout the survey suggests (`collectearth:plotarea`, `collectearth:samplepoints`). 400 `backup_unreadable` (with `reason`) for a zip that is not a backup (a project file is told so), 413 `backup_too_large`, 400 `plot_file_unreadable` for a plot file not in latitude and longitude. Off in local mode |
| `POST` | `/v1/projects/from-backup` | session | `{backup \| upload, plotFile?, plotFileName?, layout?, collectors?, name?}` (an `upload` is deleted once the project is made) → 201 `{projectId, name, round, layout, plotFile, doneFile, records, plotFilesMade, collectors: [{name, username, account}], backup}`: a new project from a Collect Earth backup (`docs/plans/2026-11-11-backup-import.md`), the caller its coordinator. Its project file is made from the backup's survey and `layout` (`{shape: SQUARE\|CIRCLE, points, distance, boundary, pointSide}`, the survey's suggestion by default) and goes through the path of `PUT /cep` (`acceptCep`). The plots with a submitted record of the first round go in `<survey>_plots_done.csv` (`doneFile`), written from the records (their key, location and `collectearth:fromcsv` attributes); the others are the rows of `plotFile` without them, kept as written (`plotFile`, named `plotFileName`), or without it the plots of the records not submitted. The records are stored as `records:batch` stores them (`applyLww`, record events; received at their `modified` time), with the round the server added to the survey when it added one and the summary Collect Earth makes of each: under the account `collectors` names for a name typed in Collect Earth (one sharing a project with the caller; it is not made a member; 400 `unknown_account`, for any other account as for none), else the typed name, which must not be an account's (400 `name_is_account`), both checked before anything is made. 413 `storage_limit_reached` deletes the project too. The rules of `POST /v1/projects` apply. Logged as `project.imported` (`source: backup`). Off in local mode |
| `POST` | `/v1/projects/:pid/repeat/preview` | admin | `{projectFile?}` (a newer project file, base64) → `{plots, filePlots, earlierLabel, label, periods, questions: [{key, label, kind}], headerQuestions, report: {questionsLeftOut, unknownAnswers}}`: what a repeat survey of this project would bring (`docs/plans/2026-11-11-repeat-survey.md`): the plots with an earlier answer (`filePlots`: those of the plot files), the proposed labels (the year of most records, this year), the questions the form's header can show and the proposed ones (land use and land cover), what a newer survey no longer asks. Nothing stored. 409 `no_project_file`, 400 `cep_unreadable`. Off in local mode |
| `POST` | `/v1/projects/:pid/repeat` | admin (a person's session) | `{name, label, earlierLabel, members?, headerQuestions?, plots?, projectFile?}` → 201 `{projectId, name, status: 'draft', label, periods: [{label, plots, report}], headerQuestions, plots, filePlots}`: a new project, as a draft, that collects this one's plots again (all the plots of its plot files, or with `plots: 'collected'` only those collected in it; 409 `nothing_collected` when none was): a copy (`copyProject`, with its people when `members`), with the newer project file when given (`acceptCep`), and this project's answers kept apart as the period `earlierLabel` (`period_answers`, migration 037): one per plot, the coordinator's final record or the latest submitted first assessment, matched to the new survey by question. A project that repeats another brings its periods too. Labels are 1-40 characters, each period's its own (400). The rules of `POST /v1/projects` apply. Logged as `project.imported` (`source: repeat`) in the new project. Off in local mode |
| `GET` | `/v1/projects/:pid/periods` | member | → `{settings: {label, earlier: [{label, sourceProjectId, sourceName, plots, madeAt}] (`sourceProjectId` and `sourceName` empty but for coordinators), headerQuestions} \| null, periods: [{label, plots}], questions: [{key, label}], candidates}`: a repeat survey's periods and the questions its form's header shows (null settings: the project repeats none) |
| `PUT` | `/v1/projects/:pid/periods/header` | admin | `{headerQuestions}` → `{headerQuestions}`: the questions the form's header shows, the survey's plot questions only (none: the default ones). 404 for a project that repeats no survey |
| `GET` | `/v1/projects/:pid/periods/plots/:plot` | member | → `{periods: [{label, savedAt, answers, operator?}], labels, options, label, header}`: one plot's answers in the earlier periods, oldest first (for a collector or a project token: none for a plot given to other people only), with the survey's labels and answers' names, this period's label and the questions the form's header shows; the plot as the plot files name it or as Collect Earth does (`17,1`, with the round the server added); who collected them for coordinators and reviewers only. A repeat survey's served survey has `period_status` (same, changed, corrected), added by the server, which the form's header asks |
| `GET` | `/v1/projects/:pid/analysis/summary?row=&column=` | reviewer | → `{languages, questions, lists, row, column, cells: [{row, column, plots, area}], plots, hasAreas}`: the plots counted by the answers to one choice or yes/no question, or to two, on the server (each plot once, by its first assessment; a reviewer's count leaves out the reference plots). What a reviewer's Analysis page shows: `GET …/analysis` and `…/analysis/standalone` answer 403 to reviewers |
| `GET` | `/v1/projects/:pid/periods/change` | reviewer | `?question=&period=` → `{period, label, periods, question: {key, label}, questions, options, counts: {unchanged, changed, corrected, new, pending, mismatches}, matrix: [{from, to, plots}], corrections: [{from, to, plots}], rows: [{plot, earlier, now, status, outcome, mismatch}], areas, canEdit}`: one question (a single choice of the plot answered in the earlier period; the header's first by default) compared between an earlier period (the latest by default) and the records taken now. A plot said wrongly interpreted then is a correction, out of the matrix. `areas`: the area (or share, `areaKnown: false`) of each outcome, transition, correction and answer in both periods with its net change, each with `se`, `ci` (95%) and `uncertainty` (%), stratified by the project file's areas file, else over the saved total area (`?area=` tries one). 404 for a project that repeats no survey, 409 `no_question` |
| `GET` | `/v1/projects/:pid/periods/change.csv` | admin | The same comparison as a CSV (UTF-8 with BOM): plot, each period's code and name, `period_status`, the outcome, `to_look_at`. Logged as `export.downloaded` (`kind: change`) |
| `GET` | `/v1/projects/:pid/periods/change-areas.csv` | reviewer | The comparison's areas as a CSV: a row per outcome, transition, correction, answer's area in each period and net change, with plots, area, share, SE, 95% CI and uncertainty. Logged as `export.downloaded` (`kind: changeAreas`) |
| `GET` | `/v1/projects/:pid/periods/export.csv` | admin | Every period side by side as a CSV, one row per plot: each period's operator and date, `period_status`, each question answered in some period as `<label>.<key>` columns next to each other, then this period's other columns. `?coordinates=none` leaves out the places. Logged as `export.downloaded` (`kind: periods`). 404 for a project that repeats no survey |
| `DELETE` | `/v1/projects/:pid` | admin | `{confirmName}` (must equal the project name, else 400 `confirm_mismatch`) → 204: deletes the project and all its data — records, CEP, plot CSVs, assignments, invites, memberships, Phase-0 tokens — in one transaction. Cannot be undone |
| `GET`  | `/v1/projects/:pid/overview` | admin | `{name, cep: {bytes, updatedAt} \| null, members, csvFiles, plots, records: {total, submitted, byOperator: [{operator, total, submitted, lastModifiedOn}]}, storage: {usedBytes, limitBytes \| null}}` — deleted records excluded from the counts, times in epoch ms; `storage` = CEP + CSV bytes + stored record xml/summary bytes |
| `GET`  | `/v1/projects/:pid/progress?days=90&tz=Europe/Rome` | admin, reviewer | The Progress tab: `{timeZone, today, totals: {plots, assigned, notAssigned, submitted, started, notStarted}, daily: [{date, submitted, cumulative}], forecast, attention: [...] \| null, settings}` — totals per plot unit (first assessments only), `daily.submitted` = the plots submitted now whose first assessment was first submitted that day in `tz` (checked against the IANA list, else UTC; `timeZone` says which was used), so the bars and the cumulative line add up to `totals.submitted`, `days` 14-366; `attention` (the cards that name people) is null for a reviewer. Two of its cards come from the reference plots, from the quality figures at hand: `belowAccuracy` `{count, target, people}` (people whose accuracy is under the project's target, margin of error included) and `doubtfulReference` `{count}` (reference answers most collectors contradict); both lead to Quality › Early warning |
| `GET`/`PUT` | `/v1/projects/:pid/progress/settings` | admin | `{deadline: "YYYY-MM-DD" \| null, targetPlots: 1-10000000 \| null, quietDays: 1-365}` (defaults null, null, 3); a change is audited as `settings.changed` |
| `GET`  | `/v1/projects/:pid/people?tz=` | admin | The People tab: `{timeZone, today, quietDays, quality: {available, computedAt, stale}, people: [{userId, username, role, plots: {assigned, submitted, started, remaining, done}, checks: {assigned, submitted, remaining}, submittedLast7, medianPerDay, lastSyncAt, lastPlotsDownloadAt, lastSubmittedAt, agreement, status: {kind, days?, level?}}], invites, week: {days, mostActive, leastActive}}`; plots counted as `/progress` counts them (checks apart); `agreement` from the quality figures at hand only (null when none: never computed here); reviewers and collectors 403 |
| `GET`  | `/v1/projects/:pid/people/:userId?tz=` | admin | One person's page: `{person, calendar: [{date, plots, checks}], hours[24], files: [{csvFileId, filename, divided, plots, checks, list (≤1000), truncated}], speed: {submissions, sessions, gaps, medianGapMs, veryFast, buckets}, sync: {lastSyncAt, lastPlotsDownloadAt, lastCepDownloadAt, oldProjectFile, collectEarth, …}, quality: {available, asFirst, asChecker, sentBack}}`; 404 for someone not in the project |
| `GET`  | `/v1/projects/:pid/my-work?tz=` | any member with a session | The same page about the person asking ("My work"): nothing tells which plots are quality checks (copies are counted, listed and drawn as plots; no `checks`, no `kind`, no `asChecker`), agreement only over plots certainly theirs, no names of who decided, no `removal`; answered again from the last answer within 5 s |
| `GET`  | `/v1/projects/:pid/my-records` | any member with a session | `{ records, keys, modifiedOn }`: the person's own records (not deleted, with XML) the server has, how many, their keys and when each was saved; Collect Earth asks at each start and every ten minutes, and fetches the file below when it lacks one of them or has an older copy of one (another computer of the person's saved it later) |
| `GET`  | `/v1/projects/:pid/my-records.zip` | any member with a session | The person's own records as a Collect Earth backup (`idml.xml`, then each record's XML), `X-Records` their count; `?key=` (repeated, at most 200) only those records: Collect Earth adds those it has not to the computer (after joining, or when a coordinator gave them a typed name's plots), and replaces its older copy of one of the person's with a newer save, unless that plot has changes there not sent yet; 409 `no_project_file` |
| `GET`  | `/v1/projects/:pid/former-members` | coordinator | The names on the project's records of nobody in it, with their count: `typed` (a name typed in Collect Earth, no account's, or a member's username in other letters), `anonymized` (former-member-N), or neither (an account that left) |
| `POST` | `/v1/projects/:pid/former-members/give` | coordinator | `{ operator, username }`: a typed name's records, history, training records and decisions' "seen" go to a member; a plot the member has their own record of keeps both. `{ operator, username, moved, kept }`; 409 `not_a_typed_name` / `name_is_account`, 400 `not_a_member`; audited `records.given` (without the typed name) |
| `GET`  | `/v1/projects/:pid/invites` | admin | Open invites (not revoked, expired or used up) `{invites: [{id, role, maxUses, usedCount, expiresAt, createdAt, plots}]}` — the token is only shown at creation |
| `DELETE` | `/v1/projects/:pid/invites/:id` | admin | Revoke → 204 (404 if not an open invite of this project) |
| `POST` | `/v1/projects/:pid/offers` | admin | Add someone with an account `{who, role}`: `who` is a username, or the CONFIRMED email of an enabled account (src/routes/offers.ts). Not a member until they accept: 201 `{offer: {id, userId, username, role, offeredBy, createdAt}, mailed}` (`mailed`: the mail "you were added" goes to their confirmed address, src/offerMail.ts); 200 with the same offer, its role changed, when they were added already (no second mail); 404 `no_account`, 409 `several_accounts` (two accounts share the address: give the username), `already_member`, `too_many_offers` (500 waiting). Rate-limited (`offers`), audited `offer.created` |
| `GET`  | `/v1/projects/:pid/offers` | admin | The people added who have not answered `{offers: [...]}`, the oldest first |
| `DELETE` | `/v1/projects/:pid/offers/:id` | admin | Take one back → 204 (404 if not one of this project); audited `offer.cancelled` |
| `GET`  | `/v1/me/offers` | session | The projects the account was added to and has not answered `{offers: [{id, projectId, projectName, role, offeredBy, createdAt}]}`: the dashboard's projects page shows them, and Collect Earth asks at its start (ProjectOffersService) |
| `POST` | `/v1/me/offers/:id/accept` | session | → `{projectId, projectName, role}`: a member with the role it was added with (one already keeps theirs); the coordinators get the mail "someone joined"; audited `offer.accepted`. 404 for an offer answered already, taken back, or someone else's |
| `POST` | `/v1/me/offers/:id/decline` | session | → 204, forgotten; audited `offer.declined` |
| `GET`  | `/v1/projects/:pid/export.csv` | admin | One row per non-deleted `(recordKey, operator)`: `record_key, plot, round, assessment, final, answer, reference, operator, actively_saved, modified_on` (`answer` is `yes` on the one row to count for its plot, what the analysis counts: its correction, else the record a coordinator's decision took, else its first submitted assessment; `?records=answers` keeps those rows only, one per plot, which is what the dashboard downloads unless "Every assessment" is chosen; ISO 8601; `assessment` is `main`, `check` or `other`; without `round` in the key, round is 1 or 2 from who holds the plot as a quality-check copy; `final` is `yes`/`no` for the answer a coordinator's decision accepted, `recheck`, or empty) + the sorted union of summary keys; RFC 4180, UTF-8 BOM, `content-disposition: attachment`. Records of people left out of the results are not in it unless `?excluded=include`. `?lang=` the person's language: English (the default) `,` and `.`, any other `;` and a decimal `,` in the survey's integer, real and coordinate answers and the weights. `?labels=include`: a `<key>_label` column after each code answer, in `lang` when the survey has it, else its default language. With areas (`projectFactors`, as the analysis): `expansion_factor, plot_weight`, filled only on each plot's first submitted assessment. Which records (every format): `?since=` an ISO date or time, or `last` (this person's last data download; none: all), on `modifiedOn`; `?question=<plot summary key>&value=` an exact answer (a code: one of its codes). 400 on a bad date or a question not in the survey. Audited `export.downloaded {records, labels?, since?, sinceLast?, question?}` (never the value). One such file (this one or a map file) is made at a time on an instance: another waits its turn |
| `GET`  | `/v1/projects/:pid/export/choices` | admin | `{lastDownload, languages, questions: [{key, name, labels, list}], lists}`: this person's last data download (ms or null) and the survey's plot questions with their code lists, for the dashboard's "Records to download" |
| `GET`  | `/v1/projects/:pid/export.geojson`, `export.kml`, `export.shp.zip` | admin | The same rows and columns as map files: each record's plot as the survey's plot shape (square or circle, `plotShape.ts`) as a polygon, a point when the shape is unknown, no geometry when the plot has no place (or the survey is not in latitude/longitude). The shapefile zip: `plots.shp/.shx/.dbf/.prj` (WGS84), `plots.cpg` (UTF-8) and `fields.csv` (DBF field name → column; names cut to 10 characters, made unique; columns past 255 have no field). Audited `export.downloaded {records, format}` (people left out of the results too, unless `?excluded=include`) |
| `GET` / `PUT` | `/v1/admin/settings` | platform admin | `{signupOpen, projectCreation: "anyone" \| "platform-admins", maxProjectsPerUser, maxProjectStorageMb, termsUrl, contactEmail, serverName, aiEnabled, aiReportsPerDay, aiFollowUpsPerDay, aiMonthlyTokens, aiConfigured}` (`aiConfigured` read-only: the server has its AI settings; never the key; the AI limits are per project, 0 = none allowed) — limits are whole numbers, 0 = no limit; `termsUrl` http(s) only; text fields `null`/`""` clear them. PUT takes any subset, 400 `bad_request` on a bad value, returns the result |
| `GET`  | `/v1/admin/users` | platform admin | `?q=&filter=&sort=&desc=&page=&pageSize=` → `{users: [{userId, username, isPlatformAdmin, projects, coordinatedProjects, disabledAt, twoFactor, createdAt, lastActiveAt, email, emailConfirmed}], total, page, pages, pageSize, counts}`: searched by name or address, filtered (`all`, `admins`, `disabled`, `twoFactor`, `noTwoFactor`, `inactive` 90 days, `noEmail`), sorted (`name`, `created`, `lastActive`, `projects`), pages of up to 200; project **counts** only, no names (§4b) |
| `GET`  | `/v1/admin/users.csv` | platform admin | The same accounts (same query), every page, as CSV |
| `POST` | `/v1/admin/users` | platform admin | `{accounts: [{username, email?}], mail?, language?}` (up to 100, also with sign-up closed) → 201 `{results: [{username, status: created\|taken, userId?, mailed?, setPasswordUrl?, expiresAt?}]}`: each with a link to choose its password (7 days), mailed when the server sends mail and an address is given, else returned |
| `POST` | `/v1/admin/users/:uid/platform-admin` | platform admin | `{on}` → `{user}`: makes or removes a server administrator; 409 on one's own account or the last enabled administrator |
| `POST` | `/v1/admin/users/:uid/sign-out` | platform admin | Ends every session of the account, Collect Earth's included; 409 on one's own account |
| `DELETE` | `/v1/admin/users/:uid` | platform admin | `{confirm: username}` → as `DELETE /v1/me`: 400 when the name does not match, 409 on one's own account, the last administrator, or `sole_coordinator` `{projectIds}`; the projects only it was in are deleted, its plots kept |
| `GET` | `/v1/admin/projects` | platform admin | `?q=&filter=&sort=&desc=&page=&pageSize=` → `{projects: [{projectId, status, createdAt, lastActivityAt, storageBytes, people, coordinators, activeCoordinators, needsCoordinator}], total, page, pages, pageSize, counts}`: every project by id only (§4b), searched by id, filtered (`all`, `noCoordinator`: not archived and no coordinator active in 90 days, or a status), sorted (`lastActivity`, `created`, `storage`, `people`) |
| `POST` | `/v1/admin/projects/:pid/archive` | platform admin | `{archived}` → `{projectId, status}`: archives a project in any status, or restores an archived one as closed; written in the project's own log |
| `POST` | `/v1/admin/projects/:pid/coordinator` | platform admin | `{username}` → `{projectId, userId, username, wasMember}`: the account joins as coordinator, or a member becomes one; written in the project's own log; 404 `no_such_account`, 409 `account_disabled`, `already_coordinator` |
| `GET` | `/v1/admin/activity` | platform admin | `?actor=&kind=&page=&pageSize=` → `{entries: [{id, at, actor, action, target, projectId, details}], total, page, pages, pageSize, actors}`: the server activity log (migration 041), newest first; `kind` is `settings`, `account`, `project` or `mail` |
| `GET` | `/v1/admin/activity.csv` | platform admin | The same log (same filters) as CSV |
| `GET` | `/v1/admin/versions` | platform admin | `{days, latest, latestConfigured, accounts, outdatedAccounts, versions: [{version, kind, accounts, outdated}]}`: the Collect Earth each account used last in the last 30 days (`member_activity.client_agent`); the latest is `COLLECT_EARTH_LATEST_VERSION` or the newest in use |
| `GET` | `/v1/admin/mail` | platform admin | `{delivers, transport, from, server: {host, port, secure}, publicBaseUrl, digestJob, ownAddress, ownAddressConfirmed, stopped: [{userId, username, email, kind, failures, stoppedAt}]}`: never the mail server's user or password |
| `POST` | `/v1/admin/mail/test` | platform admin | `{language?}` → `{sent, to}`: a test email to the administrator's own address; 409 `mail_not_set_up`, `no_address`; 429 after 10 an hour; 502 `mail_refused` `{code, responseCode, command, senderLimit}` |
| `GET` | `/v1/admin/alerts` | platform admin | `?page=&pageSize=` → `{alerts: [{id, kind, at, count, projectId, seenAt, seenBy}], total, unseen, page, pages, pageSize, thresholds, webhook: {kind, host}}`: the owner alerts kept (migration 042), newest first |
| `POST` | `/v1/admin/alerts/seen` | platform admin | `{ids?}` → `{marked}`: those alerts, or every one not seen |
| `POST` | `/v1/admin/alerts/webhook-test` | platform admin | `{url?}` → `{sent}`: a test post to the address given or the one saved; 400 `webhook_not_allowed` (Slack or Teams incoming webhooks over https only), 502 `webhook_refused` `{status}` |
| `POST` | `/v1/admin/users/:uid/unlock` | platform admin | `{unlocked}`: lifts the lock failed sign-ins set |
| `POST` | `/v1/admin/messages/preview` | platform admin | `{audience: coordinators\|everyone, subject, text, language?}` → `{recipients, subject, text, delivers, nextAllowedAt}`: the mail as it will read and how many get it (enabled accounts with a confirmed address; coordinators: of a project) |
| `POST` | `/v1/admin/messages` | platform admin | The same with `recipients` (the count shown) → 200 `{recipients, sent, failed}` once sent (within the request), each in the person's language; 409 `recipients_changed` `{recipients}`, `no_recipients`, `mail_not_set_up`; 429 `message_too_soon` `{nextAllowedAt}` (one an hour, read from the activity log) |
| `POST` | `/v1/admin/users/:uid/password-reset` | platform admin | An account with a confirmed address (and mail set up): the link is mailed to it, 202 `{mailed: true}`, never shown to the administrator, 1 hour. Otherwise 201 `{resetUrl, expiresAt}` — single use, 7 days |
| `GET`  | `/v1/admin/ai-usage` | platform admin | This UTC month's AI use per project: `{month, from, until, projects: [{projectId, runs, reports, followUps, questions, failed, refused, inputTokens, outputTokens, tokens}], totals}` — project ids only, no names or content |

`GET /v1/me` also returns `isPlatformAdmin`, and `announcement: {text, until} | null`: the server owner's
banner (`announcement`, plain text up to 500 characters, and `announcementUntil`, epoch ms or null for
"until cleared", in `/v1/admin/settings`; kept as `server_settings` rows, no migration), null once it has
ended. The dashboard shows it at the top of every page; each person can dismiss it (remembered in the
browser, per message and end). A platform admin owns the server
(created by the first-run setup) but is **not** a member of any project and sees
no project data. Admin routes answer 401 without a session and 403 for a
non-platform-admin.

Username/password rules (3–64 characters of `A-Z a-z 0-9 . _ - @`; passwords at
least 8) apply to setup, signup, password change and reset. `/v1/auth/register`, which
the desktop client uses, applies the password rule (400 `weak_password`, with its reason)
but keeps accepting the usernames it always did. It checks the invitation before the
username, so a made-up invitation never tells whether a username is taken.

`login`, `register`, `signup`, `setup`, `reset` and the password checks of `PUT /v1/me/password` and `DELETE /v1/me` are rate limited per client IP
(`RATE_LIMIT_PER_MINUTE`, default 60; failed logins also 10 a minute per account and address, and 100 per 15 minutes per account from all addresses together) → 429 `rate_limited`. The server trusts
`x-forwarded-*` (it runs behind a proxy). Join and reset links use
`PUBLIC_BASE_URL`, else `RENDER_EXTERNAL_URL` (if the host sets it), else the request's
protocol (`x-forwarded-proto`) and `Host` (`X-Forwarded-Host` only with `TRUST_FORWARDED_HOST`; see DEPLOY.md).

**Limits.** `maxProjectStorageMb` refuses coordinator uploads (`PUT …/cep`, `PUT …/csv-files/:filename`)
that would take the project over the limit with 413 `storage_limit_reached` `{usedBytes, limitBytes}`
(a replaced CEP or same-name CSV is not counted twice). Collectors' `records:batch` uploads are
**never** refused because of it — losing field data is worse; the overview shows the space used
and the dashboard warns from 90 % and above 100 %.

The built dashboard (`web/dist`, built from [`web/`](web)) is served at `/`; any
other `GET` that accepts HTML and is not under `/v1/` or `/health` returns its
`index.html`, so `/join/<token>`, `/setup`, `/reset/<token>` load the app. Without
`web/dist` the server is API-only. Unknown routes answer JSON `{"error": "not_found"}`.

**Plot CSVs & assignments (Phase B)**

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `POST` | `/v1/projects/:pid/plot-design` | admin | Plot design: `{geojson: text} \| {shapefile: base64 zip}` (polygons in WGS84; holes and multipolygons) → `{features, fields, areaKm2, max}`; with `design` (`{method: 'random', count}` \| `{method: 'grid', spacingMeters, randomOffset}` \| `{method: 'stratified', field, allocation: 'equal'\|'proportional', count}`) and optional `seed` → also `{plots, tooMany, strata, seed}`; with `generate: true` → the plot file (text/csv, `x-plot-count`): key columns (id; the survey's own round key gets its first code), `YCoordinate, XCoordinate`, then the survey's extra plot-file columns in its order (Collect Earth reads them by position; elevation, slope, aspect 0, the others empty; without a project file just those three); when stratified, the stratum goes in the survey's own `stratum` column (any case), else in a `stratum` column after them all. Same seed, same plots. At most 50,000 plots. The dashboard then uploads it with `PUT …/csv-files/:filename`. 400 `bad_request` with `code` `bad_area` / `bad_design` / `too_many` / `several_keys` |
| `GET`  | `/v1/projects/:pid/survey/design` | admin | The survey designer's model of the project's survey, with `revision` (what a change names), `editable` (not in local mode), `peopleWithFile` (who has the project file already), `writtenBy` (`designer`: the survey served is one a designer save or restore wrote; `file`: a project file's, or the server's; null without a file) (`src/survey/design.ts`, types in `src/wire/survey.ts`; plan `docs/plans/2026-11-18-survey-designer.md`, stage 1): `{design, unreadable}`, `design` with the survey's languages, its pages (Collect's tabs, nested ones after their parent) and their questions and tables in the form's order, the plot file's values, the calculated values with their formulas, the hidden fields and the answer lists. Conditions come as rows (`{question, test, value}` joined by all or any) where they say exactly that, else as the expression written (`advanced`); rules as ranges or as written. `problems`: what Collect or Collect Earth would refuse in the survey (`src/survey/check.ts`: every expression as Collect's ExpressionValidator checks it, and Collect Earth's survey rules), each with its node, a `code` and its `values`, the expression, and `beyondCollect` when Collect's own check lets it through but the form fails on it. `{design: null, unreadable: false, problems: []}` without a project file; `unreadable: true` when its survey cannot be read |
| `GET`  | `/v1/projects/:pid/survey/older` | admin | The plots last saved with an earlier version of the survey (`src/survey/olderPlots.ts`): `{plots, byRevision}`. Collect Earth 2.0 says which survey a record was made with (`surveyRevision`, counted in `byRevision`); a record that does not say (an older Collect Earth, an import) counts when it answers a question the survey no longer has. Read apart from the design, as it reads every record's answers |
| `POST` | `/v1/projects/:pid/survey/design` | admin | The survey designer's changes of words (stage 2): `{revision, operations}`, each `{op: 'setText', target, part: 'label'\|'help'\|'message', language, text}` (`target`: the title, a page by name, a question or table by id, a list by name, an answer by list and code, a rule by question id and index; `""` takes a text away) or `{op: 'addLanguage', language}`; and the structure (stage 3): `addPage {label}`, `movePage {name, before?}`, `deletePage {name}` (an empty page), `addQuestion {type, label, name?, page?, table?, before?, list?, required?}` (`type`: choice, choices, yesNo, integer, decimal, text, memo, date), `moveQuestion {id, page?, before?}`, `deleteQuestion {id}` (neither moves nor deletes the keys, the fields Collect Earth fills in or the plot file's values; not one a condition or formula uses), `setRequired {id, required}`, `addList {name?, label, items}`, `deleteList {name}` (unused), `addItem {list, item, before?}`, `moveItem`, `deleteItem {list, code}` (not a code a condition, rule or formula names: the answers' `usedBy`); tables and sub-lists (stage 4c): `addTable {label, page, rows, name?, before?}` (one row per answer of the list `rows`, the answer as the row's key `<table>_row`; columns are added with `addQuestion {table}`), `deleteTable {id}` (with its columns, unless something outside uses them), `addQuestion {parent}` (a choice offering the answers under the answer given to `parent`, of the same place), `addItem {under}` (an answer under another; the list gets its levels); and the logic (stage 4), from rows the server writes Collect's expressions from (`src/survey/logic.ts`): `setShownWhen {id, when}` (a question or table; `when`: `{kind: 'all'|'any', parts: [{question, test, value}]}` or null for always), `setRequired {id, required}` (`required` true, false or such rows), `addRule {id, rule}`, `setRule {id, index, rule}`, `deleteRule {id, index}` (`rule`: `{flag: 'error'|'warning', message, when, kind}`, a `range` of a number with `min`/`max` `{bound: {number}|{question}, inclusive}`, a text's `length` `min`/`max`, a table column's `total` `{test: 'atLeast'|'atMost'|'exactly', total}`, or (stage 7) an `expression` `{text, whenText?}` the answer must make true). Stage 7, as expressions of Collect's language, each checked as Collect checks it: `setExpression {id, part: 'shownWhen'\|'required', text}` (null takes it away), `setFormulas {id, formulas: [{expression?\|value?, when?}]}` (a calculated value's, the first that holds giving the value; a value is one of the list's codes, a number, true or false). Each row is checked (the question exists and is reached from there, the test suits it, a code is of its list); a circle of show-whens is refused. Made through the lossless tree on the served project file's survey and on the uploaded file's when they differ; every other byte stays. 409 `stale` when the survey changed since `revision`, or another save came first (the project file is replaced only while it is the one read); a refusal a coordinator can meet has a `code` and its `values` (`SurveyRefusalCode`: gone, inUse, nameTaken, noLanguage, cycle, formula…, expression, lastAnswer, emptyList, pageName, subListLevel, tooMany) for the dashboard to word, `reason` saying it in English; an expression that cannot be read has its `reason`, `at` and `token` (`ExpressionSyntaxReason`); 400 `bad_request` for an operation that cannot be made, `survey_problems` (with `problems`) when the survey check finds a problem the survey did not have. Keeps the survey before as a version (the last 20, and the first); serves the project file with `web_form=generated`; audited as `survey.edited` `{changes}`. Answers the GET's answer. Off in local mode |
| `POST` | `/v1/projects/:pid/survey/design/impact` | admin | `{operations}` as the POST above, nothing written: `{plots, effects}`, what they do to the plots already collected, counted from the records' summaries (`src/survey/impact.ts`): `newQuestions {count}` (the plots have no answer to them), `questionDeleted {question, answered}`, `tableDeleted {table, answered}`, `itemDeleted {list, code, chosen}` (with a table's rows of that answer), `nowRequired {question, unanswered}` (the plot's questions, where a condition of required holds; flagged when opened again), `hiddenAnswers {question, answered}` (answers a new show-when would hide), `ruleFlags {question, flagged, checked, examples}` (a new or changed rule tried on the answers: the plots it would flag, of those where it applies, the first 20 by record key). The dashboard shows them, and asks to confirm a deletion, before saving. 400 `bad_request` for an operation that cannot be made. Off in local mode |
| `POST` | `/v1/projects/:pid/survey/help` | admin (a person's session) | The AI assistant's help with the survey's rules (stage 4b, `src/ai/surveyHelp.ts`, `src/routes/surveyHelp.ts`): `{task: 'describe', question, text, language, surveyLanguage}` (a rule from the coordinator's words), `{task: 'suggest', language, surveyLanguage}` (rules the survey lacks, at most 8), `{task: 'translate', text, from, to, language}` (a message into the survey's other languages), `{task: 'explain', question, which: 'shownWhen'\|'required'\|'rule'\|'formula', index?, language}` (an advanced condition, rule or formula of the survey in plain words). The model is sent the survey's structure only (questions, lists, conditions, rules), never a plot, an answer or a person; it answers a rule in the builder's structure, which the server checks as a coordinator's rule and tries on the plots collected (`flagged`, `checked`); a rule that fails is dropped (describe: `rule: null` with why). Nothing is saved. A run of kind `survey` (migration 049), counted against the project's AI limits as the analysis views are, not listed in the AI tab. 409 `ai_unavailable` / `ai_not_enabled`, 429 limits, 502 `ai_failed`. Off in local mode |
| `POST` | `/v1/projects/:pid/survey/new` | admin | A project without a project file starts from a survey (stage 5, `src/survey/templates.ts`): `{template: 'blank'\|'basic'\|'multipurpose'\|'ipcc', title, language, years?: {first, last}}`. Collect's templates (`templates/`), or a blank survey (the fields Collect Earth needs, the plot file's elevation, slope and aspect, one land use question); the title in every language, its own uri and folder name (`<title>_<project id>`), the language added when the template has not it, the `years` list of the multipurpose and IPCC templates (and the multipurpose base year). Made into a project file (`madeProjectFile`, Collect Earth's usual 5 x 5 square plot) and stored as an upload is (`acceptCep`); audited as `cep.replaced` `{template}`. Answers the survey design. 409 `has_project_file` when there is one. Off in local mode |
| `POST` | `/v1/projects/:pid/survey/check` | admin | `{id, kind: 'boolean'\|'value', text}`: an expression typed in the designer, checked as Collect checks it from the place of the question or table `id` (stage 7, the 3b checker): `{ok: true}` or `{ok: false, code, values, beyondCollect}` (the dashboard's words: `surveyCheck.<code>`). Nothing is written. Off in local mode |
| `GET`  | `/v1/projects/:pid/survey/revision` | member | `{revision}`: the served survey's revision (what a change names), null without a project file (stage 6). Collect Earth (2.0) compares it every ten minutes with the survey it opened and, when a coordinator changed it, offers to take it (`SurveyUpdateService`: the project downloaded and loaded again, then a restart) |
| `GET`  | `/v1/projects/:pid/survey/versions` | admin | `{versions}`: the surveys kept before each change, newest first (`id, createdAt, by, changes, restore`), the last 20 (migration 048, gzipped). A new upload of the project file, or the server adding the period's field, forgets them |
| `POST` | `/v1/projects/:pid/survey/versions/:vid/restore` | admin | `{revision}`: brings a kept version back into both project files; the survey of the moment is kept in its turn. 409 `stale`, 404 for another project's version. Audited as `survey.edited` `{restored: true}`. Off in local mode |
| `GET`  | `/v1/projects/:pid/areas` | reviewer | Strata and areas (what the plots' expansion factors come from, `src/areas.ts`): `{source: 'strata'\|'total'\|'areas_per_attribute.csv'\|'region_areas.csv'\|'uncertainty'\|null, settings, unreadable, columns, strata: [{values, area, plots, assessed, haPerPlot}], more, assessed, withArea, unknownColumns, noStratum, canEdit}`; `?columns=a,b`: the strata those columns would make, nothing saved. Works without a project file (the strata are then the plot files' columns) |
| `PUT`  | `/v1/projects/:pid/areas` | admin | `{settings: {mode: 'strata', columns, strata: [{values, area}]} \| {mode: 'total', area} \| null}` (null: back to the project file's areas file), or `{file}`: the text of an `areas_per_attribute.csv` (the columns, then `area`; a last `weight` column is ignored) → `{settings}`; 400 `invalid_areas`. The one place for the areas: saving also clears a total area typed before on the Uncertainty page or for a repeat survey's change areas (`source: 'uncertainty'`, read last by every figure until then) |
| `GET`  | `/v1/projects/:pid/areas/file` | reviewer | The strata as `areas_per_attribute.csv`; 404 `no_strata` without strata |
| `GET`  | `/v1/projects/:pid/exports/ipcc` | admin | Collect Earth's IPCC exports (`src/ipcc.ts`, not in the local mode): `{missing, plots, areas, countries, regions, region, subdivisions}`, `missing` naming what the survey lacks of the IPCC template |
| `GET`  | `/v1/projects/:pid/exports/ipcc/:file` | admin | `matrix`, `matrix-strata` (.xlsx), `plots`, `land-units` (CSV), `timeseries` (XML), as the desktop writes them, from the plots' answers (a plot's correction, else the record a coordinator's decision took, else its first assessment) and the expansion factors; 409 `survey_not_ipcc` / `no_plots`; audited `export.downloaded {kind: 'ipcc', file}` |
| `POST` | `/v1/projects/:pid/exports/ipcc/ghgi` | admin | `{country, region, management: {"<category>/<code>": type}}` → `GHGi_tool_data.xml` for the IPCC Inventory Software; 400 `invalid_choice` |
| `PUT`  | `/v1/projects/:pid/csv-files/:filename` | admin | Upload/replace a plot CSV (raw `text/csv`; each row the plot's id columns, then its WGS84 latitude and longitude in decimal degrees) → `{id,checksum,plotCount,distribution}`; 413 `storage_limit_reached` over the project's space limit. A divided file keeps the holdings of the plot ids still in it. A header with a `user` column (a member's username or e-mail, case ignored) divides the file by it (mode `manual`: each plot to its user, the members of a `reviewers` column, separated by `;` or `|`, get its check copy; the first row of a plot decides; a row naming anyone who is no member goes to no one) and both columns are taken out of the stored file; the answer then has `divided: true, assignment: {assigned, checks, notAssigned, unknown: [names] (≤ 100)}`. Not in the local mode |
| `GET`  | `/v1/projects/:pid/csv-files` | admin | List CSV files `{csvFiles: [{id, filename, checksum, plotCount, distribution, divided, dividedPeople}]}` (`dividedPeople` = people holding ≥ 1 plot, 0 for a whole file) |
| `GET`  | `/v1/projects/:pid/csv-files/:id/content` | member | Download CSV bytes; checksum of what is served in `x-checksum-sha256`. Whole file: operator only if assigned. Divided file: the caller's own file (header + their plots; 404 if they hold none) — an admin gets the full file unless `?mine=1`. While the survey has a round the server fills in, every file a person gets has it (round added: a `round` column after the id, `1` main, `2` on quality-check copies; own round with a reassessment code: that code on copies). `?v=<checksum>`: 409 `changed` when what would be served now has another checksum |
| `PUT`  | `/v1/projects/:pid/assignments` | admin | Replace the csv↔operator assignment set (pairs of divided files are ignored) |
| `GET`  | `/v1/projects/:pid/assignments` | admin | Full assignment matrix |
| `GET`  | `/v1/projects/:pid/my-assignment` | member | The caller's assigned CSVs + download URLs + checksums; also the divided files where they hold plots (`checksum`/`plotCount` of their own file, `downloadPath` `…/content?mine=1&v=<checksum>`); with a round column, whole files are listed the same way. A file that cannot be built is left out (logged). The training sets the caller takes part in are listed too (`filename` "Learning – …" or "Calibration – …", `training: {kind, attempt, freshSince, serverTime}`); `finishedTraining: {files, plots}` (absent when there is none): the files of the finished sets the caller took part in, and the plots of every training over (finished or deleted), whose records Collect Earth deletes (`TrainingPlotFiles`) |
| `GET`  | `/v1/projects/:pid/my-plots` | member | The person's plots in one plot file (`src/myPlots.ts`, docs/plans/2026-11-16-plots-from-the-server.md), whatever their role: `{version, plots, keyColumns, sources, leftOut, repeated, unreadable, downloadPath}`. Every plot they hold (whole files, their plots of divided files, plots sent back to check again; training sets apart), under the columns of the file with the most rows (another file's same columns in another order are put in that order; a file with other columns is `leftOut`), a plot (keys and round) once, rows whose coordinates Collect Earth cannot read left out. `version` changes with what they get and is worked out without building the file: Collect Earth asks every five minutes |
| `GET`  | `/v1/projects/:pid/my-plots.csv` | member | That file (`?v=` the version listed: 409 `changed` once it changed). `ETag` the version (`If-None-Match` → 304), `X-Checksum-Sha256`, `X-Plots`; `?plotFile=1` adds a last column `plot_file` with each row's plot file (`X-Plot-File-Column: 1` when it did) |
| `GET`  | `/v1/projects/:pid/cep/standalone` | member / admin | The project file for working alone: the served CEP with its plot files emptied and the plots put in the one its properties name (or `grid/plots.csv`). `?plots=mine` the person's plots; `?plots=all` (admin) every plot file's; `?userId=` (admin) that person's. 400 without one, 403 a collector asking for others, 409 `no_project_file` / `no_plots`. `X-Plots` |
| `GET`  | `/v1/projects/:pid/plots/columns` | admin | The columns of the project's plots (every plot file, one set: `src/projectPlots.ts`), as a file's `columns` answers |
| `GET`/`PUT` | `/v1/projects/:pid/plots/division` | admin | Who holds how many of the project's plots; a division over all of them (`even` or `column`, `dryRun`), as a file's `distribution`; 409 `not_one_set` while files break the rules (a plot in two files, other columns) |
| `POST` | `/v1/projects/:pid/plots/move-unfinished` | admin | `{fromUserId, toUserId, count?}` over every plot file |
| `POST` | `/v1/projects/:pid/plots/take` | admin | `{count, column?, value?}`: the coordinator takes plots nobody holds and nobody submitted → `{taken, free, …summary}` |

**Dividing a plot file between people** (see `docs/plans/2026-10-29-dividing-plots.md`)

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET`  | `/v1/projects/:pid/csv-files/:id/columns` | admin | `{plotCount, hasHeader, separator, columns: [{index, name, distinctCount, values: [{value, count}] \| null}]}` — `values` (by value, `""` last) only up to 200 distinct values, never for the id column |
| `GET`  | `/v1/projects/:pid/csv-files/:id/distribution` | admin | `{distribution \| null, plotCount, unassigned, people: [{userId, username, plots, overlap, submitted}]}` (`plots` includes the `overlap` copies) |
| `PUT`  | `/v1/projects/:pid/csv-files/:id/distribution` | admin | `{mode: 'whole'}` \| `{mode: 'even', people, percents?, order: 'file'\|'mixed', overlapPercent?, seed?}` (`percents`: one per person, 0-100, adding up to more than 0 and at most 100: each person's share of the plots, rounded by largest remainder, ties to the earlier person; under 100 the rest of the plots is given to nobody until the file is divided again; without it equal shares) \| `{mode: 'column', column, groups: [{value, people}], order, overlapPercent?, seed?}`, optional `dryRun: true` → the GET shape (the `seed` used is in `distribution`); 400 `bad_request` `{reason}` |
| `POST` | `/v1/projects/:pid/csv-files/:id/move-unfinished` | admin | `{fromUserId, toUserId, count?, plots?}`: all of `from`'s plots still to assess, or `count` of them (1-20000, the last of their list; the People tab's "Move plots…"), or only the plot ids in `plots` (1-20000; the Map's "Select plots") → the GET shape + `moved`, `notMoved`, `droppedChecks`; plots `from` has done stay (a main plot when they did its main assessment, a copy when they did its check); a copy `to` holds becomes their main plot unless `to` already checked it (then it stays, `notMoved`); `from`'s copies of `to`'s main plots go (`droppedChecks`); a whole file is divided first (mode `manual`) |
| `POST` | `/v1/projects/:pid/csv-files/:id/rebalance` | admin | `{people: [{userId, weight}], dryRun?}` (at least two members, once each, weights 0-1000, one above 0; the dashboard's "Share again what is left" sends equal weights, the percentages, or each person's pace): the plots still to assess of these people shared again in proportion to their weights, rounded by largest remainder, moved as `move-unfinished` moves them; what is submitted and the reference plots stay; a weight of 0 gives all of that person's away → the GET shape + `{left, target, moves: [{from, to, count}], saved, moved, notMoved}` (`left` and `target`: each person's plots to assess before and after); `dryRun: true` answers the plan with `saved: false` and saves nothing. 409 `whole_file` for a file given whole. Audited as `plots.rebalanced` `{csvFileId, people, moved}` |
| `GET` | `/v1/projects/:pid/sampling` | admin | the automatic checks (Task 13): `{rule, active, intervalMinutes, due, nextAutomaticAt, lastDraw, pending, files, wholeFiles, checkers, members, noCheckers}` |
| `PUT` | `/v1/projects/:pid/sampling` | admin | `{checkers: [userId] \| null, firstN: 1-1000 \| null, percent: 1-100 \| null, files?: {<divided file id>: {use: 'project' \| 'off' \| 'own', ...}}}` → the GET shape; the seed is kept; audited `settings.changed` `{setting: 'sampling'}`; draws nothing by itself |
| `POST` | `/v1/projects/:pid/sampling/draw` | admin | "Draw now" → `{draw, view}`; 409 `no_rule` when no rule is on; audited `sampling.drawn` with its counts |
| `GET` | `/v1/projects/:pid/reference` | reviewer | reference plots (Task 14): `{coordinator, count, figures: {plots, assessed, checks, target, questions, setAside, among, doubtfulTotal, computedAt, stale}}`; coordinators also `{max, plots, files, wholeFiles, assessors, collectors, people}` and `figures.people`, `figures.byPlot`, `figures.doubtful`, `figures.options`. Every share comes judged against the project's accuracy target (`figures.target`, percent; `src/accuracy.ts`): `low` and `high` are its 95% margin of error (Wilson interval, 0..1) and `verdict` is `below` (at least 5 compared and the whole margin under the target), `watch` (under the target, the margin reaches it), `ok` or `early` (on target with fewer than 5 compared); it is given from the first answer, where `rate` stays null under 20 plots. A follow-up question (shown only for some answers: a `relevant` or `requiredIf` expression) is compared only where both the reference and the check answered it, so a wrong land use is not counted again on the questions it shows or hides. `questions[]` per question, with `reading` (for one under the target or to watch, where its wrong answers come from: `few` people's, named in `who` for coordinators; `shared`, the collectors agreeing with each other and not the reference; `unclear`, the collectors disagreeing with each other too; `number`, a number compared within its margin) and `who`. `setAside`: the questions under the target for certain (`below`) whose reading is `shared`, `unclear` or `number`, put down to the question and not to anyone: left out of each person's `answers`, `verdict` and `trend` and of each plot's `agreeing`. `people[]` (coordinators) per person: `plots` (plots matching in every answer), `answers` (their answers, judged, those set aside left out), `questions[]` judged (all of them, each with its own `recent`/`earlier`), `verdict` (the most worrying of their questions' not set aside), `recent`/`earlier` (their latest 10 checks and the ones before) and `trend` (`better`/`worse` only for a change of 10 points or more that a two-proportion test at 95% supports, else `same`; null under 10 answers a side). `among[]`: the collectors with each other on each choice question, whatever the reference says: `{key, label, plots, compared, agreeing, kappa}` (pairs of collectors on the same plot giving the same answer, and Fleiss' kappa). `doubtful[]` (coordinators; reviewers get `doubtfulTotal`): reference answers that more than two thirds of at least 3 collectors contradict with one same answer, `{plot, assessor, key, label, reference, majority, count, of}`, the most contradicted first, at most 100, with `options` (the answer options of those questions). `byPlot[]`: `{plot, assessor, assessed, checks, agreeing}` (`agreeing`: the checks matching the reference on every question but those in `doubtful` on the plot and those in `setAside`). The verdicts are worked out when the answer is served, so a new target applies at once. The dashboard's Quality › Early warning reads this answer and the Progress cards in five steps (`web/src/warningsView.ts`) |
| `POST` | `/v1/projects/:pid/reference/plots` | admin | `{csvFileId, assessorUserId, plots: [id]}` or `{…, random: 1-500}` → `{result, …view}`: the assessor (a coordinator or reviewer) holds them as main, every collector a copy; 400 `bad_request` with `code` (`whole_file`, `unknown_plots`, `not_a_plot`, `in_other_file`, `assessed_by_others`, `too_many`, `bad_assessor`, `none_free`); audited `reference.changed` |
| `POST` | `/v1/projects/:pid/reference/remove` | admin | `{plots: [{csvFileId, plot}]}` or `{all: true}` → `{result, …view}`; copies whose holder has no record of the plot go; audited `reference.changed` |
| `PUT` / `DELETE` | `/v1/projects/:pid/reference/answers` | admin | Reference answers from a file (migration 033): a CSV (`text/csv`: the plot id in the first key columns, then one column per question, named by its summary key, its name without `collect_<type>_` or its label, case ignored) or a JSON array (`plot`/`plot_id`/`id` + questions) → `{plots, columns: [{column, key}], unmatchedColumns, unmatchedValues: [{column, value, count}] (≤ 50), unknownPlots (≤ 50), unknownPlotCount}`; choice answers by code or label, numbers as numbers; rows of plots in no plot file left out; replaces the previous set; 400 when nothing can be kept, 409 `no_survey` without a project file; DELETE → 204. `GET /reference` then has `external: {count, uploadedAt}` and `figures.external: {plots, assessed, checks, questions, people: [{username, answers, plots, questions}], byPlot: [{plot, records, compared, agreeing}]}` (each person's latest submitted record of each plot compared, as the agreement figures compare; reviewers get the questions only); audited `reference.changed` with `external` |

**Training the team** (see `docs/plans/2026-11-04-calibration-and-learning-plots.md` and `docs/plans/2026-11-17-training-the-team.md`)

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `PUT` | `/v1/projects/:pid/training-sets/:filename` | admin | A training set from a plot file of its own (`text/csv`), `?kind=calibration\|learning&passMark=&everyone=true`; `everyone` (on by default on the dashboard): every collector and reviewer of the project, those who join later included, never the coordinators. Plots of a deleted set may be used again |
| `POST` | `/v1/projects/:pid/training-sets/from-plot-file` | admin | `{csvFileId, count, name?, kind?, passMark?, everyone?}` (`count` 1 to the limit of a set's plots; `kind` calibration by default) → 201 the set: `count` plots of a plot file of the project, evenly spaced, copied with new ids (`T-<id>` for a text id, `-<id>` for a number), so the project's own plots stay to do; plots whose copy another set has (running or finished) are left out, so a second day from the same file has other plots. 409 `negative_ids` (the file's ids are negative numbers already), `no_plots_left`, `no_project_file`; the plot-clash and storage rules of a set from a file |
| `PUT` | `/v1/projects/:pid/training/:setId/members` | admin | `{everyone: true}` or `{userIds}` (members of the project; 400 `not_member`) → `{ok: true}`; 409 `training_finished` |
| `POST` | `/v1/projects/:pid/training/:setId/finish` | admin | Finishes a training → `{set, recordsDeleted}` (`TrainingFinishAnswer`): open attempts closed with their scores, the scores, figures and golden answers kept as they are (the set's view, Scores and Calibration read-only), every answer of its plots deleted; a record of them sent later answers `stale` and is discarded; Collect Earth is told by `my-assignment`. 409 `training_finished` for a set finished already (and for every change to one but its name). Audited `training.changed` `{change: 'finished'}` |
| `DELETE` | `/v1/projects/:pid/training/:setId` | admin | Deletes the set, its golden answers, attempts and records; its plots are retired (`training_retired_plots`): a record of them sent later is discarded |

**Quality, reports and the AI assistant** (see `docs/plans/2026-10-29-reassessment-round.md`)

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET`  | `/v1/projects/:pid/quality` | admin | The quality figures: `plotsChecked`, `plotsDiffering`, agreement by `questions`, `confusions`, `people`, `weeks`, `differences` (≤ 500), `problems` (≤ 500, `problemsTotal`), plus `decisions`, `notes`, `settings: {margins}`, `options` (answer labels), `computedAt`, `stale`. Counts are checks; rates are null below 20 checks. 503 `busy` (`Retry-After: 10`) while the figures are worked out for other projects; 500 `quality_failed` |
| `PUT`  | `/v1/projects/:pid/quality/settings` | admin | `{margins?: {questionKey: percent 0–100}, fastSeconds?: 1–120, accuracyTarget?: 50–100}`: number margins (replaces the set), the "very fast" flag's threshold and the accuracy target of the reference plots (whole percent, 80 when not set); what is left out stays. `GET` answers all three |
| `GET`  | `/v1/projects/:pid/quality/flags?person=&kind=` | reviewer | Plots worth a look (Task 5): `{fastSeconds, plots, counts, people, total, flags: [{kind, plot, operator, at, details}], requiredQuestions, computedAt, stale}`; kinds `very_fast`, `same_as_before`, `required_empty`, `edited_after_decision`, `two_main`, `no_plot` |
| `PUT` / `DELETE` | `/v1/projects/:pid/quality/decisions/:plot` | reviewer | `{decision: 'first' \| 'check' \| 'recheck' \| 'correct', comment?}`: which answer is right for a plot (the export's `final`); DELETE undoes it. A plot the asker answered (or holds a copy of) is decided all the same, with `byAssessor` on the decision and `own: true` in the audit entry (once a 409 `own_plot`) |
| `GET`  | `/v1/projects/:pid/quality/review-list?state=&person=&kind=&q=&sort=&dir=&offset=&limit=` | reviewer | The review queue as a list (docs/plans/2026-11-20-review-at-scale.md): `{lines: [{plot, section, kinds, people, checks, decision, own?}], total, offset, people, computedAt, stale}`. `state` `waiting` (the queue, default), `decided` or `all`; `q` part of the plot id; `sort` `queue`, `plot`, `person` or `kind`, `dir=desc`; `limit` 1–200 (100). The queue's rules: reference plots hidden, `person` coordinators only (403); the asker's own plots in it, `own: true` (a warning) |
| `POST` | `/v1/projects/:pid/quality/decisions:apply?dryRun=1` | reviewer | `{plots: [ids] (1–2000) \| filter: {state?, person?, kind?, q?}, decision, comment?}`: one decision for the plots picked in the list or all the filters show (at most 2000), replacing a decision they had; plots not in the asker's list (`not_in_list`, `reference_plot` for coordinators) or without a check for `check` (`no_check`) are skipped and named; the asker's own plots are decided and named (`own`, `ownCount`: a warning). `{decision, count, plots, skipped, skippedCount, dryRun, batch, own, ownCount}`; one audit entry `decision.applied` |
| `GET`  | `/v1/projects/:pid/quality/corrections` | admin | The plots decided `correct` ("Correct it in Collect Earth", migration 052): `{lines: [{plot, assignedTo: {userId, username} \| null, assignedAt, correctedBy, correctedAt, own}], counts: {unassigned, assigned, corrected}, people: [{userId, username, role}]}`; `own`: assigned to someone who answered it (a warning) |
| `POST` | `/v1/projects/:pid/quality/corrections:assign?dryRun=1` | admin | `{plots: [ids] (1–2000), people: [userIds]}`: assigns the plots decided `correct` (the others skipped), shared evenly; `people: []` assigns them to nobody; a correction made is kept. `{people: [{userId, username, plots, own}], own: [{plot, username}], ownCount, count, skipped, skippedCount, dryRun}`; audited `corrections.assigned`. `decisions:apply` with `decision: 'correct'` takes `assign: [userIds]` too (coordinators) |
| `GET`  | `/v1/projects/:pid/my-corrections` | member (signed in) | Collect Earth: the person's plots to correct, `{version, plots: [{plot, comment, decidedBy, decidedAt, own, correctedAt, answers: [{operator, recordKey, assessment, submitted, modifiedOn, xml, summary}], differences: [{key, question, values: [{operator, value, label}]}]}], keyColumns, downloadPath}`; the first assessment first (the form starts from it). 403 for a project token |
| `GET`  | `/v1/projects/:pid/my-corrections.csv?v=` | member (signed in) | Those plots as one plot file (their rows from the project's plot files, the round column of a first assessment, the reviewer's comment in the note column); 409 when `v` is not the current version |
| `PUT`  | `/v1/projects/:pid/corrections/:plot` | member (signed in) | `{recordKey, xml (≤ 2 MB), summary: {key: text}, baseOperator?}`: the plot's correction, only by whom it is assigned to (409 `not_assigned`) and while it is decided `correct` (409 `not_to_correct`). Kept apart from the records: in no figure, no progress, no one's plots; in `export.csv` a row of its own (operator the corrector, `assessment` `correction`, `final` `yes`, the plot's records `no`; a plot not corrected yet: `correct`). Audited `correction.saved` |
| `GET` / `POST` | `/v1/projects/:pid/quality/notes` | admin | Guidance notes `{questionKey, firstValue?, checkValue?, text (≤ 2000)}` |
| `PUT` / `DELETE` | `/v1/projects/:pid/quality/notes/:id` | admin | Edit or delete a note |
| `POST` | `/v1/projects/:pid/quality/places` | admin | `{plots: [ids]}` (1–200) → `{places: [{plot, lat, lon}]}` from the plot files (WGS84 latitude/longitude; a project stored before that was required, with another system, gets `{places: [], unsupportedSrs}`) |
| `GET`  | `/v1/projects/:pid/plots/search?q=` | reviewer | plot search: `{plots: [{plot, name, files: [{id, filename}]}] (≤ 20, ids starting with q, unit or the id the collector sees, case ignored, shortest first), more}`; from the plot files' ids (an index kept per version of the files), never the records; collectors 403 |
| `GET`  | `/v1/projects/:pid/plots/:plot` | reviewer | one plot: `{plot, name, files: [{id, filename, divided, main, copies}], records: [{operator, recordKey, round, assessment, submitted, deleted, modifiedOn, receivedAt, answers}], questions, labels, options, decision, ownPlot, flags, differences, figures, place, outline, unsupportedSrs?}`; only that plot's records are read; flags and differences from the quality figures at hand (`QualityService.peek`, never awaited; null without); reviewers get the files without people (no `main`/`copies`), no deleted records and no `receivedAt`; 404 for a plot in no plot file; collectors 403 |
| `GET`  | `/v1/projects/:pid/map/plots?file=&person=&offset=&size=&version=` | reviewer | map of progress: the plots with a latitude and longitude as `points` `[lat, lon, status, holder]` with their `plots` ids and `names` (the id the collector sees; null when it is the id), at most 20,000 a page (`offset`, `next`). The first page (no `version`) builds the map and gives its `version`; the next pages send it and are slices of that build (kept 2 min, 8 builds), 409 `map_changed` when the server no longer has it. Also `statuses` (`notStarted, started, submitted, accepted, recheck, differs, resubmitted`; 2-6 together are Progress's submitted), `counts` per status (plots off the map included), `notOnMap`, `files [{id, filename, plots, onMap}]`, `figures`, `asOf`, `unsupportedSrs?`; coordinators also get `people` (the person filter: plots they hold or assessed first) and `holders` (groups of names `holder` indexes), and for a selection on the map `file` (each point's plot file as an index in `files`, -1 when several list it), `reference` (the page's reference plots by their index in the map) and each file's `divided`; reviewers none of these (`person` is 403 for them); disagreements and plots submitted again after "both need another look" only from the quality figures at hand (peek, never awaited); collectors 403. Not `/plots/geo`: that is the page of a plot named "geo" |
| `GET`  | `/v1/projects/:pid/my-quality` | member with a session | The caller's own figures as first assessor and up to 3 mix-ups with the matching notes; no other person's name |
| `GET`  | `/v1/projects/:pid/quality/team-report` | admin | Agreement by question, the 10 most mixed-up answers with example plots, the notes; no names |
| `GET` / `PUT` | `/v1/projects/:pid/ai` | admin (PUT: with a session) | `{enabled, available}`; PUT `{enabled}` (409 `ai_unavailable` to switch on when the server does not allow it; switching off always works) |
| `POST` | `/v1/projects/:pid/ai/runs` | admin with a session | `{kind: 'report'}`, `{kind: 'follow_up', parentRunId, findingIndex, action: 'explain' \| 'draft_note' \| 'recheck'}` or `{kind: 'question', parentRunId, question (≤ 300)}`, optional `language` → 202 `{runId}`. 409 `busy` / `ai_unavailable` / `ai_not_enabled`; 429 `ai_daily_limit` / `ai_monthly_limit` with `resetsAt` (null when the limit is 0) |
| `GET`  | `/v1/projects/:pid/ai/runs` | admin with a session | The runs, newest first (`?limit=` 1–200), without results |
| `GET`  | `/v1/projects/:pid/ai/runs/:id` | admin with a session | One run: status, progress (tool names), the result with real names, the error code or the refusal |

The record batch body is **gzip-compressed** (the Java `CloudApiClient` sends
`Content-Encoding: gzip`); the server gunzips it in a `preParsing` hook.

Passwords are hashed with **scrypt** (`node:crypto`, no native deps) so the
scaffold builds everywhere; production should swap `src/password.ts` for argon2id
(only that module changes — the stored-string shape is private to it).

### Record envelope

Mirrors `CloudRecordSerializer.RecordEnvelope` on the client:

```jsonc
{
  "recordKey": "123,456",     // comma-joined key attributes
  "surveyUri": "http://…",
  "operator": "maria",
  "modifiedOn": 1720000000000, // epoch ms (or null)
  "activelySaved": true,
  "step": 1,
  "xml": "<record>…</record>", // null for tombstones
  "summary": { "id": "123", "…": "…" },
  "deleted": false,            // true = tombstone (soft delete)
  "payloadVersion": 1,
  "activeSeconds": 240,        // optional: active time on the plot
  "surveyRevision": "3f2a…"    // optional (Collect Earth 2.0): the revision of the survey the record was made with
}
```

### Conflict resolution

Last-write-wins per `(projectId, recordKey, operator)`. Keying by operator means
two operators on the same plot never clobber each other. An incoming envelope
older than the stored row is reported `stale` (the client still marks it synced);
newer or equal overwrites. Deletions are **soft** (`deleted=true` + `deletedOn`);
a later re-upload resurrects the record.

## Tenancy & isolation

The project is the tenant boundary. See §4b of the platform plan. Enforcement:

1. **Membership middleware** (`plugins/projectAuth.ts`): every `/v1/projects/:pid/*`
   route resolves the bearer token to a membership and 404s if it is not for
   `:pid` — a non-member cannot even confirm the project exists.
2. **Postgres Row-Level Security** (`migrations/001_init.sql`): a second fence —
   each project-scoped query runs with `app.current_project` set, so even a query
   that forgot its `project_id` filter cannot cross tenants. It binds the server only
   when it runs as its own role, not the tables' owner (`MIGRATION_DATABASE_URL` for
   the owner, as `deploy.sh` sets up; DEPLOY.md, "Row-Level Security and the database
   role").
3. **Isolation test gate** (`test/isolation.test.ts`): logs in as project A and
   asserts 404 against project B for every endpoint. New endpoints add a case here.

## Layout

```
src/
  config.ts            env → Config
  server.ts            buildServer(store) — Fastify app, gunzip hook (inject-testable)
  index.ts             process entrypoint (picks store, listens, graceful shutdown)
  local.ts             LOCAL_MODE: the one account and project, the routes off, the sign-in links
  localBuild/          the local bundle's stand-ins for the cloud-only modules (scripts/build-local.mjs)
  auth.ts              token generate / sha256 hash / bearer parsing
  lww.ts               last-write-wins decision
  types.ts             wire + row types
  accountRules.ts      username/password rules, setup code, public base URL
  rateLimit.ts         in-memory per-IP limiter for the auth endpoints
  export.ts            records -> CSV
  plots.ts             plot file parser (as Collect Earth reads it) + one person's own file
  division.ts          dividing a file's plots between people, move-unfinished, rebalance
  limits.ts            per-project storage limit checks (projects-per-account is in routes/projects.ts)
  plugins/projectAuth  membership / session / platform-admin preHandlers (401 / 404 / 403)
  routes/projects.ts   provision, ping, survey upload, rename, overview, export
  routes/platform.ts   my projects, invites, CEP, members
  routes/admin.ts      server info, setup, signup, reset, /v1/admin/*
  routes/auth.ts       register, login, logout, /me, password change
  routes/assignments.ts plot CSVs and assignments
  routes/division.ts   columns, distribution, move-unfinished, rebalance
  routes/plotLayout.ts the project file's plot layout and imagery windows (plotLayout.ts, imagery.ts: their keys, rules and the rewrite of project_definition.properties)
  routes/records.ts    records:batch intake
  routes/quality.ts    quality figures, settings, decisions, notes, reports, overlap (plot places in plotPlaces.ts)
  routes/plotsGeo.ts   the map of progress (plotsGeo.ts: statuses and pages)
  routes/ai.ts         the AI switch and runs
  cep.ts               reading a CEP and adding the hidden round key
  rounds.ts            each record's plot and round
  surveyOutline.ts     the survey's questions, answer options and help texts
  quality.ts           agreement figures (qualityService.ts, qualityWorker.ts: cache and worker thread)
  qualityReports.ts    the personal and team reports
  ai/                  the AI assistant: client (Gemini on Vertex AI), tools, runs, limits, development fake
  store/               Store interface + InMemoryStore + PostgresStore + migrate
migrations/*.sql       schema + RLS (004: platform admin, settings, resets, invite revocation; 005: terms_accepted_at; 006: plot_assignments, csv_files.distribution; 007: rounds; 008: quality decisions and notes; 009: quality version counter; 010: retired usernames; 011: AI runs)
test/                  isolation, sync, accounts, dashboard (in-memory store)
web/                   the React dashboard (own package.json; built into web/dist)
```

## Third-party software in the dashboard

The dashboard bundles (no CDN) [Leaflet](https://leafletjs.com) 1.9.4 (BSD-2-Clause,
© 2010-2023 Volodymyr Agafonkin, © 2010-2011 CloudMade) and
[Leaflet.markercluster](https://github.com/Leaflet/Leaflet.markercluster) 1.5.3 (MIT,
© 2012 David Leaver) for the map of progress, loaded only on the Map tab. Their licence
texts are in `web/public/third-party-licenses.txt`, which the build copies into `web/dist`
(served at `/third-party-licenses.txt`); update it with the versions in `web/package.json`.
The base map is OpenStreetMap's tiles (© OpenStreetMap contributors, ODbL), with the
attribution shown on the map; see DEPLOY.md, "The map's base map".

## Not yet implemented, and known limitations

Not built: argon2id for passwords (scrypt is used, `src/password.ts`), GCS for
artifacts, undoing a bulk decision run, bounce handling for the weekly emails.

Known limitations (details in DEPLOY.md, "Known limitations"):
- **Desktop, plot settings** (Collect Earth's Settings › Project): the preview table of
  the plot file shows the `round` column, so a collector who opens it can tell the drawn
  checks apart.
- **Desktop, form:** a plot sent back a second time shows the comment the record was
  saved with at the top of the form, not the new one (the balloon shows the new one).
- **A comment that looks like a shape** (WKT or GeoJSON) becomes the plot's shape in
  polygon projects.
- **Per-instance limits** (rate limits, confirmation mails an hour, the reset mails of
  "Forgot your password?", one backup at a time and the used backup links, the server panel's counts, one weekly email run at a
  time) count on each Cloud Run instance on its own.
- **The map's pages**: an instance whose quality figures differ and that cannot work
  out the same ones answers 409 `map_changed` (the dashboard reads the map again from the start a few
  times before it says the map changed).
- **Reference plots can be guessed from gaps:** a reviewer never sees a reference plot
  on the map, in plot search or in the plot places, but where plot ids run in sequence,
  the ids missing from what they see are the reference plots. Only plot ids that do not
  show an order would close this.
- **Blind checks need the Collect Earth release after 1.23.19.**
- **Two changes to the project file at the same moment:** saving the plot layout or the
  imagery windows rewrites the whole project file from the copy read at the start of the
  request, with no check that it is still the one stored. A save that crosses another one,
  or a new version of the project file uploaded in the same second, can undo it.

The decisions still open for the owner are listed in
`docs/plans/2026-11-01-dashboard-improvements.md`, section "Owner decisions pending".
