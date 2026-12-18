# Host page rework, PR 6: the Overview layout for 2K and FHD, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lay the host's Overview out by its own width (three columns from 1880 px of content, two from 768 px, one below), with the to-do card beside the tiles on a 2K screen and the section links after them, and clean its cards as spec §6 words them.

**Architecture:** Six tasks, on `feat/host-overview-layout`, branched from `feat/host-sub-pages` at ff1c0f6 (PR 5, not merged yet). The cards come first, so the layout's e2e and the fidelity check measure the final cards.
- **The Probes and Metrics cards** (Task 1), with the metric thresholds.
- **The Jobs, Logs and Identity cards** (Task 2).
- **The layout** (Task 3). One container query on the Overview's width. `Host.tsx` hands the links row to the Overview through the outlet, which places it after the tiles and the card.
- **The to-do card at every width** (Task 4): stacked on a phone, one line per step on a wide card.
- **Two leftovers and the docs** (Task 5): the Journal's label baseline, the header's empty row, the README and the spec's file list.
- **The threshold line** (Task 6, gated on the maintainer's yes to `recharts` as a direct dependency). Until then, a tile above its threshold says it with its sub-line and its amber tone.

**Tech Stack:** React 19, React Router 7, TypeScript, Tailwind 4 container queries (`@container/<name>`, `@min-[…]/<name>:`), Cosmos 0.14 (`KpiCard`, `SectionCard` collapsible, `DataTable density="compact"`, `LogViewer`, `DescriptionList compact`, `Sparkline`), Recharts 3.10.1 (`ReferenceLine`, Task 6 only), Vitest + RTL, Playwright. Containers only.

**Spec:** `docs/superpowers/specs/2026-12-18-host-page-rework-design.md`: §6, the Tests items at 390, 1440 and 2560 px, Fidelity for PR 6, and Delivery item 6. The items earlier PRs left to this one come from the batch worktree's `.superpowers/sdd/2026-12-16-host-page-rework/` (`decisions.md`, `ledger-pr4.md`, `ledger-pr5.md`, `final-review-pr5.md`) and PR #90's body.

## Global Constraints

- **Containers only:** `make …` and `./devctl run …`. Never pnpm or node on the host, never port 8080.
- **Heavy runs, one at a time, under the shared lock** `L=/tmp/claude-1000/s/910800352597/scratchpad/bbui-e2e.lock`:
  - `flock $L make check`, `flock $L make test-e2e`, `flock $L make test-e2e-image`, and any image build;
  - one e2e file: `flock $L sh -c 'DEV_PORT=0 docker compose run --rm playwright node_modules/.bin/playwright test tests/e2e/host-page.spec.ts; s=$?; docker compose --profile e2e down; exit $s'`;
  - one Vitest file runs free: `./devctl run pnpm exec vitest run <file>`. Never nest the lock.
- **Commits:** Conventional Commits in English; the message written to a file, then `git commit -F`; never amend, rebase, reset or stash; no trailer, no mention of any tool or assistant.
- **Tests and code:** a behaviour gets a test that fails first; no dead code. Layout is checked by each task's e2e geometry and by the controller's fidelity captures (Delivery); no jsdom test asserts a class name in place of a layout. UI copy is English, plain and short.
- **Owned elsewhere:**
  - `HostPageHeader.tsx` and its tests are 3b's (Bluebanquise UI). Task 5 changes one class of it, nothing else; the diff goes to that session before any push.
  - `src/components/actions/**` (Operations) and `server/**`: no change.
- **Shared files** (keep each change local; the second to merge integrates): `Host.tsx`, `Host.test.tsx`, `OverviewTab.tsx`, `OverviewRight.test.tsx`, `tests/e2e/host-page.spec.ts`, `README.md`, `docs/cosmos-ports.md`, and, for Task 6 only, `package.json` and `pnpm-lock.yaml`. Tasks 1 to 5 leave those two alone.
- **Cosmos 0.14:** only props in `node_modules/@sckyzo/cosmos-react/dist/index.d.ts` and `…/cosmos-charts/dist/index.d.ts`. A gap is a row in `docs/cosmos-ports.md`.
- **Unchanged:** `productionSteps`, `TAKE_OUT_STEPS`, `productionOf`, `toHandle` and the step rules; PR 4's one live `RunLine` per screen; PR 5's routes, redirects, links, titles and focus (a change of section scrolls `main` to the top, then focuses the row's current link without scrolling).
- **The Overview's widths** (§6), read on the Overview's own width through a container named `overview` (rem is 16 px: the text size setting rescales tokens, never rem):
  - narrow, under `48rem` (768 px); medium, `48rem` to under `117.5rem` (1880 px); wide, from `117.5rem`.
- **The links row's place** (settles PR 5's ruling). On the Overview it comes after the tiles and the to-do card, before the cards; on a sub-page, under the header, as PR 5 has it. Why:
  - §6 is the Overview's own section, and says it at each width: "Then the section links row", and on a phone "the tiles…, the to-do card, the section links…, then the cards";
  - both approved B mockups draw it there (`dir-B-c017.png` at 2560, `fid4-mock-B-c017-1920.png` at 1920). N6 draws only a sub-page;
  - §3's "under the header … then the content" is the rule for every page. On the Overview §3 also puts the tiles under the header, so it cannot settle their order; §6 does.
- **The Overview's DOM order**, which is its reading and tab order at every width: tiles, to-do card, links row, Probes, Metrics, Jobs, Logs, Journal, Identity.
  - Wide: Probes, Metrics, Jobs and Logs form a 2 × 2 block over columns 1 and 2. Each of its rows is as tall as its taller card, and both cards fill it. Journal and Identity stack in column 3.
  - That gives §6's columns (Probes then Jobs, Metrics then Logs, Journal then Identity) with no visual order that differs from the DOM's. The cost: Jobs and Logs start on one line, where the mockup lets each column run on its own.
- **No `KpiGrid`** for the system tiles or the metric tiles. A card needs 14 rem there, which puts the system tiles 2 × 2 under 60 rem (1280 px) and in one column on a phone, and the metric tiles 2 × 2 in the 2560 px middle column. §6 and the mockup want one row. Both become a plain container grid of `KpiCard`s (cosmos-ports row, Task 3).
- **The threshold line waits for the maintainer.** A new direct dependency is their call, and nothing else waits on it.
  - Tasks 1 to 5 draw no `ReferenceLine`, and change neither `package.json` nor `pnpm-lock.yaml`. A tile above its threshold says it with its sub-line, `warn above …`, and its amber tone (Task 1, whose tests pin that).
  - Task 6 starts only once the maintainer has said yes to `recharts` `3.10.1` as a direct dependency: exact, the version cosmos-charts pins, the way Cosmos documents to draw a threshold on a `Sparkline`. There must be one copy, since two copies do not share a chart's context.
  - If the answer is no, Task 6 is dropped and the fallback stays.
- **Out of scope:** the sub-pages' content; the mockup's RefreshButton; icons in the metric tiles; `RelativeTime`'s short forms; `Failed <when>` on the Probes card's failed row (the Supervision tile says it, and a fact is said once per screen); 3b's header beyond Task 5's class.

## Review Focus

1. **The focus when the links row moves.** On the Overview the row is inside the section, on a sub-page above it, so each change of section mounts a new row. From Logs, the row's Overview link, Back and Forward each leave the focus on the new row's current link, with `main` at the top. A dialog open when Back changes the section keeps the focus. Pinned in Task 3 (`Host.test.tsx`, route focus on).
2. **The longest tile word near a width step.** c211's Supervision tile reads `Maintenance`. With four tiles in a row from 768 px of content, one column on a phone and two from 30 rem, no tile may clip it or break it. Pinned in Task 3 (e2e at 390, 1100 and 1280 px on c211).
3. **A to-do card taller or shorter than the tiles at 2560 px.** c330's six steps make a tall card, c098's one step a short one; tiles and card still share their top and bottom. Pinned in Task 3 (e2e).
4. **A metric at its threshold.** Memory at 85.4 % shows `85 %`, and must not turn amber beside `warn above 85 %`. Pinned in Task 1 (`metrics.test.ts`).
5. **The Logs card's window.** A line exactly 24 h old, `warning` next to `warn`, `err` and `crit`, and a host with info lines only (`No error in the last 24 h`). Pinned in Task 2 (`cardLogs.test.ts`).

---

### Task 1: The Probes and Metrics cards (§6)

**Files:**
- Modify:
  - `src/pages/host/sections.ts`: `SECTION_ICONS`, moved from `SectionLinks.tsx`'s `ICONS`, which imports it (react-refresh allows no other export from a component file);
  - `src/pages/host/OverviewCard.tsx`: an `icon` before the title, passed by `ProbesSummary.tsx`, `MetricTiles.tsx`, `JobsCard.tsx`, `LatestLogs.tsx` and `JournalCard.tsx`;
  - `ProbesSummary.tsx`, `MetricTiles.tsx` and `metrics.ts`, below. No change to `package.json` or `pnpm-lock.yaml`.
- Tests: `src/pages/host/OverviewLeft.test.tsx` (Probes, MetricTiles), `src/pages/host/metrics.test.ts`, `tests/e2e/phone.spec.ts:191`.
- Create `src/pages/host/MetricTiles.test.tsx` for the fallback's tone: its two `vi.mock`s apply to the whole file, and would break the simulator-backed tests of `OverviewLeft.test.tsx`.
- `docs/cosmos-ports.md`:
  - the `Button variant="link"` row loses its Probes example, since the passed line is no longer a button; the row goes if nothing else is left in it.

**Interfaces:**
- Produces:
  - `SECTION_ICONS: Record<HostSection, LucideIcon>`: `LayoutGrid`, `Shield`, `ChartLine`, `Briefcase`, `History`, `FileText`, `Terminal`, `IdCard`, as the row has them;
  - `OverviewCard({ title, icon, meta, action, fill, children })`, with `icon: LucideIcon` required, drawn at 16 px in the secondary colour before the `h2`, `aria-hidden`;
  - in `metrics.ts`: `Metric.warnAbove?: number`, 85 on Memory used and 80 on Temperature, and `overThreshold(metric: Metric, value: number | undefined): boolean`. It is true when the value as the tile shows it, rounded to a whole unit, is above `warnAbove`.
- **Probes** (`ProbesSummary`, same props):
  - the badge reads `F of T failed` (danger) while a check fails. Otherwise it reads `P of T passed`: success when all passed, neutral while some never ran;
  - with a failure or a never-run check, the failed checks come first, one row each:
    - `Critical`, the label, the id in mono, and at the end `last run <RelativeTime of lastProbe>`;
    - under it, the whole output in a `pre`: mono, wrapping, on the code surface;
  - then the never-run rows, as today;
  - then one line, with no button: a check-circle icon and `N others pass: <labels>`, in the probes' order, joined by `, `;
  - all passed: a `ul` named `Checks`, each item a check mark and the label; two columns, three from a 36 rem card. The meta keeps today's `Last pass <ago>`;
  - never probed: unchanged. The link stays `All 9`.
- **Metrics** (`MetricTiles`, same props): one `KpiCard` per metric, in today's grid (two columns, four from a 36 rem card):
  - `label` is the title, `value` the newest sample or `—`;
  - `sub` is `warn above 85 %` or `warn above 80 °C` (`warn above ${format(warnAbove)}`). Load and Power have none, except today's empty words while the series has no point;
  - `chart` is today's `Sparkline`, with no threshold line (Task 6). On a query error, today's `ErrorState` takes its place;
  - `intent="warning"` when `overThreshold`, otherwise neutral: with the sub-line, this is how a tile says it is above its threshold until Task 6;
  - the meta stays `Prometheus, <range phrase>` with `HistoryNote`. The spec's `last 30 min` is the mockup's text at the default range.

- [ ] **Step 1: Write the failing tests**
  - `metrics.test.ts`, `overThreshold`:
    - Memory: 85 and 85.4 give false, 85.5 gives true;
    - Temperature: 80 gives false, 80.6 gives true;
    - Load and Power at 1e6 give false, and `undefined` gives false.
  - `OverviewLeft.test.tsx`, Probes:
    - c017: `1 of 9 failed`. The first item holds `Critical`, `Kernel errors`, `dmesg` and `last run`, and a `pre` with the failing check's whole output. The line reads `8 others pass: <the 8 labels>`. There is no `button` in the region, and `All 9` links to `/hosts/c017/probes`;
    - the never-run rows follow the failed ones (a port);
    - c001: `9 of 9 passed`, the list `Checks` with the 9 labels in order, and `Last pass`;
    - `Never probed` is unchanged, and the disclosure test goes.
  - MetricTiles: a port of the first test, plus `warn above 85 %` in the `Memory used` tile and `warn above 80 °C` in the `Temperature` tile, and no `warn above` in `Load (1 min)` or `Power (BMC)`.
  - `MetricTiles.test.tsx`, the fallback's tone:
    - `useRangeQuery` is mocked to answer Memory 90, Temperature 80, Load 1e6 and Power 500;
    - `KpiCard` is wrapped by a `vi.mock` of `@sckyzo/cosmos-react` that records its `intent`, the pattern of `ClaimLine.test.tsx`;
    - `Memory used` gets `warning`; `Temperature` (at its threshold), `Load (1 min)` and `Power (BMC)` get `neutral`.
  - `phone.spec.ts:191`: the badge matches `/^\d+ of \d+ (failed|passed)$/`.
- [ ] **Step 2: Run:** `./devctl run pnpm exec vitest run src/pages/host/metrics.test.ts src/pages/host/OverviewLeft.test.tsx src/pages/host/MetricTiles.test.tsx`. Expected: FAIL, since `overThreshold` and the new words are missing.
- [ ] **Step 3: Implement** the Interfaces.
- [ ] **Step 4: Run** the three files, then `flock $L make check`, then `flock $L make test-e2e`. Expected: PASS. Rerun a load timeout once.
- [ ] **Step 5: Commit** `feat(host): the Probes and Metrics cards of the Overview, with thresholds`. The body says the threshold line on the sparkline waits for Task 6.

### Task 2: The Jobs, Logs and Identity cards (§6)

**Files:**
- Create `src/pages/host/cardLogs.ts` and `cardLogs.test.ts`.
- Modify:
  - `JobsCard.tsx`;
  - `LatestLogs.tsx`: the card is titled `Logs`, and the file keeps its name;
  - `logHeight.ts`, `IdentityCard.tsx`;
  - `OverviewTab.tsx`: it passes `now` to `LatestLogs` and `detail.host.partitions` to `IdentityCard`.
- Tests:
  - `OverviewLeft.test.tsx` (Jobs, Logs), `logHeight.test.ts`, `OverviewRight.test.tsx` (Identity, the right column);
  - `src/pages/Host.test.tsx:541`: `Latest logs` becomes `Logs`;
  - `tests/e2e/cards.spec.ts:66-87`: the Director loop opens Identity.
- `docs/cosmos-ports.md`:
  - the `EmptyState` row's Jobs example takes the new words;
  - the `LogViewer` row: the Logs card now uses it, one line per record, and a long line scrolls inside it where the mockup cuts it with `…`;
  - the `DescriptionList` row: Identity uses `compact`, with each value at the end of its row over a divider, where the mockup has a label column;
  - a new row: `SectionCard`'s toggle sits at the end of the header, where the mockup draws a chevron before the title.

**Interfaces:**
- Consumes: Task 1's `OverviewCard` `icon` and `SECTION_ICONS`.
- **Jobs** (`JobsCard`, same props):
  - with jobs: the meta `running on <n>`, and a `DataTable` with `density="compact"`, `card={false}`, `aria-label="Jobs on <n>"` and no pagination footer, showing the three newest jobs (today's cap);
  - its columns: Job (`JobId`), Name, User, Partition, then two with `align: 'end'`:
    - Cores, the job's `cpus`, or `—` when it is null;
    - Runtime, `formatDuration(now − start)` from `src/pages/operations/age.ts` (`1 h 02`), or `—` with no start;
  - with none: one line, and no meta. A drained node reads `No job: <n> is drained, Slurm sends it none.`; the other cases keep today's words.
- `cardLogs(logs: LogLine[], now: number): LogLine[]` keeps the lines whose `toViewerLevel(level)` is `warn`, `error` or `fatal` and whose `ts >= now − JOURNAL_DAY_MS`. It returns the five newest, oldest first, as `LogViewer` takes them.
- **Logs**: `LatestLogs({ host, logs, now })`:
  - the title is `Logs`, the meta `warning and above, 24 h`, followed by `. Times in UTC.` in UTC, as today, and the link is `Logs`;
  - a `LogViewer` named `Warnings and errors of <host>`, with `order="newest-first"`, the columns time, level and source, `timeZone`, and `height={logHeight(n, 1)}`;
  - with no line, a check-circle icon and `No error in the last 24 h`.
- `logHeight(count: number, min = 4): string`: the floor becomes a parameter.
- **Identity**: `IdentityCard({ inventory, supervision, partitions }: { …; partitions: string[] })`.
  - It is a `SectionCard`: `as="h2"`, title `Identity`, `desc="groups, addresses, BMC, rack, drift"`, `icon={SECTION_ICONS.inventory}`, `size="sm"`, `collapsible`, `defaultOpen={false}`.
  - It holds a `DescriptionList compact`, in this order:
    - Groups: today's `ul` named `Groups`, mono, one per line;
    - Address, in mono;
    - InfiniBand, in mono, only with an `ibIp`;
    - BMC, in mono: `<n>-bmc, <bmcIp>`;
    - Rack;
    - Partitions, joined by `, `, only when the node has some, as with InfiniBand;
    - Drift: today's `Drift`, with its link to `/hosts/<n>/inventory`.
  - `SideCard` stays: the old page's `NotesCard` uses it.

- [ ] **Step 1: Write the failing tests**
  - Jobs:
    - on g042, the table `Jobs on g042` has the headers Job, Name, User, Partition, Cores and Runtime;
    - its first row reads `48107`, `train_llm`, `cnguyen`, its partition, its `cpus`, and `formatDuration(now − start)`;
    - it has three rows at most, and a job with no start and no `cpus` shows `—` in both cells;
    - the meta reads `running on g042`;
    - c017 reads `No job: c017 is drained, Slurm sends it none.`. The io01 and stale Slurm tests stay.
  - `cardLogs.test.ts`, with `now` fixed:
    - kept: a `warning`, a `warn`, an `err` and a `crit` line, and a line exactly 24 h old;
    - dropped: an `info` line, a line with no level, and a line 24 h and 1 ms old;
    - five at most: the newest, oldest first.
  - Logs card, on c017:
    - the heading is `Logs`, and the link `Logs` goes to `/hosts/c017/logs`;
    - the `log` is named `Warnings and errors of c017`;
    - with info lines only, the card reads `No error in the last 24 h`.
  - `logHeight.test.ts`: `logHeight(2, 1)` is `3.75rem`, and `logHeight(2)` stays `6.5rem`.
  - Identity, on c017:
    - the region `Identity` has its toggle at `aria-expanded="false"`, and no `term` until it is opened;
    - once opened, the terms are Groups, Address, InfiniBand, BMC, Rack, Partitions and Drift, and Partitions reads `partitions.join(', ')`;
    - `partitions={[]}` drops the row;
    - the other tests are ported, each opening the card first;
    - "the right column" keeps its `h2` names and loses its capitals clause.
  - `Host.test.tsx:541`: the region list reads `Logs`.
  - `cards.spec.ts`: on each step, the loop opens Identity while its toggle reads `aria-expanded="false"`, then looks for `Differs: `.
- [ ] **Step 2: Run:** `./devctl run pnpm exec vitest run src/pages/host/cardLogs.test.ts src/pages/host/logHeight.test.ts src/pages/host/OverviewLeft.test.tsx src/pages/host/OverviewRight.test.tsx src/pages/Host.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the Interfaces.
- [ ] **Step 4: Run** the files, then `flock $L make check` and `flock $L make test-e2e`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(host): the Jobs, Logs and Identity cards of the Overview`.

### Task 3: The Overview layout (§6)

**Files:**
- Modify:
  - `src/pages/host/OverviewTab.tsx`: the container, the three blocks and the widths;
  - `SectionPage.tsx`: `HostOutlet.links`, passed to `OverviewTab`;
  - `src/pages/Host.tsx`: where the row is placed, nothing else;
  - `SystemTiles.tsx`: no more `KpiGrid`, a `className`, a cell per tile, and the value's size;
  - `TodoCard.tsx`: `h-full` on its root and on its `SectionCard`, so that it fills a stretched cell.
- Tests: `src/pages/Host.test.tsx`, `tests/e2e/host-page.spec.ts`.
- `docs/cosmos-ports.md`: a row for `KpiGrid`'s fixed 14 rem per card (Global Constraints). The proposal is a `minCardWidth` prop.

**Interfaces:**
- Consumes: the cards of Tasks 1 and 2.
- `HostOutlet.links: ReactNode | undefined`: the links row, given on the Overview only.
- **`Host.tsx`** builds `const links = <SectionLinks ref={row} … />`.
  - On a sub-page it renders the row before `[data-host-section]`, as today.
  - On the Overview it hands the row to the outlet as `links`.
  - The focus effect is unchanged: `row` points at whichever row is mounted.
- **`OverviewTab({ input, logs, jobs, paused, onLogbook, todo, links })`**: a root `@container/overview`, holding three blocks.
  1. **The top**: `SystemTiles`, then `todo`. At the wide width with `todo`, three columns: the tiles in the first, `todo` over the other two. Both stretch to the row's height. Otherwise one column: the tiles, then the card at full width.
  2. **`links`**.
  3. **The cards**: one column. From `48rem`, two: `minmax(0,1.72fr) minmax(18rem,1fr)`. From `117.5rem`, three of equal width.
     - Block A holds Probes, Metrics, Jobs and Logs, in a column. At the wide width it spans two columns as a 2 × 2 grid, and its cards take `fill`.
     - Block B holds Journal, then Identity, in a column.
- **`SystemTiles({ input, className }: { input: HostInput; className?: string })`**:
  - `className` goes on the grid that replaces `KpiGrid`. The Overview passes two columns, four from `48rem`, and, with `todo`, two again from `117.5rem`, with rows that share the cell's height;
  - each tile's `role="group"` wrapper becomes its cell, `@container/tile`, with `min-w-0`, and the `KpiCard` fills it. The e2e's comment that calls the group `display: contents` is updated; its locator, the group's first child, still finds the card;
  - the value's size follows the tile's width: today's `text-3xl` where `Maintenance` fits, a smaller step below. The implementer picks the steps, and the c211 e2e decides. No word may break.

- [ ] **Step 1: Write the failing tests**
  - `Host.test.tsx`:
    - `/hosts/c017`: the region `Systems`, the region `Back to production`, the nav `Host sections` and the region `Probes`, in that DOM order, with the nav inside `[data-host-section="overview"]`;
    - `/hosts/c004`: `Systems`, then the nav, then `Probes`;
    - `/hosts/c017/logs`: the nav comes before `[data-host-section="logs"]`, outside it.
    - With the route focus on: from `/hosts/c017/logs` with `main.scrollTop = 300`, click the row's `Overview`. The focus is on the `Overview` link inside `[data-host-section="overview"]`, which has `aria-current="page"`, and `main.scrollTop` is 0. After Back, the row's `Logs` link, above the section, has the focus.
    - PR 5's focus tests stay as they are, and pass.
  - `host-page.spec.ts`, **at 2560 px**, a new describe at 2560 × 1440:
    - c017:
      - the region `Systems` and the card share their top and their bottom (±1 px), and the tiles end left of the card;
      - the card's width over the tiles' width is in [1.9, 2.1], and the four tiles form two rows of two;
      - the nav's top is at or below both bottoms;
      - three columns: Probes, Metrics and Journal start at increasing x, and their widths are within 2 px. Jobs starts at Probes' x, Logs at Metrics', and Identity at Journal's (±1 px). Jobs starts below Probes;
      - no element is wider than the screen;
    - c004: the four tiles share one top, the nav is below them, and the cards form the same three columns;
    - c330 and c098: the tiles and the card share their top and their bottom (Review Focus 3).
  - **At 1280 and 1440 px** (the existing loop):
    - the tiles are in one row at both widths: `new Set(tops).size` is 1;
    - c017's card is under the tiles, at their x and width (±1 px), and the nav is under the card;
    - the left column's width over the right one's is within 1.72 ± 0.06, and the right one stays at 288 px or more.
  - **At 1100 px**, a new describe: first check that the Overview's width is in [768, 1879]. Then, on c211, the four tiles share one top and none clips (Review Focus 2).
  - **At 390 px**:
    - on c330's Overview, the tiles are 2 × 2, the nav is under the card, and the page does not scroll sideways (the existing check);
    - on c211, no tile clips.
  - "Clips": a descendant of the tile whose `scrollWidth` passes its `clientWidth` by more than 1 px, as in the existing test.
- [ ] **Step 2: Run:** `./devctl run pnpm exec vitest run src/pages/Host.test.tsx`. Expected: FAIL, as the row comes before the tiles.
- [ ] **Step 3: Implement** the Interfaces. If `@min-[117.5rem]/overview:` does not compile in Tailwind 4.3, the 2560 px e2e shows it: report the form used.
- [ ] **Step 4: Run** the file, then `flock $L make check`, then the e2e file with the lock, then `flock $L make test-e2e`. Expected: PASS.
- [ ] **Step 5: Commit** `style(host): lay the Overview out by its width, the links after the tiles`. The body gives the links row's place and why.

### Task 4: The to-do card at every width

**Files:**
- Modify `src/pages/host/TodoCard.tsx`.
- Tests: `TodoCard.test.tsx`, `tests/e2e/host-page.spec.ts`.

**Interfaces:**
- Consumes: Task 3's `h-full` on the card.
- The card's root becomes `@container/todo`. Its rules read the card's own width.
  - **Under `40rem`** (a phone, PR 4's "below `sm`"):
    - a step's action goes under its text, in the text's column, at the start. The mark lines up with the title;
    - step 1's two buttons sit side by side there and wrap, no longer stacked;
    - in the done line, `optional` and `Start maintenance…` go under the facts, which take the whole text column.
  - **From `40rem`**: today's rows, with the action at the end.
  - **From `64rem`**: a step's sub-line follows its title on the same line, on its baseline, 0.5 rem after it. A sub-line that does not fit wraps under the title. The space between the two stays in the DOM.
- **The header's action**:
  - the blocked reason, or `RunLine` while a run goes, sits left of Run on one row, centred, and wraps under it on a narrow card;
  - in the DOM the reason comes first, then Run, and Run's `aria-describedby` still names the reason.

- [ ] **Step 1: Write the failing tests**
  - `TodoCard.test.tsx`, c017: the `p` reading `Write down what was done first (step 2).` comes before Run (`compareDocumentPosition`), and Run's `aria-describedby` is its id.
  - `host-page.spec.ts`:
    - 390 px, c330:
      - in each row of the list `Steps`, the first button's top is at or below the title's bottom − 1;
      - in the done line, `optional`'s top is at or below the facts' bottom − 1, and the facts are at least 70 % as wide as the `Steps` list;
      - the page does not scroll sideways;
    - 1920 px, c017:
      - in each row, the sub-line's vertical middle is inside the title's box;
      - the blocked reason ends left of Run, and their middles are within 4 px;
    - 1280 px, c017, a 59.5 rem card: each sub-line starts at or below its title's bottom − 1.
- [ ] **Step 2: Run:** `./devctl run pnpm exec vitest run src/pages/host/TodoCard.test.tsx`. Expected: FAIL, since Run comes before the reason.
- [ ] **Step 3: Implement** the Interfaces.
- [ ] **Step 4: Run** the file, then `flock $L make check` and the e2e with the lock. Expected: PASS, with R-22a's tests and the card's focus tests unchanged.
- [ ] **Step 5: Commit** `style(host): the to-do card at every width`.

### Task 5: The Journal's label, the header's empty row, and the docs

**Files:**
- Modify:
  - `src/pages/host/JournalLines.tsx`: each line's grid aligns its items on their first baseline, and the label and the time lose `pt-0.5`;
  - `src/pages/host/HostPageHeader.tsx` (3b's), one class: `@min-[56rem]:row-start-5` on the `next` wrapper (line 229). It takes the row the menus leave at that width, which closes the 20 px gap under the meta;
  - `docs/superpowers/specs/2026-12-18-host-page-rework-design.md`, "Files" and §5;
  - `README.md:19` and `:22`.
- Test: `tests/e2e/host-page.spec.ts`.

**Interfaces:** none new.

- [ ] **Step 1: Write the failing test.** At 1920 px on `/hosts/c017`, in the Journal card's first line, the source label's baseline is within 1 px of the text's. To measure a baseline, append a zero-size `inline-block` to each element and read its top. Do the same on `/hosts/c017/journal`.
- [ ] **Step 2: Run** the e2e file with the lock. Expected: FAIL, as the label sits higher.
- [ ] **Step 3: Implement** both changes. The header's class has no automated test. Its row shows only while a take-out run has a view and the host is still in production, which lasts until Supervision's next read, and an e2e cannot hold that state. The reviewer checks the class against the grid's rows.
- [ ] **Step 4: Run** `flock $L make check` and the e2e file with the lock. Expected: PASS, with 3b's header tests untouched and green.
- [ ] **Step 5: Commit**, twice:
  - `JournalLines.tsx` and the e2e: `fix(host): set the Journal's source label on its line's baseline`;
  - `HostPageHeader.tsx`: `fix(host): no empty row above the run's line in the Overview header`.
- [ ] **Step 6: The docs.**
  - The spec's "Files":
    - "Removed" loses `NotesCard.tsx`, and gains a line: `Kept for /hosts_oldpage/<n>, which imports them: NotesCard.tsx and HostEvents.tsx. The new page imports neither.`;
    - "New" swaps `HostLayout.tsx` for `src/app/hostRoute.tsx` and `SectionPage.tsx`: `Host.tsx` stays the layout route (PR 5);
    - §5's "What goes away" reads `NotesCard, from the new page`.
  - `README.md:19`: the Overview holds the system tiles, the to-do card out of production (beside the tiles on a wide page), the section links, then the cards. That is three columns from 1880 px of content (probes and jobs, metrics and logs, the Journal and identity), two below, one on a phone. `README.md:22`: "full width right under the system tiles" becomes "under the system tiles, or beside them on a 2K screen".
  - Run `./devctl run pnpm exec prettier --check README.md docs/superpowers/specs/2026-12-18-host-page-rework-design.md`.
  - Commit `docs(host): the Overview layout in the README, and the spec's file list`.

### Task 6: The threshold line (gated)

**Gate.** Start only once the maintainer has said yes to `recharts` `3.10.1` as a direct dependency. Until then, stop here and report. If the answer is no, this task is dropped, and Task 1's fallback stays. If PR 6 is already open or merged when the answer comes, this task is its own small PR from main: `feat(host): the threshold line on the metric tiles`.

**Files:**
- Modify:
  - `package.json` and `pnpm-lock.yaml`: `recharts`;
  - `src/pages/host/MetricTiles.tsx`: the line.
- Test: `tests/e2e/host-page.spec.ts`. jsdom draws no Recharts chart, so the test is an e2e.
- `docs/cosmos-ports.md`, "Not gaps": `Sparkline` takes Recharts children, and the metric tiles draw their threshold with `ReferenceLine` (recharts 3.10.1, the version cosmos-charts pins).

**Interfaces:**
- Consumes: Task 1's `Metric.warnAbove`.
- In each tile whose metric has a `warnAbove`, the `Sparkline` gets a `ReferenceLine` child at `y={warnAbove}`: dashed, with `stroke="var(--color-status-warn)"` and `ifOverflow="extendDomain"`, so the line still shows over a 38 °C series.
- The sub-line and the amber tone stay as Task 1 made them.

- [ ] **Step 1: Install.**
  - Run `./devctl run pnpm add --save-exact recharts@3.10.1`.
  - Then `./devctl run sh -c "ls node_modules/.pnpm | grep -c '^recharts@'"` must print `1`. If it prints `2`, stop and report.
- [ ] **Step 2: Write the failing test.** At 1920 px on `/hosts/c017`, the `Memory used` and `Temperature` tiles each hold one `.recharts-reference-line`, and `Load (1 min)` and `Power (BMC)` hold none.
- [ ] **Step 3: Run** the e2e file with the lock. Expected: FAIL, since no tile has a line yet.
- [ ] **Step 4: Implement** the Interfaces, then run `flock $L make check` and the e2e file with the lock. Expected: PASS, with Task 1's tests unchanged.
- [ ] **Step 5: Commit** `feat(host): draw the metric thresholds on their sparklines`. The body names recharts 3.10.1, the version cosmos-charts pins, and says this is the way Cosmos documents.

### Delivery

- [ ] **The fidelity check, by the controller.** Capture `/hosts/c017`, `/hosts/c004` and `/hosts/c330` at 2560 × 1440 and at 1920 × 1080, in the mockup's dark theme. Compare each whole page:
  - with `dir-B-c017.png`, `dir-B-c004.png` and `fid-4/fid4-mock-B-c017-1920.png`;
  - for c330's tiles and steps, with `dir-A-c330.png`, since B has no c330;
  - and c330 at 390 px with `fid-4/fid4-card-c330-390.png`, the before.
  - A gap a task owns goes back to that task. The rest goes in the PR body: Jobs and Logs starting on one line, `KpiCard`'s padding and uppercase labels, the toggle at the end of Identity's header, the log lines without `…`, and, until Task 6, no threshold line on the sparklines.
- [ ] **Before any push:** send the `HostPageHeader.tsx` diff to Bluebanquise UI. Ask the maintainer about `recharts` for Task 6, and do not wait for the answer.
- [ ] **Merge main** with a merge commit once PR 5 is on main, then `flock $L make check` and `flock $L make test-e2e`.
- [ ] **Open the PR** `style(host): the Overview layout for 2K and FHD`, with Tasks 1 to 5.
  - Task 6 joins it only if the maintainer's yes came first and Task 6 is done. Otherwise Task 6 follows as its own small PR, and the PR body says the threshold line is pending.
  - Tell the Tech Lead three things: the links row's place on the Overview, `HostOutlet.links`, and whether `recharts` is in or pending.
- [ ] **Merge** with green CI, a clean review and the maintainer's go-ahead: squash-merge, then send the Tech Lead the new main SHA.
