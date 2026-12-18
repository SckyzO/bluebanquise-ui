# Host page rework, PR 3a: the four system tiles, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Four tinted tiles, Supervision, Slurm, Power and Alerts, replace the State card on the host page's Overview. A silenced or pending alert becomes visible.

**Architecture:** A pure function `systemStates(input, when)` in `src/data/systemStates.ts` computes each system's state word, intent, reason and data time. A component `SystemTiles` draws them as a Cosmos `KpiGrid` of `KpiCard variant="tinted"`. PR 3b, by the other session, reuses the function for the verdict colour `worst`.

**Tech Stack:** React 19, TypeScript, Vitest + RTL, Playwright, Cosmos 0.14 (`KpiGrid`, `KpiCard`, `RelativeTime`). Containers only: `make …` and `./devctl …`.

**Spec:** `docs/superpowers/specs/2026-12-18-host-page-rework-design.md`, §3 (the tiles table) and §6 (gone from the Overview: `StateCard`).

## Global Constraints

- **The interface** promised to the session « Bluebanquise UI »:
  - `SystemId = 'supervision' | 'slurm' | 'power' | 'alerts'`;
  - `SystemIntent = 'success' | 'warning' | 'danger' | 'neutral'`;
  - `SystemState { intent; value: string; reason: string; detail: string | null; at: number | null }`;
  - `systemStates(input: HostInput, when: (t: number) => string): Record<SystemId, SystemState>`.
  - `when` formats a clock time, as `noFreshData` takes it. Tell that session about the second parameter.
- **The words of the spec's tiles table**, exactly as it gives them. Where it leaves a word to today's State card, use the State card's word.
- **Relative times** come from one pure formatter that lives in `src/data/`. `firingFor`'s rule (`N min`, `N h`, `N d`) moves there from `src/pages/host/attention.ts`, which re-imports it. The rule is never copied.
- **Silenced alerts.** `HostInput` has no silence author (`silencedBy` holds silence ids), so the reason is `Silenced: <name>`, not the spec's `Silenced by <who>: <name>`. Ruling: the author needs the snapshot's silences, out of this PR's scope. It costs one word on svc4's tile.
- **Inhibited alerts**, which the spec does not name, rank after silenced: `N inhibited`, `neutral`, `Inhibited: <name>`.
- **The look.** The tiles are `KpiCard variant="tinted"`, inside a `KpiGrid`.
  - The value shows the state's mark from the node map style (as `NodeStateBadge` draws it), then the word. Colour is never the only cue.
  - The data's age is a `RelativeTime` in `labelTrailing`. The mockup puts it at the end of the label row, but `KpiCard` has no slot there. Add a row to `docs/cosmos-ports.md`.
- **Where.** The tiles are the first block of `OverviewTab`, full width, above its two columns. `StateCard` leaves the right column, and `StateCard.tsx` is deleted, since only the Overview imports it. The old page `/hosts_oldpage` has its own `HostHeader`.
- **No `Federated state`** anywhere on the new host page.
- **Commits and PR** in English, Conventional Commits, with no mention of any tool. Each commit message goes through a file and `git commit -F`.

## Review Focus

1. **A pack with no fresh data.** The tile says `Unknown` with the `noFreshData` sentence, never a stale `OK` or `Drained`. Pinned in Task 1, case `stale-slurm`, and for Supervision, case `never-probed`.
2. **A node outside Slurm** (io01). The Slurm tile reads `None`, `Not a Slurm node`, `neutral`, never an error. Pinned in Task 1.
3. **Several alerts at once.** Firing wins over silenced, silenced over inhibited, inhibited over pending. The second line counts the others only when some fire. Pinned in Task 1, case `mixed alerts`.
4. **A host in maintenance whose error is hidden** (`hiddenError`). The Supervision tile keeps the fact that the State card showed: `detail` is `Error under maintenance`. Pinned in Task 1.
5. **The tile intents agree with the colour rule of PR 3b.** c330's Slurm tile is `warning`, while its Supervision and Power tiles are `danger`. Pinned in Task 1.

---

### Task 1: `systemStates`, the pure rules of the four tiles

**Files:**
- Create: `src/data/age.ts`, for `durationText(since: number, now: number): string`, moved from `firingFor`.
- Modify: `src/pages/host/attention.ts`. `firingFor` becomes a re-export of `durationText`, or its callers import `durationText`, whichever leaves less churn.
- Create: `src/data/systemStates.ts`, `src/data/systemStates.test.ts`.
- Modify: `src/pages/host/fixtures/hosts.ts`. Add the fixtures `svc4` (silenced NodeClockSkew), `c288` (pending NodeMemoryPressure) and `c330`, if it is missing.

**Interfaces:**
- Consumes, from `src/data/production.ts`: `HostInput` (with `now`), `isStale`, `dataAt`, `latchedAt`, `inMaintenance`, `noFreshData`, `slurmReasonParts`, `productionOf`, `SLURM_UP`.
  - The look tables `SLURM_LOOKS` and `POWER_LOOKS` live in `src/components/`. Import their words (`label`, `text`), or move the two tables to `src/data/`, if a data module importing `components/` breaks a lint rule.
- Produces: the Global Constraints' interface, plus `durationText`.

**The rules**, in the spec's table order. `ago(t)` is `${durationText(t, now)} ago`.

| Tile        | Case                                     | value                        | intent    | reason                                                                                                                    | detail                     | at                              |
| ----------- | ---------------------------------------- | ---------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------- | ------------------------------- |
| Supervision | stale (`isStale`)                        | `Unknown`                    | neutral   | `noFreshData('supervision', dataAt, when)`                                                                                | null                       | `dataAt(input, 'supervision')`  |
|             | maintenance                              | `Maintenance`                | warning   | `In maintenance since <when(since)> by <by>: <reason>`                                                                    | `Error under maintenance` if `hiddenError`, else null | same                            |
|             | error, a probe failing                   | `Error`                      | danger    | `<label> (<id>) failed <ago(latchedAt ?? lastProbe)>`, plus ` and N more` when N other checks fail                          | null                       | same                            |
|             | error, no probe failing (latched)        | `Error`                      | danger    | `Error latched <ago(latchedAt)>`                                                                                          | null                       | same                            |
|             | ok, never probed                         | `OK`                         | success   | `Never probed`                                                                                                            | null                       | same                            |
|             | ok                                       | `OK`                         | success   | `Every probe passed (<n> of <n>)`                                                                                         | null                       | same                            |
| Slurm       | stale                                    | `Unknown`                    | neutral   | `noFreshData('slurm', dataAt, when)`                                                                                      | null                       | `dataAt(input, 'slurm')`        |
|             | `host.slurm === null`                    | `None`                       | neutral   | `Not a Slurm node`                                                                                                        | null                       | same                            |
|             | drain                                    | `Drained`                    | warning   | `By <who> <ago(slurmReasonAt)>: <reason>`; with no `who`, `Drained <ago(slurmReasonAt)>: <reason>`          | null                       | same                            |
|             | down                                     | `Down`                       | danger    | `Down since <when(slurmReasonAt)>: <reason>`                                                                              | null                       | same                            |
|             | idle, mix or alloc, `productionOf` = out | `SLURM_LOOKS[s].label`       | warning   | `Ready for jobs: it still takes jobs`                                                                                     | null                       | same                            |
|             | idle, mix or alloc                       | `SLURM_LOOKS[s].label`       | success   | `SLURM_LOOKS[s].text`                                                                                                     | null                       | same                            |
| Power       | stale `operation`                        | `Unknown`                    | neutral   | `noFreshData('operation', dataAt, when)`                                                                                  | null                       | `dataAt(input, 'operation')`    |
|             | on / off / bmc / unknown                 | `On` / `Off` / `BMC error` / `Unknown` | success / neutral / danger / neutral | `POWER_LOOKS[p].text`                                                                                                     | null                       | same                            |
| Alerts      | some firing                              | `<N> firing`                 | danger if one is critical, warning if one is warning, neutral otherwise | `<name>, <severity>, for <durationText(since)>`, for the worst firing (`SEVERITY_RANK`) | `<P> pending · <S> silenced` | `sources.alertmanager.asOf \|\| null` |
|             | else some silenced                       | `<N> silenced`               | neutral   | `Silenced: <name>`, for the first one                                                                                                  | null                       | same                            |
|             | else some inhibited                      | `<N> inhibited`              | neutral   | `Inhibited: <name>`                                                                                                       | null                       | same                            |
|             | else some pending                        | `<N> pending`                | neutral   | `Pending: <name>`                                                                                                         | null                       | same                            |
|             | else                                     | `None firing`                | success   | `Nothing pending or silenced either`                                                                                      | null                       | same                            |

- [ ] **Step 1: Write the failing tests in `src/data/systemStates.test.ts`**

One `it` per line below. Each one calls `systemStates(hostFixture(…), when)` with `when = (t) => formatWhen(t, input.now, 'UTC')`, or with a fixed formatter. Use regexes where the fixture's ages vary.

- **`c017`**
  - `supervision`: `{ value: 'Error', intent: 'danger' }`, with reason matching `/^Kernel errors \(dmesg\) failed \d+ h ago$/`;
  - `slurm`: `{ value: 'Drained', intent: 'warning' }`, with reason matching `/^By supervision \d+ h ago: dmesg$/`;
  - `power`: `{ value: 'On', intent: 'success' }`;
  - `alerts`: `{ value: '1 firing', intent: 'danger', detail: '0 pending · 0 silenced' }`, with reason matching `/^BlueBanquiseHostError, critical, for \d+ h$/`.
- **`c330`**
  - `slurm`: `{ value: 'Idle', intent: 'warning', reason: 'Ready for jobs: it still takes jobs' }`;
  - `power`: `{ value: 'BMC error', intent: 'danger' }`;
  - `supervision.intent`: `danger`.
- **`c001`:** every tile `success`, and `alerts` is `{ value: 'None firing', reason: 'Nothing pending or silenced either', detail: null }`.
- **`svc4`:** `alerts` is `{ value: '1 silenced', intent: 'neutral', reason: 'Silenced: NodeClockSkew' }`.
- **`c288`:** `alerts` is `{ value: '1 pending', intent: 'neutral', reason: 'Pending: NodeMemoryPressure' }`.
- **`io01`:** `slurm` is `{ value: 'None', intent: 'neutral', reason: 'Not a Slurm node' }`.
- **`stale-slurm`:** `slurm` is `{ value: 'Unknown', intent: 'neutral' }`, with reason `noFreshData('slurm', dataAt(input, 'slurm'), when)`.
- **`never-probed`:** `supervision` reads `Never probed`, as `Unknown` or `OK`, whichever the fixture's pack state gives. Assert it against the fixture.
- **`c211`, in maintenance:** `supervision` is `{ value: 'Maintenance', intent: 'warning' }`, with reason starting `In maintenance since `. Then `withHost(…, { hiddenError: true })` gives `detail: 'Error under maintenance'`.
- **`mixed alerts`:** built by hand on `c001`, with one warning firing, one pending, two silenced and one inhibited. It gives `{ value: '1 firing', intent: 'warning', detail: '1 pending · 2 silenced' }`. Then the same without the firing one gives `'2 silenced'`.
- **`durationText`:** `0` gives `'0 min'`, `59 min` gives `'59 min'`, `3 h` gives `'3 h'`, and `49 h` gives `'2 d'` (`firingFor`'s rule, unchanged).

- [ ] **Step 2: Run, and check that they fail**

Run: `./devctl run pnpm exec vitest run src/data/systemStates.test.ts`
Expected: FAIL. The module `./systemStates` is not found, and then neither are the new fixtures.

- [ ] **Step 3: Implement**

1. Create `src/data/age.ts` with `durationText`, and point `attention.ts` at it.
2. Create `systemStates.ts` by the table above.
3. Add the fixtures.

Every string comes from the table. Read the system's time with `dataAt`, never `Date.now()`.

- [ ] **Step 4: Run them, then the host and data suites**

Run: `./devctl run pnpm exec vitest run src/data src/pages/host`
Expected: PASS.

- [ ] **Step 5: Commit.** The message is `feat(host): compute each system's state for the tiles`.

### Task 2: `SystemTiles` on the Overview, in place of the State card

**Files:**
- Create: `src/pages/host/SystemTiles.tsx`, `src/pages/host/SystemTiles.test.tsx`.
- Modify: `src/pages/host/OverviewTab.tsx`: tiles first and full width; `StateCard` out of the right column.
- Delete: `src/pages/host/StateCard.tsx`. Move the State-card tests of `src/pages/host/OverviewRight.test.tsx` that still hold to `SystemTiles.test.tsx`, and drop the rest: `Federated state`, the row layout.
- Modify: `tests/e2e/scenario.spec.ts:35`. It reads the `Federated state` group: read the Supervision tile's value instead.
- Modify: `docs/cosmos-ports.md`, with one row: the data's age at the end of a `KpiCard`'s label row.

**Interfaces:**
- Consumes: `systemStates`, `SystemId`, `SystemState` (Task 1).
- Produces: `SystemTiles({ input }: { input: HostInput })`.
  - It reads `now` and the time zone the way the State card did (`useSnapshot`, `useTimeZone`), and builds `when` with `formatWhen`.

**The component**
- A `section` named `Systems`, with an `h2` visually hidden, holding a `KpiGrid` of four `KpiCard`s in the order Supervision, Slurm, Power, Alerts.
- Each card has:
  - `label`: the system's name;
  - `icon`: `Shield`, `Cpu`, `Power` or `Bell` (lucide), as the State card used;
  - `variant="tinted"` and `intent`: the state's intent;
  - `labelTrailing`: `<RelativeTime value={at} now={now} />` when `at` is set;
  - `value`: the state's mark, then `value`;
  - `sub`: `reason`, and `detail` on its own line when it is set.
- The Alerts card has `href` set to `/alerts?q=<host>`. Check that the Alerts page reads `q` that way. If it filters by another parameter, use that one.
- The mark comes from the node map style:
  - Supervision uses layer `sup` with the pack state.
  - Slurm uses layer `slurm` with `host.slurm`, `none` or `unknown`.
  - Power uses layer `power` with `POWER_LOOKS[p].state`, or `unknown` when stale.
  - Alerts uses layer `alerts` with `error` for critical, `warning` for warning, and `none` otherwise.
  - These are the states the State card passed to `NodeStateBadge`. Reuse `lookOf` and `markIcon` from `NodeStateBadge.tsx`. Export them if they are private, and do not copy them.

- [ ] **Step 1: Write the failing tests in `SystemTiles.test.tsx`**
- **c017:** four cards in order, named `Supervision`, `Slurm`, `Power` and `Alerts`.
  - Supervision contains `Error` and `Kernel errors (dmesg) failed`.
  - Alerts is a link to `/alerts?q=c017` (or the parameter Step 3 found) and contains `1 firing`.
- **svc4:** Alerts contains `1 silenced` and `Silenced: NodeClockSkew`.
- **c288:** Alerts contains `1 pending`.
- **c330:** Slurm contains `Ready for jobs: it still takes jobs`.
- **No `Federated state`:** `queryByText('Federated state')` is null on c017's Overview.

In `Host.test.tsx` or the Overview test, the Overview renders the `Systems` section before the left column, and the right column no longer has a `State` region.

- [ ] **Step 2: Run, and check that they fail**

Run: `./devctl run pnpm exec vitest run src/pages/host/SystemTiles.test.tsx src/pages/host/OverviewRight.test.tsx src/pages/Host.test.tsx`
Expected: FAIL. `./SystemTiles` is not found.

- [ ] **Step 3: Implement**

Build `SystemTiles` and wire it into `OverviewTab`. Then delete `StateCard.tsx`, update the State card's tests and `scenario.spec.ts`, and add the `cosmos-ports.md` row.

- [ ] **Step 4: Run the checks**

Run: `make check`, then `flock /tmp/claude-1000/s/910800352597/scratchpad/bbui-e2e.lock make test-e2e`. If the e2e target has another name, `make help` shows it.
Expected: PASS. Under heavy machine load, a long simulator test can hit the 5 s timeout. Rerun once before treating it as a failure.

- [ ] **Step 5: The fidelity check**

1. Capture the Overview's tiles of c017, c330 and c004 at 2560 × 1440 and at 1920 × 1080, from the app built from this branch. Use a port other than 8080, which is the maintainer's demo.
2. Capture the mockup at the same widths, direction B: `/home/sckyzo/Dev/work/apps_repo/monitoring-stacks/bluebanquise-ui-batch/.superpowers/sdd/2026-12-16-host-page-rework/host-page-directions.html`.
3. Compare them side by side. Any gap that is not the `labelTrailing` position goes into a fix, or into the PR body with its reason.

- [ ] **Step 6: Commit.** The message is `feat(host): four system tiles in place of the State card`.

### Delivery

- [ ] Merge `origin/main` into the branch (a merge commit), then run `make check` again.
- [ ] Push. Open a PR titled `feat(host): the four system tiles`. Its body cites spec §3, the two rulings (silenced author, inhibited), and the fidelity captures.
- [ ] Wait for green CI and a clean review, then squash-merge.
- [ ] Tell « Bluebanquise UI » that `systemStates(input, when)` is on main, for 3b's `worst`.
