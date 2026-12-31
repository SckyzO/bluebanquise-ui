# The top of the Overview, and its widgets. Implementation plan

**Goal:** The Overview fits in a browser window, says in one word that the services answer, shows at a glance what is wrong, and takes the widgets that each person chooses.

**Spec:** `docs/superpowers/specs/2026-12-31-overview-widgets-design.md`. Issues #531 and #532. Read it whole before a pull request: the rules, the words and the limits are there, and this plan does not repeat them.

**Tech Stack:** TypeScript, React, Cosmos, Vitest, Playwright. No new dependency.

**Pictures:** `.superpowers/sdd/2026-12-31-overview-cards/shots/` of the batch worktree (local, git-ignored). They were taken from the demo at 2560x1270, the phone ones at 390x844. Each pull request compares its own screens with the ones named here, at the same size, before it merges.

## The pull requests

Each one is the work of one session. "Outside" is what it waits for that is not in this plan: #537 (the first-seen times), #538 (the refresh of a live page), #539 (part A), and the bump to Cosmos 0.23.0.

### Issue #531, the top of the page

| PR  | Title                                                          | Waits on | Outside                                                                                                                                                                                                         |
| --- | -------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A   | `feat(overview): fill the tiles with the color of their state` | Nothing  | It is #539, which merges after #537: both change `wiki/use/index.md`                                                                                                                                            |
| B   | `feat(overview): say in one word that the services answer`     | Nothing  | Nothing. Whoever merges second takes the text of the other: `wiki/use/index.md` with #537 and #539, `wiki/install/live-site.md` and `wiki/run/troubleshooting.md` with #537, `src/live/index.test.ts` with #538 |
| C   | `feat(overview): count what is new beside the title`           | B        | #537, which changes the words of "How old, and what is new" and `src/pages/operations/`                                                                                                                         |
| D   | `feat(overview): fit the list to the window`                   | A, C     | #539, for its settings files                                                                                                                                                                                    |
| E   | `feat(app): say in the bell when a service stops answering`    | B        | #538, for `src/live/index.ts`                                                                                                                                                                                   |
| F   | `feat(overview): show the last 24 hours of the services`       | D, E     | Nothing more                                                                                                                                                                                                    |
| F2  | `feat(overview): show the services of the management nodes`    | F        | Nothing more                                                                                                                                                                                                    |
| G   | `feat(profile): choose where the news shows`                   | C, E     | Nothing more: its cards are our own with both versions of Cosmos                                                                                                                                                |
| H   | `feat(overview): give the tiles the style of the node map`     | A        | #539, then the bump: it changes `TileBar.tsx`, `tileParts.ts` and `tileRows.ts` too                                                                                                                             |

A and B run side by side, then C and E, then D and G, then F, then F2: D and F share the settings files, E and F the simulator's source. H can run beside B, C or E: they have no file in common but the wiki. The last one to merge ends #531.

### Issue #532, the widgets

| PR  | Title                                                    | Waits on | Outside                                                    |
| --- | -------------------------------------------------------- | -------- | ---------------------------------------------------------- |
| W1  | `refactor(overview): list the widgets of the page`       | D, G     | Nothing more                                               |
| W2  | `feat(overview): take the lines of the page from config` | W1, F2   | Nothing more                                               |
| W2b | `feat(overview): choose the widgets in a drawer`         | W2, H    | The bump, which leaves it two lines of `DisplayButton.tsx` |
| W3  | `feat(overview): add the Slurm queue`                    | W2b      | Nothing more                                               |
| W4  | `feat(overview): add the planned maintenances`           | W3       | Nothing more                                               |
| W5  | `feat(overview): add my nodes and the racks to look at`  | W2b      | #537, whose `src/data/signals.ts` has the issues it lists  |
| W6  | `feat(overview): add the storage`                        | W3       | Nothing more                                               |

W1 to W2b wait for the parts of #531 whose files they change again: G for the page, F2 for the settings, H for the tiles.

W3 brings the forms, the first widget that has two. W5 has none, so it can run beside W3. W4 and W6 then run side by side: they share one line of the registry and one of `forms`. The last one to merge ends #532.

## The files they share

| File                                                      | A   | B   | C   | D   | E   | F   | G   | H   | W1  | W2  | W2b |
| --------------------------------------------------------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `src/config.ts`                                           | x   |     |     | x   |     | x   |     |     |     | x   |     |
| `src/app/keptChoice.ts`, `overview/overviewChoices.ts`    | x   |     |     | x   |     |     |     |     |     |     | x   |
| `overview/DisplayButton.tsx`                              | x   |     |     | x   |     |     |     |     |     |     | x   |
| `overview/TilesColorChoice.tsx`                           | x   |     |     |     |     |     |     | x   |     |     | x   |
| `src/pages/settings/`, but for `SettingsSection.tsx`      | x   |     |     | x   |     | x   |     | x   |     | x   |     |
| `overview/Kpis.tsx`, `ChartTile.tsx`                      | x   |     |     |     |     |     |     | x   |     |     |     |
| `src/pages/Overview.tsx`                                  |     | x   | x   |     |     |     | x   |     | x   | x   |     |
| `overview/useFittingRows.ts`                              |     |     |     | x   |     |     |     |     |     | x   |     |
| `overview/LookThumb.tsx`                                  |     |     |     |     |     |     |     | x   |     |     | x   |
| `tests/e2e/display.spec.ts`                               | x   |     |     | x   |     |     |     | x   |     |     | x   |
| `src/sim/index.ts`                                        |     |     |     |     | x   | x   |     |     |     |     |     |
| `src/data/outages.ts`                                     |     | x   |     |     | x   |     |     |     |     |     |     |
| `src/app/Notifications.tsx`                               |     |     |     |     | x   |     | x   |     |     |     |     |
| `overview/NeedsCard.tsx`                                  |     |     |     | x   |     |     |     |     |     |     |     |
| `src/pages/Operations.tsx`, `operations/HandoverBand.tsx` |     |     | x   |     |     |     | x   |     |     |     |     |
| `wiki/configure/tiles.md`                                 | x   |     |     | x   |     | x   |     |     |     | x   |     |
| `wiki/use/index.md`                                       | x   | x   | x   | x   | x   | x   | x   | x   |     |     | x   |

`overview/` is `src/pages/overview/`, `operations/` is `src/pages/operations/`. F2 touches the files of F. W3, W4 and W6 add their form to `src/config.ts` and `overview/overviewChoices.ts`.

**With the bump to Cosmos 0.23.0.** It changes three of these files: `overview/TileBar.tsx`, `tileParts.ts` and `tileRows.ts`, which H waits for. It leaves two lines of `DisplayButton.tsx` to W2b (the look of its button, and the hidden words of the look picker): the drawer replaces that menu. From 0.23.0 an open panel or tooltip is in the browser's top layer and is mounted again each time it opens. So a test looks a panel up after it opens it, and never keeps the element from before: this holds with both versions.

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
6. **Display and Settings.** The switch becomes "Colored tiles": None, Alerts, All, with "Red, orange or green, by their state". In Display it is a component of its own, `TilesColorChoice`, that W2b moves as it is.

**Tests to write:** the four rows of "The sites that run already"; each cell of the table of the tiles; info alone is green; a drained node is not orange; Alertmanager silent gives no color to its tile, and "Issues" orange with a number and none without; a failed read missed once keeps the color; `alerts` leaves three tiles as they are; the Colorblind-safe preset leaves the four as they are; axe on the filled tiles in the four themes and on a day of each color.

**Pictures:** `t-all`, `t-alerts`, `t-ordinary`, `t-info`, `t-calm`, `t-lost`, `t-light`, `t-390`; the switch in `d-menu` and `d-menu-390`.

## B. The services, in one word

**Files:** `overview/SourcesLine.tsx` becomes `ServicesLine.tsx`; `overview/sourceState.ts`; `src/app/{SourceBanner.tsx,Shell.tsx}`; `src/data/outages.ts`; `src/pages/Overview.tsx`; their tests, `src/pages/{Overview.test,Overview.live.test}.tsx`, `src/live/index.test.ts` and `tests/e2e/phone.spec.ts`; `lab/tests/browser/outage.spec.ts`, which waits for "Showing its last data."; `wiki/install/{start,live-site}.md` and `wiki/run/troubleshooting.md`, which quote the banner and its color.

**Produces:** `servicesOf(snapshot, role, tools): Service[]` with `{ id, name, state: 'ok' | 'old' | 'down' | 'waiting', since, lost }`, used by the word, the banner, E and F. `LOST: Record<SourceId | 'inventory' | 'jobs' | 'board', string>`: the banner names three reads that are no service.

1. **`servicesOf`**, from `sourceState` and the inputs that `SourcesLine` makes today. Not installed, not configured, not allowed: not in the list. One place decides what is down, so the word and the banner cannot differ. Today they do: `outagesOf` reads each read on its own and leaves a refusal out, `sourceState` has one failure a service and says "error" for `notRead`. The spec settles each case.
2. **The word** and its window with the plain list. While a service is well, it has one line, as in the picture. One that is down, old, refused or awaited has a gray line under it: the reason, and what it costs. The version of a pack, its refresh period and its last text are read nowhere any more, and the code that made them goes.
3. **The banner.** It gains the red and the amber looks, the sentence and "The 5 others answer". Old data now shows a banner too.
4. **Its place on the Overview**, under the title. The shell leaves it to that page.

**Tests to write:** 6, 5 for a viewer, fewer on a site without a pack or without Loki; the first answers awaited; one missed read changes nothing, two do; a refusal at once, in its own words; `notRead`; an answer BBUI cannot read; a source that never answered; the host list alone, with no "others answer"; **a tab hidden for 10 minutes, then shown: no banner before a new answer**; a machine that wakes; old and down together, the worst leads; one banner on each page, never two; a refused and a blocked login come first; three services on three lines, four on one; what a screen reader hears once; the keyboard opens and closes the window and the focus comes back.

**Pictures:** `s-A-ok`, `s-A-old`, `s-A-down`, `s-A-open`, `s-A-1440`, `s-A-390`, `h-down`.

## C. The counter

**Files:** `overview/VisitLine.tsx` becomes `src/components/news/NewsCounter.tsx`; `operations/{HandoverBand.tsx,handover.ts}`; `src/pages/{Overview,Operations}.tsx`; their tests; `tests/e2e/operations.spec.ts`; `wiki/use/roles.md`, which quotes "Mark as read".

**Produces:** `useNews(): News` with the text of `handoverText`, the newest issues and `markSeen`, which G uses for the two other places. It takes `NowData` as an argument: the bell is above `NowDataProvider`, which only the Overview has.

1. **`useNews`** from what the band and the line read today. `HandoverLine` and `HandoverBand` go: no dead code.
2. **The counter** and its window, on both pages. "Mark as read" becomes "Mark as seen" everywhere, the toast of a failure included.
3. **The missing source** and the store that has not answered, as the spec says.

**Tests to write:** nothing new shows nothing; 1, 10 and 150; a viewer reads the counts and no text of a note; a source missing with news and without; the store silent; "Mark as seen" empties both pages, sends one mark at a time, and says why it failed; no visit gives the last 24 hours; a site that sends no action names no return; the page does not move when the answer comes.

**Pictures:** `v-3-one`, `v-3-ten`, `v-3-many`, `v-3-missing`, `v-3-1440`, `v-3-390`.

## D. The height

**Files:** `src/config.ts`; `overview/{overviewChoices.ts,DisplayButton.tsx,NeedsCard.tsx}`; a new `overview/useFittingRows.ts`; the settings files of A; `tests/e2e/display.spec.ts`; `wiki/configure/tiles.md`.

1. **The setting** takes `auto`, the new default. `NeedsRowsChoice` in Display is a component of its own, for W2b.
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

**Files:** `src/app/preferences.ts`; `src/pages/Profile.tsx`; a new `src/pages/profile/NewsSection.tsx`; new `src/components/news/{NewsBanner.tsx,BellNews.tsx}`; `src/app/{Notifications,Shell}.tsx`; `overview/nowData.ts`; `src/pages/{Overview,Operations}.tsx`; `src/pages/profile/BrowserDataTab.tsx`; `src/pages/settings/SettingsSection.tsx` (the icon of the card); `src/pages/profile/PreferenceSections.test.tsx`, `src/app/preferences.test.ts`, `tests/e2e/operations.spec.ts`; `wiki/use/index.md` ("Profile", and "How old, and what is new").

1. **The preference.** `Preferences.news`: `counter` (default), `banner`, `bell`. A value that is not known gives the default. "Reset my preferences" puts it back with the others, and says so. "Clear browser data" leaves it.
2. **The banner and the bell's part**, on the `useNews` of C. One place shows at a time, on both pages. The bell shows on every page, so its part reads `useOperations` in the shell, with `watch: false`, and only with the choice "Bell". On the Overview, `NowDataProvider` then takes the one from above: the issues of 10,000 hosts are not made twice.
3. **The cards.** Three real radio buttons in cards of our own, with the words of the spec. `OptionPicker` gives a drawing 40 px of height, in Cosmos 0.23.0 too. The drawings are SVGs in the colors of the theme, `aria-hidden`, as wide as their card.
4. **The gap in Cosmos** goes in `wiki/develop/cosmos.md`, in the line of `OptionCard`: no room for a large drawing.

**Tests to write:** each choice on both pages, and never two places at once; the number on the bell; the banner closes and comes back only with something new; a choice kept after a reload, then "Reset my preferences"; the bell on the Hosts page; nothing computed for the bell with another choice; a stored value that is not known; the arrows of the keyboard, and what a screen reader hears of a card; a phone, one card under the other; axe on the tab, in the light and the dark themes.

**Pictures:** `v-2-one`, `v-2-ten`, `v-2-many`, `v-2-1440`, `v-2-390`, `v-5-ten`; in Profile, `pr-2560` and `pr-390`.

## H. The style of the node map

**Files:** `overview/{Kpis,ChartTile,TileBar,TileRing,TileMarks,TileColumns,TileCurves,mixedCharts,LookThumb,TilesColorChoice}.tsx`, `overview/{tileParts,mixed}.ts` and their tests; a new `overview/tileStyle.ts`; `src/pages/settings/labels.ts` (`TILES_COLOR_WORDS`); `tests/e2e/{axe,display}.spec.ts`; `wiki/configure/look.md` ("Node map style"), `wiki/use/index.md`, `wiki/develop/cosmos.md`.

1. **`tileStyle.ts`**, pure and tested alone: for a preset and a state, the fill (or none), the border and the shape; for a preset and a tone, the color and the mark of a part. It is a table of its own, after the approved pictures, and not `presetLook`: the part of a bar is filled where the map has a hollow or a hatched mark. With Colorblind-safe and High contrast, a test holds the color of an error and of a node that is OK to those of the map. Shapes only has its own grays.
2. **The bars, the rings, the charts and the legends** take their colors from it. `TONE_COLOR` stays for BlueBanquise, and stays as it is wherever something that is not a tile reads it.
3. **The fill.** `useFill` of part A no longer gives null for another preset. A tile that is not filled keeps its `intent` of today in the colors of the style, and has none with Shapes only. `KpiCard` has no orange intent for the critical of Colorblind-safe: the tile takes `danger` and its own values of the red variables, set on that tile alone. That gap goes in `cosmos.md`.
4. **The shape** goes in `labelTrailing`, which already holds the room of the arrow of a compact tile: both have to fit, at 390 px too.
5. **The words** of "Colored tiles", in Display and in Settings.

**Tests to write:** each cell of the table of the spec; a tile with no sure number has no shape; `alerts` and `none` in each style, with a rack down and with "Stale"; an edited state changes no tile; a personal style wins over the site's; a change of style applies at once; the shape in words for a screen reader, once; the five looks in each style; axe on the four states in the three styles, dark and light, at 1440 and 390 px. **With BlueBanquise nothing changes on screen:** `make test-screens` proves it.

**Pictures:** `cb-page`, `cb-ordinary`, `cb-calm`, `cb-light`, `cb-contrast`, `cb-shapes`. High contrast and Shapes only in a light theme have none: their pictures wait for a look before the merge.

## W1. The registry

**Files:** a new `src/components/widgetLines.ts`; new `overview/widgets/{registry.ts,WidgetLine.tsx}`, `src/pages/Overview.tsx`, `overview/{LoadCard,HappenedCard}.tsx`; `wiki/develop/architecture.md` (how to add a widget).

"Load and power" and "What happened" become entries, and the page draws its second line from the registry, with the need of `useHasHappened`. The ids and their places are in `widgetLines.ts`, without React: `src/config.ts` reads them in W2, and the registry, whose cards import the config, would close a loop. An entry has only what this part reads: its id, its need and its component. The words and the drawing come with the drawer, the forms with the first widget that has two. Nothing changes on screen: `make test-screens` proves it.

**Tests to write:** every id is there once; the places of a line, from one widget to four, at 2560, 1440, 1000 and 390 px; a widget whose need is not met leaves its room; one that is on no line mounts nothing and asks nothing.

## W2. The lines in `config.json`

**Files:** `src/config.ts`; `src/components/widgetLines.ts`; `overview/{useFittingRows.ts,allocated.ts}`; `overview/HappenedCard.tsx`; `src/pages/Overview.tsx`; `src/pages/settings/{ReadOnlySettings.tsx,labels.ts}`; their tests, `src/app/configOverrides.test.ts`; `wiki/configure/tiles.md`.

**Produces:** `OverviewConfig.map: boolean` and `OverviewConfig.widgets: Line[]`, and in `widgetLines.ts` how a line is read, checked and cut.

1. **The two keys**, with a problem in the banner for each fault of the spec. The ids that are known are those built at that time.
2. **The page without the map:** the list takes the whole width.
3. **Auto** counts the lines and the map among the choices that settle the number of rows again.
4. **What is not shown asks nothing:** `AllocatedProvider` asks for the CPUs and the GPUs of any site with Slurm. It now asks while "Load and power" or their tile shows.
5. **"What happened"** scrolls beside another widget and has its own height alone, at each width. Today it scrolls from 1880 px only, and always there.
6. **Settings** says the two values in words. The demo's admin tries others in Display, so the form has no field for them (my call).

**Tests to write:** each row of the table of the faults; an empty list; a file without the keys gives the page of today; "Load and power" with two others is full, with three it is cut; no map at each width, and Auto without it; "What happened" alone at 2560 px and beside a small widget at 1440 px; the card and the tile, shown or not, in their four combinations, and what is asked; a live site and the demo read the same file.

**Pictures:** none. Without the keys, the page is that of today: `make test-screens` proves it.

## W2b. The drawer

**Files:** `overview/DisplayButton.tsx`, which keeps only the button; a new `overview/DisplayDrawer.tsx`; `overview/widgets/registry.ts` (the words, the drawings); `src/components/widgetLines.ts` (the moves); `src/app/keptChoice.ts` and `overview/overviewChoices.ts`, with their tests; `overview/{LookThumb,TilesColorChoice}.tsx`; `overview/DisplayButton.test.tsx`, `tests/e2e/{display,sizes}.spec.ts`, `tests/pictures/pictures.spec.ts`; `wiki/{use/index.md,configure/tiles.md}`.

1. **The moves**, in `widgetLines.ts`, pure: a step of a widget, a step of a line, add, take off, whether an arrow has somewhere to go. The prototype has a version to look at, not to copy: `lines.ts`, in `prototype/src-proto/` of the folder of the mockups.
2. **The drawer:** the `Drawer` of Cosmos with `withBackdrop={false}`, but on a phone, and `initialFocus="title"`. The button is a `Button` with `aria-expanded`: the classes that copy its look go, and so do the hidden words of the look picker, which 0.23.0 reads out.
3. **The look of the page** moves as it is: the look picker, `TilesColorChoice`, the CPU and GPU tile, `NeedsRowsChoice`. The old menu goes whole.
4. **The focus, the scroll and the words** for a screen reader, as the spec says.
5. **The choice of the browser**, for the lines and for the map, under two keys of their own in `CHOICE_KEYS`. `useKeptChoice` takes a list of offered values: the lines, kept as text, need a check in its place.
6. **At that point** the widgets are "Load and power" and "What happened", with the map to hide: the drawer is useful alone, and "Not on the page" is there only when it holds one.

**Tests to write:** the moves: inside a line, onto a line of its own, into the next one, past a full one, at both ends, with "Load and power" of two places; a move and its opposite give back the same lines; an addition never joins "Load and power"; a widget not offered survives a change, then a change of role; "Back to the site's choice" gives back every point, and is off when there is nothing to give back; the whole of it with the keyboard alone, with the focus checked after each step, a line that moves, an addition on an empty page and the way back to the site's choice included; several widgets not offered at once; Escape; what a screen reader hears; the page behind takes a click while the drawer is open, and the panel of a rack opens above it; a phone; a reload; the site changes its lines, and the choice of the browser goes; a kept text that is broken; "Clear browser data"; axe at 1440 and 390 px, dark and light.

**Pictures:** `dr-start`, `dr-1`, `dr-page`, `dr-1440`, `dr-390`, `dr-light`. They have the widgets of W3 to W6, so W2b compares the frame and the rows, and each of the next ones its own row. `dr-2` and `dr-cut` are the variant that was not chosen.

## W3 to W6. The widgets

Each adds a component in `overview/widgets/`, its entry with its words and its drawing, its forms, its row in the drawer, its tests at 20, 488 and 10,000 hosts, and its part of `wiki/use/index.md`. Hidden at first, it asks nothing until somebody adds it: each has a test for that.

W3 also brings `overview.forms` to `src/config.ts`, to the browser, to the drawer and to `wiki/configure/tiles.md`: each fault of the spec is a problem, the check of the unknown keys knows the new object, and the choice of a form stays when its widget is taken off, then added again.

| PR  | Pictures                             | To watch                                                                                                                                                                                                                     |
| --- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W3  | `c-1-*`, `c-2-*`, `c-empty`          | 2,400 jobs waiting: counted once a snapshot, not once a render. A viewer gets the totals                                                                                                                                     |
| W4  | The same                             | A plan that has started; one that ends after the 7 days; two at the same hour; the time zone of the reader, for the days too; no reason for a viewer                                                                         |
| W5  | The same                             | One pull request for the three: they share their lists. A long node set (24 characters at most, then a count). 214 racks not OK. `rackRows` puts a rack in maintenance before one with an error: sorted again                |
| W6  | The same, `c-storage2`, `c-nometric` | `kpis.storageUsed` and `kpis.storageFree` in `config.ts` and `wiki/configure/tiles.md`; `/relay/prometheus` is already open to a viewer; several series for one mountpoint; a share over 1; the demo plays four file systems |

On the page: `dr-page`, `l-1920`, `l-390`, and `l-swap` with "Load and power" and "What happened" hidden. `l-1` to `l-4` were taken before the lines were settled: they show the widgets, not their places.

## Risks

| Risk                                                                                              | What stops it                                                                                                                                              |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Firing alerts" is orange all year on a site that always has a warning, and nobody looks any more | The wiki says how to silence or ignore one, and `tilesColor: "alerts"` or `"none"` is one key                                                              |
| A site's colors change with an upgrade                                                            | The table of the spec, a test for each row, and the first line of the changelog                                                                            |
| The word says OK while a read fails                                                               | One function decides for the word, the banner and the bell                                                                                                 |
| The page jumps while it settles its rows                                                          | Measured before it is painted, and a test that records each height                                                                                         |
| A bell or a banner for nothing                                                                    | The second failed read, no line before a first answer, and a test for each false alarm: the tab that comes back, the machine that wakes, the blocked login |
| Somebody hides a widget and forgets it                                                            | "Not on the page" lists it, and "Back to the site's choice" is one click                                                                                   |
| Two people do not see the same page                                                               | The tiles and "What needs someone" cannot be hidden or moved. "Back to the site's choice" is one click                                                     |
