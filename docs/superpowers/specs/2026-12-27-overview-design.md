# The Overview: name the faults first

Status: approved by the maintainer on 2026-12-27, on a mockup, then again the same day on the mockup redrawn with the 50 px rows of the tables spec. Section 9 lists what that changed. The redrawn one is the reference of every pull request. Issue: #123.

The Overview counts before it names. At 2560x1440, fifteen tiles come before the first card. On a laptop, the first screen names no fault. When rack r05 loses power in the demo, the issues tile reads the same words before and after: "5, of 8 issues, oldest 3 h (svc4)".

An admin who arrives in the morning asks, in this order: what is broken, and is someone on it; what changed since last night; does the compute run; is the infrastructure fine; is what I read fresh. The page answers in that order.

## Goals

1. The faults and their nodes are on the first screen, at 1440x900 too.
2. One fact has one place on the page.
3. Red means that someone should look now. A cluster of 488 hosts with one compute node down is not red.
4. The page also holds for a viewer, and on a site without Slurm, Operation, GPUs, Loki or BBUI's store. It shows no empty card there.
5. At 2560x1440 the whole page fits on one screen on an ordinary day.

Not goals: moving, resizing or hiding cards; a new table design; a new query or a new route of the relay; any change to the sidebar's watch list, to the map and its layers, or to Operations.

## What the maintainer chose

| Question | Answer |
|---|---|
| What takes the big place | "What needs someone", the list. The map goes beside it |
| How the list counts | One row per cause |
| The tiles | Six numbers. Compute turns red from 5 % of the nodes down, a value each site can set; infrastructure from the first host in error |
| Events and actions | One card, "What happened" |

The first answer also approved three things written under it: the sources become one line of dots at the top right, the time range moves to the charts' card, and "Back in production today" and "Planned, next 7 days" become words in place of tiles.

Moving and resizing the cards is a separate discussion. To leave it open, each card reads its own data and takes nothing from the card beside it. Only `Overview.tsx` knows the grid.

## 1. The page

For an operator, from top to bottom:

1. **Header.** "Cluster overview", then "atlas, 488 hosts". The sources are on its right.
2. **"Since your visit"**, the line of today, moved above the tiles. A site without the store has no such line.
3. **Six tiles.**
4. **What needs someone** beside the **Cluster map**.
5. **Load and power** beside **What happened**.

| Window | Columns | Tiles | List |
|---|---|---|---|
| 2200 px and more | Two, 3/5 and 2/5 | Six in a row | All six columns |
| 1880 to 2199 px | Two, 3/5 and 2/5 | Six in a row | No Last update |
| 1400 to 1879 px | One, same order | As `KpiGrid` puts them | All six columns |
| 640 to 1399 px | One | As `KpiGrid` puts them | No Last update |
| Under 640 px | One | Two by two | Six rows of two lines |

The widths are the window's, read by the hook of the tables spec. The boxed container of Customize caps the app at 1440 px, so a wider window counts as 1440 there. At 1920 px the list is about 940 px wide. With Last update, What would keep 116 px, which is the chip and one letter.

## 2. The sources, in one line

A dot and a name each, in the order of today's tiles. The dot says whether the source answers and is fresh. It never says that a host is in error.

| Dot | When | Words after the name |
|---|---|---|
| Green | It answers and its data is fresh | None |
| Amber | Its data is older than three refresh periods | "old data" |
| Red | It does not answer | "no answer" |
| Red | It answers with an error, refuses the account, or is not at its address | "error" |
| Hollow | It has never answered, and no failure counts yet | "no data yet" |
| Hollow | The site has no such pack | "not installed" |
| Hollow | The site has no such tool | "not configured" |
| Hollow | Loki, for a viewer | "for operators only" |

- When several are true, the first of these wins: not installed, not configured, for operators only, no answer, error, no data yet, old data.
- Colour is never alone: anything but green has its words.
- A tooltip, on hover, on focus and on a tap, keeps what the tiles say today: the text of the source, the age of its data, its refresh period and its version, or the sentence of its failure.
- `SourceBanner` still says on every page what has gone quiet.
- The buttons of the tiles go. The sidebar has the pages and the tools.

## 3. The six tiles

| Tile | Value | Under it | Colour | Leads to |
|---|---|---|---|---|
| Issues, nobody on it | 5 | "of 8 issues. 5 nodes, oldest 3 h (svc4)" | Amber above 0 | Now, on Detected |
| Compute nodes in production | 442 / 448 | "1 down, 5 drained" | Red from 5 % down | Slurm; Hosts for a viewer |
| Infrastructure nodes OK | 39 / 40 | "io07 in error (fn_storage)" | Red from the first in error | Hosts, on the nodes that are not OK; all of them when there is none |
| Jobs | 116 running | "44 pending" | Never | Slurm; nothing for a viewer |
| CPU allocated | 80.7 % | "of the Slurm CPUs" | Never | Nothing |
| GPU allocated | 68.4 % | "of the Slurm GPUs" | Never | Nothing |

**Compute** is every host that Slurm knows. In production means idle, mixed or allocated, as on the Slurm page. It is red when the nodes down reach the site's threshold, 5 % by default: 23 of 448, not 22. A drained node does not count, since someone drained it, unless Slurm no longer hears it and it is not in maintenance: the on_fail action of a site drains the nodes of a rack that falls, and they are down all the same. It is never amber for its count.

**Infrastructure** is every other host. No group name is in the code, so the rule holds on any site. A host in maintenance or in an unknown state is not OK, but does not turn the tile red. Under the number:

| Hosts not OK | Line |
|---|---|
| None | "all OK" |
| One in error | "io07 in error (fn_storage)" |
| Several in error | "3 in error: io07, login3, svc4". Past three names, "5 in error: io07, login3, svc4 and 2 more" |
| None in error | "1 in maintenance, 2 in an unknown state", the zeros left out |
| Some in error, others not OK either | The line of the errors, then the others: "io07 in error (fn_storage). 2 in an unknown state" |

**Jobs** come from the text of the Slurm pack's summary, "…, 116 running, 44 pending jobs". Every role reads the summary, on the demo and on a live site. The other routes that know the jobs, the pack's `/api/hosts` and slurmrestd, are of the operator level. While the pack cannot read Slurm, its text says why in place of the counts, and the tile reads "Stale" with that text.

**CPU and GPU** lose their curve, which is in Load and power.

**The threshold** is a setting of the site, one for Compute and for "Hosts OK". Infrastructure does not follow it.

| | |
|---|---|
| Key of `config.json` | `overview.downRedPercent` |
| Default | 5, on the demo and on a live site |
| Accepted | A whole number from 1 to 100, or the same as a string of digits |
| Refused | Anything else, 0 included. 5 is used, and the banner says "overview.downRedPercent must be a whole number from 1 to 100" |
| Settings on a live site | Read only, in the Pages card: "Overview turns red at", "5 % of the nodes down" |
| Settings on the demo | The same line, in Pages, which the admin can change for their browser |
| Environment variable | None, as the thresholds of Operations: a site mounts its own template |

The browser reads the key, as every key of `config.json`. The server serves the file and does not know it.

What a site lacks:

| Site | Tiles |
|---|---|
| No Slurm | Compute, Jobs, CPU and GPU go. Infrastructure becomes "Hosts OK", over all hosts, red when those in error reach the same threshold: with the compute nodes in it, one in error is an ordinary day |
| No GPU | GPU goes, as today |
| No pack at all | Compute, Infrastructure, Jobs, CPU and GPU go |
| No store | The first tile is "Issues", with "5 nodes, oldest 3 h (svc4)" |

Before Slurm's summary has answered, Compute and Infrastructure both read "No data yet": which host is which is not known. Infrastructure and "Hosts OK" also wait for Supervision, as "Hosts OK" does today: without it no host reads OK, and "0 / 40" would be false. Old Slurm data reads "Stale" in amber on Compute and on Jobs. The rules of today for a failed refresh stay.

"In maintenance", "Back in production today", "Planned", "Firing alerts" and "Power state" are no longer tiles. The maintenances are in the list, the returns in the line of the visit, the plan and the alerts under the list, the power in its chart, the BMCs that do not answer in the list and on the map.

## 4. What needs someone

- The rows of Now, in its default order, without those already back. A rack that falls is one row: "Rack r05 is down", c[129-160] (32, r05).
- The columns, cells and widths of Now's table in the tables spec: Stage, Nodes, Age, What, Who, Last update.
- One line per row at every width from 640 px. What is cut at the end, with its whole text as title. "Also: …", "Silenced until …" and "New" stay in Operations.
- Ten rows at most, six on a phone. Past that, a line says "2 more in Operations". The link of the header says how many there are in all: "All 12 in Operations".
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
- Two charts: "Allocated by Slurm", CPU and GPU in percent on a scale from 0 to 100, and "Power", in kW. Side by side from 640 px, one above the other below. The last values are beside the titles.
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

The sources are a list named "Data sources", and each has its words in its name. The list of faults is a table named "What needs someone". A tile that leads somewhere is one link. The card that scrolls is a named region that the keyboard reaches. axe passes on the page in both themes, on desktop and phone, for both roles.

## 8. Cosmos

Nothing blocks. The line of sources is `HealthDot` and `Tooltip`. `KpiGrid` with `minCardWidth="10rem"` gives two tiles in a row on a phone.

One gap to propose, as the maintainer chose: a compact `ActivityFeed`. Its rows are about 74 px high with a 40 px disc, where the mockup has 48 px and 28 px. Until then the card uses the feed as it is, and shows three rows before its scroll at 2560x1440 in place of five.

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
- **Screenshots:** each pull request against the mockup, at 2560, 1920, 1440 and 390 px.

## Build order

1. The list and the tiles.
2. Load and power.
3. What happened, and the sources in one line.

Each is one pull request that leaves the page whole. They come after #176 and after #263, whose three pull requests all touch the Overview.
