# "Remove text…" (S4e of the store)

An admin takes the text out of a note or a logbook entry. The entry stays, and says who removed its text, when and why.

This is S4e of `../plans/2026-12-23-store-s4-api.md` and the last part of issue #133. It replaces "Redacting a note or a logbook entry" in section 9 of `2026-12-15-bbui-store-design.md`, whose other decisions hold. The plan is `../plans/2026-12-27-store-s4e-remove-text.md`.

The mockup is `q1-remove-text.png`, with `phones.png` for 390 px, in `.superpowers/sdd/2026-12-27-small-designs/` of the batch worktree (local, git-ignored). I approved its option A on 2026-12-27: a "…" button at the end of the line. That approves the dialog and the line that stays, and three choices: the dialog shows the text again, a logbook entry keeps its part, serial and ticket, and an author who is not an admin cannot remove their own text. I added one thing to the mockup's words the same day: the dialog also names the action whose reason repeats the text. Every string a test asserts on is written here.

## Why

Someone pastes a BMC password in a note. Today nobody can take it out: a correction is a new note, and the old one stays, for every operator to read and in every backup to come.

## Goals

1. The text leaves the note or the logbook entry: on the pages, in the API, in the search, and in the files of the SQLite database. An action whose reason repeats it is another entry, and keeps it ("How far it reaches").
2. The trace stays: who wrote, when, on which nodes, and who removed the text, when and why.
3. The admin is told what BBUI cannot clean, so that they change the password.

## Non-goals

- **Editing a text.** A correction is still a new note.
- **Removing an action's or a plan's reason.** It has gone to the pack, to its `AUDIT` line, and for a drain to Slurm. BBUI would clean one copy out of three and look as if it had cleaned all.
- **Putting a text back.**
- **Cleaning backups, PostgreSQL's own files, or a disk's freed blocks.** Below, "How far it reaches".

## What the admin sees

### The button

A "…" button at the end of the line, on each note and logbook entry that still has its text. Its name is `More on the note by mlefevre, 08:40`, or `More on the logbook entry by …`, with the time as `formatWhen` writes it. Its menu has one item, `Remove text…`, red, with a trash can.

It is in the four places that show these entries whole:

| Place | Where on the line |
|---|---|
| The Journal section of a host | After the time |
| The Journal card of a host's Overview | The same, since both draw `JournalLines` |
| The Journal tab of Operations | A narrow last column, there for an admin only |
| The thread of an issue | At the end of the comment's body |

An operator and a viewer see no button and no column. The demo has it too, in its Admin role. The entries of a plan's panel are never notes, so it has none.

### The dialog

It opens over the page, and over the issue's panel.

- **Title:** `Remove the text of this note`, or `Remove the text of this logbook entry`.
- **The text**, in a box, with its line breaks, then `mlefevre on c098, 20 minutes ago`. The set is the entry's whole set: a note on several nodes is one entry, and its text goes from all of them.
- **Reason**, required, one line of 1000 characters at most, with its counter. It has the focus. Under it: `Operators read it in the journal: do not write the secret again.`
- **What it does**, in a second box: `The note stays, with its author and its time. You cannot undo this. The backups, the copies made before an upgrade, and an action whose reason repeats it still hold the text: if it is a password, change it.` For a logbook entry, `The entry stays, with its author and its time.`, and the rest is the same.
- **Buttons:** `Cancel`, and `Remove text`, red, disabled until the reason is valid.

It behaves as the other forms of the store: read only while it sends, open with its text after a refusal, closed on success with the toast `Text removed`. A refusal is the toast of the other forms, `Not saved` or `Not confirmed`, with the store's words under it. When it closes, the focus goes back to the "…" it came from, or to the heading of the list's page or panel when the "…" has gone with the text. Three cases are its own:

- **Someone was faster.** The store answers `Already removed by alice`. The toast says so, under `Not saved`, and the dialog closes, since there is nothing left to remove.
- **It was the admin's own removal,** sent again after a `Not confirmed` that had passed. The store answers `Already removed by` with their own name: the toast is `Text removed`, and the dialog closes.
- **The user is no longer an admin.** The dialog closes.

The dialog keeps the entry it was opened on. A journal that turns a page behind it does not change what is about to be removed. If the panel of an issue closes because the issue has ended, the dialog goes with it, and nothing is sent.

### The line that stays

The author, the time, the nodes, and a logbook entry's part, serial and ticket stay as they were. In place of the text, in italics and grey:

| Place | Words |
|---|---|
| A host's Journal, both places | `Text removed by jdoe, 1 minute ago: it held a password` |
| The Journal tab | `Text removed by jdoe, 11 Dec 08:59: it held a password` |
| The thread | `Text removed by jdoe, 08:59: it held a password` |

A viewer, who reads a host's Journal without its texts, reads `Text removed by jdoe, 1 minute ago`, without the reason.

### The removal in the journal

It is an entry of its own, by the admin, on the same nodes, with the badge `Removal`: `Removed the text of a note by mlefevre: it held a password`, or `Removed the text of a logbook entry by …`. It is under the Actions filter, and in the thread of an issue on these nodes. A host's Journal lists notes, logbook entries and events only, so it does not repeat it: the line itself says it.

### What quotes a text elsewhere

| Where | After the removal |
|---|---|
| Last update, in Now | `25 min ago: note by mlefevre`, the words it already has for an update with no text |
| The title of a return (Back, in Now and on the Overview) | The next record of that time that has a text, else the return's own reason, even when that repeats the text |
| "Write down what was done", on a host | Still done: `Written 25 min ago by mlefevre, text removed by jdoe` |
| The reason proposed by "Back to production" | Empty, with no hint. It is the text of that record otherwise |
| The search of the journal | Finds the entry by the reason of its removal, no longer by its text. An action whose reason repeats the text is still found |

**The removal is not an update of its nodes.** The board leaves it out of `last_updates`. An admin who cleans a note from last week would otherwise put "1 min ago" on an issue nobody has touched, and hide the End maintenance from which BBUI reads since when a node has been out (`runEnvOf`, `src/data/runAction.ts`).

## The rule

It is in `src/store/`, called by the simulator and the server, and held by the contract suite on the three stores. The checks, in this order:

| Check | Refusal |
|---|---|
| The role | `forbidden`: `admin level needed, jdoe is operator` |
| The entry exists | `unknown`: `There is no entry n-12.` |
| It is a note or a logbook entry | `invalid`: `Only a note or a logbook entry can have its text removed.` |
| The reason, as every reason of the store | `invalid`, the words of `validateReason` |
| Its text is still there | `conflict`: `Already removed by alice` |

One write then overwrites the text, keeps who, when and why on the entry, adds the removal's entry and moves the revision. Two admins at once: one passes, the other gets the conflict. An open page reads the entry again as the revision moves, within 10 s on a live site.

The nodes are not checked against the cluster's list. A node may have left since, and a secret must go even when the packs are down.

## The wire

`POST /api/v1/entries/<id>/redact`, `{ reason }`, admin. It answers 200 with the note (`n-`) or the logbook entry (`l-`), and 400, 403, 404 or 409 as above.

```ts
/** Who removed a text, when, and why. Null while the text is there. */
export interface BbuiRedacted {
  by: string;
  at: string;
  /** Null for a viewer. */
  reason: string | null;
}
```

- `BbuiNote`, `BbuiLogbookEntry`, `BbuiJournalEntry` and the entries of `BbuiRecords` gain `redacted: BbuiRedacted | null`. With it set, `text` is null.
- A null `text` with a null `redacted` is one that a viewer may not read.
- `BbuiBoardEntry` gains nothing. Its `text` is null, and no page says more there.
- The removal is an entry of the new kind `removal`, with an id in `j-`. Its `action` is `Removed the text of a note by mlefevre`, its `text` the reason.

The README already tells scripts to accept an unknown kind, a new field and a null `text`. The new call is not among the seven that only grow within v1.

**The audit line:** `action="entry.redact"`, on the entry's nodes, with the message `n-12, 18 characters`: the id, and the length of the reason. When the database lost the write, the line names the id and no node.

## The database

Migration `0003_redaction` adds `redacted_by`, `redacted_at` and `redacted_reason` to `entries`, null for every entry there is. `text` stays `NOT NULL` and becomes empty.

### SQLite has to rewrite its file

An `UPDATE` leaves the old bytes in the pages it frees and in the WAL. I looked for removed texts in the bytes of `bbui.db` and `bbui.db-wal`, with SQLite 3.54.0 in Node 26, on the store's tables:

| What follows the update | What stays in the files |
|---|---|
| Nothing | The text |
| `PRAGMA wal_checkpoint(TRUNCATE)` | A long text, or a short one on a very long node set |
| The same, with `secure_delete` on since the database was created | Rarely the text: about 1 removal in 9,500, over a million random writes and removals. The bytes sit in the free space of a page, where no query sees them |
| The same, with `secure_delete` turned on later | Also one copy of the text, for about the first 20 entries |
| **`VACUUM`, then the checkpoint** | **Nothing, over 290,400 removals,** with `secure_delete` or without |

`secure_delete` is the obvious setting, and it is not enough: one password in 9,500 would stay, and nobody would know. So a removal ends with both steps, and BBUI does not set `secure_delete`:

- **`VACUUM`** writes the whole database again, from the rows that are there. It keeps its working copy in memory (`temp_store = MEMORY`): in a file, it would put the texts in `/tmp`, and fail where `/tmp` cannot be written (measured).
- **`PRAGMA wal_checkpoint(TRUNCATE)`** moves the WAL into the database and empties it. A plain checkpoint does not do: it leaves the WAL's bytes in place.

**What it costs.** `node:sqlite` is synchronous, so the server answers nobody meanwhile: 35 ms for a database of 17 MB, 156 ms for 90 MB, 594 ms for 360 MB, in memory, and more on a real disk. The WAL takes the size of the database on the disk for that time, and the process about as much more memory: from 47 to 85 MB for a database of 35 MB, to 233 MB for 180 MB. With too low a memory limit, BBUI would be killed at the removal, then at each start; that takes a database far larger than a site has. A site writes a few thousand entries a year and removes a text now and then: that is acceptable.

**It can be held back:** by a full disk, or by a reader (`bbui backup`, or a `sqlite3` left open in a transaction), which the checkpoint has to wait for. So BBUI does not wait:

- the removal is answered 200 in any case: it is saved, and no page shows the text;
- all of it runs with a busy timeout of 0, not the connection's 1 s, which would block the server;
- what did not pass is tried again whole every minute, with one log line when that begins, with its cause, and one when it has passed;
- **each try does three things, in this order:** the checkpoint, and it stops there if that does not pass; `VACUUM`; the checkpoint again, even if `VACUUM` failed. So a `VACUUM` only ever starts on an empty WAL, which holds one copy of the database at most: with a reader in the way, three `VACUUM` in a row made it 11, 22, then 33 MB for a database of 11 MB. And a `VACUUM` that runs out of room gives it back: without the last checkpoint, its WAL kept the disk full (measured);
- a start does the same when an entry has had its text removed: BBUI may have been killed between the commit and them, and opening the database clears nothing (measured). A site that never removed a text never pays for it.

### PostgreSQL

An `UPDATE` of PostgreSQL writes a new row and leaves the old one in the table's file, where no query sees it. I looked for a removed text in the files of PostgreSQL 15.20 and 18.6:

| After | In the table's files | In `pg_wal` |
|---|---|---|
| The removal | Still there | Still there |
| `VACUUM entries` | **It depends on where the row is.** Gone for a short text; still there for one of 300 bytes that was the last of the table | Still there |
| `VACUUM FULL entries` | Gone, unless an older transaction still needs the row (`VERBOSE` says so) | Still there |

- **Waiting for autovacuum is not an answer.** By default it takes 50 dead rows and a fifth of the table, and removals are nearly the only updates of `entries`. It is a plain `VACUUM` too.
- **BBUI does not run `VACUUM FULL` by itself.** It locks the table while it rewrites it, and it would still leave the WAL, its archives and the replicas, which belong to whoever runs PostgreSQL. The README gives the command, `VACUUM (FULL, VERBOSE) entries`, and says what it leaves.
- **PostgreSQL recycles `pg_wal` in its own time.** An archive of it keeps the text for as long as the archive is kept.
- **A server that logs its statements with their parameters** has the text in its log since the day it was written.
- **A `pg_dump` made after the removal is clean:** it reads rows, not files.

### How far it reaches

| Where | What becomes of the text |
|---|---|
| BBUI's pages and API | Gone, for every user |
| `bbui.db`, `bbui.db-wal` | Gone, once the `VACUUM` and the checkpoint have passed |
| `bbui.db.schema-*`, the copies made before an upgrade | Still there, until three newer copies replace them or someone deletes them |
| Backups, and what a restore set aside in `aside.*` | Still there. **Restoring one made before the removal brings the text back to the pages,** a return to the version before S4e included: it has to be removed again |
| PostgreSQL's table files | Still there until `VACUUM FULL entries` |
| PostgreSQL's WAL, archives, replicas and logs | Still there, for as long as the site keeps them |
| BBUI's log and `AUDIT` lines | It was never there |
| The address of the Journal tab, for whoever searched for the text | In that browser's history, and in the web server's log if the page was loaded with it. The README says to look for the note by its node or its author |
| The reason of the removal, if the admin wrote the secret again | Still there: it cannot be removed. The dialog warns about it |
| An action's reason that repeats it | Still there, in BBUI, in the pack and in Slurm. "Back to production" proposes the text of the last note or logbook entry as its reason, so a password in that note may have been sent with it |
| The blocks of a disk that a file no longer uses | Out of BBUI's hands |

The dialog says the short of it: change the password. The README has the table's substance, and how to delete the copies.

## Tests

- **The contract suite, on the three stores:** the record, the journal, the thread, the newest records and the board after a removal; each refusal, word for word; the second admin; a viewer's record without the reason; the search; the title of a return; the removal in no `last_updates`.
- **SQLite's files:** the bytes of both, after a removal, for a short text, one of 990 characters, and a short one on a node set of 5 KB; for one of the first entries of a table; after random writes and removals from a fixed seed, which fail with `secure_delete` alone; with a reader in the way, then gone; after a kill.
- **The pages:** the button for an admin only, in the four places; the dialog's text, its focus, a refusal, a conflict, a role lost; the line that stays, for an operator and a viewer.
- **In a browser:** the removal from a host's Journal and from the thread, by keyboard; axe on the menu and the dialog, dark and light, 1440 and 390 px.
- **In the image and the lab:** the removal over HTTP on a file, then the bytes of the data directory; a live site, where another user's page loses the text without a reload.

## My calls

1. **The removal is no update of its nodes,** as said above.
2. **Now says "note by mlefevre", not "Text removed".** Those words are there already, for an update with no text, and the row has no room for more. The thread, one click away, says the rest.
3. **The whole file is rewritten at each removal.** It is the one way that left nothing in every trial, and removals are rare.
4. **BBUI does not run `VACUUM FULL` on PostgreSQL by itself,** as said above.
5. **No way to remove a text from the command line.** The API does it, with the admin's login.

## Cosmos

Nothing blocks. `Comment` offers Reply, Edit and Delete and no place for a menu, so the thread puts its "…" at the end of the body. `Menu`, `Modal` and `Input` do the rest.
