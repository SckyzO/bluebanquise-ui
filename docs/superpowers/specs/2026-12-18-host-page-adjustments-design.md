# The host page: one header, a top that stays, and real charts

Three adjustments to the host page of `2026-12-18-host-page-rework-design.md`, asked after using it. This spec replaces that spec's header (§3, the Overview header and the sub-page's compact header), the place of the tiles and of the to-do card (§3 and §6), and the Metrics section, which that spec left as it was (Out of scope). Everything else in it still holds.

The mockup is `host-page-adjustments.html`, in `.superpowers/sdd/2026-12-18-host-page-adjustments/` of the batch worktree (local, git-ignored). It draws the page at 2560 × 1440. Its bar switches the header, the top of the page and the Metrics section between today's page and each variant. The variants built here are the three marked A, the ones I picked. Every string a test asserts on is written here.

## Why

- **The header looks like no other page.** Hosts, Alerts, Logs, Slurm, Operations, Overview and Settings all use Cosmos's `PageHeader`: a 20 px title, a grey line under it, the actions at the end. The host page has a 52 px verdict tile, a breadcrumb, a 26 px name followed by the verdict in its colour. A sub-page has a second, compact header, with another tile (a grey server) and a three-level breadcrumb.
- **The page jumps.** On a sub-page the compact header replaces the full one and the four tiles go. The section links row moves up by about 230 px on c004 and 380 px on c017 when going from the Overview to Probes, and back down on the way back.
- **The Metrics section is four bare lines.** Four sparklines 70 px high, with no value axis, no threshold and no time but "30 min ago" and "now".

## Goals

1. **One header, the same as the other pages.** Cosmos's `PageHeader`, as it is, on every section.
2. **A top that stays.** The header, the four tiles and the section links row are the same on every section. Going from one section to another changes only what is under the row.
3. **Charts that can be read.** The Metrics section draws each series with axes, its threshold and its range statistics.

## Non-goals

- The other sections' content: Probes, Jobs, Journal, Logs, Console and Inventory keep their panels.
- The Overview's Metrics card (the four small tiles), unchanged.
- Thresholds as settings, per group, or for GPUs: another piece of work.

## Anti-goals

- **A jump between sections.** Above the section links row, nothing may change size or place from one section to another, in or out of production.
- **A header of its own.** No tile, no breadcrumb, no size or layout the other pages do not have.
- **A change to Cosmos.** Everything here exists in Cosmos 0.16.0.
- **Losing the state.** The verdict stays visible on every section, with its icon and its words, never by colour alone.

## Approaches

For each of the three, I drew the options in the mockup and picked one.

**The header**
- **A. Cosmos's `PageHeader`, as the other pages have it.** Picked. The host's name is placed and sized like "Hosts". The state is the verdict badge, with the four tiles under it.
- B. A, plus `PageHeader`'s icon tile in the verdict's colour. To stay consistent, every other page would need its own tile.
- C. A, plus a `Hosts › c004` breadcrumb.
- Today's header: dropped, it is what looked odd.

**The top of the page**
- **A. Nothing moves.** Picked. Header, tiles and links row on every section, and below the row only the section. Out of production, the to-do card goes under the row on the Overview.
- B. The same, but out of production the Overview keeps today's 2K layout, with the tiles in 2 × 2 beside the to-do card. The row still moved for a host out of production, which is the case where the page is most used.
- Today's (N6): dropped, it is the jump.

**The Metrics section**
- **A. Four full charts.** Picked. One card per series, each a Cosmos `LineAreaChart`, the chart the cluster Overview already uses for its power.
- B. Four selector tiles and one 460 px chart: one series at a time, no comparing.
- C. Gauges for the current values, and four strips on one time axis with a shared cursor. Cosmos has no shared cursor across charts in 0.16.0, so it would need a Cosmos change first.

## Design

### 1. The header

`HostPageHeader` renders Cosmos's `PageHeader` with `as="h1"`, on every section:

- **`title`**: the host's name.
- **`description`**: the groups, OS, rack and address, joined by ` · `: `fn_compute · os_rocky9 · rack r01 · 10.10.4.4`. This is today's meta line, word for word.
- **`meta`**, in this order:
  1. The verdict as a `Badge`, `size="lg"`, with the verdict's intent and icon (`VERDICT_ICONS`) and its text (`In production`, `Out of production: 2 to fix`, `State unknown`). The verdict colour setting (§8 of the rework spec) still decides the intent.
  2. The `why` line, as text (`Running 1 job (nemo_ocean, fpetit)`, `Kernel errors (dmesg) failed 3 h ago; drained by supervision`).
  3. The claim line (`ClaimLine`, unchanged).
  4. At the end of the row, `Open in` and its four icon buttons, as today (Grafana, Loki, Prometheus, Alertmanager, each with its tooltip and accessible name). `meta` is a flex row that wraps; this group is one of its children, pushed to the end with an inline-start auto margin. `PageHeader` itself is used as it is. (Amended 2026-12-19, with Cosmos 0.17.0: `metaPosition="below"` makes `meta` a line of its own under the title and the controls, so Open in ends under them, as the maintainer chose; the meta is read after the controls, as it is drawn. From 1920 px it holds on one line; at 1340 px Open in alone goes one line down.)
- **`actions`**: `TimeRangeControls`, then `NodeMenus` (`Probe now`, `Power ▾`, `Actions ▾ (N)`), as today.

Gone: the verdict tile, the breadcrumb, the divider, the 26 px verdict, the compact header, the `section` and `next` props. The top bar already names the host and the section (`c004 · Metrics`), and the links row holds the way back to the Overview.

### 2. The top of the page

The host's layout route (`Host.tsx`) renders, on every section, in this order:

1. The header (§1).
2. The four system tiles (`SystemTiles`), unchanged inside.
3. The section links row (`SectionLinks`), unchanged inside.
4. The section (the `Outlet`).

**The tiles** keep today's columns, read from the width of the page's content: one column, two from 30 rem, four from 48 rem. The 2 × 2 grid beside the to-do card, at 117.5 rem and more, goes away: the tiles are a row of four wherever they fit.

**Out of production**
- On the Overview, the to-do card is the first block under the links row, at full width, then the cards. Its content is unchanged.
- On another section, the "Next" line is the first block under the links row, then the section. It moves out of the header unchanged: `Next`, the step, the progress, `K of T done`, the link `Back to production on Overview →`, and the run's status while a run goes.
- The rule for showing the Next line is today's: out of production or while a run goes, but never on the Overview of a host out of production, where the to-do card says it. One live region per screen.
- In production, while a run goes (Take out of production), the Next line is the first block under the links row on every section, the Overview too. The Overview's cards then move down by one line: that is under the row, where the section's content may change.

**The header's height** is the same on every section of one host: it holds the same content everywhere. Only the host's own state changes it (a claim taken, a longer why line), on every section alike.

**Unchanged**: the focus and scroll on a change of section (§9 of the rework spec). The links row keeps the focus on its current link, and the page scrolls to the top. The Overview's cards keep their three widths (§6 of the rework spec), measured on the Overview's own container.

On a phone, the four tiles stack before the links row on every section, as they do on the Overview today (my call: the same top everywhere is the point, and a phone scrolls anyway).

### 3. The Metrics section

The panel stays: `Metrics`, `Prometheus, <range>`, the history note, `Open in Grafana`. Inside, one card per series (Load, Memory used, Temperature, Power (BMC)), in one column, two from 56 rem of the section's width (my call: under that, a chart is too narrow for its axis).

**Each card**
- **A title row.** The series' title. When the series has a threshold, a dashed mark and `warn above 85 %` (`warn above 80 °C`). At the end, the newest sample, large, followed by `now`; paused, by the time the chart froze at (`09:12`, with the zone's suffix outside the local zone), as today's axis under the sparkline says it. The newest sample is today's `current` query. It is in the warning colour when it is above the threshold, by the same rule as the Overview tiles (`overThreshold`).
- **A statistics line.** `min`, `avg` and `max` of the chart's points, each formatted with the series' `format`, as in `min 54 °C · avg 61 °C · max 68 °C`.
- **The chart.** A `LineAreaChart`, `variant="area"`, 240 px high, one series named after the title:
  - `categories`: the points' times, formatted with `formatAxis(t, rangeMs, timeZone)`, as `PowerChart` does; `xTitle` reads `Time (UTC)` when the time zone is UTC, as `PowerChart` does.
  - `formatValue`: the series' `format`.
  - **The value axis.** `LineAreaChart` starts its axis at `min`, 0 when not given, and fits its top to the data unless `max` is given. Load starts at 0. Memory reads 0 to 100. Temperature and Power would be flat lines from 0, so their axis starts one step under their lowest point, rounded down to the step: 10 °C and 50 W. With 54 °C as the lowest point, the axis starts at 40 °C; with 782 W, at 700 W. That is the mockup's reading (my call). The step is a field of the series in `metrics.ts`; the rule is a function there, tested.
  - With a threshold: `referenceLines` `[{ value: 85, label: 'warn above 85 %', intent: 'warning', dashed: true }]`, and `referenceBands` `[{ from: 85, to: <top>, intent: 'warning' }]`. The top is 100 for Memory and 90 for Temperature, or the highest point when it is higher, so a host that overheats has its whole peak in the band. Cosmos stretches the value axis to hold the line and the band, so the threshold always shows: Temperature reads up to at least 90 °C. The band's top is a function of `metrics.ts` too, tested.
  - `ariaLabel`: `<title>, <range>`, as today.

**Unchanged**: the error state of a series (`Could not read this series`), the empty line (`No sample`, `No sample: the BMC does not answer`), nothing while no answer has come, and the pause, which freezes the chart and the value at the chart's end. The title row stays in every state, with `—` in place of the value when there is no sample, as today. The statistics line shows only over a chart: not with an error, nor without points.

`SparkAxis` leaves the Metrics section. `Kpis.tsx` still uses it.

## Tests

- **Header (unit).** On the Overview and on a sub-page: one `h1`, the host's name; the description line; the verdict badge's text and icon; the why line; the claim line; `Open in`'s four buttons; no breadcrumb navigation, no verdict tile. `HostPageHeader.compact.test.tsx` goes, its cases folded into the header's test where they still apply.
- **Top (e2e).** On c004 and c017, at 2560 and 1920 px: the links row's top is the same on Overview, Probes and Metrics, within 1 px; the `Systems` tiles are on every section. On c017's Overview, the to-do card comes after the links row; on c017's Probes, the Next line comes after the links row. The existing checks of `layout`, `phone` and `cards` (390, 1100, 1280, 1440 and 2560 px) on the place of the links row and of the to-do card change where this spec moves them; the pull request names each one.
- **Metrics (unit).** In `metrics.ts`: `rangeStats` (min, average, max of a series), the axis floor (54 °C gives 40, 782 W gives 700, Load and Memory 0) and the band's top (Temperature 90, or 95 when the highest point is 95; Memory 100). In Metrics: each series' threshold as a dashed warning reference line and band, none for Load and Power; the value in the warning colour above the threshold; no statistics line with an error or without points.
- **Metrics (e2e).** On c004's Metrics: four charts, each with its axes; a dashed reference line and a band on Memory and Temperature, none on Load and Power.
- **Fidelity.** Each pull request compares the page with the mockup's A at 2560 and 1920 px.

## Files

- **Header and top**: `src/pages/Host.tsx`, `src/pages/host/HostPageHeader.tsx` and its test, `HostPageHeader.compact.test.tsx` (deleted), `OverviewTab.tsx`, `SectionPage.tsx`, `src/pages/Host.test.tsx`, the e2e specs `host-page`, `layout`, `phone` and `cards`, `README.md` (the Host page paragraph), `docs/cosmos-ports.md` (the two rows on `PageHeader` and the compact header go: the page now uses `PageHeader` as it is).
- **Metrics**: `src/pages/host/Metrics.tsx` and its test, `metrics.ts` and its test, the e2e spec `host-page`, `README.md` if it describes the Metrics section.

## Delivery

1. **`docs: design and plan the host page adjustments`**: this spec, the plan, and a line at the top of the rework spec's §3 and §6 pointing here.
2. **`feat(host): one header and a top that stays on every section`** (§1, §2).
3. **`feat(host): full charts on the Metrics section`** (§3).

2 and 3 touch different files but for the e2e spec `host-page`: one after the other, in that order.

## Left to the builder

- Whether the tiles and the links row sit in the layout route itself or in a small component of their own.
- How `Open in` reaches the end of the meta row inside `PageHeader`'s meta.
- The structure of a Metrics card (a Cosmos `Card`, or the inner surface the Overview tiles use), as long as it reads as the mockup's.
