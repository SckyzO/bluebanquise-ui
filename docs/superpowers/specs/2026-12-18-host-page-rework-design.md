# The host page, reworked

Status: approved by the maintainer (2026-12-18)

The target is direction B of `host-page-directions.html` and navigation N6 of `host-page-navigation.html`. Both are in `.superpowers/sdd/2026-12-16-host-page-rework/` of the batch worktree (local, git-ignored). That folder also holds the review that led here (`host-page-review.html`, with 15 node captures in `states/`), and the maintainer's answers (`decisions.md`). The mockups fix the structure and the look at 2560 × 1440, the maintainer's screen, and at 1920 × 1080. This spec fixes the content and the behaviour. Every string a test asserts on is written here, so the page can be planned without the mockups. The page uses Cosmos components, and builds the look itself where Cosmos cannot give it, with a row in `docs/cosmos-ports.md`.

This spec supersedes these sections of `2026-12-15-host-page-v2-design.md`:
- §1, the routes;
- §3, the header;
- §4, Needs attention;
- §5, the tabs;
- §6, the Overview tab;
- the layout parts of §7, Back to production, and §8, the other tabs;
- §12, narrow screens;
- §13, keyboard and focus.

The rules of §7 (the steps, the run, Take out) and §9 to §11 (the store, roles) still hold. In the Operations spec, lines 148 and 159, a journal row opened the node's Events tab: it now opens its Journal (§5).

"(maintainer)" marks the maintainer's decisions and "(my call)" marks mine.

## Why

The maintainer reviewed the page as #74 and #75 left it, on 15 nodes in every state. Four things bother them (maintainer):

1. **The state cannot be read in a second.** It is an 11 px pill. A healthy node and a broken node have the same layout.
2. **The same facts are repeated.** The band, Back to production, the State card and the Timeline each say "drained by supervision".
3. **Space is empty or badly arranged.** On a 2K screen, the right column is a strip of small cards and the left one ends early.
4. **Some content is of little use.** "Federated state" confuses people (c098). A silenced alert (svc4) and a pending one (c288) show "None firing". c330 has its BMC in error yet is Idle and still takes jobs, and nothing says so.

The page serves two uses, depending on the node's state (maintainer): repairing a node that is out of production, and checking a node in production. So the page adapts to the state.

## Goals

1. **The verdict beside the name**, large and coloured: "In production", "Out of production: N to fix" or "State unknown", with one line that explains it (maintainer, direction B).
2. **Four system tiles**, tinted by state: Supervision, Slurm, Power and Alerts. They replace the State card. A silenced or pending alert is visible (maintainer, direction B).
3. **One to-do card**, out of production only. It merges the Needs attention band and the Back to production card (maintainer, direction B).
4. **One Journal** that merges notes, the logbook and events. It replaces the Events tab, the Notes card and the Timeline (maintainer).
5. **Sections as sub-pages**: `/hosts/<n>/<section>` with a breadcrumb, replacing the tabs (maintainer, N6).
6. **The verdict colour out of production is a site setting**: by risk (the default), always amber, or the worst system. The admin sets it in Settings, Configuration (maintainer).
7. **Step 1 of Back to production** counts only a note or logbook entry from the last 7 days when no start time is known (maintainer).
8. **Drain is the first step back to production** on a Slurm node, always counted. Resume is no longer `done` on a node that is out of production yet takes jobs (maintainer).
9. **A layout that fills the screen** at 2K and FHD: three columns of cards when the page is wide, two otherwise (maintainer, from the 2K mockups).

## Out of scope

- **The content of the sub-pages.** Probes, Metrics, Jobs, Logs, Console and Inventory keep their current panels. The N6 mockup's Logs sub-page, with a search and highlighting, is a later change. Only the Journal is new, and Inventory loses the logbook.
- **Pause.** The mockup draws a RefreshButton with an auto-refresh period. The page keeps today's `TimeRangeControls`, with Pause and Resume (my call: the maintainer chose a layout, not a new refresh behaviour).
- **A personal verdict colour.** The site sets it, and nobody else can change it (maintainer).
- **The old page `/hosts_oldpage/<n>`.** It stays as it is.
- **Operations' Now.** It only gains the `#back-to-production` hash on its Finish link once §4 ships. Its owner adds it.

## Anti-goals

- **A broken link.** Every `?tab=` URL in use today must land on the matching sub-page: bookmarks, the Operations journal, the Director and the e2e specs.
- **Colour as the only cue.** The verdict has an icon and words. Each tile has a word for its state. Each Journal line names its source.
- **A step or a fact said twice on one screen.** A done step folds into one line of facts. The tiles say each system's state once.
- **A run, a dialog or a claim lost on a change of section.** They belong to the host, not to the section.
- **Focus lost on a change of section.** The focus rules of 10.3 (R-22a, focus back to the trigger) hold in the to-do card.

## Before the code

**This spec builds on 10.3** (`feat/node-actions`, not merged when this was written):
- `NodeMenus`, `NodeActionDialogs`, `ActionDialog`, `menuItems([host])` and `onOpen(item, triggerRef)` are 10.3's;
- so are the host page's dialogs and focus code.

**What can start when**
- PR 1 (§7) touches only `src/data/production.ts`, so it can start now.
- PRs 2 to 6 are planned once 10.3 is merged, from main as it stands then.

**Who builds what.** The session « Bluebanquise UI » owns the header, Notes and the logbook. The split between the two sessions is agreed with it before the plan.

**The mockups** are in `/home/sckyzo/Dev/work/apps_repo/monitoring-stacks/bluebanquise-ui-batch/.superpowers/sdd/2026-12-16-host-page-rework/` (git-ignored, local):
- `host-page-directions.html`, direction B, nodes c017 and c004. c330 is drawn in direction A only, but its to-do list and tiles are the same.
- `host-page-navigation.html`, N6.

## Approaches

The maintainer chose among three directions in 2K mockups (maintainer):

- **A. Verdict and to-do.** A full-width hero card holds the verdict and the to-do list, and the page below adapts to the state. This was my recommendation: it is the clearest about "what now".
- **B. State strip, then cards.** It is the closest to today. The verdict sits next to the name, 4 tinted tiles follow, then a to-do card out of production only, then the cards, cleaned up.
- **C. Console with a rail.** A sticky rail holds the state and the to-do list on every tab. It is the densest.

The maintainer picked **B**. They also chose among seven navigations: tabs, one page with a scroll-spy bar, one page with a scroll-spy rail, a section sidebar, Overview plus a drawer, sub-pages, and an icon rail. They picked **N6, sub-pages**. Each section gets a URL, the Back button works, and a link pasted in a ticket opens the right view. The cost is that the full to-do list lives only on the Overview. A sub-page carries a one-line "Next" reminder instead (§3).

Inside B and N6, I weighed two ways to hold the host's state across sections:

- **A layout route.** `/hosts/:name` renders the header, the dialogs, the run and the claim, and an `<Outlet/>` renders the section. I chose this one: it is what the N6 note in the mockup asks for (the run lives in the parent route), and React Router gives it for free.
- **One route per section, each mounting the whole page.** I rejected it: a run would stop on every change of section.

## Design

### 1. Routes

**The routes**
- `/hosts/:name` is a layout route. Its index renders the Overview.
- Its children are `probes`, `metrics`, `jobs`, `journal`, `logs`, `console` and `inventory`.
- An unknown section replaces the URL with `/hosts/:name` and keeps the search (my call: the same as today's fallback for an unknown `?tab=`).

**The layout route** holds what belongs to the host:
- `useHostDetail`;
- the run (`useStepRun`);
- the one open dialog (`HostActionDialogs`, on 10.3's `NodeActionDialogs`);
- `paused`;
- the direct actions;
- the header.

`key={name}` stays on it, so all of that still resets per host.

**Old URLs**
- On `/hosts/:name`, a `tab` parameter replaces the URL with `/hosts/:name/<section>`.
- Every other parameter is kept, such as `range` and `director`.
- `overview` goes to the index, `events` to `journal`, and an unknown value to the index.
- The URL is replaced, not pushed, so Back does not loop.

**Links in the app** take the new form:
- Operations' journal (`JournalTab.tsx`, `nodeHref`) sends a single host to `/hosts/<h>/journal`, logbook entries included, since the logbook lives in the Journal now.
- The links inside the Overview cards (§6) go to their sub-page.
- The Director's scenario views (`/hosts/<GPU_HOST>`) stay on the Overview.

**Section links keep the search.** A link to a section keeps `range` and every other parameter, as `TabLink` does today.

**Titles.** The document title is the host's name on the Overview, and `<name> · <Section>` on a sub-page, for example `c017 · Logs` (my call).

**The server.** The Node server (#77) must answer `GET /hosts/c017/probes` with the app, as it does `/hosts/c017`. `serving.spec.ts` checks it.

### 2. The verdict

`verdictOf(input, config)` is a pure function in `src/data/verdict.ts`. It returns `{ state, text, intent, why }`. It reads `productionOf(input)` and the site setting `hosts.verdictColor`.

| `productionOf(input).state` | `text`                         | `intent`                    | icon           |
| --------------------------- | ------------------------------ | --------------------------- | -------------- |
| `in`                        | `In production`                | `success`                   | circle-check   |
| `out`                       | `Out of production: N to fix`  | by `hosts.verdictColor`, below | triangle, or octagon when `danger` |
| `unknown`                   | `State unknown`                | `neutral`                   | circle-help    |

**What N is.** N is `toHandle`, the count the Actions menu shows, so the verdict and the menu never disagree (my call). `toHandle` counts three things, each only when its pack is fresh:
- a latched error;
- a maintenance;
- a Slurm drain or down.

So c017 gives 2 and c330 gives 1, as the mockups say.

**When N is 0** (an error acknowledged while the check still fails), the text is `Out of production`, with no count. That is today's pill.

**The colour out of production** (`hosts.verdictColor`, maintainer):
- `risk`, the default:
  - `danger` when the node still takes jobs, that is fresh Slurm says `idle`, `mix` or `alloc`;
  - `danger` when a critical alert is firing (state `firing`, not silenced) and nobody holds a claim on the node;
  - `warning` otherwise.
  - So c330 is red: Slurm gives it jobs while its BMC is in error. c017 is amber: it is drained, and mlefevre is on it.
- `amber`: always `warning`.
- `worst`: `danger` when any tile (§3) is `danger`, else `warning`.

**The `why` line** (my call; the words come from the mockup):
- **Out of production.** Up to three parts, joined by `; `, in this order:
  1. the Supervision cause: the latched error, as `<check name> (<check id>) failed <when>`, or `in maintenance by <who> <when>`;
  2. the Slurm cause: `drained by <who>`, `draining, by <who>` while jobs still run, or `down`, from `slurmReasonParts`;
  3. `still takes jobs`, when the node does.
  - c017 gives `Kernel errors (dmesg) failed 3 h ago; drained by supervision`.
  - c330 gives `BMC answers (bmc) failed 2 h ago; still takes jobs`.
- **In production.** `Running 1 job (<name>, <user>)`, `Running N jobs (<name>, <user> + M more)`, or `No job running`.
  - The mockup adds `· load 98% of 128 cores`. That part is dropped (my call), for two reasons:
    - the load is an asynchronous Prometheus query, while `verdictOf` stays a pure function of the snapshot;
    - no source gives a node's core count.
  - The Metrics card shows the load anyway, so the fact still appears once.
- **State unknown.** The `noFreshData` text of the stale pack.

**Colour is never the only cue.** The verdict always has its icon and its words.

### 3. The header

> Amended by `2026-12-18-host-page-adjustments-design.md`: the header is Cosmos's `PageHeader` on every section, with no breadcrumb, tile or compact form, and the tiles and the section links row sit under it on every section.

**The Overview header** (direction B) has four rows:

1. **The breadcrumb and the actions.**
   - The breadcrumb is `Hosts › c017`.
   - The actions sit at the end of the row: `TimeRangeControls`, `Probe now` (primary), and 10.3's `NodeMenus` (`Power ▾`, `Actions ▾ (N)`).
2. **The title row.**
   - First, an icon tile tinted by the verdict's intent (PageHeader icon, `iconIntent`).
   - Then the `h1` with the host's name, a vertical divider, and the verdict text, large and in its colour.
   - Then, on the same row, the claim line (`ClaimLine`, unchanged: initials, `<who> is on it since <time>`, the Demo badge, `Take over…`).
   - Cosmos has no slot beside a PageHeader title, so this row is built in BB UI, with a row in `cosmos-ports.md`.
3. **The `why` line**, in the secondary text colour.
4. **The meta row.**
   - First the groups, OS, rack and address, joined by ` · `.
   - At the end, `Open in` and four outline icon buttons: Grafana, Loki, Prometheus and Alertmanager. They are today's `OpenIn` links, each with its tooltip.
   - The Open in card goes away.

**"I'm on it"** stays in the Actions menu when nobody holds a claim. Out of production, the to-do card also shows it (§4).

**A sub-page's compact header** (N6) has three rows:

1. **The breadcrumb and the actions.** The breadcrumb is `Hosts › c017 › Logs`, and the host's name links to the Overview. The actions are the same as on the Overview.
2. **The name and the verdict.** The `h1` holds the name, at a smaller size. The verdict follows as a `Badge` with its intent and icon, then the claim line.
3. **The "Next" line**, out of production only.
   - It reads `Next`, the step number, and the next step's title.
   - Then the segmented progress and `K of T done`.
   - At the end, a link `Back to production on Overview →` to `/hosts/<n>#back-to-production`.
   - While a run goes, the line shows the run's status (`RunLine`) instead.

**Under the header** comes the section links row on every page, then the content.

**The section links row** is a `nav` named `Host sections`, made of links: a section is a route. Since Cosmos 0.18.0 it is a `Tabs` whose triggers have an `href`, underlined.
- It lists Overview, Probes, Metrics, Jobs, Journal, Logs, Console and Inventory.
- The active link has `aria-current="page"`.
- Probes keeps its badge: `1/9` when a check fails, accessible name `Probes: 1 of 9 failed`.
- Jobs keeps its running count.
- Journal shows the count of its lines from the last 24 h, when there are any.

**The four tiles** sit on the Overview only, under the header. They form a grid of 4 `KpiCard variant=tinted`, and each tile's intent is its system's state.

Each tile has three parts:
- **The label row:** the icon, the system's name, and at the end the age of its data (`RelativeTime`).
- **The value:** a dot and the state word.
- **The reason line.**

The four tiles reuse the look tables of today's State card: `slurmLooks`, `powerLooks`, `NodeStateBadge` and `SeverityBadge`.

| Tile        | Value                                                     | Intent                                                                                                                              | Reason                                                                                                                                                                                   |
| ----------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Supervision | `OK`, `Error`, `Maintenance` or `Unknown`                 | success, danger, warning, neutral                                                                                                   | The failed check and when (`Kernel errors (dmesg) failed 3 h ago`), `Every probe passed (9 of 9)`, or the maintenance reason                                                             |
| Slurm       | Slurm's state, as `NodeStateBadge` words it              | As today's badge, except `warning` when the node is out of production and still takes jobs                                         | `By <who> <when>: <reason>` for a drain; `Not drained: new jobs can still start` in the c330 case (`2026-12-27-slurm-tile-design.md`, which also has the draining node); `Not a Slurm node` when `host.slurm` is null                                             |
| Power       | `On`, `Off`, `BMC error` or `Unknown`                     | As `powerLooks`                                                                                                                     | `The BMC answers, the host is on`, or the BMC's error                                                                                                                                    |
| Alerts      | `N firing`, else `N silenced`, else `N pending`, else `None firing` | `danger` with a critical alert firing, `warning` with a warning alert firing, `neutral` for silenced or pending only, `success` for none | The worst firing alert, as `<name>, <severity>, for <duration>`; `Silenced by <who>: <name>`; `Pending: <name>`; or `Nothing pending or silenced either`. When some fire, a second line reads `P pending · S silenced` |

- The Alerts tile links to `/alerts`, filtered on the host.
- svc4 now shows `1 silenced` and `Silenced by akim: NodeClockSkew`.
- c288 shows `1 pending`.

**"Federated state"** goes away from the page. The verdict replaces it (maintainer's complaint 4).

### 4. The to-do card

The to-do card shows on the Overview only, when `productionOf(input).state` is `out`. It replaces the Needs attention band and the Back to production card. It is a `SectionCard` with `accent=top` and the verdict's intent. Its `id` is `back-to-production`.

**Its header row**
- the `listc` icon and the `h2` `Back to production`;
- a neutral badge reading `K of T done`, then a segmented progress bar;
- on the right, `I'm on it` (when nobody holds a claim), the next step's hint, and `Run the remaining steps` (soft variant).
- While a run goes, the run's status (`RunLine`, a live region) replaces the hint. The tone works as the band's did: info while the run goes, success when it is done, danger when it fails.

**Its rows**, in this order:

1. **The done steps**, folded into one line of facts with a check mark, for example `Drained 3 h ago by supervision: dmesg · Not in maintenance`. The line ends with the optional action today's card offers, for example `Start maintenance…` (ghost), with the word `optional`.
2. **Each remaining step**, numbered by its place among all the steps. Each row has the step's title, its sub-line, and its one action.
   - The steps keep today's rules and words from §7 of the v2 spec, plus Drain (§7b).
   - A failed probe's sub-line is in the danger colour.
   - A blocked step shows a lock and its `blockedBy` text, and its action is disabled.
   - The next step's action is primary, the others secondary.
   - Drain, while it is left to do, has the danger look, as in the c330 mockup.

**Out of the card:** today's suggestion `Still takes jobs. Drain it before the repair.` in `productionFacts` goes away, since the Drain step replaces it.

**The firing alerts**, which the band listed (`ALERT_ROWS`), go to the Alerts tile (§3), with its link to `/alerts`. The to-do card lists only steps (my call: an alert is not a step back to production).

**Focus, from 10.3**
- **R-22a.** A step's action can hold the focus when its row goes away, for example when Resume is confirmed and Slurm's next read folds the row into the done line. The focus then moves to the action `focusAfterRowGone` picks among the remaining rows, and to the page's `h1` when none is left. Today's test in `Host.test.tsx` ("hands the focus to the next row's action…", Close before the refresh, then 60 s) and the c098 e2e are ported to the card.
- **Dialogs.** Every action opens through `NodeMenus`, `NodeActionDialogs` and `ActionDialog`. The focus returns to the trigger the dialog was opened from (`onOpen(item, triggerRef)`). Resume opens through `menuItems([host])`.

**The hash `#back-to-production`**
- On `/hosts/<n>#back-to-production`, once the page has rendered, the card's `h2` takes the focus and scrolls into view.
- When the node is not out of production, the hash is ignored, and the route focus goes to the `h1` as usual.
- Operations' Now adds the hash to its Finish link once this ships (Out of scope).

### 5. The Journal

**What it merges**
- **Notes**, from `detail.store.notes`.
- **Logbook entries**, from `detail.store.logbook`.
- **Events** of the host: its `ClusterEvent`s, from the ring of 400.

`journalOf(input)` is a pure function in `src/data/hostJournal.ts`. It returns the lines, newest first, as `{ id, source, text, by, at, entry? }`:
- `source` is `note`, `logbook`, or the event's `SourceId`;
- `entry` holds a logbook entry's `part`, `serial` and `ticket`.

**Each line**
- **The source label**, in small capitals: `NOTE`, `LOGBOOK`, `SUPERVISION`, `SLURM`, `ALERTS`, `OPERATION`, `PROMETHEUS` or `LOKI`. Each source has its colour, and the word is always there.
- **The text.** An event keeps the pack's words, with one exception: Supervision's on_fail drain reads `drained <host> in Slurm: <reason>`, for example `drained c017 in Slurm: [supervision] dmesg`. The pack's event does not give the reason, so the line has it only while Slurm still holds it.
- **The author** (`by`, `user`), when there is one.
- **The time** (`RelativeTime`).
- **A logbook line** adds `part <part> · serial <serial> · ticket <ticket>`, keeping only the fields that are set.

**The Journal card** on the Overview
- It is a `SectionCard` titled `Journal`, with the description `notes, logbook, events · 24 h`, the Demo badge (the store is simulated), and a link `All →` to `/hosts/<n>/journal`.
- At the top is the add field: a `Select` (`Note` | `Logbook entry`), an `Input`, and `Add`.
  - With `Note`, Add writes the note as `NotesCard` does today, with `validateNote` and the same store path.
  - With `Logbook entry`, Add opens `LogbookDialog`, with the text filled in, for the part, serial and ticket.
- Then come the lines of the last 24 h, at most 8. When there are none, the card reads `Nothing happened in 24 h`.

**The Journal sub-page**
- The add field.
- A `SegmentedControl`: `All`, `Notes`, `Logbook`, `Events`.
- Every line the sources hold.
- Below, today's `Actions on this host` table, moved from the Events tab.

**What goes away**
- The Events tab.
- `NotesCard`, from the new page.
- `ShortTimeline`.
- The logbook table on Inventory. Inventory keeps Inventory and Drift.
- Step 1's `Logbook entry…` action still opens `LogbookDialog`.

### 6. The Overview layout

> Amended by `2026-12-18-host-page-adjustments-design.md`: the tiles are a row of four over every section, and out of production the to-do card opens the Overview under the section links row, at every width.

The layout follows the width of the page's content, not the window's, with a container query (my call: the app's sidebar can be open or closed).

**Wide: content 1880 px or more** (2K screens)
- **Out of production:** the four tiles in a 2 × 2 grid take one third of the width, and the to-do card takes the other two thirds, side by side. Both stretch to the same height.
- **In production or unknown:** the four tiles in one row.
- **Then** the section links row, then three columns of equal width:
  1. Probes, then Jobs;
  2. Metrics, then Logs;
  3. Journal, then Identity.

**Medium: from 768 px to under 1880 px** (FHD and laptops)
- The tiles in one row of four, then, out of production, the to-do card at full width.
- Then the section links row, then two columns at a 1.72 : 1 ratio:
  - left: Probes, Metrics, Jobs, Logs;
  - right: Journal, then Identity. The right column is at least 18 rem wide, which today's e2e check keeps.

**Narrow: under 768 px**
- One column: the tiles stack in one column on a phone (two from 30 rem, four from 48 rem: in 2 × 2 the chip leaves `SUPERVISION` too little room and it splits mid-word), the to-do card, the section links (scrolling sideways inside their own row, never the page), then the cards in the medium left-then-right order.

**The cards**, cleaned. Their links go to the sub-page:
- **Probes.** A badge reads `1 of 9 failed` or `9 of 9 passed`, and a link reads `All 9 →`.
  - With a failure, the failed check comes first, with its output; the passed checks fold into one line, `8 others pass: …`.
  - With none, a grid of the nine checks, each with a check mark.
- **Metrics.** The description is `Prometheus, last 30 min`, with a link `Metrics →`. Then a `KpiGrid` of 4 `KpiCard`s, each with a sparkline. These are today's `MetricTiles` values.
  - Two of them have a threshold, fixed in `metrics.ts` and not a setting (my call, from the mockup's values): Memory used, `warn above 85 %`, and Temperature, `warn above 80 °C`.
  - Each threshold is a reference line on the sparkline and the tile's sub-line. Above it, the tile turns `warning`.
  - Load and Power (BMC) have no threshold. Their sub-lines are today's.
- **Jobs.** The description is `running on <n>`, with a link `Jobs →`.
  - The table is a compact `DataTable`: Job, Name, User, Partition, Cores (the job's `cpus`), Runtime.
  - The mockup's bar out of the node's cores is dropped: no source gives a node's core count (my call).
  - With no job, one line instead (today's `NoJobs` words, for example `No job: c017 is drained, Slurm sends it none.`).
- **Logs.** The description is `warning and above, 24 h`, with a link `Logs →`. The viewer is a compact `LogViewer`, or the line `No error in the last 24 h`.
- **Journal**, as in §5.
- **Identity.** It is a collapsible `SectionCard`, closed by default, described as `groups, addresses, BMC, rack, drift`. It holds a compact `DescriptionList`: Groups, Address, InfiniBand, BMC, Rack, Partitions, Drift. Drift links to `/hosts/<n>/inventory`.

**Gone from the Overview:** `StateCard` (now the tiles), `OpenIn` (now in the header), `NotesCard` and `ShortTimeline` (now the Journal), the band and `BackToProduction`'s card frame (now the to-do card).

### 7. Step 1 with no start time

In `src/data/production.ts`, `productionRecord` changes when `leftProductionAt` is null. It keeps only the records whose `at` is at or after `now − 7 days`. `RECORD_WINDOW_MS = 7 × 24 × 3600 × 1000`.

**The hint** becomes `No start time is known: a note or logbook entry from the last 7 days counts.`

**The rule is shared.** Operations' Now reads the same steps, so the rule changes there too. That is wanted (maintainer).

**The test, on c330.**
- Its Error event has left the ring, so `leftProductionAt` is null.
- The 33-day-old seeded note no longer does step 1.
- A note written now does.

`productionRecord` needs `now`. It is `Snapshot.now`. How it reaches the function, as a field of `HostInput` or as an argument, is left to the builder (Left to the builder).

### 7b. Drain, the first step back to production

The maintainer's rule: Drain is always a counted step on a Slurm node.

**Where it lives.** In `src/data/production.ts`, `productionSteps` gains the step `drain`, and `StepId` gains `'drain'`. The order becomes `drain`, `record`, `probe`, `ack`, `endMaint`, `resume`.

**When it exists.** The step shows when `hasSlurmStep(input)` holds. Like `resume`, it does not show for a node outside Slurm.

**Drain's state**
- `done` when fresh Slurm says `drain` or `down` (`slurmOut`).
- `todo` when fresh Slurm says `idle`, `mix` or `alloc`. The node still takes jobs.
- `unknown` when Slurm is stale.
- It is never blocked.

**Resume's state**
- `done` only when Slurm takes jobs **and** Supervision is clear: `probe`, `ack` and `endMaint` are done.
- So, while the node is out of production with Slurm up (c330), Resume is no longer `done`. It is blocked by `Once Supervision is clear.`, as on any other node.
- Drain and Resume cannot both be done, and that is consistent: once Supervision is clear and Slurm takes jobs, the node is in production, and the card is gone.
- Its other states and words are unchanged.

**Drain's words**
- Title: `Drain it in Slurm`.
- The sub-line while it is left to do:
  - `Still takes jobs: drain it before you touch the BMC` when the failed check is `bmc`;
  - `Still takes jobs: drain it before the repair` otherwise.
- The action: `Drain…`, which opens 10.3's Drain dialog with its reason.
- Once done, the fact in the folded line: `Drained <when> by <who>: <reason>`, from `slurmReasonParts`.

**What it changes**
- A Slurm node now has 6 steps, and a node outside Slurm keeps 4.
- c330 reads `1 of 6 done` (End maintenance is done), then `2 of 6 done` once it is drained.
- c017 reads `2 of 6 done`.
- The total never moves within an episode.

**Who else reads it.** `runStepsOf` puts Drain first in `Run the remaining steps`. Take out (`TAKE_OUT_STEPS`) is unchanged. Operations' Now reads the same steps, so its stage labels gain `drain`. The PR that adds the step updates them, and the typecheck enforces it.

**What gates what.** Neither `record` nor `drain` gates another step. The gating of `ack`, `endMaint` and `resume` reads `probe`, `ack` and `endMaint` only, as today. So a missing note or a node not yet drained never blocks a probe.

### 8. The verdict colour setting

`hosts.verdictColor` is a new site setting. It follows `slurm.partitionsLayout` end to end.

- **Values:** `risk`, `amber` and `worst`. The default is `risk`.
- **`src/config.ts`:**
  - a const array, the type, the `Config.hosts.verdictColor` field and its default;
  - the validation, whose problem string is `hosts.verdictColor must be risk, amber or worst`;
  - `hosts` added to the known sections of the unknown-key warning.
- **`src/app/configOverrides.ts`:** the overrides type, `loadOverrides`, `applyOverrides` and `configFile`.
- **`src/pages/settings/useConfigDraft.ts`:** a field constant, `appliedValues`, `check`, and a branch in `save`.
- **`src/pages/settings/ConfigurationTab.tsx`:**
  - a section `Host page` with one row, `Verdict colour out of production`;
  - a `SegmentedControl` with `By risk`, `Always amber` and `Worst system`;
  - the help text `By risk: red while the node still takes jobs, or a critical alert fires and nobody is on it; amber otherwise.`
- **Deployment:** `docker/config.json.template` gets `"hosts": { "verdictColor": "${BBUI_HOST_VERDICT_COLOR}" }`, and the README documents `BBUI_HOST_VERDICT_COLOR`. The Makefile's `BBUI_VARS` picks it up from the Dockerfile, as `tests/make/run-env.sh` checks.
- **Roles:** admin only, like every Configuration setting. A viewer and an operator see the colour, not the setting.

### 9. Keyboard and focus

**A change of section**
- A section link moves the focus to the matching link of the section links row, which now has `aria-current="page"`. That is today's behaviour of a link to a tab, which focused the tab's trigger.
- The page scrolls to the top.
- `routeFocus` must not move the focus to the `h1` on a change of section within one host. The links row carries `data-keep-focus`, or the layout route opts out; the mechanism is left to the builder.

**A link from a card** (`All 9 →`, `Metrics →`, `Jobs →`, `Logs →`, `All →`, Drift) does the same.

**Unchanged**
- A ctrl-click or middle click on any of these links is left to the browser.
- Going to another host moves the focus to the `h1`, as any page change does.

### 10. Empty, error and stale states

Today's rules (§14 of the v2 spec) hold, card by card.

**A stale pack**
- The verdict says `State unknown`.
- The tile of the stale pack shows `Unknown`, with `noFreshData` as its reason.
- The to-do card's steps on that pack are `unknown`, as today.

**A host the app does not know** gets today's `EmptyState`, `No host named <n>`, on every sub-page too.

## Cosmos

**Used as they are**
- `Breadcrumb`, `PageHeader` (icon, `iconIntent`), `Badge`;
- `KpiGrid`, `KpiCard variant=tinted`, `SectionCard` (`accent=top`, collapsible);
- `DataTable density=compact`, `LogViewer`, `DescriptionList`;
- `Select`, `Input`, `SegmentedControl`, `Button`, `IconButton`, `Link`;
- `RelativeTime`, `HealthDot`, `Sparkline`.

**Built in BB UI**, each with a row in `docs/cosmos-ports.md`:
- the verdict beside the PageHeader title (no slot);
- the step marks and the folded done line of the to-do card;
- the segmented progress;
- the Journal's source label in small capitals;
- the section links row (a `nav` of links with `aria-current`; Cosmos `Tabs` with an `href` per trigger since 0.18.0).

## Tests

**New, unit**
- **`verdict.test.ts`**
  - the three states and their words;
  - N equals `toHandle`;
  - `risk` on c330 (danger), on c017 with a claim (warning), and on c017 without a claim (danger, critical alert);
  - `amber`, and `worst`;
  - the `why` line for c017, c330 and c004.
- **`hostJournal.test.ts`**
  - the merge, newest first;
  - the source of each line;
  - the drain wording;
  - the logbook fields;
  - the 24 h window and the cap of 8 on the card.
- **`production.test.ts`**
  - the 7-day rule on c330 (§7), written to fail first;
  - Drain (§7b):
    - c330 reads `1 of 6 done`, with Drain `todo` and first;
    - c330 drained reads `2 of 6 done`, with Resume blocked by `Once Supervision is clear.`;
    - c017 reads `2 of 6 done`;
    - a node outside Slurm has 4 steps;
    - Drain is `unknown` when Slurm is stale.
- **The routes**
  - each section renders at its URL;
  - every `?tab=` value redirects with its parameters kept, `events` going to `journal`;
  - an unknown section goes to the index;
  - the title follows the section.
- **The tiles:** svc4 shows `1 silenced`, c288 `1 pending`, c330 Slurm `warning` with `Not drained: new jobs can still start`, and a node with no Slurm `Not a Slurm node`.
- **The to-do card**
  - the pre-step on c330;
  - the folded done line;
  - the next action is primary;
  - R-22a, ported;
  - the hash focuses the card's heading.
- **Settings:** the new field through `config.test.ts`, `configOverrides.test.ts`, `useConfigDraft.test.ts` and `Settings.test.tsx`.

**Changed**
- **`Host.test.tsx`.** Every `?tab=` mount and URL assertion moves to the sub-page form. The tab tests become tests of the links row: order, badges, `aria-current`, focus, range kept, ctrl-click. The band tests move to the to-do card.
- **The tests of the cards that go away.** `NeedsAttention.test.tsx`, `OverviewRight.test.tsx` and `NotesCard.test.tsx` go with their components. What they pin that still holds moves to the tests of the new parts.
- **Other unit tests:** `OtherTabs.test.tsx`, `App.test.tsx:51`, `JournalTab.test.tsx:96-115`, `DirectorHost.test.tsx:159-165` (the redirect keeps `director=1`), `RunLine.test.tsx`, `tabs.test.ts`, `TabLink.test.tsx` (or their replacements).
- **e2e**
  - `host-page.spec.ts`, `cards.spec.ts`, `roles.spec.ts`, `layout.spec.ts:312-336`, `phone.spec.ts` and `focus.spec.ts` move to the sub-page URLs and the links row.
  - `serving.spec.ts` gains `GET /hosts/c017/probes`.
  - At 390 px, the links row scrolls inside itself and the page never scrolls sideways.
  - At 1440 px, two columns, with the right one at least 18 rem wide.
  - At 2560 px, three columns, and the tiles beside the to-do card on c017.

**Fidelity** (the #68 lesson). Before each UI PR merges, captures at 2560 and at 1920 px are compared with the mockup at the same width, on c017, c004 and c330.
- **PRs 2 to 5** compare the parts they land, card by card: Journal; header and tiles; to-do card; compact header, Next line and links row.
- **PR 6** compares the whole page.

## Files

**New**
- `src/data/verdict.ts`, `src/data/hostJournal.ts`;
- `src/app/hostRoute.tsx` and `src/pages/host/SectionPage.tsx` (`Host.tsx` stays the layout route, since PR 5), `src/pages/host/SectionLinks.tsx`, `SystemTiles.tsx`, `TodoCard.tsx`, `JournalCard.tsx`, `JournalPage.tsx`;
- and their tests.

**Changed**
- `src/app/routes.tsx`;
- `src/pages/Host.tsx` (it becomes the Overview; it stays the layout route);
- `HostPageHeader.tsx`, `OverviewTab.tsx`, `ProbesSummary.tsx`, `MetricTiles.tsx`, `JobsCard.tsx`, `LatestLogs.tsx`, `IdentityCard.tsx`, `InventoryTab.tsx`, `TabLink.tsx` (it becomes a section link), `tabs.ts` (the section list and the old-tab map);
- `src/data/production.ts`;
- `src/pages/operations/JournalTab.tsx`;
- the settings files of §8;
- `docker/config.json.template`, `README.md`, `docs/cosmos-ports.md`.

**Removed**
- `NeedsAttention.tsx` (and its rules in `attention.ts` that the card does not reuse);
- `StateCard.tsx`, `OpenIn.tsx`, `ShortTimeline.tsx`, `EventsTab.tsx`;
- the card frame of `BackToProduction.tsx` (its step logic moves into `TodoCard`).

Kept for `/hosts_oldpage/<n>`, which imports them: `NotesCard.tsx` and `HostEvents.tsx`. The new page imports neither.

## Delivery

Six PRs, in this order. Each one is shippable alone, and each UI PR passes the fidelity check.

1. **`fix(production): count only a record from the last 7 days when no start time is known`** (§7). It is independent, and goes first.
2. **`feat(host): one Journal for notes, the logbook and events`** (§5). The Events tab becomes Journal, still a tab, with `?tab=events` read as `journal`. NotesCard, ShortTimeline and the logbook on Inventory go.
3. **`feat(host): the verdict, its colour setting and the system tiles`** (§2, §3 tiles, §8). The header's title row and `why` line, the tiles in place of StateCard, and Open in moved into the header.
4. **`feat(host): one to-do card for the way back to production`** (§4, §7b). The band and the card merge, Drain becomes the first step (Operations' Now's labels included), and the hash lands.
5. **`feat(host): sections as sub-pages`** (§1, §3's compact header, the links row, §9). The tabs go, the old URLs redirect, and the "Next" line lands.
6. **`style(host): the Overview layout for 2K and FHD`** (§6). The container-query layout and the cleaned cards.

**How to split them.** The header and the Journal touch the files of the session « Bluebanquise UI » (header, Notes, logbook). Once this spec is approved, I'll send that session the file list and a proposed split, before any code.

## Left to the builder

- How `now` reaches `productionRecord` (§7).
- How the links row keeps `routeFocus` from moving the focus (§9).
- Whether `Host.tsx` becomes the Overview, or `HostLayout` absorbs it.
- The source colours of the Journal, as long as each passes contrast on the `deep-blue` and light themes.
- The breakpoints' exact names, as long as the widths of §6 hold.

## My calls

- N equals `toHandle`, so the verdict agrees with the Actions menu (§2). c330 gives 1 and c017 gives 2, as in the mockups. When N is 0, the verdict says `Out of production`.
- The `why` line's parts and words (§2).
- The load and the node's core count leave the `why` line and the Jobs table (§2, §6). The verdict stays a pure function, and no source gives a core count.
- The metric thresholds are fixed, not a setting: memory 85 %, temperature 80 °C (§6).
- Drain's words, and Resume being done only once Supervision is clear (§7b).
- The fidelity check runs part by part for PRs 2 to 5 (Tests).
- `danger` under `risk` needs a critical alert firing with **nobody on it**, so a claimed c017 stays amber (§2). That is what the question to the maintainer said ("une alerte critique n'est pas traitée").
- The firing alerts leave the to-do card for the Alerts tile (§4).
- Pause stays. The RefreshButton of the mockup is out of scope.
- The layout follows the content width, with a container query (§6).
- Logbook entries are written from the Journal through `LogbookDialog` (§5).
- The Journal's `Actions on this host` table moves to the Journal sub-page (§5).
- The setting's name `hosts.verdictColor` and the env var `BBUI_HOST_VERDICT_COLOR`, in American spelling like the rest of the config (§8).
- The document titles `<name> · <Section>` (§1).
- The delivery order (Delivery).

## The maintainer's answers (2026-12-17 and 18)

- Direction **B**, the state strip then cards.
- Navigation **N6**, sub-pages with a breadcrumb.
- The verdict colour out of production is **by risk**, and configurable. **The site** sets it, through the admin in Settings, Configuration.
- **One Journal** for notes, the logbook and events. It replaces Events.
- Step 1 with no start time: **a note or logbook entry from the last 7 days** counts.
- **Drain is a step, always counted** on a Slurm node. It comes first, and is done once Slurm says drain or down. Resume is not done while the node is still out of production. This rule also applies in Operations' Now.
