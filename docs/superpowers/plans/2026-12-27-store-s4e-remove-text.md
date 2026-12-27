# "Remove text…" (S4e). Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An admin takes the text out of a note or a logbook entry, for good, and the entry says who did it, when and why.

**Architecture:** The rule is in `src/store/removal.ts`, called by the simulator and the server. The server overwrites the text and writes the removal in one transaction, then has the database drop the old bytes. The pages get one hook, `useRemoveText`, which gives the "…" of a line and the dialog.

**Tech Stack:** Node 26 (`node:sqlite`, SQLite 3.54), PostgreSQL 15 and 18, TypeScript, React, Cosmos (`Menu`, `Modal`, `Input`), Vitest, Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-27-store-s4e-remove-text-design.md`. Read it first: the words, the refusals and the measures are there, and this plan does not repeat them. Issue #133.

This plan was written on `91d456b`, before the last pull request of S4d (`2026-12-27-store-s4d-pages.md`, tasks 9 to 13) and before #347, which lets a note hold line breaks. Where it and `main` differ, `main` is right.

## Before starting

- S4d's third pull request and #347 are merged. This one ends #133.
- #347 shows a text on one line in some places (`onOneLine`): keep it in `titleOf`, `journalPage` and `HostActionDialogs`. S4d's third one makes `src/live/{store,records}.ts`: start from them as they are, and read the board again after a `Not confirmed` too.
- The next free migration is `0003`. If another took it, take the next one, and correct the schema numbers of task 7.
- These files were shared with other work when this was written. Look at the open pull requests again:

| Work | Files |
|---|---|
| #176, tables | `src/pages/operations/JournalTab.tsx`, `src/pages/host/` |
| #263, Loki | `src/pages/host/{JournalCard,JournalPage}.tsx`, `src/data/hostJournal.ts`, `src/live/index.ts` |

## Global Constraints

- One pull request, `feat(store): remove a text from the store`. It ends #133: its body says so with the keyword that `CLAUDE.md` asks for.
- `src/store/` reads no clock, draws no randomness, and imports from `src/data/` and itself only.
- Every rule passes `src/store/contract.ts` on the simulator, SQLite and PostgreSQL.
- A migration has no `BEGIN`, `COMMIT` or `PRAGMA`, and its two files have the same columns.
- A viewer never receives a text, nor the reason of a removal.
- No log line and no `AUDIT` line holds a text or a reason.
- An operator's screens do not change by a pixel: `make test-screens` finds no difference.
- Words on screen: exactly those of the spec.
- No fixed sleep in a browser test.

## Review Focus

1. **A node that left the cluster, or packs that are down:** the text goes all the same. Task 3.
2. **An odd id:** `n-7` when 7 is a logbook entry, `n-99999999999999999999`, `x`. A 404 each, never a 500. Task 3.
3. **A text of several lines or of 1000 four-byte characters:** the dialog shows all of it, and all its bytes go. Tasks 1 and 5.
4. **A text that SQLite moved from page to page before its removal:** no copy is left in the files, nor in a backup made just after. Task 1.
5. **The journal turns a page, or the role changes, while the dialog is open:** the dialog never points at another entry. Tasks 5 and 6.

## Files

| File | What it does |
|---|---|
| `server/db/migrations/0003_redaction.{sqlite,pg}.sql` (new) | Three columns on `entries` |
| `server/db/{database,sqlite,postgres}.ts` | `forgetOverwritten`: the old bytes leave the files |
| `server/db/repository.ts`, `server/main.ts` | One entry by its id, and its text overwritten; the old bytes dropped at a start that needs it |
| `src/store/removal.ts` (new) | The checks, and the removal's entry |
| `src/store/{entries,roles,reads,board,operations,contract}.ts` | `removed` on an entry, `needAdmin`, what each read gives, the operation |
| `src/data/{wire,model,journalKinds,hostJournal,production,source,storeHttp}.ts`, `src/data/normalize/bbui.ts` | The wire, the model, the call |
| `src/sim/{bbui,store,index}.ts`, `src/live/{store,records}.ts` | The simulated store, the live one's action, and Now's records |
| `server/store/store.ts`, `server/http/api.ts` | The operation on the database, and its route |
| `src/components/{useRemoveText,RemoveTextDialog,RemovedText}.tsx` (new) | The "…", the dialog, the words that take the text's place |
| `src/pages/host/{JournalLines,TodoCard,HostActionDialogs}.tsx`, `src/pages/operations/{JournalTab,Thread}.tsx`, `src/app/role.ts` | Where they show |
| `docker/db-image.sh`, `lab/tests/`, `tests/e2e/` | The image, the lab, the browser |
| `README.md`, `CLAUDE.md` | What changes for a site |

---

### Task 1: the database forgets what it overwrites

**Files:**
- Modify: `server/db/database.ts` (`Database`, `openDatabase`), `server/db/sqlite.ts` (`serve`, `prepare`, `openSqlite`), `server/db/postgres.ts` (the object `openPostgres` returns)
- Test: `server/db/sqlite.test.ts`, `server/db/pg/postgres.pg.ts`, `server/db/testing.ts` (`createOpener` takes the lines in a `logs` array it gives back, and passes `log`), `server/db/repository.test.ts` (its literal `Database`)

**Interfaces:**
- Produces, on `Database`:

```ts
/**
 * Takes what the committed writes have overwritten out of the database's own files. Resolves in any
 * case: what is held back is tried again until it passes. PostgreSQL does nothing.
 */
forgetOverwritten(): Promise<void>;
```

- `openSqlite(path, options: OpenOptions & { log(line: string): void })`, as `openPostgres` has it.
- `FORGET_RETRY_MS = 60_000`, exported by `sqlite.ts`.

- [ ] **Step 1: Write the failing tests** in `sqlite.test.ts`. A helper `holds(marker)` says which of `bbui.db` and `bbui.db-wal` have it in their bytes.
  - `an overwritten text leaves both files`, in the store's `entries`, with 200 rows on each side: a marker alone; 990 characters made of the marker; 1000 characters of four bytes with the marker at the end; a marker with 5 KB of `hosts`; and a marker in the 10th row of the table. Each checks first that `holds` finds it, then that it finds nothing after an `UPDATE` and `forgetOverwritten()`.
  - `after random writes and removals, no removed text is left`: from a fixed seed, 300 notes, then 400 rounds that each add a note one time in three, remove the text of a random one, add the removal's entry, and call `forgetOverwritten()`. Texts of 8 to 240 bytes, node sets of 4 to 60, reasons of 10 to 80, a marker of its own in each text. No removed marker is in the files at any round. **Choose the seed first:** with `secure_delete = ON` and the checkpoint alone in place of `forgetOverwritten()`, about one seed in 17 leaves a text. Take the first that does, and say so in a comment.
  - `a backup made after it does not hold the text`, with `backupSqlite`.
  - `a reader in the way does not hold up the server`: a second connection in a read transaction. `forgetOverwritten()` resolves, one line is logged, a write passes meanwhile. After three retries (fake timers), the WAL is not larger than after the first try. After the reader's `COMMIT` and one retry, the marker is gone, the WAL is empty and a second line is logged.
  - `a second removal while the first is held back` leaves one timer and one line, and does not make the WAL larger by a copy of the database; once the reader has gone, one retry clears both markers.
  - `a VACUUM that fails gives its room back`: with `PRAGMA max_page_count` or a small volume (`SMALL_VOLUME`), whichever makes `VACUUM` fail once the WAL has grown, the WAL is empty after the try, a note can still be written, and the line has the cause.
  - `an error is said as such`: the line has its cause, and does not speak of another program.
  - `closing`: with a retry waiting, or with a call still in the queue behind `close()`, `close()` resolves, nothing is logged and no timer is left.
  - In `postgres.pg.ts`: `forgetOverwritten()` resolves.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run server/db/sqlite.test.ts`. Expected: FAIL, `forgetOverwritten is not a function`.
- [ ] **Step 3: Implement.** `VACUUM` and `PRAGMA wal_checkpoint(TRUNCATE)`, in the queue of `serve` (`inTurn`), never inside a transaction, where SQLite refuses them.
  - `PRAGMA busy_timeout = 0` and `PRAGMA temp_store = MEMORY` before, both back to what they were after, in a `finally`. `temp_store` is not optional: `VACUUM` would write its copy in `/tmp`, and with a read-only root and no `/tmp` it fails with `disk I/O error` (measured).
  - The checkpoint has passed when its row has `busy` 0. A `busy` of 1 and an error of either step both mean "try again".
  - Each try, in this order: the checkpoint, and nothing more if it does not pass; `VACUUM`; the checkpoint, even if `VACUUM` failed. It is done when all three have passed, else the whole is tried again. One fact to keep: it is due.
  - The retry is one `setTimeout`, with `unref()`. `close` clears it, and a call that comes after `close` does nothing.
  - The lines, with the file's own name: `a removed text may still be in bbui.db or bbui.db-wal: another program reads the database. BBUI tries again every minute`; for an error, the same with its cause, on one line, in place of `another program reads the database`; then `the removed texts have left bbui.db and bbui.db-wal`.
- [ ] **Step 4: Run** the same, then `./devctl run pnpm vitest run server/db/repository.test.ts` and `./devctl run pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): drop overwritten texts from the SQLite files`.

### Task 2: an entry whose text was removed

**Files:**
- Create: `src/store/removal.ts`, `src/store/removal.test.ts`
- Modify: `src/data/wire.ts`, `src/data/model.ts`, `src/data/normalize/bbui.ts`, `src/data/journalKinds.ts`, `src/store/{entries,roles,reads,board}.ts`
- Modify, as S4d left it: `src/live/records.ts`
- Test: `src/store/{roles,reads,board}.test.ts`, `src/data/normalize/bbui.test.ts`, `src/data/journalKinds.test.ts`, `src/live/records.test.ts`

**Interfaces:**
- Produces, on the wire: `BbuiRedacted` as in the spec; `redacted: BbuiRedacted | null` on `BbuiNote`, `BbuiLogbookEntry`, `BbuiJournalEntry` and the records of `BbuiRecords`; `text: string | null` on the last two.
- Produces, in the model: `Removed = { by: string; at: number; reason: string | null }`; `removed: Removed | null` on `HostNote`, `LogbookEntry` and `JournalEntry`, whose `text` is then `''`.
- Produces, in the store:

```ts
// entries.ts: StoreEntry gains the kind 'removal' (id prefix `j`), and
/** Who removed its text, which is then empty. */
removed?: { by: string; at: number; reason: string };

// roles.ts: throws `forbidden`, "admin level needed, jdoe is operator"
export function needAdmin(who: Identity): void;

// removal.ts: the entry and the reason to keep, trimmed; or throws the first refusal of the spec
export function checkRemoval(
  entry: StoreEntry | undefined,
  id: string,
  reason: string
): { entry: StoreEntry; reason: string };
/** "Already removed by alice": what the store refuses with, and what the page compares. */
export function alreadyRemovedBy(name: string): string;
export function removalEvent(
  entry: StoreEntry,
  reason: string,
  by: string,
  at: number
): Omit<StoreEntry, 'id'>;
```

- [ ] **Step 1: Write the failing tests.**
  - `removal.test.ts`: each refusal of the spec's table with its kind and its words, in its order (a claim with a blank reason is refused as a claim; an entry already removed with a blank reason, for the reason); the event of a note and of a logbook entry has the nodes of the entry, `kind: 'removal'`, `text` the reason, and the `action` of the spec.
  - `reads.test.ts`: `hostRecord` for an operator gives `text: null` and `redacted` whole, for a viewer the same with `reason: null`; a logbook entry keeps its part, serial and ticket for an operator; an entry that was not removed has `redacted: null`, for a viewer too. `journalPage` finds the entry by the reason and not by the old text, and `chip: 'actions'` finds the removal. `newestRecords` still gives the entry.
  - `board.test.ts`: a removal is in no `last_updates`, and the entry under it is; `titleOf` skips a removed logbook entry for the note under it, and falls back on the return's own text; `since_last_visit.notes` does not move.
  - `normalize/bbui.test.ts`: a removed note is kept, with `text: ''` and its `removed`; a null text with no `redacted` is kept as today, with `removed: null`; a `redacted` whose time does not parse still removes: `at` is then the entry's own time.
  - `live/records.test.ts`: the newest record of a host in maintenance was removed: Now's record step stays done, and the record has `removed`.
  - `journalKinds.test.ts`: `removal` goes under `actions`, with the badge `Removal`, and its label is its action.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/store src/data/normalize src/data/journalKinds.test.ts src/live/records.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** One function in `reads.ts` makes `redacted` for all four, given whether the reader reads texts. `buildBoard` skips the removals in the loop of `last_updates` only. The new fields have no default: the compiler finds each fixture. Correct the comments that this makes false: `last_updates` in `wire.ts` and `lastUpdates` in `model.ts` (the newest entry, but for a removal), the kinds listed in both, and the roles at the top of `roles.ts`.
- [ ] **Step 4: Run** the same, then `./devctl run pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(store): describe an entry whose text was removed`.

### Task 3: the operation, on the three stores

**Files:**
- Create: `server/db/migrations/0003_redaction.sqlite.sql`, `server/db/migrations/0003_redaction.pg.sql`
- Modify: `src/store/{operations,contract}.ts`, `src/sim/{bbui,store}.ts`, `server/db/repository.ts`, `server/main.ts`, `server/store/store.ts`, `server/http/api.ts`, `src/data/storeHttp.ts`, `server/testing/store.ts`
- Test: `src/store/contract.ts`, `server/db/repository.test.ts`, `server/db/pg/repository.pg.ts`, `server/store/store.test.ts`, `server/http/{api,live}.test.ts`, `src/data/storeHttp.test.ts`, and what names schema 2, tests and README (`git grep -n "schema: 2\|schema 2\|\"schema\":2"`)

**Interfaces:**
- Consumes: tasks 1 and 2.
- Produces:

```ts
// StoreOperations. `POST /api/v1/entries/<id>/redact`: admin
removeText(id: string, reason: string): Awaitable<void>;
// Reads: undefined for an id that is none's
entry(id: string): Promise<StoreEntry | undefined>;
// Repository: whether an entry has had its text removed
hasRemovedText(): Promise<boolean>;
// Writes: empties the text, and keeps who, when and why
removeText(id: string, removed: NonNullable<StoreEntry['removed']>): Promise<void>;
// ServerStore
removeText(who: Caller, id: string, reason: string): Promise<StoreEntry>;
```

- [ ] **Step 1: Write the failing contract cases,** with `ALICE: Identity = { user: 'alice', role: 'admin' }`, added to the accounts of `server/testing/store.ts`:
  - `an admin removes the text of a note: the note stays, and says who, when and why`, on two nodes: both records, the journal, the thread and `records` have `text: null` and the same `redacted`; author, time and nodes are as before.
  - `a logbook entry keeps its part, serial and ticket`.
  - `the removal is an entry of its own, and no update of the nodes`: newest in the journal, under `actions`, on the same nodes, by alice; `last_updates` still has the note, with `text: null`.
  - `the search finds the reason, not the text`.
  - `a return is titled by the next record that has a text`.
  - `a viewer reads who and when, not why`.
  - `removes nothing for an operator, a viewer, an unknown entry, another kind, a bad reason or a text already removed`: the refusals of the spec, and after each the revision and the journal have not moved. The unknown entries: `n-999999`, `x`, `n-99999999999999999999`, and the id of a logbook entry written with `n-`.
  - Add the write to `every write moves the revision`.
- [ ] **Step 2: Write the failing tests of the server.**
  - `store.test.ts`: the text goes though the packs are down, and though the node has left the list; two removals at once give one 200 and one conflict; `forgetOverwritten` is called once, after the commit, and not after a refusal; the bytes of the text are in neither file.
  - `api.test.ts`: 200 with the note or the logbook entry; the audit line of the spec; the line of a write the database lost has the id, no node and no reason; `GET` on the path is a 405 with `Allow: POST`; a missing `reason` is a 400.
  - `live.test.ts`: an operator gets a 403 and an `AUDIT` line with `result="refused"`.
  - `storeHttp.test.ts`: `removeText` sends `POST entries/n-12/redact` with the reason; a 200 with another id is `Unconfirmed`; a 409 is a `StoreError` of kind `conflict`.
  - `main.test.ts`: a start on a database with a removed text whose bytes are still in the files (written with `node:sqlite`, no `forgetOverwritten`) clears them; a start on one with no removed text does not rewrite the file; a `hasRemovedText()` that fails does not stop the start.
  - `repository.test.ts` and `repository.pg.ts`: an entry read back after `removeText`; a database at schema 2 with a note migrates to 3 and keeps it.
- [ ] **Step 3: Run** `./devctl run pnpm vitest run src/sim/store.test.ts`, then the same with `server/http/store.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement.**
  - The migration: three `ALTER TABLE entries ADD COLUMN`, `redacted_by TEXT`, `redacted_at INTEGER` (`BIGINT` for PostgreSQL), `redacted_reason TEXT`, under a comment that says what they hold and that `text` is then empty.
  - `entry(id)` takes at most 15 digits, so that no number is rounded and PostgreSQL gets none out of range, and compares the id it built from the row with the one asked.
  - `ServerStore.removeText`: `needAdmin`, then one `repository.write` (read, `checkRemoval`, `removeText`, the event through `add`), then `repository.forgetOverwritten()`, which `Repository` passes on from the database. It does not go through `writeOn`, which asks the packs.
  - `server/main.ts`: once the repository is made, `forgetOverwritten()` when `hasRemovedText()`. If that read fails, one log line, and BBUI serves all the same.
  - `api.ts`: a second pattern beside `HOST_PATH`, for `/entries/<id>/redact`; `level: 'admin'`; `audited` takes what to name in the message of a lost write.
  - In the simulator, the entry is replaced in the list, not changed in place: a snapshot may hold it.
- [ ] **Step 5: Run** `./devctl run pnpm vitest run src/sim/store.test.ts`, then, under the machine's lock, `./devctl run pnpm vitest run server src/store src/data`, then `make test-pg`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(store): remove a text, on the simulator and the server`.

### Task 4: the data the pages read

**Files:**
- Modify: `src/data/source.ts` (`StoreActions`), `src/sim/index.ts`, `src/live/store.ts` (`actions`), `src/data/hostJournal.ts`, `src/data/production.ts`, `src/app/role.ts`
- Test: `src/sim/index.test.ts`, `src/live/store.test.ts`, `src/data/{hostJournal,production}.test.ts`, `src/app/RoleProvider.test.tsx`, which compares whole values

**Interfaces:**
- Consumes: `removeText(id, reason)` of `StoreOperations`, `Removed`.
- Produces:
  - `StoreActions.removeText(id: string, reason: string, user: string): Promise<void>`
  - `JournalLine.stored: { id: string; hosts: string[]; removed: Removed | null } | null`: the entry of a note or a logbook line, null for an event
  - `ProductionRecord.removed: Removed | null`
  - `RoleValue.canRemoveText: boolean`: an admin, on a source that has BBUI's store

- [ ] **Step 1: Write the failing tests.**
  - `sim/index.test.ts`: as an admin, at the moment the promise resolves, `hostDetail` has the note with `removed` and no text; as an operator, it rejects with `admin level needed, jdoe is operator`.
  - `live/store.test.ts`: the write settles after the board is read again, as the others do.
  - `hostJournal.test.ts`: a removed note is still a line, in `all` and `notes`; `stored.hosts` is the whole set when `set` is null too.
  - `production.test.ts`: a removed note still does the record step, and the record carries `removed`.
  - `RoleProvider.test.tsx`: `canRemoveText` for an admin with `CAN_STORE`, not for an operator, nor for an admin without a store.
- [ ] **Step 2: Run** those files, one at a time. Expected: FAIL.
- [ ] **Step 3: Implement.** In `src/sim/index.ts`, `removeText` runs with the role of `identity`, not through `as`, which makes everyone an operator.
- [ ] **Step 4: Run** the same, then `./devctl run pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(data): remove a text through the source`.

### Task 5: the button, the dialog, and a host's Journal

**Files:**
- Create: `src/components/useRemoveText.tsx`, `src/components/RemoveTextDialog.tsx`, `src/components/RemovedText.tsx`, `src/components/useRemoveText.test.tsx`
- Modify: `src/pages/host/JournalLines.tsx`, `src/pages/host/TodoCard.tsx`, `src/pages/host/HostActionDialogs.tsx`
- Test: `src/pages/host/{Journal,TodoCard,HostActionDialogs}.test.tsx`

**Interfaces:**
- Consumes: task 4, `useFormWrite`, `focusIsLost`, `focusHeading`, `focusPageHeading`.
- Produces:

```ts
export interface RemovableEntry {
  id: string;
  kind: 'note' | 'logbook';
  text: string;
  hosts: string[];
  by: string;
  at: number;
}
/** `fallback` takes the focus when the "…" has gone with the text; by default, the page's heading. */
export function useRemoveText(fallback?: RefObject<HTMLElement | null>): {
  /** The "…" of an entry that still has its text; null for whoever cannot remove it. */
  menuOf(entry: RemovableEntry): ReactNode;
  /** The dialog, while one is open: once, beside the list. */
  dialog: ReactNode;
};
/** "Text removed by jdoe, <when>: it held a password", in italics. */
export function RemovedText(props: { removed: Removed; when: ReactNode }): ReactNode;
```

- [ ] **Step 1: Write the failing tests** in `useRemoveText.test.tsx`, on the simulator with an admin:
  - no button for an operator, nor for a viewer; for an admin, its name is `More on the note by mlefevre, 08:40`, and its menu has `Remove text…` alone;
  - the dialog has the title, the text with its line breaks, the author, the whole set and the age, both sentences, and the focus in Reason; for a logbook entry, its own title and sentence;
  - `Remove text` is disabled while the reason is blank, over 1000 characters or on two lines;
  - on success: one call with the entry's id and the trimmed reason, the toast `Text removed`, the dialog closed, and the focus on the fallback;
  - `Cancel`, with two entries on the page: the focus is back on the "…" of the entry it was opened on;
  - refused as `invalid`: still open, with the reason; refused as `conflict`: the toast says `Already removed by alice`, and it closes; the same with the user's own name: `Text removed`, and it closes; `Unconfirmed`: `Not confirmed`, still open;
  - while it sends, the field is read only and the button disabled;
  - the role goes from admin to operator: the dialog closes and sends nothing;
  - the list renders again without the entry: the dialog keeps the entry it was opened on.
- [ ] **Step 2: Write the failing tests of the host page.**
  - `Journal.test.tsx`: an admin has one "…" per note and logbook line, none on an event nor on a removed line; a removed line reads as the spec says, keeps its author and its fields, and has no reason for a viewer.
  - `TodoCard.test.tsx`: `Written 25 min ago by mlefevre, text removed by jdoe`.
  - `HostActionDialogs.test.tsx`: "Back to production" opens with an empty reason and no hint when the record was removed.
- [ ] **Step 3: Run** `./devctl run pnpm vitest run src/components/useRemoveText.test.tsx`, then each file of `src/pages/host` above. Expected: FAIL.
- [ ] **Step 4: Implement.**
  - The trigger is Cosmos's `Menu.Trigger` with the horizontal `Ellipsis`, as the mockup draws it (`RowActionsMenu` has a vertical one), and `Menu.Item` with `intent="danger"` and `Trash2`.
  - `JournalLines` calls the hook itself, so that the Overview's card and the Journal section both have it. The "…" follows the time, inside its cell, also when the cell moves under the text in a narrow container.
  - The dialog is `RemoveTextDialog`, on `Modal` as `NoteDialog` is. The reason is a one-line `Input`, `required`, checked by `validateReason(reason, STORE_TEXT_MAX)`. The text is `whitespace-pre-line wrap-anywhere`, in a box that scrolls past 12 lines, so that the buttons stay on a phone.
  - The hook keeps the "…" of the open entry, and gives `Modal` a `returnFocus` that is this button while it is in the page, else the fallback, as `IssuePanel` does (`open`).
  - A conflict is seen in the write given to `useFormWrite`, which still rejects so that the toast is the gate's. The one with the user's own name (`alreadyRemovedBy(user)`) resolves instead: an earlier try had passed.
- [ ] **Step 5: Run** the same. Expected: PASS.
- [ ] **Step 6: Commit** `feat(host): remove the text of a note or a logbook entry`.

### Task 6: Operations

**Files:**
- Modify: `src/pages/operations/JournalTab.tsx`, `src/pages/operations/Thread.tsx`, `src/app/time.ts`
- Test: `src/pages/operations/{JournalTab,IssuePanel,ItemsTable}.test.tsx`, the test of `src/app/time.ts`

**Interfaces:**
- Consumes: `useRemoveText`, `RemovedText`.
- Produces: `formatDayTime(t: number, timeZone: string | undefined): string`, `11 Dec 08:59`, whatever the day, with `zoneSuffix` as the other formats have.

- [ ] **Step 1: Write the failing tests.**
  - `JournalTab.test.tsx`: an admin has a "…" on notes and logbook entries only; an operator has no such column; a removed note reads `Text removed by jdoe, 11 Dec 08:59: it held a password` after its nodes, and a logbook entry has its part, serial and ticket after that; the removal reads `Removed the text of a note by mlefevre: it held a password`, with the badge `Removal`; the page turns while the dialog is open, and the removal goes to the entry it was opened on.
  - `IssuePanel.test.tsx`: the same in the thread, with `08:59`; the dialog opens over the panel; after it, the panel is still open and the focus is on the heading `Thread`.
  - `ItemsTable.test.tsx`: a last update that was removed reads `25 min ago: note by mlefevre`.
- [ ] **Step 2: Run** each file. Expected: FAIL, but for `ItemsTable`, which holds the words the board gives already.
- [ ] **Step 3: Implement.** In the tab, `renderRowAction` of `DataTable`, given for an admin only: with none, the column is not there. The dialog is rendered beside the table, not in a cell. In the thread, the "…" is at the end of the comment's body, on the line of its text.
- [ ] **Step 4: Run** the same, then, under the machine's lock, `./devctl run pnpm vitest run src/pages src/components src/app`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(operations): remove a text from the journal and the thread`.

### Task 7: the image, the lab, the docs, the looks

**Files:**
- Modify: `docker/db-image.sh`, `lab/tests/{store,relay}.test.ts`, `lab/tests/browser/store.spec.ts` (S4d's), `tests/e2e/{operations,axe}.spec.ts`, `README.md`, `CLAUDE.md`

- [ ] **Step 1: The image.** In `docker/db-image.sh`, on the SQLite container: write a note with a marker, check that the bytes of the data directory have it, remove it as alice, check that neither `bbui.db` nor `bbui.db-wal` has it, and that the note is still on the record. The schema is 3 in the four lines that name it. Look into `bbui.db` and `bbui.db-wal` by name: a backup made earlier in the script keeps its own copy.
- [ ] **Step 2: The lab.** Over HTTP: alice removes a note, jdoe gets a 403, the `AUDIT` line has no text. In a browser: alice removes a note from a host's Journal, and jdoe's page, open on the thread of that node, loses the text without a reload.
- [ ] **Step 3: End to end on the demo.** As the admin, by keyboard alone: the "…", the menu, the reason, Enter, then the line that stays, on a host's Journal and in a thread. `axe` on the open menu and the open dialog, dark and light, at 1440 and 390 px. The role lives in memory: switch it with `switchRole`, and go on in the app, not with `goto`.
- [ ] **Step 4: Docs.**
  - README, a section "Removing a text" after "Backups": who, from where, what stays; the table "How far it reaches" of the spec, in sentences; how to delete the copies (`bbui.db.schema-*`, `aside.*`) once the new version is trusted; that a backup restored brings the text back; what to run on PostgreSQL, with the command of the spec.
  - README, the same section: look for the note by its node or its author, since a search for the text itself puts it in the address.
  - README, the same section: what a removal costs on SQLite (a pause, and the size of the database in free disk and in memory), and the log line that says it is held back.
  - README, "Upgrades": schema 3 adds who removed a text. Going back to an earlier version restores a copy that holds every text removed since: they are on the pages again, and have to be removed again after the next upgrade. The copy made by this upgrade holds every text written before it.
  - README, the roles: an admin may remove a text. The API: null is now what an operator reads too, for a text that was removed; the `removal` kind; the `entry.redact` line.
  - `src/data/wire.ts`: the route in the table of the writes, and the comments that say "A later BBUI".
  - CLAUDE.md: `removal.ts` in the list of `src/store/`.
- [ ] **Step 5: Screenshots,** with `reducedMotion: 'reduce'`, at 2560 and 390 px, dark and light: a host's Journal with the menu open, the dialog, the line that stays, the Journal tab, the thread. Beside `q1-remove-text.png` and `phones.png`, at the same width. A difference that is not in the spec goes to me before the merge.
- [ ] **Step 6: Run** `make check`, `make test-pg`, `make test-e2e`, `make test-e2e-image`, `make test-screens` and `make lab-test`. Expected: PASS, no pixel differs.
- [ ] **Step 7: Commit** `test(store): remove a text in the image, the lab and the browser`, and the docs apart, `docs(store): say what removing a text does and does not do`.

## Before the pull request

1. Merge `origin/main`, then the checks of task 7 again.
2. `dist-server/bbui.js` contains no `react`.
3. A review of the whole branch, a security review of the server's part (the level, the audit line, the bytes left), then Base BBUI's.
4. The body says that it migrates the database to schema 3, that a site gets a copy first, and that this copy holds the old texts.
5. After the merge, rebuild the demo.

## What S4e leaves

| What | Where it goes |
|---|---|
| The reason of an action or of a plan | Nowhere: the packs and Slurm have it too |
| A secret written again in the reason of a removal | Nowhere: the dialog warns about it |
| A comment on an alert | It will be a note, so it has "Remove text…" from the start |
| `VACUUM FULL` by BBUI on PostgreSQL | Only if a site asks |
| A place for a menu in Cosmos's `Comment` | An issue there, if a second need comes |
