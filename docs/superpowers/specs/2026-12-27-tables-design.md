# Tables: one design, and acting on several hosts

Status: approved by the maintainer on 2026-12-27, on a mockup. Issues: #176 (sections 1 to 9), then #177 (section 10).

The app has 18 data tables, written page by page. They differ in row height, in column widths, in how they write a time, in what a blue name means and in what they do on a phone. Hosts, the longest one, does not say why a host is in error, and offers no action on more than one host.

## Goals

1. Every data table has one look and one behaviour, set in one place.
2. Hosts answers "which hosts, since when, and why" without opening a host.
3. On Hosts, I act on several hosts with the menus, the guards and the dialogs Operations already has.

Not goals: new features in Cosmos's table, saved column layouts, a column picker, new actions, or a change to the rules of an action.

## What the maintainer chose

| Question | Answer |
|---|---|
| Row height | Customize's density on every table, 50 px by default. I had advised 42 px |
| Columns | As wide as what they show, with a Reason column on Hosts |
| Phone | Two lines of text per row |
| Actions on several hosts | At the top of the table, in the selection bar, over a table that scrolls in its frame |

The mockup was redone at 50 px after these answers, and the maintainer accepted what changed with it the same day: the two widths of section 2, the rows per screen of section 9, and the phone's exceptions of sections 6 and 10. It is the reference of every pull request. It fixes the structure and the content, not the pixels: the pages use Cosmos components. Section 9 lists what 50 px changed.

## How it is built

A small folder in the app, `src/components/table/`, holds the defaults and one helper per kind of column: a node, a person, a moment, a duration, nothing to say. A page writes its columns with them, so a new table gets the design, and a change of rule is one edit.

I left two other ways out. Conventions written down and no code: nothing stops the next table from drifting, which is how the 18 came about. Defaults given by Cosmos: the helpers know nodes, claims and states, which Cosmos must not.

## 1. Density

- A table never sets its own density. It follows Customize, as 14 of the 18 do today. The four that are compact in the code lose their `density` prop: Now, the issue panel, the host page's Jobs card and its GPU table.
- A row of one line is about 50 px by default, 42 in Compact and 62 in Comfortable.
- A button or a menu in a row never makes the row higher. It is `size="xs"`, 28 px, with a negative vertical margin.

## 2. Columns

- Each column is as wide as what it shows. One text column takes the rest; Now has two, What and Last update.
- Order: what the row is about, its state, its short facts, then the text. The short facts then read as one block at 2560 px.
- Numbers and durations are aligned on the end side.

| Table | Columns, in order (the flexible one in bold) |
|---|---|
| Hosts | Host, State, For, **Reason**, Supervision, Power, Slurm, Group, Rack |
| Operations, Now | Stage, Nodes, Age, **What**, Who, **Last update**, action |
| Slurm, Partitions | Partition, **States**, Nodes, Allocated, Mixed, Idle, Drained, Down, Unknown |
| Slurm, Out of production | Node, State, Since, For, **Reason**, Resume |
| Slurm, Jobs, running | Job, Name, User, Partition, CPUs, Started, Runtime, **Nodes** |
| Slurm, Jobs, pending | Job, Name, User, Partition, CPUs, Submitted, For, **Reason** |
| A host's Jobs section | As running jobs, with Account after User |
| Actions: Overview, Slurm | When, **Action**, Nodes, Who, Result, Job |
| Actions of a host | When, **Action**, Who, Result, Job |
| Rules | Rule, Now, Nodes, Fires after, Then held, Thresholds, **Measure** |

A pack the site does not have gives no column, and a site with no pack has no State, For or Reason. Groups, the Journal, the issue panel, the plan panel, the host's Jobs card and Drift keep their columns. The GPU table keeps Cosmos's `Table`, for its row of totals.

### The width of the window

Three widths of the window change the columns, 1920, 1600 and 1400 px. They are the same constants for every table. With the boxed container of Customize, which caps the app at 1440 px, a wider window counts as 1440.

| Window | Hosts | Now | Rules |
|---|---|---|---|
| 1920 px and more | All nine columns | One line per row, its facts at the end of What, and Nodes at 12rem | Nodes has its own column |
| 1600 to 1919 px | Same | What on one line, no facts, as the panel has them, and Nodes at 9rem, its count under the set when it does not fit beside it | Same |
| Below 1600 px | Supervision leaves, with its filter | What wraps under its chip, as today, the facts stay in the panel, and Nodes is at 9rem | The nodes stay in the Now cell, as today |
| Below 1400 px | Group leaves too, with its filter | Same | Same |

- State and Reason say what Supervision says in most cases, and the host page says the rest. For whoever has the Groups tab, it still filters on a group, as `?group=` does.
- A column that leaves takes its filter and its sort with it, so no hidden filter shortens the list. They come back empty.
- The search does not depend on the width: it finds a host by its group and by its Supervision state when their columns are not there, so a saved filter gives one list on every screen.
- Reason has 254 px at 1280, 294 at 1440, 286 at 1600 and 1246 at 2560, with the sidebar open and the demo's names. The checkboxes of section 10 take 44 px of it. "Kernel errors (dmesg)" fits everywhere. A longer reason is cut, and its title has it whole.
- Reason is never under 12rem. When the columns need more than the frame, as below 1260 px or with long names, Hosts scrolls sideways in it, as today.
- On Now, the facts and the 12rem of Nodes started at 1600 px until 2026-12-28 (#408). They cut the titles there, so they start at 1920 px. A title too long for its line is still cut, and its title has it whole.
- On Now, "New" shows at every width, and so does the line that says a host's details are old, under the title.
- On a phone all the columns count as present, so every filter is in the Filters button.

### Widths on Hosts

Host and Group are as wide as the longest name of the inventory, between 6rem and 12rem, since a real site has longer names than `c001`. Past 12rem, 19 characters, the name is cut, with its title. The others are fixed: State 9rem, For 6rem, Supervision 10.5rem, Power 8rem, Slurm 8rem, Rack 6.5rem.

### Reason and For on Hosts

- They show on a host whose state is not OK, and are blank on the others.
- They come from the signals behind Operations' Now. The reason is the label of the signal that names the host there: "Kernel errors (dmesg)", "Slurm: drained, IB link flapping", or what the person wrote for a maintenance.
- For counts from that signal's own start (`Signal.since`). When nobody knows it, the cell shows the dash.
- Now's title and age are those of an item, so they can differ: for a group of hosts, for a host with an older signal, and for a plan that ended on a host that still fails.
- With no signal, the first of these that is true gives the reason: "BMC error"; "No data yet from Supervision" while its summary has not been read; "Never probed", when the summary says so; "No fresh data from Supervision", or from Operation or Slurm, when that is what makes the host unknown. Else the cell shows the dash.
- A viewer reads the signal's public label, never a text someone typed. The search and the sort use the reason the reader sees, and no other. On a live site a viewer's browser asks for no host's details, so their For is often the dash.
- On a live site, Hosts reads the details of the hosts in maintenance and of those in error, as Now does, up to the same limit. Past it, a maintenance reads "In maintenance".

## 3. Cells

| Kind | Rule |
|---|---|
| Node, node set | Mono. Blue when it opens something: the host page for one node, `/hosts?nodes=` for several. Plain for whoever cannot open it |
| Count beside a set | "c[129-160] (32, r05)": the count first, then the rack when it names the item |
| State | The common badge everywhere, Power included |
| Moment | `formatWhen`: "08:40", "10 Dec 07:00". The full date is the title |
| Duration | `formatDuration`: "41 min", "2 h 12", "1 d 3 h". Never "2 hours ago". Now's Last update keeps "25 min ago: …", which is that duration in a sentence |
| Person | Avatar and name, "you", or "nobody". The header is Who, but for the user of a job. Now keeps its other wordings: "started by jdoe", "jdoe, on 21 of 32 nodes" |
| Nothing | One muted dash, with a hidden word for a screen reader: "unknown", "none", "no", "not a Slurm node". For and Reason of an OK host are blank |
| Words | CPUs, never Cores. Nodes, never Hosts, except in the Groups table, which counts hosts. Started is a moment, Runtime a duration |

On Hosts the name is the row's link, so it is blue for whoever can open it.

## 4. Sort, search, pages

- With no sort picked, each table keeps its order of today: on Hosts the worst first, then by name.
- A table of the current state sorts on every column but the bars and the actions. Rules sorts on Rule, Now and Fires after, and Groups on Group, Kind and Hosts: their other columns hold several values. A handful of rows in a card or a panel does not: the host's Jobs card, the issue panel, the plan panel.
- A log (the Journal, the actions) stays newest first and does not sort.
- Slurm Jobs gains a sort, a search, and filters on User and Partition.
- The footer shows only when there is more than one page. 50 rows a page on Hosts, 10 in a card or a panel. Now and the Journal keep their 25, and Recent actions its choice of sizes. The issue panel, Partitions, Groups and Rules show every row, as today.

## 5. Frame and header

- A table alone on a page has its own frame. In a card or a drawer it has none, the plan panel's two tables included.
- On Hosts, the table scrolls inside its frame, which ends at the page's bottom padding. The column names and the selection bar stay in view. With few rows the frame is only as high as they are.
- The frame is given at least 30rem: the toolbar, the header and the footer take 150 px of it, which leaves six rows. On a window too low for that, the page scrolls too.
- The frame goes back to its top when the page, the sort, the search or a filter changes.
- The frame applies from 1024 px up, where the app's main area scrolls on its own. Below that the page scrolls, as today.
- It is layout only, no measure in JavaScript: a banner that appears over the page shortens the frame by itself.

## 6. Phone

Below 640 px a row becomes a card of two lines, about 68 px high, with `mobileLayout="cards"`: the cell of the first column draws both lines, and the other columns are hidden there.

| Table | First line | Second line |
|---|---|---|
| Hosts | Name, state | For and reason; on an OK host, its Slurm state and rack |
| Now | Chip, what, and the action | Stage, nodes, age, who |
| Issue panel | Node, Slurm state | Cause, jobs, who |
| Plan panel, nodes | Node, state | Slurm state |
| Journal | What, whole | When, kind, who |
| Out of production | Node, state, and Resume | For, reason |
| Jobs, the three tables | Name, runtime | User, partition, nodes |
| Partitions | Name, count of nodes, drained and down | The bar |
| Actions, the three tables | Action, result | When, nodes, who |
| Rules | Rule, now | Thresholds, fires after, then held |
| Drift | Finding, status | None |

- Each line is one line high, cut at the end. The card opens what has the whole text: the host's page, or the issue's panel.
- Where the card opens something, its lines hold no other link. Where it opens nothing, as a job, its nodes stay a link.
- The Journal's first line wraps, whole. So do both lines of Rules, which has its measure under them, whole too: a rule's card opens nothing, so nothing else has what a cut would hide.
- Groups keeps its tall cards: no other page has a group's probes and arguments.
- The GPU table still scrolls sideways, with its first column in place.

## 7. What this changes in approved designs

- **Operations spec, section 5.** Nodes and Age come before What. From 1600 px a row is one line, but for a long node set, whose count goes under it below 1920 px. From 1920 px "Also: …" and "Silenced until …" are at its end, muted; below, the panel has them. The count comes before the rack: "(32, r05)". The nodes are a link to them, while the rest of the row still opens the panel. The colours of Age and its limits stay as the maintainer set them. Age is always a duration, and sorts on it:

| Stage | Age | Last update |
|---|---|---|
| Detected, Taken | Since the issue started, as today | As today |
| Maintenance | Since it started. The time it started is the title | As today |
| Back | The time spent out of production, "out 3 h 12" today in Last update | "back 08:20", today in Age |

- **Operations spec, section 5, Finish.** It looks like the other actions of a row, and still opens the host page.
- **Alerts, Rules.** The nodes get their own column from 1600 px.

## 8. Accessibility

Headers keep their sort buttons and `aria-sort`. The dash has a hidden word. A cut text has its full text as title. A card on a phone is one target of at least 44 px, and its checkbox and its button stay targets of their own. The scrolling frame is named "Hosts", and is reached and scrolled with the keyboard. A row that takes the focus is never under the column names.

## 9. What 50 px changes

Whole hosts in the frame of Hosts, between the header and the footer. I measured the 50 px column on the demo's page, with the frame laid over it; the other two are the same frame divided by their row height.

| Window | Compact, 42 px | Default, 50 px | Comfortable, 62 px |
|---|---|---|---|
| 2560x1440 | 22 | 19 | 15 |
| 1600x900 and 1440x900 | 10 | 8 | 6 |
| 1280x720, where the page scrolls too | 7 | 6 | 5 |

- **Hosts per screen.** Three fewer than at 42 px on a 1440 px high screen. Today's page shows 21 there before any scroll, and loses its column names after it.
- **The frame.** Its minimum was 20rem in the 42 px draft, which leaves three rows at 50 px. Hence 30rem.
- **The window under 1536 px.** Density moves heights only, so it does not change what fits. The new mockup showed that 1536 px was too low all the same: at that width nine columns leave Reason 222 px, and 178 with the checkboxes, less than at 1280 px. Hence 1600 px.
- **The tables that were compact.** About 8 px more per row. An issue of 32 nodes makes its panel 256 px longer. Compact in Customize gives the 8 px back, now on every table.
- **Now.** 50 px at 2560 px. At 1440 px a row is 50 or 71 px, and up to 91 at 1280, where a long title wraps, as today.
- **Phone.** 67 px per host on Hosts, five whole hosts on the first screen of a 390x844 phone, four with a selection. The mockup I was shown for the question had no Filters and Sort line, which Cosmos draws: it promised seven at 42 px.

## 10. Acting on several hosts (#177)

### Selecting

- Hosts gets a checkbox column for whoever can act. A viewer has none, nor does a site whose source serves no action, no silence and no store, as in the issue panel.
- The header's checkbox takes every host the filters keep, on all pages, as Cosmos does.
- A new "Nodes" field takes a node set, like the Journal's, and writes `?nodes=`. A set that does not parse says so under the field and filters nothing, and so does a set with a host the inventory does not have, which it names. Filtering on `c[001-032]` then ticking the header selects a rack.
- On a phone, hosts are ticked one by one: Cosmos's cards have no checkbox for all. The Nodes field is not there either, and a link's `?nodes=` shows as a tag, as today.
- The selection survives filters, sort, pages and the Groups tab. A reload clears it, and it is not in the URL. A host that leaves the inventory leaves the selection.

### The bar

Cosmos's selection bar takes the toolbar's place: "4 selected", Clear, the folded node set, then Probe now, Power and Actions (`NodeMenus`), and the search on the end side. Clear comes before the nodes because Cosmos draws it there (my call: the first mockup had it after). A long set is cut, with the whole set as title.

When the filters hide selected hosts, the bar says "28 not in this list", so nobody acts on hosts they forgot.

Below 1024 px the bar is at the top of the list and scrolls away with it.

### Acting

The rules are those of the Operations spec, section 7, with `NodeMenus` and `NodeActionDialogs` as they are: roles, the reason, the count to type above 16 nodes, power on several nodes for an admin only and in batches, the nodes an action leaves out and why, the result per node with Retry, and one journal entry per action. An action takes every selected host, those the filters hide included. From Hosts it claims nothing, and its reason starts empty.

The selection stays after an action, so Start maintenance can follow Drain on the same hosts.

## Cosmos

What the design lacks in 0.19.0, to propose there. None of it blocks:

- a selection bar and a header that stick to the page, for a phone: the table's root is `overflow-hidden`;
- a checkbox for every row on the phone's cards;
- a count of the selected rows that the filters hide. Until then the app computes it.

## Tests

- **Unit:** each helper; the reason of a host against the signal Now names it by; what a viewer reads and what the search finds for one; a column that leaves with its filter and its sort; the hidden selected hosts; the selection when a host leaves the inventory.
- **End to end:** the header in view after a scroll, and the frame's end at the page's bottom; no sideways scroll of a table at 390 px but the GPU one, and none on Now at 1280 px; select on two pages and under a filter, act, retry one node.
- **axe:** Hosts, with and without a selection, on desktop and phone, dark and light.
- **Screenshots:** each pull request against the mockup's pictures of its pages, at 2560, 1440 and 390 px, and 1280 for Hosts and Now.

## Build order

1. The shared folder, with Hosts and Groups.
2. Slurm, the host page and the actions.
3. Operations and Alerts.
4. #177, on Hosts.

Each is one pull request that leaves the app working. The third ends #176, the fourth ends #177.

## Found on the way, out of scope

- Resume on Slurm's Out of production asks for no reason, where the Operations spec, section 15, wants one on every action that changes a node. The README lists it as a known limitation.
- At 390 px the search icon of the top bar is squeezed against the "Simulated cluster" tag.
