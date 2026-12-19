# Several people collecting on one computer

Collect Earth assumed one person per installation (per account of the computer): one name (`operator`), one cloud
account per server, one database of plots, one queue of plots to send and one copy of the person's plots per project,
all in the data folder. Usually there is one person per computer, and that stays the normal case: the sign-in is kept
from one start to the next, and the server's session is never ended by Collect Earth. This plan covers a computer
several people collect on, one after the other.

## What went wrong (investigated on 14 December 2026)

- Nothing asked who is collecting once a name or a sign-in existed, so the next person collected under the name, or the
  account, of the one before.
- The only switch was Settings › Cloud accounts › Sign out, then the sign-in. Signing out left the name; signing in
  from Project › Sign in kept the name of before until a project was opened.
- **The plots one person left unsent were sent with the next person's sign-in**: the queue held no account, it sent
  everything with the token of the moment, and the server stores what a sign-in sends under its username
  (`records.ts`). Their work was credited to the next person, in progress, My work and time spent.
- The person's plots (`cloud/<project>/my-plots.csv`) kept the plots of the one before that had changes not sent, and
  those were then sent as the new person's.
- Every save writes the name of the person collecting into the plot, so opening and changing a plot someone else saved
  made it the new person's, on this computer and, sent, as a second record of the plot on the server.

## What changed

1. **Each person's plots are sent with their own sign-in.** The accounts that signed in to a server on this computer are
   remembered (`cloud_projects`' `known`, `LocalPropertiesService.getKnownCloudAccounts`). The sync takes, counts and
   reports only the plots of the account signed in (`CloudSyncQueueDao`'s `others`, the queue's `operator`, which in a
   cloud project is the account that saved the plot). A plot of another known account waits for that account's sign-in;
   a name that is no account (typed before the accounts) is nobody else's and goes as before. The checks before a survey
   changes, or a project folder is replaced, still count everyone's plots: they must not be lost.
2. **Signing out says what is left.** Settings › Cloud accounts and Switch person ask first (`SignOutDialog`): the
   account's plots not sent yet (`GET /api/cloud/beforeSignOut`), sent now when the project open is on that server
   (`POST /api/cloud/sendBeforeSignOut`), or kept for the account's next sign-in. The sync status says how many plots of
   other people wait for them (`waitingForOthers`).
3. **Switch person** (Project menu, and the sync status of a cloud project): in a cloud project the account signs out as
   above and the sign-in follows; in a local one the name is changed. **Settings › Project › Ask who is collecting each
   time Collect Earth starts** (`ask_who_at_start`, a setting of the computer, never of a project file): at each start,
   once, "Is Ana collecting now?" with Yes or Someone else (`askWho` of `/api/app`, `POST /api/app/who-confirmed`).
4. **Plots saved by someone else** show it in the list ("Completed · Ana", `savedBy` of `/plotStatuses`; the list asks
   for every plot again when the person collecting changes), and the first change of such a plot asks first
   (`GET /api/plot-owner`, `form/ownership.ts`): no leaves it as it is, and nothing of the change is saved, also when
   the page closes. Corrections and training plots save apart and are not asked.
5. **Smaller:** signing out of the server of the project open clears the name (nothing is saved as the account signed
   out of); Project › Sign in names the account at once when the project open is on that server; a sign-in checks the
   person's plots at once; the copy of the person's plots says whose it is, so another person's is replaced whatever
   its version, and it keeps no plot that waits for another account.

Not changed: the session on the server stays valid after signing out on the computer (the next start of the same person
signs in by itself), and the database holds everyone's plots, as before.

## One person on two computers (2026-12-19)

Tested with the same account on two computers: a plot assessed on one never showed its green tick on the other, even
after Synchronize now. The other computer did bring the record (CloudOwnRecordsFetcher, which Synchronize now asks two
seconds later), but the record keeps the time it was saved on the first computer, earlier than the plots map's cursor:
the map asks only for the statuses saved since its last poll, so it never saw it (until Collect Earth started again).

- Whenever records come in or go away other than by a save of the form (the person's records brought from the cloud,
  Data › Import, plots deleted), `AbstractEarthSurveyService.recordsChangedElsewhere()` notes the time, and the next
  `/plotStatuses` answers every plot once, with `full: true`. The page takes a full answer as the whole: a plot not in
  it is not done (one deleted on the other computer loses its tick), and whose plots are said again.
- The check for the person's saves on another computer runs every two minutes instead of ten (one small request: the
  keys and save times of their records), so the plot shows done there after a moment without pressing anything; at once
  (a few seconds) with Synchronize now.
