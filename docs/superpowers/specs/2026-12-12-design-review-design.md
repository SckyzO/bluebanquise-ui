# Design review: balanced pages, the viewer role, Slurm partitions, the Logs window

Date: 2026-12-12. Status: approved; built in #17 to #21 and with the move to Cosmos 0.10.1.

Mockups: the local branch `maquettes/design-review` (worktree `../bluebanquise-ui-maquettes`), with a before/after page in `maquettes-site/index.html`. That branch is a throwaway: it edits the real pages in place to show the result, with no tests, and is never merged. This document is what gets built.

## Why

I went through the demo in the three roles, page by page, with screenshots. The pages work, but they do not look finished:

- columns end at different heights, leaving holes of 350 px (Overview) to 1 100 px (host page);
- cards of the same row do not share a structure: KPI visuals and source tile texts sit at different heights;
- a viewer sees padlocks in empty space where operator blocks were, and whole pages (Slurm, Logs) that only say they are locked;
- the Slurm partitions panel is sized against the drain form next to it: it holds with 2 partitions, and sites often have more;
- the Logs page has no time window: in phase 2, with a real Loki, a page left open for months must not ask for, or keep, more than a bounded set of lines.

## Goals

1. Every page balanced at 1 600 px: columns that end together, rows of cards that share one structure.
2. A viewer sees only what the role may see, laid out as a page of its own, not as an operator page with holes.
3. The Slurm partitions panel holds from 2 to several dozen partitions, with a layout the site and each user can choose.
4. The Logs page asks for a time window, follows new lines until paused, and keeps a bounded number of lines.

## Non-goals

- Reordering or resizing the Overview cards by the user: deferred until the mockup is finished, with its own brainstorming and plan.
- The global time range picker: deferred too. The Logs time range is built so it can become that picker later, but it stays a Logs control here.
- The Hosts and Alerts pages: unchanged.
- The Cosmos changes listed under "Cosmos" below, beyond the palette card fix: separate Cosmos work, not blocking.

## Anti-goals

- Hiding from a viewer data the role may see. Only what needs the operator level goes away.
- Changing what an unconfigured site sees without saying so. The new Slurm setting defaults to `auto`, which shows cards up to 4 partitions: a site with 2 partitions keeps a card look; the demo, with 6, shows the table.
- Overriding Cosmos internals from the app (CSS aimed at a component's inner classes). When Cosmos lacks something, the gap goes to Cosmos and the README "Known limitations".

## Constraints

- Cosmos components and tokens only, logical utilities, no class-order overrides.
- Data keeps going wire format, then `normalize/`, then the model. The simulator stays deterministic.
- Every behavior change comes with a test that fails before it; `make check` green on every PR.
- One PR per page or concern, squash-merged, in the maintainer's voice.

## Approaches considered

| Decision | Options | Chosen | By |
|---|---|---|---|
| How to show the proposal | HTML mockups / annotated screenshots / throwaway branch in the demo | HTML mockups, built from the real app on a throwaway branch and shown before/after | maintainer (format), me (how) |
| Blocks a viewer may not see | locked frame in place / hidden / hidden plus a banner | hidden | maintainer |
| Slurm partitions | full-width table / grid of cards / fixed-height scrolling list | both cards and table: a site setting (`auto` by default) and a per-user switch | maintainer |
| Logs controls | a "Follow (-f)" switch / a Pause button | Pause / Resume next to the time range | maintainer |
| Equal column heights | fixed heights / masonry / the right column filling the left one's height | the right column fills the height of the left one and scrolls inside | me: it keeps the left column's natural height, works for any content, and falls back to normal flow below `xl` |
| Palette card check (Customizer, Deep Blue on two lines) | in the preview corner / border only / truncated name | in the preview corner, as on the accent swatches | maintainer |

## The design, page by page

All of it is in the mockups; this is the reference for what each page does.

### Shell and the viewer role

- The Monitoring section of the sidebar lists only the pages the role may open: a viewer has Overview, Hosts and Alerts. The pages keep their `operatorOnly` flag in `src/app/pages.ts`; the sidebar filters on it, as Tools already does for Loki. The command palette applies the same filter.
- A direct link to an operator page (`/slurm`, `/logs`, `/hosts/<name>`) keeps the page-level message "… need the operator level".
- `RequireOperator` keeps that page-level use. For a block inside a page (Activity and Recent actions on the Overview), the page leaves the block out for a viewer instead of showing a padlock.

### Overview

- **KPIs.** The four cards share one structure: label and icon, value, one sub line, then a visual of the same height at the top of a fixed band (56 px). Hosts OK: sub line "N need a look", visual a bar of the states with its legend. Firing alerts: sub line "N pending · N silenced", visual a bar of the severities (critical, warning, info) with its legend, in place of the three badges. CPU and Power keep their sparkline and its time axis.
- **Source tiles.** Same structure for the six: header (icon, name, state), the text on two lines at most with the full text as its title, the data age and version, then one way further at the bottom, always at the same height. The packs lead to a page of the UI (Supervision and Operation to Hosts, Slurm to Slurm for an operator), the tools to the tool (Alertmanager, Prometheus, Explore for an operator). A tile with nothing to offer the role keeps the empty footer, so the row stays aligned.
- **Main grid.** Left column: cluster map, cluster power. Right column: firing alerts, then Activity. From `xl` up, the right column takes the height of the left one: Firing alerts shows its first 4 alerts and "View all N", Activity fills the rest and scrolls inside. For a viewer, Activity is gone and Firing alerts fills the column with every firing alert.
- **Cluster map.** The small groups share their line at equal width (at least 9 rem each), their cells wrapping inside; no group ends alone on a line. The big groups keep the full width.
- **Recent actions:** full width under the grid, operator only.

### Host page

- Rows of two, wide panel (2/3) and narrow panel (1/3): Probes | Alerts then Inventory; Metrics | Events; Actions | Drift. Logs and Console come last, full width.
- How a row gets its height (my call): when the narrow side is a list that can grow (Alerts, Events), the wide panel sets the height and the list scrolls inside. Otherwise (Actions | Drift) the row takes the height of the taller panel and both stretch to it, so a one-line Actions does not squeeze Drift. On the Overview, Activity and, for a viewer, Firing alerts are such lists.
- **Events** uses the same feed as the Overview's Activity (`src/components/Feed.tsx`), the same icons, in place of the Timeline and its large dots.
- **Actions** with no job: one line, "No action on this host yet.", instead of an empty table.
- **Logs tab:** as tall as its lines, from 4 to 16, instead of a fixed 20 rem.
- **Probes:** a check name stays on one line. That needs the Cosmos change below; until it ships, the Probes panel is unchanged.
- Admin: the same page, with "Edit inventory · Coming next" as today.

### Slurm

- **Partitions come from the data.** Each node already carries its partitions in the Slurm pack's answer (`SlurmNodeAnswer.partitions`), but `normalize/` drops them and the page maps two hard-coded partitions to two groups (`src/pages/slurm/stats.ts`). The model gains the node's partitions; the page groups the Slurm nodes by partition, a node counting in each of its partitions, as Slurm does when partitions overlap.
- **The simulated cluster has 6 partitions** (maintainer's choice): `cpu` (the compute nodes), `gpu` (the GPU nodes), `debug` and `interactive` (a few compute nodes each), `bigmem` (the last 32 compute nodes) and `preempt` (every compute and GPU node). They overlap as on a real site. Jobs keep going to `cpu` and `gpu`. With the `auto` setting and its threshold of 4, the demo shows the table, and the switch shows the cards. The simulator stays deterministic: the partitions are part of the inventory it builds, not drawn at random.
- **Layout.** The Partitions panel goes full width, under the KPIs, with a Cards / Table switch in its header.
  - Cards: one card per partition (name, node count, state bar, the non-zero states), auto-fitting, at least 15 rem wide, so 2 partitions fill the row and 12 make three rows of four.
  - Table: one row per partition (name, nodes, state bar, idle, mixed, allocated, drained, down, unknown; zero shown as a dash), sortable, no paging.
  - Stale data stays grey and is never counted as a state: nodes whose Slurm data is older than 3 refresh periods count as "Unknown or old data", as on the node map (README rule). The table has that column; a card lists it like the other non-zero states.
- **The adjustable setting.**
  - `config.json`: `slurm.partitionsLayout`, one of `auto` (default), `cards`, `table`; and `slurm.partitionsCardsMax`, default 4: under `auto`, cards up to that many partitions, a table beyond. The runtime image fills them from `BBUI_SLURM_PARTITIONS_LAYOUT` and `BBUI_SLURM_PARTITIONS_CARDS_MAX`, like the links. A wrong value is reported by the config banner and falls back to the default.
  - Each user's switch overrides the site setting and is kept in `localStorage` (`bbui.slurm.partitionsLayout`), as the appearance is. My call: the stored choice remembers the site setting it overrode, and is dropped when that setting changes, so a site that changes its default reaches everyone again. The switch keeps two positions; there is no "Auto" for a user.
- **Node map and form.** The node map (2/3) and the "Drain or resume" form (1/3) share a row: the map fills the form, so they sit side by side. Then Out of production, Jobs and the actions, as today.

### Logs

- The panel header holds the time range and, right next to it, Pause / Resume.
  - Time range: last 5 minutes, 15 minutes (default), hour, 6 hours, 24 hours, 7 days.
  - Pause stops following; Resume follows again. The button leaves the filter row.
- The LogQL line under the filters says the window: `{…} · over the last 15 minutes, 1000 lines at most per query`.
- The status line: "N newest lines of the last 15 minutes shown, 400 at most", then "following: new lines come in as Loki gets them", or while paused "stopped, N new lines since".
- The window is part of the data layer, not a filter of the page, because CLAUDE.md requires that phase 2 change the transport and not the screens:
  - `DataSource` gains a log query (window, the filters that LogQL holds, a limit of 1 000 lines) and a subscription to new lines. The simulator answers both in the Loki wire formats (`query_range` and `tail`), through `normalize/`, as it does for the other sources.
  - On load, and on any change of window or filters, the page runs the query. While following, the new lines are appended and the view keeps the newest `MAX_LINES` (400): the window sets where the view starts, it does not slide.
  - Pause freezes the view and counts the lines that arrive. Resume runs the query over the window again and follows from there, as phase 2 will.
  - The simulator keeps its 2 000 lines (about 8 minutes). A longer window returns what there is, and the status line says how far back it goes.
  - The Loki tile's line count and the host page's Logs tab keep reading the snapshot for now; moving them to the query is phase 2.

## Cosmos

1. **Palette card check (done):** branch `fix/palette-card-selected-mark` in Cosmos, two signed commits, `make check-quick` green, visual diff reviewed: the check moves to the preview corner and a picked card keeps its height. Release as 0.10.1, then BB UI moves to it.
2. **`HealthCheckList` name column:** limited to `minmax(6rem, 10rem)`, so long check names wrap mid-word. Proposal: up to 14 rem, and no break inside a name. A Cosmos issue, then a minor release.
3. **`DataTable` pager:** still no way to hide it when everything fits on one page (already in "Known limitations").

## Delivery

One PR each, in this order, each with its tests and screenshots:

1. Cosmos 0.10.1 (palette card), then the BB UI bump.
2. Viewer: sidebar and palette filter, blocks left out on the Overview.
3. Overview: KPIs, source tiles, main grid, cluster map groups.
4. Host page: rows, Events feed, compact Actions, Logs height.
5. Slurm: partitions in the model, the panel with cards, table and the setting, the map and form row.
6. Logs: time range, Pause next to it, window in the LogQL and status lines.

## Tests

- Viewer: the sidebar and the palette hold no operator page; the Overview has no Activity and no Recent actions; a direct link still shows the page-level message.
- Overview: the KPI cards each have a sub line and a visual; the source tiles each end on their footer; Firing alerts shows 4 alerts for an operator, all of them for a viewer.
- Host page: Events renders the feed; Actions without jobs is one line; the Logs height follows the line count.
- Slurm: partitions are read from the nodes (normalize test from the wire answer); grouping counts a node in each of its partitions; layout resolution (config `auto` below and above the threshold, `cards`, `table`, the user's choice over the config, a wrong config value); config validation and the runtime template.
- Logs: the simulator answers the query in the Loki format with the window, filters and limit applied; following appends and keeps 400 at most; Pause freezes the view and counts the new lines; Resume queries the window again; the LogQL line names the window.
- Layout and balance (my call): an end-to-end check per balanced row, in the existing Playwright suite that runs against the runtime image in CI, asserts that the panels of the row end at the same height (within 1 px) at 1 600 px. It fails on `main`, so the layout PRs follow the rule of a test that fails first. Screenshots in the three roles go with each PR, compared by eye with the mockups.

## Left to the builder

- Exact spacing inside the Cosmos tokens, component split, test names.
- The wording of the new texts, within what the mockups show.
- How the right column fills the left one's height, as long as it falls back to normal flow below `xl` and keeps keyboard scrolling inside the panel.
