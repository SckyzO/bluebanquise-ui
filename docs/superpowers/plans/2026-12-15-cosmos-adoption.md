# The open points and Cosmos 0.13 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship PRs 8.1 to 8.4 of the 2026-12-14 open points: the behavior fixes, the display fixes, readable check names, and the move to Cosmos 0.13.0 with the workarounds it replaces.

**Architecture:**
- 8.4 moves BB UI to Cosmos 0.13.0 (wave 1) and owns the bump. Each wave 1 area of `docs/specs/bbui-ports-wave-1.md` (SckyzO/cosmos) becomes one task that drops what that area's "Removes in BB UI" lists, so the removals stay reviewable one by one.
- 8.3 names each Supervision check by a short id and a readable label. The id travels as today's name did (wire, `normalize/`, model); the label comes from one table, `src/data/checks.ts`, set by the normalizer.
- 8.1 and 8.2 change existing screens only. Each task is one open point with its own test.

**Tech Stack:** React 19, react-router 7, TypeScript, Vite, Tailwind 4, Cosmos (`@sckyzo/cosmos-react`, `@sckyzo/cosmos-charts`, `@sckyzo/cosmos-theme`): 0.12.0 today, 0.13.0 from Task 18. Vitest with Testing Library, Playwright. Everything runs in Docker through `make` and `./devctl`.

**Spec:** There is no design spec: my answers to the open points are the spec, in `.superpowers/sdd/2026-12-14-open-points-choices.md` (local), everything up to and including the line "Order chosen: COSMOS FIRST". The binding lines are copied below, word for word. The Cosmos side: `docs/specs/bbui-ports-wave-1.md` in SckyzO/cosmos (its Summary table says what each area removes here), the bodies of SckyzO/cosmos #696 to #708, and the release PR #709. `docs/cosmos-ports.md` lists the 24 gaps. The sister plan `docs/superpowers/plans/2026-12-15-host-page-v2.md` (PR 9.3) waits for 8.3 and 8.4.

## Delivery order and parallel work

| PR | Branch | Title | Cosmos |
|---|---|---|---|
| 8.1 | `feat/behavior` | `feat: settle the behavior open points` | Tasks 1 to 3 on either; Tasks 4 to 6 after 8.4's merge |
| 8.2 | `fix/display` | `fix: settle the display open points` | Tasks 7 and 8 on either; Tasks 9 to 13 after 8.4's merge; Task 14 last |
| 8.3 | `feat/check-names` | `feat(supervision): name each check by a label and a short id` | either |
| 8.4 | `feat/cosmos-0.13` | `feat: adopt Cosmos 0.13 and drop the workarounds it replaces` | 0.13.0 |

"Either" means the task uses no Cosmos API that wave 1 changed or added: it runs on 0.12.0 now and needs no change after the bump, only a rebase.

| Phase | Starts when | Runs at once |
|---|---|---|
| A | now | 8.3 (all); 8.1 Tasks 1 to 3; 8.2 Tasks 7 and 8; 8.4 as soon as `@sckyzo/cosmos-react@0.13.0` is on npm |
| B | 8.4 merged | rebase `feat/behavior` and `fix/display` on `main`; 8.1 Tasks 4 to 6; 8.2 Tasks 9 to 13 |
| C | 8.1 and 8.3 merged | rebase `fix/display`; 8.2 Task 14 |

- **Merge order:** 8.3 and 8.4 in either order, then 8.1, then 8.2. 9.3 can start once 8.3 and 8.4 are merged (9.1 and 9.2 already are), beside phase B.
- **Why phase B waits for 8.4:** 8.1 Tasks 4 to 6 and 8.2 Tasks 9 to 13 edit files that 8.4 rewrites (`Palette.tsx`, `Hosts.tsx`, `Logs.tsx`, the KPI tiles, every table in a card). Written after the merge, they meet one version of each file.
- **Inside a PR**, each section ends with a "Parallel groups" table: the tasks of one group touch disjoint files and can run at once, each in its own worktree from the PR branch, two or three at a time. A batch is done by one agent with one review. Merge the worktrees back in group order.

**Files two PRs touch.** The second to merge rebases; git follows 9.3's moves.

| Files | PRs, in merge order |
|---|---|
| `host/Probes.tsx`, `tests/e2e/layout.spec.ts` | 8.3 and 8.4 (either first), then 8.2 |
| `host/HostStates.tsx`, `data/model.ts` | 8.3, then 8.2 |
| `Host.test.tsx` | 8.3, 8.1, then 8.2 |
| `docs/cosmos-ports.md`, `Palette.tsx`, `Palette.test.tsx`, `SavedFilters.tsx`, `overview/Kpis.tsx`, `PowerChart.tsx`, `Overview.tsx` | 8.4, then 8.1 |
| `README.md`, `Hosts.tsx`, `Hosts.test.tsx`, `Logs.tsx`, `Logs.test.tsx`, `Overview.test.tsx` | 8.4, 8.1, then 8.2 |
| `Notifications.tsx`, `Notifications.test.tsx` | 8.1, then 8.2 |
| `ActionsTable.tsx`, `HostJobs.tsx`, `slurm/Jobs.tsx`, `Partitions.tsx`, `OutOfProduction.tsx`, `Settings.test.tsx`, `Slurm.test.tsx`, `Alerts.test.tsx` | 8.4, then 8.2 |
| `HostStates.tsx`, `HostAlerts.tsx`, `HostTabs.tsx`, `Host.test.tsx`: 9.3 Task 10 moves them to `host-old/` | 8.1 Task 4 and 8.2 Tasks 8 to 10 edit them: merge those before 9.3 Task 10, or 9.3 rebases |

## What PR 9.3 gets from this plan

- **8.4 owns the bump.** After Task 18 the three packages are at 0.13.0, so 9.3 Task 9 finds `package.json` on the release, checks its four items and commits nothing. Task 18 makes those four hold: one "Skip to content" link; the help draws lower-case letters; a Toggle is named by its label; the Probes rows take two lines at a middle width, and at 1 920 px the longest check name keeps one line.
- **8.3 names the fields as 9.3 reads them:** `ProbeResult.id` and `ProbeResult.label` (9.3's `probe.id`, `probe.label`). After 8.3, c017 is seeded latched on `dmesg` and drained `[supervision] dmesg`.
- **`Probes.tsx` has `card={false}`** after Task 23: 9.3 Task 17 leaves that change out.
- **The time range control** stays `TimeRangeControls`, drawn by Cosmos `TimeRangeSelect` (Task 26): 9.3 Task 13 uses it as it is.
- **Times.** 8.1 adds `zoneSuffix(timeZone)` to `src/app/time.ts` and no `formatWhen`: 9.3 Task 12 writes `formatWhen` and ends it with `zoneSuffix`. The log rule 9.3 Task 16 follows: a time BB UI writes ends with `zoneSuffix`; a Cosmos `LogViewer` says "Times in UTC." once beside it (Task 4).
- **Page focus** moves to the new page's `h1` from 8.4 (Task 19); 9.3's own `returnFocus` refs work under it.

## Global Constraints

**The answers, word for word** (`.superpowers/sdd/2026-12-14-open-points-choices.md`)

8.1, behavior (Lot 1):
1. "Palette, Enter on a node set: the first item becomes "Show these hosts" (Hosts filtered on the set); Probe, Drain and the other actions stay one arrow away; no action runs on a bare Enter."
2. "UTC: every absolute time carries "UTC" when that zone is chosen (bell, Logs, log drawer, tooltips…); chart axes say it once, in their title."
3. "Dirty config draft + role switch: ask first, with the leave guard's dialog (Keep editing / Discard)."
4. "Tiles: share the Power queries between the Power state tile and the Cluster power chart; warn (existing config warning) on an unknown key in config.json under kpis, links or slurm."

Lot 2, accessibility, item 5 (in 8.4, my call 1 below):
5. "Focus after a page change: focus moves to the new page's h1 (read out) and the page scrolls to the top; URL-only filter changes on the same page do not move focus."

8.2, display (Lot 3, "all six taken", and my additions C and D):
7. "One empty-state pattern: every empty list uses Cosmos EmptyState with a sentence saying why it is empty."
8. "The host page's Supervision tile time stays on one line in narrow columns."
9. "Job ids: one form everywhere, monospace like host names."
10. "Logs: the time range control moves to the top right of the page, as on Overview and the host page."
11. "Hosts: the Supervision and Slurm columns become sortable and filterable."
12. "Phone width: every page at 390 px with screenshots; fix what is cut or cramped."
- C. "Overview, Activity: after the last "Maintenance start g013 Supervision by mlefevre" there is a bar under the icon."
- D. "Recent actions: let the user show 5 / 10 / 20 rows." and "D: 5 / 10 / 20 rows, 10 by default, the choice remembered in preferences; the Slurm page keeps its own."

8.3, check names (E):
- "E: readable label + short id in mono (no ssh_check_ prefix)"
- "E names validated as proposed (label / id): SSH reachable/ssh, BMC answers/bmc, Kernel errors/dmesg, Filesystem usage/fs_usage, Filesystem mounted/fs_mount, Services running/services, InfiniBand errors/ib_errors, Machine check errors/mce, Memory ECC errors/ram_ecc, NVIDIA GPUs/gpu_nvidia, PCIe errors/pcie_aer, Disk health (SMART)/disk_smart, Matches the inventory/drift. Checks carry an explicit via-SSH flag; the Slurm drain reason becomes "[supervision] <id>"."

8.4, the release ("8.4 adopt the Cosmos release (drop workarounds, help after titles)"):
13. "NodeGrid: an option to keep the labels' case."
14. "Modal: listen for Escape from the moment it opens, not after the first render."
15. "All 24 gaps of docs/cosmos-ports.md, in several commits, plus the NodeGrid half fill (item 6)." The half fill is wave 2.
- B. "Tiles: one place for the help "?" on every tile: right after the title."
- E. "Host page: the Probes table displays badly"
- F. "the inner rounded frame of a DataTable (Partitions) and of HealthCheckList (Probes) drawn inside the card, under its header. Fix in Cosmos: an embedded/borderless mode."

**Out of this plan:** item 6 and addition A (8.5, Cosmos wave 2: "palette, half fill, picker for 8.5"); the host page actions of line 45 ("Lot: BB UI 8.2 display"): their names shipped in 9.1 (#53), their menus come with 9.3.

**Cosmos**
- Phase A tasks of 8.1, 8.2 and 8.3 use no wave 1 API. 8.4 uses 0.13.0, exact pins as today.
- Cosmos components and tokens only, no CSS aimed at Cosmos internals. A gap goes to `docs/cosmos-ports.md`.

**Repo rules**
- The simulator is deterministic: no `Date.now`, `Math.random`, `setTimeout` or `setInterval` in `src/sim/` outside `index.ts`. A renamed check moves no seeded figure.
- Data goes wire, then `normalize/`, then the model. The UI never reads simulator internals; the Director is the one simulator-only API.
- No dead code: a field, a prop, a helper or a string lands with the task that reads it, and a workaround goes in the task that makes it useless.
- A bug fix comes with a test that fails before it. For a bug the release fixes, the test is written on 0.12.0 and goes green with the bump (Task 18).
- Vitest's timeout is 5 s; a test that runs the cluster for minutes of simulated time gets an explicit third argument. End-to-end tests wait on page conditions, never on sleeps.
- Copy: American English, sentence case, no " · " separator, no em dash in prose.

**Commands**
- Before every commit: `make check`.
- One test file: `./devctl run pnpm vitest run <file>`.
- One end-to-end test: `DEV_PORT=0 docker compose run --rm playwright node_modules/.bin/playwright test <spec> -g "<name>" --reporter=line`, then `docker compose --profile e2e down`. Clean the root-owned `test-results/` with `docker run --rm -u 0 --entrypoint sh -v "$PWD/test-results:/t" bluebanquise-ui:latest -c 'rm -rf /t/* /t/.last-run.json'`.
- In a worktree, tag the runtime image: `make test-e2e-image IMAGE=bluebanquise-ui:task-<n>`, then `docker rmi` it. No `make run` from a worktree: port 8080 is one per machine.

**Commits and pull requests**
- Conventional commits in English, in my voice, no tool attribution, no trailer.
- Push, pull requests, merges and tags only with my go-ahead. Squash merges keep `type(scope): subject (#N)` and the body.

## Calls the answers left open (mine)

1. Item 5 had no PR. It goes to 8.4 (Task 19): 0.13's CommandPalette gives the focus back to its opener on every close, so without a route focus a palette jump to another page lands on the opener, and today's e2e test says it must not.
2. "Show these hosts" opens `/hosts?nodes=<folded set>`. Hosts shows a removable Cosmos `Tag`; a saved Hosts filter keeps the set; a value that does not parse, or names a host the inventory lacks, is ignored.
3. `LogViewer` and `LogEntryDetail` draw their times with no zone and take no `showZone`: they say it once, "Times in UTC." beside the viewer and "Time in UTC" in the drawer's header. A new gap in `docs/cosmos-ports.md`. The Cluster power axis is titled "Time (UTC)"; a sparkline's paused end reads "14:30 UTC".
4. Unknown config keys are looked for under `kpis`, `links` and `slurm` only, as answered; they are ignored, said in a sentence of their own in the same banner.
5. A check's label comes from a table in BB UI (`checkLabel`, the id as written for one it does not know). `viaSsh` sits on the probe definition: true for the ten former `ssh_check_*` probes and `drift`. Several failed checks join with commas: `[supervision] gpu_nvidia,drift`. The Probes list shows the label as the name and `<id> <args>` as the mono target.
6. The empty-state sentences are mine (Task 9). The bell, the palette and the Saved menu keep their own empty item.
7. A job id is one `JobId` component; the bell moves it from the text to the row's mono caption, "Job 4f2a1c".
8. Recent actions are paged by the table's own "Rows per page" select; the choice is `recentActions` in `bbui.preferences`, with no Settings row.
9. Item 8 is fixed on today's host page, which 9.3 keeps at `/hosts_oldpage/`.
10. 8.4: `TimeRangeControls` stays as the app's binding (shared range, URL sync) around `TimeRangeSelect`, with BB UI's `RANGES` labels ("Last 24 hours", where Cosmos would write "Last day"). `freshness()` stays (Power tile, host page); only the dot and `freshnessName` go. The Cluster power chart keeps the default domain: BB UI has no rated power to end its axis at. The Director's keys go through Cosmos `useShortcut`, so they stay silent under a modal dialog. `ReasonDialog` keeps one last resort, the page heading, for an opener that a confirmed action disabled.
11. Source tiles: the `StaleBadge` takes the dot's place on a line of its own under the title; the refresh period and pack version move to an info mark after the title; a stale or silent source shows no state badge at the end of its title line.

## Review Focus

1. **A page change while the focus is in the Director, or in a dialog** (the Director's Follow, a scenario step). The focus stays where it is; only a page change made from the page, the sidebar or the palette moves it to the new `h1`. Pinned in Task 19.
2. **A `nodes` value that does not parse or names a host the inventory lacks** (a hand-edited link, an old bookmark). Hosts lists every host, shows no tag and throws nothing; the palette runs nothing on a bare Enter. Pinned in Task 5.
3. **A check id BB UI does not know** (a real pack's `probes.yml` in phase 2), **and a drain for two failed checks.** The label is the id as written, never blank; the reason reads `[supervision] gpu_nvidia,drift`. Pinned in Tasks 15 and 16.
4. **A source that never answered, and one exactly three refresh periods old.** "No data yet", never a date in 1970; fresh at exactly 3 × refresh, stale 1 ms later, as the README rule says. Pinned in Task 25.
5. **Preferences stored before 8.2, or edited by hand.** No `recentActions`, or a value other than 5, 10 or 20, reads as 10, and nothing else in `bbui.preferences` changes. Pinned in Task 13.

---

## PR 8.1: behavior (branch `feat/behavior`)

### Task 1: A role switch asks before it drops a dirty draft

**Files:**
- Modify: `src/app/role.ts`, `src/app/RoleProvider.tsx`, `src/pages/settings/LeaveGuard.tsx`, `README.md` (Configuration, the "Leaving the tab…" sentence)
- Create: `src/pages/settings/LeaveGuard.test.tsx`

**Interfaces:**
- Produces: `useRoleSwitchGuard(dirty: boolean): { pending: Role | null; proceed(): void; cancel(): void }` in `role.ts`. `setRole(next)` keeps its signature: while a registered guard is dirty and `next !== role`, it records `pending` and changes nothing; otherwise it switches. One guard at a time: the Configuration tab's.
- `LeaveGuard({ dirty, onDiscard })`, props unchanged, opens its `Modal.Alert` when the router blocks or `pending !== null`. Keep editing: `blocker.reset()` or `cancel()`. Discard: `onDiscard()`, then `blocker.proceed()` or `proceed()`.
- Cosmos 0.12: `Modal.Alert`, as today.

- [ ] **Step 1: Write the failing tests** in `LeaveGuard.test.tsx` (Settings, Configuration tab, as admin):
  - `switching role with unsaved changes asks first; Keep editing keeps the admin role and the draft`;
  - `Discard drops the draft and switches to operator`;
  - `a clean draft switches at once`;
  - `picking the role already held asks nothing`;
  - `leaving for another page still asks, as before`.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/pages/settings/LeaveGuard.test.tsx`. Expected: FAIL on the first two.
- [ ] **Step 3: Implement** the guard. README: "Leaving the tab, the page or the browser, or switching the role, with unsaved changes asks first."
- [ ] **Step 4: Run** the file, then `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(settings): ask before a role switch drops unsaved changes`

### Task 2: An unknown key in config.json warns

**Files:**
- Modify: `src/config.ts`, `src/config.test.ts`, `README.md` (the paragraph "Values must not contain…")

**Interfaces:**
- `validateConfig(parsed: unknown): LoadedConfig` keeps its signature and lists the keys of `links`, `slurm` and `kpis` it does not know, written `links.grafna`. The warning:
  - invalid values only: today's sentence;
  - unknown keys only: "config.json has unknown keys (links.grafna, kpis.cpu): they are ignored.";
  - both: today's sentence, then "It also has unknown keys (…): they are ignored."
- An unknown top-level key stays silent (my call 4).

- [ ] **Step 1: Write the failing tests:** `warns on an unknown key under links, slurm or kpis, and keeps the known values`; `says both kinds in one banner`; `an unknown top-level key stays silent`.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/config.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** it. README: "An unknown key under `kpis`, `links` or `slurm` shows the banner too, and is ignored."
- [ ] **Step 4: Run** the file and `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(config): warn on an unknown key under kpis, links or slurm`

### Task 3: The times BB UI writes say UTC

**Files:**
- Modify: `src/app/time.ts`, `src/app/time.test.ts`, `src/app/Notifications.tsx`, `src/app/Notifications.test.tsx`, `src/components/historyLine.ts`, `src/components/SparkAxis.tsx`, `src/pages/logs/LogDetail.tsx`
- Create: `src/components/historyLine.test.ts`, `src/components/SparkAxis.test.tsx`, `src/pages/logs/LogDetail.test.tsx`

**Interfaces:**
- Produces: `zoneSuffix(timeZone: string | undefined): string`: `' UTC'` for `'UTC'`, `''` otherwise. `formatClock` and `formatAxis` stay bare.
- The bell's time: `formatClock` then `zoneSuffix`, "09:00:07 UTC". The history note: "Before 14:30 UTC: generated history (demo)". `SparkAxis`'s paused end: "14:30 UTC"; "now" stays. The log drawer: `Drawer.Header` `description="Time in UTC"` in UTC (my call 3).
- The source tiles' times come with Task 25 (`StaleBadge` writes its zone).

- [ ] **Step 1: Write the failing tests:**
  - `time.test.ts`: `zoneSuffix says UTC for UTC only`;
  - `Notifications.test.tsx`: `the bell writes "09:00:07 UTC" in UTC and "09:00:07" in Local`;
  - `historyLine.test.ts`: `the generated-history line ends its time with UTC in UTC`;
  - `SparkAxis.test.tsx`: `a paused sparkline's end reads "14:30 UTC" in UTC; a live one reads "now"`;
  - `LogDetail.test.tsx`: `the drawer says "Time in UTC" in UTC, nothing in Local`.
- [ ] **Step 2: Run** the five files. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** them and `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(time): say UTC after every time the app writes in UTC`

### Task 4: The times Cosmos draws say UTC once (after 8.4)

**Files:**
- Modify: `src/pages/Logs.tsx`, `src/pages/Logs.test.tsx`, `src/pages/host/HostTabs.tsx`, `src/pages/Host.test.tsx`, `src/pages/overview/PowerChart.tsx`, `src/pages/overview/PowerChart.test.tsx`, `docs/cosmos-ports.md`

**Interfaces:**
- Consumes: `zoneSuffix` (Task 3).
- Logs: "back to 14:30:05 UTC" in the status line; in UTC, the line under the viewer starts "Times in UTC.". `HostTabs`: "Times in UTC." above the Logs tab's viewer, in UTC only.
- The Cluster power chart: `xTitle="Time (UTC)"` in UTC, no title in Local.
- `docs/cosmos-ports.md`, a row: "`LogViewer` and `LogEntryDetail` write their times without the zone | "Times in UTC." beside the viewer, "Time in UTC" in the drawer's header | `showZone` on both, as `DateTime` has | Yes".

- [ ] **Step 1: Write the failing tests:**
  - `Logs.test.tsx`: `in UTC the status says "Times in UTC." and the oldest time ends with UTC; in Local, neither`;
  - `Host.test.tsx`: `the Logs tab says "Times in UTC." in UTC only`;
  - `PowerChart.test.tsx`: `titles the time axis "Time (UTC)" in UTC only` (mock `LineAreaChart` to read its `xTitle`).
- [ ] **Step 2: Run** the three files. Expected: FAIL.
- [ ] **Step 3: Implement** them, and the ports row.
- [ ] **Step 4: Run** them and `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(time): say once that Cosmos's log and chart times are in UTC`

### Task 5: Enter on a node set shows its hosts (after 8.4)

**Files:**
- Modify: `src/app/Palette.tsx`, `src/app/Palette.test.tsx`, `src/pages/Hosts.tsx`, `src/pages/Hosts.test.tsx`, `src/pages/hosts/hostRows.ts`, `src/pages/hosts/hostRows.test.ts`, `src/pages/filterSearch.ts`, `src/pages/filterSearch.test.ts`, `src/components/SavedFilters.tsx` (the Hosts line of `KEEPS`), `README.md` (the Ctrl+K row; "Filters in the URL")

**Interfaces:**
- Produces, in `hostRows.ts`: `parseNodesParam(param: string | null, known: ReadonlySet<string>): string[] | null`: the hosts of the set, null when the parameter is absent, does not parse, or names a host not in `known`. `hostsInStates(hosts: Host[], states: Set<PackState>, nodes: string[] | null = null): Host[]`.
- Hosts reads `?nodes=c[001-004]`, written by `fold`. A Cosmos `Tag` "Nodes c[001-004]" with `onRemove` drops the parameter (a history entry, as the state chips push). The description counts the hosts shown: "4 of 488 hosts, …".
- Palette, node-set group: "Show these hosts" first, then Probe now, Drain…, Start maintenance…, Power reset…. Its `value` makes it the first match of a typed set; its `onSelect` goes to `` `/hosts?nodes=${encodeURIComponent(fold(set))}` ``. An exact host name still opens the host. A viewer still gets no node-set group.
- `pageSearch('hosts', …)` keeps `nodes`, folded; `KEEPS.hosts`: "the states, the node set and the search".
- Cosmos 0.13: `CommandPalette`, `Tag`.

- [ ] **Step 1: Write the failing tests:**
  - `Palette.test.tsx`: `Enter on c[001-004] opens /hosts?nodes=c%5B001-004%5D and runs nothing` (every `act` spy uncalled); `ArrowDown then Enter probes the set`; `Enter on c017 still opens /hosts/c017`;
  - `Hosts.test.tsx`: `?nodes=c[001-004] lists those four hosts, and the Nodes tag brings every host back`; `a nodes value that does not parse, or names a host not in the inventory, lists every host and shows no tag` (Review Focus 2);
  - `hostRows.test.ts`: `parseNodesParam` on a set, an unknown host, garbage and null;
  - `filterSearch.test.ts`: `a Hosts filter keeps the node set`.
- [ ] **Step 2: Run** the four files. Expected: FAIL.
- [ ] **Step 3: Implement** them. README, Ctrl+K: "(Enter on an exact host name opens it, Enter on a node set shows its hosts)"; filters: "Hosts (states, node set and search)".
- [ ] **Step 4: Run** them, `make check`, and `tests/e2e/focus.spec.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(palette): show the hosts of a node set on Enter`

### Task 6: The Power tile and the Cluster power chart share their queries (after Task 4)

**Files:**
- Create: `src/pages/overview/useTile.ts`
- Modify: `src/pages/overview/Kpis.tsx`, `src/pages/overview/PowerChart.tsx`, `src/pages/Overview.tsx`, `src/pages/overview/PowerChart.test.tsx`, `src/pages/Overview.test.tsx`

**Interfaces:**
- Produces: `useTile(kpi: KpiKey, paused: boolean, scale: number): Tile`, moved from `Kpis.tsx`, and `type Tile`: today's fields plus `error: string | null`, the message of the failed query.
- `Kpis({ paused, power }: { paused: boolean; power: Tile })`; `PowerChart({ tile }: { tile: Tile })`, with no query of its own. `Overview` calls `useTile('clusterPower', paused, 1 / 1000)` once and passes it to both.

- [ ] **Step 1: Write the failing test** in `Overview.test.tsx`: `asks Prometheus for the cluster power twice per refresh, for the tile and the chart together` (count `queryRange` calls with `metric: 'clusterPowerW'` after mount: 2, not 4).
- [ ] **Step 2: Run** it. Expected: FAIL with 4.
- [ ] **Step 3: Implement** it. `PowerChart.test.tsx` mounts the chart with a tile from `useTile`; its assertions stay, plus `shows the error of the failed query`.
- [ ] **Step 4: Run** both files and `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `perf(overview): one pair of power queries for the Power tile and the chart`

### Parallel groups (8.1)

| Group | Tasks | Waits for |
|---|---|---|
| 1 | 1 ∥ 3 | nothing; beside 8.4 |
| 2 | 2 | Task 1 (`README.md`) |
| 3 | 4 ∥ 5 | 8.4 merged; rebase `feat/behavior` on `main` first |
| 4 | 6 | Task 4 (`PowerChart.tsx`) |

### PR checks (8.1)

- `make check`, `make test-e2e`, `make test-e2e-image IMAGE=bluebanquise-ui:task-<n>`.
- Demo: Ctrl+K, `c[001-004]`, Enter shows four hosts and a Nodes tag; Settings, Time, UTC: the bell, the Logs status, the log drawer, a paused sparkline and the power chart's axis say UTC; a dirty Configuration draft and a switch to operator ask first.

## PR 8.2: display (branch `fix/display`)

### Task 7: The activity feed ends without a connector (C)

**Files:**
- Modify: `src/components/Feed.tsx`, `src/components/Feed.test.tsx`

**Interfaces:**
- The cause: `ActivityFeed` clones its direct children to mark the last one (`__isLast`), and `Row` is a component between them that swallows the prop. `Row` becomes `eventRow(ev: GroupedEvent, now: number, hostLinks: boolean): ReactElement`, which returns the `ActivityFeed.Item` itself.

- [ ] **Step 1: Write the failing test:** `the last row draws no connector`: the last `li` lacks the connector element the first one has (read Cosmos's `ActivityFeedItem` for the element it draws when it is not last).
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** it and `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(feed): end the activity feed without a connector under its last row`

### Task 8: The Supervision tile's time stays on one line (8)

**Files:**
- Modify: `src/pages/host/HostStates.tsx`, `tests/e2e/layout.spec.ts`

**Interfaces:**
- `Tile`: the time does not wrap; the title line wraps between its parts, never inside the time (my call 9).

- [ ] **Step 1: Write the failing test** in `layout.spec.ts`: `at 1 280 and 390 px the Supervision tile's time keeps one line`, on c211 (maintenance, the widest badge), with the file's `lineCount`.
- [ ] **Step 2: Run** it. Expected: FAIL at 1 280 px.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** it and the host layout tests. Expected: PASS.
- [ ] **Step 5: Commit** `fix(host): keep the time of a state tile on one line`

### Task 9: One empty-state pattern (7)

**Files:**
- Modify: `src/pages/overview/FiringAlerts.tsx`, `src/pages/host/HostAlerts.tsx`, `src/pages/host/HostJobs.tsx`, `src/pages/host/HostEvents.tsx`, `src/components/Feed.tsx`, `src/pages/settings/SavedFiltersSection.tsx`, `src/pages/slurm/Partitions.tsx`, `src/pages/slurm/Jobs.tsx`, `src/pages/slurm/OutOfProduction.tsx`, `src/pages/alerts/Silences.tsx`
- Test: `src/pages/Overview.test.tsx`, `src/pages/Host.test.tsx`, `src/pages/Slurm.test.tsx`, `src/pages/Alerts.test.tsx`, `src/pages/Settings.test.tsx`, `src/components/Feed.test.tsx`

**Interfaces:**
- `Feed` gains `empty?: string`, the sentence; `HostEvents` passes its own and drops its branch. A `DataTable` takes `emptyTitle` and `emptyDescription`; any other list a compact `EmptyState` with an icon. `SavedFiltersSection` keeps its focus target: a `tabIndex={-1}` wrapper holds the ref.
- Copy (my call 6):

| Where | Title | Sentence |
|---|---|---|
| Overview, Firing alerts | No alert is firing | Alertmanager has no firing alert for this cluster. |
| Overview, Activity | No event yet | The packs and the audit trail write their events here. |
| Host, Alerts | No alert on c017 | Alertmanager has nothing firing, pending or silenced on this host. |
| Host, Actions | No action on this host yet | Probes, maintenances, drains and power actions run on it show up here. |
| Host, Events | No event yet | Nothing happened on this host yet. |
| Settings, Saved filters | Nothing saved yet | Set filters on Alerts, Hosts or Logs, then use Save filter. |
| Slurm, Partitions | No partition in the Slurm data | slurmrestd lists no partition for this cluster. |
| Slurm, Jobs | No running job / No pending job | Slurm runs no job right now. / Every job submitted has started. |
| Slurm, Out of production | Every node is in production | No node is drained or down in Slurm. |
| Alerts, Silences | No active silence | Silence an alert or its host from the list, and it shows here until it ends. |
| Hosts (Task 12) | No host matches these filters | Clear the search, the node set or the state chips to see more. |
| Recent actions (Task 13) | No action yet | Probes, maintenances, drains and power actions show up here once someone runs one. |

- Kept as they are: the bell's own empty row, the palette's "Nothing matches.", the Saved menu's disabled item, and the empty states that already give a reason (alert groups, Logs, Drift, Notes, the unknown host).

- [ ] **Step 1: Write the failing tests:** in each test file, one `it.each` over its rows of the table: `says why <place> is empty`, the title and the sentence both shown.
- [ ] **Step 2: Run** the six files. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** them, `make check`, and `tests/e2e/focus.spec.ts` (deleting the last saved filter still moves the focus to the empty state). Expected: PASS.
- [ ] **Step 5: Commit** `fix(copy): one empty-state pattern, each saying why it is empty`

### Task 10: One form for a job id (9)

**Files:**
- Create: `src/components/JobId.tsx`
- Move: `src/components/useRunAction.ts` to `src/components/useRunAction.tsx` (`git mv`)
- Modify: `src/data/model.ts` (`Notification.job`), `src/data/feed.ts`, `src/app/Notifications.tsx`, `src/components/ActionsTable.tsx`, `src/pages/host/HostJobs.tsx`, `src/pages/slurm/Jobs.tsx`
- Test: `src/data/feed.test.ts`, `src/app/Notifications.test.tsx`, `src/components/ActionsTable.test.tsx`, `src/pages/host/HostJobs.test.tsx`, `src/pages/Host.test.tsx`

**Interfaces:**
- Produces: `JobId({ id }: { id: string | number })`: the id in mono, as a host name is.
- `Notification.job: string | null`: the pack job's id, null for an alert. The bell row: the body is the node set ("c[001-004]", "failed on c003"); the job is the row's `caption`, "Job 4f2a1c", which Cosmos draws in mono (my call 7).
- The toast: description "Job `<JobId>` started". The Job column of the three tables renders `JobId`.

- [ ] **Step 1: Write the failing tests:** `feed.test.ts`: `a job notification carries its id apart from its body`; `Notifications.test.tsx`: `the bell writes "Job 4f2a1c" as the row's caption`; `Host.test.tsx`: `the toast of an action writes its job id in mono`; the table tests: `the Job cell is a JobId`.
- [ ] **Step 2: Run** the five files. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** them and `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(jobs): write a job id one way everywhere, in mono`

### Task 11: The Logs time range moves to the top right (10)

**Files:**
- Modify: `src/pages/Logs.tsx`, `src/pages/Logs.test.tsx`

**Interfaces:**
- The page header's actions: the time range control first, as on Overview and the host page, then Saved, then Open in Explore. The Host logs panel loses its action.

- [ ] **Step 1: Write the failing test:** `the time range control sits in the page header, before Saved`.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** it and `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(logs): put the time range at the top right, as on the other pages`

### Task 12: Hosts sorts and filters on Supervision and Slurm (11)

**Files:**
- Modify: `src/pages/Hosts.tsx`, `src/pages/Hosts.test.tsx`

**Interfaces:**
- Supervision: sorted worst first (`WORST_FIRST`), a host the pack does not report last; filter options "Error", "Unknown", "Maintenance", "OK", "Not in Supervision".
- Slurm: sorted Down, Drained, Allocated, Mixed, Idle, then the hosts without Slurm; filter options the `SLURM_LOOKS` labels and "Not a Slurm node".
- The table's empty sentence: Task 9's row.

- [ ] **Step 1: Write the failing tests:** `sorts the Supervision column worst first`; `filters the Slurm column on Drained`; `"Not a Slurm node" keeps the hosts without Slurm`; `says why no host matches`.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** it and `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(hosts): sort and filter on the Supervision and Slurm columns`

### Task 13: Recent actions show 5, 10 or 20 rows (D)

**Files:**
- Modify: `src/app/preferences.ts`, `src/app/preferences.test.ts`, `src/components/ActionsTable.tsx`, `src/components/ActionsTable.test.tsx`, `src/pages/overview/RecentActions.tsx`, `README.md` (the Overview bullet)
- Create: `src/pages/overview/RecentActions.test.tsx`

**Interfaces:**
- Produces: `RECENT_ROWS = [5, 10, 20] as const`, `type RecentRows = (typeof RECENT_ROWS)[number]`, `Preferences.recentActions: RecentRows`, default 10. The loader keeps a stored 5, 10 or 20 and reads anything else, or nothing, as 10; `version` stays 1.
- `ActionsTable` gains `pageSize?: number`, `pageSizeOptions?: readonly number[]`, `onPageSizeChange?: (size: number) => void`, passed to `DataTable`. The Slurm page passes none and pages as today. Its empty sentence: Task 9's row.
- `RecentActions`: every action, newest first (no cut at 7), `pageSizeOptions={RECENT_ROWS}`, the size from and to `setPreference('recentActions', …)` (my call 8).

- [ ] **Step 1: Write the failing tests:**
  - `preferences.test.ts`: `reads recentActions 5, 10 and 20, and anything else as 10`; `preferences stored without it read 10 and keep the rest` (Review Focus 5);
  - `RecentActions.test.tsx`: `shows 10 rows by default`; `20 picked shows 20, and still does after a remount`;
  - `ActionsTable.test.tsx`: `without page size props it pages as before`; `says why it is empty`.
- [ ] **Step 2: Run** the three files. Expected: FAIL.
- [ ] **Step 3: Implement** them. README: "Recent actions shows 5, 10 or 20 rows, 10 by default; the choice is kept with the preferences."
- [ ] **Step 4: Run** them and `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(overview): show 5, 10 or 20 recent actions, and remember it`

### Task 14: Every page at 390 px (12, after 8.1 and 8.3)

**Files:**
- Create: `tests/e2e/phone.spec.ts`
- Modify: whatever the audit finds, each fix in its own commit with its check in `phone.spec.ts`

- [ ] **Step 1: Write the test** `phone.spec.ts`, at 390 × 844, as operator then admin: Overview, Hosts, `/hosts?nodes=c[001-004]`, `/hosts/c017`, Slurm, Alerts with `?alert=` open, Logs with a line's drawer open, Settings both tabs. Each: `document.documentElement.scrollWidth` is at most 390, no element of `main` ends past 390, and a full-page screenshot goes to `test-results/phone/<page>.png`.
  - The global review of phase 7 left two: details cramped at phone width (minor 24) and a source tile's summary cut at 390 px (minor 26). Add `a source tile shows its summary whole at 390 px` (its paragraph's `scrollHeight` equals its `clientHeight`).
- [ ] **Step 2: Run** it. Expected: FAIL on what is cut or cramped. Copy the screenshots out of `test-results/` before cleaning it.
- [ ] **Step 3: Fix** each finding, one commit each (`fix(phone): …`), adding its check to the spec.
- [ ] **Step 4: Run** `make check`, `make test-e2e`, then the spec again and take the after screenshots. Expected: PASS. Before and after go in the PR body.

### Parallel groups (8.2)

| Group | Tasks | Waits for |
|---|---|---|
| 1 | 7 ∥ 8 | nothing; beside 8.4 |
| 2 | 9 ∥ 11 ∥ 12 ∥ 13 | 8.4 merged; rebase `fix/display` first. Task 9 after Task 7 (`Feed.tsx`) |
| 3 | 10 | Tasks 9 and 13 (`HostJobs.tsx`, `slurm/Jobs.tsx`, `ActionsTable.tsx`) |
| 4 | 14 | every other task, and 8.1 and 8.3 merged; rebase first |

### PR checks (8.2)

- `make check`, `make test-e2e`, `make test-e2e-image IMAGE=bluebanquise-ui:task-<n>`.
- Demo: the Activity card ends clean under its last row; every empty list says why; a job's toast and bell write "Job 4f2a1c" in mono; Logs has its range at the top right; Hosts sorts on Slurm; Recent actions at 20 rows survives a reload; the 390 px screenshots in the PR body.

## PR 8.3: check names (branch `feat/check-names`)

### Task 15: A readable label for each check (batch with Task 16)

**Files:**
- Create: `src/data/checks.ts`, `src/data/checks.test.ts`

**Interfaces:**
- Produces: `CHECK_LABELS: Readonly<Record<string, string>>`, the thirteen pairs of the answer; `checkLabel(id: string): string`, the label, or the id as written for an id it does not know.

- [ ] **Step 1: Write the failing tests:** `labels the thirteen checks as validated`: `it.each` over the pairs, e.g. `checkLabel('disk_smart')` is `'Disk health (SMART)'`, `checkLabel('drift')` is `'Matches the inventory'`; `gives an id it does not know as written`: `checkLabel('ssh_check_foo')` is `'ssh_check_foo'` (Review Focus 3).
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/data/checks.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** it. Expected: PASS.
- [ ] **Step 5: Commit** `feat(supervision): a readable label for each check`

### Task 16: Short ids and a via-SSH flag, from the inventory to the model (batch with Task 15)

**Files:**
- Modify:
  - data: `src/data/model.ts`, `src/data/normalize/supervision.ts`;
  - simulator: `src/sim/inventory.ts`, `src/sim/supervision.ts`, `src/sim/serialize/supervision.ts`, `src/sim/baseline.ts`, `src/sim/scenarios.ts`, `src/sim/metrics.ts`, `src/sim/logs.ts`;
  - UI, the field name only: `src/pages/host/Drift.tsx`, `src/pages/host/Probes.tsx`, `src/pages/host/HostStates.tsx`;
  - tests: `src/data/normalize/supervision.test.ts`, `src/sim/inventory.test.ts`, `src/sim/supervision.test.ts`, `src/sim/world.test.ts`, `src/sim/scenarios.test.ts`, `src/sim/alerts.test.ts`, `src/sim/index.test.ts`, `src/sim/metrics.test.ts`, `src/pages/Host.test.tsx`.

**Interfaces:**
- Consumes: `checkLabel` (Task 15).
- Produces:
  - `interface ProbeDef { id: string; args: string; viaSsh: boolean }`, a probe as its group's `probes.yml` defines it. `viaSsh` replaces the `ssh_` prefix test (`supervision.ts`, and the SSH gate of `serialize/supervision.ts`): true for the ten former `ssh_check_*` probes and `drift`, false for `ssh`, the gate itself, and `bmc` (my call 5).
  - `InventoryHost.probes: ProbeDef[]`: the gate first, then by id, `drift` last.
  - `interface ProbeResult { id: string; label: string; args: string; ok: boolean | null; output: string }`, `label` set to `checkLabel(id)` by `fromSupervisionHost(detail: SupervisionHostDetail, probes: ProbeDef[])`. These are the `probe.id` and `probe.label` PR 9.3 reads.
- The ids: `ssh`, `check_bmc` to `bmc`, `ssh_check_dmesg_errors` to `dmesg`, `ssh_check_fs_usage` to `fs_usage`, `ssh_check_fs_mount` to `fs_mount`, `ssh_check_services` to `services`, `ssh_check_ib_errors` to `ib_errors`, `ssh_check_mce_errors` to `mce`, `ssh_check_ram_ecc_errors` to `ram_ecc`, `ssh_check_gpu_nvidia` to `gpu_nvidia`, `ssh_check_pcie_aer_errors` to `pcie_aer`, `ssh_check_disk_smart` to `disk_smart`, `drift`.
- on_fail drains with `` `[supervision] ${ids.join(',')}` ``. The pack's texts follow the ids: "Failed: dmesg", "failed: dmesg", the alert summary "c017: failed dmesg", the seeded on_fail line `reason="[supervision] dmesg"`. The wire keeps its shape, keyed by id.

- [ ] **Step 1: Write the failing tests:**
  - `inventory.test.ts`: `probesFor(fn_gpu)` starts with `{ id: 'ssh', args: '', viaSsh: false }`, ends with `{ id: 'drift', args: '', viaSsh: true }`, holds `{ id: 'gpu_nvidia', args: '85', viaSsh: true }` and `{ id: 'bmc', args: '', viaSsh: false }`; `no id keeps an ssh_check_ or check_ prefix`;
  - `supervision.test.ts`: `a host that is off fails the gate and skips every via-SSH check, drift included, not bmc`; `on_fail drains c017 with "[supervision] dmesg"`;
  - `scenarios.test.ts`: `step 4 latches g042 and drains it with "[supervision] gpu_nvidia,drift"` (Review Focus 3);
  - `world.test.ts`: `drained: [supervision] dmesg`, `failed: disk_smart`; `alerts.test.ts`: `c017: failed dmesg`; `index.test.ts`: `['dmesg']`;
  - `normalize/supervision.test.ts`: `{ id: 'services', label: 'Services running', args: 'sshd', ok: false, output: 'sshd inactive' }`.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/sim/ src/data/`. Expected: FAIL on the names.
- [ ] **Step 3: Implement** them. `Host.test.tsx` asserts the ids for now; Task 17 turns them into labels.
- [ ] **Step 4: Run** `./devctl run pnpm vitest run src/sim/ src/data/`, then `make check`. Expected: PASS, no seeded figure moved. `grep -rn "ssh_check\|check_bmc\|startsWith('ssh" src tests` finds nothing.
- [ ] **Step 5: Commit** `feat(supervision): short check ids, a via-SSH flag and "[supervision] <id>" drains`

### Task 17: The host page shows the label and the id

**Files:**
- Modify: `src/pages/host/Probes.tsx`, `src/pages/host/HostStates.tsx`, `src/pages/Host.test.tsx`, `tests/e2e/layout.spec.ts`, `docs/monitoring-requirements.md` (the probe table, the on_fail reason), `docs/superpowers/specs/2026-12-11-bluebanquise-ui-poc-design.md` (the GPU scenario's check)

**Interfaces:**
- Consumes: `ProbeResult.id`, `ProbeResult.label` (Task 16).
- Probes: a check's `name` is its label; its `target` is the id, then its arguments, in mono: `fs_usage / 90`, `dmesg crit`. `nameWidth` stays 14rem; the comment names the longest label, "Matches the inventory".
- The Supervision tile: "failed: Kernel errors (dmesg)", the id in mono, as 9.3's band writes it.
- Cosmos: `HealthCheckList`, props as today.

- [ ] **Step 1: Write the failing tests:**
  - `Host.test.tsx`: `names a failed check by its label, then its id in mono` ("Kernel errors" and `dmesg`, in the tile and in the list); `lists the failed check first`, by its label;
  - `layout.spec.ts`: `the longest check label keeps one line` (g001, "Matches the inventory", 1 920 px).
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them, and the two docs.
- [ ] **Step 4: Run** `make check` and `make test-e2e`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(host): show each check by its label and its id`

### Parallel groups (8.3)

| Group | Tasks | Waits for |
|---|---|---|
| 1 | 15 + 16, a batch | nothing; beside 8.4 |
| 2 | 17 | Task 16 |

### PR checks (8.3)

- `make check`, `make test-e2e`, `make test-e2e-image IMAGE=bluebanquise-ui:task-<n>`.
- Demo: c017's Probes list "Kernel errors" with `dmesg crit`; Slurm's Out of production reads `[supervision] dmesg`; the GPU scenario drains g042 with `[supervision] gpu_nvidia,drift`.

## PR 8.4: Cosmos 0.13 (branch `feat/cosmos-0.13`)

### Task 18: On 0.13.0, its breaking changes and the bugs it fixes

**Files:**
- Modify: `package.json`, `pnpm-lock.yaml`, `src/app/Shell.tsx`
- Create: `src/app/ShortcutsHelp.test.tsx`
- Test: `tests/e2e/focus.spec.ts`, `tests/e2e/layout.spec.ts`, `src/pages/Hosts.test.tsx`, `src/app/Palette.test.tsx`, `src/pages/Settings.test.tsx`, and any other test one of the four breaking changes breaks, for that reason only

**Interfaces:**
- Produces: `@sckyzo/cosmos-react`, `@sckyzo/cosmos-charts` and `@sckyzo/cosmos-theme` at `0.13.0`, pinned. 9.3 Task 9 commits nothing after this.

- [ ] **Step 1: Check** `./devctl run pnpm view @sckyzo/cosmos-react version`, and the same for charts and theme: `0.13.0`. If not, stop.
- [ ] **Step 2: Write the failing tests, on 0.12.0:**
  - `focus.spec.ts`: `Escape pressed once, right after a palette item opens its dialog, closes it` (item 14, #696); `the page has one "Skip to content" link, the first tab stop, and it moves the focus to main` (#698);
  - `Hosts.test.tsx`: `a search set from the URL on page 3 shows page 1` (a search that leaves more than two pages; #701);
  - `Palette.test.tsx`: `the Power reset confirmation is described by its message` (#696);
  - `Settings.test.tsx`: `the Sound switch is named "Sound" and described by its sentence` (#700);
  - `ShortcutsHelp.test.tsx`: `the help draws s, ⇧ S and PgDn` (#697);
  - `layout.spec.ts`: `at 1 440 px a check of the Probes panel takes two lines, not five` (#702, answer E).
- [ ] **Step 3: Run** them. Expected: FAIL.
- [ ] **Step 4: Bump** the three packages, `make install`. In `Shell.tsx`, `SkipLink` and the `#content` wrapper go: Cosmos's skip link is the only one, and its target is `<main>`. Fix what the four breaking changes break and nothing more: a switch found by label and description is found by its label; the help's letters are lower case; one skip link; two-line rows.
- [ ] **Step 5: Run** `make check`, `make test-e2e`. Expected: PASS, the 1 920 px probe test included.
- [ ] **Step 6: Commit** `chore(deps): move to Cosmos 0.13`
- [ ] **Step 7:** The Customize button becomes `IconButton variant="outline" size="lg"`; `TOPBAR_ICON_BUTTON` goes. Test first in `layout.spec.ts`: `the Customize button has the bell's size and border color` (it fails once the bell takes 0.13's semantic colors). Run it, `make check`, then commit `refactor(shell): draw the Customize button as a Cosmos IconButton`.

### Task 19: The focus goes to the new page's heading (item 5)

**Files:**
- Create: `src/app/routeFocus.ts`, `src/app/routeFocus.test.tsx`
- Modify: `src/app/Shell.tsx` (one call), `src/app/Director.tsx` (`data-keep-focus` on both of its roots), `tests/e2e/focus.spec.ts`

**Interfaces:**
- Produces: `useRouteFocus(): void`, called once in `Shell`. On a pathname change, not on the first render: it scrolls `<main>` and its scrolling ancestors to the top, then focuses the page's `h1` (`focusPageHeading`), or `<main>` on a page with none (the role lock, Not found). It acts one animation frame after the commit, so a palette or a dialog that closed in the same update has already given the focus back. It leaves the focus alone inside an open dialog or a `[data-keep-focus]` element. A change of search or hash on the same path moves nothing.

- [ ] **Step 1: Write the failing tests:**
  - `routeFocus.test.tsx`: `moves the focus to the new page's h1 and scrolls to the top`; `moves nothing on a change of search on the same page (?state=, ?tab=, ?alert=)` ; `leaves the focus in an open dialog and in the Director` (Review Focus 1); `does nothing on the first render`; `focuses main on a page without an h1`;
  - `focus.spec.ts`: `a sidebar link puts the focus on the new page's h1`; the test "Drain from the palette … a jump to another page leaves the focus" now ends with the Hosts `h1` focused.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** them, `make check`, `make test-e2e`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(a11y): move the focus to the new page's heading after a page change`

### Task 20: Every shortcut through Cosmos `useShortcut` (area 2)

**Files:**
- Modify: `src/app/shortcuts.ts`, `src/app/useDirectorKeys.ts`, `src/pages/alerts/AlertGroups.tsx`, `src/app/shortcuts.test.tsx`, `src/app/DirectorHost.test.tsx`, `src/pages/Alerts.test.tsx`
- Delete: `src/app/keys.ts`

**Interfaces:**
- Goes from `shortcuts.ts`: `useShortcut`, `useGuardedKeys`, `MODAL`, `goAt`, `consumed`. Stays: `SHORTCUT_GROUPS`, `PRESENTER_GROUP`, the `GO` list, `filterInput()`, `useGlobalShortcuts(openHelp)`.
- Cosmos 0.13 `useShortcut(keys, handler, { enabled, repeat })`: `?`, `/` and each `['g', key]` with `enabled: preferences.keyboard.single`, an operator page's also `canAct`; the alert list's `j`, `k` (`repeat: true`), `x`, and `s`, `shift+s` (also `enabled` only while silencing is allowed), each with `enabled: single` too. The presenter's `shift+d`, `arrowright` and `pagedown` (two calls: an array is a sequence) always enabled; under a modal dialog they now stay silent (my call 10).

- [ ] **Step 1: Write the failing test** in `DirectorHost.test.tsx`: `the presenter keys stay silent under a modal dialog`.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement** the move. The existing tests of `shortcuts.test.tsx`, `Alerts.test.tsx` and `DirectorHost.test.tsx` keep their assertions; only imports and set-up change.
- [ ] **Step 4: Run** the three files, `make check`, `make test-e2e`. Expected: PASS.
- [ ] **Step 5: Commit** `refactor(keys): run every shortcut through Cosmos useShortcut`

### Task 21: Settings from Cosmos forms (area 5)

**Files:**
- Modify: `src/pages/settings/SettingsSection.tsx`, `src/pages/settings/SettingsLayout.tsx`, `src/pages/settings/ConfigurationTab.tsx`, `src/pages/settings/PreferencesTab.tsx`, `src/pages/Settings.test.tsx`, `tests/e2e/settings.spec.ts`

**Interfaces:**
- `SettingsSection`: `SectionCard id`, the `div#id` goes. `SettingsLayout`: `StickyScrollNav orientation="vertical"` in its grid column; `VerticalNavigation`, its anchors and `jumpTo` go. `ConfigurationTab`: `FormFooter sticky` with its own buttons and `submitDescribedBy="save-reason"`; the Discard and Save children, the sticky classes, `scroll-mb-24` and the hidden copies of the descriptions go.

- [ ] **Step 1: Write the failing tests:** `Settings.test.tsx`: `the section list marks the section being read` (`aria-current="location"`); `a field is named by its row and described by its description, with no hidden copy`; `Save is described by the reason it is disabled`. `settings.spec.ts`: `a field focused under the sticky footer scrolls clear of it`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** them, `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `refactor(settings): build Settings from Cosmos's section list, rows and sticky footer`

### Task 22: The filter fields carry their own marker (area 6, batch with Task 26)

**Files:**
- Modify: `src/pages/logs/LogFilters.tsx`, `src/pages/alerts/AlertFilters.tsx`, `src/pages/Hosts.tsx`, `tests/e2e/filters.spec.ts`

**Interfaces:**
- `data-shortcut-filter=""` goes on `SearchInput` itself, and on Hosts' `DataTable`, whose search box `filterInput()` finds. The three wrapper `div`s go.

- [ ] **Step 1: Write the test:** `filters.spec.ts`: `/ focuses the search field of Hosts, Alerts and Logs`.
- [ ] **Step 2: Run** it. Expected: PASS before and after: the change must keep it green.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** it, `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `refactor(filters): mark the filter fields themselves for the / key`

### Task 23: No second frame in a card, and group names as written (areas 6 and 7, answers F, E, 13)

**Files:**
- Modify: `src/pages/slurm/Partitions.tsx`, `src/pages/slurm/OutOfProduction.tsx`, `src/pages/slurm/Jobs.tsx`, `src/components/ActionsTable.tsx`, `src/pages/host/HostJobs.tsx`, `src/pages/host/Drift.tsx`, `src/pages/host/Probes.tsx`, `src/components/ClusterMap.tsx`
- Create: `tests/e2e/cards.spec.ts`

**Interfaces:**
- `card={false}` on every `DataTable` and `HealthCheckList` that sits in a Panel or a Card (Recent actions and Slurm actions through `ActionsTable`). `NodeGrid groupLabelCase="asWritten"`.

- [ ] **Step 1: Write the failing tests** in `cards.spec.ts`, at 1 600 px: `no table or check list inside a card draws a frame of its own` (the Partitions table, Out of production, Slurm jobs, Recent actions, the host's Actions, Drift and Probes: the inner root's border width is 0 and its corners are square); `the maps write fn_compute as the inventory does` (`text-transform: none` on a group label, Overview and Slurm).
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** it, `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(ui): no second frame for a table or a check list in a card, and group names as written`

### Task 24: The KPI tiles: help after the title, laid out by KpiGrid (area 9, answer B)

**Files:**
- Modify: `src/pages/overview/Kpis.tsx`, `src/pages/slurm/Kpis.tsx`, `src/components/ExpressionNote.tsx`, `src/index.css` (the `kpi` breakpoint goes), `src/pages/Overview.test.tsx`, `src/pages/Slurm.test.tsx`, `tests/e2e/layout.spec.ts` (the KPI row tests)
- Delete: `src/components/KpiRow.tsx`

**Interfaces:**
- `KpiGrid` replaces `KpiRow`; the GPU tile stays out by its condition. `KpiCard labelTrailing={<ExpressionNote kpi=… />}`: the Simulated badge and the help right after the label, on the CPU, GPU and Power tiles and on the Slurm CPU and GPU tiles. The note band of `KpiVisual` goes, and so do the badge in the Slurm value and the help in the Slurm sub line.

- [ ] **Step 1: Write the failing tests:** `Overview.test.tsx` and `Slurm.test.tsx`: `a tile's help and Simulated badge sit right after its label`. `layout.spec.ts`: the KPI row tests at 1 280, 1 536 and 1 600 px become `every row of tiles is full` and `the help of a tile sits on its label's line`, replacing "below its sparkline".
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** them, `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(kpis): put each tile's help after its title, laid out by KpiGrid`

### Task 25: Source freshness from Cosmos StaleBadge (area 10)

**Files:**
- Modify: `src/pages/overview/SourceTiles.tsx`, `src/pages/overview/SourceTiles.test.tsx`, `src/components/freshness.ts`, `src/components/freshness.test.ts`

**Interfaces:**
- A tile: `StaleBadge since={asOf === 0 ? null : asOf} staleAfter={3 * refresh * 1000} now={now} timeZone={timeZone} tooltip`, on a line under the title. A pack's tile adds `TooltipHelp icon="info"` after its title with `refreshNote(tile: SourceTile, pack: string): string`, "Refreshes every 30 s. Slurm pack 1.0.0." (the version only when there is one). A stale or silent source shows no badge at the end of its title line (my call 11).
- Goes: the dot, its `Tooltip`, its focusable wrapper, `freshnessName`, `freshnessText`. Stays: `freshness()` (the Power tile, the host page).

- [ ] **Step 1: Write the failing tests:**
  - `SourceTiles.test.tsx`: `a fresh tile says "Updated … ago", with the time of the data in its tooltip`; `a source that never answered says "No data yet", never a date` (Review Focus 4); `a pack's refresh period and version are in the info mark after its title`;
  - `freshness.test.ts`: `fresh at exactly three refresh periods, stale 1 ms later` (the README rule, against `StaleBadge`'s); `refreshNote` with and without a version.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** them, `make check`, the Overview e2e specs. Expected: PASS.
- [ ] **Step 5: Commit** `feat(overview): say each source's freshness with Cosmos StaleBadge`

### Task 26: The time range from Cosmos TimeRangeSelect (area 11, batch with Task 22)

**Files:**
- Modify: `src/components/TimeRangeControls.tsx`
- Create: `src/components/TimeRangeControls.test.tsx`

**Interfaces:**
- `TimeRangeControls({ paused, onPaused })`, props unchanged, draws `TimeRangeSelect ranges={RANGES} value={range} onChange={setRange} paused={paused} onPausedChange={onPaused} size="sm"` and keeps `useRangeUrlSync()`. Its `Select` and `Button` go; `RANGES` keeps its labels (my call 10).

- [ ] **Step 1: Write the tests:** `offers the seven ranges with their labels ("Last 24 hours")`; `a range picked reaches the URL`; `Pause, then Resume`.
- [ ] **Step 2: Run** them on today's control. Expected: PASS: they pin what must not change.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** them, `make check`, `make test-e2e`. Expected: PASS.
- [ ] **Step 5: Commit** `refactor(range): draw the time range with Cosmos TimeRangeSelect`

### Task 27: Panel help after the title; a log line opens on a click (areas 8 and 13, answer B)

**Files:**
- Modify: `src/components/Panel.tsx`, `src/components/HistoryNote.tsx`, `src/pages/host/Metrics.tsx`, `src/pages/host/Metrics.test.tsx`, `src/pages/Logs.tsx`, `src/pages/Logs.test.tsx`

**Interfaces:**
- `Panel` gains `help?: ReactNode`, drawn right after its `h2`. Metrics passes `HistoryNote` there (out of `action`); Logs passes the query-limit `TooltipHelp` there (out of the LogQL line). `HistoryNote` passes `icon="info"`.
- Logs: `LogViewer onLineClick={setOpened}`; the status line reads "Click a line to open it, and filter on its host from there."

- [ ] **Step 1: Write the failing tests:** `Metrics.test.tsx`: `the generated-history note sits right after the Metrics title, as an info mark`; `Logs.test.tsx`: `the query limit help sits right after the Host logs title`; `a click on a line opens its drawer`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them, the panel help first.
- [ ] **Step 4: Run** them, `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(panels): put a panel's help right after its title`, then `feat(logs): open a log line with a click`

### Task 28: Dialogs and menu triggers from Cosmos (areas 1 and 4, after Task 19)

**Files:**
- Modify: `src/components/ReasonDialog.tsx`, `src/components/ReasonDialog.test.tsx`, `src/components/SavedFilters.tsx`, `src/components/SavedFilters.test.tsx`, `src/app/Palette.tsx`, `src/app/Palette.test.tsx`, `src/app/focus.ts`, `src/components/PowerMenu.tsx`, `src/pages/host/HostActions.focus.test.tsx`
- Delete: `src/components/menuTrigger.ts`

**Interfaces:**
- `ReasonDialog`: `Modal initialFocus={field}`; the opener record and its effects go. One last resort stays: once Cosmos has given the focus back, a focus left on `<body>` goes to the page heading, through `focusIfLost(): void` in `focus.ts` (`focusPageHeading()` when `document.activeElement` is `<body>` or null). `restoreFocus` goes.
- `SaveDialog`: `initialFocus` on the name; its effect goes. `Palette`: the opener record, `leaves`, `wasOpen`, `wasAsking` and their effects go.
- `Menu.Trigger variant="secondary" size="sm" icon={…}` in `SavedFilters` and `PowerMenu`, with its chevron.

- [ ] **Step 1: Write the failing tests:** `ReasonDialog.test.tsx`: `gives the focus to the page heading when its opener was disabled by the action`; `SavedFilters.test.tsx`: `the Saved trigger is a secondary button with a chevron`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** them, `make check`, and every test of `tests/e2e/focus.spec.ts` and `tests/e2e/filters.spec.ts`, unchanged. Expected: PASS.
- [ ] **Step 5: Commit** `refactor(focus): let Cosmos move the focus in and out of dialogs`, then `refactor(menus): draw the menu triggers as Cosmos buttons`

### Task 29: The ports page and the README

**Files:**
- Modify: `docs/cosmos-ports.md`, `README.md`

- [ ] **Step 1: `docs/cosmos-ports.md`:** the UI is built on 0.13.0; each of the 24 gaps says "Closed in 0.13.0" and what went, with two exceptions: `NodeGridFill` has no partial fill (open, wave 2); `LineAreaChart` takes `min` and `max`, unused, as BB UI has no rated power to end the axis at.
- [ ] **Step 2: `README.md`:** the Overview line about the dot says what the badge says ("Updated 12 seconds ago", "Stale", "No data yet"), with the refresh period and version in the info mark after the title; "Known limitations" keeps only the half fill, and "The UI builds these itself" goes.
- [ ] **Step 3: Run** `make check`. Expected: PASS.
- [ ] **Step 4: Commit** `docs: close the Cosmos gaps 0.13 fills`. `CLAUDE.md` names 0.12.0 twice: say so in the PR body, it is mine to change.

### Parallel groups (8.4)

| Group | Tasks | Waits for |
|---|---|---|
| 1 | 18 | 0.13.0 on npm |
| 2 | 19 ∥ 20 ∥ 21 ∥ 22 + 26 (a batch) ∥ 23 ∥ 24 ∥ 25 ∥ 27 | Task 18 |
| 3 | 28 | Task 19: without the route focus, a palette jump lands on its opener |
| 4 | 29 | every other task |

`Shell.tsx`, `focus.spec.ts` and `layout.spec.ts` belong to Task 18 then, in group 2, to Task 19 (`Shell.tsx`, `focus.spec.ts`) and Task 24 (`layout.spec.ts`). `focus.ts` and `Palette.test.tsx` to Task 28.

### PR checks (8.4)

- `make check`, `make test-e2e`, `make test-e2e-image IMAGE=bluebanquise-ui:task-<n>`.
- Visual pass, light and dark, at 390, 1 280, 1 440 and 1 920 px, against `main`: only what a task names moves.
- Demo: Tab reaches one skip link; `?` shows `s` and `⇧ S`; Settings has its section list and sticky footer; Partitions and Probes have one frame; the maps write `fn_compute`; each tile's help follows its title; the source tiles say "Updated … ago"; a log line opens on a click; Escape closes a dialog the palette just opened; a page change puts the focus on its `h1`.
