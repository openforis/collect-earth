# One person, the same project, two computers

Date: 9 December 2026. Branch `ce-2026-GEW`. Built.

A mapathon's interpreter collects at the office by day and wants to go on at home in the evening, on their own
computer: install Collect Earth 2, sign in with the user name and password of their cloud account, and find the project
and their plots as they left them. Before the cloud this meant exporting, importing and remembering which plots were
left. This is a review of that way of working, what it found, and what was changed.

## What already held (workflow review of 15 November)

- A save is sent three seconds after it is made, a last time when Collect Earth closes, and again at the next start
  when it could not be sent (`CloudSyncService`).
- At the first start after joining or opening a cloud project, and then at each start and every ten minutes, Collect
  Earth asks the server which of the person's records it has and when each was saved (`GET my-records`), and brings
  the ones the computer lacks or has an older copy of (`CloudOwnRecordsFetcher`): never over changes not sent yet,
  never over a colleague's copy of the plot.
- The person's plots (the plot files given to them, plots taken) are the account's, so both computers show the same.
- Signing in on a second computer leaves the first signed in: each has its own session.

## What was missing, and is built now

1. **No sign-in without an invitation link.** A new installation could only get into a cloud project with an
   invitation link, or through the Settings page's cloud server and its "Log in" button, then Project > Switch project.
   Now: **Project > Sign in to Collect Earth Cloud...** (also "Sign in with your account" in Switch project, and under
   the link of Join cloud project): the cloud server (Open Foris's by default, `CloudService.DEFAULT_SERVER`; an
   address may be typed without `https://`), the user name and the password (and two-step sign-in's code when the
   account has it). The sign-in is kept and the account's projects are listed, each opened with a click, as a join
   does: the project file, the person's plots, a restart, and their records brought.
   `POST /api/cloud/signIn {server, username, password, code}` answers `{projects}`; nothing else changes until a
   project is opened.
2. **A plot saved on both computers could stay "failed" for good.** Saved on one computer and not sent (no
   connection, or closed at once), then saved again later on the other: when the first sends its older save, the
   server refuses it (`stale`) and the queue marks a conflict, which was never sent again nor replaced, and showed as
   "1 failed". Now the conflict asks for a check at once, the newer save is brought and replaces the older copy, and the
   conflict is settled (`CloudSyncQueueDao.settleConflict`); the notice names the plots. The later save is the
   person's own latest work, so it is the one both computers end with.
3. **A plot deleted on one computer stayed on the other**, shown as done, and saving it there again brought it back in
   the cloud. `GET my-records` now lists the person's deleted plots with when each was (`deleted`, `deletedOn`); the
   other computer takes them away too: only its own copy, saved no later than the deletion, with nothing waiting to be
   sent. A plot saved there since stays, and is the person's plot again.
4. **Nothing said the plots were on their way.** At the first start on the second computer the plots done elsewhere
   show as not done until they are brought (seconds, or a minute for thousands). The cloud chip of the app bar now
   says "Bringing your plots from the cloud…" until then (`sync.fetching` of `GET /api/cloud/state`).
5. **A wrong clock orders the saves wrongly, silently.** Saves are ordered by the time each computer gives them.
   The server now takes a save stamped more than two minutes ahead of its own clock as saved when it arrived
   (`src/lww.ts`), so a computer running ahead cannot beat the later saves of the other; and `GET my-records` gives
   the server's clock (`now`), which Collect Earth compares with the computer's: more than two minutes off is said
   once per start, with what to do (set the date and time to automatic).
6. **"Synchronize now" only sent.** It also asks for the person's newer saves now.

## What stays as it is

- The two computers within the same ten minutes on the same plot: the one that did not save keeps showing the form as
  it loaded it; a save from it goes field by field, and the later save wins.
- A clock that runs behind: the person is warned; the server cannot tell such a save from an old one sent late.
- Settings of the computer (the browser's sign-in to Google Earth, the language, the imagery windows chosen there) are
  each computer's own.

## How it was tested

- Server: `test/lww.test.ts` (the future stamp), `test/workflows.test.ts` (deleted plots and the clock in
  `my-records`).
- Desktop: `CloudOwnRecordsFetcherTest` (the conflict replaced and settled, plots deleted elsewhere, the clock),
  `CloudServiceTest` (the sign-in), `CloudSyncQueueScopeTest` (a conflict settled); the pages' `cloud.test.ts`.
- With real desktops: the `home` scenario of `collect-earth-cloud/scripts/workflows` (office by day, home in the
  evening: the sign-in with no link, the plots and answers found, the evening's work at the office the next morning, a
  plot saved on both, a plot deleted), run nightly with the others.
