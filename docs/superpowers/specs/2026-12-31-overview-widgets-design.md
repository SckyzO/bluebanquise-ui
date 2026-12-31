# The top of the Overview, and its widgets

The Overview says too much when all is well and too little when something breaks, and it does not fit in a browser window. This is the design of #531 (the top of the page) and of #532 (the widgets). The plan is `docs/superpowers/plans/2026-12-31-overview-widgets.md`.

The mockups are in `.superpowers/sdd/2026-12-31-overview-cards/` of the batch worktree (local, git-ignored): `page1-montree.html`, `page2-montree.html`, and the pictures in `shots/`, which the plan names for each pull request. I approved both pages on 2026-12-31. "My call" marks what I settled while writing, without a question. "Not approved yet" marks what waits for a third page.

## Decided on 2026-12-31

| Question                    | Answer                                                                                                   |
| --------------------------- | -------------------------------------------------------------------------------------------------------- |
| The services                | One word while all is well, a banner when one breaks, and the last 24 hours at a click on the word       |
| What is new since the visit | A counter beside the title. In Profile, a banner or the bell instead, each with a sentence and a drawing |
| Colored tiles               | The four tiles that have a state, filled, on by default                                                  |
| The height                  | As many rows as the window holds, 5 to 10, by default                                                    |
| An outage in the bell       | A line when a service stops answering, one when it is back                                               |
| The new cards               | Called widgets, hidden at first, four a line, on as many lines as needed                                 |
| Two forms of a widget       | Both offered. Slurm queue and Maintenances start with form 2                                             |
| My nodes and the racks      | Three widgets: "My nodes", "Racks to look at", and "My nodes and racks"                                  |
| The cards of today          | They become widgets too and stay on the page, "Load and power" included                                  |
| "Display"                   | It opens a drawer in place of its small menu, with the order of the lines. Its look is not approved yet  |

## Part 1: the top of the page (#531)

### The services

**The word.** At the top right of the Overview, a mark and "6 services OK". When one is not well: "5 of 6 services OK", with the mark and the color of the worst.

| State | When                                                                                                                                                           | Mark           |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| OK    | It answers, with fresh data                                                                                                                                    | Green check    |
| Old   | It answers, and its data is old: `freshness` says `stale`, judged as "Coming back to the tab" says                                                             | Amber triangle |
| Down  | A failure that `holds`: silent or unreadable twice in a row, or a refusal at once. The Slurm pack that answers but cannot read Slurm (`notRead`) too, as today | Red cross      |

- `sourceState` gives the state and its words. Only those that the site has, that `config.json` names and that the role reads are counted. A viewer has 5 on a site with Loki.
- One that has not answered yet is no fault and no success: until each has answered or failed, the word is "Checking the services" (my call).
- The word is a button. A click opens the window of the services: the plain list first (name, what it does, age of the answer), then the 24 hours, once they are built.

**Coming back to the tab.** A hidden tab reads Alertmanager alone, and shows what it had when it comes back, before the new answers. That data is old by the clock and nobody is at fault. So a pack is judged at `sources[pack].judgedAt` when it is there, and a tool is old only once a read of it has ended since the tab came back or the machine woke. Neither the word nor the banner moves meanwhile.

**While the login is blocked or refused,** every read fails for a reason that is not the services': the word gives way to the banner of the login, and the bell says nothing.

**The banner.** `SourceBanner` already shows on every page. It stays the only one, and gains what no longer works:

> **Prometheus has not answered for 12 minutes.** No charts, no CPU and GPU numbers, and no new alert can fire. · The 5 others answer

- Red for a service that is down, amber for old data. A refused or a blocked login keeps its amber banner, its words and its place before all others.
- One line a service, up to three. Above, one line with every name, as today (my call).
- On the Overview it is under the title, as in the mockup. On the other pages it stays where it is.
- "The 5 others answer" shows only when the silent one is among the services counted.
- **Its first words follow the failure,** as `outageText` does today: "has not answered", "has given no answer BBUI can read", or the pack's own sentence when it refuses a good login. A tool that refuses the read or the question (403, 400, 422) did answer: `refusalText` says it, "Your account cannot read Loki." (my call: it has no banner today).
- "Showing its last data." goes: the sentences under it say what may be out of date. For a source that has never answered since the page opened, "No data from it yet." takes the place of a sentence that says "may have changed since".
- A screen reader hears what happened once. The age stays out of the announced part, as today.

| Service                 | What it costs                                                    |
| ----------------------- | ---------------------------------------------------------------- |
| Supervision             | The checks and the maintenances may have changed since.          |
| Operation               | The power states and the BMCs may have changed since.            |
| Slurm                   | The node states and the jobs may have changed since.             |
| Alertmanager            | The alerts and the silences may have changed since.              |
| Prometheus              | No charts, no CPU and GPU numbers, and no new alert can fire.    |
| Loki                    | No logs, and What happened misses the events of the packs.       |
| The cluster's host list | New hosts do not show.                                           |
| slurmrestd              | The lists of jobs may have changed since.                        |
| BBUI's store            | Who is on what may have changed since, and nothing can be saved. |

The last three are not in the count, but the banner names them today and goes on (their sentences are my call).

**The 24 hours.** One line a service: its icon, its name, 48 marks of half an hour, the age of its last answer. A service that is not well has its sentence under its name. The window has room for more: a seventh service, Thanos for example, adds a line and moves nothing on the page.

- The measure is `up` in Prometheus, one question for all: `min by (job) (min_over_time(up{job=~"…"}[30m]))`, a point every 30 minutes over 24 hours. It is asked when the window opens and never before.
- A site names its scrape jobs in `overview.serviceJobs`. The defaults are the names of the reference configuration (`lab/reference/`): `bluebanquise_supervision`, `alertmanager`, `prometheus_master`. The role makes the last one by itself, the site adds the first to its exporters, and the one of Alertmanager is a proposal. Loki has none by default. The wiki says what to add to Prometheus.
- The job of Supervision reads the pack's exporter, so its marks say that the exporter was up, not that the pages of the pack answered. The wiki says so.
- **Operation and Slurm have no history: nothing measures them.** Their line says "No history: nothing measures it". So does a service with no job, or whose job gives no series.
- Green: up the whole half hour. Red: down for a part of it. Gray: no sample, so not known. When every line lacks the same half hour, Prometheus itself was down: its own line is red there, the others gray (my call).
- The last mark follows the present: red while the service is down now.
- While Prometheus is down, the window keeps the marks it had. With none, it says "No history while Prometheus does not answer".
- A viewer sees the same, and "Loki: for operators only".
- Under the lines, the services of the management nodes (slurmctld, httpd, sshd), as the check `ssh_check_services` of Supervision last said, with no past. BBUI has them only by reading the check of each of these hosts, which a viewer may not do: the line is for operators. A site names the hosts in `overview.serviceHosts`, a node set with no default, and without it there is no line (my call). It comes in a pull request of its own.

BBUI does not ask Thanos today: it only has its link. A real seventh line needs its address and is not part of this.

### The bell

| Rule                            | What happens                                                                                                                       |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| When                            | With the banner: at the second failed read in a row. About 20 s for Alertmanager, 30 s for Prometheus, a minute for the packs      |
| Text                            | "Prometheus does not answer", then what it costs. A red mark                                                                       |
| Back                            | "Prometheus answers again", then "After 12 minutes without an answer." A green mark. Only if its outage had a line                 |
| Old data                        | The amber banner, no line in the bell                                                                                              |
| Several at once                 | One line with their names. The host list, slurmrestd and BBUI's store have the banner and no line, and so does a refusal (my call) |
| A blocked login                 | No line, neither for the outage nor for the return                                                                                 |
| At the start                    | A service has a line only once it has answered since the page opened. One already down when it opens has the banner alone          |
| A viewer                        | The same lines, without Loki. Still no job                                                                                         |
| Toast                           | Yes, as for an alert, with the button "See services", which opens the Overview                                                     |
| Sound and browser notifications | No: they stay for the alerts                                                                                                       |

It is the page that watches: an outage while BBUI is closed leaves no line. The wiki says so.

### What is new since the visit

- **Nothing new, nothing shown.** No line, no "Nothing new since your visit".
- **The counter:** "10 new", a filled pill beside the title, on the Overview and on Operations. A click opens the list: "New since 10 Dec 17:00", the six newest issues with their nodes, their title and their age, "4 more issues", then the counts that are not issues, each with its link.
- **It counts** what the band of Operations counts today: new issues, returns to production, notes, maintenances started. Both pages take it from `handoverText`, so they never say it two ways.
- **"Mark as seen"** replaces "Mark as read" and does the same thing: it moves the visit. The two pages empty together. Opening or closing BBUI still does not end a visit.
- **With no visit yet,** the title is "New in the last 24 hours".
- **When a source is missing** and there is nothing to count, "nothing new" would be false: the pill is amber, "News not known", and its window says why.
- **Before the store has answered,** nothing shows, and the page does not move when it does.
- On Operations, the band under the title goes. Its link "See what changed" is at the bottom of the list, as "All of it in Operations".

**The choice.** In Profile, Preferences, "New since your visit", first on the tab: Counter (default), Banner or Bell. It holds for both pages and stays in the browser.

| Choice  | Where                                                                                                                                  |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Counter | Beside the title                                                                                                                       |
| Banner  | Under the title, across the page: the three newest by name, the rest as counts, a cross that marks as seen. It adds a line to the page |
| Bell    | At the top of the bell's panel, on every page. Its counts add to the number on the bell                                                |

Each choice has a large drawing of the page with the place in blue, and two sentences. The drawings shown were too small: the larger ones are not approved yet.

### The colored tiles

| Tile                                | Red                                                | Orange                                                                    | Green                           |
| ----------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------- |
| Issues, nobody on it                | Never                                              | One or more                                                               | None                            |
| Firing alerts                       | A critical one                                     | A warning, and no critical                                                | Info alone, or none             |
| Infrastructure OK, Hosts OK         | As today: `counts.red`                             | A host in error that does not make it red, or a host in an unknown state  | The rest, maintenances included |
| Compute in production               | As today: `downRedPercent`, `downRedRack`          | A node down. A drained node is not enough, or it would be orange all year | The rest                        |
| Jobs running, CPU and GPU allocated | No color: many jobs or few is neither good nor bad |                                                                           |                                 |

- The whole tile takes the tint: `KpiCard` with `variant="tinted"` and the intent. The bars and the legend stay readable. A full color was shown and refused.
- **No color without a sure number.** A tile with "No data yet" or "Stale", or whose number comes from a read that fails (`holds`), has none. Alertmanager silent is never green.
- **Prometheus silent, no green** for "Firing alerts" and "Issues, nobody on it": without it, or with an alert that never reached Alertmanager, their number is a minimum. Red and orange stay.
- **One exception, "Issues, nobody on it".** With a source missing, its number is a minimum, and its line says what is missing. One or more is still orange. None is no color, never green.
- The number and the words already say what the color says.
- An alert that is silenced, inhibited or ignored in `config.json` does not count, as today.

**The setting.** `overview.tilesColor`: `all` (default), `alerts`, or `none`. In Display: "Colored tiles", None, Alerts, All.

- `alerts`: only "Firing alerts" is filled. The others look as they do today.
- `none`: every tile looks as it does today with `alertsRed` off. The red border of a rack that is down stays: it was never part of this choice.

**The sites that run already.** The colors turn on with the upgrade, and the changelog says it first. `alertsRed` is in no release: only a site built from `main` can have it. So its value in `config.json` is still read, and nothing else is carried over (my call).

| In `config.json`     | After                                            |
| -------------------- | ------------------------------------------------ |
| Neither key          | `all`                                            |
| `"alertsRed": false` | `none`: that site asked for no color             |
| `"alertsRed": true`  | `alerts`: a filled tile in place of a red border |
| Both keys            | `tilesColor` wins                                |

What a person had chosen in their browser for `alertsRed`, or tried in the demo's Settings, is dropped, and they see the site's value. `alertsRed` goes with the first release after the one that brings `tilesColor`.

**The other styles of the node map.** The tiles will follow the style: blue and orange with a shape beside the name for Colorblind-safe, no color for what is fine with High contrast, the shape alone with Shapes only. Not approved yet. Until then, whoever has another preset than BlueBanquise keeps the tiles of today: adding red and green for somebody who chose not to have them would be a step back.

### The height

`overview.needsRows` takes `auto`, the new default, next to 5 and 10. In Display: Auto, 5, 10.

- **Two columns:** the most rows, from 5 to 10, with which the page fits in the window. Fewer rows win nothing once the map is the tallest of its line: the list then has the most rows of that same height.
- **One column:** the page cannot fit. The list ends in the window, with 5 rows at least.
- **A phone** keeps its limit of 6.
- The number of rows is settled before the page is painted. It changes when the window or a choice changes, and once when the first data is there. Never while someone reads because a row came or went.
- A site that wrote 10 or 5 keeps it. A choice kept in a browser was made against the site's value (`useKeptChoice`), so a person who had chosen 5 gets Auto with the new default, as for any change of the site's value.

Measured on the mockup, at 2560x1270, a browser window on a 1440p screen:

| Page                                       | Past the window                          |
| ------------------------------------------ | ---------------------------------------- |
| Today, 10 rows                             | 169 px                                   |
| Today, without the line of the visit       | 111 px                                   |
| Counter and Auto                           | 0, with 7 rows                           |
| The same with the banner of an outage      | 36 px                                    |
| Banner of the news in place of the counter | 40 px                                    |
| 1920x910, any choice                       | It does not fit: the map is taller there |

## Part 2: the widgets (#532)

### What stays fixed

The title, the banner of an outage, the tiles and "What needs someone" cannot be hidden: without them the page could look calm on a bad day. All that is under them is a widget.

### The registry

One list says what each widget is. Adding one adds an entry and its component, and changes neither the page, nor Display, nor the reading of `config.json`.

| Field                       | What it says                                                                                                                                                                            |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                        | In `config.json` and in the browser: `map`, `load`, `happened`, `queue`, `plans`, `mine`, `racks`, `mine-racks`, `storage`                                                              |
| `title`, `words`, `drawing` | For Display                                                                                                                                                                             |
| `width`                     | `wide` or `small`. Four small ones make a line                                                                                                                                          |
| `needs`                     | What it needs of the site and of the role: a missing pack or a role that may not read it takes it out of Display and of the page. A missing setting leaves it there, saying what to set |
| `forms`                     | None, or two with their names. The first is the default                                                                                                                                 |
| `Body`                      | The component                                                                                                                                                                           |

An id that `config.json` names and that BBUI does not know gives a problem in the configuration banner. In a browser it is dropped in silence: a later version may have removed it.

A widget that is hidden asks nothing of any source.

### Where they go

The page is a list of lines. The first one is "What needs someone", with the map beside it. "Load and power" and "What happened" share the next one, as today. The widgets added go four a line under the others, and the last line shares its width. Below 1880 px of window there are two a line, on a phone one.

The order of the lines, and how a person changes it, is the drawer's: not approved yet. The key of `config.json` follows from it, so it is not written here.

Measured with two to four new widgets: the page is 283 to 297 px past a window of 2560x1270, a line of widgets. With four new ones and "Load and power" and "What happened" hidden, all fits.

### The widgets

| Widget             | Form 1                                                        | Form 2                                                 | Default | Source, and its limits                                                                                                                        |
| ------------------ | ------------------------------------------------------------- | ------------------------------------------------------ | ------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Slurm queue        | By reason: how many jobs, up to how long                      | By partition: running, waiting, why, the oldest        | 2       | `snapshot.jobs`, from slurmrestd. A viewer, or a site without slurmrestd, gets the two totals and one sentence that says why there is no more |
| Maintenances       | A list of 4: when, for how long, what, who                    | 7 days across, a bar a plan, 5 at most, a line for now | 2       | `upcomingPlans`. A viewer reads the kind and the nodes, never the reason                                                                      |
| My nodes           | 5 rows: nodes, state, what, age, or how many are ready        |                                                        |         | The rows of Now that are mine. A viewer takes nothing: not offered                                                                            |
| Racks to look at   | 5 racks, the most errors first: a bar of states and its words |                                                        |         | `rackRows`. Not offered where no host has a rack                                                                                              |
| My nodes and racks | 2 rows of the first, 3 of the second                          |                                                        |         | Both. For a viewer, "Racks to look at" alone is offered                                                                                       |
| Storage            | A bar a file system, the fullest first                        | Its curve over 7 days                                  | 1       | Prometheus, by an expression that the site gives                                                                                              |

Each one says so when it has nothing: "No job waits", "Nothing planned in 7 days", "You are on no node", "Every rack is OK". A list that is cut says how many more, with the link.

**Slurm queue.** The common reasons have words beside them: Priority "behind other jobs", Resources "no free node of that size", QOSMaxCpuPerUserLimit "the user is at their limit", BeginTime "starts later". Any other shows as Slurm gives it. Three reasons have a color, the rest share a gray one, and the legend has the numbers.

**Storage.** Two settings: `kpis.storageUsed`, a share from 0 to 1 a file system, and `kpis.storageFree`, optional, the bytes left. Both by the label `mountpoint`. The simplest source is node_exporter on a login node:

```promql
max by (mountpoint) (
  1 - node_filesystem_avail_bytes{fstype=~"lustre|nfs4?"}
    / node_filesystem_size_bytes{fstype=~"lustre|nfs4?"}
)
```

There is no default: which file systems count is the site's to say. Without the first setting, the widget says "Not configured" and names it. Amber from 80 %, red from 90 % (my call). "Full in about 9 days" comes from the slope of the last 7 days, and shows only when it is under 6 months (my call). Four file systems at most, the fullest, then "5 more below 70 %".

## Out of scope

- Dragging or resizing on the page itself, several dashboards, a layout for each width.
- Asking Thanos, and a history of Operation and of Slurm's pack: BBUI's server would have to count them.
- An outage that happened while BBUI was closed.
- The choices in BBUI's store: they stay in the browser, like the others.
