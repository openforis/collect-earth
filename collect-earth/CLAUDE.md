# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Collect Earth is a desktop application for augmented visual interpretation that works with Google Earth Web and other imagery sources to enable data collection through satellite imagery. It's a Maven multi-module Java project: an embedded Jetty web server that serves the user interface as web pages that Collect Earth opens in the browser it drives, Google Earth Web among them.

**Compatibility.** Keep everything compatible with earlier versions of Collect Earth: their project files (.cep), databases, backups, settings files and the cloud API the desktop uses. From 2.0 on, Google Earth Desktop (Google Earth Pro) is not supported: code that only serves it is not needed (its KMZ, balloons inside it, network links), but what earlier project files carry for it (a KML template, `earthFiles/`, a balloon) must still load without error.

**Key Technologies**: Java 17, Spring 5.3.39, Jetty 10.0.26, GeoTools 24.7, Collect Framework 4.0.111

## Build Commands

### Basic Build and Run
```bash
# Full clean build
mvn clean install

# Build without running tests
mvn clean install -DskipTests

# Run the application (from collect-earth-app module)
cd collect-earth-app
java -jar target/CollectEarth.jar

# Generate Javadoc
mvn javadoc:javadoc
```

### Fast developer builds (Windows)
The full `mvn clean install` rebuilds all four modules, runs every test and reinstalls the web UI's
packages. For day-to-day work the scripts at the root of this folder do only what changed:

| Script | What it does |
|--------|--------------|
| `dev-build` | builds collect-earth-app and the modules it needs (core, sampler): no clean, no tests, no javadoc, the web UI's installed packages reused |
| `dev-build java` | the same without the web UI (`-Dskip.npm`), for Java-only changes |
| `dev-build clean` | cleans first: after deleting or renaming source files, or switching branch |
| `dev-run` | starts the built jar from `collect-earth-app` (where it must run); on JDK 19+ it keeps a class-data sharing archive (`target/CollectEarth.jsa`) that makes later starts load classes faster |
| `dev-dashboard` | builds the local dashboard from `../collect-earth-cloud` with the web UI's Node and puts it in `collect-earth-app/target/dashboard`, which the development builds never fill; run it once, again after the cloud's code changes or a `dev-build clean`, then restart Collect Earth |
| `dev-web [port]` | live editing of the plots map and web form: Vite at http://localhost:5180/map.html (or the port given), talking to the running Collect Earth, reloading on save, with no Maven build and no restart |

They need a JDK (`setx CE_JDK C:\path\to\jdk`, else `JAVA_HOME`). Close Collect Earth before
`dev-build`: Windows locks its jar and libraries while it runs. Local builds install the web UI's
packages with `npm install --prefer-offline`; releases, installers (`-P release`, `-P assembly`) and
CI (`CI` set) keep `npm ci`.

### Testing
```bash
# Run all tests
mvn test

# Run tests for a specific module
mvn test -pl collect-earth-core

# Run a single test class
mvn test -Dtest=YourTestClass

# Run a single test method
mvn test -Dtest=YourTestClass#testMethod
```

### Release Process
The project uses Maven Release Plugin with Bitrock InstallBuilder for creating installers. Release commands must be run from the `collect-earth-app` module directory (not the repo root) and activate the `assembly` profile defined in `maven_settings.xml`:

```bash
cd collect-earth-app

# Every release says how it is announced to the installations: minor or major (see below). The build of the
# installers stops until it is given, with a message that says what to type.
# Prepare release (updates versions, creates git tags)
mvn -P assembly release:clean release:prepare -Dautoupdate.severity=minor

# Rollback if preparation fails
mvn release:rollback

# Perform release (builds and deploys installers)
# The retry handler matters: the installers are ~1 GB in total and a single
# dropped connection otherwise throws away the whole 35-minute upload.
mvn -P assembly release:perform -Dautoupdate.severity=minor -Dmaven.wagon.http.retryHandler.count=3

# Resume failed perform from a specific module.
# NOTE: release:perform forks a new Maven run inside target/checkout, so a bare
# -rf applies to the outer invocation and does nothing. It has to be passed
# through with -Darguments.
# A -Darguments replaces the one the release plugin passes on: autoupdate.severity goes inside its quotes.
mvn -P assembly release:perform -Darguments="-rf :collect-earth-installer -Dautoupdate.severity=minor"
```

Notes:
- Requires Bitrock InstallBuilder and a configured `maven_settings.xml` (root of repo) with installer paths and Nexus/GitHub credentials.
- **Where a release goes.** The Java artifacts — `collect-earth-core`, `-sampler`, `-app` and the parent pom —
  go to Maven Central, which is what a Maven repository is for and where Collect resolves
  `collect-earth-core` from. The installers do **not**: they are attached as assets of the GitHub release
  for the tag, by the `publish-installers-to-github` execution, and that is where the autoupdate manifest
  points. `gh` has to be on the PATH and authenticated; the step never fails the build, and says what to
  upload by hand when it cannot.

  Sending the installers to Central is what made every release a 35-minute upload that then failed while the
  Portal validated a gigabyte — three times running, and once it took the whole release with it, leaving
  1.23.16 tagged but published nowhere. `-Dinstaller.deploy.skip=false` puts them back on Central for one
  release if ever needed; the manifest keeps Central as a second download location, so versions published
  either way stay reachable.

  **Never skip the deploy of `collect-earth-installer`** (`skipNexusStagingDeployMojo`, `maven.deploy.skip`).
  `nexus-staging-maven-plugin` uploads the staged artifacts of every module from the *last* module of the
  reactor, which is the installer one, and it checks the skip flag before doing that. Skipping it there
  silently skips the upload of core, sampler and app too: that is how 1.23.18 was released with nothing on
  Central. The installers are kept off Central by not attaching them (`skipAttach`), so the module deploys
  only its pom. After a release, check
  `https://repo1.maven.org/maven2/org/openforis/collect/earth/collect-earth-core/maven-metadata.xml` (once the
  Portal deployment is published), or the log for `Uploading locally staged artifacts`.

  Each installer goes up in its own `gh` call with three attempts, updaters first. The manifest and the download
  pages are uploaded only after that step, and only once each updater answers a `HEAD` request from its GitHub
  address: 1.23.19 was announced as `major` while its GitHub upload had failed in a network outage, so every
  installation was sent to files that were not there. When the build says the updaters cannot be downloaded,
  upload the files from `target/checkout/collect-earth/collect-earth-installer/target/github-release` with
  `gh release upload <tag> --repo openforis/collect-earth --clobber <file>`, one file at a time, then copy the
  manifest and `download*.html` from `target/installer` to `/opt/fileadmin/installer` by hand.

  The asset names must be the Maven ones (`collect-earth-installer-<version>-windows-updater.exe`), not the
  InstallBuilder ones, because that is what the manifest asks for. The step renames them on the way.

  The release also carries `SHA256SUMS` and `SHA256SUMS.asc`, signed with the same key and settings
  (`gpg.executable`, `gpg.passphrase`, optionally `gpg.keyname`) that sign the artifacts on Central — the
  installers are not attached to the Maven build, so this is their only signature. If signing fails, the
  installers and checksums are still published and the log says how to sign and upload `SHA256SUMS.asc` by hand.
- **How a release is announced** to the installations is the word after the version in the manifest's `<version>`,
  `autoupdate.severity`, which **every release has to choose**: it has no default (the root pom's placeholder
  `choose-minor-or-major`), and the `assembly` build of `collect-earth-installer` stops until it is `minor` or
  `major`, saying what to type. `minor` is offered without interrupting anyone: only an installation more than 30 days
  behind is told at start (`UpdateIniUtils.shouldWarnUser`). `major` tells every installation at its next start: keep it
  for what everyone must have now (data loss, security, imagery that stopped working), so people are not asked to
  update for every small change. Give it once on the command (`-Dautoupdate.severity=minor`): the release plugin passes
  it to the builds `release:prepare` and `release:perform` start (`<arguments>` in the root pom). A `-Darguments` on the
  command line replaces that, so then it goes inside its quotes. A local `mvn -P assembly install` needs it too. The
  previous Java's manifest (`collectEarthUpdateJRE11.xml`) is always `major`: it is published only by the release that
  moves everyone to the new Java. Until 2.0 every release was announced as `major`, so every installation was asked to
  update for each of them.
- The generated update manifest (`collectEarthUpdateJRE21.xml` from 2.0 on, `collectEarthUpdateJRE11.xml` before) is
  uploaded to the web server by the build, at the `deploy`
  phase, by the `upload-autoupdate-manifest` execution of maven-antrun-plugin. It goes over scp with a key to
  `/opt/fileadmin/installer`, which is what `https://www.openforis.org/fileadmin/installer/` is served from
  and is the default in `collect-earth-installer/pom.xml`. The three values that are not in the repository -
  `openforis-update-host`, `-user` and `-keyfile` - belong in the `assembly` profile of your own
  `settings.xml`; `maven_settings.xml` documents them. Use forward slashes in the key path, since Ant reads a
  backslash as an escape. Build with `-Dautoupdate.upload.skip=true` to produce installers without touching
  the server.

  This file is what tells an installed Collect Earth that a new version exists. It used to be copied up by
  hand and was forgotten twice in a row: the live manifest still advertised 1.23.13 while 1.23.14 and
  1.23.15 had been released, so no existing installation was ever offered them.

  **`<versionId>` must equal the build number of the release it describes.** `UpdateIniUtils` offers the
  update when `onlineBuild > installedBuild`, comparing the manifest's `<versionId>` against `version_id`
  in the installed `update.ini` — nothing else, not the version name. Set it higher than the build it
  describes and everyone who installs that build is offered it again on the next start, downloads ~110 MB,
  reinstalls the same thing and is offered it again: a permanent loop. A hand-edited manifest for 1.23.15
  carried `202609241540` against an installed `202609241140` and did exactly that until it was corrected.

  Let the build substitute `BUILD_NUMBER`, which is the only way to be sure it matches. If you must write
  one by hand, the installed number is in `update.ini` next to the application, and Sentry carries it as
  the `ReleaseDate` tag on every event — `search_events` with `fields=["release","ReleaseDate","count()"]`
  gives the number that release is really reporting from the field.

#### Updaters, the bundled Java and the baseline

The installers bundle an Eclipse Temurin JRE (`jre.version` in `collect-earth-installer/pom.xml`). No repository
serves it: `utils/repack_jres.py` downloads it from Adoptium and installs it in the local repository, and the
`assembly` profile runs it by itself when it is missing (Python on the PATH; `-Djre.ensure.skip=true` to leave it out).

The launcher the installers create (`java_launcher_vm_parameters` in `java.xml`) starts the JVM with class-data sharing,
as `dev-run` does: `-XX:+AutoCreateSharedArchive -XX:SharedArchiveFile=CollectEarth.jsa`, a file in the installation
folder (the launcher's working folder), which the JVM makes again when the jar or the Java changes; `EarthApp.relaunch`
passes the flags on to a restart. Where that folder is not writable (another user of the machine) the JVM says so on
exit and starts without it. The updaters do not create the launcher again (`java_create_launcher` 0), so an installation
gets the flags from an installer only.

Each bundled Java has an update manifest of its own (`collectEarthUpdateJRE11.xml`, `collectEarthUpdateJRE21.xml`),
and one release moves the installations from one to the next - 1.20.0 from Java 8 to 11. From 11 to 21 it is
**2.0.3**: its build publishes the Java 11 manifest too (`autoupdate.previous-manifest.upload` `true`), and that
manifest sends the 1.x installations to the **full installers** of 2.0.3, not to its updaters (the Mac one as a
zipped `.app`, `collect-earth-installer-<version>-osx.zip`, which the autoupdater unpacks and runs). The same file
goes up as `collectEarthUpdate.xml` for the installations from before 1.20 (Java 8). The 2.x installations keep
getting the updaters, through `collectEarthUpdateJRE21.xml`.

The other updaters carry only the libraries and resources that differ from the baseline
(`collect-earth-installer/src/main/updater-baseline.txt`, applied by `utils/updater_payload.py`): the files of that
release that every release since shipped too, unchanged. Every installation on the manifest has them, whichever
release installed it, as the updaters never delete files. A full updater is ~110 MB, mostly libraries that rarely
change.

**After the release offered to version 1** (`V` is its version), in the repository (not the release checkout):

```bash
# the release checkout of collect-earth-app holds the libraries and resources it shipped
C=collect-earth-app/target/checkout/collect-earth
python utils/updater_payload.py record --libs $C/collect-earth-app/target/earth-libs \
  --resources $C/collect-earth-app/resources --baseline collect-earth-installer/src/main/updater-baseline.txt \
  --version $V
```

then, in `collect-earth-installer`, set `autoupdate.previous-manifest.upload` to `false` in the pom and take `java.xml`
(with the launcher variables) out of `CollectEarthUpdater.xml`, and commit the three. `java.xml` also replaces the old
JRE, so nothing else of the move is left. The build stops if only some of this is done: an updater still published to
the Java 11 manifest must carry everything, the JRE too.
Without the baseline the updaters stay complete, which is safe but large. For the next Java move (3.0), delete the
baseline, as that release has to be complete, and record it again after.

**After releasing each of the next ones** (2.0.1, 2.1.0...), prune the baseline the same way and commit it:

```bash
python utils/updater_payload.py prune --libs $C/collect-earth-app/target/earth-libs \
  --resources $C/collect-earth-app/resources --baseline collect-earth-installer/src/main/updater-baseline.txt \
  --version 2.0.1
```

It drops the files that release did not ship, or shipped changed, and adds none. Left out, a library dropped by one
release and back identical in a later one would be missing from the installations made by the first one's installer:
its updater would take it for one they all have. The baseline records the release it was last recorded or pruned for,
and the build of the updaters stops unless that is the release before it (the last `collect-earth-*` tag before
`HEAD`), so a missed prune is found at the next release. It also stops when `earth-libs` lacks a library of
`CollectEarth.jar`'s Class-Path.

#### The bundled Node

The installers and updaters also bundle Node.js, which runs the local dashboard
(`docs/plans/2026-11-03-desktop-dashboard.md`). `node.version` in `collect-earth-installer/pom.xml` is the same version
as the `nodeVersion` of frontend-maven-plugin in `collect-earth-app/pom.xml` (24.22.3, the active LTS: supported until
April 2028, where 22 ends in April 2027): change both together.

- **What is downloaded:** the official archives of `https://nodejs.org/dist/v<version>/`: `win-x64.zip`,
  `linux-x64.tar.xz`, `darwin-arm64.tar.gz` and `darwin-x64.tar.gz` (~36, 31, 50 and 51 MB), with the release's
  `SHASUMS256.txt`.
- **Where it goes:** the `ensure-node` execution of the `assembly` profile (maven-antrun-plugin, at `initialize`) puts
  them in the local repository as `org.nodejs:node:<version>:<type>:<classifier>`, as the JREs are, and downloads only
  what is missing there. At every build it checks `SHASUMS256.txt` against `node.shasums.sha256` of the pom, and each
  archive against `SHASUMS256.txt`, and fails on a mismatch (a bad cached archive is deleted, so the next build
  downloads it again). Ant's `get` uses the JVM's proxy settings (`-Dhttps.proxyHost`/`-Dhttps.proxyPort`, e.g. in
  `MAVEN_OPTS`), not the proxies of `settings.xml`.
- **What ships:** `unpack-node` unpacks only the `node` binary (`node.exe`) and its `LICENSE` into
  `target/installer/node_files`; npm, npx, corepack and the headers are left out, since the dashboard is a bundled
  server Node runs directly. `node.xml` (InstallBuilder) installs them as `<installdir>/node/node` (`node.exe` on
  Windows) and `node/LICENSE`, the flat layout frontend-maven-plugin gives the developer builds' Node in
  `collect-earth-app/src/main/frontend/node`, so the application finds both the same way (`dev-run` runs from
  `collect-earth-app`). On disk: 86 MB on Windows, 124 MB on Linux, 112/114 MB on macOS arm64/x64.
- **macOS:** the installer and updater are one for Intel and Apple silicon, so they carry both binaries and install the
  one of the machine (`sysctl hw.optional.arm64`, which is right under Rosetta too). The binaries are Node's own,
  signed with the Node.js Foundation's Developer ID; the build copies them unchanged. `node.exe` carries the OpenJS
  Foundation's Authenticode signature.
- **Updaters:** `CollectEarthUpdater.xml` includes `node.xml` in every updater (it is not part of the baseline of
  `updater_payload.py`, which covers `earth-libs` and `resources` only), so a new Node reaches the installations. Like
  `java.xml` with the JRE, `node.xml` renames the old `node` to `node.old` before copying, stops the installation if it
  is in use (a running dashboard on Windows), and puts it back if the installation is cancelled. Nothing about the
  autoupdate manifest changes.
- **Skipping:** `-Dnode.ensure.skip=true` leaves out the download and the checks; the archives must then already be
  in the local repository (once they are, `ensure-node` needs no network anyway).
- **Moving to another version:** set `node.version` (and `nodeVersion` in `collect-earth-app/pom.xml`), then check the
  release's signature and pin its `SHASUMS256.txt`:

  ```bash
  V=24.22.3
  curl -sSO https://nodejs.org/dist/v$V/SHASUMS256.txt -O https://nodejs.org/dist/v$V/SHASUMS256.txt.asc
  curl -sSo node-keys.kbx https://raw.githubusercontent.com/nodejs/release-keys/main/gpg/pubring.kbx
  gpg --no-default-keyring --keyring ./node-keys.kbx --output signed.txt --decrypt SHASUMS256.txt.asc  # Good signature
  # gpg ends the text it writes with a line break of its own: the same text, that break left out
  cmp <(head -c -1 signed.txt) SHASUMS256.txt && sha256sum SHASUMS256.txt   # the value of node.shasums.sha256
  ```

#### The bundled dashboard

What that Node runs: the local dashboard, built from `../collect-earth-cloud` (the server bundle `dist/`, the web app
`web/dist/`, both gitignored) and installed as `<installdir>/dashboard` (`server.mjs`, `qualityWorker.mjs`,
`server.mjs.LEGAL.txt`, `web/`). `LocalDashboardService` looks for `dashboard/`, else `target/dashboard/`, in its
working folder.

- **Built by the shipped builds only:** with `-P release` or `-P assembly`, `collect-earth-app` empties
  `target/dashboard` (`clean-dashboard`), then runs, with the Node of `src/main/frontend/node`: `npm ci` in
  `collect-earth-cloud` and in its `web`, `npm run build:local` and `npx vite build` (the `build-dashboard-*` executions
  of frontend-maven-plugin, at `generate-resources`); `copy-dashboard-server` and `copy-dashboard-web` then copy the
  output into `target/dashboard`. `dashboard.build.skip` (false in those two profiles) switches it; `-Dskip.npm` does
  not. It needs registry.npmjs.org and takes about 20 s. Other builds (`dev-build`, plain `mvn install`) build nothing
  there and copy the output only if it was built by hand.
- **Never an installer without it:** `check-dashboard` (`collect-earth-installer`, `assembly` profile, at
  `initialize`) stops the build when `collect-earth-app/target/dashboard` lacks `server.mjs`, `qualityWorker.mjs` or
  `web/index.html`, also for `-rf :collect-earth-installer`.
- **`dashboard.xml`** (InstallBuilder), included by `CollectEarth.xml` and by every updater
  (`CollectEarthUpdater.xml`), since it changes with the cloud's code: it installs the folder whole, the same files on
  every platform. As `node.xml` does, it renames the old `dashboard` to `dashboard.old` before copying (the web app's
  asset names change at each build, so nothing stale stays), stops if that fails, puts it back if the installation is
  cancelled (`installationAbortedActionList` of both projects) and deletes it afterwards.
- **Size:** about 2.7 MB of server and 44 MB of web app on disk, most of it the analysis page's DuckDB-WASM (36 MB)
  and Perspective (5 MB), loaded only when that page opens; about 11 MB in the installer (xz). The build's `.gz` copies are left out
  (`copy-dashboard-web`).

#### Recovering a `release:perform` that failed during the upload

Artifacts are deployed to the Sonatype Central Portal through the OSSRH Staging API
bridge (`ossrh-staging-api.central.sonatype.com`, server id `ossrh-staging-api`).
Maven reads `~/.m2/settings.xml` by that name; a copy called anything else is only
read when `-s` names it on **every** invocation, including the build that
`release:perform` forks — a deploy with no settings Maven can see is an anonymous
one, and the bridge answers `401 Unauthorized`. The credential is a Central Portal
**user token**, not the account password.

The upload takes ~35 minutes, so **never re-run `release:perform` or `deploy`
before checking what actually failed** — doing so rebuilds all three installers and
uploads a second gigabyte into a *new* staging repository, leaving the first one
orphaned. Two open repositories for the same version make validation fail later.

`autoReleaseAfterClose` is **false**, so a successful `release:perform` ends with the
staging repository closed and nothing published: publishing is always the separate
Portal step below. It was true until 1.23.14, which made the build hold a connection
open for minutes on `/staging/profiles/org.openforis/finish` while the bridge
validated and published; that ended twice in `Remote staging finished with a failure:
java.net.SocketException: Connection reset` after the upload had already succeeded.
A reset at that point never means the upload has to be redone.

Read the tail of the log first:

- `Upload of locally staged artifacts finished.` followed by `Closing staging
  repository with ID "..."` means **every file already uploaded** and only the
  close failed. Nothing needs re-uploading — just redo the close (below).
- A failure while an individual artifact is being uploaded is the only case that
  needs a re-deploy, and even then build from the existing `target/checkout` (the
  installers are already built and signed there) rather than via `release:perform`:
  `cd target/checkout/collect-earth && mvn -P assembly deploy -DskipTests`

#### Finishing a release: close, check, publish

Every release ends here, not only a failed one: the build uploads and stops. The bridge's own
REST API does all of it with `curl` and the `ossrh-staging-api` credentials from `settings.xml`
(`$USER:$PASS` below, the Central Portal user token). This is what finished 1.23.19.

```bash
BRIDGE=https://ossrh-staging-api.central.sonatype.com

# 1. What is there. "description" names the version, "state" is open (uploaded, not closed),
#    closed (handed to the Portal, portal_deployment_id set) or released. Read the warnings:
#    they carry the organisation's publishing-size limit notices.
curl -s -u "$USER:$PASS" $BRIDGE/manual/search/repositories | python -m json.tool

# 2. Close the repository of the version being released: hands it to the Portal as a
#    deployment and publishes NOTHING (user_managed). The key is the full "key" value from
#    step 1, slashes included. The answer carries the new portal_deployment_id (step 1
#    shows it afterwards too).
curl -s -u "$USER:$PASS" -X POST \
  "$BRIDGE/manual/upload/repository/eBm0csMA/any/org.openforis--<uuid>?publishing_type=user_managed"

# 3. Check the deployment: deploymentState must be VALIDATED with errors {} and purls
#    listing the four Java artifacts only (parent, core, sampler, app, plus the installer
#    module's pom). The Portal API takes the same token, base64 of "user:token".
TOKEN=$(printf '%s:%s' "$USER" "$PASS" | base64 -w0)
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  "https://central.sonatype.com/api/v1/publisher/status?id=<portal_deployment_id>" | python -m json.tool

# 4. Publish, which is irreversible: press Publish on
#    https://central.sonatype.com/publishing/deployments, or
#    curl -s -X POST -H "Authorization: Bearer $TOKEN" \
#      https://central.sonatype.com/api/v1/publisher/deployment/<portal_deployment_id>
#    Central lists the version some time later; the maven-metadata.xml above is the check.

# 5. Drop a repository that will never be published - an open one left by a failed or
#    abandoned release. Irreversible, and answers 204.
curl -s -u "$USER:$PASS" -X DELETE "$BRIDGE/manual/drop/repository/eBm0csMA/any/org.openforis--<uuid>"
```

The Maven way still works and is what the earlier releases used, with its gotchas:

```bash
mvn org.sonatype.plugins:nexus-staging-maven-plugin:1.6.14:rc-close \
  -DnexusUrl=https://ossrh-staging-api.central.sonatype.com/ \
  -DserverId=ossrh-staging-api \
  -DstagingRepositoryId=<org.openforis--...> \
  -s ~/.m2/settings.xml
```

- `rc-list` and `rc-release` return **400 Bad Request** — the Portal bridge does not
  implement those legacy Nexus endpoints. Only `rc-close` works, and it is the same call
  as step 2.
- Run the `rc-*` goals with **JDK 11**. On JDK 17+ the plugin's bundled XStream
  fails with `No converter available ... module java.base does not "opens
  java.util"`. The `curl` calls above have no such constraint.
- Leaving a repository open is not free: 1.23.16 and 1.23.17 sat open for a week, one of
  them with a gigabyte of installers, until they were dropped. Close or drop after every
  release, and read the warnings in step 1 — Central enforces a monthly publishing-size
  limit per organisation from October 2026, and the installers that used to go there are
  what exhausted it.

### Announcements

Collect Earth reads `https://www.openforis.org/fileadmin/installer/announcements.json` (`/opt/fileadmin/installer` on the
web server; nothing in the build uploads it) 5 seconds after it starts
(`service/notices/AnnouncementService`, `StartupNotices`) and shows each announcement valid today once, as a dialog of
the pages; the ids shown are kept in `shown_announcements.txt` in the data folder. Every version reads the same file:

```json
{ "id": "202612011", "title": "…", "message": "<p>HTML: p, h1-h4, b, strong, i, em, u, ul, ol, li, br, a (http, https, mailto)</p>",
  "severity": "critical|warning|info", "start_date": "2026-12-01", "end_date": "2027-03-01",
  "min_version": "2.0", "max_version": "2.1.99" }
```

- The file is kept in the repository too, as `collect-earth-installer/src/main/announcements.json` (outside
  `src/main/resources`, so no build copies or uploads it). Change it there, commit it, then copy it to the server by
  hand (`scp` to `/opt/fileadmin/installer`, with the key of `openforis-update-keyfile`). `AnnouncementServiceTest`
  checks that every announcement of it reads, that its dates and versions can be read, and that one for version 1 is
  not shown to version 2. Before copying it up, compare it with the published file, in case someone changed that
  one directly: `curl -s https://www.openforis.org/fileadmin/installer/announcements.json | diff - collect-earth-installer/src/main/announcements.json`.
- `id` is new for each announcement: it is how an installation knows it showed it.
- The message is HTML, not Markdown, reduced by `sanitizeNoticeHtml` (the pages' `notices.ts`) to the tags above.
- `min_version` and `max_version` (optional, both included, compared number by number, so `1.99` is after `1.23.19`
  and before `2.0`) say which versions it is for; without them, every version. An announcement about Collect Earth 1's
  menus or Google Earth Pro takes `"max_version": "1.99"`: a new Collect Earth 2 installation has shown nothing yet and
  would show it at its first start. A version or a date that cannot be read keeps the announcement off. Collect Earth 2
  takes an installed version it cannot read (update.ini missing, as from the IDE) as 2.0.0.

## Module Architecture

The project is organized into **4 Maven modules** in the reactor build — `collect-earth-core`, `collect-earth-app`, `collect-earth-sampler` and `collect-earth-installer` (see `<modules>` in the root `pom.xml`).

### 1. collect-earth-core
Core business logic and data handling. Contains:
- **Service Layer**: `AbstractEarthSurveyService` for survey record management, validation, and data persistence
- **Attribute Handlers**: Type-specific handlers (Text, Code, Date, Boolean, Coordinate, Real, Integer, Range, Time) in `org.openforis.collect.earth.core.handlers`
- **Data Models**: `PlacemarkObject` and related models in `org.openforis.collect.earth.core.model`
- **Database Schema**: RDB schema management in `org.openforis.collect.earth.core.rdb`
- **Utilities**: CSV parsing, survey utilities, coordinate transformations

This module has no UI dependencies and can be reused in other contexts.

### 2. collect-earth-app
Main desktop application and embedded web server. Contains:
- **Entry Point**: `org.openforis.collect.earth.app.desktop.EarthApp` - main class that launches the application
- **Server Management**: `ServerController` manages Jetty lifecycle, database connections, and Spring context initialization
- **Spring Controllers**: `PlacemarkDataController` handles the form's reads and saves (the web form, and a project's own balloon with `web_form=balloon`)
- **Services**: `KmlGeneratorService`, `EarthProjectsService`, `DataImportExportService`, `LocalPropertiesService`
- **User interface**: web pages (`src/main/frontend`, see Plots Map Web UI below) over a JSON API in `org.openforis.collect.earth.app.server.api`; a tray icon (`desktop.AppShell`). The only Swing left is the file dialog the pages ask for (`SwingNativeFileChooser`), the splash and the messages shown when there is no server to show a page
- **IPCC Export**: Specialized IPCC report generation in `org.openforis.collect.earth.ipcc`
- **Integrations**: Google Analytics, Sentry error tracking, Planet imagery

### 3. collect-earth-sampler
Geospatial utilities for sampling and plot geometry. Contains:
- **Plot shapes**: Abstract `KmlGenerator` base class with implementations for different plot shapes (Circle, Square, Hexagon, Polygon, NFI layouts). Despite the name they compute the geometry the plots map, Google Earth Web, the imagery windows, the web form and the KML export all use (the cloud's `src/plotShape.ts` copies the formulas)
- **Coordinates**: plots are WGS84 latitude and longitude in decimal degrees (EPSG:4326) only, with no conversion from other systems: `GeoUtils` checks the survey's system and the range of degrees, and `NotWgs84Exception` says what is wrong (the user is told by `KmlGeneratorService.prepareProjectFiles`, `PlotFileIndex` and `SampleFileCheck`). `CoordinateUtils` (GeoTools' `GeodeticCalculator`) places the sample points
- **Template Processing**: `FreemarkerTemplateUtils` for generating KML/HTML from templates

### 4. collect-earth-installer
Packaging and installer generation using Bitrock InstallBuilder. Produces Windows .exe, Linux .run, and macOS .dmg installers with bundled JRE and Node.js, and the local dashboard (see "The bundled Node" and "The bundled dashboard" above).

## Application Flow

1. **Startup** (`EarthApp.main()`):
   - Sets the system look and feel (for the file dialog and the start-up messages) and Sentry error tracking
   - Loads configuration from `${collectEarth.userFolder}/earth.properties`
   - Starts embedded Jetty server via `ServerController`

2. **Server Initialization** (`ServerController.startServer()`):
   - Tests PostgreSQL connectivity, falls back to SQLite if unreachable
   - Generates `applicationContext.xml` from Freemarker template with database configuration
   - Starts Jetty on port 8028
   - Loads Spring WebApplicationContext from `WEB-INF/dispatcher-servlet.xml`

3. **Project files** (`KmlGeneratorService.prepareProjectFiles`, at start and whenever the plots are loaded again):
   - Puts the project's file paths right, checks the plot file, and copies the balloon's `earthFiles/` and `webFiles/` to the generated folder the server serves (for `web_form=balloon`). No KML is made: the plots map reads the plot file (`LeafletMapController.plotsGeoJson`), through the `KmlGenerator` for the plot shape

4. **Data Collection**:
   - User picks a plot in the plots map (beside Google Earth Web) → the form opens in the panel
   - User enters data → JavaScript sends HTTP POST to local server
   - `PlacemarkDataController.saveDataExpanded()` validates and saves to database via `EarthSurveyService`
   - Response includes validation messages and updated field information

## Plots Map Web UI

The plots map is a React + MUI + Vite app in `collect-earth-app/src/main/frontend`, shown in a panel on the left of the Google Earth Web window (`javascript_plots_map_panel.fmt`), Google Earth Web being the map and the only way to collect. The same app is the main window of Collect Earth: its app bar has the menus (Project, Data, Tools, Utilities, Settings, Help). The pages call the JSON API under `/earth/api` (`server.api`), which runs the long actions as jobs (`service.jobs`) and passes the server's messages to them as notices (`service.notices`); `docs/plans/2026-10-28-html-ui-design.md` describes it. The `collect-earth-app` Maven build compiles it into `target/classes/leafletmap` via `frontend-maven-plugin` (skip with `-Dskip.npm`); `LeafletMapController` serves it at `/earth/map`. The data entry form in the panel (`/earth/form`, a second page of the same app) is generated at runtime from the survey by `SurveyFormModelBuilder` / `SurveyFormController` (`/surveyForm`), and saves through the balloon endpoints; `web_form=balloon` brings back the CEP balloon. See that folder's README for `npm run dev` / `npm test`.

**One look with the dashboard.** The theme values (colours, shape, type, component defaults, the app bar) and the
Collect Earth logo live in `collect-earth-cloud/web/src/shared/` (`collectEarthTheme.ts`, `collect-earth-logo.png`), which
this frontend imports as `@shared` (an alias in `vite.config.ts` and `tsconfig.json`): the dashboard's Docker build sees
only `collect-earth-cloud`, so the shared files are there. `collectEarthTheme.ts` imports nothing, MUI included; each
app passes its values to `createTheme` with its own MUI. A change there changes both apps.

**The web form is shared too** (`shared/form/`, for the dashboard's survey designer preview, docs/plans/2026-12-04-same-form-in-preview-design.md):
this frontend's `src/form/main.tsx` hands it Collect Earth's server (`FormServer`), the cloud save status and its
language. A shared file that imports React or MUI gets this app's copies, never those of `collect-earth-cloud/web/node_modules`:
`resolve.dedupe` in `vite.config.ts` and `paths` in `tsconfig.json`; this app's vitest runs the shared tests too.

## Spring Configuration

- **Runtime Generation**: `applicationContext.xml` is generated at startup from `resources/applicationContext.fmt` template
- **Location**: Generated file stored in `${collectEarth.userFolder}/generated/applicationContext.xml`
- **Web Config**: `WEB-INF/web.xml` and `WEB-INF/dispatcher-servlet.xml` configure servlets, filters, and Spring MVC
- **Database Injection**: Freemarker templates inject database configuration (PostgreSQL or SQLite connection details)

## Database Layer

The application supports dual database configurations with automatic fallback:

- **Primary**: PostgreSQL (configurable via `LocalPropertiesService`: host, port, dbname, username, password)
- **Fallback**: SQLite (automatic if PostgreSQL unreachable)
- **Connection Test**: `ServerController.isPostgreSQLReachable()` checks connectivity before server start
- **Multiple Databases**: Main DB + IPCC analysis DB (for SQLite, a suffix added to the filename)

Database configuration stored in: `${collectEarth.userFolder}/earth.properties`

## Key Configuration Properties

Managed by `LocalPropertiesService`:
- `UI_LANGUAGE`: Application language (en, es, fr, pt, tr; any other value falls back to en)
- `SURVEY_NAME`: Current survey identifier
- `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USERNAME`, `DB_PASSWORD`: PostgreSQL connection
- `COLLECT_DB_DRIVER`: "postgresql" or "sqlite"
- `OPERATOR`: Current user name
- `HOST`, `PORT`: Server network configuration (default: localhost:8028)
- `MODEL_VERSION_NAME`: Selected survey version

## Important Entry Points and Classes

| Class | Location | Purpose |
|-------|----------|---------|
| `EarthApp` | collect-earth-app/.../desktop | Main entry point, application launcher |
| `ServerController` | collect-earth-app/.../server | Jetty lifecycle, Spring context, DB connection |
| `EarthSurveyService` | collect-earth-app/.../service | Survey data management (extends core's `AbstractEarthSurveyService`) |
| `PlacemarkDataController` | collect-earth-app/.../server | Spring MVC controller for placemark HTTP endpoints |
| `KmlGeneratorService` | collect-earth-app/.../service | The plot shape's generator for the plot file, the project's files prepared, the KML export |
| `LocalPropertiesService` | collect-earth-app/.../service | Configuration singleton |
| `AbstractEarthSurveyService` | collect-earth-core/.../service | Core survey operations (save, validate, load records) |
| `KmlGenerator` | collect-earth-sampler/.../processor | Abstract base for plot shape generators |

## Running from IDE (Eclipse)

1. Import as Maven project: File → Import → Maven → Existing Maven Projects
2. Select root `collect-earth` directory
3. Create Run Configuration:
   - Type: Java Application
   - Project: `collect-earth-app`
   - Main class: `org.openforis.collect.earth.app.desktop.EarthApp`
4. Run the configuration

## Localization

The application supports 5 languages through resource bundles:
- Location: `collect-earth-app/src/main/resources/org/openforis/collect/earth/app/view/Messages*.properties`
- Access pattern: `Messages.getString("key")`
- Supported languages: English (en), Spanish (es), French (fr), Portuguese (pt), Turkish (tr). Every bundle has every key of Messages.properties (MessagesBundleTest), and the plots map has its own catalogue in `src/main/frontend/src/i18n.ts`, the form its own in `collect-earth-cloud/web/src/shared/form/i18n.ts`

## Common Development Patterns

### Adding a New Plot Shape
1. Create subclass of `KmlGenerator` in `collect-earth-sampler/.../processor`
2. Implement `generatePoints()` method with geometric logic
3. Use `CoordinateUtils` to place points at distances in metres: the plots are WGS84 degrees, never converted
4. Add the shape option to `SettingsModel` (`collect-earth-app/.../service/settings`), which the settings page draws itself from

### Adding a New Attribute Handler
1. Create class implementing appropriate handler interface in `collect-earth-core/.../handlers`
2. Register in Spring configuration
3. Add it to the web form (`SurveyFormModelBuilder`, and the form in `collect-earth-cloud/web/src/shared/form`)

### Adding a New Export Format
1. Create exporter class in `collect-earth-app/.../service`
2. Add it to `ExportRequest`/`ExportService` (`service/data`) and to the export dialog of the pages (`src/main/frontend/src/components/data`)
3. Use `RecordManager` from Collect framework to access data

## Logging and Error Tracking

- **Log4j2 Configuration**: `collect-earth-app/src/main/resources/log4j2.xml`
- **Log File Location**: `${collectEarth.userFolder}/earth_error.log` (rolling file appender)
- **Error Tracking**: Sentry integration for crash reports (the DSN in `ErrorReports`, and in `log4j2.xml` for the
  log's appender): every ERROR of the log, the imagery window's faults (`ImageryErrorReporter`), and the errors of the
  pages (`src/main/frontend/src/errorReports.ts`): what nothing caught, a promise nobody waited for, a part that failed
  to draw, which then shows a page offering to load it again (`PageCrash`). The pages post them to
  `/api/page-errors`, and `PageErrorReporter` sends each once per session (30 at most) as a JavaScript error, tag
  `app` `desktop-page`, logged as a warning and not through the log (whose ERROR would open the error dialog). The
  local dashboard's pages report to the same project (`LOCAL_SENTRY_DSN`, `LocalDashboardService`)
- **Analytics**: Google Analytics integration via `GALogger` for usage tracking

## Dependencies and Version Management

Key dependencies are managed in parent `pom.xml`:
- Java release: 17, as Collect's (`java.release` in the root `pom.xml`, compiled with `<release>` so it is checked against the real Java 17 API; collect-core 4.0.111 is itself compiled for 17). The installers bundle Java 21
- Spring: 5.3.39 — the last open source 5.3 release, and the one Collect uses: keep it the same as Collect's. Its remaining advisories, and the ones of Jetty 10.0.26 (the last open source 10.x), are only fixed in Spring 6 and Jetty 12 (the Jakarta servlet API), which Collect has to move to first. One is reported on GitHub (Dependabot, moderate): `jetty-server` 10.0.26, CVE-2026-6790, a request whose Host and
  `:authority` differ accepted on HTTP/2 and HTTP/3. Collect Earth's server speaks HTTP/1.1 only (`ServerController`'s
  connector, no `jetty-http2`/`http3` on the class path), where Jetty refuses that mismatch: keep it so
- Collect Framework: 4.0.111 (provides survey schema and record management)
- GeoTools: 24.7 (geospatial operations) - the last 24.x; 25 and later need Java 17
- Jetty: 10.0.26 (embedded server)
- Jackson: 2.22.4 (JSON processing) — `jackson.version` in the root `pom.xml`, through the Jackson BOM, for every module
- Freemarker: 2.3.35 (template engine)

Maven enforces minimum version 3.6.3, as Collect does. The plugins of the build (compiler, surefire, resources, jar,
dependency, javadoc, release...) are at Collect's versions and declared in the root `pom.xml`, so every Maven runs the
same ones (Maven 3.6.3 alone would bring surefire 2.12.4, which runs no JUnit 5 test). Selenium's OpenTelemetry
(`opentelemetry-bom`) and byte-buddy, and json-smart in the tests, are pinned there too, above what their libraries ask.

The installers and updaters ship the whole `collect-earth-app/target/earth-libs` folder, and the application
loads the jars listed in the `Class-Path` of `CollectEarth.jar`. The two are the same set: the folder is emptied
at `prepare-package` and filled with the runtime scope only. When changing a dependency, check that no jar ships
below the version Collect (`collect-core`, `collect-rdb`) or another library asks for -
`mvn dependency:tree -Dverbose` marks those as "omitted for conflict with" a lower version.

## Web Server Details

**What guards the local server** (any web page the user opens, and a project's own balloon, can send it requests):
- `OwnPagesOnlyFilter` (Host, Origin, `Sec-Fetch-Site`) is mapped in `web.xml` by prefix only (`/save-data-expanded/*`,
  which matches `/save-data-expanded` too), and the handler mapping of `applicationContext.fmt` has
  `useTrailingSlashMatch` false: a handler reached by another path than the filter's (`/x/`) is a way past it.
  `WebXmlTest` and `TrailingSlashTest` hold both.
- No answer goes to any origin (`Access-Control-Allow-Origin: *`) but the Planet page's two endpoints, a local file
  guarded by a token (`GoogleEarthHeaderFilter`).
- A page never names where a file is written with what it likes: `/api/files/copy` shows the save dialog itself, and an
  export is written with its own extension (`DestinationFile`), so no script (a balloon's, from a project file someone
  sent) can put a `.bat` in the folder Windows runs at login.
- Collect's record reader (`DataUnmarshaller`, the data import) resolves external entities: records from someone else
  (a data export to import, a cloud record to correct) go through `UntrustedXml` first, and one that declares a
  DOCTYPE is not read. The cloud server takes none in and hands none on (`recordXml.ts`).

- **Port**: 8028 (configurable via properties)
- **Server**: Embedded Jetty 10.0.26
- **Context Path**: `/`
- **Key Endpoints**:
  - `/updateData` - Update existing placemark (POST)
  - Static resources served from webapp directory

## License

MIT License - See LICENSE file for details. Part of the Open Foris initiative (www.openforis.org).
