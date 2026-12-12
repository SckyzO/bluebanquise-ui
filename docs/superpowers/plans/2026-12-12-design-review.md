# Design review Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Balanced pages at 1 600 px in the three roles, a viewer who sees only what the role may see, Slurm partitions from 2 to dozens with a site setting and a per-user switch, and a Logs page that asks for a time window and follows until paused.

**Architecture:** Six pull requests in the spec's order. Layout work stays in the page components, with Cosmos components and tokens. Partitions and the Logs window go through the data layer (wire, `normalize/`, model, `DataSource`), so phase 2 changes the transport only. The mockups on the local branch `maquettes/design-review` show the target; they are not code to copy (no tests, CSS aimed at Cosmos internals).

**Tech Stack:** React 19, react-router 7, TypeScript, Tailwind 4, `@sckyzo/cosmos-react` / `-charts` / `-theme`, Vitest + Testing Library, Playwright, Docker (`./devctl`, `make`).

**Spec:** `docs/superpowers/specs/2026-12-12-design-review-design.md`

## Global Constraints

- Everything runs in containers: `make check` (lint, typecheck, Vitest, test-make, build, test-build) green before every push; `make test-e2e-image` for the Playwright suite.
- Every behavior change comes with a test that fails on `main` first.
- Cosmos components and tokens only, logical utilities (`ms-`, `inset-e-`…), no CSS aimed at a Cosmos component's inner classes.
- Data goes wire format, then `normalize/`, then the model. No `Date.now`, `Math.random`, `setTimeout` or `setInterval` in `src/sim/` outside `src/sim/index.ts`.
- Reference width 1 600 px; the two-column fills apply from the `xl` breakpoint up and fall back to normal flow below it.
- One PR per part, from `main`, conventional title, English, the maintainer's voice, no attribution and no trailer. Squash merge as `type(scope): subject (#N)` with the commit body. Push, merge, tag and release only with the maintainer's go-ahead.
- Logs: `MAX_LINES` = 400 lines kept by the view; 1 000 lines at most per query; ranges 5 min, 15 min (default), 1 h, 6 h, 24 h, 7 d.
- Slurm config: `slurm.partitionsLayout` in `auto` (default) | `cards` | `table`; `slurm.partitionsCardsMax` default 4; env `BBUI_SLURM_PARTITIONS_LAYOUT`, `BBUI_SLURM_PARTITIONS_CARDS_MAX`; user choice in `localStorage` key `bbui.slurm.partitionsLayout`.
- Simulated partitions: `cpu` (c001–c384), `gpu` (g001–g064), `debug` (c001–c008), `interactive` (c009–c024), `bigmem` (c353–c384), `preempt` (every compute and GPU node). Jobs stay on `cpu` and `gpu`.

## Review Focus

- A role switch on an open page (operator to viewer on the Overview, on the sidebar) takes effect at once, with no reload. Test in Task 2.2.
- An unreadable `bbui.slurm.partitionsLayout` (corrupt JSON, unknown layout) falls back to the site setting without an error. Test in Task 5.5.
- Changing a filter or the window while paused runs the query again, keeps the view paused and resets the count of new lines. Test in Task 6.4.
- A window longer than what the source keeps (simulator: about 8 minutes) says how far back the lines go instead of claiming the whole window. Test in Task 6.5.
- Below `xl` (1 200 px), the filled columns flow normally: no panel overlaps another and nothing is clipped. Test in Task 3.4.

---

## Part 1: Cosmos 0.10.1 (palette card check)

### Task 1.1: Release Cosmos 0.10.1

No code: SckyzO/cosmos#682 (`fix/palette-card-selected-mark`, commits `49eff683`, `559ae6b6`) has green CI.

- [ ] **Step 1:** With the maintainer's go-ahead: `gh pr merge 682 --merge --body '' --match-head-commit <head>` in `/home/sckyzo/Dev/perso/apps/cosmos` (no squash, no `--delete-branch`).
- [ ] **Step 2:** release-please opens or updates its release PR. Close and reopen it to get the required checks, wait for green, merge it the same way. Expected: tags `@sckyzo/cosmos-{theme,react,charts}@0.10.1`.
- [ ] **Step 3:** `gh workflow run publish.yml --ref main -f package=cosmos-theme`, then `cosmos-react`, then `cosmos-charts`, one after the other. Each waits for the maintainer's approval in the `npm-publish` environment: tell them each time. Expected: `npm view @sckyzo/cosmos-react@0.10.1 version` prints `0.10.1`.

### Task 1.2: BB UI on Cosmos 0.10.1

**Files:** Modify `package.json`, `pnpm-lock.yaml`, the version in `CLAUDE.md`, `README.md` ("Known limitations"), `docs/issues/cosmos-nodegrid-custom-status.md`, the comment above `TOPBAR_ICON_BUTTON` in `src/app/Shell.tsx`.

- [ ] **Step 1:** `./devctl run pnpm add --save-exact @sckyzo/cosmos-react@0.10.1 @sckyzo/cosmos-theme@0.10.1 @sckyzo/cosmos-charts@0.10.1`; update the version wherever the docs name 0.10.0.
- [ ] **Step 2:** `make check`. Expected: green.
- [ ] **Step 3:** Screenshot the Customizer with Deep Blue selected at 1 600 px (scratchpad shots harness): its label on one line, the check in the preview corner.
- [ ] **Step 4:** Commit `chore(deps): move to Cosmos 0.10.1`, PR.

## Part 2: The viewer sees only what the role may see

### Task 2.1: Sidebar lists only the pages of the role

**Files:** Modify `src/app/Shell.tsx` (the Monitoring section's `PAGES.map`). Test `src/app/App.test.tsx`.

**Interfaces:** Consumes `PAGES` (`src/app/pages.ts`, `operatorOnly`), `useRole().canAct`. The command palette already filters (`src/app/Palette.tsx`): leave it.

- [ ] **Step 1: Write the failing test** `it('lists only the pages a viewer may open in the sidebar')`: render `/`, switch to Viewer through the user menu; inside `getByRole('navigation', { name: 'Main navigation' })`: links `Overview`, `Hosts`, `Alerts` present; `queryByRole('link', { name: 'Slurm' })` and `… 'Logs'` null. Switch back to Operator: both present again.
- [ ] **Step 2:** `./devctl run pnpm vitest run src/app/App.test.tsx`. Expected: FAIL (Slurm link found for the viewer).
- [ ] **Step 3:** Filter the Monitoring section with `PAGES.filter((p) => canAct || !p.operatorOnly)`, as Tools does.
- [ ] **Step 4:** Run the test file. Expected: PASS. Then `tests/e2e/roles.spec.ts` still passes (`make test-e2e-image`): a direct link to `/slurm`, `/logs`, `/hosts/c017` keeps the page-level message.
- [ ] **Step 5:** Commit `feat(roles): list only the pages of the role in the sidebar`.

### Task 2.2: The Overview leaves out the operator blocks for a viewer

**Files:** Modify `src/pages/Overview.tsx`. Test `src/pages/Overview.test.tsx` (replace the test that expects two "Switch to the operator role from the user menu." texts).

**Interfaces:** `RequireOperator` (`src/app/RoleProvider.tsx`) stays for the page-level routes only; the Overview reads `useRole().canAct`.

- [ ] **Step 1: Write the failing tests** `it('shows a viewer no Activity and no Recent actions, and no padlock')`: viewer role; `queryByRole('heading', { name: 'Activity' })` null, `queryByRole('heading', { name: 'Recent actions' })` null, `queryByText(/need the operator level/)` null. `it('brings Activity back at once when the role goes back to operator')`: start viewer, switch role in the context to operator, the `Activity` heading appears without remounting.
- [ ] **Step 2:** Run `src/pages/Overview.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Render Activity and `RecentActions` only when `canAct`.
- [ ] **Step 4:** Run. Expected: PASS. `make check` green.
- [ ] **Step 5:** Commit `feat(overview): leave the operator blocks out for a viewer`, open the Part 2 PR `feat(roles): show a viewer only what the role may see` with screenshots of the three roles.

## Part 3: Overview

### Task 3.1: KPI cards share one structure

**Files:** Modify `src/pages/overview/Kpis.tsx`. Test `src/pages/Overview.test.tsx`.

**Interfaces:** Produces `KpiVisual({ children })`, local to `Kpis.tsx`: a `div` with a fixed height of 56 px (`h-14`), content at its top.

- [ ] **Step 1: Write the failing tests** `it('gives every KPI card a sub line')`: the Hosts OK card contains text matching `/^\d+ need a look$/`; the Firing alerts card contains `/^\d+ pending · \d+ silenced$/`. `it('shows the firing alerts by severity as a bar with its legend')`: `getByRole('progressbar', { name: 'Firing alerts by severity' })` (as the existing test finds `Hosts by state`) and legend texts `Critical`, `Warning`, `Info`; no badge text `/\d+ critical/`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Hosts OK: `sub` = `${hosts.length - counts.ok} need a look`, legend label `Maint.` for maintenance so the legend fits two lines. Firing alerts: drop `delta`, `chart` = `ProgressBar` (`size="sm"`, `legend`, `max={Math.max(firing.length, 1)}`, segments critical `danger`, warning `warning`, info `brand`). Wrap every `chart` in `KpiVisual`.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(overview): give the KPI cards one structure`.

### Task 3.2: Source tiles end on one way further

**Files:** Modify `src/pages/overview/SourceTiles.tsx`. Test `src/pages/Overview.test.tsx`.

- [ ] **Step 1: Write the failing tests** `it('ends every pack tile on a page of the UI')`: operator; in the `Data sources` list, the Supervision tile has a button `Hosts` that navigates to `/hosts?state=error,unknown,maintenance`, Operation a button `Hosts` to `/hosts`, Slurm a button `Slurm` to `/slurm`; a viewer has no `Slurm` button in the Slurm tile. `it('keeps the whole source text as the title of its two lines')`: the text element of each tile has `title` equal to its text.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Card as a flex column, `h-full`; text `line-clamp-2 min-h-[2lh]` with `title`; footer `mt-auto` with a minimum height of one small button (32 px), holding either `ExternalLinkButton` (tools, as today) or a ghost `Button` with `ChevronRight` at the end that navigates (packs). An empty footer keeps its height.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(overview): end every source tile on one way further`.

### Task 3.3: The right column fills the left one's height

**Files:** Modify `src/pages/Overview.tsx`, `src/pages/overview/FiringAlerts.tsx`. Test `src/pages/Overview.test.tsx`.

**Interfaces:** Produces `FiringAlerts({ fill }: { fill?: boolean })`: `fill` false shows the first 4 firing alerts, `fill` true shows them all and makes the card a flex column whose body scrolls.

- [ ] **Step 1: Write the failing tests** `it('lists the first 4 firing alerts for an operator')` (items of `getByLabelText('Firing alerts')` = `Math.min(4, firing)`; "View all N" link present), `it('lists every firing alert for a viewer')` (items = the firing count, 9 on the seeded cluster at start: read it from the snapshot, not hard-coded).
- [ ] **Step 2:** Run. Expected: FAIL (6 shown today).
- [ ] **Step 3:** Right column: an outer `relative` box and an inner flex column that is `xl:absolute xl:inset-0`, so the left column sets the row height from `xl` up. Activity: `Card` as a flex column, `min-h-0 flex-1`, body `min-h-0 flex-1 overflow-y-auto`. For a viewer, `FiringAlerts fill`.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(overview): let the right column fill the height of the left one`.

### Task 3.4: Cluster map groups and the layout checks

**Files:** Modify `src/components/ClusterMap.tsx` (small group boxes, `SMALL_GROUP_COLUMNS` goes). Create `tests/e2e/layout.spec.ts`.

**Interfaces:** Produces the helper `bottoms(page, names: string[]): Promise<number[]>` in `tests/e2e/layout.spec.ts`: the `boundingBox()` bottom of each region (`getByRole('region', { name })`, or the card holding the heading `name`). Parts 4 and 5 add their checks to this file.

- [ ] **Step 1: Write the failing e2e tests** at viewport 1 600 × 1 000: `test('overview columns end together, operator and viewer')`: bottom of the Cluster power card equals the bottom of the Activity card (operator), of the Firing alerts card (viewer), within 1 px. `test('small map groups share one line')`: the `fn_management`, `fn_login`, `fn_storage`, `fn_service` sections (`getByRole('region', { name: /^fn_service,/ })`, as `aria-label` is `"<id>, N hosts"`) have the same `y`. `test('below xl the overview flows')` at 1 200 px: no two panels of the main grid overlap (each box's top ≥ the previous box's bottom in the same column).
- [ ] **Step 2:** `make test-e2e-image`. Expected: the first two FAIL on `main` (they pass on this branch only after Task 3.3 and Step 3), the third PASSES.
- [ ] **Step 3:** Small groups: `min-w-36 flex-1 basis-0`, cells `grid-cols-[repeat(auto-fill,14px)]` like the big groups.
- [ ] **Step 4:** `make test-e2e-image`. Expected: PASS. `make check` green.
- [ ] **Step 5:** Commit `feat(map): let the small groups share their line`, open the Part 3 PR `feat(overview): balance the overview` with operator and viewer screenshots.

## Part 4: Host page in rows of two

### Task 4.1: Panel fills and scrolls; rows of two

**Files:** Modify `src/components/Panel.tsx`, `src/pages/Host.tsx`, `src/pages/host/HostAlerts.tsx`, `src/pages/host/Inventory.tsx`, `src/pages/host/Drift.tsx`. Test `tests/e2e/layout.spec.ts`.

**Interfaces:** Produces `Panel` props `fill?: boolean` (as today: as tall as its cell) and `scroll?: boolean` (with `fill`: the card is a flex column and the body `min-h-0 flex-1 overflow-y-auto`).

- [ ] **Step 1: Write the failing e2e test** `test('host page rows end together')` on `/hosts/c145` at 1 600 px: Probes bottom = Inventory bottom; Metrics bottom = Events bottom; Actions bottom = Drift bottom (1 px).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** `Host.tsx`: a 3-column grid from `xl`; Probes spans 2 next to a filled column (Alerts, then Inventory taking the rest, `fill`); Metrics spans 2 next to Events (filled column, `Panel fill scroll`); Actions spans 2 next to Drift, both `fill` (the row takes the taller); `HostTabs` spans 3.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(host): lay the host page out in rows of two`.

### Task 4.2: Events, Actions and Logs height

**Files:** Modify `src/components/Feed.tsx`, `src/pages/host/HostEvents.tsx`, `src/pages/host/HostJobs.tsx`, `src/pages/host/HostTabs.tsx`. Test `src/pages/Host.test.tsx`, `src/pages/host/HostTabs.test.ts` (new).

**Interfaces:** `Feed({ events, now, label = 'Activity' })`: `label` names the `ActivityFeed`. Produces `logHeight(count: number): string` exported from `HostTabs.tsx`.

- [ ] **Step 1: Write the failing tests** `it('shows the host events in the activity feed')`: `getByLabelText('Events')` is the feed of the Events panel. `it('says in one line that a host has no action yet')`: a host with no job shows `No action on this host yet.` and no table `Actions on this host`. `logHeight`: `logHeight(0)` = `logHeight(4)` = `'6.5rem'`, `logHeight(10)` = `'14.75rem'`, `logHeight(40)` = `'23rem'`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** `HostEvents` renders `<Feed events={events} now={now} label="Events" />` in `Panel fill scroll` (the Timeline goes). `HostJobs`: no rows, a `<p>` in the panel body; rows, the table as today. `logHeight(n)` = `${Math.min(Math.max(n, 4), 16) * 1.375 + 1}rem`, used as the `LogViewer` height.
- [ ] **Step 4:** Run. Expected: PASS. `make check` green.
- [ ] **Step 5:** Commit `feat(host): show events as the activity feed, and size actions and logs to their content`.

### Task 4.3: The Cosmos issue for the probe names

**Files:** Create `docs/issues/cosmos-healthchecklist-name-column.md` (as `docs/issues/cosmos-nodegrid-custom-status.md` is written). Modify `README.md` "Known limitations".

- [ ] **Step 1:** Write the issue: `HealthCheckList` lays a row on `grid-cols-[6.5rem_minmax(6rem,10rem)_…]` (`status/HealthCheckList.tsx` line 144), so `ssh_check_ram_ecc_errors` breaks mid-word; proposal: the name column up to 14 rem, no break inside a name; acceptance: a story with that name on one line at 48 rem.
- [ ] **Step 2:** Add the gap to "Known limitations". Commit `docs: propose a wider name column for HealthCheckList`, open the Part 4 PR `feat(host): balance the host page`.

## Part 5: Slurm partitions

### Task 5.1: Partitions in the model

**Files:** Modify `src/data/model.ts` (`Host`), `src/data/normalize/slurmNodes.ts`, `src/data/normalize/index.ts`. Test `src/data/normalize/slurmNodes.test.ts`, `src/data/normalize/index.test.ts`.

**Interfaces:** Produces `Host.partitions: string[]` (empty for a host that is not a Slurm node, in the order the pack gives them). `fromSlurmHosts` returns `Map<string, { reason: string; reasonAt: number | null; partitions: string[] }>`.

- [ ] **Step 1: Write the failing tests** `it('keeps the partitions of each node')` (an answer with `partitions: ['cpu', 'debug']` gives them back); in `index.test.ts`, a Slurm node has its partitions on `Host`, a non-Slurm host `[]`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Carry `n.partitions` through.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(slurm): keep the partitions of each node`.

### Task 5.2: Six simulated partitions

**Files:** Modify `src/sim/inventory.ts`, `src/sim/serialize/slurm.ts`. Test `src/sim/inventory.test.ts`.

**Interfaces:** Produces `partitionsOf(name: string, group: Group): string[]` in `src/sim/inventory.ts`. `Group.partition` (`'cpu' | 'gpu' | null`) stays: jobs keep using it.

- [ ] **Step 1: Write the failing test** `it('puts the Slurm nodes in six overlapping partitions')`: counting the nodes of every group: `cpu` 384, `gpu` 64, `debug` 8 (c001–c008), `interactive` 16 (c009–c024), `bigmem` 32 (c353–c384), `preempt` 448; a non-Slurm host has `[]`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement `partitionsOf` from the node's group and number; `serialize/slurm.ts` writes `partitions: partitionsOf(h.inv.name, h.group)`.
- [ ] **Step 4:** Run, then `./devctl run pnpm vitest run src/sim` (determinism and scenario tests unchanged). Expected: PASS.
- [ ] **Step 5:** Commit `feat(sim): give the simulated cluster six Slurm partitions`.

### Task 5.3: Rows of the partitions

**Files:** Create `src/pages/slurm/partitions.ts`; modify `src/pages/slurm/stats.ts` (`PARTITIONS` goes; `SLURM_GROUPS` becomes the groups that hold a Slurm node). Test `src/pages/slurm/partitions.test.ts`.

**Interfaces:** Produces `PartitionRow = { name: string; nodes: number; states: ReturnType<typeof legend> }` and `partitionRows(snapshot: Snapshot): PartitionRow[]`: one row per partition, in name order, each node counted in every partition it is in, `states` = `legend('slurm', snapshot, hosts)` without the `none` key (so `unknown` counts stale nodes).

- [ ] **Step 1: Write the failing tests** on the simulator's first snapshot: names `bigmem, cpu, debug, gpu, interactive, preempt`; `preempt.nodes` = 448; the sum of a row's state counts = its `nodes`; with the Slurm source made stale (its `asOf` older than 3 refresh periods, as `rules.test.ts` does), every count is under `unknown`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(slurm): count the nodes of every partition by state`.

### Task 5.4: The site setting

**Files:** Modify `src/config.ts`, `docker/config.json.template`, `Dockerfile` (ENV), `Makefile` (`BBUI_VARS`), `tests/make/run-env.sh`, `README.md` (env table). Test `src/config.test.ts`.

**Interfaces:** Produces `Config.slurm: { partitionsLayout: 'auto' | 'cards' | 'table'; partitionsCardsMax: number }`, default `{ partitionsLayout: 'auto', partitionsCardsMax: 4 }`. The template writes `"slurm":{"partitionsLayout":"${BBUI_SLURM_PARTITIONS_LAYOUT}","partitionsCardsMax":"${BBUI_SLURM_PARTITIONS_CARDS_MAX}"}`; ENV defaults `auto` and `4`.

- [ ] **Step 1: Write the failing tests**: no `slurm` key gives the defaults with no warning; `{ partitionsLayout: 'table', partitionsCardsMax: '6' }` and `partitionsCardsMax: 6` are both read; `partitionsLayout: 'grid'` and `partitionsCardsMax: 0`, `-1`, `'x'` each give the default for that key and a problem message naming the key.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Validate as `clusterName` and `links` are; accept a positive integer as a number or a string of digits.
- [ ] **Step 4:** Run, then `make test-make`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(config): let a site choose how Slurm partitions are shown`.

### Task 5.5: Resolving the layout, and the user's choice

**Files:** Create `src/pages/slurm/partitionsLayout.ts`. Test `src/pages/slurm/partitionsLayout.test.ts`.

**Interfaces:** Produces `type PartitionsLayout = 'cards' | 'table'`; `siteKey(slurm: Config['slurm']): string` = `${partitionsLayout}/${partitionsCardsMax}`; `loadLayoutChoice(slurm: Config['slurm']): PartitionsLayout | null` (the stored choice, null when none, unreadable, or stored for another `siteKey`); `saveLayoutChoice(layout: PartitionsLayout, slurm: Config['slurm']): void` (stores `{ layout, site: siteKey(slurm) }` under `bbui.slurm.partitionsLayout`, ignoring storage errors as `saveAppearance` does); `resolveLayout(slurm: Config['slurm'], count: number, choice: PartitionsLayout | null): PartitionsLayout`.

- [ ] **Step 1: Write the failing tests**: `auto` with 4 partitions gives `cards`, with 5 gives `table`; `cards` and `table` win over the count; a choice wins over the site; a choice saved under `auto/4` is dropped once the site is `table/4`; corrupt JSON and `{ layout: 'grid' }` give `null`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(slurm): resolve the partitions layout from the site and the user`.

### Task 5.6: The Partitions panel and the map and form row

**Files:** Modify `src/pages/slurm/Partitions.tsx`, `src/pages/Slurm.tsx`, `src/pages/slurm/DrainForm.tsx` (if it needs `fill`). Test `src/pages/Slurm.test.tsx`, `tests/e2e/layout.spec.ts`.

**Interfaces:** Consumes `partitionRows` (5.3), `useConfig().slurm` (5.4), `loadLayoutChoice` / `saveLayoutChoice` / `resolveLayout` (5.5).

- [ ] **Step 1: Write the failing tests**: with the default config the panel is a table (`getByRole('table', { name: 'Partitions' })`) with column headers `Partition, Nodes, States, Idle, Mixed, Allocated, Drained, Down, Unknown`, 6 rows, zero shown as `–`; clicking the `Cards` radio in `getByRole('radiogroup', { name: 'Partitions layout' })` shows 6 items labelled `Partition <name>` and stores the choice, which a new render reads back; with config `partitionsLayout: 'cards'` the panel starts as cards. Page description reads `6 partitions, read every 30 s by the Slurm pack`. E2E `test('slurm map and form end together')`: Node map bottom = Drain or resume bottom at 1 600 px.
- [ ] **Step 2:** Run both. Expected: FAIL.
- [ ] **Step 3:** Panel full width with the switch in its header (`Panel action`); cards in `grid-cols-[repeat(auto-fit,minmax(15rem,1fr))]`, each with name, `N nodes`, the state bar and its non-zero states; table with `DataTable`, sortable columns, `pageSize` above any real count; the page row is the map (`Panel fill`, 2/3) next to `DrainForm` (1/3).
- [ ] **Step 4:** Run both. Expected: PASS. `make check` green.
- [ ] **Step 5:** Commit `feat(slurm): show the partitions as cards or a table, and the form by the map`, open the Part 5 PR `feat(slurm): hold any number of partitions`.

## Part 6: Logs time window

### Task 6.1: The log query in the data layer

**Files:** Create `src/data/logQuery.ts`; modify `src/pages/logql.ts` (its private `LogQuery` interface goes: `toLogQL` takes `Pick<LogQuery, 'host' | 'group' | 'unit' | 'levels' | 'contains'>` from the new file, and imports `hostFilter` from it), `src/pages/logs/lines.ts` (`selectLines` goes once 6.4 lands; keep `toViewerLine`, `MAX_LINES`). Test `src/data/logQuery.test.ts` (move the filter cases from `src/pages/logs/lines.test.ts`).

**Interfaces:** Produces `LogQuery = { host: string; group: string; unit: string; levels: string[]; contains: string; windowMs: number; limit: number }` (empty `levels` = every level), `LOG_QUERY_LIMIT = 1000`, `hostFilter` (moved, same signature), `matchesLogQuery(line: LogLine, q: LogQuery, groupOf: ReadonlyMap<string, string>): boolean` (the predicate of today's `selectLines`, without time).

- [ ] **Step 1:** Move the filter tests; add `it('matches a line of any level when levels is empty')`.
- [ ] **Step 2:** Run. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement by moving code; the callers of `hostFilter` and `toLogQL` import from their new places.
- [ ] **Step 4:** Run `src/data` and `src/pages`. Expected: PASS.
- [ ] **Step 5:** Commit `refactor(logs): move the log filter into the data layer`.

### Task 6.2: Loki tail in the wire and normalize

**Files:** Modify `src/data/wire.ts`, `src/data/normalize/loki.ts`. Test `src/data/normalize/loki.test.ts`.

**Interfaces:** Produces `LokiTailMessage = { streams: { stream: Record<string, string>; values: [string, string][] }[]; dropped_entries: { labels: Record<string, string>; timestamp: string }[] }` (Loki `GET /loki/api/v1/tail`), `fromLokiTail(m: LokiTailMessage): LogLine[]` (oldest first, ids as `fromLoki`).

- [ ] **Step 1: Write the failing test**: a message with two streams gives their lines oldest first with the same ids `fromLoki` gives for the same entries; `dropped_entries` are ignored.
- [ ] **Step 2–4:** Run (FAIL), implement on `fromLoki`'s entry code, run (PASS).
- [ ] **Step 5:** Commit `feat(logs): read Loki tail messages`.

### Task 6.3: `DataSource` queries and tails the logs; the simulator answers

**Files:** Modify `src/data/source.ts`, `src/sim/index.ts`, `src/sim/serialize/alerts.ts` (or a new `src/sim/serialize/loki.ts` holding `lokiLogs`). Test `src/sim/logs.test.ts` (new cases) or `src/sim/index.test.ts`.

**Interfaces:** `DataSource` gains `queryLogs(q: LogQuery): Promise<LogLine[]>` (Loki `query_range` over `[now - windowMs, now]`, the newest `limit` matching lines, oldest first) and `tailLogs(q: LogQuery, onLines: (lines: LogLine[]) => void): () => void` (Loki `tail`: after each tick, the matching lines newer than the last ones sent; returns stop). The simulator serializes to `LokiQueryResponse` / `LokiTailMessage` and normalizes with `fromLoki` / `fromLokiTail`. Pure helpers take `now`; only `index.ts` reads the clock.

- [ ] **Step 1: Write the failing tests** (fake clock as the existing simulator tests do): `queryLogs` with `windowMs` 60 000 returns only lines of the last minute; with `limit` 5, the 5 newest, oldest first; a host filter `c[001-004]` returns only those hosts. `tailLogs` delivers after the next tick only new matching lines; nothing after `stop()`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement; every test double of `DataSource` in the suite gains the two methods.
- [ ] **Step 4:** `./devctl run pnpm vitest run src/sim src/data`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(logs): query and tail the logs through the data source`.

### Task 6.4: `useLogs`

**Files:** Create `src/pages/logs/useLogs.ts`. Test `src/pages/logs/useLogs.test.tsx`.

**Interfaces:** Produces `useLogs(q: LogQuery, paused: boolean): { lines: LogLine[]; fresh: number; oldest: number | null; loading: boolean }`: runs `queryLogs` on mount and whenever `q` changes (by value) or `paused` goes back to false; follows with `tailLogs`, appending and keeping the newest `MAX_LINES`; while paused keeps the view and counts arriving lines in `fresh`; `oldest` is the time of the oldest line returned.

- [ ] **Step 1: Write the failing tests** with a fake `DataSource` whose `queryLogs` and `tailLogs` the test drives: query on mount; tail lines appended; 401 lines keep the newest 400; pause stops appending and counts `fresh`; resume runs the query again and `fresh` is 0; a filter change while paused runs the query, stays paused, `fresh` 0.
- [ ] **Step 2–4:** Run (FAIL), implement, run (PASS).
- [ ] **Step 5:** Commit `feat(logs): keep a bounded view of a log query that follows`.

### Task 6.5: The Logs page controls and texts

**Files:** Modify `src/pages/Logs.tsx`, `src/pages/logs/LogFilters.tsx` (the Pause button leaves). Create `src/pages/logs/TimeControls.tsx`. Test `src/pages/Logs.test.tsx`.

**Interfaces:** Produces `RANGES: { value: string; label: string; ms: number }[]` (`5m` Last 5 minutes 300 000, `15m` Last 15 minutes 900 000, `1h` Last hour 3 600 000, `6h` Last 6 hours, `24h` Last 24 hours, `7d` Last 7 days) and `TimeControls({ range, onRange, paused, onPaused })`: a small `Select` named `Time range`, then a secondary small `Button` `Pause` (icon `Pause`) or `Resume` (icon `Play`). Consumes `useLogs` (6.4).

- [ ] **Step 1: Write the failing tests**: the `Host logs` panel header holds `Time range` set to `Last 15 minutes` and a `Pause` button; the filter row has no Pause button; the LogQL line ends with `· over the last 15 minutes, 1000 lines at most per query`; status reads `/^\d+ newest lines? of the last 15 minutes shown, 400 at most/` then `following: new lines come in as Loki gets them`; after Pause, `/stopped, \d+ new lines? since/` and the button reads `Resume`; with `Last 24 hours` and lines going back less far than the window, the status says `back to <HH:MM:SS>`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement; the `LogViewer` `follow` follows `!paused`, and its own follow change sets `paused`.
- [ ] **Step 4:** Run, then `make check` and `make test-e2e-image`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(logs): ask for a time window and follow until paused`, open the Part 6 PR `feat(logs): ask Loki for a time window and follow until paused`.
