# Host page adjustments: one header, a top that stays, real charts. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the host page the header every other page has, keep its header, tiles and section links in place on every section, and draw the Metrics section as four full charts.

**Architecture:** Two pull requests, one after the other.
- **`feat/host-fixed-top`** (Tasks 1 to 4):
  - `HostPageHeader` becomes Cosmos's `PageHeader` (Task 1).
  - `Host.tsx` renders the tiles and the links row on every section, and the Overview starts with the to-do card (Task 2).
  - Then the e2e (Task 3) and the docs (Task 4).
- **`feat/host-metrics-charts`** (Tasks 5 to 7), from main once the first is merged:
  - three functions in `metrics.ts` (Task 5);
  - the Metrics section on `LineAreaChart` (Task 6);
  - its e2e and docs (Task 7).

**Tech Stack:** React 19, React Router 7, TypeScript, Tailwind 4 container queries, Cosmos 0.16.0 (`PageHeader`, `Badge`, `LineAreaChart` with `referenceLines` and `referenceBands`), Vitest + RTL, Playwright. Containers only.

**Spec:** `docs/superpowers/specs/2026-12-18-host-page-adjustments-design.md`. It amends `2026-12-18-host-page-rework-design.md` (§3, §6), whose other sections still hold. Mockup: `host-page-adjustments.html` in the batch worktree's `.superpowers/sdd/2026-12-18-host-page-adjustments/`, variants A.

## Global Constraints

- **Containers only:** `make …` and `./devctl run …`. Never pnpm or node on the host, never port 8080.
- **Heavy runs:**
  - Run them one at a time, under `L=/tmp/claude-1000/s/910800352597/scratchpad/bbui-e2e.lock`: `flock $L make check`, `flock $L make test-e2e`, `flock $L make test-e2e-image`.
  - One e2e file: `flock $L sh -c 'DEV_PORT=0 docker compose run --rm playwright node_modules/.bin/playwright test tests/e2e/<file>; s=$?; docker compose --profile e2e down; exit $s'`.
  - One Vitest file: `./devctl run pnpm exec vitest run <file>`, no lock. Never nest the lock.
- **Commits:**
  - Conventional Commits in English. Write the message to a file, then `git commit -F`.
  - Never amend, rebase, reset or stash.
  - No trailer, and no mention of any tool or assistant.
- **Tests:**
  - A behaviour gets a test that fails first.
  - No dead code.
  - Layout is checked by e2e geometry. No jsdom test asserts a class name in place of a layout. The one exception is the verdict badge's intent: Cosmos's `Badge` forwards no `data-*` (`docs/cosmos-ports.md`), so its tests read its tone classes, as `HostPageHeader.compact.test.tsx` did.
- **Owned elsewhere:**
  - `HostPageHeader.tsx` and its tests belong to the Bluebanquise UI session. Before the first push of `feat/host-fixed-top`, send it a short, readable diff of that file.
  - `src/components/actions/**` and `server/**` do not change.
- **Cosmos 0.16.0 as it is:** only props in `node_modules/@sckyzo/cosmos-react/dist/index.d.ts` and `…/cosmos-charts/dist/index.d.ts`. No Cosmos change.
- **Unchanged:**
  - routes, redirects, titles;
  - `SectionLinks`, `SystemTiles`, `NextLine`, `TodoCard` and `ClaimLine` inside;
  - focus and scroll on a change of section (rework spec §9);
  - one live `RunLine` per screen;
  - the Overview's card columns (rework §6, on the `overview` container).
- **Strings** are the spec's, word for word.

## Review Focus

1. **A run that starts on the Overview of a host in production** (Take out of production). The Next line appears under the links row and above the cards, and the row does not move. When the host goes out, the Next line leaves and the to-do card takes its place. Pinned in Task 2 (`Host.test.tsx`, c001).
2. **The header's height across sections for one host.** The same content means the same height, so the links row's top must match within 1 px on Overview, Probes and Metrics. This holds for c004, and for c017 with a claim. Pinned in Task 3 (e2e at 2560 and 1920 px).
3. **A temperature above the band's top.** A point at 95 °C makes the band reach 95, and the axis holds it. Pinned in Task 5 (`warnBand`).
4. **A paused Metrics section.** The value is followed by the frozen time, never `now`. Pinned in Task 6 (the existing test, kept).
5. **The tab order with `Open in` in the meta row:** claim, Open in, time range, Pause, Probe now, Power, Actions, the Alerts tile, the row's links, then the Next line. Pinned in Task 2 (`Host.test.tsx` l.500).

---

### Task 1: The header is Cosmos's PageHeader (spec §1)

**Files:**
- Modify: `src/pages/host/HostPageHeader.tsx`
- Modify: `src/pages/host/HostPageHeader.test.tsx`
- Delete: `src/pages/host/HostPageHeader.compact.test.tsx`
- Modify: `src/pages/Host.tsx` (call site; the Next line goes under the links row)
- Modify: `src/pages/Host.test.tsx`

**Interfaces:**
- Produces: `HostPageHeader({ input, verdict, paused, onPaused, onOpen, onAction, running })`. The `section` and `next` props are gone.
- `Host.tsx` keeps a `nextLine` element and renders it right after the links row (Task 2 places it for good).

- [ ] **Step 1: Write the failing tests** in `HostPageHeader.test.tsx`. Port what the compact test still holds, then delete that file.
  - `is one PageHeader on every section: one h1, no breadcrumb, no verdict tile`:
    - one `heading` level 1, named `c017`;
    - `queryByRole('navigation')` is null inside the header;
    - `queryByTestId('verdict-tile')` is null.
  - `says the inventory under the name, then the verdict badge, why, the claim and Open in`:
    - the text `fn_compute · os_rocky9 · rack r01 · 10.10.4.17`;
    - a badge `Out of production: 2 to fix` holding `svg.lucide-triangle-alert`, with the amber tone classes the compact test read (`bg-amber-100`, `text-amber-700`);
    - the why `Kernel errors (dmesg) failed 3 h ago; drained by supervision`;
    - `mlefevre` in the claim line;
    - four buttons `Open in Grafana`, `Open in Loki`, `Open in Prometheus` and `Open in Alertmanager`.
  - `the badge's icon follows the verdict`: `lucide-circle-check` (in production), `lucide-circle-question-mark` (unknown), `lucide-triangle-alert` (out), `lucide-octagon-alert` (out, danger). This ports l.268's checks from the tile to the badge.
  - Update the tests the inventory names:
    - l.206: drop the breadcrumb check;
    - l.231, l.246, l.351: read the badge's tone in place of `data-intent` on a `p`;
    - remove l.184-201 (`nextWrapper` and the `next` describe), l.268's tile checks and l.297 (divider).
  - In `Host.test.tsx`:
    - l.200-206: read the badge's tone for danger and warning, not `verdict-tile`;
    - l.401: rewrite. The header holds the h1 and not the Next line. The links row comes before the Next line, which comes before the section.

- [ ] **Step 2: Run them and watch them fail.**
  - Run: `./devctl run pnpm exec vitest run src/pages/host/HostPageHeader.test.tsx src/pages/Host.test.tsx`
  - Expected: FAIL. A breadcrumb nav is found, there is no badge on the Overview, and the Next line sits in the header.

- [ ] **Step 3: Implement.**
  - `HostPageHeader` returns `<PageHeader as="h1" title={host.name} description=… meta=… actions=… />`:
    - `description`: `${group} · ${os} · rack ${rack} · ${ip}`;
    - `meta`: `Badge intent={verdict.intent} size="lg" icon={VERDICT_ICONS[…]}`, then `verdict.why`, then the claim line, then the Open in group with an inline-start auto margin;
    - `actions`: the time range controls, then `NodeMenus`.
  - Drop `INTENT_TEXT`, `INTENT_TILE`, the `Breadcrumb` and `Server` imports, `sectionHref` and `SECTION_LABELS` if nothing else uses them in the file, and the compact branch.
  - `Host.tsx` stops passing `section` and `next`. It renders the Next line, under today's rule, right after the links row on a sub-page and before the outlet on the Overview.

- [ ] **Step 4: Run them and watch them pass.** Same command. Expected: PASS.

- [ ] **Step 5: Commit** `feat(host): use the page header every other page has`.

### Task 2: The tiles and the links row on every section (spec §2)

**Files:**
- Modify: `src/pages/Host.tsx`, `src/pages/host/OverviewTab.tsx`, `src/pages/host/SectionPage.tsx`
- Test: `src/pages/Host.test.tsx`

**Interfaces:**
- Consumes: Task 1's `HostPageHeader` and `nextLine`.
- Produces:
  - `HostOutlet` loses `links`;
  - `OverviewTab` loses `links` and renders no `SystemTiles`;
  - `Host.tsx` renders the header, `SystemTiles`, `SectionLinks`, the Next line when shown, then the section.

- [ ] **Step 1: Write the failing tests** in `Host.test.tsx`.
  - `every section has the four tiles and the links row, in that order, before the section`. For overview, probes, metrics and logs on c017: region `Systems`, then the `Host sections` nav, then `[data-host-section]`, in DOM order. Neither the tiles nor the row is inside the section.
  - `out of production, the to-do card is the first block of the Overview, under the links row`: on c017, `follows(nav, card)`, and the card is the section's first region.
  - Update the tests the inventory names:
    - l.256/276: `Systems` is present on every sub-page;
    - l.500: the tab order of Review Focus 5;
    - l.539: `Systems` before the row before the section; the section's regions start at `Back to production`;
    - l.699: the row before the card;
    - l.709/716: the row outside the section on the Overview too;
    - l.724: query the page's nav, not the section's;
    - l.1010: on c001 during a run, the row, then the Next line, then the cards.

- [ ] **Step 2: Run and watch them fail.**
  - Run: `./devctl run pnpm exec vitest run src/pages/Host.test.tsx`
  - Expected: FAIL. There is no `Systems` on a sub-page, and the row sits inside the Overview.

- [ ] **Step 3: Implement.**
  - `Host.tsx` wraps the tiles in a container of its own. The columns are `grid-cols-1`, then 2 from `30rem`, then 4 from `48rem`, all on that container.
  - `OverviewTab` renders `todo`, then its cards grid.
  - Remove the `117.5rem` tiles-and-card grid and the `links` prop.

- [ ] **Step 4: Run and watch them pass.** Same file, then every host test: `./devctl run pnpm exec vitest run src/pages/host src/pages/Host.test.tsx src/app/App.test.tsx`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(host): keep the tiles and the section links on every section`.

### Task 3: The e2e (spec Tests)

**Files:**
- Modify: `tests/e2e/host-page.spec.ts`
- Check, and modify if they fail: `tests/e2e/layout.spec.ts`, `phone.spec.ts`, `cards.spec.ts`

- [ ] **Step 1: Write the new tests, and update the ones the inventory names, in `host-page.spec.ts`.**
  - New, `the top stays put across sections`. On c004 and c017, at 2560 and 1920 px, the `Host sections` nav's top on `/hosts/<n>`, `/probes` and `/metrics` is the same within 1 px, and the `Systems` region is visible on each.
  - New, `the host's h1 sits and reads like the Hosts page's`. At 1920 px, the h1 of `/hosts`, `/hosts/c004` and `/hosts/c004/probes` have the same x, y, font size and weight.
  - Update:
    - l.176: drop the divider check;
    - l.226: the card under the row;
    - l.250 `expectColumns`: re-derive it for `PageHeader`. The description sits under the name, at the name's x. The meta row sits under the description. `Open in` sits at the end of the meta row;
    - l.299 and l.348: the header's rows as above;
    - l.392: the full header on a sub-page, the Next line under the row, and `Open in Grafana` visible;
    - l.505: tiles, row, card, then columns;
    - l.623: one row of four tiles, the row, then a full-width card, then three columns;
    - l.709: replace it with c330 and c098, each with its card under the row at full width;
    - l.778's comment;
    - drop `tilesBottom` if nothing uses it.

- [ ] **Step 2: Run it** under the lock (one e2e file). Expected: PASS. Fix what fails against the spec, never against the old layout.

- [ ] **Step 3: Run `layout`, `phone` and `cards`** under the lock. For each assertion that fails because the spec moved the row or the card, update it to the spec, and keep its name and line in the ledger for the PR body.

- [ ] **Step 4: Commit** `test(host): the top stays put on every section`.

### Task 4: The docs

**Files:** `README.md`, `docs/cosmos-ports.md`

- [ ] **Step 1: Update `README.md`'s Host page paragraph** (line 19, and line 22's "under the system tiles, or beside them on a 2K screen"):
  - The header is the same on every section: the name, the inventory line, the verdict badge, why, the claim and Open in.
  - The tiles and the row of section links follow on every section.
  - Out of production, the to-do card opens the Overview under the row, and the next step opens every other section.
- [ ] **Step 2: Remove the `PageHeader` rows** from `docs/cosmos-ports.md`: "no slot after the title" (l.62) and "the compact header of a host's sub-page" (l.63). The page now uses it as it is. Keep l.112 (`Badge` forwards no `data-*`): it still holds.
- [ ] **Step 3: Check Prettier** (`./devctl run pnpm exec prettier --check README.md docs/cosmos-ports.md`), then commit `docs(host): the header and the top of the host page`.

**Delivery of `feat/host-fixed-top`:**
- Fidelity captures against the mockup's A at 2560 and 1920 px, on c004 and c017, on Overview and Probes.
- `flock $L make check`, `flock $L make test-e2e`, `flock $L make test-e2e-image`.
- A final review of the branch.
- Before the push: the diff of `HostPageHeader.tsx` to the Bluebanquise UI session.
- The PR body lists every changed assertion of `layout`, `phone` and `cards`, as the spec's choice A.
- Merge once CI is green and the review is clean. Then rebuild the demo and give the Tech Lead the SHA.

---

### Task 5: Statistics, axis floor and warning band (spec §3)

**Files:** `src/pages/host/metrics.ts`, `src/pages/host/metrics.test.ts`

**Interfaces:**
- Produces:
  - `Metric` gains `axisStep?: number` (Temperature 10, Power 50) and `warnTop?: number` (Temperature 90; Memory uses its `max`).
  - `rangeStats(values: number[]): { min: number; avg: number; max: number } | null`
  - `axisFloor(metric: Metric, values: number[]): number`
  - `warnBand(metric: Metric, values: number[]): { from: number; to: number } | null`

- [ ] **Step 1: Write the failing tests.**
  - `rangeStats([1, 2, 6])` is `{ min: 1, avg: 3, max: 6 }`; `rangeStats([])` is `null`.
  - `axisFloor`:
    - Temperature `[54, 60]` gives `40`; Power `[782, 900]` gives `700`;
    - Load `[117]` and Memory `[88]` give `0`;
    - Temperature `[]` gives `0`;
    - Temperature `[5]` gives `0`, never below 0.
  - `warnBand`:
    - Memory `[88]` gives `{ from: 85, to: 100 }`;
    - Temperature `[60]` gives `{ from: 80, to: 90 }`, and `[60, 95]` gives `{ from: 80, to: 95 }`;
    - Load and Power give `null`.
- [ ] **Step 2: Run and watch them fail.** Run: `./devctl run pnpm exec vitest run src/pages/host/metrics.test.ts`. Expected: FAIL, the functions do not exist.
- [ ] **Step 3: Implement.**
  - `axisFloor` is `metric.min`, else, with `axisStep` and points, `max(0, floor(lowest / step) × step − step)`, else 0.
  - `warnBand` is null without `warnAbove`, else from `warnAbove` to the larger of `max ?? warnTop` and the highest point.
- [ ] **Step 4: Run and watch them pass.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(host): range statistics, axis floor and warning band of a metric`.

### Task 6: The Metrics section on LineAreaChart (spec §3)

**Files:** `src/pages/host/Metrics.tsx`, `src/pages/host/Metrics.test.tsx`

**Interfaces:**
- Consumes: Task 5's functions.
- Produces nothing new outside the file. `SparkAxis` leaves this file and stays in `Kpis.tsx`.

- [ ] **Step 1: Write the failing tests.**
  - Mock `LineAreaChart` from `@sckyzo/cosmos-charts`, recording its props by `ariaLabel`, as `MetricTiles.test.tsx` mocks `Sparkline`.
  - `draws a dashed warning line and band on Memory and Temperature, none on Load and Power`:
    - Memory: `referenceLines` `[{ value: 85, label: 'warn above 85 %', intent: 'warning', dashed: true }]` and a band from 85, `intent: 'warning'`;
    - Temperature: the same at 80 (`warn above 80 °C`);
    - Load and Power: none.
  - `sets each axis: Memory 0 to 100, the others from their floor`: `min` is `axisFloor(metric, data)`, and `max` is 100 for Memory, undefined for the others.
  - `writes min, avg and max of the chart's points under the title`: the text is `min ${f(min)} · avg ${f(avg)} · max ${f(max)}`, from `rangeStats` of the recorded `data`.
  - `the value is amber above the threshold`: the value carries `data-intent="warning"` when `overThreshold`, none otherwise.
  - `no statistics line with an error`: with a failing `queryRange`, no `min ` text.
  - Keep and adapt the five existing tests:
    - the value's selector follows the new markup;
    - `names the end of a paused chart rather than "now"` stays as it is.
- [ ] **Step 2: Run and watch them fail.** Run: `./devctl run pnpm exec vitest run src/pages/host/Metrics.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the card of spec §3.
  - The grid is one column, then two from `56rem` of a container on the section.
  - `categories` come from `formatAxis(p.t, rangeMs, timeZone)`. `xTitle` is `Time (UTC)` in UTC. The chart is 240 px high, with `variant="area"`.
  - After the value comes `now`, or, paused, `formatAxis(chart.end, 86_400_000, timeZone)` followed by `zoneSuffix(timeZone)`.
  - The card's surface follows the Overview's metric tiles.
- [ ] **Step 4: Run and watch them pass**, with `MetricTiles.test.tsx` and `metrics.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(host): full charts on the Metrics section`.

### Task 7: Metrics e2e and docs

**Files:** `tests/e2e/host-page.spec.ts`, and `README.md` if it describes the Metrics section.

- [ ] **Step 1: Write a new test**, `c004's Metrics section draws four charts with axes, and its thresholds`:
  - on `/hosts/c004/metrics`, the four charts by their names (`<title>, last 30 minutes`), each with a `.recharts-yAxis` and a `.recharts-xAxis`;
  - Memory and Temperature each have one `.recharts-reference-line` and one `.recharts-reference-area`; Load and Power have none;
  - the line `min … · avg … · max …` under each title.
- [ ] **Step 2: Run** it, then `layout.spec.ts` (l.312 opens the Metrics section), under the lock. Expected: PASS.
- [ ] **Step 3: Update `README.md`** only if a sentence describes how the Metrics section draws its series. Line 175 is about the value and the range, and still holds. Commit `test(host): the Metrics section's charts`, with `docs` if the README changed.

**Delivery of `feat/host-metrics-charts`:** the same as the first PR (fidelity at 2560 and 1920 px on c004 and c017's Metrics, the three runs, a final review, the merge, the demo and the Tech Lead's line). No other session owns these files.
