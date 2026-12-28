# The store on a live site (S4d)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On a live site, the pages read and write BBUI's own store: claims, notes, the logbook, the journal, the handover band and the first-seen times.

**Architecture:** The board joins the live poller, every 10 s, behind its tag. The journal, the thread and the hosts' records are asked when a page needs them. A write settles once the board has been read again, so the screen already shows it. Pages keep one question, `can`, and learn a second: has the store answered yet.

**Tech Stack:** React 19, TypeScript, Vitest, Playwright, the lab, Node's `http`, SQLite and PostgreSQL. No new dependency, no migration.

**Spec:** `docs/superpowers/specs/2026-12-15-bbui-store-design.md`, sections 6, 14 and 15, and `docs/superpowers/specs/2026-12-22-real-sources-design.md`, section 1. This is S4d of `2026-12-23-store-s4-api.md`. Issue #133 and its last two comments. Where this plan and `main` differ, `main` is right: it was written on `a55b279`.

## The two points measured first

### The board's `last_updates`

Today it is an object by host, and each host repeats the whole entry with its folded set. Every open page reads it every 10 s, and gets a full one at least once a minute, since the tag holds the minute.

I compared three shapes on the real `buildBoard` and `fromBbuiBoard`. Size of the answer, plain and gzipped:

| What was written | A, by host, today | B, each entry once with its whole set | C, each entry with its own nodes only |
|---|---|---|---|
| One note on 1000 contiguous nodes | 230 KB, 3 KB gzipped | 0.4 KB | 0.4 KB |
| One note on 1000 scattered nodes | 5.1 MB, 37 KB | 5.3 KB, 2 KB | 5.3 KB, 2 KB |
| One note on 4000 scattered nodes | 79 MB, 594 KB | 20 KB, 8 KB | 20 KB, 8 KB |
| 1000 notes of one node each | 225 KB, 12 KB | 217 KB, 9 KB | 217 KB, 9 KB |
| 200 notes, each on 400 random nodes of 2000 | 4.2 MB, 58 KB | 63 KB, 20 KB | 16 KB, 5 KB |
| 500 notes on nested sets of 1000 nodes | 3.3 MB, 30 KB | 1.9 MB, 19 KB | 112 KB, 6 KB |

Gzip hides the size on the wire, not in the server, which builds the text, nor in the page, which parses it.

**Chosen: C, a list of entries, each with the nodes it is the newest update of, and no others.** A node appears once in the whole list, so the size follows the number of nodes, whatever was written. B is as small in the common case, but it still repeats a node for each entry that covers it: the last row.

```ts
/** The newest entry on each node in the last 7 days. `hosts` has the nodes it is the newest on. */
last_updates: BbuiBoardEntry[];
```

The pages' model, `Board.lastUpdates` by host, stays. v1 may change: no release has live mode yet (the last tag is v0.1.1), and the only readers are this repository's.

### The node set in an address

`GET /journal` and `GET /thread` take 2048 characters of node set. Raising the limit only moves the wall:

| Scattered nodes | Folded | In an address, as the browser's `URLSearchParams` encodes it | With commas and brackets left as they are |
|---|---|---|---|
| 400 | 2002 | 2905 | 2103 |
| 450 | 2252, a 400 today | 3255 | 2353 |
| 1000 | 5002 | 7105 | 5103 |
| 1600 | 8002 | 11,305 | 8103 |
| 2000 | 10,002 | 14,105 | 10,103 |

Apache refuses a request line over 8190 characters (measured on 2.4.72: 8191 passes, 8200 is a 414) and Node a head over 16 KiB (431). So the best address stops at about 1600 scattered nodes, where a node set may have 10,000. A site may also have a proxy of its own before them.

**Chosen: the pages ask by POST, with the set in the body.** Prometheus does the same with its queries, for the same reason. A body takes 1 MiB, and `expandBody` already bounds what it expands to.

| Call | Body | Answer | Who |
|---|---|---|---|
| `POST /api/v1/journal/search` | `{ q, chip, hosts, by, plan, since, offset, limit }`, the names of `GET /journal`, all optional as there | 200, `BbuiJournalPage` | Operator |
| `POST /api/v1/thread/search` | `{ hosts, since }` | 200, `BbuiThread` | Operator |

- `POST /journal` cannot be the search: it records an action.
- They write nothing: no audit line, and the revision does not move. `checkRequest` (`server/auth/check.ts`) prints an `AUDIT` line for any POST it refuses, which would make a viewer's search look like a refused write. So the route says that it reads, and a refusal of it prints none. The JSON rule stays.
- `GET /journal` stays as it is, with its 2048 characters: the README shows it to scripts. `GET /thread` goes: the README says it is for BBUI's own pages, and they no longer call it.

## S4d is three pull requests

One would touch about 60 files, on the server, in the pages and in the live source. Each of these leaves a working app:

| PR | Title | Waits on | Tasks |
|---|---|---|---|
| S4d-1 | `feat(server): bound what the store's reads send` | Nothing | 1 to 4 |
| S4d-2 | `refactor(operations): say what the store has not answered` | S4d-1 | 5 to 8 |
| S4d-3 | `feat(live): show the store on a live site` | S4d-2 | 9 to 13 |

- **S4d-1** is the server, the wire and its client. The demo's pages do not change.
- **S4d-2** prepares the pages, tested with a source that is late, silent or refusing. The demo does not change by a pixel.
- **S4d-3** connects them. It is the one with something to look at.
- All three say `Refs #133`. The issue stays open for S4e.

## Decisions

I settled the first four on 2026-12-27, and approved the plan with them. The others are choices of detail made while writing it.

1. **Three pull requests**, as above, one subagent per task and a review after each.
2. **"Back" stays hidden until #264, and the band says what it knows.** Now's Back counter, the Overview's "Back in production today" and the band's returns come from End maintenance and Resume sent through BBUI. Its "maintenances started" come from there too. On a live site nobody can send them from BBUI yet, so all would say 0 on a day when twenty nodes came back. They need `can.store && can.actions`. Without `can.actions`, the band with no news reads **"No new issue or note since your visit"** ("in the last 24 hours" with no visit), not "Nothing new".
3. **When BBUI cannot tell whether a write was saved, it says so.** Today every failure says "Not saved", which is wrong when the answer was lost: the reader writes the note again, and it is there twice. The new toast is a warning: **"Not confirmed"**, "BBUI got no clear answer. It may have been saved: check before you try again."
4. **A dialog can still be closed while it sends.** The write is out and cannot be called back, so the toast says how it ended even after the dialog has gone. Its fields are read only meanwhile: what is typed then would be lost.
5. **What counts as refused.** BBUI's own JSON with an `error`, unless its status is 500 or it says `unconfirmed: true`. A login refused, too: it is checked first. Anything else is not confirmed: the time limit, a connection cut, a proxy's page whatever its status, a success that is not the one the operation expects. Task 4 has them all. `unconfirmed` is new in the 503 of `CommitUnknown`, the one 503 after which the write may be there.
6. **A write waits for the screen, 5 s at most.** Once it is answered, the board is read again, then the records of the hosts watched, then the snapshot comes out, and the write settles. One limit of 5 s covers the three: past it, or when one fails, what has come is shown and the write resolves all the same, since it did go through. An unconfirmed write does the same, then rejects.
7. **A write has 20 s.** In an ordinary outage the server gives up before: 5 s for the host list, then about 9 s for a database that is dead. Nothing guarantees it. The limit on a slow database is by statement, 2.5 s, and a claim can have eight; the queue of the logins and that of the browser's connections come on top. Past 20 s the write may still go through, and "Not confirmed" says so.
8. **The record of a host is read when the board's revision has moved,** and when a page opens. No period of its own: nothing else can change it.
9. **The hosts in maintenance make one read, not a hundred.** Now needs, for each, the newest note or logbook entry, to tick "Write down what was done". On 20,200 entries in SQLite, a hundred records one by one take 595 ms and 3.2 MB. One read of the newest of each takes 29 ms and 8 KB. So `POST /api/v1/records/search`, `{ hosts }`, operator.
10. **A claim always comes from the board,** on the host page as well, so the page and Now never disagree.
11. **Connections.** The store's reads go one at a time, on the connection that plan 3 leaves to Alertmanager and `/me`. A write does not wait in that queue, nor do the reads that follow it (decision 6): a journal that hangs would use up their 5 s, and the toast would say it is done over the old screen. Known limit: over HTTP/1.1, when Prometheus, Alertmanager and a pack hang together, the browser's six connections are taken for about 30 s, and a write can reach its limit without having left. It then says "Not confirmed", which stays true.
12. **A store that has not answered is not an empty store.** `reads.board` and `HostDetail.reads.store` say so. Until the board's first answer: "No answer yet from BBUI's store", no "nobody", no Take it, no band. Once it has answered and goes silent, the last board stays and the banner names BBUI's store.
13. **"Nothing new since your visit" only when BBUI could tell.** While a source that Now reads has no fresh data, the band says the same as the empty table: "Supervision has no fresh data since 08:50".
14. **The "Demo" badge shows in the demo only,** as section 15 of the spec says.

## Global Constraints

- Everything under "Global Constraints" in `2026-12-24-real-sources-packs.md` that is not about one pull request.
- The demo does not change: `make test-screens` finds no difference, on each of the three.
- `src/store/` reads no clock and imports from `src/data/` and itself only. Every rule passes `src/store/contract.ts`, on the simulator, SQLite and PostgreSQL.
- A viewer never receives a text, and sends no request to a route of the operator level.
- A source that does not answer never reads as zero, as empty or as "all is well".
- `can.actions`, `can.silences` and `can.routing` stay false on a live site.
- `src/live/` reads the clock and the timers through its `Clock`.
- No fixed sleep in a browser test.

## Review Focus

1. **A board read that left before a write and ends after it** must not put the old board back. Task 9.
2. **A journal or a host's record that hangs** must hold no write past 5 s, nor keep the new board off the screen. Task 10.
3. **A write whose answer is lost** must not read "Not saved", and must not be sent again by BBUI. Tasks 4 and 5.
4. **Two pages open at once:** a first-seen report must not move the revision of a board that already has its keys, or each page would answer the other without end. Task 12.
5. **From Now to the page of a host in maintenance:** its Journal must not show the one entry that Now has as if it were all. Task 11.

## Who else edits these files

| Session | Files | What to do |
|---|---|---|
| #142, lot 4 | `src/pages/operations/Thread.tsx` (`CommentComposer`), the looks of `src/pages/{host,operations}/` | S4d does not edit `Thread.tsx`. The second of two refused comments that loses its text is lot 4's: `CommentComposer` keeps it when `onSubmit` gives `false`. S4d-2 waits for whatever of lot 4 is in review |
| #272 | `lab/packs/`, `lab/site/http/` (#341) | S4d-1 edits `lab/tests/store.test.ts` only, S4d-3 adds one file in `lab/tests/browser/` |
| #263 (Loki) | `src/live/{index,reads}.ts` | Its 4b and 4c come after S4d-3. Its 4a can run beside it (`2026-12-27-real-sources-logs.md`) |

---

## S4d-1: the server and the wire

| File | Change |
|---|---|
| `src/data/wire.ts` | `last_updates` as a list; `BbuiRecords`; the comments of the routes |
| `src/store/{board,reads,operations,contract,errors}.ts` | the list; `newestRecords`; `records`; `Unconfirmed` |
| `src/data/normalize/bbui.ts` | reads the list |
| `src/data/storeHttp.ts` | the searches, `records`, `Unconfirmed`, an optional `signal` on the reads |
| `src/sim/store.ts` | `records` |
| `server/http/{api,live}.ts`, `server/auth/check.ts`, `server/store/store.ts` | the three routes, which read though they are POST; `unconfirmed` |
| Tests | beside them, and `lab/tests/store.test.ts` |
| `README.md`, the store spec and the Operations spec | what these tasks change |

### Task 1: `last_updates` as a list

**Files:** `src/data/wire.ts`, `src/store/board.ts:137-176`, `src/data/normalize/bbui.ts:185-195`, `src/store/contract.ts`, `src/store/board.test.ts`, `src/sim/bbui.test.ts`, `server/store/store.test.ts`, `src/data/normalize/bbui.test.ts`

**Interfaces:**
- Produces: `BbuiBoard['last_updates']: BbuiBoardEntry[]`, newest first. `Board.lastUpdates: Map<string, BoardEntry>` as today.

- [ ] **Step 1: Write the failing tests.**
  - In the contract: a note on `[a, b, c]`, then one on `[b]`. `last_updates` is the second with `hosts` `b`, then the first with `hosts` `fold([a, c])`.
  - In `board.test.ts`, the size: 1000 nodes with odd numbers only (`c0001`, `c0003`…), one note on all, then one on each of ten nested halves. `JSON.stringify(board.last_updates).length` is under 20,000, and each node is in exactly one entry.
  - In `normalize/bbui.test.ts`: `lastUpdates.get('b')!.id` is the second note's, `get('a')!.id` the first's; an entry with an unreadable `hosts` is left out and the others stay.
  - A viewer's list has `text: null` in every entry.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/store src/data/normalize src/sim/store.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `buildBoard`, the loop already finds `fresh`, the nodes an entry is the newest on: it writes one entry with `hosts: fold(fresh)`. The tests that read `last_updates[a]` look the entry up by its hosts.
- [ ] **Step 4: Run** the same, then `./devctl run pnpm vitest run server`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(store): give each node once in the board's last updates`.

### Task 2: search the journal and the thread by POST

**Files:** `server/http/{api,live}.ts`, `server/auth/check.ts`, `src/data/storeHttp.ts`, `src/data/wire.ts`, their tests, `lab/tests/store.test.ts`, and the comments that name the routes: `src/store/operations.ts:30-32`, `src/data/source.ts:241-249`

**Interfaces:**
- Produces: the two routes above. `StoreOperations.journal` and `.thread` keep their signatures. A route of `api.ts` may say `reads: true`; `AuthRequest` gains `reads?: boolean`, with which a refusal has `audit: null`.

- [ ] **Step 1: Write the failing tests.**
  - `api.test.ts`: a search on 1000 scattered nodes is a 200 with the entries of those nodes; `hosts` left out is every node for the journal and a 400 for the thread; a viewer gets a 403; a body of `c[1-9999999]` a 400; no audit line; the revision has not moved; `GET /thread` is a 404, and `GET /journal/search` a 405 with `Allow: POST`; `GET /journal` with 2049 characters is still a 400.
  - `live.test.ts`: a viewer's `POST /thread/search` is a 403 with no `AUDIT` line; a viewer's `POST /notes` still has one; a search without `Content-Type: application/json` is a 415 with no line.
  - `storeHttp.test.ts`: `journal(q)` sends `POST journal/search` with every filter that is set and none that is null, and nothing in the address.
  - The contract: the journal and the thread of 1000 scattered nodes, which fails today over HTTP.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run server/http src/data/storeHttp.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** One function makes the `JournalQuery` of both journal routes from the values it is given, so that they accept the same things. `nodesOf` with `expandBody` for the bodies.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): search the journal and the thread by POST`.

### Task 3: the newest record of many hosts

**Files:** `src/data/wire.ts`, `src/store/{reads,operations,contract}.ts`, `src/sim/store.ts`, `server/store/store.ts`, `server/http/api.ts`, `src/data/storeHttp.ts`, their tests

**Interfaces:**
- Produces:
  - `BbuiRecords = { records: { id: string; kind: 'note' | 'logbook'; hosts: string; text: string; author: string; created_at: string }[] }`
  - `newestRecords(entries: readonly StoreEntry[], hosts: readonly string[]): BbuiRecords`, in `src/store/reads.ts`
  - `StoreOperations.records(hosts: string[]): Awaitable<BbuiRecords>`, refused to a viewer
  - `POST /api/v1/records/search`, `{ hosts }`, 200

- [ ] **Step 1: Write the failing contract cases:** `the newest note or logbook entry of each node, each node once`; an action and a claim are no record; a note and a logbook entry of the same millisecond give the note, as `productionRecord` does; a node with none is in no entry; no node gives an empty list; a viewer is refused.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/sim/store.test.ts server/http/store.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** on `repository.entriesOn(hosts)`, which already takes several hosts. The route says `reads: true`.
- [ ] **Step 3b: Measure** it with 100 hosts on 100,000 entries, on SQLite, since it reads with no date. Over 200 ms, stop and say so: the query then has to pick the newest itself.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(store): give the newest record of many hosts in one read`.

### Task 4: a write that may have been saved

**Files:** `src/store/errors.ts`, `server/http/api.ts:277-297`, `src/data/storeHttp.ts`, their tests, `README.md`, the specs

**Interfaces:**
- Produces:
  - `class Unconfirmed extends Error`, in `src/store/errors.ts`, with the message `BBUI got no clear answer. It may have been saved: check before you try again.`
  - the 503 of `CommitUnknown` is `{ error, unconfirmed: true }`
  - the reads of `createStoreHttp` take a last optional `signal?: AbortSignal`, which reaches `Send`'s `init.signal`. `StoreOperations` does not change

- [ ] **Step 1: Write the failing tests** of `storeHttp`, for a write:

| Answer to a write | Outcome |
|---|---|
| 400, 403, 404, 409 with a JSON `error` | `StoreError`, as today |
| 413, 415, 503 with a JSON `error` | `Error` with that sentence |
| 503 with `error` and `unconfirmed: true` | `Unconfirmed` |
| 500, whatever the body | `Unconfirmed` |
| Any other status, or one above 299 with no JSON `error`: a page of Apache in 400, 403, 404, 409, 413, 502, 503 or 504 | `Unconfirmed` |
| A success that is not the expected one, in the table below | `Unconfirmed` |
| `send` rejects | `Unconfirmed`, unless the error is a `LoginRefused`, which passes as it is |

| Operation | The success it expects |
|---|---|
| `addNote`, `addLogbookEntry`, `recordAction` | 201, an object whose `id` is a string |
| `claim` | 200, `null` (nothing was left to take: `[]`, as today) or an object whose `hosts` is a node set |
| `markRead` | 200, an object whose `last_visit` is a time |
| `release`, `reportFirstSeen` | 204. A 200 in its place is some page, not BBUI |

  For a read, nothing changes. In `api.test.ts`: `CommitUnknown` gives the field, `Outage` and `NoInventory` do not.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/data/storeHttp.test.ts server/http/api.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The lab's site runs `storeHttp` in Node, so it imports nothing from `src/app/`: it knows a `LoginRefused` by its `name`.
- [ ] **Step 4: Docs.** README: the row "A node set" of the limits says 2048 characters for `GET /journal` alone; the 503 row names `unconfirmed`. Store spec, section 6: the three searches and `unconfirmed`. Operations spec: lines 593 and 610.
- [ ] **Step 5: Run** `make check`, `make test-pg`, `make test-e2e`, `make test-e2e-image`, `make test-screens` and `make lab-test`. Expected: PASS, no pixel differs.
- [ ] **Step 6: Commit** `feat(server): say when a write may have been saved`.

---

## S4d-2: the pages

| File | Change |
|---|---|
| `src/components/useStoreWrite.ts` | the two failures, the lost role, the toast after a form has gone |
| `src/components/NoteDialog.tsx`, `src/pages/host/LogbookDialog.tsx`, `src/pages/operations/PlanDialog.tsx` | read-only fields while sending |
| `src/data/source.ts`, `src/data/fixtures/can.ts`, `src/{sim,live}/index.ts` | `can.plans` |
| `src/pages/operations/params.ts`, `src/pages/Operations.tsx`, `src/pages/operations/{NowTab,HandoverBand}.tsx`, `src/pages/overview/OperationsTiles.tsx`, `src/components/actions/SilenceDialog.tsx` | what `can` hides |
| `src/data/model.ts`, `src/data/normalize/parts.ts`, `src/data/outages.ts` | `reads.board`, `HostDetail.reads.store` |
| `src/pages/operations/{useOperations,handover,ItemsTable,IssuePanel}.ts*`, `src/data/production.ts`, `src/pages/host/{ClaimLine,JournalCard,JournalPage,TodoCard}.tsx`, `src/pages/host/production.ts` | a store that has not answered |

### Task 5: what a write says

**Files:** `src/components/useStoreWrite.ts`, `src/pages/operations/HandoverBand.tsx`, their tests

- [ ] **Step 1: Write the failing tests.**
  - `Unconfirmed` gives `toast.warning('Not confirmed', { description: message })`, once, and false. No `Not saved`.
  - Any other `Error` gives `Not saved`, as today.
  - `useStoreQueue`: a write that waited while the role was lost is not sent, and says `Not saved`, "Your account can no longer write in BBUI." A click with a role that never could says nothing, as today.
  - `useFormWrite`: after its form has gone, a success is said too. `useStoreWrite` alone keeps quiet, as today.
  - "Mark as read" unconfirmed says `Not confirmed`, not `Not marked as read`.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/components/useStoreWrite.test.tsx src/pages/operations/HandoverBand.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** one function, `sayFailure(error: Error, title?: string)`, for the gate and the band.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `fix(store): do not say "Not saved" of a write that may be saved`.

### Task 6: the forms while they send

**Files:** `src/components/NoteDialog.tsx`, `src/pages/host/LogbookDialog.tsx`, `src/pages/operations/PlanDialog.tsx`, their tests. `ReasonDialog` closes as it confirms: nothing to hold

- [ ] **Step 1: Write the failing tests,** each with a store that answers when the test says so: while sending, each text field is `readOnly` and keeps the focus and its text; a refusal makes it editable again with the text; Cancel closes, and the entry's toast still comes.
- [ ] **Step 2: Implement** with `readOnly={sending}`, not `disabled`, which would lose the focus. The pickers and the select of `PlanDialog`, which have no `readOnly`, are disabled. `JournalAdd` keeps what is typed meanwhile, as S4c made it: it does not change.
- [ ] **Step 3: Run** `./devctl run pnpm vitest run src/components src/pages/host src/pages/operations`. Expected: PASS.
- [ ] **Step 4: Commit** `fix(store): hold the fields of a form while it sends`.

### Task 7: what a site without plans or actions hides

**Files:** those of the table's fourth row, `src/data/source.ts`, `src/data/fixtures/can.ts`, `src/sim/index.ts`, `src/live/index.ts`, their tests

**Interfaces:**
- Produces: `Can.plans: boolean`, "Planned maintenances, and what a maintenance ends by itself", true in the demo, false on a live site until S5. `Need` leaves it out. `CAN_STORE: Can` in the fixtures: `store` alone.

- [ ] **Step 1: Write the failing tests** with `CAN_STORE`:
  - no "Plan a maintenance", no Planned tab, and `?tab=planned` opens Now;
  - `nowStages` gives Detected, Taken and In maintenance; `?stage=back` picks none; the band has no "returned to production" and no maintenance started, and with no news it says "No new issue or note since your visit", or "in the last 24 hours";
  - the Overview has three tiles at most: Issues, nobody on it; In maintenance; and neither "Back in production today" nor "Planned, next 7 days";
  - `SilenceDialog` with `plans: false` has no "Until the maintenance ends", and opens on its default length even when every node is in maintenance;
  - the issue panel has Take it, Add a note and the thread, and no Probe now, Power or packs' item.
- [ ] **Step 2: Implement.** Back needs `can.store && can.actions`, in one function of `params.ts` that the page, the band and the tiles call.
- [ ] **Step 3: Run** `./devctl run pnpm vitest run src/pages src/components src/app`. Expected: PASS.
- [ ] **Step 4: Commit** `feat(operations): hide plans and returns where a source has none`.

### Task 8: a store that has not answered

**Files:** those of the table's last two rows, their tests, the snapshot fixtures

**Interfaces:**
- Produces:
  - `ReadId` gains `'board'`; `HostDetail.reads` gains `'store'`. The simulator gives both an answer at `now`, always
  - `Missing.source` for it: `BBUI's store`
  - `HostDetail.store` stays null for a site with no store only. Not answered yet, it is a `HostStore` with the board's claim and no entry, and `reads.store.asOf` is null

- [ ] **Step 1: Write the failing tests** with `CAN_STORE`:
  - `reads.board.asOf` null: `waiting` has the store for Detected and Taken after the packs' own reasons; Who reads "—" ("unknown" to a screen reader), with no Take it; no band; "Issues, nobody on it" says "No answer yet from BBUI's store";
  - the board answered and then fails for good: the rows keep their holders, and `outagesOf` names `BBUI's store`, with its last answer;
  - a source that Now reads is stale and there is nothing new: the band says `missingTitle(…)`, neither "Nothing new…" nor "No new issue or note…". With news, it gives its counts;
  - `reads.store.asOf` null: "Write down what was done" is `unknown`, neither done nor to do, and Now does not count the host as ready; the Journal says it has no answer yet, and is not empty;
  - the claim line shows nothing before the board has answered.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/data src/pages`. Expected: FAIL.
- [ ] **Step 3: Implement.** `ProductionStep.stale.pack` gains `'store'`, which `TodoCard` and `src/pages/host/production.ts` name "BBUI's store". No default for the new reads: the compiler then finds each fixture.
- [ ] **Step 4: Run** `make check`, `make test-e2e`, `make test-e2e-image`, `make test-screens` and `make lab-test`. Expected: PASS, no pixel differs.
- [ ] **Step 5: Commit** `feat(operations): say when BBUI's store has not answered`.

---

## S4d-3: the live source

| File | Change |
|---|---|
| `src/live/http.ts` | `send`: any method, the status and the tag, 304 included |
| `src/live/poller.ts` | `reread()` |
| `src/live/store.ts` (new) | the store of a live site: its reads, its writes, its errors |
| `src/live/records.ts` (new) | the records of the hosts watched |
| `src/live/index.ts` | joins them; `can`, `setTimeZone`, `queryJournal`, `queryThread`, `hostDetail` |
| `src/components/DemoBadge.tsx` | nothing without a Director |
| `lab/tests/browser/store.spec.ts` (new), and the live tests that say the store is hidden | |
| `README.md`, `CLAUDE.md` | live mode has the store |

### Task 9: send, and read again

**Files:** `src/live/{http,poller}.ts`, their tests

**Interfaces:**
- Produces:
  - `Http.send(path: string, init: { method; headers; body?; signal? }, limitMs: number): Promise<{ status: number; etag: string | null; text(): Promise<string> }>`, for BBUI's own API: `path` is under `<base>api/v1/`
  - `Poller.reread(): Promise<void>`: drops the read in flight, starts one now, and resolves when it ends, answered or not. At once when the poller is stopped

- [ ] **Step 1: Write the failing tests.**
  - `send`: a 304 and a 409 are answers, not failures; a 401 calls `login.refuse()` and rejects with `LoginRefused`; past `limitMs` it aborts and rejects; the body counts in the limit; the `Date` header is heard; a refused login sends nothing.
  - `reread`: a read in flight that answers later changes nothing; two calls at once make two promises that resolve on the last read; the next period starts from its end; `stop()` during it resolves it.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/live/http.test.ts src/live/poller.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `json` and `send` share the time limit and the 401.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(live): send to BBUI's own API`.

### Task 10: the board and the writes

**Files:** `src/live/store.ts`, `src/live/store.test.ts` (both new)

**Interfaces:**
- Produces:

```ts
export const BOARD_PERIOD_MS = 10_000;
export const WRITE_TIMEOUT_MS = 20_000;
export const REREAD_MS = 5_000;

export function createLiveStore(deps: {
  http: Pick<Http, 'send'>;
  clock: Clock;
  now(): number;
  changed(): void;
  /** Reads what depends on the board, out of the queue. Called after a write, within its 5 s. */
  dependents(): Promise<void>;
  /** Makes a snapshot of what has come, now. */
  publish(): void;
}): {
  board: Poller<Board>;
  setTimeZone(zone: string | undefined): void;
  journal(q: JournalQuery, signal: AbortSignal): Promise<JournalPage>;
  thread(hosts: string[], since: number, signal: AbortSignal): Promise<JournalThread>;
  /** `soon`: after a write, so it does not wait in the queue of the reads. */
  records(hosts: string[], signal: AbortSignal, soon?: boolean): Promise<BbuiRecords>;
  host(name: string, signal: AbortSignal, soon?: boolean): Promise<BbuiHostRecord>;
  /** The writes. `user` is ignored: the server takes the login. The plans' calls reject. */
  actions: StoreActions;
};
```

- [ ] **Step 1: Write the failing tests** with a `send` that answers when the test says so:
  - the board is asked with `today` at midnight in the zone given, and with the tag of the last; a 304 keeps the same `Board` object; a new zone, and a new day, send no tag;
  - a write resolves after the board that follows it, then `dependents`, then `publish`, in that order, and not before; when the board fails, it resolves all the same; when the write is refused, no board is read and the `StoreError` passes, but for a `conflict`, which says that the screen is late; when it is a `conflict` or `Unconfirmed`, the same three happen, then it rejects;
  - the board answers and `dependents` never does: the write resolves 5 s after its answer, not 5 s after the board, and `publish` has run;
  - a journal that never answers holds the queue: a write goes, and its board is read and published;
  - a write in a hidden tab, where the poller is stopped, still resolves;
  - the other reads leave one at a time, the regular board first among those that wait;
  - a read's failure becomes a `ReadError`: `forbidden` is `refused`, `unknown` is `absent`, `invalid` is `rejected`, an answer that is not the wire's is `unreadable`, the rest is `down`;
  - `reportFirstSeen` reads no board after it.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/live/store.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** on `createStoreHttp`, `createPoller` and `createGate(1)`, which the read of `reread()` and those of `soon` go around.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(live): read the board and write to the store`.

### Task 11: the records of the hosts

**Files:** `src/live/records.ts`, `src/live/records.test.ts` (both new)

**Interfaces:**
- Consumes: `host` and `records` of task 10.
- Produces: `createRecords(deps): { watch(names, depth): () => void; detail(host, depth: 'page' | 'maintenance'): { notes: Note[]; logbook: LogbookEntry[]; read: ReadState }; boardRead(revision: number, soon?: boolean): Promise<void>; stop(): void; drop(): void }`

- [ ] **Step 1: Write the failing tests:**
  - a host watched for its page asks `GET /hosts/<host>` once, and again when `boardRead` gives another revision, not when it gives the same;
  - a hundred hosts in maintenance make one `records` call, and none while the set and the revision stay; past `MAINTENANCE_MAX`, the first hundred by name, as `hosts.ts` takes them;
  - a host watched for its page has its whole record or none: read for Now first, then opened, its `read.asOf` is null and it has no entry until `GET /hosts/<host>` answers, however long that takes. Once it has answered, Now reads it too;
  - `boardRead` resolves once the records it asked for have ended;
  - a failure is tried again after 30 s;
  - a viewer's page host is read, since the route is open to all and gives them no text. The list is not.
- [ ] **Step 2: Implement,** then **run** `./devctl run pnpm vitest run src/live/records.test.ts`. Expected: PASS.
- [ ] **Step 3: Commit** `feat(live): read what the store keeps of a host`.

### Task 12: join them

**Files:** `src/live/index.ts`, `src/live/index.test.ts`, `src/components/DemoBadge.tsx`

- [ ] **Step 1: Write the failing tests** in `index.test.ts`:
  - `can` is `{ actions: false, silences: false, store: true, plans: false, routing: false }`;
  - the board is read while the tab is shown, and stops with it;
  - after `store.addNote`, `getSnapshot()` has the new board and `hostDetail` the note at the moment the promise resolves, though the last snapshot came out less than a second before;
  - `queryJournal` and `queryThread` reject for a viewer with no request, and for a login lost meanwhile;
  - the role that goes from operator to viewer drops the records and reads the board again: the one held has texts;
  - two sources on one stand-in store, each reporting first-seen keys: the revision moves once, and the requests stop;
  - `reads.board` and `HostDetail.reads.store` follow their reads.
  - `hostDetail` asks the records with the depth `page` while a page watches the host, else `maintenance`;
  - in `DemoBadge.test.tsx`: nothing without a Director, the badge with one.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/live src/components/DemoBadge.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** `NO_BOARD` stays for the time before the first answer. The plans' and silence links' writes stay refused.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(live): show the store on a live site`.

### Task 13: the lab, the docs, the looks

**Files:** `lab/tests/browser/store.spec.ts` (new), `lab/tests/browser/{live-mode,now,host}.spec.ts`, `README.md`, `CLAUDE.md`

- [ ] **Step 1: Write the browser tests,** each on hosts of its own, since the store outlives a reset of the site:
  - jdoe takes an issue on Now: Who says "you" without a reload, and a second page, open as another operator, shows jdoe within a board's period;
  - a note from the host page is in its Journal, in Operations' Journal and in the thread of its issue;
  - a logbook entry ticks "Write down what was done" of a host in maintenance;
  - akim, a viewer, sees who holds a node, reads no text, and has the Journal locked;
  - with BBUI's API cut by the page's route handler: the banner names BBUI's store, and a note says "Not confirmed" and keeps its text.
- [ ] **Step 2: Run** `make lab-test`. Expected: PASS. Fix the tests that said the store is hidden: they now say it of the plans and of Back.
- [ ] **Step 3: Docs.** README: Live mode (l. 282-312), the roles (l. 717-725), Known limitations (l. 954-959): what the store adds, that the journal has what was written through BBUI alone, that plans come with S5 and Back with the actions. The age of a failed check is now known from the time BBUI first saw it. CLAUDE.md: "Layout", `src/live/` and `storeHttp.ts`, which pages now use.
- [ ] **Step 4: Screenshots** at 2560 and 1440, dark and light, with `reducedMotion: 'reduce'`: Now, the issue panel, the Journal, a host and its Journal, the Overview, on the lab and on the demo in the same state. Differences allowed: the "Demo" badge, Planned, Back, the actions. Any other goes to me before the merge.
- [ ] **Step 5: Run** `make check`, `make test-e2e`, `make test-e2e-image`, `make test-screens`, `make lab-test`. Expected: PASS.
- [ ] **Step 6: Commit** `docs(live): describe the store on a live site`.

## Before each pull request

1. Merge `origin/main`.
2. The checks of its last task. S4d-1 also runs `make test-pg`.
3. `dist-server/bbui.js` contains no `react`, and `make test-build` finds no simulator in the live chunks.
4. A review of the whole branch, then Base BBUI's.
5. After the merge, rebuild the demo.

## What S4d leaves

| What | Where it goes |
|---|---|
| Back, the claim an action takes, an action sent again while its first claim is under way | #264: no action can be sent from a live site before it |
| `PlanPanel` on the store's queue, `SilenceDialog` closed while it links, `can.plans` | S5 (#134), and #265 for silences |
| Two comments refused in a row | #142, lot 4 |
| "Remove text…" | S4e |
| A first-seen report at every revision, from every operator's page | Kept as it is. Its write is short and moves nothing. S7 looks at it with the purge |
