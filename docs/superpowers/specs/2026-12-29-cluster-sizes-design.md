# From 20 hosts to 20,000: views that follow the size of the cluster

Status: the maintainer made the choices of the first table on 2026-12-29, on mockups at 20, 488 and 10,000 hosts, then on a first version of this document. The rest is this document's proposal. Issue: #438.

Every view was drawn on the demo's 488 hosts. The cluster map draws one mark per host, and several lists draw one row per host. At 10,000 hosts, on a 1440x900 window, the Overview is 10 screens high, Slurm 11 and Alerts 14, and a rack without power is one red line among some 300. At 20 hosts, the map is 20 squares with no name in an empty card, and Slurm shows the same 16 nodes three times.

The pages stay fast at 10,000 hosts once open. Their height is the problem, so this design changes what a mark or a row stands for: a host in a small cluster, a rack in a large one.

## Goals

1. At 10,000 hosts the tiles, the list and the map of the Overview fit a 2560x1440 screen, and a rack that falls shows without a scroll. The whole page fits with a compact look of its tiles.
2. At 20 hosts each host has its name, its state and its job on the screen, with no hover.
3. At 488 hosts the pages keep what is approved. Section 9 lists the few things that change there.
4. BBUI chooses by itself. A site can set where it starts, and each person can change a view with a button on the page.
5. Nothing in BBUI refuses 20,000 hosts.

Not goals: moving or resizing cards; how often the packs are read (#450); cutting a long node set into several requests (#264); a zoom on the map.

## What the maintainer chose

| Question | Answer |
|---|---|
| The map at 10,000 hosts | One tile per rack |
| The Overview at 20 hosts | The places of the 488 page, with a tile per host in place of the map |
| Who chooses the layout | BBUI by default. The other modes can be chosen |
| When Compute turns red | A whole rack down, or 5 % of the nodes. The site can change both |
| Slurm at 10,000 hosts, nodes out of production | One row per reason |
| Slurm at 20 hosts | Three modes: one table, tiles with the form, or the page of today |
| Alerts at 10,000 hosts | By alert name by default, by cause as the other mode |
| A whole rack down | A row of its own, at every size |
| The sidebar above 1,000 hosts | A count per state |
| Racks elsewhere | A Racks tab in Hosts, a rack filter in Logs, racks in the search |
| Where it is set | The site sets the start and the thresholds. A button on the page changes the view for one person. The rule of the red is the site's alone |
| The groups that are racks and islands | `rack` for the racks, `iceberg` and `island` for the islands. A site can change them, and Settings shows them |
| A dot per node | Built, above 1,000 hosts only, and never taken by itself. It goes if it proves of no use |
| The demo | Three clusters: small, medium and large |
| Alerts at 488 hosts | The same rules as at 10,000 |

## 1. Racks and islands

Everything below needs to know which hosts share a rack, and which racks share an island.

**Where it comes from.** The groups of the inventory, which the federator's host list gives when it has the `groups` field (bluebanquise/user_interface#6). BBUI reads `rack_r05` as the rack `r05` today, and nothing else. BlueBanquise's documentation writes `rack1`, which BBUI does not see. It names an island too: a large cluster is split into icebergs, "also called islands in the HPC world", and each one is a group, `iceberg1`, `iceberg2`.

**The rule.** Two keys give the start of the group's name. Each takes a text, or a list of them in order of preference:

| Key of `config.json` | Default | Reads |
|---|---|---|
| `hosts.rackPrefix` | `rack` | `rack_r05` as `r05`, `rack-12` as `12`, `rack1` as `1`. Written `rack_`, it reads `rack_r05` as `r05` too |
| `hosts.islandPrefix` | `["island", "iceberg"]` | `island_2` as `Island 2`, `iceberg2` as `Iceberg 2` |

- After the prefix comes `_`, `-` or a digit. So `rack` does not take `racks_storage`, and a site whose groups are `r101` and `r102` writes `r` without taking `rocky`. A prefix that ends with `_` or `-` takes all that follows, so a site that writes `rack_` keeps its racks.
- A prefix is 1 to 40 letters, digits, `_` or `-`, and a list has 8 at most. An empty list reads none: no island, or no rack. Anything else is refused, the default is used, and the banner names the key. The same prefix in both keys is refused too, compared without a `_` or `-` at its end, as `rack` and `rack_` read the same groups: both keys go back to their defaults.
- The first prefix of the list that matches a group of the host decides. When several of its groups match this prefix, the host is in the first with `_` after it, else in the first of the others. With the defaults, each host that has a rack today keeps it: one in `rack-servers` and `rack_r05` still reads `r05`. A site with `rack1` gains its racks.
- The host keeps the full name of its rack's group, and two racks are the same when these names are. A site with both `rack1` and `rack_1` has two racks, shown by their full names. "Add a probe" writes that name in the lines it gives to copy, where it now puts `rack_` back by hand.
- A host in both `iceberg2` and `island3` is in Island 3. An iceberg is a part of the cluster with its own management network; a site that has them and still writes `island3` says that its islands are something else. To have it the other way, it writes `["iceberg", "island"]`.
- An island keeps the word of its group, and two islands are the same when their groups are. So `iceberg2` and `island2` are two islands, "Iceberg 2" and "Island 2". A site with both `island2` and `island_2` has two as well, shown by their full names, as for the racks.
- The top iceberg, `iceberg1`, often holds management hosts alone. An island with no rack nor slice to draw has no line: its hosts are with the other management hosts, below the racks. The management hosts of `iceberg2` are there too, and its line counts the nodes it draws.

**Names are never guessed.** BBUI does not read an island in the first digit of `r101`.

| The inventory gives | A line of the map | A tile |
|---|---|---|
| Racks and islands | An island: "Island 2" | A rack |
| Racks, no island | A function group: "fn_compute" | A rack |
| Islands, no rack | An island: "Iceberg 2" | A slice of 32 names of this island |
| Neither, or the federator does not give the groups | A function group | A slice of 32 names, `c[0033-0064]` |

- Islands and racks are in natural order: `r9` before `r10`.
- A rack whose hosts are in two islands goes whole with the first one.
- The racks go in their lines first, then the hosts with no rack: in their island, or in their function group when they have none, after the islands. In each line these hosts are cut into slices, after its racks.
- So a slice never crosses two lines. BlueBanquise's own example has no rack: `iceberg2` holds `c[001-100]` and `iceberg3` `c[101-200]`. Iceberg 2 ends with `c[097-100]`, and Iceberg 3 starts with `c[101-132]`.
- A slice is never called a rack, and never named one in a sentence: "c[1313-1344] is down".
- The hosts that Slurm does not know, storage, login or services, keep one mark each below the racks, while their function group has 200 hosts or fewer. On a site without Slurm that is every group of that size.

## 2. Which mode, and who chooses

The map of the Overview has five modes:

| Mode | One mark is | Offered |
|---|---|---|
| Hosts | A tile with the host's name, its state, and its job or its reason | Up to 200 hosts |
| Marks | A host, the map of today | Always |
| Racks | A rack, or a slice of 32 names | Above 60 hosts with racks, above 1,000 without |
| Bars | A line per island or group, cut by state, with its whole racks named | Above 60 hosts |
| Dots | A host, a dot of 4 px, by rack | Above 1,000 hosts |

With `auto`, up to 60 hosts it is Hosts, up to 1,000 Marks, and Racks above. It never takes Bars or Dots.

**The other views:**

| View | Modes | Start | Offered |
|---|---|---|---|
| Node map of Slurm | Marks, Racks, Bars, Dots | As the Overview's, by the same keys | As above |
| The nodes of Slurm | Table, Tiles, Map | Table up to 60 hosts, Map above | Up to 200 hosts. Above, always Map |
| Out of production, in Slurm | By node, by reason | By node up to 1,000 hosts, by reason above | Always |
| Alerts | By name, by cause | By name | Always |

**The button** is a `SegmentedControl` in the header of the card, or of the page for the nodes of Slurm and for Alerts. It shows only the modes offered at this size, and is not there with a single one. A mode that makes no sense, a tile per host at 10,000 or a tile per rack at 20, is not offered.

**What is kept.** The model is `partitionsLayout.ts`, which the Slurm page has for its partitions:

- The choice is kept in the browser, one for each view.
- It holds while the site's setting is the one it was made on. When the site changes its setting, the page starts from there again.
- Choosing the mode that BBUI would take anyway removes the choice: the view follows the size again.
- A choice that this size does not offer is ignored, not removed. One that BBUI does not know, from a mode that is gone, is as no choice.
- "Clear" in Profile, Browser data, removes these choices with the others.

**The size** is the number of hosts of the inventory, the same number on every page, so that two pages never disagree. While the inventory has not answered, the card waits as today. A cluster that crosses a threshold while a page is open changes its mode: this happens when someone adds hosts, not on an ordinary day.

**The keys of the site:**

| Key | Default | Accepted |
|---|---|---|
| `maps.layout` | `auto` | `auto`, `hosts`, `marks`, `racks`, `bars`, `dots` |
| `maps.hostsMax` | 60 | 0 to 200. 0 is never |
| `maps.marksMax` | 1000 | 100 to 20000 |
| `slurm.nodesLayout` | `auto` | `auto`, `table`, `tiles`, `map` |
| `slurm.outOfProduction` | `auto` | `auto`, `node`, `reason` |
| `alerts.groupBy` | `name` | `name`, `cause` |
| `overview.downRedPercent` | 5 | 1 to 100, as the Overview spec says |
| `overview.downRedRack` | `true` | `true`, `false`, or the same as text |
| `hosts.rackPrefix`, `hosts.islandPrefix` | Section 1 | A text or a list |

- The two numbers replace 60 and 1,000 everywhere in this document, the sidebar and the lists included.
- A value that is refused leaves the default and is named in the banner, as every key today. A layout that the size does not offer is not an error: the view does as `auto`.
- Numbers are also read as text. None has a `BBUI_*` variable, as the thresholds of Operations: a site mounts its template.
- On a live site Settings shows them, read only. In the demo an admin changes them in Settings, Pages, but for the two prefixes: the simulator gives its racks ready-made, so a change would do nothing. They are read from `config.json` alone, as `hosts.labels`, and Settings shows them there too.

## 3. The map by rack

A tile has one of three looks, always with a sign beside the color:

| Look | When |
|---|---|
| The mark of a state: red diamond, blue stripes, gray disc | The rack is whole: more than 75 % of its hosts are in that state |
| Amber, with a number | 10 % of its hosts or more are out, and at least two |
| Green, with the number when it is not zero | The rest |

- **Whole** is `operations.stormRackPercent`, the setting that already decides when an issue takes the name of its rack. A rack of one host is never whole. The map and the list then always agree on "rack r05". When no state passes it alone but the hosts out do together, some down and some drained, the tile takes the most frequent.
- **10 %** is a constant. In the simulated day of 10,000 hosts, 199 racks of 328 have a node out. From 5 % on, 86 would be amber, which says nothing; from 10 %, 6 are; from 15 %, none.
- **Out** depends on the layer: in error for Federated and Supervision, drained or down for Slurm, off or with a silent BMC for Power, critical or warning for Alerts. A node in maintenance alone is not out. It shows on hover and in the opened rack.
- The name of an island has its count under it: "1280 nodes, 40 out".
- The tooltip and the accessible name say all of it: "r202, 32 nodes, 32 error".
- The marks and their colors are those of the Node map style.
- Twenty tiles in a line, forty in a card of 52rem or more, twelve on a phone: the width of the card decides, not the window's.

**A click** opens the rack in a side panel: its node set, its bar, a tile per node with its state, "What is wrong" in words, and three actions for who may act: See in Hosts, Drain, Start maintenance. The last two open the dialogs of today on the nodes of the rack. A viewer has See in Hosts alone. "What is wrong" gives them the causes in the public words of Operations, "Node down, 32 nodes", with no reason, no note and no name of a person; their tiles have the name and the state. On Slurm the click adds the rack to the form, as a click on a node does today, and a second click removes it.

**Keyboard.** The tiles of a line are one stop, with the arrows inside, as the marks of today.

**Bars** has a line per island, its bar cut by state, the counts in words, and its whole racks by name. A name opens the same panel.

**Dots** is on trial. It shows the 10,000 nodes at once, on a page that is longer than the screen.

- The lines are those of Racks. In a line, each rack is a block of dots with its nodes in order, drawn on a canvas. A dot has the color of its node's mark, when that color tells. A dot has no shape and no fill, so a style that gives a state that is out the color of one that is fine would hide it: Shapes only does on every layer, High contrast on Power, and a person's own edits may. On such a layer the dots take the colors of Colorblind-safe, which keeps them apart on all five, and the line above the map says so.
- Over a dot, the tooltip names the host and says its state. A click does what a click on the tile of its rack does: 4 px are too few to aim at one node, and the opened rack has a tile for each.
- A canvas has nothing for the keyboard nor for a screen reader. It is one picture with a name that says the counts: "10 000 hosts, 409 out". Above it, in words, are the counts by state and the whole racks by name, as buttons that open the panel, so the color is never alone.
- Every node has another way to it, and a line under the map gives both: Racks, one press away on the button of the card, and the Hosts page.
- It comes off in one piece: a component and its tests in files of their own, one value in the list of modes, one line in the table of keys and one in the wiki. A site that still has `"dots"` then gets `auto`, and the banner names the key.

## 4. The Overview

**Up to 60 hosts.** The page of #123, with "Hosts" in place of the map: one tile per host, by function group. A host in production has the name of its job, or "3 jobs"; a host out of it has its reason. A viewer reads neither: their tiles have the name and the state. The two cards keep their places.

**Above 1,000.** The page of #123, with these changes:

- The map by rack.
- The ten rows of "What needs someone" keep the stage first, as today; in each stage come the whole racks, then the rank, then the number of nodes, then the age. With 50 rows and room for 10, of two causes of the same rank the one on 58 nodes comes before the one on a single node. Now, in Operations, keeps its order.
- The tiles are three in a row between 640 and 1879 px, so that "9 447 / 9 856" holds on one line. From 1880 px they are in one row, as at any size.
- "35 nodes in an unknown state" does not name them when the set is long.

**Compute turns red** when a whole rack is down, or when the nodes down reach `downRedPercent` and are at least two. A rack counts when more than `stormRackPercent` of its hosts are down in Slurm, and at least two. The line under the number then says it: "rack r202 is down". The counts are on the bar of the tile. With 5 % alone, 493 nodes of 9,856 would have to fall. At 16 nodes one is already 6 %. `downRedRack: false` leaves the percentage alone. A slice counts as a rack here too, by its names.

"Hosts OK", the tile of a site without Slurm, follows the same two rules on the hosts in error. Infrastructure is red from the first host in error, at every size, as approved.

## 5. Slurm

**In a small cluster,** three modes for the part between the numbers and the jobs:

| Mode | What it shows |
|---|---|
| Table, the start up to 60 hosts | One row per node: state, partitions, jobs with their user, reason, since when, and Drain or Resume. No partitions, no map, no Out of production: the rows have it all |
| Tiles | The tiles of the Overview with the Slurm state, beside the Drain or resume form. A click fills the form |
| Map | The page of today: partitions, map, form, Out of production |

Drain in the table opens the form's dialog for the reason. A site without slurmrestd has no job in the rows.

**Above 1,000 hosts,** from top to bottom: the numbers, the map by rack beside the form, Out of production, the partitions, why jobs wait, the jobs, the last actions.

- **By reason** has a row per state and reason: how many nodes, where, who, the newest and the oldest. The 409 nodes of the simulated day hold in 20 rows. A row opens on its nodes, and Pick puts them in the form. A whole rack down has its own row. Two people who drained for the same reason share a row, with both names.
- **The partitions** get a search above 20 of them, and the ones with the largest share out come first. A line says that a node can be in several.
- **Why jobs wait** counts the pending jobs by reason, by partition and by user, the six first of each. It needs slurmrestd, and is there above 1,000 hosts.

In between, the page of today, with the button on Out of production.

## 6. A whole rack has its own row

When a cause touches a whole rack and other nodes, Operations now makes two issues of it: "Rack r202 is down", 32 nodes, and "Node down", the 58 others. They are two faults, for two people. Today they are one row, "(90, r202 + 58 nodes)".

- It holds at every size, for every cause that names a rack: "Kernel errors (dmesg) in rack r05" too.
- Racks that fall together, within `stormWindowMin`, stay one row: "Racks r05, r06 are down". It is one event.
- Each part has its own age, its own nodes, and its own claims, which are kept per node: nothing in the store changes.
- "+ 58 nodes" goes, with the code that counted them.
- The first tile of the Overview counts one more issue when a row splits.

**A long node set.** Where a folded set does not fit its cell, the cell says how many and where: "58 nodes in 53 racks", a link to these nodes in Hosts, with the set as its title. Without racks, "58 nodes". A short set stays as it is: `c[129-160] (32, r05)`. It holds in Now, on the Overview, in Slurm and in Alerts. A set too long for a link, past 2,048 characters, is plain text.

## 7. Alerts

The groups stay by alert name, and what they do follows the number of their alerts, not the size of the cluster:

- A group of more than 10 alerts starts closed, the first one included. Its line says what is inside: "whole rack r202 (32), and 59 other hosts in 53 racks".
- Open, a whole rack is one line with one button, "Silence rack r202 2 h", which opens the silence dialog of today on these hosts. The others are a table of ten rows a page.
- **By cause** has the rows of Now, each with its alerts: "Rack r202 is down, 96 alerts". The alerts that belong to no row are under "No cause known". The filters of the page hold in both modes.

## 8. The rest

- **Sidebar.** Above 1,000 hosts, the watch list has a line per state with its count, Error, Unknown, Maintenance, each a link to Hosts on that state. Up to there it is as today.
- **Hosts, Racks tab.** One row per rack: its island, its nodes, a bar by state, the counts, and how many are not OK, the most touched first, with a search. A click opens the hosts of the rack. The tab is there when the inventory gives racks.
- **Logs.** A rack filter beside the group's. Loki knows no rack, so BBUI asks for the hosts of the rack by name, as it does for a group with no label.
- **Search.** A rack is found by its name and leads to its hosts.
- **20,000 hosts.** I opened five pages of the mockups with 20,000 simulated hosts, with no error. One limit refuses that size: a node set holds 10,000 hosts at most, on the pages and in BBUI's API. It goes to 30,000, and the characters of one element's names from 200,000 to 400,000. A body still holds 1,000,000. A set in a link, or typed in the filter of Hosts, of the Journal or of Logs, keeps its 2,048 characters: `c[00001-20000]` fits, a scattered set of that size does not.
- **The database at that size.** On SQLite a query stops the whole server while it runs. Reading the threads or the records of 20,000 hosts takes 1.4 s with the code of today, and taking them 1.1 s. `entriesOn` asks for all its hosts in one query: it goes through `inParts`, with no entry twice, the newest first and `id` for a tie. `MAX_ROWS` goes from 5,000 to 1,000. In parts of 1,000, the same requests take 0.12 s and 0.3 s.
- **Going back to an older image.** It cannot read an entry of more than 10,000 hosts, and its board fails. No migration stops it from starting, so the release notes say it.
- **Who and why** are still read for the first 100 hosts in maintenance, and the page says so.

## 9. What changes at 488 hosts

- A whole rack has its own row, apart from the nodes that fail elsewhere.
- A node set too long for its cell gives its count and its racks.
- Compute turns red with a whole rack, and not for a single node.
- In Alerts, a group of more than 10 starts closed, and a whole rack is one line. On an ordinary day of the demo no group has 10.
- Buttons: on the map, on Out of production, on Alerts.

## 10. What changes in the Overview spec (#123)

| Its section | What it says | What it becomes |
|---|---|---|
| Not goals | No change to the watch list, to the map or to Operations | They change here, in pull requests of their own |
| 1, the widths | From 1400 to 1879 px, all the tiles in one narrow row | The same up to 1,000 hosts; three in a row above |
| 3, Compute | Red from 5 % down | A whole rack too, and never for a single node. New key `downRedRack` |
| 3, "Hosts OK" | The same threshold | The same two rules |
| 4, the rows | Now's order, and a set in every row | The order above 1,000 hosts, and "58 nodes in 53 racks" |
| 4, the links | "3 nodes in an unknown state: c[301-303]" | No names when the set is long |

Its list, its charts, "What happened" and its sources stay as they are.

## 11. Tests

- **The demo at three sizes.** The Director offers three clusters: Small, 20 hosts, Medium, 488, where the demo starts, and Large, 10,000. A change of size makes a new world: at 10,000 the tab stops for about 2 s, and the Director says so before. Reset and Previous keep the size. The scenarios play on Medium only.
- **The simulator** has one inventory, a constant. It gets one per world, 488 by default, with the same random draws as today, so that the demo and the lab do not change, but for the addresses below. The 10,000 have islands, written as icebergs with a top one that holds management hosts alone, and addresses that do not overlap: those of today run into the GPU nodes' past 500 compute nodes. One rule numbers the hosts at the three sizes, their place in their group. At 488 it corrects a fault: `mds1` and `io01` share their addresses today, `mds2` and `io02` too, so `io[01-24]` get new ones, and no other host does. The lab stays at 488.
- **Unit,** the thresholds on plain lists of hosts, not on worlds of 10,000: each row of the table of section 1, a prefix with and without `_`, one that is refused, the same one in both keys, `rack` in one and `rack_` in the other, a text, a list, an empty list, a host in `iceberg2` and `island3`, a top iceberg with no line, `rack1` beside `rack_1`, a host in `rack-servers` and `rack_r05`, a rack in two islands, BlueBanquise's example of two icebergs with no rack, a host with no rack in an island that has some, a rack with no island; each mode at 60, 61, 200, 201, 1,000 and 1,001 hosts, with and without racks; a choice kept, ignored, removed, and one that BBUI does not know; Dots offered at 1,001 hosts and not at 1,000, and never taken by `auto`; on each layer, with each preset and with an edited style, a dot that is out never has the color of one that is fine; each look of a tile at 9, 10, 75 and 76 %, with one node and with two; Compute on a rack of 32 at 24 and 25 nodes down, on 16 nodes with one and two down, with `downRedRack` false; an issue that splits in two, with its ages and its claims; the reasons that share a row; 20,000 and 30,000 names, and 30,001 refused; the entries of 20,000 hosts, each once and in order, on both databases.
- **End to end:** at 10,000, the tiles, the list and the map of the Overview end inside a 2560x1440 window, and the rack without power is reached and opened with the keyboard; at 20, every host's name is on the Overview; the button changes the view, and a reload keeps it. Each page that opens makes its cluster again, so the tests at 10,000 are few and share one page.
- **axe** at 488 as today. At 20 and at 10,000, only the pages that differ there: the Overview, Slurm, and Alerts at 10,000. Dots gets its own scan of the Overview with its pull request.
- **Pixels:** `make test-screens` shows no change at 488 beyond section 9.
- **Wiki:** each pull request that changes a screen takes its pictures again and corrects its page. The new keys go in `configure/`, with the rule of the rack names.

## 12. Build order

Each line is one pull request that leaves every page whole. #438 and #123 alternate, as they touch the same files.

| | Pull request | Waits on |
|---|---|---|
| S1a | The racks and islands of the inventory, with their two keys | Nothing |
| S1b | Node sets of 30,000 hosts, and the database's parts | Nothing |
| S1c | The demo at three sizes | S1a |
| S2 | A whole rack in its own row, and the long node sets, in Operations | S1a |
| O1 | #123's list and tiles, with section 10 | S2 |
| S3 | The map: its modes, its button, its keys, the opened rack; on the Overview and on Slurm | O1, S1c |
| O2, O3 | #123's charts, then "What happened" and the sources | O1; beside S4 to S7 |
| S4 | Slurm above 1,000 hosts: by reason, the partitions, why jobs wait | S3 |
| S5 | Slurm up to 60 hosts: the table and the tiles | S4 |
| S6 | Alerts | S2 |
| S7 | The sidebar, the Racks tab, the rack in Logs and in the search | S1a, S1c |
| S8 | Dots, on the Overview and on Slurm | S3, S1c; the last one |

S1a gives a host its island and the full name of its rack's group, which the simulator's inventory then writes: S1c waits for it. S1b touches neither. A pull request with tests at 10,000 hosts waits for S1c. S6 and S7 touch no file of S3 to S5. S2 comes before O1 because O1 moves the cells of Now's table to a file of their own.

## 13. Cosmos

The tile of a rack does not exist there. It is built in BBUI, and proposed to Cosmos once it has settled. The rest is there: `NodeStateBar`, `SegmentedControl`, `Drawer`, `KpiCard`.

## Left out

- **The hosts in the large place** of the Overview at 20 hosts. The places stay the same at every size.
- **A rack with its place in the room.** The inventory does not say it.
