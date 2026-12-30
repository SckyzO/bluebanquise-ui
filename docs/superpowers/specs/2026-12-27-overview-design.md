# The Overview: name the faults first

Status: approved by the maintainer on 2026-12-27, on a mockup, then again the same day on the mockup redrawn with the 50 px rows of the tables spec. Section 9 lists what that changed. The redrawn one is the reference of O1 to O3. The first row, section 3, was approved again on 2026-12-29 on a mockup of its own, the reference of O4. Issue: #123.

The Overview counts before it names. At 2560x1440, fifteen tiles come before the first card. On a laptop, the first screen names no fault. When rack r05 loses power in the demo, the issues tile reads the same words before and after: "5, of 8 issues, oldest 3 h (svc4)".

An admin who arrives in the morning asks, in this order: what is broken, and is someone on it; what changed since last night; does the compute run; is the infrastructure fine; is what I read fresh. The page answers in that order.

## Goals

1. The faults and their nodes are on the first screen, at 1440x900 too.
2. One fact has one place on the page.
3. Red means that someone should look now. A cluster of 488 hosts with one compute node down is not red.
4. The page also holds for a viewer, and on a site without Slurm, Operation, GPUs, Loki or BBUI's store. It shows no empty card there.
5. In a window of 2560x1440 the whole page fits on one screen at 488 hosts, on an ordinary day, and with Bars when rack r05 is down too. Mixed, which is higher, scrolls by 27 px. In a browser that is not in full screen, the window is about 1,300 px high and the page scrolls, as it did before O4.

Not goals: moving, resizing or hiding cards; a new table design; a new query or a new route of the relay; any change to the sidebar's watch list, to the map and its layers, or to Operations.

## What the maintainer chose

| Question | Answer |
|---|---|
| What takes the big place | "What needs someone", the list. The map goes beside it |
| How the list counts | One row per cause |
| The tiles | Six numbers, then a chart in each (section 3). Compute turns red from 5 % of the nodes down, a value each site can set; infrastructure from the first host in error |
| Events and actions | One card, "What happened" |

The first answer also approved three things written under it: the sources become one line of dots at the top right, the time range moves to the charts' card, and "Back in production today" and "Planned, next 7 days" become words in place of tiles.

Moving and resizing the cards is a separate discussion. To leave it open, each card reads its own data and takes nothing from the card beside it. Only `Overview.tsx` knows the grid.

## 1. The page

For an operator, from top to bottom:

1. **Header.** "Cluster overview", then "atlas, 488 hosts". On its right, the sources, then the "Display" button.
2. **"Since your visit"**, the line of today, moved above the tiles. A site without the store has no such line.
3. **Six tiles.**
4. **What needs someone** beside the **Cluster map**.
5. **Load and power** beside **What happened**.

| Window | Columns | Tiles | List |
|---|---|---|---|
| 2200 px and more | Two, 3/5 and 2/5 | Six in a row | All six columns |
| 1880 to 2199 px | Two, 3/5 and 2/5 | Six in a row | No Last update |
| 1400 to 1879 px | One, same order | Six narrow ones in a row, three above 1,000 hosts | All six columns |
| 640 to 1399 px | One | Three in a row | No Last update |
| Under 640 px | One | Two by two | Six rows of two lines |

The widths are the window's, read by the hook of the tables spec. The boxed container of Customize caps the app at 1440 px, so a wider window counts as 1440 there. At 1920 px the list is about 940 px wide. With Last update, What would keep 116 px, which is the chip and one letter.

## 2. The sources, in one line

A dot and a name each, in the order of today's tiles. The dot says whether the source answers and is fresh. It never says that a host is in error.

| Dot | When | Words after the name |
|---|---|---|
| Green | It answers and its data is fresh | None |
| Amber | Its data is older than three refresh periods | "old data" |
| Red | It does not answer | "no answer" |
| Red | It answers with an error, refuses the account, is not at its address, or is a Slurm pack that could not read Slurm | "error" |
| Hollow | It has never answered, and no failure counts yet | "no data yet" |
| Hollow | The site has no such pack | "not installed" |
| Hollow | The site has no such tool | "not configured" |
| Hollow | Loki, for a viewer | "for operators only" |

- When several are true, the first of these wins: not installed, not configured, for operators only, no answer, error, no data yet, old data. A tool that BBUI reads twice gives the failure of the read its text comes from, or a refusal when it has one.
- Colour is never alone: anything but green has its words.
- A tooltip, on hover, on focus and on a tap, keeps what the tiles say today: the text of the source, the age of its data, its refresh period and its version, or the sentence of its failure.
- `SourceBanner` still says on every page what has gone quiet.
- The buttons of the tiles go. The sidebar has the pages and the tools.

## 3. The first row: a chart in each tile

O1 gave the page six numbers with no chart. On 2026-12-29 the maintainer asked for a chart in every tile, not in one or two, and for the CPUs and the GPUs in one tile, since Load and power draws both. What they chose, on three rounds of mockups:

| Question | Answer |
|---|---|
| The look at the start | Bars: a cut bar under each number, with its legend |
| The other looks | Bars compact, Rings, Rings compact, Mixed, in one list |
| CPU and GPU | One tile, two numbers, each with its own bar |
| The order | By priority: what calls for someone, what everybody depends on, the compute nodes, the work |
| A phone | Compact tiles, the bar without its legend, the numbers open at a touch |
| What a person can change | The look, the color of Firing alerts, the CPU and GPU tile, 5 or 10 rows in the list. Nothing more |
| Load and power | Areas in place of lines, at the same round times |
| The height of the page | Whole at 2560x1440, by taking a little everywhere |

| Tile | Value | Under it | The bar | Color | Leads to |
|---|---|---|---|---|---|
| Issues, nobody on it | 5 | "5 nodes, oldest 3 h (svc4)", "all taken", or "no issue" | Nobody, Taken, Maint. | Amber above 0 | Now, on Detected |
| Firing alerts | 9 | "1 about no host, 1 silenced", or "none silenced" | Critical, Warning, Info | None. Red with a critical one, if the option is on | Alerts |
| Infrastructure OK | 39 / 40 | "io07 in error (fn_storage)" | OK, Error, Maint., Unknown | Red from the first in error | Hosts, on the nodes that are not OK; all of them when there is none |
| Compute in production | 442 / 448 | "6 out of production", "all in production", or "rack r05 is down" | Working, Idle, Drained, Resuming, Down | Red with a whole rack, or from 5 % down | Slurm; Hosts for a viewer |
| Jobs running | 115 | "45 pending" | Running, Pending | Never | Slurm; nothing for a viewer |
| CPU and GPU allocated | 81 % and 68 % | "given to jobs by Slurm" | One bar each, "19 % free" under it | Never | Nothing |

- **The order is the same at every width and in every look.**
- **A state with no node has no part and no word in the legend.** A part is 3 px wide at least, so one node down of 448 shows.
- **The counts of the bar are those of the number.** Nobody, on the bar of the issues, is the value of its tile. The parts of Compute add up to all the nodes of Slurm: Working is mixed and allocated, Drained leaves out the nodes that count as down.
- **A tile with no number has no chart.** "No data yet" and "Stale" stay alone with their reason, and so does "The query failed": a bar beside them would look like an answer.
- **The colors are those of the states** in the default style of the node map, and the marks of the legend have its shapes: a diamond for what is broken, hatched for what someone took out, a hollow circle for what resumes. Idle alone differs: its square is filled, as its part of the bar. A site that draws its map another way keeps these colors here. CPU and GPU have the two colors of Load and power, which are no state.

**Compute** is every host that Slurm knows. In production means idle, mixed or allocated, as on the Slurm page. It is red when a whole rack is down, or when the nodes down reach the site's threshold, 5 % by default, and are at least two: 23 of 448, not 22. A drained node does not count, since someone drained it, unless Slurm no longer hears it and it is not in maintenance: the on_fail action of a site drains the nodes of a rack that falls, and they are down all the same. It is never amber for its count.

**Infrastructure** is every other host. No group name is in the code, so the rule holds on any site. A host in maintenance or in an unknown state is not OK, but does not turn the tile red. Under the number:

| Hosts not OK | Line |
|---|---|
| None | "all OK" |
| One in error | "io07 in error (fn_storage)" |
| Several in error | "3 in error: io07, login3, svc4". Past three names, "5 in error: io07, login3, svc4 and 2 more" |
| None in error | "1 in maintenance, 2 in an unknown state", the zeros left out |
| Some in error, others not OK either | The line of the errors, then the others: "io07 in error (fn_storage). 2 in an unknown state" |

**Firing alerts** counts the alerts that fire, silenced and inhibited ones left out, as the Alerts page and the link under the list do.

**Jobs** come from the text of the Slurm pack's summary, "…, 116 running, 44 pending jobs". Every role reads the summary, on the demo and on a live site. The other routes that know the jobs, the pack's `/api/hosts` and slurmrestd, are of the operator level. While the pack cannot read Slurm, its text says why in place of the counts, and the tile reads "Stale" with that text.

**CPU and GPU** are the numbers of Load and power, in whole percents, and the page asks for them once. A pause of the card stops its curves; the tile stays live. Without a GPU the tile is "CPU allocated", with one bar cut in Allocated and Free. The help that shows the expression of each is beside the curves.

### The five looks

| Look | What it draws | Tiles | Their height at 2560 px |
|---|---|---|---|
| Bars, the start | The bar under the number, over the whole width, then its legend | Six | 190 px |
| Bars compact | The same bar and legend beside the number | Five | 146 px |
| Rings | A ring of 88 px beside the number, its legend under the sentence. CPU is the ring outside, GPU the one inside | Six | 186 px |
| Rings compact | A ring of 56 px beside the number, with its legend | Five | 146 px |
| Mixed | A chart per question, under the number | Six | 219 px |

A compact look has no CPU and GPU tile, except on a phone, where the look changes nothing: with six tiles the chart no longer fits beside the number.

Mixed answers a question of its own in each tile:

| Tile | Chart |
|---|---|
| Issues | Four columns by age: under 1 h, 1 to 4 h, 4 to 24 h, over a day. The count is on each |
| Firing alerts | A column an hour over 24 h: how many alerts fired in it, by severity |
| Infrastructure | A mark a host, by function. A column a rack above 200 hosts |
| Compute | A column a rack, cut by state. A column a node with two racks or fewer and up to 200 nodes, an island above 40 racks, or a function group where there is no island. A run of 32 names counts as a rack where there is none |
| Jobs | Running and pending over 24 h, two curves on one scale from zero |
| CPU and GPU | The two bars of Bars |

The two charts over 24 h come from Prometheus. The jobs are two expressions that a site can change, `kpis.jobsRunning` and `kpis.jobsPending`, `sum(slurm_jobs_running)` and `sum(slurm_jobs_pending)` by default. The alerts are its own `ALERTS` series, less those of `alerts.ignore`. A column counts the alerts that fired at any time in its hour, and the last one is the hour that ends now. A silenced alert fires all the same for Prometheus, so it is in these columns and not in the number: the text of the chart says "silenced ones included". An hour when Prometheus did not run is a hole, not zero alerts. Prometheus says that it ran by scraping itself; on a site where it does not, every hour without an alert is a hole. With Mixed alone, that is a question a minute for the alerts, and two every 4 minutes for the jobs, the step of a day: the curves can end 4 minutes before the number of the tile, which comes from the pack. Until the answer comes, after a failure, and when a source has fewer than two points in 24 h, the tile draws the bar of Bars. With less than a day of history, the missing hours stay empty.

### The height of the page

The tiles of Bars are 44 px higher than those of O3, which filled a window of 2560x1440 to the pixel. The page takes them back, and the maintainer chose this over a scroll and over charts of 130 px:

- The rows of the page are 20 px apart in place of 24, at every width. This is for the Overview alone: the other pages keep 24 px, and so do two cards side by side here.
- The charts of Load and power are 158 px high in place of 186.
- A tile keeps no empty line under its legend, whose words are 8 px apart. The four states of Compute hold on one line at 2560 px, so the row does not move when a rack falls.

At 10,000 hosts the legend of Compute takes two lines at 2560 px, and the page scrolls by 38 px at 2560x1440, by 49 px with Mixed and by 16 px with Rings. The compact looks fit (all measured on the large demo).

### The widths

| Window | Bars, Rings, Mixed | Compact looks |
|---|---|---|
| 2200 px and more | All in one row, the ring of Rings beside the number | All in one row, with the legend |
| 1880 to 2199 px | All in one row, the ring under the number. A smaller number above 1,000 hosts | All in one row, no legend |
| 1400 to 1879 px, up to 1,000 hosts | All in one row, narrow tiles with no icon and a smaller number | The same, no legend |
| 1400 to 1879 px, above 1,000 hosts | Three in a row | Three in a row, no legend |
| 640 to 1399 px | Three in a row, the ring beside the number | Three in a row, no legend |
| Under 640 px | Two by two, narrow, always the bar and no legend | The same |

- A narrow row needs five tiles at least: a site with four or fewer keeps the wide ones, in one row. Where six tiles go three in a row, four go two by two.
- The last row shares its width between its tiles.
- 1,000 hosts is the limit of the map, `maps.marksMax` once a site can set it.
- A narrow tile has a short label where the long one takes two lines, which would put its number lower than the others: "Compute" and "CPU, GPU allocated".
- On a phone the look makes no difference: every tile has its bar. The labels are short there: "Issues", "Infra OK", "Compute", "Allocated". So is the line of the issues: "nobody on it, 3 h".

Where a tile has no legend, an arrow in its corner opens it under the bar, for that tile alone. It is a button beside the link, 44 px on a side, since a link cannot hold a button. The rest of the tile stays a link. CPU and GPU has no arrow: its two numbers are on it.

Where the list starts, in px from the top of the window, measured at 488 hosts on the page of O3 with the prototype of the tiles:

| Window | O3 | Bars | Rings | Bars compact | Rings compact |
|---|---|---|---|---|---|
| 2560x1440 | 425 | 457 | 453 | 413 | 413 |
| 1920x1080 | 425 | 475 | 501 | 409 | 457 |
| 1440x900 | 587 | 469 | 457 | 393 | 429 |
| 390x844 | 795 | 771 | 771 | 771 | 771 |

At 1440 px, six rows of the list are on the first screen where four were. At 390 px the prototype had the button beside the sources and not beside the title: the list may start a little higher.

### The "Display" button

It is at the end of the title's line, after the sources. On a phone it stays beside the title, and the sources go under it. It opens a panel:

| Line | Values | Start |
|---|---|---|
| Charts in the tiles | Bars, Rings, Mixed, then Bars compact and Rings compact below: five cards, each with a small drawing of the look (section 8, SckyzO/cosmos#844) | Bars |
| "Color the Firing alerts tile", "Red when a critical alert fires" | On, off | Off |
| "CPU and GPU tile", "Load and power has both numbers too" | On, off | On |
| "Rows in What needs someone", "5 brings the map and the charts up" | 5, 10 | 10 |

- In a compact look the third line is off and disabled, and says "Not in a compact look". Its own value is kept for the other looks.
- On a phone the panel has no drawings: the look changes nothing there. The other three lines stay, and none is disabled. The list keeps its six rows at most, or five.
- The option on the color is for Firing alerts alone. Issues, Infrastructure and Compute follow a rule of their own; Jobs, and CPU and GPU, have no bad state.
- Each choice applies at once and stays in the browser: "Kept in this browser, for you alone". "Back to the site's choice" forgets the four. When the site changes a value, the choice made against the old one goes, as for the partitions of the Slurm page.

### What a site sets

| Key of `config.json` | Default | Accepted | When it is refused |
|---|---|---|---|
| `overview.downRedPercent` | 5 | A whole number from 1 to 100 | "overview.downRedPercent must be a whole number from 1 to 100" |
| `overview.downRedRack` | true | true or false | "overview.downRedRack must be true or false" |
| `overview.tilesLook` | `bars` | `bars`, `bars-compact`, `rings`, `rings-compact`, `mixed` | "overview.tilesLook must be bars, bars-compact, rings, rings-compact or mixed" |
| `overview.cpuGpuTile` | true | true or false | "overview.cpuGpuTile must be true or false" |
| `overview.alertsRed` | false | true or false | "overview.alertsRed must be true or false" |
| `overview.needsRows` | 10 | 5 or 10 | "overview.needsRows must be 5 or 10" |

A refused value takes the default, and the banner says so. A number and a boolean may come as a string, as the other keys. The first two are for Compute and for "Hosts OK"; Infrastructure follows neither. The last four are where the "Display" button starts. Settings shows the six in Pages: read only on a live site, and to try on the demo. The browser reads them: the server serves the file and does not know them. None has an environment variable, as the thresholds of Operations. `cpuGpuTile` has no effect with a compact look, and no banner says so.

### What a site lacks

| Site | Tiles |
|---|---|
| No Slurm | Compute, Jobs, CPU and GPU go. Infrastructure becomes "Hosts OK", over all hosts, red by the same two rules as Compute, on the hosts in error: with the compute nodes in it, one in error is an ordinary day |
| No GPU | "CPU allocated" alone in the last tile |
| Every host is a node of Slurm | No Infrastructure |
| No pack at all | Issues and Firing alerts stay |

Before Slurm's summary has answered, Compute and Infrastructure both read "No data yet": which host is which is not known. Infrastructure and "Hosts OK" also wait for Supervision: without it no host reads OK, and "0 / 40" would be false. Old Slurm data reads "Stale" in amber on Compute and on Jobs. Firing alerts waits for Alertmanager. The rules of today for a failed refresh stay.

"In maintenance", "Back in production today", "Planned" and "Power state" are no tiles. The maintenances are in the list and on the bar of the issues, the returns in the line of the visit, the plan and the alerts under the list, the power in its chart, the BMCs that do not answer in the list and on the map.

## 4. What needs someone

- The rows of Now, in its default order, without those already back. A rack that falls is one row: "Rack r05 is down", c[129-160] (32, r05).
- The columns, cells and widths of Now's table in the tables spec: Stage, Nodes, Age, What, Who, Last update.
- One line per row at every width from 640 px. What is cut at the end, with its whole text as title. "Also: …", "Silenced until …" and "New" stay in Operations.
- Ten rows at most, or five as the "Display" button says; six on a phone, or five. Past that, a line says "2 more in Operations". The link of the header says how many there are in all: "All 12 in Operations".
- No sort, no filter, no button. A click on a row opens its issue in Operations, where the actions are. The nodes are a link of their own, as in Now.
- With no row: "Nothing needs anyone". While what Now reads has no fresh data, the empty list says so with Now's words, never that nothing is wrong.
- A viewer reads what Now gives a viewer: no reason, no note.
- It asks for no detail of the hosts in maintenance, as the tiles today. On a live site the step of a maintenance may then be missing.

Under the list, up to three links. One with nothing to say is not there:

| Link | Leads to |
|---|---|
| "9 alerts fire, 1 of them about no host" | Alerts |
| "3 nodes in an unknown state: c[301-303]" | Hosts, on them |
| "Next plan: Sat 08:00, rack r02 firmware (32 nodes)" | Planned |

The second is new. Those nodes are gray on the map, and Now does not list them. It waits for the packs as the tiles do, and a site with no pack never has it. When the alerts could not be refreshed, the first says so. A viewer reads the plan without its reason. The Firing alerts card goes, for a viewer too: the Alerts page has every alert.

## 5. Load and power

- One card, with the time range and Pause in its header, since only this card follows them.
- Two charts, drawn as areas: "Allocated by Slurm", CPU and GPU in percent on a scale from 0 to 100, and "Power", in kW. Side by side from 640 px, one above the other below. The last values are beside the titles.
- The axis is that of a host's Metrics: a label every 5 minutes over 30 minutes, at round times, and no label twice on the night the clocks change.
- The expression, the "Simulated" badge and the errors are per query. When the GPU query fails, the CPU line stays and the error names the GPUs.
- Without Slurm, the power takes the whole card. Without GPUs, the first chart has one line.

## 6. What happened

One card replaces Activity and Recent actions. Today the errors and the maintenances are in one, the power-offs and the drains in the other.

**What it lists.** The events of the snapshot's feed, and the jobs of the Operation and Slurm packs, newest first, in one list. A job says its action, its nodes, its pack, who asked for it, its reason and its result. A failed one is red. A running one says on how many nodes it runs: a real pack gives no progress before the end.

**One line per fact.** The same action can come from several places:

| Action | Comes as | What shows |
|---|---|---|
| Drain, resume, power, boot | A job of the pack, and an audit line | The job, which has the result |
| Maintenance, acknowledge, note | Audit lines, and on the demo Supervision's events | Supervision's events of the same kind, when each host of the line has one within 10 s, else the audit line, drawn as that event |
| Probe | An audit line, and on the demo a job | The audit line, "Probe now" |
| Refused or failed request | An audit line | The audit line, in red |

The packs write the id of the job in the message of the audit line: "Job d405bbf2-…, reason: why", checked on the logs of the real packs. That id pairs the two. The `job` field of the line does not: it is Automation's header, empty for BBUI. A line whose job has left the pack's list stays. Supervision keeps no list of its jobs on a real site, so its jobs on the demo are left out, and both sites show the same card.

**Everything or Actions,** in the header. Actions are the jobs, the audit lines, and Supervision's acknowledges, maintenances and notes. The choice is kept with the preferences. The preference "Recent actions" goes, and a stored value is ignored.

**Many nodes.** The events of one kind on many hosts are one row, as today. So are the audit lines of one action by one person: a real pack writes one line per node, each with a job of its own. Two people never share a row. The list stops at 30 rows.

**How far back.** Loki gives 24 hours of audit lines, where a pack keeps its jobs for days. With Loki, the card stops at 24 hours for everything, and says "The last 24 hours" under its title. BBUI keeps the 1000 newest audit lines: past that, the card goes back to the oldest of them and says "The last 1000 pack events". Without Loki, it has the jobs the packs keep.

**What a site lacks:**

| Site | Card |
|---|---|
| Loki, or the jobs of a pack, not answered yet | What has come, then "No answer yet from Loki.", or from the pack |
| No Loki | The jobs alone, no filter, and "Actions of the Operation and Slurm packs. The events need Loki." |
| No Operation, no Slurm | The events alone, no filter |
| None of the three | No card: Load and power takes the width |
| A viewer | No card, as both are operator cards today: Load and power takes the width |

In two columns the card is as high as the charts beside it and scrolls inside. In one column it grows with the page.

## 7. Accessibility

The sources are a list named "Data sources", and each has its words in its name. The list of faults is a table named "What needs someone". A tile that leads somewhere is one link, and the arrow that opens its numbers is a button beside it, named "Numbers of Firing alerts", which says whether it is open. The card that scrolls is a named region that the keyboard reaches. axe passes on the page in both themes, on desktop and phone, for both roles.

The charts of the tiles are drawings: a screen reader skips them and reads their numbers in words, in the name of the link, whether the legend shows or not. No number is in a color or in a tooltip alone:

| Chart | What a screen reader reads | What the pointer adds |
|---|---|---|
| Bar and ring | "Critical 5, Warning 3, Info 1" | Nothing: the legend, or the arrow, has it |
| CPU and GPU | "CPU 81 %, GPU 68 %" | Nothing |
| Issues by age | "Under 1 hour 3, 1 to 4 hours 4, 4 to 24 hours 2, over a day 1" | The states of a column |
| Alerts by hour | "Alerts that fired in each of the last 24 hours, silenced ones included: 14 at most, 9 now" | The hour and the counts of a column |
| Compute by rack | The numbers of the bar | "r05: 30 working, 2 down" |
| Infrastructure by host | The numbers of the bar | "io07, error" |
| Jobs over 24 h | "Running, 98 to 131 over 24 hours. Pending, 20 to 71" | Nothing |

The panel of the "Display" button is a dialog named "Display". Escape and a click outside close it, and the focus goes back to the button. The five looks are one radio group: the arrow keys follow the order of the cards. "Back to the site's choice" is a button, disabled while nothing is kept.

## 8. Cosmos

Nothing blocks. The line of sources is `HealthDot` and `Tooltip`.

The first row uses `KpiCard`, `Popover`, `OptionPicker`, `Toggle` and `SegmentedControl`. Its charts are drawn in BBUI, as small pure components:

| Component | Why it does not do here |
|---|---|
| `ProgressBar` with `segments` | No color for Idle, Info or a GPU, no least width for a part, and marks of one shape in its legend. A tile that is a link would read it as a progress bar |
| `DonutChart` | Its legend is always there, and it writes a total in the hole. It is made for 280 px, not for 88 |
| `Sparkline` | One series, and the tile of the jobs has two |

`OptionCard` names its radio by its label alone, so a screen reader never says the line under it, and its slot of 40 px is narrower than the drawings. SckyzO/cosmos#844 asks for both. Until then the group has that text as its description, and the drawings run out of the slot. This and the three lines above go to `wiki/develop/cosmos.md`.

What happened is an `ActivityFeed` of size `sm`, whose rows are 48 px high with a 28 px disc, as in the mockup.

## 9. What 50 px changed in the mockup

- The rows are 50 px in place of 40 to 42, so the list is 90 px higher. The page is 1422 px high and still fits a 2560x1440 screen.
- The columns follow Now's new order: Nodes and Age come before What, and the count comes before the rack.
- Age is always a duration, for a maintenance too: "5 h", where it said "since 03:00".
- The map card is as high as the list, with an empty band under the map at 2560 px.
- A row on a phone is 67 px. Six rows, as before.
- Last update leaves between 1880 and 2199 px, which the first mockup did not show.
- For a viewer, Loki reads "for operators only".

## Tests

- **Unit:** the rack scenario, where the first tile and the first row change when r05 falls; the colour of Compute at 22 and 23 nodes down of 448, and with another threshold; each value of the setting, refused ones included; Infrastructure with a host in no `fn_` group; each site of the tables above; a viewer's rows and plan without a reason; each state of a source, by its words; the axis on the night of the clock change; each row of the table of section 6.
- **End to end:** the first screen at 1440x900 names a fault; no sideways scroll at 390 px; the page at 2560x1440 fits; the columns end together; a click on a row opens its issue.
- **axe:** as section 7.
- **Lab:** a drain sent to the pack is one row, with its author; a viewer's browser asks for no route of the operator level.
- **The first row:** each look at each width of section 3; each tile without its source; a choice kept, forgotten, and dropped when the site changes its value; the questions to Prometheus, counted.
- **Screenshots:** each pull request against the mockup, at 2560, 1920, 1440 and 390 px.

## Build order

1. The list and the tiles.
2. Load and power.
3. What happened, and the sources in one line.
4. The first row, in two pull requests: Bars, then the "Display" button with the other looks.

Each of the first three is one pull request that leaves the page whole. They come after #176 and after #263, whose three pull requests all touch the Overview.
