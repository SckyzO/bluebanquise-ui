# The Operations page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the spec's six pull requests: the Operations page with its journal, the Now tab, one dialog for an action on one node or many, the issue panel, planned maintenances, and the Overview tiles.

**Architecture:**
- The Now tab is computed, never stored. Pure functions in `src/pages/operations/` (`itemsOf`, `stagesOf`, `backRowsOf`, `handoverOf`, `factsOf`) read the snapshot, the board and the host details of the nodes in maintenance. A stage is the state: nobody moves an item.
- BBUI's store grows a journal, claims on node lists, last visits, first-seen times, silence links and plans. It goes wire ("BBUI store, API v1" in `wire.ts`), then `normalize/bbui.ts`, then `Snapshot.board` (light, every refresh), plus two promise reads, `queryJournal` and `queryThread`. The simulated world plays the backend (`src/sim/bbui.ts`, `src/sim/planner.ts`), filtered by the identity the role switcher gives the Director (`Director.setIdentity`, the demo's stand-in for the login).
- Every pack or Alertmanager action, on every surface and in the Director, goes through `runAction` (`src/data/runAction.ts`): it sends the action, then writes its journal entry once the pack accepts it. The multi-node pieces live in `src/components/actions/`: pure menus, guards and impact, one dialog with its result per node, and a `BatchRunner` in the Shell that sends power batches and the second step of a take-out across page changes.

**Tech Stack:** React 19, react-router 7, TypeScript, Vite, Tailwind 4, Cosmos (`@sckyzo/cosmos-react`, `@sckyzo/cosmos-charts`) on the wave 1 release, which BB UI reaches in 9.3. Vitest with Testing Library, Playwright. Everything runs in Docker through `make` and `./devctl`.

**Spec:** `docs/superpowers/specs/2026-12-15-operations-page-design.md`. Read it with the host page spec and plan (`specs/2026-12-15-host-page-v2-design.md`, `plans/2026-12-15-host-page-v2.md`, PR #51): this plan uses their names (`actionAsks.ts`, `actionNames.ts`, `useStoreWrite`, `productionSteps`, `formatWhen`, `createJobsOn`, `HostActionDialogs`, `useStepRun`…) without repeating them, and calls their tasks "host plan Task N". The mockups are in `.superpowers/sdd/2026-12-15-operations/` (local).

## Delivery order and parallel work

| PR | Branch | Starts when | Runs beside |
|---|---|---|---|
| 10.1 `feat(operations): the page and its journal` | `feat/operations-journal` | 9.5 merged | nothing |
| 10.2 `feat(operations): the Now tab` | `feat/operations-now` | 10.1 merged. Task 11 can start earlier (below) | nothing |
| 10.3 `feat(actions): one dialog for an action on one node or many` | `feat/node-actions` | 10.2 merged | 10.5 |
| 10.4 `feat(operations): the issue panel` | `feat/operations-panel` | 10.3 merged | 10.5, 10.6 |
| 10.5 `feat(operations): planned maintenances` | `feat/operations-planned` | 10.2 merged | 10.3, 10.4 |
| 10.6 `feat(overview): Operations tiles and the handover line` | `feat/operations-tiles` | 10.5 merged | 10.4 |

- **Before any 10.x code:** 9.1 and 9.2 merged and the maintainer's go on this plan. From then, Task 11 (the Settings section) can be written: it touches no file of 9.x. Everything else waits for 9.5, which itself waits for the wave 1 release, 8.3 and 8.4 (spec, "Before the code").
- **10.3 comes after 10.2, not beside it** (my call, against the spec's "10.3 can be built alongside 10.2"). `impact.ts` reads `Host.failed`, which 10.2 adds, for the End maintenance and Acknowledge error lines. Running 10.3 beside 10.5 keeps the same depth: 10.1, 10.2, then 10.3 ∥ 10.5, then 10.4 ∥ 10.6.
- **Shared files across parallel PRs.** 10.3 ∥ 10.5 share only `README.md`. 10.4 ∥ 10.5 share `wire.ts`, `model.ts`, `source.ts`, `sim/bbui.ts`, `sim/serialize/bbui.ts`, `sim/index.ts`, `Operations.tsx`, `params.ts` and `README.md`, in different sections. 10.4 ∥ 10.6 share `README.md`. The second PR to merge brings `main` in with a merge commit and resolves.
- **Inside a PR**, each section ends with a "Parallel groups" table: the tasks of one group touch disjoint files and run at once, each in its own worktree from the PR branch. A batch is done by one agent with one review. Merge the worktrees back into the PR branch in group order.
- **History:** bring a branch up to date with a merge commit. No rebase, amend or force-push on pushed work.

## Cosmos wave 1, by task

BB UI is on the wave 1 release from 9.3 (host plan Task 9), so any 10.x task may use it. These are the tasks that do:

| Wave 1 piece | Tasks |
|---|---|
| `Modal` `initialFocus`, `returnFocus` | 6 (Add a note), 21 (the action dialog), 27 (the silence dialog), 32 (the plan's Cancel and End now), 33 (the plan dialog) |
| `Menu.Trigger` `variant`, `Menu.Item` `description` (#699) | 22 (`NodeMenus`), 27 (the Alertmanager group) |
| `DataTable` `card={false}` | 28 (the panel's node table) |
| `StaleBadge` | 16 (the stale-pack notices of Now) |
| `KpiGrid` | 35 (Overview's four tiles) |

All other tasks use Cosmos 0.12 components only.

## Global Constraints

**Cosmos**
- "Nothing in BB UI imitates a prop that is coming." Cosmos components and tokens only, no CSS aimed at Cosmos internals.
- Each task's Interfaces block lists the Cosmos components it uses. Use nothing else from Cosmos.
- Gaps go to `docs/cosmos-ports.md`: "`EventCalendar` has no time zone" (Task 34) and "`PipelineStages` cannot go back to no stage picked: BB UI adds Show all stages" (Task 17).
- A component BB UI builds because Cosmos lacks it is marked "Cosmos candidate" in its pull request and in the README's Known limitations.

**Repo rules**
- The simulator is deterministic: no `Date.now`, `Math.random`, `setTimeout` or `setInterval` in `src/sim/` outside `index.ts`. Times come from `w.now`, ids from the store's one counter, with the store spec's prefixes (`n-<n>` notes, `l-<n>` logbook entries, `j-<n>` the other journal entries, `c-<n>` claims, `p-<n>` plans). No new random draw, and no change to the seeded pack figures that tests pin.
- Data goes wire, then `normalize/`, then the model, the store included. The UI never reads simulator internals. The Director is the one simulator-only API.
- No dead code: a field, a prop or a copy string lands with the task that reads it. So `out_since`, with the production rules' move to `src/data`, lands in 10.2, where the board's `back` reads it; `batches` lands in 10.3 (the Journal's What column reads it), and `plan` lands in 10.5.
- A bug fix comes with a test that fails before it.
- Vitest's timeout is 5 s. A test that runs the cluster for minutes of simulated time gets an explicit third argument (`RACK_PLAY_TIMEOUT`, `30_000`).
- End-to-end tests wait on conditions in the page, never on sleeps.

**Checks from 8.3**
- Checks show by label and id ("Kernel errors (`dmesg`)"). This plan calls 8.3's lookup `checkLabel(id: string): string`; if 8.3 names it otherwise, use 8.3's name and rename nothing in 8.3. `Host.failed` holds the names the wire gives, as 8.3 leaves them.

**Guards (maintainer), fixed, not settings**
- Typed count: "Above 16 nodes, for every action on a pack or on Alertmanager: "Type 96 to confirm", and the confirm button stays disabled until the field holds the count." Claims and notes are not guarded.
- Batches: "Power on, off and reset on more than 8 nodes go in batches of 8, 10 s apart, in inventory order (rack by rack)." "Each batch is one pack job and passes the role gate when it is sent." Next boot device goes in one call. No Stop button.
- Admin rule: "With two nodes or more, Power on, Power off… and Power reset… are disabled for an operator: "Admin only on more than one node."" Next boot device stays open to operators on any number of nodes.

**Roles (spec §12)**
- Viewer: "States and names only: the page and Now, counters, items, nodes, ages, who, and Last update as who, when and kind. No free text: no reasons, notes, comments, records or plan reasons, and no thread. The Journal tab is locked." Actions, header buttons and "Take it" are disabled with "Operator role needed.". Mark as read works.
- Operator: everything, except power on more than one node. Admin: everything, and the Operations section of Settings, Configuration.
- "A role change closes an open dialog and sends nothing."
- The store enforces the viewer rule, not only the screens: the board's `text`, `title` and `reason` are null, the journal and the thread answer 403. The simulated store does it for these reads; the store spec's refusal of a viewer's writes comes with its S2.

**Copy**
- The spec fixes the dialogs' copy and the disabled reasons (§7), the band (§2), the empty states (§5, §8), the Demo badge's tooltip and the journal's note. The rest is the builder's, in the UI's tone.
- No " · " between facts (my call): phase 7's copy pass took that separator out of the UI, as the maintainer reads it as machine-written. The spec's " · " becomes ", " or ": ". This plan's forms: "5 nodes, oldest 3 h (svc4)"; "3 nodes, 1 ready to finish"; `25 min ago: "rebooting it"`; "25 min ago: note by jdoe"; "Drain 4 nodes: 3 of 4 done"; "4 nodes, since 11:08 (12 min), nobody on it"; the dialog's context is a `Badge` with the system, then the item's title; the handover line separates its counts with commas.

**Thresholds** (Settings, Configuration; `config.json` `operations`)

| Key | Default | Range | Label |
|---|---|---|---|
| `stormWindowMin` | 5 | 1 to 60 | "Group the same cause within (minutes)" |
| `stormRackPercent` | 75 | 50 to 99 | "Name a group by its rack past (percent of the rack)" |
| `ageAmberMin` | 30 | 1 to 1440, below the red one | "Age turns amber at (minutes)" |
| `ageRedMin` | 120 | 2 to 2880 | "Age turns red at (minutes)" |
| `noUpdateMin` | 120 | 10 to 2880 | "No update after (minutes)" |

**The store's wire**
- Times are ISO 8601 in UTC. Phase 2 takes the user from the login, never from the body.
- An error answers `{ "error": "<message>" }`: 400 for a text or a window the checks refuse, 403 for a viewer on the journal or the thread, 404 for an unknown host or plan, 409 for an overlap or a plan in the wrong state.
- Claims, notes, logbook entries and plans write their own journal entries in the store. The client writes only the actions'.

**Commands**
- Before every commit: `make check`.
- One test file: `./devctl run pnpm vitest run <file>`.
- One end-to-end test: `DEV_PORT=0 docker compose run --rm playwright node_modules/.bin/playwright test <spec> -g "<name>" --reporter=line`, then `docker compose --profile e2e down`. Clean the root-owned `test-results/` with `docker run --rm -u 0 --entrypoint sh -v "$PWD/test-results:/t" bluebanquise-ui:latest -c 'rm -rf /t/* /t/.last-run.json'`.
- In a worktree, give the runtime image its own tag: `make test-e2e-image IMAGE=bluebanquise-ui:task-<n>`, then `docker rmi` it. No `make run` from a worktree: port 8080 is the maintainer's demo.

**Commits and pull requests**
- Conventional commits in English, in the maintainer's voice, no tool attribution, no trailer.
- Push, pull requests, merges and tags only with the maintainer's go-ahead. Squash merges keep `type(scope): subject (#N)` and the body.

## Decisions this plan takes

1. 10.3 waits for 10.2 and runs beside 10.5 (above).
2. The demo's stand-in for the login is `Director.setIdentity({ user, role })`, from 10.1 with the first read it guards, the journal. It sits on the Director, not on `DataSource`: CLAUDE.md makes the Director the one simulator-only API, and phase 2's server reads the session. The Times zone is a real input: `DataSource.setTimeZone` in 10.2 gives the board's `today`, as a client sends `?today=`.
3. The production rules move from `src/pages/host/production.ts` to `src/data/production.ts` in 10.2 (Task 10), with `runAction`'s `outSince`: `runAction` (data) and `menuItems` (components) read them, and neither may import a page. `src/pages/host/production.ts` re-exports them, so the host page's importers do not change.
4. `runAction` takes the action's name and a `send` closure, the one place that calls `act`. Probe now is never written. Take out of production is written once, under its own name. A journal refusal after the pack accepted keeps the action and warns.
5. Until 10.3 gives them a dialog, Resume, Power on, Next boot device and the Alerts page's silences record an empty text.
6. `BbuiJournalPage` gains `authors`, the options of the Person filter, and the thread read gains `more`, true when it left older entries out.
7. An action on no host (the silence of an alert with no `host` label) is recorded with `hosts: ''`, which the normalizer keeps as `[]`.
8. First-seen keys are reported from the Shell, so the band, Now and the Overview tiles agree whatever page is open.
9. On the host page, Take out of production and Run the remaining steps stay 9.4's runs, with their band line. The shared dialog serves single actions, and Take out on several nodes, whose second step the `BatchRunner` chains.
10. Some of the spec's signatures take what their rules need: `stagesOf(input)`, `handoverOf(items, board, hosts, now)`, `factsOf(item, snapshot, items, board, canRead)`. An item carries a `publicTitle` for viewers.
11. `planOverlap`, a pure function in `src/data/plans.ts`, serves the store's 409 and the dialog's message in the Times zone.
12. A plan's end waits for its jobs in the store's worker step, which runs every tick, not on polling timers.
13. 10.2 uses `StaleBadge`, as the spec's Cosmos table says; its delivery table said 0.12.
14. The palette half of end-to-end test 7 lands in 10.3, where the palette moves to the shared dialog.

15. After 9.5 (2026-12-16), against main and the store spec (`docs/superpowers/specs/2026-12-15-bbui-store-design.md`, #57):
    - The store keeps one list of entries (store spec §5): a note or a logbook entry is its own journal row, under its `n-` or `l-` id, and no text is stored twice. One cap, `caps.store`, at 500.
    - 9.5's `endClaims` writes the claim's `ended` entry from 10.1, so the journal never shows a claim that does not end. 10.2's worker adds the store spec's rule: a host whose data is stale, or that no pack names, is not clear.
    - The journal's wire filters by `chip`, not by kinds, carries `authors`, and has no `group=`: the server holds no groups, so the Journal tab sends a group's hosts.
    - An entry of a kind the client does not know is kept, named by its kind. A redacted (null) text is the store spec's S4.
    - The host page is being redesigned. 10.1 touches it only where its senders and its `addNote` call must change.
    - BB UI is on Cosmos 0.14 (8.4, then #63). A task's "0.12" or wave 1 component is there as named.

## Review Focus

1. **A viewer searching or reading hidden text.** The Now search, an item's title, the panel's facts and the Back today rows must not reach a maintenance reason, a drain reason, a note or a silence comment for a viewer: a search for a word of a hidden reason finds nothing. Pinned in Tasks 10, 12, 14 and 26.
2. **Junk in the URL** (`?tab=x`, `?stage=foo`, `?period=1y`, `?since=yesterday`, `?week=2026-13-45`, `?issue=nope`, `?plan=p-999`). The page opens the default view, or says the issue is over or the plan is unknown; never a blank tab or a crash. Pinned in Tasks 6, 16, 28 and 32.
3. **The node list changing under an open dialog.** A typed count is checked against the nodes the dialog holds now: removing a tag clears the field and asks the new count; going to 16 nodes drops the field. Pinned in Task 21.
4. **Plan windows.** Two plans that touch at 12:00 do not overlap; a plan's drain window counts in the overlap; with UTC chosen, the calendar places each plan with the offset of its own date, across a daylight saving change. Pinned in Tasks 30 and 32.
5. **A thread past 200 entries** (a storm item of 32 nodes with a busy night). The panel shows the 200 newest, oldest first, and says the rest is in the Journal. Pinned in Task 24.

---

## PR 10.1: the page and its journal (branch `feat/operations-journal`)

### Task 1: `runAction`

**Files:**
- Create: `src/data/runAction.ts`, `src/data/runAction.test.ts`

**Interfaces:**
- Consumes: `Actions` (`src/data/source.ts`).
- Produces, in `runAction.ts`:
  ```ts
  export interface ActionRequest {
    /** The action's name ("Drain", "End maintenance", "Silence"): what the journal records. */
    name: string;
    /** The hosts it acts on; empty for a silence with no host matcher. */
    hosts: string[];
    /** What the user typed; '' for an action that asks none. */
    reason: string;
    /** Sends it through `act`: the job id, or the silence id. */
    send: (act: Actions) => string;
    /** The name to record instead of `name`; null records nothing. */
    journalAs?: string | null;
  }
  export interface ActionRecord { hosts: string[]; action: string; text: string }
  export interface RunActionEnv {
    act: Actions;
    record(entry: ActionRecord, user: string): void;
  }
  export interface RunResult { id: string; journalError: string | null }
  export function runAction(env: RunActionEnv, request: ActionRequest, user: string): RunResult;
  ```
- The rules, in order:
  1. Send. A throw goes up, and nothing is recorded.
  2. Record `{ hosts, action: journalAs ?? name, text: reason }`, except for Probe now and for `journalAs: null`.
  3. A record that throws keeps the action: `{ id, journalError: e.message }`.
- 10.2 adds `outSince` (Task 10), with the production rules' move to `src/data`.

- [ ] **Step 1: Write the failing tests** in `runAction.test.ts`, with a stubbed env:
  - `sends, then records who, what, which nodes and why`;
  - `records nothing when the pack refuses`;
  - `writes no entry for Probe now`;
  - `records Take out of production under its own name, and a step with journalAs null not at all`;
  - `keeps the job id and gives the reason when the journal refuses the entry`.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/data/runAction.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `runAction`.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(data): send an action and record it with runAction`

### Task 2: One journal in the simulated store (a batch: wire, normalizer, world)

**Files:**
- Modify: `src/data/wire.ts`, `src/data/model.ts`, `src/data/normalize/bbui.ts`, `src/data/normalize/bbui.test.ts`, `src/sim/world.ts`, `src/sim/bbui.ts`, `src/sim/bbui.test.ts`, `src/sim/serialize/bbui.ts`, `src/sim/baseline.ts`, `src/sim/caps.test.ts`, `src/sim/index.ts` (its `addNote` call), and the fixtures that build a `HostNote` without `hosts`: `src/pages/Host.test.tsx`, `src/pages/host/NotesCard.test.tsx`, `src/pages/host/production.test.ts`
- Create: `src/data/journalKinds.ts`, `src/data/journalKinds.test.ts`

**Interfaces:**
- Consumes: `ActionRecord` (Task 1); 9.2's `addNote` and 9.5's `addLogbookEntry`, `claim`, `release`, `endClaims`.
- The store spec decides the storage (`docs/superpowers/specs/2026-12-15-bbui-store-design.md`, section 5): one list of entries, so no text is stored twice. A note is its own journal row under its `n-` id, a logbook entry under its `l-` id; actions and claims get `j-` ids. The host record's notes and logbook are queries on that list.
- Produces:
  - wire: `BbuiNote` gains `hosts: string`. `BbuiBoard { revision: number }` (Tasks 10 and 31 add the rest). `BbuiJournalEntry` as spec §11 without `out_since`, `batches` and `plan`. `BbuiJournalPage { entries: BbuiJournalEntry[]; total: number; authors: string[] }`, documented as `GET /api/v1/journal?q=&chip=&hosts=&by=&since=&offset=&limit=`, where `chip` is `notes`, `maintenances`, `logbook` or `actions`; `POST /api/v1/journal` with `{ hosts, action, text }` in the write table.
  - model: `HostNote` gains `hosts: string[]`. `Board { revision: number }`. `JournalEntry { id; kind: string; hosts: string[]; action: string | null; text: string; part: string | null; serial: string | null; ticket: string | null; by: string; at: number }`: `kind` is `note`, `logbook`, `action`, `claim` or `plan` today, and the wire may grow more (the store spec's "v1 only grows"). `JournalPage { entries: JournalEntry[]; total: number; authors: string[] }`. `JournalQuery { text: string; chip: JournalChip | null; hosts: string[]; by: string | null; since: number; offset: number; limit: number }`. A group filter is the Journal tab's: it sends the group's hosts (Task 7).
  - `journalKinds.ts`: `type JournalChip = 'notes' | 'maintenances' | 'logbook' | 'actions'`; `chipOf(kind, action): JournalChip | null`; `eventLabel(kind, action): string | null`: a claim's "Took it", "Took it over", "Released" or "Claim ended", an action's name, null for a note or a logbook entry; the Journal's What cell leads with it (10.5 adds the plan events). `badgeOf(kind, action): string`: `Note`, `Logbook`, `Maintenance`, `Action`, `Claim`, `Plan`, and for a kind it does not know, the kind itself with a capital, under no chip. Maintenances are Start maintenance, End maintenance, Take out of production, and every `plan` entry. Claims go under Actions.
  - normalize: `fromBbuiJournal(wire: BbuiJournalPage): JournalPage` and `fromBbuiBoard(wire: BbuiBoard): Board`. An entry whose time does not parse, or whose non-empty node set does not expand, is dropped. `''` is kept as `[]`. `fromBbuiHost` reads a note's `hosts`.
  - sim:
    - `World.bbui.notes` and `World.bbui.logbook` become `World.bbui.entries: SimEntry[]`, newest first, with `revision: number`. `World.caps.store` becomes 500 and bounds every entry, the oldest dropped first.
    - `SimEntry { id; kind: 'note' | 'logbook' | 'action' | 'claim'; hosts: string[]; action: string | null; text: string; part; serial; ticket; by: string; at: number }`. Ids come from the store's one counter: `n-<n>`, `l-<n>`, `j-<n>`.
    - `recordAction(w, record: ActionRecord, user: string, at = w.now): SimEntry`. It throws, and changes nothing, for an unknown host, an empty user, or a text `validateReason(text, STORE_TEXT_MAX)` refuses. An empty text is taken: an action that asked none. Empty `hosts` is taken: a silence with no host matcher.
    - `addNote(w, hosts: string[], text, user, at)`: one note entry with its node set.
    - `claim` and `release` write `claim` entries, with the action `take`, `take over` or `release`. A claim the holder already has changes nothing and writes nothing. `endClaims` writes `ended`, by `bbui`, with the text "Back in production", for each claim it ends.
    - Every write moves `revision` up by one.
    - `bbuiHost` lists the note entries whose set holds the host, and the host's logbook entries.
    - `journalPage(entries: readonly SimEntry[], q: JournalQuery): BbuiJournalPage` in `serialize/bbui.ts`, a pure function over the entries, newest first:
      - the text matches the action's name, the text, part, serial, ticket and author, case-insensitive;
      - a node matches an entry whose set holds it;
      - the window is `since <= at`;
      - `authors` lists the authors of the entries in that window, sorted.
  - Seeds: six history entries (spec §11), all older than 8 days and none on c017 or c211, among them the logbook entry "NVMe swapped", ticket "RMA 87120", on c145, 73 days ago, and the note "BMC firmware 2.14 to 2.16" on `c[321-352]`, 33 days ago. The other four, and their authors, are the builder's. The seeds of 9.2 and 9.5 stay, as entries, and 9.5's claim writes its `take`.

- [ ] **Step 1: Write the failing tests:**
  - `journalKinds.test.ts`: `files each action under its chip and its badge`; `an unknown kind is named by itself, under no chip`.
  - `normalize/bbui.test.ts`: `turns a journal page into the model, times in ms`; `drops an entry whose time does not parse or whose node set does not expand, and keeps an empty set`; `keeps an entry of a kind it does not know`; `turns the board's revision into the model`.
  - `sim/bbui.test.ts`:
    - `records an action at the world clock with the next id, and moves the revision`;
    - `refuses an unknown host, an empty user or a second line, and changes nothing`;
    - `one note on c[001-004] shows on each of the four host records, stored once`;
    - `notes and logbook entries are journal rows under their own ids`;
    - `claims write take, take over and release, a repeat claim writes nothing, and endClaims writes ended by bbui`;
    - `the journal page finds "nvme" in a ticket's entry, c017 in an entry on c[001-032], a chip, an author, a window, a page`;
    - `keeps caps.store entries, the oldest dropped first`;
    - `the six history seeds are older than 8 days and none is on c017 or c211`;
    - `the same world gives the same ids and times`.
  - `caps.test.ts`: the churn records an action each round, and `expectWorldCaps` checks 500 entries.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/data/journalKinds.test.ts src/data/normalize/bbui.test.ts src/sim/bbui.test.ts src/sim/caps.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** them, then `./devctl run pnpm vitest run src/sim/`, then `make check`. Expected: PASS, no seeded figure moved.
- [ ] **Step 5: Commit** `feat(store): keep one journal of what was done through BBUI`

### Task 3: The journal on the data source, and who reads it

**Files:**
- Modify: `src/data/source.ts`, `src/data/wire.ts` (`WireBundle.board`), `src/data/model.ts` (`Snapshot.board`), `src/data/normalize/index.ts`, `src/data/normalize/index.test.ts`, `src/sim/serialize/index.ts`, `src/sim/index.ts`, `src/sim/index.test.ts`, `src/sim/director.ts`, `src/sim/director.test.ts`, `src/data/runAction.ts`, `src/data/runAction.test.ts`, `src/app/role.ts`, `src/app/Shell.tsx`, the hand-built `DataSource` stubs the type check lists, and the `addNote` callers: `src/pages/host/HostActionDialogs.tsx`, `src/pages/host/NotesCard.tsx`, `src/pages/host-old/HostActions.tsx`, `src/sim/caps.test.ts`, with the tests that assert their calls (`NotesCard.test.tsx`, `HostPageHeader.test.tsx`, `host-old/HostOldPage.test.tsx`, `Host.test.tsx`, `useStepRun.test.tsx`)
- Create: `src/app/useIdentify.ts`

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces:
  - `type StoreRole = 'viewer' | 'operator' | 'admin'` in `source.ts`; `role.ts`'s `Role` is that type.
  - `interface Identity { role: StoreRole }`. Task 10 adds `user`, with the board that reads it.
  - `Director.setIdentity(who: Identity): void`: the demo's stand-in for the login, on the Director because it is simulator-only (CLAUDE.md). It publishes when the identity changes. The data source of phase 2 has no Director: the server reads the session.
  - `DataSource.queryJournal(q: JournalQuery): Promise<JournalPage>`. The simulator rejects it for a viewer with "The journal holds notes and reasons: operators only.".
  - `StoreActions.addNote(hosts: string[], text: string, user: string): string`, and `recordAction(record: ActionRecord, user: string): string`, the entry's id.
  - `Snapshot.board: Board`.
  - `runEnvOf(source: DataSource): RunActionEnv`: `act` and `store.recordAction`.
  - The simulator starts as `{ role: 'operator' }`, as `RoleProvider` does. Reset cluster keeps the identity.
  - `useIdentify()`, called in the Shell, calls `director?.setIdentity({ role })` in a layout effect, on mount and on every role change, so the store knows the role before a page's own effect asks it anything.
- The host page's 9.2 call `addNote(host, …)` becomes `addNote([host], …)`. Nothing else on the host page changes.

- [ ] **Step 1: Write the failing tests:**
  - `sim/index.test.ts`:
    - `queryJournal answers the seeded history, newest first`;
    - `refuses the journal to a viewer once the Director says so`;
    - `recordAction publishes, and board.revision goes up`;
    - `addNote on c[001-004] is one note on four host records`;
    - `the identity survives Reset cluster`.
  - `normalize/index.test.ts`: `the snapshot carries the board`.
  - `runAction.test.ts`: `runEnvOf records through the source's store`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(store): read the journal through the data source, as the role allows`

### Task 4: Every screen sends through `runAction`

**Files:**
- Modify:
  - `src/components/useRunAction.tsx` and its test;
  - the host page: `src/pages/host/HostActionDialogs.tsx` (with `useDirectAction`), `src/pages/host/useStepRun.ts`, `src/pages/host-old/HostActions.tsx`, and the tests that cover them: `src/pages/host/HostPageHeader.test.tsx`, `src/pages/Host.test.tsx`, `src/pages/host/useStepRun.test.tsx`, `src/pages/host-old/HostActions.test.tsx`, `src/pages/host-old/HostActions.focus.test.tsx`, `src/pages/host-old/HostOldPage.test.tsx`;
  - `src/app/Palette.tsx`, `src/pages/slurm/DrainForm.tsx`, `src/pages/slurm/OutOfProduction.tsx`, `src/pages/alerts/useAlertActions.ts`, and their tests

**Interfaces:**
- Consumes: `runAction`, `runEnvOf` (Tasks 1 and 3).
- Produces:
  - `useRunAction(): (title: string, request: ActionRequest, onRefused?: (message: string) => void) => string | null`. It replaces the host plan's `send` argument. A `journalError` adds `toast.warning('Not written to the journal', { description })` after the success toast.
  - The `send` closure is the one place that calls `act`. `DrainForm`, `OutOfProduction` and `useAlertActions`, which call `act` themselves today, build theirs.
  - `useStepRun`: each Back to production step sends `{ name, hosts: [host], reason }`, with the run's reason for the Supervision steps and `''` for Resume (Task 22 gives Resume the reason). Take out sends its Drain with `journalAs: 'Take out of production'`, and its Start maintenance with `journalAs: null`.
  - `useAlertActions` sends through `runAction(runEnvOf(source), …)` and keeps its own gate and toasts. Silence names `[a.host]`, or `[]` with no host; Silence host names `[host]`; Expire silence names the silence's host matcher, or `[]`, and its `send` returns the silence's id, as `expireSilence` returns nothing.

- [ ] **Step 1: Write the failing tests:**
  - `useRunAction.test.tsx`: `writes the journal entry of what it sent`; `warns when the journal refuses, and still gives the job id`.
  - `Palette.test.tsx`: `Drain… on c[001-004] writes "Drain" and its reason in the journal`.
  - `HostPageHeader.test.tsx`: `Acknowledge error… writes its journal entry`.
  - `useStepRun.test.tsx`: `a run writes one entry per step`; `a take-out writes one entry, "Take out of production"`.
  - `Alerts.test.tsx`: `silencing an alert writes "Silence" in the journal`; `silencing a host writes "Silence" on that host`; `expiring a silence writes "Expire silence"`.
  - The Slurm page's tests: `Resume from Out of production writes "Resume"`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them. The old page goes through `useRunAction` like the rest; its buttons do not change.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(actions): write every action sent through BBUI in its journal`

### Task 5: The Director sends through `runAction`

**Files:**
- Modify: `src/sim/director.ts`, `src/sim/scenarios.ts`, `src/sim/index.ts`, `src/sim/scenarios.test.ts`, `src/sim/director.test.ts`

**Interfaces:**
- Consumes: `runAction`, `runEnvOf` (Tasks 1 and 3); `actionName` (9.1).
- Produces: `DirectorEnv.run(request: ActionRequest, user: string): string` and `ScenarioContext.run`. `sim/index.ts` builds it with `runAction(runEnvOf(source), request, user).id`; `createDirector` is called before the source object exists today, so `run` reads the source once it is built.
- The presenter steps use `run`, named by `actionName`, with these reasons: the GPU scenario's power reset "GPU swapped", its Resume "GPU replaced, probes green"; the rack's Resume "rack r05 PDU breaker reset by facilities". The other reasons stay as they are. Probe now still goes through `run`, which writes nothing for it.

- [ ] **Step 1: Write the failing tests** in `scenarios.test.ts`:
  - `the GPU scenario leaves its actions in the journal, by jdoe`;
  - `the rack scenario's acknowledge and resume are in the journal`, with `RACK_PLAY_TIMEOUT`.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/sim/scenarios.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** `./devctl run pnpm vitest run src/sim/`, then `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(scenarios): the Director's steps write the journal`

### Task 6: The page, its header and Add a note

**Files:**
- Create: `src/pages/Operations.tsx`, `src/pages/Operations.test.tsx`, `src/pages/operations/params.ts`, `src/pages/operations/params.test.ts`, `src/pages/operations/NoteDialog.tsx`, `src/pages/operations/NoteDialog.test.tsx`
- Move: `src/pages/host/DemoBadge.tsx` to `src/components/DemoBadge.tsx`, with its three importers (`ClaimLine.tsx`, `Logbook.tsx`, `NotesCard.tsx`)
- Modify: `src/app/pages.ts`, `src/app/routes.tsx`, `src/app/App.test.tsx`, `src/pages/host/NotesCard.tsx`, `src/pages/host/NotesCard.test.tsx`

**Interfaces:**
- Consumes: `StoreActions.addNote` (Task 3), `useStoreWrite`, `parseNodeset`, `validateNote`, `STORE_TEXT_MAX`, `NOTE_ASK` (its field label and confirm label), `DemoBadge`.
- Produces:
  - `PAGES` entry `{ label: 'Operations', to: '/operations', icon: ClipboardList, operatorOnly: false }`, after Overview. The route `operations`, titled "Operations", with no lock.
  - `params.ts`:
    - `OPERATIONS_TABS = ['journal'] as const` (Task 16 puts `'now'` first, Task 32 adds `'planned'`), `type OperationsTab`;
    - `tabOf(params: URLSearchParams): OperationsTab`, where an unknown tab is the first;
    - `withTab(params, tab): URLSearchParams`: the first tab deletes `tab`, the other parameters stay. A tab change replaces the URL entry.
    - `journalParams(params): { text: string; chip: JournalChip | null; period: '24h' | '7d' | '30d' | '90d'; node: string; group: string | null; by: string | null; since: number | null }`, from `?jq`, `?kind`, `?period` (default `90d`), `?node`, `?group`, `?by`, `?since` (ISO). A value it does not read is its default.
  - The header: `PageHeader` "Operations", the line `` `${clusterName}, ${n} hosts. You are ${USER} (${role}).` ``, `DemoBadge` with `what` "claims, notes, the journal and the plans", and "Add a note", disabled for a viewer with "Operator role needed.".
  - `NoteDialog({ onClose }: { onClose(): void })`. Fields "Nodes", a node set checked against the inventory, and the note field of `NOTE_ASK`, checked by `validateNote`: one line, `STORE_TEXT_MAX`. Confirm is `NOTE_ASK`'s. The toast is `` `Note added to ${fold(hosts)}` ``. Task 21 adds `hosts?`, a fixed set. The note's copy and checks are not written a second time.
  - `NotesCard` adds "on c[301-304]" after the author of a note on several nodes.
- Cosmos: `Modal` `initialFocus`; `PageHeader`, `Tooltip`, `Button`, `Tabs`, `Input`.

- [ ] **Step 1: Write the failing tests:**
  - `params.test.ts`: `an unknown or missing tab opens the first`; `withTab keeps the other parameters`; `journalParams falls back to its defaults on ?period=1y, ?kind=foo and ?since=yesterday` (Review Focus 2).
  - `Operations.test.tsx`: `shows the title, the line with the role, and the Demo badge with its tooltip`; `Add a note is disabled for a viewer, with "Operator role needed."`.
  - `NoteDialog.test.tsx`: `adds one note on c[001-004] and toasts "Note added to c[001-004]"`; `refuses an unknown node or a set that does not parse, and writes nothing`; `refuses a second line and 1001 characters`.
  - `NotesCard.test.tsx`: `says "on c[001-004]" for a note on several nodes`.
  - `App.test.tsx`: `/operations opens for a viewer`; `the sidebar lists Operations after Overview`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them. The page shows the Journal tab alone until Task 16.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(operations): the Operations page, and a note on several nodes`

### Task 7: The Journal tab

**Files:**
- Create: `src/pages/operations/JournalTab.tsx`, `src/pages/operations/JournalTab.test.tsx`, `src/pages/operations/useJournal.ts`, `src/pages/operations/useJournal.test.tsx`
- Modify: `src/pages/Operations.tsx`

**Interfaces:**
- Consumes: `queryJournal` (Task 3), `journalParams` (Task 6), `badgeOf` (Task 2), `formatFull`.
- Produces:
  - `useJournal(q: JournalQuery): { page: JournalPage | null; loading: boolean; error: string | null }`. It asks again when `q` or `board.revision` changes, and drops an answer to an older query.
  - `JournalTab()`, spec §8:
    - The controls write the URL. The period gives `since = now - period`; a later `?since` wins and shows as a removable `Tag` "Since your visit".
    - Person lists `page.authors`; Group lists the function groups of the snapshot's hosts. A group sends its hosts in `JournalQuery.hosts`, with the node filter's when both are set (the hosts in both).
    - A `DataTable` in `manual` mode, 25 rows a page, newest first. Its columns: When (`formatFull`, with the year, as the Logbook), Kind (`badgeOf`), What (the node set in mono, then the text, then ", part …", ", serial …", ", <ticket>" when set), Who (`Avatar` and name). The page goes back to 1 on a filter change.
    - A row's node links to `/hosts/<n>?tab=events`, or `?tab=inventory` for a logbook entry; a set to `/hosts?nodes=<set>`; an empty set has no link.
    - The note under the search, the empty state and its "Clear filters", spec §8.
    - A viewer gets a lock, an `EmptyState` with the `Lock` icon as Settings' Configuration tab has, "The journal holds notes and reasons: operators only.", and no query is sent.
- Cosmos: `DataTable`, `SearchInput`, `SegmentedControl` (All, Notes, Maintenances, Logbook, Actions), `Select`, `Input`, `Tag`, `Avatar`, `Badge`, `EmptyState`, `Link`.

- [ ] **Step 1: Write the failing tests:**
  - `useJournal.test.tsx`: `asks again when the board's revision moves`; `drops an answer to an older query`.
  - `JournalTab.test.tsx`:
    - `"NVMe" finds the c145 logbook entry`;
    - `"c017" finds an entry on c[001-032]`;
    - `the Notes chip filters, in the URL as ?kind=notes`;
    - `a group sends its hosts`;
    - `a node opens its Events tab, a logbook entry its Inventory tab, a set the Hosts page`;
    - `the Since your visit tag removes ?since`;
    - `a viewer sees the lock and no query is sent`;
    - `says "Nothing in the journal for these filters."`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(operations): the Journal tab`

### Task 8: End to end and README

**Files:**
- Create: `tests/e2e/operations.spec.ts`
- Modify: `tests/e2e/smoke.spec.ts`, `README.md`

- [ ] **Step 1: Write the tests:** smoke adds `{ path: '/operations', h1: 'Operations' }`. Spec e2e 9: "NVMe" finds the c145 logbook entry; the Notes chip filters; a viewer sees the lock.
- [ ] **Step 2: README** (spec, "The README", 10.1): Operations under Screens, with the Journal tab. The Known limitations line on the journal extends the existing one ("Notes, claims and the logbook live in the simulated BBUI store, which resets with the cluster.") rather than adding a second.
- [ ] **Step 3: Run** `make check`, `make test-e2e`, and `make test-e2e-image IMAGE=bluebanquise-ui:task-8`, then `docker rmi bluebanquise-ui:task-8`. Expected: PASS.
- [ ] **Step 4: Commit** `test(operations): end-to-end checks of the journal`

### Parallel groups (10.1)

| Group | Tasks | Waits for |
|---|---|---|
| 1 | 1 | 9.5 merged |
| 2 | 2 (a batch) | Task 1 (`ActionRecord`) |
| 3 | 3 | Task 2 |
| 4 | 4 ∥ 5 ∥ 6 | Task 3. 4 owns the UI senders and their tests, 5 `src/sim/`, 6 the page, `DemoBadge` and `NotesCard` |
| 5 | 7 | Task 6 (`Operations.tsx`) |
| 6 | 8 | all of the above |

`wire.ts` and `model.ts` belong to Task 2 then Task 3; `runAction.ts` to Task 1 then Task 3; `sim/index.ts` to Task 2, Task 3, then Task 5; `sim/director.ts` to Task 3 then Task 5; `NotesCard.test.tsx` to Task 2, Task 3, then Task 6; `Host.test.tsx` to Task 2, Task 3, then Task 4.

### PR checks (10.1)

- `make check`, `make test-e2e`, `make test-e2e-image` with the task's tag.
- Demo: Operations is in the sidebar; its Journal lists the history; a Drain from the palette on `c[001-004]` adds a row "Drain" by jdoe with its reason; the GPU scenario leaves its actions in it; a viewer gets the lock.

## PR 10.2: the Now tab (branch `feat/operations-now`)

### Task 9: Claims on node lists, last visits and first-seen times in the store

**Files:**
- Modify: `src/sim/bbui.ts`, `src/sim/bbui.test.ts`, `src/sim/world.ts`, `src/sim/steps.ts`, `src/sim/baseline.ts`

**Interfaces:**
- Consumes: 9.5's claims and its `endClaims` step; the journal (Task 2).
- Produces:
  - From 10.1: `ActionRecord` (`src/data/runAction.ts`) and `SimEntry` gain `outSince: number | null`, which `recordAction` stores. The seeds' End maintenance and Resume carry it.
  - `World.bbui.claims: SimClaim[]` replaces 9.5's map by host. `SimClaim { id: string; hosts: string[]; by: string; since: number }`, the id `c-<n>`.
  - `claimHosts(w, hosts: string[], user: string, takeOver: boolean, at = w.now): string[]`, the hosts taken.
    - Without `takeOver`, it takes the hosts nobody holds. With it, it takes every host, out of their old claims; a claim left with no host ends.
    - One `claim` entry, `take` or `take over`. With no host to take, it takes nothing and writes nothing.
    - It throws for an unknown host or an empty user.
  - `releaseHosts(w, hosts: string[], user: string): void`. It takes the hosts out of the user's claims and writes a `release` entry. It throws when the user holds none of them, 9.5's 409.
  - 9.5's `claim(w, host, user)` is `claimHosts(w, [host], user, true)`, and `release(w, host, user)` is `releaseHosts(w, [host], user)`. The host record's `claim` is the claim that holds the host.
  - `bbuiWorker: Step` replaces `endClaims`, last in `STEPS`, with no random draw. A claim ends when every host it holds is clear in the world: Supervision not in error or maintenance and not latched, a Slurm node idle, mixed or allocated, and no alert firing on it. A host whose pack is stale, or that no pack names, is not clear (store spec §6). The end writes a `claim` entry, action `ended`, text "Back in production", by `bbui`.
  - `World.bbui.lastVisit: Map<string, number>`; `markRead(w, user, at = w.now): number`.
  - `World.bbui.firstSeen: Map<string, number>`; `reportFirstSeen(w, at: number, keys: string[]): void` keeps a known key's time, sets `at` for a new one, and drops the keys not sent. The revision moves only when the map changed.
  - Seeds (spec §11, "Seeds"), through these functions so they write their entries:
    - claims: c098 by alice 2 h 40 min ago, io11 by jdoe 30 min ago, g013 by mlefevre 5 h ago, `c[211-212]` by jdoe 1 h 50 min ago; 9.5's c017 stays;
    - notes: io11 by jdoe, 25 min ago, "Purging old scratch, 4 TB to go"; c098 by mlefevre, 20 h ago, "IB port 1 errors climb, cable to check";
    - c088: the logbook entry "Fan replaced" by alice, 1 h ago, then a Resume by alice, 40 min ago, `outSince` 3 h 52 min ago;
    - c122: the logbook entry "DIMM A1 swapped" by mlefevre, 4 h ago, then End maintenance and Resume by mlefevre, 3 h 15 min ago, `outSince` 27 h ago;
    - jdoe's last visit, 16 h ago.

- [ ] **Step 1: Write the failing tests** in `sim/bbui.test.ts`:
  - `claimHosts takes the free hosts, every host with takeOver, and ends a claim left empty`;
  - `a Take it on an item someone just claimed takes only what is still free`;
  - `releaseHosts keeps the user's other hosts, and throws for hosts the user does not hold`;
  - `the worker ends a claim once all its hosts are clear, not when one is, with "Back in production" by bbui`;
  - `an alert-only claim ends with its alert`;
  - `a host whose Slurm read is stale keeps its claim`;
  - `a new problem on a host whose claim ended starts with no claim`;
  - `markRead sets the user's last visit to the world clock`;
  - `reportFirstSeen keeps, sets and drops keys, and moves the revision only on a change`;
  - `a new world holds the seeds`;
  - `the same world gives the same ids and times`.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** `./devctl run pnpm vitest run src/sim/`. Expected: PASS, no seeded figure moved.
- [ ] **Step 5: Commit** `feat(store): claims on node lists, last visits and first-seen times`

### Task 10: The board through the layers

**Files:**
- Modify: `src/data/wire.ts`, `src/data/model.ts`, `src/data/normalize/bbui.ts`, `src/data/normalize/bbui.test.ts`, `src/data/normalize/index.ts`, `src/data/normalize/index.test.ts`, `src/data/source.ts`, `src/sim/serialize/bbui.ts`, `src/sim/index.ts`, `src/sim/index.test.ts`, `src/sim/scenarios.ts`, `src/sim/scenarios.test.ts`, `src/pages/host/ClaimLine.tsx` (its call), `src/pages/Host.test.tsx`, `src/pages/host/production.ts`, `src/pages/host/production.test.ts`, `src/data/runAction.ts`, `src/data/runAction.test.ts`, `src/app/useIdentify.ts`
- Create: `src/data/day.ts`, `src/data/day.test.ts`, `src/data/production.ts`, `src/data/production.test.ts` (moved)

**Interfaces:**
- Consumes: Task 9.
- Produces:
  - From 10.1, with their reader:
    - `Identity` gains `user: string`, and `useIdentify` sends `{ user: USER, role }`.
    - The production rules move to `src/data/production.ts` with their tests: `HostInput`, `PackInput`, `Pack`, `Production`, `isStale`, `latchedAt`, `slurmOut`, `inMaintenance`, `productionOf`, `toHandle`, `leftProductionAt`. `src/pages/host/production.ts` re-exports them and keeps the rest, so its importers do not change.
    - `RunActionEnv` gains `outSince(hosts: string[]): number | null`. For End maintenance and Resume only, `runAction` reads it before sending and records it. `runEnvOf.outSince` builds each host's `HostInput` from the snapshot and `hostDetail`, with that host's own alerts and events, and takes the earliest `leftProductionAt`, nulls skipped.
    - The wire's `out_since`, on `BbuiBoardEntry` and in `POST /api/v1/journal`.
  - `Host.failed: string[]`: the checks that failed at the last pass, from the wire's `failed`, in the pack's order.
  - wire: `BbuiBoard` and `BbuiBoardEntry` as spec §11, without `plans` (Task 31).
  - model:
    ```ts
    export interface Claim { id: string; hosts: string[]; by: string; since: number }
    export interface BoardEntry {
      id: string; kind: 'note' | 'logbook' | 'action' | 'claim' | 'plan'; hosts: string[];
      action: string | null; by: string; at: number; outSince: number | null;
      /** null for a viewer. */
      text: string | null;
    }
    export interface Board {
      revision: number;
      claims: Claim[];
      claimByHost: ReadonlyMap<string, Claim>;
      me: { user: string; lastVisit: number | null };
      lastUpdates: ReadonlyMap<string, BoardEntry>;
      back: (BoardEntry & { title: string | null })[];
      sinceLastVisit: { notes: number; maintenances: number };
      firstSeen: ReadonlyMap<string, number>;
    }
    ```
  - `startOfDay(t: number, timeZone: string | undefined): number` in `src/data/day.ts`.
  - `boardOf(w, who: Identity, today: number): BbuiBoard` in `serialize/bbui.ts`, spec §11:
    - a viewer's `text` and `title` are null;
    - `last_updates`: by host, the newest entry on it in the last 7 days;
    - `back`: the End maintenance and Resume entries since the earlier of `today` and the last visit, 7 days at most. `title` is the newest logbook entry on those nodes written while they were out, else the newest note, else the entry's text;
    - `since_last_visit`: the `note` entries, and the entries of the Maintenances chip, written by someone else since the visit, or in the last 24 hours with none;
    - `first_seen` as kept.
  - `DataSource.setTimeZone(timeZone: string | undefined)`, called by `useIdentify` with the Times preference: the source computes `today = startOfDay(now, timeZone)`, as phase 2's client sends `?today=`. It rebuilds the board only when the revision, `today` or the identity moved, and keeps the same object otherwise.
  - `StoreActions`:
    - `claim(hosts: string[], user: string, takeOver: boolean): string[]`, the hosts taken;
    - `release(hosts: string[], user: string): void`;
    - `markRead(user: string): number`;
    - `reportFirstSeen(at: number, keys: string[]): void`.
    9.5's host page calls `claim([host], USER, true)` and `release([host], USER)`.
  - The GPU scenario's step "Operator acknowledges and starts maintenance" also calls `ctx.store.claim(['g042'], PRESENTER, false)`.

- [ ] **Step 1: Write the failing tests:**
  - `runAction.test.ts`: `gives End maintenance and Resume the time the hosts left production, read before sending`; `runEnvOf reads when c211 left production from the source`.
  - `day.test.ts`: `midnight of one instant in UTC and in Asia/Tokyo`.
  - `normalize/bbui.test.ts`: `turns the board into the model, claims indexed by host`; `drops a bad entry`.
  - `normalize/index.test.ts`: `keeps the failed checks of a host`.
  - `sim/index.test.ts`:
    - `the board is the same object while the revision and the day hold`;
    - `a viewer's board has no text and no title` (Review Focus 1);
    - `claim and release on a list publish`;
    - `back holds c088 and c122 today, titled "Fan replaced" and "DIMM A1 swapped"`;
    - `since_last_visit counts only what others wrote since the visit`.
  - `scenarios.test.ts`: `the GPU scenario claims g042 for jdoe at step 5, and the claim ends with its entry after the last step`.
  - `Host.test.tsx`: the claim tests of 9.5 pass with the list calls.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(store): the board, with claims, last visits, recent updates and returns`

### Task 11: The Operations thresholds in Settings

**Files:**
- Modify: `src/config.ts`, `src/config.test.ts`, `docker/config.json.template`, `src/pages/settings/ConfigurationTab.tsx`, `src/pages/Settings.test.tsx`, `README.md` (Configuration)
- Create: `src/pages/settings/OperationsSection.tsx`

**Interfaces:**
- Produces:
  - `interface OperationsConfig { stormWindowMin: number; stormRackPercent: number; ageAmberMin: number; ageRedMin: number; noUpdateMin: number }`, `DEFAULT_OPERATIONS`, `Config.operations`.
  - `validateConfig` reads each key as an integer in its range (Global Constraints), a digit string included, and falls back per key with the warning. When `ageAmberMin` is not below `ageRedMin`, both take their defaults.
  - The template writes the five defaults under `operations`.
  - `OperationsSection`: five number fields with the spec's labels, in the draft-and-Save pattern of the other keys, for the admin.
- Cosmos 0.12: `Input`, `Field`, as the other sections.

- [ ] **Step 1: Write the failing tests:**
  - `config.test.ts`: `reads the five keys`; `falls back per key out of range, with the banner`; `amber at or above red takes both defaults`; `takes digit strings, as the template writes them`.
  - `Settings.test.tsx`: `the admin edits Operations and saves`; `an operator sees the lock`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(settings): the thresholds of the Operations page`

### Task 12: The items, and their ages

**Files:**
- Create: `src/pages/operations/types.ts`, `issues.ts`, `issues.test.ts`, `age.ts`, `age.test.ts`, `opsFixtures.ts` (test helper), all in `src/pages/operations/`

**Interfaces:**
- Consumes: `Board`, `Host.failed` (Task 10); `OperationsConfig` (Task 11); `isStale`; `checkLabel`.
- Produces, in `types.ts`:
  ```ts
  export type Chip = 'Critical' | 'Error' | 'Down' | 'Warning' | 'Info' | 'Drained' | 'Maintenance';
  export interface Signal {
    host: string; cause: string;
    /** "Slurm: drained, IB link flapping"; `publicLabel` has no free text: "Slurm: drained". */
    label: string; publicLabel: string;
    /** Its name in "Also on these nodes": "Slurm down", "BMC answers". */
    also: string;
    chip: Chip; rank: number; at: number; silencedUntil: number | null;
  }
  export interface Item {
    /** `<cause>@<first node in inventory order>`. */
    key: string; cause: string; kind: 'issue' | 'maintenance';
    title: string; publicTitle: string; chip: Chip; rank: number;
    /** Inventory order. */
    hosts: string[];
    /** The racks that name it, and the nodes outside them. */
    racks: string[]; outside: number;
    /** The earliest signal time of its nodes. */
    start: number;
    signals: ReadonlyMap<string, Signal>;
    also: { label: string; count: number }[];
    silencedUntil: number | null;
    maintenance: { by: string; reason: string; since: number } | null;
  }
  export type Stage = 'detected' | 'taken' | 'maintenance' | 'back';
  export interface BackRow { key: string; hosts: string[]; title: string | null; by: string; at: number; outSince: number | null }
  ```
- Produces, in `issues.ts`:
  - `itemsOf(snapshot: Snapshot, board: Board, details: ReadonlyMap<string, HostDetail>, config: OperationsConfig): Item[]`, as spec §3 says: the signals table, which check, the `[user]` prefix dropped, silenced, inhibited, pending and host-less alerts, stale packs, the cause order on a node, the window anchored on the group's first node, maintenance groups, first-seen times, the rack rule and its titles, the keys.
  - The rack rule applies to Detected and Taken items alike: a group keeps its rack name once someone takes it. It never names a maintenance item.
  - `untimedKeys(snapshot: Snapshot): string[]`: the sorted `<host>|<cause>` keys of the signals with no time of their own.
  - `itemOfHost(items: readonly Item[], host: string): Item | undefined`.
  - `hostlessFiring(snapshot: Snapshot): number`.
  - Ranks: critical 0, error 1, warning 2, info 3, maintenance 4.
- Produces, in `age.ts`:
  - `formatDuration(ms: number): string`: "<1 min", "41 min", "3 h", "2 h 06", "1 d 3 h".
  - `ageTone(ms: number, config: OperationsConfig): 'success' | 'warning' | 'danger'`.
  - `noUpdateFor(item: Item, lastUpdateAt: number | null, now: number, config: OperationsConfig): number | null`: the time since the last update, or since the start with none, once past `noUpdateMin`.
  - `noUpdateText(ms: number): string`: "No update for 2 h 10".
- `opsFixtures.ts`: `seededOps(): { snapshot; board; details }` from `createWorld(NOW)` through the source, and builders for a hand-made snapshot and board.

- [ ] **Step 1: Write the failing tests** (spec, Tests, `issues.test.ts` and `age.test.ts`):
  - signals:
    - `each source gives its signal, and a stale pack gives none`;
    - `a host whose Supervision state is unknown gives no check and no maintenance signal`;
    - `one cause per node, in the order maintenance, NodeDown, check, other alert, Slurm down, Slurm drained`;
    - `the first failed check names it; a latched error that passes now takes the check of its newest Error event, else check:latched`;
    - `[supervision] dmesg and [jdoe] dmesg are one cause`;
    - `a silenced alert makes a signal marked silenced; an inhibited one never names its node; a pending one and a host-less one make none`;
  - grouping:
    - `5 min joins, 5 min 1 s starts a new group, a chain over 12 min gives three groups`;
    - `maintenance groups by who, reason and window`;
    - `a signal with no time takes its first-seen time`;
  - the rack rule:
    - `24 of 32 is not named, 25 is`;
    - `two racks read "Racks r05, r06 are down", with "+ 3 nodes" outside`;
    - `r00 counts all its hosts, whatever their type`;
    - `a maintenance item is never named by its rack`;
    - `a claimed group keeps its rack name`;
  - viewers: `the public title of a maintenance is "In maintenance", of a drain "Slurm: drained"` (Review Focus 1);
  - `itemOfHost finds the item by another node after its first node recovers`;
  - `the seeded world gives the items of spec §3`, Back today aside;
  - `the rack scenario: after step 1, one item "Rack r05 is down", c[129-160], 32 nodes, "Also on these nodes: BMC answers (32), Slurm down (32)"; after power returns, "BMC answers (bmc) in rack r05"; after step 5, none`, with `RACK_PLAY_TIMEOUT`;
  - `age.test.ts`:
    - `29:59 is green, 30:00 amber, 1:59:59 amber, 2:00:00 red, and other thresholds move them`;
    - `formatDuration writes each form`;
    - `noUpdateFor counts from the last update, else from the start`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them. One pass over the hosts, the signals bucketed by cause in a `Map`.
- [ ] **Step 4: Run** them. Expected: PASS.
- [ ] **Step 5: Commit** `feat(operations): compute the items of the Now tab from the packs`

### Task 13: Back today and the handover (a batch)

**Files:**
- Create: `src/pages/operations/backToday.ts`, `backToday.test.ts`, `handover.ts`, `handover.test.ts`

**Interfaces:**
- Consumes: `Item`, `BackRow` (Task 12); `productionOf`.
- Produces:
  - `backRowsOf(board: Board, hosts: readonly Host[], inItem: ReadonlySet<string>, from: number): BackRow[]`. It takes the End maintenance and Resume entries of `board.back` at or after `from`. It keeps their hosts in production now and in no item, each host once, in its newest entry, and drops a row left with no host. The key is `back:<entry id>`.
  - `medianOut(rows: readonly BackRow[]): number | null`, over the rows with `outSince`.
  - `interface Handover { since: number; fromVisit: boolean; newIssues: number; returned: number; notes: number; maintenances: number }`.
  - `handoverOf(items: readonly Item[], board: Board, hosts: readonly Host[], now: number): Handover`. `since` is the last visit, else 24 hours ago. New issues are issue items that started after it; returned counts the rows of `backRowsOf` from it; notes and maintenances are `board.sinceLastVisit`.

- [ ] **Step 1: Write the failing tests:**
  - `backToday.test.ts` (spec, Tests): `an entry today on hosts in production counts`; `yesterday's is left out`; `a host in an item is left out`; `a host in two entries counts once, in the newer`; `the title is null for a viewer's board`; `out time, and null when unknown`; `the median`.
  - `handover.test.ts`: `counts the four from a board built by hand`; `with no record, counts the last 24 hours`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** them. Expected: PASS.
- [ ] **Step 5: Commit** `feat(operations): returns to production and the handover counts`

### Task 14: Stages, rows and filters

**Files:**
- Create: `src/pages/operations/stages.ts`, `stages.test.ts`, `rows.ts`, `rows.test.ts`

**Interfaces:**
- Consumes: Task 12; `BackRow` rows from Task 13's `backRowsOf`, passed in; `productionSteps` (host plan Task 20).
- Produces, in `stages.ts`:
  ```ts
  export interface Who { holders: { user: string; count: number }[]; total: number; mine: boolean; startedBy: string | null }
  export type LastUpdate =
    | { kind: 'entry'; at: number; by: string; entryKind: BoardEntry['kind'] | 'drain'; text: string | null }
    | { kind: 'step'; step: number; total: number; text: string | null }
    | { kind: 'ready'; ready: number; total: number }
    | { kind: 'out'; ms: number | null };
  export interface Row {
    key: string; stage: Stage; item: Item | null; back: BackRow | null; hosts: string[];
    /** Detected and Taken: the item's start; maintenance: its since; Back: its time. */
    at: number;
    who: Who; lastUpdate: LastUpdate | null; noUpdateFor: number | null; ready: number;
    /** With ?since=visit: started after the visit. */
    isNew: boolean;
    action: 'take' | 'takeOver' | 'finish' | null;
  }
  export interface Stages { rows: Row[]; counters: Record<Stage, { count: number; line: string }> }
  export interface StagesInput {
    items: readonly Item[]; back: readonly BackRow[]; board: Board; snapshot: Snapshot;
    details: ReadonlyMap<string, HostDetail>; config: OperationsConfig;
    window: { kind: 'today' | 'visit'; from: number };
  }
  export function stagesOf(input: StagesInput): Stages;
  ```
  - The stage, Who and "ready to finish" follow spec §4 and §5. A node is ready when steps 1 and 2 of `productionSteps` are done.
  - Last update follows spec §5: a board entry after the item's start, or a person's drain at `slurmReasonAt`; for one node in maintenance the first step not done; for more, "2 of 4 ready to finish"; for a Back row its time out.
  - The counters' lines use this plan's copy: "5 nodes, oldest 3 h (svc4)"; "1 without news for 2 h", else "4 nodes"; "3 nodes, 1 ready to finish"; "median 2 h 06 out of production". With `window.kind === 'visit'` the fourth counter is labelled "Returned since your visit".
  - `action` is `take` for Detected, `takeOver` when every node is someone else's, `finish` for a one-node maintenance item ready to finish.
- Produces, in `rows.ts`:
  - `byDefaultOrder(a: Row, b: Row): number`: stage, then rank, then the oldest.
  - `filterRows(rows, f: { who: 'all' | 'mine' | 'unclaimed'; stage: Stage | null; q: string }, canRead: boolean): Row[]`. The search matches a node, also inside a folded set; the title, the public one for a viewer; and the names in Who.
  - `splitRows(rows: readonly Row[], by: 'cause' | 'person' | 'rack', rackOf: (host: string) => string): Row[]`: one row per person or rack, keys suffixed `#<person>` or `#<rack>`.
  - `whoCounts(rows): { all: number; mine: number; unclaimed: number }`.

- [ ] **Step 1: Write the failing tests:**
  - `stages.test.ts` (spec, Tests):
    - `Detected and Taken follow the claims; a partial claim reads "jdoe, on 21 of 32 nodes"; a maintenance with no claim reads "started by mlefevre"`;
    - `the counters' lines`;
    - `ready to finish, from steps 1 and 2`;
    - `Back today counts since midnight; with ?since=visit, "Returned since your visit" counts since the visit`;
    - `an entry at 23:50 yesterday in the chosen zone is not today`;
    - `Last update: a note after the start, a person's drain, nothing older than the start; a viewer gets no text`;
    - `"No update for 2 h 40" on Taken only`;
    - `each row's action`;
    - `the GPU scenario: g042 Detected on GPUXidError, jdoe's after step 5, In maintenance, then Back today after the last step`, with an explicit timeout.
  - `rows.test.ts`:
    - `orders by stage, then rank, then the oldest`;
    - `Mine and Unclaimed, Back today aside`;
    - `the search matches c140 inside c[129-160], a title, a name`;
    - `a viewer's search does not match a hidden reason` (Review Focus 1);
    - `splits a row by person and by rack, with the same cause`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** them. Expected: PASS.
- [ ] **Step 5: Commit** `feat(operations): stages, rows and filters of the Now tab`

### Task 15: The counters and the table

**Files:**
- Create: `src/pages/operations/useOperations.ts`, `useOperations.test.tsx`, `useReportFirstSeen.ts`, `StageCounters.tsx`, `StageCounters.test.tsx`, `ItemsTable.tsx`, `ItemsTable.test.tsx`
- Modify: `src/app/Shell.tsx`

**Interfaces:**
- Consumes: Tasks 12 to 14.
- Produces:
  - `useMaintenanceDetails(): ReadonlyMap<string, HostDetail>`: the details of the hosts whose Supervision says maintenance, read once per snapshot.
  - `useOperations(window: StagesInput['window']): { items: Item[]; back: BackRow[]; stages: Stages; board: Board; hostless: number; stale: { pack: 'supervision' | 'operation' | 'slurm'; since: number | null }[] }`.
  - `useReportFirstSeen()`, in the Shell. It sends `store.reportFirstSeen(now, untimedKeys(snapshot))` when the key set changes, with no role gate.
  - `StageCounters({ counters, stage, onStage }: { counters: Stages['counters']; stage: Stage | null; onStage(stage: Stage | null): void })`: `PipelineStages` with `showConversion={false}`, the dots of spec §5, and a "Show all stages" button after it while a stage is picked.
  - `ItemsTable({ rows, canAct, canRead, onTake, onFinish })`, spec §5:
    - columns Stage, What, Nodes, Age, Who, Last update, and the action;
    - my rows have the blue edge and "yours" read out;
    - the age is a dot in its tone, then the text;
    - 25 rows a page, each column sortable.
    A row is not a button until Task 28.
- Cosmos 0.12: `PipelineStages`, `DataTable`, `Badge`, `Avatar`, `AvatarGroup`, `Button`, `Tooltip`.

- [ ] **Step 1: Write the failing tests:**
  - `StageCounters.test.tsx`: `four stages with their counts and lines`; `a pick calls onStage, and Show all stages clears it`.
  - `ItemsTable.test.tsx`:
    - `marks my rows "yours"`;
    - `the age dot follows the thresholds and the text carries the value`;
    - `Who reads "jdoe, on 21 of 32 nodes", "you", "nobody"`;
    - `Last update reads 25 min ago: "Purging old scratch, 4 TB to go", and 25 min ago: note by jdoe for a viewer`;
    - `c098 reads "No update for 2 h 40" in amber`;
    - `Take it on Detected, Take over… when every node is someone else's, Finish on a one-node maintenance ready to finish`;
    - `a viewer's Take it is disabled with "Operator role needed."`.
  - `useOperations.test.tsx`: `reports the untimed keys once per change, not every tick`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(operations): the stage counters and the table of the Now tab`

### Task 16: The Now tab and the band

**Files:**
- Create: `src/pages/operations/NowTab.tsx`, `NowTab.test.tsx`, `HandoverBand.tsx`, `HandoverBand.test.tsx`
- Modify: `src/pages/Operations.tsx`, `src/pages/Operations.test.tsx`, `src/pages/operations/params.ts`, `params.test.ts`

**Interfaces:**
- Consumes: Task 15; `handoverOf` (Task 13); `startOfDay`; `useStoreWrite`.
- Produces:
  - `OPERATIONS_TABS = ['now', 'journal'] as const`: Now first, the default, out of the URL. Now's badge counts the Detected and Taken items.
  - `nowParams(params): { stage: Stage | null; who: 'all' | 'mine' | 'unclaimed'; group: 'cause' | 'person' | 'rack'; q: string; sinceVisit: boolean }`, from `?stage`, `?who`, `?group`, `?q`, `?since=visit`. A value it does not read is its default.
  - `NowTab()`, spec §5:
    - the window is midnight in the Times zone, or the last visit with `?since=visit`, which shows the removable tag "Since your visit, yesterday 18:04";
    - the filters row: a `SegmentedControl` "All 12", "Mine 2", "Unclaimed 5"; "Group by"; the search;
    - the stale notices, each a sentence and a `StaleBadge`: "Slurm has no fresh data since 10:02 UTC: drains and downs are left out until it answers.", and for the others "Supervision has no fresh data since …: checks and maintenances are left out until it answers." and "Operation has no fresh data since …: power is shown as unknown.";
    - the host-less line, "1 firing alert is not about a host: Alerts", or "3 firing alerts are not about a host: Alerts";
    - the empty states of spec §5.
  - Take it: `store.claim(free hosts, USER, false)` through `useStoreWrite`, toast `` `You are on ${fold(taken)}` ``.
  - Take over…: a `Modal.Alert` with the host spec's text, "mlefevre is on c017 since 09:10 UTC. Take over?", or "alice and mlefevre are on these nodes. Take over?" for several holders; confirm "Take over", then `claim(all, USER, true)`.
  - Finish: a link to `/hosts/<node>#back-to-production`.
  - `HandoverBand({ handover, canRead })` under the header on every tab, spec §2. "See what changed" opens Now with `?since=visit`. "Mark as read" calls `store.markRead(USER)` straight, not through `useStoreWrite`: a viewer may mark as read.
- Cosmos: wave 1 `StaleBadge`; 0.12 `Tabs` (`badge`), `SegmentedControl`, `Select`, `SearchInput`, `Tag`, `Modal.Alert`, `EmptyState`, `Link`, `Button`.

- [ ] **Step 1: Write the failing tests:**
  - `params.test.ts`: `the Now tab is the default`; `nowParams falls back on ?stage=foo, ?who=bar and ?group=baz` (Review Focus 2).
  - `NowTab.test.tsx`:
    - `?stage=taken filters, and a filter change keeps the other parameters`;
    - `?who=mine shows io11 and c[211-212]`;
    - `?since=visit marks the new items "New" and counts "Returned since your visit"`;
    - `Take it on c145 claims it and toasts "You are on c145"`;
    - `Take over… asks first, then takes every node`;
    - `a stale Slurm shows its notice, and no drain row`;
    - `the host-less line links to /alerts`;
    - `says "Nothing to handle" with its sentence`.
  - `HandoverBand.test.tsx`:
    - `counts, links and Mark as read`;
    - `a viewer gets plain text for notes and maintenances, and can mark as read`;
    - `"Nothing new since your visit"`;
    - `"In the last 24 hours" with no record`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(operations): the Now tab and the band "Since your visit"`

### Task 17: Finish's landing, end to end and README

**Files:**
- Modify: `src/pages/Host.tsx` (or `src/pages/host/BackToProduction.tsx`), `src/pages/Host.test.tsx`, `tests/e2e/operations.spec.ts`, `README.md`, `docs/cosmos-ports.md`

- [ ] **Step 1: Write the failing test** in `Host.test.tsx`: `/hosts/c211#back-to-production focuses the card's heading`.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement** it: the page focuses the heading once the card shows, when the hash names it.
- [ ] **Step 4: Write the end-to-end tests** (spec e2e 1 to 4, 12, and 13's Now and Journal parts):
  - 1: Operations in the sidebar; the seeded counters and rows, Back today aside;
  - 2: Mine shows io11 and `c[211-212]`; c098 shows "No update for 2 h";
  - 3: Take it on c145 moves it to Taken with "you"; after a reload it is Detected again;
  - 4: the rack scenario's step 1 gives one row "Rack r05 is down" with 32 nodes, within the default timeout;
  - 12: as a viewer, Last update reads who, when and kind with no text, the Journal is locked, and Take it is disabled with its reason;
  - 13: at 390 px, Now and Journal have no horizontal scroll; at 1280 and 1440 px, the table has its seven columns and nothing is clipped.
- [ ] **Step 5: README** (spec, "The README", 10.2), with spec §4's limitation: actions run outside BBUI leave no entry, so their nodes do not show in Back today. And the `PipelineStages` gap in `docs/cosmos-ports.md`.
- [ ] **Step 6: Run** `make check`, `make test-e2e`, and `make test-e2e-image IMAGE=bluebanquise-ui:task-17`. Expected: PASS.
- [ ] **Step 7: Commit** `test(operations): end-to-end checks of the Now tab`

### Parallel groups (10.2)

| Group | Tasks | Waits for |
|---|---|---|
| 1 | 9 ∥ 11 | 9: 10.1 merged. 11: nothing of 10.x (it can start once 9.1, 9.2 and the go are in) |
| 2 | 10 | Task 9 |
| 3 | 12 | Tasks 10 and 11 |
| 4 | 13 ∥ 14 | Task 12 |
| 5 | 15 | Tasks 13 and 14 |
| 6 | 16 | Task 15 |
| 7 | 17 | Task 16 |

`sim/bbui.ts` belongs to Task 9, `serialize/bbui.ts`, `source.ts`, `model.ts` and `wire.ts` to Task 10. `Operations.tsx` and `params.ts` to Task 16. `Shell.tsx` to Task 15.

### PR checks (10.2)

- `make check`, `make test-e2e`, `make test-e2e-image` with the task's tag.
- Demo: Now opens first, with the seeded counters and rows; Take it on c145 moves it to Taken; the band says what changed since jdoe's visit; the rack scenario's step 1 gives one row of 32 nodes; Settings, Configuration has the Operations section for the admin.

## PR 10.3: one dialog for an action on one node or many (branch `feat/node-actions`)

### Task 18: The menus and the guards (a batch)

**Files:**
- Create: `src/components/actions/menuItems.ts`, `menuItems.test.ts`, `guards.ts`, `guards.test.ts`
- Modify: `src/components/actionAsks.ts` (`NodeActionKey`)

**Interfaces:**
- Consumes: `productionOf` (Task 1); `actionAsks.ts` (9.1, 9.3).
- Produces:
  - `type NodeActionKey = Exclude<ActionKey, 'probe'> | 'takeOut' | 'note' | 'editInventory'` in `actionAsks.ts`. Task 27 adds `'silence' | 'expireSilence'`.
  - `type MenuGroup = 'power' | 'boot' | 'production' | 'supervision' | 'slurm' | 'inventory'`.
  - `interface MenuItem { key: NodeActionKey; group: MenuGroup; label: string; description: string; hosts: string[]; leftOut: { host: string; why: string }[]; disabled: string | null; dot: boolean }`.
  - `menuItems(hosts: readonly Host[], ctx: { role: StoreRole; staleOperation: boolean }): MenuItem[]`, spec §7's table, in its order.
    - On one host it is the host page's menu: Start or End maintenance, Drain or Resume, whichever applies, with their texts ("Already on."). Production shows only on a Slurm node in production. Inventory is the admin's, on one node only.
    - On more, each item shows, disabled with the spec's text when it applies to none. The admin rule disables Power on, off and reset with "Admin only on more than one node.".
    - The words of "Left out" (my copy): "already on", "already off", "not on", "not a Slurm node in production", "already in maintenance", "not in maintenance", "no latched error", "not a Slurm node", "already drained", "not drained or down".
  - `handleCount(items: readonly MenuItem[]): number`: N, the dotted items.
  - `guards.ts`:
    - `TYPED_COUNT_ABOVE = 16`, `BATCH_SIZE = 8`, `BATCH_GAP_MS = 10_000`;
    - `needsTypedCount(key: NodeActionKey, count: number): boolean`: above 16, every key but `note`;
    - `isPowerChange(key): boolean`: on, off and reset;
    - `adminOnly(key, count): boolean`;
    - `batchesOf(key, hosts: string[], order: ReadonlyMap<string, number>): string[][]`: a power change on more than 8 hosts in chunks of 8, in inventory order; anything else in one list;
    - `batchText(n: number): string`: "In 12 batches of 8, 10 s apart: about 2 minutes. Keep this tab open until the last batch is sent. Batches cannot be stopped once started." Under a minute it reads "about 20 seconds".

- [ ] **Step 1: Write the failing tests** (spec, Tests):
  - `menuItems.test.ts`:
    - `each item's hosts and disabled reason on a mixed set`;
    - `the admin rule on one node and on two`;
    - `on one node, the dots and N equal the host page's`;
    - `Inventory on one node only, for the admin`;
    - `left-out hosts carry their word`;
    - `with stale Operation data no power item is disabled`.
  - `guards.test.ts`:
    - `16 needs no count, 17 does, a note never`;
    - `8 nodes are one batch, 9 two, 96 twelve, in inventory order`;
    - `Next boot is never batched`;
    - `batchText for 3 and 12 batches`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** them. Expected: PASS.
- [ ] **Step 5: Commit** `feat(actions): the node menus and the guards for large sets`

### Task 19: The impact

**Files:**
- Create: `src/components/actions/impact.ts`, `impact.test.ts`

**Interfaces:**
- Consumes: `NodeActionKey` (Task 18); `Host.failed`, `Host.latched`; `createJobsOn` (host plan Task 12); `checkLabel`.
- Produces: `impactOf(key: NodeActionKey, hosts: string[], s: Pick<Snapshot, 'hosts' | 'jobs' | 'alerts' | 'silences'>): { text: string; warning: boolean }[]`, one line each, spec §7's impact table. Silence lines come in Task 27.

- [ ] **Step 1: Write the failing tests:** `impact.test.ts`, `it.each` over the table: "6 running jobs of 4 users keep running. No new job starts on these nodes." with "c303 is idle: it is drained at once."; the Take out lines; "c017 keeps its latched error."; "c211 failed Kernel errors (`dmesg`) at its last pass: the next pass will latch an error."; "c145 still fails: the next pass writes a new error."; "c017 still has a latched error." as a warning; "Kills 6 running jobs of 4 users."; "Powers on 3 nodes."; "Sets the next boot of 4 nodes to the network (PXE).".
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** it. Expected: PASS.
- [ ] **Step 5: Commit** `feat(actions): say what an action does to the nodes before it is sent`

### Task 20: Batches, take-out chains, and `useNodeAction`

**Files:**
- Create: `src/components/actions/useBatches.ts`, `useBatches.test.tsx`, `BatchRunner.tsx`, `takeOut.ts`, `takeOut.test.ts`, `useNodeAction.ts`, `useNodeAction.test.tsx`
- Modify:
  - `src/app/Shell.tsx`;
  - batches in the journal: `src/data/runAction.ts` and its test, `src/data/wire.ts`, `src/data/model.ts`, `src/data/normalize/bbui.ts`, `src/sim/bbui.ts`, `src/pages/operations/JournalTab.tsx` and its test

**Interfaces:**
- Consumes: Task 18; `useRunAction` (Task 4); `actionAsks.ts`.
- Produces:
  - `ActionRequest.batches?: number`, `ActionRecord.batches: number | null`, `BbuiJournalEntry.batches`, `JournalEntry.batches`. The Journal's What column ends with "in 3 batches" when there is more than one.
  - `interface BatchState { hosts: string[]; due: number; sentAt: number | null; job: string | null; refused: string | null }`.
  - `interface SentAction { id: string; key: NodeActionKey; hosts: string[]; reason: string; by: string; sentAt: number; jobs: string[]; batches: BatchState[] | null }`.
  - `BatchRunner`, a provider in the Shell, and `useBatches(): { start(key: NodeActionKey, batches: string[][], reason: string): SentAction; get(id: string): SentAction | undefined }`.
    - It sends the first batch at once, then one every `BATCH_GAP_MS` with `setTimeout`, each through the gate.
    - A role that lost the right (a viewer, or an operator for a power change on more than one node) leaves the rest unsent, "Not sent: your role changed.". A page change stops nothing.
  - `takeOutNext(drain: ActionJob): string[] | null`: once the drain job ended, the hosts whose result is ok; null while it runs. The `BatchRunner` also follows take-outs on several nodes: when the drain job ends, it sends Start maintenance on those hosts, with `journalAs: null`.
  - `useNodeAction(): (key: NodeActionKey | 'probe', hosts: string[], reason: string) => SentAction | null`. It applies the role gate and the admin rule, toasts with `actionToast`, sends power changes on more than 8 hosts through `useBatches`, and starts take-out chains. Every key carries its reason; Probe now carries none.

- [ ] **Step 1: Write the failing tests:**
  - `useBatches.test.tsx`, with fake timers (spec, Tests):
    - `sends batches 10 s apart, in inventory order`;
    - `a role lost stops the rest, with "Not sent: your role changed."`;
    - `a page change does not stop them`.
  - `takeOut.test.ts`: `starts maintenance on the hosts whose drain succeeded, once the job ended`.
  - `useNodeAction.test.tsx`:
    - `an operator's power on two nodes sends nothing`;
    - `Next boot on 20 nodes is one call`;
    - `Take out on 4 nodes chains Start maintenance after the dialog closed`;
    - `each request goes through runAction with its reason`.
  - `runAction.test.ts`: `records how many batches`. `JournalTab.test.tsx`: `says "in 3 batches"`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them. Timers live here, in the UI, never in `src/sim/`.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(actions): power in batches and take-outs that outlive the page`

### Task 21: The action dialog and its result

**Files:**
- Create: `src/components/actions/ActionDialog.tsx`, `ActionDialog.test.tsx`, `ResultView.tsx`, `ResultView.test.tsx`, `NodeActionDialogs.tsx`
- Modify: `src/pages/operations/NoteDialog.tsx` (`hosts?: string[]`: a fixed set, its Nodes field hidden)

**Interfaces:**
- Consumes: Tasks 18 to 20; `PACK_NAMES`; `REASON_ASKS` limits; `STORE_TEXT_MAX`.
- Produces:
  - `ActionDialog({ item, context, prefill, onClose, returnFocus }: { item: MenuItem; context: string | null; prefill: string; onClose(): void; returnFocus?: RefObject<HTMLElement | null> })`, spec §7, "The dialog":
    - the title, "Drain 4 nodes" or "Drain c017"; the context, a `Badge` with the system, then `context`;
    - one removable `Tag` per node, the last one not removable; past 16, the folded set and "Show the 96"; then "Left out: c301, c302 (already on)";
    - the reason: required, prefilled, the cursor at its end, with the limit of the action's ask and the hint of spec §7;
    - the impact lines; `batchText` for a batched power change;
    - "Type 96 to confirm" above 16 nodes. The field is checked against the nodes the dialog holds now: removing a tag clears it, and at 16 nodes or fewer it goes (Review Focus 3);
    - Confirm reads like the title, `danger` for Drain, Take out, Power off and Power reset. A refusal at send shows the pack's message under Confirm, and nothing is sent or written.
  - `ResultView({ sent, onRetry, onClose }: { sent: SentAction; onRetry(hosts: string[]): void; onClose(): void })`, spec §7, "The result":
    - the title "Drain 4 nodes: 3 of 4 done" and "Sent at 11:21 by jdoe";
    - one row per node from `ActionJob.results`: done, failed with its Retry, not done yet; a batch's row says "Batch 3 of 12, at 11:21:40";
    - "Retry the 2 failed"; "Open c304" when exactly one failed; Close;
    - the journal line, `` `Journal: jdoe ${verb} ${fold(hosts)}, "${reason}"` ``, with the verbs: acknowledged the error of, started maintenance on, ended maintenance on, took out of production, drained, resumed, powered on, powered off, reset, set the next boot to network (PXE) on, to disk on, to BIOS setup on;
    - "3 of 4 done" is a `role="status"`, read once, at the end.
  - Retry goes back to the form with the failed nodes and the same reason. Above 16 nodes it asks the count again; otherwise it sends at once.
  - `NodeActionDialogs({ request, context, prefill, onClose }: { request: { item: MenuItem; returnFocus?: RefObject<HTMLElement | null> } | null; context: string | null; prefill: string; onClose(): void })`: `ActionDialog` for every key but `note` (`NoteDialog` with the item's hosts) and `editInventory` (no dialog). It closes on a role change and sends nothing.
- Cosmos: wave 1 `Modal` `initialFocus` and `returnFocus`; 0.12 `Modal`, `Tag`, `Input`, `Button`, `Badge`, `Spinner`, `Link`.

- [ ] **Step 1: Write the failing tests** (spec, Tests, `ActionDialog.test.tsx`):
  - `prefills the reason with the cursor at its end`;
  - `lists the left-out nodes with their word`;
  - `with 17 nodes, Confirm stays disabled until "17" is typed`;
  - `removing a tag clears the typed count and asks the new one; at 16 nodes the field goes` (Review Focus 3);
  - `the last tag cannot be removed`;
  - `shows the impact and the batches`;
  - `a refusal shows the pack's message, and nothing is written`;
  - `a role change closes the dialog and sends nothing`.
  - `ResultView.test.tsx`:
    - `a row per node: done with its detail, failed with Retry, a spinner while running`;
    - `Retry the 2 failed sends them with the same reason`;
    - `a retry of 17 nodes asks the count again`;
    - `Open c304 when one failed`;
    - `the journal line`;
    - `the status is read once, at the end`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** them. Expected: PASS.
- [ ] **Step 5: Commit** `feat(actions): one dialog for an action on one node or many, with its result per node`

### Task 22: `NodeMenus`, and the host page on it

**Files:**
- Create: `src/components/actions/NodeMenus.tsx`, `NodeMenus.test.tsx`
- Delete: `src/pages/host/ActionsMenu.tsx`
- Modify: `src/pages/host/HostPageHeader.tsx`, `HostPageHeader.test.tsx`, `HostActionDialogs.tsx`, `NeedsAttention.tsx`, `useStepRun.ts` and its test, `src/pages/Host.tsx`, `Host.test.tsx`, `tests/e2e/focus.spec.ts`, `tests/e2e/host-page.spec.ts`

**Interfaces:**
- Consumes: Tasks 18 to 21.
- Produces:
  - `NodeMenus({ hosts, onOpen, returnFocus }: { hosts: readonly Host[]; onOpen(item: MenuItem, returnFocus: RefObject<HTMLElement | null>): void })`: Probe now (a button, `useNodeAction('probe', …)`, no dialog), Power ▾, Actions ▾ (N), with the host page's names, tooltips and widths.
  - The host page's header renders `NodeMenus` with its one host. Its reason and confirm dialogs go through `NodeActionDialogs`, prefilled with the title of the first Needs attention row. The run, the take-out, Take over and the logbook stay in `HostActionDialogs`.
  - Spec §15, items 1 and 3: Resume, Power on and Next boot device ask a reason on the host page. "Run the remaining steps" passes its reason to every step, Resume included, so its dialog always asks a reason, prefilled from step 1's record.
- Cosmos: wave 1 `Menu.Trigger` `variant`, `Menu.Item` `description`; 0.12 `Menu`, `Menu.Group`, `Badge` (`appearance="dot"`), `Button`, `Tooltip`.

- [ ] **Step 1: Write the failing tests:**
  - `NodeMenus.test.tsx`: `on c017, the same items, dots and N as the host page's menu`; `on four nodes, each item says its count or why it is disabled`.
  - `HostPageHeader.test.tsx`: `Power on asks a reason`; `Resume asks a reason and writes it in the journal`.
  - `useStepRun.test.tsx`: `the run sends its reason to Resume`.
  - `Host.test.tsx`: `the run dialog always asks a reason`.
  - e2e focus: the dialogs open from the Actions trigger and give the focus back to it.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them. The old page at `/hosts_oldpage/` keeps its own buttons, and so `PowerMenu`.
- [ ] **Step 4: Run** `make check`, then `tests/e2e/focus.spec.ts` and `tests/e2e/host-page.spec.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(host): act through the shared menus and dialog`

### Task 23: The palette, end to end and README

**Files:**
- Modify: `src/app/Palette.tsx`, `src/app/Palette.test.tsx`, `tests/e2e/operations.spec.ts`, `README.md`

**Interfaces:**
- Consumes: `menuItems`, `NodeActionDialogs` (Tasks 18 and 21).
- Produces: the palette's Drain…, Start maintenance… and Power reset… on a node set open `NodeActionDialogs` with that set's `MenuItem`. A disabled item shows its reason in the palette.

- [ ] **Step 1: Write the failing tests:**
  - `Palette.test.tsx`:
    - `Drain… on c[001-017] asks "Type 17 to confirm"`;
    - `Power reset… on two nodes is disabled for an operator with "Admin only on more than one node."`;
    - `Power reset… on c[001-017] for the admin goes in 3 batches`.
  - e2e 7's palette half: as the admin, Power reset on `c[001-017]` with "17" typed shows "Batch 3 of 3", then 17 rows done, in a test of 60 s.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** it. The palette's own reason and confirm dialogs go.
- [ ] **Step 4: README** (spec, "The README", 10.3).
- [ ] **Step 5: Run** `make check`, `make test-e2e`, and `make test-e2e-image IMAGE=bluebanquise-ui:task-23`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(palette): act on a node set through the shared dialog and its guards`

### Parallel groups (10.3)

| Group | Tasks | Waits for |
|---|---|---|
| 1 | 18 | 10.2 merged |
| 2 | 19 ∥ 20 | Task 18 (`NodeActionKey`) |
| 3 | 21 | Tasks 19 and 20 |
| 4 | 22 ∥ 23 | Task 21. 22 owns the host page, 23 the palette |

`actionAsks.ts` belongs to Task 18. `NoteDialog.tsx` to Task 21. `Shell.tsx` to Task 20.

### PR checks (10.3)

- `make check`, `make test-e2e`, `make test-e2e-image` with the task's tag.
- Demo: on `/hosts/c017`, Resume asks a reason and shows its result per node; the palette's Power reset on `c[001-017]`, as the admin, asks "17" and runs in three batches while you open another page; the Journal reads "in 3 batches".

## PR 10.4: the issue panel (branch `feat/operations-panel`)

### Task 24: The thread read

**Files:**
- Modify: `src/data/wire.ts`, `src/data/model.ts`, `src/data/normalize/bbui.ts` and its test, `src/data/source.ts`, `src/sim/serialize/bbui.ts`, `src/sim/index.ts`, `src/sim/index.test.ts`, `src/sim/bbui.test.ts`

**Interfaces:**
- Produces:
  - wire: `BbuiThread { entries: BbuiJournalEntry[]; more: boolean }`, documented as `GET /api/v1/thread?hosts=<set>&since=<ISO>`.
  - `threadOf(w, hosts: string[], since: number, who: Identity): BbuiThread`: the entries on those nodes since then, at most the 200 newest, given oldest first, `more` true when older ones were left out (Review Focus 5). A viewer is refused.
  - `fromBbuiThread(wire): { entries: JournalEntry[]; more: boolean }`, oldest first.
  - `DataSource.queryThread(hosts: string[], since: number): Promise<{ entries: JournalEntry[]; more: boolean }>`. It rejects for a viewer.

- [ ] **Step 1: Write the failing tests:**
  - `bbui.test.ts`: `the thread of c[301-304] since a time, oldest first`; `past 200 entries, the 200 newest, and more is true` (Review Focus 5).
  - `sim/index.test.ts`: `queryThread refuses a viewer`.
  - `normalize/bbui.test.ts`: `keeps the thread oldest first`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(store): read the thread of a set of nodes`

### Task 25: Silences on node lists, and silences until a maintenance ends

**Files:**
- Modify:
  - data: `src/data/source.ts` (`Actions.silence`, `StoreActions.linkSilence`), `src/data/wire.ts` (the write);
  - simulator: `src/sim/world.ts` (`SimSilence.matchers`, `World.bbui.silenceLinks`), `src/sim/alerts.ts` and its test, `src/sim/serialize/alerts.ts`, `src/sim/baseline.ts` (svc4's silence), `src/sim/bbui.ts` (links, the worker) and its test, `src/sim/index.ts`;
  - Alerts: `src/pages/alerts/useAlertActions.ts`, `src/pages/Alerts.test.tsx`;
  - `src/data/normalize/alerts.test.ts` (a regex matcher)

**Interfaces:**
- Produces:
  - `Actions.silence(s: { alertname?: string; hosts?: string[]; endsAt: number; comment: string }, user: string): string`. It throws, and changes nothing, for no matcher, an `endsAt` not after now, an empty comment or no user.
  - `SimSilence.matchers: { alertname?: string; hosts?: string[] }`, and the comment it was given.
  - Serialized: one host is `host="c301"`, several are `host=~"c301|c302"` (`isRegex: true`). `suppressions` matches a host in the list, never by prefix.
  - The Alerts page sends `{ alertname, hosts: [host], endsAt: now + 2 h, comment: SILENCE_COMMENT }` through `runAction`, with `SILENCE_COMMENT` moved from the simulator to the page.
  - `SILENCE_UNTIL_MAINTENANCE_MS = 7 * 24 * 3600e3`.
  - `linkSilence(w, silenceId: string, hosts: string[]): void`; `StoreActions.linkSilence(silenceId, hosts): void`. Each link is `{ silence: string; hosts: string[] }`.
  - `bbuiWorker` also expires a linked silence once none of its hosts is in maintenance, if it is still active, and writes an `action` entry "Expire silence", text `` `Silence expired: the maintenance of ${fold(hosts)} ended` ``, by `bbui`. Then it drops the link.

- [ ] **Step 1: Write the failing tests:**
  - `alerts.test.ts`:
    - `a silence on c301 and c302 mutes those hosts only, and never c3011`;
    - `one host serializes as an equal matcher, several as a regex`;
    - `refuses an endsAt in the past and an empty comment`.
  - `bbui.test.ts`:
    - `the worker expires a linked silence once the last host leaves maintenance, with its entry`;
    - `keeps it while one host is still in maintenance`;
    - `the 7-day endsAt stays as a safety expiry`.
  - `Alerts.test.tsx`: `the one-click silence lasts 2 h and carries its comment`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them. A silence id still comes from `uuid(w.rand)` as today: no new draw on the seeded path.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(alerts): silence a list of nodes, or until their maintenance ends`

### Task 26: What the nodes have in common

**Files:**
- Create: `src/pages/operations/facts.ts`, `facts.test.ts`

**Interfaces:**
- Consumes: `Item` (Task 12), `Board`, `createJobsOn`.
- Produces: `type Fact = { kind: 'where' | 'when' | 'slurm' | 'also' | 'elsewhere' | 'silence'; text: string; silence?: Silence }` and `factsOf(item: Item, snapshot: Snapshot, items: readonly Item[], board: Board, canRead: boolean): Fact[]`, spec §6's six facts, in order:
  - "Rack r10: 4 of 32 nodes", and the groups all nodes share;
  - "Started within 3 minutes of each other", or "Started over 2 h 10";
  - "Partitions cpu, preempt"; "6 running jobs, 4 users";
  - the other signals, counted;
  - "Kernel errors (`dmesg`) also on c017, for 3 h, mlefevre is on it";
  - "Silenced until 15:00 by akim: chrony rework on svc4". A viewer gets no comment: "Silenced until 15:00 by akim" (Review Focus 1).

- [ ] **Step 1: Write the failing tests:** each fact; `the same cause elsewhere, with its holder`; `a viewer's silence fact has no comment` (Review Focus 1).
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** it. Expected: PASS.
- [ ] **Step 5: Commit** `feat(operations): what the nodes of an issue have in common`

### Task 27: The silence dialog, and the Alertmanager group

**Files:**
- Create: `src/components/actions/SilenceDialog.tsx`, `SilenceDialog.test.tsx`
- Modify: `src/components/actionAsks.ts` (`NodeActionKey`), `menuItems.ts` and its test, `impact.ts` and its test, `useNodeAction.ts` and its test, `NodeActionDialogs.tsx`, `src/pages/host/HostPageHeader.test.tsx`

**Interfaces:**
- Consumes: Task 25; the frame pieces of Task 21.
- Produces:
  - `NodeActionKey` gains `'silence' | 'expireSilence'`. The menu's Alertmanager group: Silence…, for every host, never disabled, no dot; Expire silence…, for the hosts an active silence matches, else "No silence on these nodes.". It joins the host page's menu too (spec §15.4).
  - Impact: "Mutes 4 firing alerts now. NodeDown and the other alerts on these nodes still notify."; "4 alerts notify again.".
  - `SilenceDialog({ hosts, item, context, prefill, onClose, returnFocus })`, spec §7, "The silence dialog":
    - the scope, a `RadioGroup`: one choice per alert name firing on the hosts, the item's first, then "Every alert of these nodes";
    - the matchers as text;
    - For: 1 h, 4 h, 12 h, 24 h, 48 h, "Until the maintenance ends", Custom. The default is "Until the maintenance ends" when every host is in maintenance, else 4 h; otherwise that chip is disabled with "c301 is not in maintenance.". Custom shows a date and a time in the Times zone, from 5 minutes to 30 days ahead;
    - the comment, required, 1000 characters, prefilled like a reason;
    - Confirm "Create silence". The result: "Silence 3f2a… created, ends 15:20", and the alerts it mutes now.
  - "Until the maintenance ends" sends `endsAt = now + SILENCE_UNTIL_MAINTENANCE_MS`, then `store.linkSilence`.
  - Expire silence… goes through `ActionDialog`. It expires every active silence that matches one of the hosts, and writes one entry for them.
- Cosmos: wave 1 `Modal`, `Menu.Item` `description`; 0.12 `RadioGroup`, `DatePicker`, `TimePicker`, `Input`, `Badge`, `Button`.

- [ ] **Step 1: Write the failing tests:**
  - `SilenceDialog.test.tsx` (spec, Tests):
    - `the scope lists the firing alert names, the item's first`;
    - `the matchers read host = c301 for one host and host =~ c301|c302 for two`;
    - `defaults to 4 h, or to "Until the maintenance ends" when every host is in maintenance`;
    - `that chip is disabled with "c301 is not in maintenance."`;
    - `Custom refuses 4 minutes and 31 days`;
    - `the until-maintenance silence links itself in the store`.
  - `menuItems.test.ts`: `the Alertmanager group's items and texts`.
  - `impact.test.ts`: the two silence lines.
  - `HostPageHeader.test.tsx`: `the host page's menu has the Alertmanager group, and its N does not change`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(actions): silence alerts on a set of nodes from its menus`

### Task 28: The issue panel

**Files:**
- Create: `src/pages/operations/IssuePanel.tsx`, `IssuePanel.test.tsx`, `Thread.tsx`, `useThread.ts`
- Modify: `src/pages/operations/NowTab.tsx`, `ItemsTable.tsx` (a row opens it), `params.ts` and its test (`issue`), `src/components/actions/NodeActionDialogs.tsx`, `ActionDialog.tsx`, `ResultView.tsx` (`onSent`, `resultNote`)

**Interfaces:**
- Consumes: Tasks 24, 26, 27; `itemOfHost`; `NodeMenus`.
- Produces:
  - `?issue=<node>`, read by `nowParams`. A click, or Enter, on a row sets it; Escape or Close removes it and gives the focus back to the row; a click on another row switches the panel.
  - `useThread(hosts: string[], since: number): { entries: JournalEntry[]; more: boolean } | null`. It asks again when `board.revision` changes, and never for a viewer.
  - `IssuePanel({ node, onClose })`, spec §6:
    - a non-modal `Drawer` (`withBackdrop={false}`), side `end`, size `lg`, the focus on its heading;
    - the header lines and the claim button, "Take it", "Take over…" or "I'm done" (`release`);
    - `NodeMenus` on the checked nodes, and "On the 4 checked nodes: c[301-304].";
    - the node table, every node checked when the panel opens, with the columns of spec §6;
    - the facts; the thread, `CommentThread` and `CommentComposer` ("Add a comment… (signed jdoe)", one line, 1000 characters), where a comment is one note on every node of the item; when `more` is true, a line "Older entries are in the Journal" with a link to `?tab=journal&node=<set>`;
    - the footer's "Show these hosts";
    - a Back today row's header, "Back in production at 10:41 by alice, out 3 h 12", and its thread over the time out.
  - When the node is in no item, the panel says "This issue is over" with the last title it showed, or the node's name for an `?issue=` it never showed (Review Focus 2). The focus stays on its heading.
  - `NodeActionDialogs` and `ActionDialog` gain `onSent?(sent: SentAction): void`; `ResultView` gains `resultNote?: ReactNode`. The panel prefills with `` `${item.title}, ` ``, and passes the item's title as the context.
  - Acting claims: on `onSent`, the panel claims the hosts nobody holds, except for Silence, Expire silence and Add note. The result then says "c[301-304] are now yours.".
  - A viewer gets the panel without the thread or the composer, every action disabled with "Operator role needed.", and the public titles.
- Cosmos: wave 1 `DataTable` `card={false}`; 0.12 `Drawer`, `CommentThread`, `CommentComposer`, `Comment`, `Avatar`, `Badge`, `Button`, `Link`.

- [ ] **Step 1: Write the failing tests** in `IssuePanel.test.tsx`:
  - `a row click opens it with ?issue=c330; Escape closes it and focuses the row`;
  - `a click on another row switches it`;
  - `the header reads "4 nodes, since 11:08 (12 min), nobody on it", or "mlefevre is on 3 of 4 nodes since 09:10"`;
  - `Take it, Take over… and I'm done`;
  - `every node starts checked; the menus apply to the checked ones`;
  - `Drain… opens prefilled with the item's title and a comma`;
  - `an action claims the free nodes and says "c[301-304] are now yours."; Silence does not claim`;
  - `the thread, oldest first; a comment is a note on every node of the item`;
  - `?issue=nope says "This issue is over"; an issue that ends keeps its last title` (Review Focus 2);
  - `a viewer has no thread, and the actions are disabled with "Operator role needed."`;
  - `a Back today row's header`.
  - `params.test.ts`: `?issue is kept with the other parameters`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(operations): the issue panel, with its nodes, its facts, its thread and its actions`

### Task 29: End to end and README

**Files:**
- Modify: `tests/e2e/operations.spec.ts`, `README.md`

- [ ] **Step 1: Write the tests** (spec e2e 5, 6, 7's first half, 8):
  - 5: click c330's row; `?issue=c330` is in the URL; Drain… shows the prefilled reason, the impact and the result row; the item is Taken by jdoe; the thread shows the action;
  - 6: on the storm item, Start maintenance… asks for "32", and Confirm stays disabled until it is typed;
  - 7: as an operator, Power on the storm item is disabled with "Admin only on more than one node.";
  - 8: Silence on c145 for 1 h, scope "Every alert of these nodes"; the Alerts page shows its alert silenced.
- [ ] **Step 2: README** (spec, "The README", 10.4).
- [ ] **Step 3: Run** `make check`, `make test-e2e`, and `make test-e2e-image IMAGE=bluebanquise-ui:task-29`. Expected: PASS.
- [ ] **Step 4: Commit** `test(operations): end-to-end checks of the issue panel`

### Parallel groups (10.4)

| Group | Tasks | Waits for |
|---|---|---|
| 1 | 24 ∥ 25 ∥ 26 | 10.3 merged. 24 and 25 both touch `wire.ts`, `source.ts`, `sim/bbui.ts`, `sim/index.ts`, in different sections: merge 24 first, then 25 |
| 2 | 27 ∥ 28 | 27: Task 25. 28: Tasks 24 and 26. Both touch `NodeActionDialogs.tsx`: 27 adds the silence branch, 28 the `onSent` prop. Merge 27 first |
| 3 | 29 | Tasks 27 and 28 |

### PR checks (10.4)

- `make check`, `make test-e2e`, `make test-e2e-image` with the task's tag.
- Demo: in the rack scenario, open "Rack r05 is down", read its facts, start maintenance on the 32 nodes after typing "32", and see them move to In maintenance with jdoe; silence svc4 until its maintenance ends.

## PR 10.5: planned maintenances (branch `feat/operations-planned`)

### Task 30: Plans in the simulated store, and the planner

**Files:**
- Create: `src/data/plans.ts`, `src/data/plans.test.ts`, `src/sim/planner.ts`, `src/sim/planner.test.ts`
- Modify: `src/data/validate.ts` and its test, `src/sim/world.ts`, `src/sim/bbui.ts` and its test, `src/sim/baseline.ts`

**Interfaces:**
- Consumes: the journal (Task 2), `bbuiWorker` (Task 9).
- Produces:
  - `validate.ts`:
    - `planWindowError(w: { drainAt: number; startsAt: number; endsAt: number }, now: number): string | null`, with my copy: "Start at least 5 minutes from now.", "End after the start.", "A plan lasts 7 days at most.";
    - `DRAIN_LEADS_H = [0, 1, 4, 12, 24]`;
    - `planReasonMax(author: string): number` = `drainReasonMax('bbui')` minus the length of `` ` (plan p-9999, ${author})` ``.
  - `plans.ts`: `planOverlap(plans: readonly { id: string; hosts: string[]; drainAt: number; endsAt: number; state: string }[], hosts: string[], window: { drainAt: number; endsAt: number }): { host: string; plan: string } | null`. Windows are `[drainAt, endsAt)`; ended and cancelled plans do not count (Review Focus 4).
  - `SimPlan { id: string; kind: 'maintenance' | 'drain' | 'update'; hosts: string[]; reason: string; drainAt: number; startsAt: number; endsAt: number; assignee: string; by: string; createdAt: number; state: 'scheduled' | 'running' | 'ended' | 'held' | 'cancelled'; held: string[]; epoch: number; probeJob: string | null }`, `World.bbui.plans`, ids `p-<n>`.
  - `createPlan(w, input: PlanInput, user: string): SimPlan`. `PlanInput { kind; hosts: string[]; reason: string; drainAt: number; startsAt: number; endsAt: number; assignee: string }`. It throws, and changes nothing, for an unknown host, a window or a reason the checks refuse, or an overlap: `c065 is in "rack r02 firmware" from 2026-12-16 08:00 to 12:00 UTC.`
  - `cancelPlan(w, id, reason, user)`, which throws unless the plan is scheduled; `endPlan(w, id, reason, user)`, which throws unless it is running, then runs its end at once.
  - `startPlanNow(w, id)` and `endPlanNow(w, id)`, for the Director: they move the start or the end to now, as a world-only effect.
  - The planner (`planner.ts`), spec §9's table:
    - `schedulePlan(w, plan)` puts its steps on world timers (`after`), each step checking the plan's state and `epoch`, so a cancelled or moved plan's timers do nothing;
    - at `drainAt`, drain the Slurm nodes as `bbui`, reason `` `${reason} (plan ${id}, ${author})` ``;
    - at the start, Start maintenance on every node as `bbui` (Maintenance, Update), and the plan runs;
    - at the end, Probe now on every node, keeping `probeJob`. `bbuiWorker` takes the plan on once that job ended: End maintenance on the nodes whose checks all pass with no latched error, then Resume the Slurm ones once that job ended. The nodes that fail stay; the plan is held, with them listed;
    - Drain only: Resume at the end.
  - Each step writes a `plan` entry with its `plan` id, by `bbui`, naming the author: `created`, `drained`, `started`, `End maintenance`, `Resume`, `ended`, `held`, `cancelled`. The End maintenance and Resume entries carry `outSince`, the drain time. A node already in maintenance or drained at the start is left as it is and named in the entry.
  - Seeds (spec §9), from the next UTC midnight after `now`: "rack r02 firmware", "Storage move", "Slurm 24.05.5 on partition gpu", each draining at its start.

- [ ] **Step 1: Write the failing tests:**
  - `validate.test.ts`: `planWindowError`'s three refusals; `planReasonMax`.
  - `plans.test.ts`:
    - `two plans that touch at 12:00 do not overlap`;
    - `a plan's drain window counts`;
    - `a cancelled plan does not count` (Review Focus 4).
  - `planner.test.ts` (spec, Tests), with an explicit timeout:
    - `drains, starts and ends on the world clock`;
    - `the passing nodes come back; a failing one stays in maintenance, and the plan is held`;
    - `Drain only resumes at the end`;
    - `a cancelled plan's timers do nothing`;
    - `End now runs the end at once`;
    - `an overlap is refused`;
    - `the same world gives the same run`;
    - `no seeded timer fires within 8 h`.
  - `bbui.test.ts`: `each step writes its entry, End maintenance and Resume with the drain time`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** `./devctl run pnpm vitest run src/sim/ src/data/`. Expected: PASS, no seeded figure moved.
- [ ] **Step 5: Commit** `feat(store): planned maintenances that drain, start and end on time`

### Task 31: Plans through the layers

**Files:**
- Modify: `src/data/wire.ts`, `src/data/model.ts`, `src/data/normalize/bbui.ts` and its test, `src/data/source.ts`, `src/sim/serialize/bbui.ts`, `src/sim/index.ts`, `src/sim/index.test.ts`

**Interfaces:**
- Consumes: Task 30.
- Produces:
  - wire: `BbuiPlan` as spec §11; `BbuiBoard.plans`: the scheduled and running plans, and those that ended or were cancelled in the last 7 days, `reason` null for a viewer; `BbuiJournalEntry.plan`; the plan writes of spec §11's table.
  - model: `Plan { id; kind; hosts: string[]; reason: string | null; drainAt: number; startsAt: number; endsAt: number; assignee: string; by: string; at: number; state; held: string[] }`, `Board.plans: Plan[]`, `JournalEntry.plan: string | null`; `JournalQuery.plan: string | null` (wire `plan=`), read by the plan panel.
  - `StoreActions.plan(input: PlanInput, user: string): string`, `cancelPlan(id: string, reason: string, user: string): void`, `endPlan(id: string, reason: string, user: string): void`.

- [ ] **Step 1: Write the failing tests:**
  - `normalize/bbui.test.ts`: `turns the board's plans into the model`; `a viewer's plan has no reason`.
  - `sim/index.test.ts`: `plan, cancelPlan and endPlan publish`; `an overlap is refused and publishes nothing`; `queryJournal filters by plan`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(store): read and write planned maintenances through the data source`

### Task 32: The Planned tab and the plan panel

**Files:**
- Create: `src/pages/operations/PlannedTab.tsx`, `PlannedTab.test.tsx`, `PlanPanel.tsx`, `calendar.ts`, `calendar.test.ts`
- Modify: `src/pages/Operations.tsx`, `src/pages/operations/params.ts` and its test

**Interfaces:**
- Consumes: Task 31; `useJournal` (Task 7).
- Produces:
  - `OPERATIONS_TABS = ['now', 'journal', 'planned']`. Planned's badge counts the plans scheduled or running in the next 7 days.
  - `plannedParams(params): { week: number; plan: string | null }`, from `?week=2026-12-14` and `?plan=`. A week that does not parse is the current one (Review Focus 2).
  - `toCalendarDate(t: number, timeZone: string | undefined): Date`: a `Date` whose browser-local fields show `t`'s wall time in that zone, with the offset of `t`'s own date (Review Focus 4). `fromCalendarDate(d: Date, timeZone): number` undoes it, for a slot click.
  - `PlannedTab()`, spec §9: `EventCalendar` in the week view, `today` the snapshot's `now`, one event per plan colored by kind (`brand`, `warning`, `violet`), cancelled plans not drawn, a click on an event opens `?plan=`. Below `md`, a list of the next 7 days' plans, one `Card` each.
  - `PlanPanel({ id, onClose })`: a `Drawer` with the fields, the nodes and their state, the plan's journal (`useJournal` with `plan`), and "Cancel…" while scheduled or "End now…" while running, each with a reason dialog. An unknown `?plan=` says "This plan is not on the board." (my copy). A viewer gets no reason and no journal, and the buttons are disabled with "Operator role needed.".
- Cosmos: wave 1 `Modal` (the reason dialogs); 0.12 `EventCalendar`, `Drawer`, `Card`, `Badge`, `DescriptionList`, `DataTable`, `Button`, `EmptyState`.

- [ ] **Step 1: Write the failing tests:**
  - `calendar.test.ts`: `with UTC chosen, a plan at 08:00 UTC sits at 08:00 in a Paris browser, before and after the end of daylight saving time` (Review Focus 4); `fromCalendarDate undoes it`.
  - `params.test.ts`: `?week=2026-13-45 and ?plan=p-999 open the defaults`.
  - `PlannedTab.test.tsx`:
    - `the three seeded plans sit in their weeks, in their colors`;
    - `a cancelled plan is not drawn`;
    - `an event opens its panel with ?plan=`;
    - `below md, a list of the next 7 days`;
    - `Cancel… asks a reason, then the plan is cancelled`;
    - `an unknown plan says so`;
    - `a viewer gets no reason, no journal, and disabled buttons`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(operations): the Planned tab and the plan panel`

### Task 33: Plan a maintenance

**Files:**
- Create: `src/pages/operations/PlanDialog.tsx`, `PlanDialog.test.tsx`
- Modify: `src/pages/Operations.tsx` (the header button), `src/pages/operations/PlannedTab.tsx` (a slot opens the dialog)

**Interfaces:**
- Consumes: Tasks 30 to 32; `parseNodeset`; `useStoreWrite`.
- Produces:
  - `PlanDialog({ at, onClose }: { at: number | null; onClose(): void })`, spec §9, "What a plan holds":
    - Kind; Nodes, a node set; Reason, limited by `planReasonMax(USER)`; Start and End, a `DatePicker` and a `TimePicker` each, in the Times zone; Drain from, default 4 h before; Who intervenes, default me;
    - under the nodes: their count, the Slurm nodes, and their running jobs now;
    - `planOverlap` refuses an overlap before sending, with the message in the Times zone: "c065 is in "rack r02 firmware" on Tue 08:00 to 12:00.";
    - the toast is `` `Planned: ${fold(hosts)}` `` (my copy).
  - "Plan a maintenance" in the header, disabled for a viewer with "Operator role needed.". For an operator, a click on an empty slot opens the dialog at that time.
- Cosmos: wave 1 `Modal` `initialFocus`; 0.12 `Select`, `Input`, `DatePicker`, `TimePicker`, `Button`.

- [ ] **Step 1: Write the failing tests:**
  - `plans an Update on c[065-068] and shows it in the calendar`;
  - `refuses a start less than 5 minutes ahead, an end before the start, and more than 7 days`;
  - `refuses an overlap, naming the node and the plan in the Times zone`;
  - `says the node count, the Slurm nodes and their running jobs`;
  - `a slot click opens it at that time; a viewer's slot does nothing`.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(operations): plan a maintenance`

### Task 34: The Director's planned maintenance, end to end and README

**Files:**
- Modify: `src/sim/scenarios.ts`, `src/sim/scenarios.test.ts`, `src/sim/director.ts`, `src/sim/index.ts`, `tests/e2e/operations.spec.ts`, `README.md`, `docs/cosmos-ports.md`

**Interfaces:**
- Consumes: Task 30's `startPlanNow` and `endPlanNow`; `DirectorEnv.store` (9.5).
- Produces: `Scenario['id']` gains `'plan'`: "Planned maintenance on c[065-068]", spec §11, "Director", in four steps.

- [ ] **Step 1: Write the failing tests:**
  - `scenarios.test.ts` (spec, "Director scenarios"): `c[065-068] are drained, then in maintenance, then back on the plan's record, with the journal entries`; `a node made to fail stays in maintenance and shows in Now` (`itemsOf`).
  - e2e 10: the three seeded plans in their weeks; plan an Update on `c[065-068]` from the dialog, and it shows in the calendar. And e2e 13's Planned part: at 390 px, Planned shows its list with no horizontal scroll.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the scenario.
- [ ] **Step 4: README** (spec, "The README", 10.5), and the `EventCalendar` gap in `docs/cosmos-ports.md`, with a `timeZone` prop proposed.
- [ ] **Step 5: Run** `make check`, `make test-e2e`, and `make test-e2e-image IMAGE=bluebanquise-ui:task-34`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(scenarios): a planned maintenance the Director can play`

### Parallel groups (10.5)

| Group | Tasks | Waits for |
|---|---|---|
| 1 | 30 | 10.2 merged; runs beside 10.3 |
| 2 | 31 | Task 30 |
| 3 | 32 | Task 31 |
| 4 | 33 | Task 32 (`PlannedTab.tsx`, `Operations.tsx`) |
| 5 | 34 | Task 33 (e2e 10 plans from the dialog) |

### PR checks (10.5)

- `make check`, `make test-e2e`, `make test-e2e-image` with the task's tag.
- Demo: Planned shows the three seeded plans; plan an Update on `c[065-068]`; the Director's planned maintenance walks the nodes out and back, and they show in Back today.

## PR 10.6: Operations tiles and the handover line (branch `feat/operations-tiles`)

### Task 35: The tiles and the handover line

**Files:**
- Create: `src/pages/overview/OperationsTiles.tsx`, `src/pages/overview/OperationsTiles.test.tsx`
- Modify: `src/pages/Overview.tsx`, `src/pages/Overview.test.tsx`, `tests/e2e/operations.spec.ts`, `README.md`

**Interfaces:**
- Consumes: `useOperations` (Task 15), `handoverOf` (Task 13), `Board.plans` (Task 31).
- Produces: `OperationsTiles()`, under the KPI row, spec §10:
  - the handover line, "Since your visit (yesterday 18:04 UTC): 4 new issues, 2 returned, 3 notes", each count a link to the band's place, and "Operations →";
  - four `KpiCard`s in a `KpiGrid`, each with its `href`:
    - Issues, nobody on it: "of 8 issues, oldest 3 h (svc4)";
    - In maintenance: "3 nodes, oldest since 06:20 (g013)";
    - Back in production today: "median time out 2 h 06";
    - Planned, next 7 days: "next: Tue 08:00, rack r02 (32 nodes)", and "next: Tue 08:00, 32 nodes" for a viewer.
  - The values are the stage counters', in the same windows, so a click lands on as many rows as the tile says.
- Cosmos: wave 1 `KpiGrid`; 0.12 `KpiCard`, `Link`.

- [ ] **Step 1: Write the failing tests:**
  - `OperationsTiles.test.tsx`:
    - `the four values equal the stage counters`;
    - `each tile links to Operations, filtered`;
    - `the handover line keeps the band's words`;
    - `a viewer's Planned tile has no reason`.
  - e2e 11: the four tiles and the handover line; "Issues, nobody on it" opens Now on Detected with as many rows as it says; "See what changed" opens Now with the "Since your visit" tag; "Mark as read" clears the band.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: README** (spec, "The README", 10.6: the Overview line).
- [ ] **Step 5: Run** `make check`, `make test-e2e`, and `make test-e2e-image IMAGE=bluebanquise-ui:task-35`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(overview): Operations tiles and the handover line`

### PR checks (10.6)

- `make check`, `make test-e2e`, `make test-e2e-image` with the task's tag.
- Demo: Overview shows the handover line and the four tiles; each tile lands on as many rows as it says.
