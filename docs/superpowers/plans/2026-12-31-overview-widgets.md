# The top of the Overview, and its widgets. Implementation plan

**Goal:** The Overview fits in a browser window, says in one word that the services answer, shows at a glance what is wrong, and takes the widgets that each person chooses.

**Spec:** `docs/superpowers/specs/2026-12-31-overview-widgets-design.md`. Issues #531 and #532. Read it whole before a pull request: the rules, the words and the limits are there, and this plan does not repeat them.

**Tech Stack:** TypeScript, React, Cosmos, Vitest, Playwright. No new dependency.

**Pictures:** `.superpowers/sdd/2026-12-31-overview-cards/shots/` of the batch worktree (local, git-ignored). They were taken from the demo at 2560x1270, the phone ones at 390x844. Each pull request compares its own screens with the ones named here, at the same size, before it merges.

## The pull requests

### Issue #531, the top of the page

| PR  | Title                                                          | Waits on                               |
| --- | -------------------------------------------------------------- | -------------------------------------- |
| A   | `feat(overview): fill the tiles with the color of their state` | Nothing                                |
| B   | `feat(overview): say in one word that the services answer`     | Nothing                                |
| C   | `feat(overview): count what is new beside the title`           | B                                      |
| D   | `feat(overview): fit the list to the window`                   | A, C                                   |
| E   | `feat(app): say in the bell when a service stops answering`    | B                                      |
| F   | `feat(overview): show the last 24 hours of the services`       | B, D                                   |
| F2  | `feat(overview): show the services of the management nodes`    | F                                      |
| G   | `feat(profile): choose where the news shows`                   | C, E, and the approval of its drawings |
| H   | `feat(overview): give the tiles the style of the node map`     | A, and the approval of its pictures    |

A and B run side by side, then C and E, then D, then F: D and F share the settings files. The last one to merge ends #531.

### Issue #532, the widgets

| PR  | Title                                                   | Waits on                           |
| --- | ------------------------------------------------------- | ---------------------------------- |
| W1  | `refactor(overview): list the widgets of the page`      | D                                  |
| W2  | `feat(overview): choose the widgets in a drawer`        | W1, and the approval of the drawer |
| W3  | `feat(overview): add the Slurm queue`                   | W2                                 |
| W4  | `feat(overview): add the planned maintenances`          | W2                                 |
| W5  | `feat(overview): add my nodes and the racks to look at` | W2                                 |
| W6  | `feat(overview): add the storage`                       | W2                                 |

W3 to W6 share one line of the registry and can run side by side. The last one to merge ends #532.

## The files they share

| File                                                      | A   | B   | C   | D   | E   | F   | G   | H   | W1  | W2  |
| --------------------------------------------------------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `src/config.ts`                                           | x   |     |     | x   |     | x   |     |     |     | x   |
| `src/app/keptChoice.ts`, `overview/overviewChoices.ts`    | x   |     |     | x   |     |     |     |     |     | x   |
| `overview/DisplayButton.tsx`                              | x   |     |     | x   |     |     |     |     |     | x   |
| `src/pages/settings/` (five files)                        | x   |     |     | x   |     | x   |     |     |     | x   |
| `overview/Kpis.tsx`, `ChartTile.tsx`                      | x   |     |     |     |     |     |     | x   |     |     |
| `src/pages/Overview.tsx`                                  |     | x   | x   |     |     |     | x   |     | x   | x   |
| `src/data/outages.ts`                                     |     | x   |     |     | x   |     |     |     |     |     |
| `src/app/Notifications.tsx`                               |     |     |     |     | x   |     | x   |     |     |     |
| `overview/NeedsCard.tsx`                                  |     |     |     | x   |     |     |     |     |     |     |
| `src/pages/Operations.tsx`, `operations/HandoverBand.tsx` |     |     | x   |     |     |     | x   |     |     |     |
| `wiki/use/index.md`                                       | x   | x   | x   | x   | x   | x   | x   | x   |     | x   |

`overview/` is `src/pages/overview/`, `operations/` is `src/pages/operations/`. F2 touches the files of F.

**With the bump to Cosmos 0.23.0.** It changes none of these files, but for two lines of `DisplayButton.tsx` (the look of its button, and the hidden words of the look picker), which are left to W2: the drawer replaces that menu. From 0.23.0 an open panel or tooltip is in the browser's top layer and is mounted again each time it opens. So a test looks a panel up after it opens it, and never keeps the element from before: this holds with both versions.

## Every pull request

- A test that fails before the change, for each rule of the spec it brings.
- `make check`, `make test-e2e`, `make test-e2e-image`, and `make lab-test` when `src/live/`, `src/sim/`, `src/app/`, `server/` or `lab/` change.
- `axe.spec.ts` finds nothing on the page and on each new panel open, dark and light, at 1440 and 390 px.
- `make docs-pictures`, a look at the pictures of the Overview, and the text of `wiki/use/index.md` that describes what changed.
- The pictures at 2560x1270 and 390x844, beside the approved ones, with `reducedMotion: 'reduce'`.

## A. The colored tiles

**Files:** `src/config.ts`; `src/app/keptChoice.ts`; `overview/{overviewChoices.ts,Kpis.tsx,ChartTile.tsx,DisplayButton.tsx}`; `src/pages/settings/{labels.ts,ReadOnlySettings.tsx,useConfigDraft.ts,tabs/PagesTab.tsx}`; their tests; `src/app/configOverrides.test.ts`; `tests/e2e/display.spec.ts`; `wiki/configure/tiles.md`.

**Produces:** `TilesColor = 'none' | 'alerts' | 'all'`, `OverviewConfig.tilesColor` in place of `alertsRed`, and `ChartTile`'s prop `state: 'danger' | 'warning' | 'success' | null`.

1. **The setting.** Read `tilesColor`. Without it, `alertsRed` written gives `none` or `alerts`. Neither gives `all`. A wrong value of either gives a problem, as today.
2. **The browser.** A new key, `bbui.overview.tilesColor`. The old one is never read. It stays in `CHOICE_KEYS` until `alertsRed` goes, so that "Clear browser data" removes it.
3. **The state of each tile**, as one pure function a tile beside `tileCounts.ts`, with the table of the spec. A read of its number that `holds` a failure gives null, but for "Issues", which keeps its orange.
4. **The tile.** Filled: `intent={state}`, `variant="tinted"`. Not filled: what it is today, the amber border of "Stale" and the red one of `counts.red` included.
5. **Only with the BlueBanquise preset** (`useNodeMapStyle().style.preset`). With another, `state` stays null until H.
6. **Display and Settings.** The switch becomes "Colored tiles": None, Alerts, All, with "Red, orange or green, by their state". In Display it is a component of its own, `TilesColorChoice`, that W2 moves as it is.

**Tests to write:** the four rows of "The sites that run already"; each cell of the table of the tiles; info alone is green; a drained node is not orange; Alertmanager silent gives no color to its tile, and "Issues" orange with a number and none without; a failed read missed once keeps the color; `alerts` leaves three tiles as they are; the Colorblind-safe preset leaves the four as they are; axe on the filled tiles in the four themes and on a day of each color.

**Pictures:** `t-all`, `t-alerts`, `t-ordinary`, `t-info`, `t-calm`, `t-lost`, `t-light`, `t-390`; the switch in `d-menu` and `d-menu-390`.

## B. The services, in one word

**Files:** `overview/SourcesLine.tsx` becomes `ServicesLine.tsx`; `overview/sourceState.ts`; `src/app/{SourceBanner.tsx,Shell.tsx}`; `src/data/outages.ts`; `src/pages/Overview.tsx`; their tests, `src/pages/{Overview.test,Overview.live.test}.tsx`, `src/live/index.test.ts` and `tests/e2e/phone.spec.ts`; `lab/tests/browser/outage.spec.ts`, which waits for "Showing its last data."; `wiki/install/{start,live-site}.md` and `wiki/run/troubleshooting.md`, which quote the banner and its color.

**Produces:** `servicesOf(snapshot, role, tools): Service[]` with `{ id, name, state: 'ok' | 'old' | 'down' | 'waiting', since, lost }`, used by the word, the banner, E and F. `LOST: Record<SourceId | 'inventory' | 'jobs' | 'board', string>`: the banner names three reads that are no service.

1. **`servicesOf`**, from `sourceState` and the inputs that `SourcesLine` makes today. Not installed, not configured, not allowed: not in the list. One place decides what is down, so the word and the banner cannot differ. Today they do: `outagesOf` reads each read on its own and leaves a refusal out, `sourceState` has one failure a service and says "error" for `notRead`. The spec settles each case.
2. **The word** and its window with the plain list. The notes of today's tooltips (version, refresh period, reason of a refusal) go in the list: nothing that can be read today is lost.
3. **The banner.** It gains the red and the amber looks, the sentence and "The 5 others answer". Old data now shows a banner too.
4. **Its place on the Overview**, under the title. The shell leaves it to that page.

**Tests to write:** 6, 5 for a viewer, fewer on a site without a pack or without Loki; the first answers awaited; one missed read changes nothing, two do; a refusal at once, in its own words; `notRead`; an answer BBUI cannot read; a source that never answered; the host list alone, with no "others answer"; **a tab hidden for 10 minutes, then shown: no banner before a new answer**; a machine that wakes; old and down together, the worst leads; one banner on each page, never two; a refused and a blocked login come first; three services on three lines, four on one; what a screen reader hears once; the keyboard opens and closes the window and the focus comes back.

**Pictures:** `s-A-ok`, `s-A-old`, `s-A-down`, `s-A-open`, `s-A-1440`, `s-A-390`, `h-down`.

## C. The counter

**Files:** `overview/VisitLine.tsx` becomes `src/components/news/NewsCounter.tsx`; `operations/{HandoverBand.tsx,handover.ts}`; `src/pages/{Overview,Operations}.tsx`; their tests; `tests/e2e/operations.spec.ts`; `wiki/use/roles.md`, which quotes "Mark as read".

**Produces:** `useNews(): News` with the text of `handoverText`, the newest issues and `markSeen`, which G uses for the two other places.

1. **`useNews`** from what the band and the line read today. `HandoverLine` and `HandoverBand` go: no dead code.
2. **The counter** and its window, on both pages. "Mark as read" becomes "Mark as seen" everywhere, the toast of a failure included.
3. **The missing source** and the store that has not answered, as the spec says.

**Tests to write:** nothing new shows nothing; 1, 10 and 150; a viewer reads the counts and no text of a note; a source missing with news and without; the store silent; "Mark as seen" empties both pages, sends one mark at a time, and says why it failed; no visit gives the last 24 hours; a site that sends no action names no return; the page does not move when the answer comes.

**Pictures:** `v-3-one`, `v-3-ten`, `v-3-many`, `v-3-missing`, `v-3-1440`, `v-3-390`.

## D. The height

**Files:** `src/config.ts`; `overview/{overviewChoices.ts,DisplayButton.tsx,NeedsCard.tsx}`; a new `overview/useFittingRows.ts`; the settings files of A; `tests/e2e/display.spec.ts`; `wiki/configure/tiles.md`.

1. **The setting** takes `auto`, the new default. `NeedsRowsChoice` in Display is a component of its own, for W2.
2. **`useFittingRows`.** The choice of the number is a pure function of the heights measured, tested alone. The hook measures in a layout effect, so nothing jumps on screen, and only when the spec says so.
3. **The tests of `display.spec.ts`** on what is past the fold go on for 5 and 10, and gain the browser window: 2560x1270 with Auto leaves 0 px.

**Tests to write:** the function on heights that fall, then stay flat; 5 at least and 10 at most; fewer rows than the window holds; one column; a phone; a resize; a row that comes while the page is open changes nothing; a choice of 5 kept before the change; the five looks of the tiles at 2560x1270.

**Pictures:** `h-auto`, `h-1920`, `h-1440`; `d-menu`.

## E. The bell

**Files:** `src/data/{model.ts,feed.ts}`; `src/live/index.ts`; `src/sim/index.ts`; `src/app/Notifications.tsx`; their tests; `tests/e2e/` for the Director's stop of Prometheus; `wiki/use/index.md`.

**Produces:** `Notification.kind` gains `'service'`, with `services: SourceId[]`.

1. **The feed** compares the services that are down from one snapshot to the next, from the rule of B. A service counts from its first answer, as the alerts and the jobs do: the first snapshot of a live site is made before any answer, so it cannot be the start. It takes the reads it needs into `Observed`.
2. **A login blocked or refused** makes every read fail. `src/live/index.ts` knows it and tells the feed, which then neither starts nor ends an outage.
3. **The demo** gives its feed the world, and adds the failure of a stopped Prometheus afterwards (`snapshotOf`, `noteUnread` in `src/sim/index.ts`). The feed needs that failure, and the alerts must still follow the world.
4. **The line and the toast.** A viewer's bell keeps `alert` and `service`, without Loki. A line on Loki alone does not show for them.
5. **The end of an outage** has a line only if its start had one, and says how long it lasted.

**Tests to write:** one missed read, no line; two, one line; the return; two services in the same snapshot, one line; an outage at the start, on a live site whose first read fails; a blocked login, then a good one: no line; the host list alone: no line; old data; a viewer and Loki; the sound and the browser notifications say nothing; a reset and a step back of the Director; the limit of 40 lines; a live site through `src/live/` with a stand-in that stops.

**Pictures:** `be-down`, `be-back`, `be-viewer`, `be-toast`.

## F. The 24 hours

**Files:** `src/config.ts`; `src/data/{promql.ts,range.ts,source.ts}`; `src/live/queries.ts`; `src/sim/{world.ts,promEval.ts,index.ts}`; a new `overview/ServicesDay.tsx`; the settings files; `wiki/configure/`, `wiki/use/index.md`.

1. **The setting** `overview.serviceJobs`: a job name or null for each of the four, checked like the other label values.
2. **The question**, written in `promql.ts`, the one place that writes PromQL. The job names are escaped as a regex and as a string: a name with a dot, a quote or a backslash is a test.
3. **The demo** plays `up` for the three default jobs. The world keeps only the time of the present stop of Prometheus: it has to keep the past ones too, of the last day. Loki has no job by default, so its line says "No history": it differs from the pictures, whose marks were an example.
4. **The marks**: a pure function from the series to 48 states, gray included.
5. **The window.** Without the services of the management nodes, which are F2.

**Tests to write:** nothing asked before the window opens, and nothing after it closes; a job that is not there; a hole in one series, a hole in all; Prometheus down with marks and without; Operation and Slurm; a seventh service in the list keeps the page as it is; the lab, with its real Prometheus.

**Pictures:** `sv-ok`, `sv-down`, `sv-thanos`, `sv-viewer`, `sv-390`.

## F2. The services of the management nodes

**Files:** `src/config.ts` and the settings files (`overview.serviceHosts`), `overview/ServicesDay.tsx`, a parser of the output of the check in `src/data/`, `wiki/configure/`, `wiki/use/index.md`.

The line under the 24 hours, for operators. The state of each service is in the output of `ssh_check_services`, which `watchHosts` reads one host at a time: only while the window is open, and for 4 hosts at most. A service down on one of them is red, with the name of the host.

**Tests to write:** all well, one down on one host; a host with no such check; an output that is not understood gives no line and no green mark; no setting; a viewer; nothing read before the window opens.

**Pictures:** the last line of `sv-ok` and `sv-390`.

## G. The choice in Profile

Waits for its larger drawings. **Files:** `src/app/preferences.ts`; `src/pages/{Profile.tsx,profile/NewsSection.tsx}`; `src/components/news/{NewsBanner.tsx,BellNews.tsx}`; `src/app/Notifications.tsx`; `src/pages/{Overview,Operations}.tsx`.

`Preferences.news`: `counter` (default), `banner`, `bell`. A value that is not known gives the default. The drawings follow the theme. The three are radio buttons in cards of our own, with their sentences read out: `OptionPicker` keeps its drawings far too small (`wiki/develop/cosmos.md`, `OptionCard`).

**Tests to write:** each choice on both pages, and never two places at once; the number on the bell; the banner closes and comes back only with something new; a choice kept, then "Clear browser data"; the keyboard; a phone.

**Pictures:** `v-2-one`, `v-2-ten`, `v-2-many`, `v-2-1440`, `v-2-390`, `v-5-ten`. Those of Profile: to come.

## H. The style of the node map

Waits for its approval. **Files:** `overview/{Kpis,ChartTile,TileBar}.tsx`, `overview/tileParts.ts`, `src/components/nodeMapStyle.ts`.

The colors of a tile and of its bar come from the preset, and a shape beside the name says the state. **Pictures:** `cb-page`, `cb-ordinary`, `cb-calm`, `cb-contrast`, `cb-light`, once approved.

## W1. The registry

**Files:** a new `overview/widgets/registry.ts`, `src/pages/Overview.tsx`, `overview/{MapCard,LoadCard,HappenedCard}.tsx`.

The three cards of today become entries, and the page draws its lines from the registry. Nothing changes on screen: `make test-screens` proves it.

**Tests to write:** every id is there once and has its words; a widget whose need is not met is on no line; one that is hidden mounts nothing and asks nothing.

## W2. The drawer

Waits for its mockup. **Files:** `overview/DisplayButton.tsx`, a new `overview/DisplayDrawer.tsx`, `src/config.ts`, `src/app/keptChoice.ts`, the settings files, `tests/e2e/display.spec.ts`, `wiki/{configure/tiles.md,use/index.md}`.

It takes `TilesColorChoice` and `NeedsRowsChoice` as they are, and the two lines left by the bump of Cosmos. The widgets of today are the only ones to show or hide at that point, and their lines the only ones to move: the drawer is useful alone.

## W3 to W6. The widgets

Each adds a component in `overview/widgets/`, its entry, its forms, its drawing, its tests at 20, 488 and 10,000 hosts, and its part of `wiki/use/index.md`.

| PR  | Pictures                             | To watch                                                                                                                                                                                                                     |
| --- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W3  | `c-1-*`, `c-2-*`, `c-empty`          | 2,400 jobs waiting: counted once a snapshot, not once a render. A viewer gets the totals                                                                                                                                     |
| W4  | The same                             | A plan that has started; one that ends after the 7 days; two at the same hour; the time zone of the reader, for the days too; no reason for a viewer                                                                         |
| W5  | The same                             | One pull request for the three: they share their lists. A long node set (24 characters at most, then a count). 214 racks not OK                                                                                              |
| W6  | The same, `c-storage2`, `c-nometric` | `kpis.storageUsed` and `kpis.storageFree` in `config.ts` and `wiki/configure/tiles.md`; `/relay/prometheus` is already open to a viewer; several series for one mountpoint; a share over 1; the demo plays four file systems |

Where they go on the page: `l-1`, `l-2`, `l-3`, `l-4`, `l-swap`, `l-1920`, `l-390`.

## Risks

| Risk                                                                                              | What stops it                                                                                                                                              |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Firing alerts" is orange all year on a site that always has a warning, and nobody looks any more | The wiki says how to silence or ignore one, and `tilesColor: "alerts"` or `"none"` is one key                                                              |
| A site's colors change with an upgrade                                                            | The table of the spec, a test for each row, and the first line of the changelog                                                                            |
| The word says OK while a read fails                                                               | One function decides for the word, the banner and the bell                                                                                                 |
| The page jumps while it settles its rows                                                          | Measured before it is painted, and a test that records each height                                                                                         |
| A bell or a banner for nothing                                                                    | The second failed read, no line before a first answer, and a test for each false alarm: the tab that comes back, the machine that wakes, the blocked login |
| Two people do not see the same page                                                               | The first lines cannot be hidden or moved. "Back to the site's choice" is one click                                                                        |
