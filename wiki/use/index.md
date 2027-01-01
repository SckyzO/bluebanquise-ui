---
icon: lucide/monitor
---

# The screens

This page is a quick look at each screen, taken from the [demo](demo.md). A fuller guide comes later. Click a picture to see it at full size. For the rest, see [what the states mean](states.md) and [the shortcuts and filters](shortcuts.md).

The pages of a live site cannot send actions yet. A live site lacks some buttons of these pictures. The Planned tab of Operations, and on the Overview the link to the next plan and "Maintenances", are there when BBUI has [an account on the packs](../install/packs.md#let-bbui-end-the-claims). See [what works on a live site](../install/live-site.md).

## Overview

What needs someone comes first. At the top right, "6 services OK" says that BlueBanquise's packs, Alertmanager, Prometheus and Loki all answer with fresh data. Click it to see each one, with how old its data is and [its last 24 hours](#the-last-24-hours-of-the-services). Under one that is not well, a line says what you miss, and why. The count leaves out what your site does not have, and Loki for a viewer.

When a service does not answer, or gives old data, it says "5 of 6 services OK". [A banner](#when-a-service-does-not-answer) under the title then says which one, and what you miss.

Beside the title, a counter such as "10 new" says how much is [new since your last visit](#what-is-new-since-your-visit). You can have it [in a banner or in the bell](#choose-where-the-news-shows) instead. Under it come the tiles:

- **Issues, nobody on it**: the issues that nobody took, how many nodes they touch, and the oldest one. The bar has all the issues: those nobody is on, those somebody took, and the maintenances.
- **Firing alerts**: the alerts that fire, by severity. The silenced ones are left out, and counted under the number, except on a phone, which says how many are critical there.
- **Infrastructure OK**: the hosts that are no node of Slurm. It turns red from the first one in error.
- **Compute in production**, or "Compute" on a narrower screen: the nodes that Slurm can give to jobs, working or idle, out of all of them. The bar adds the nodes that are drained, resuming or down. It turns red when too many are down, or a whole rack. [Your site chooses the limits](../configure/tiles.md#when-the-overview-turns-red).
- **Jobs running**: those that run, then those that wait. An array of jobs that waits counts as one.
- **CPU and GPU allocated**: the share of the cluster that Slurm has given to jobs, and what is free.

The bar of a tile is cut by state, and the words under it give the count of each. On a phone those words are hidden: tap the arrow in the corner of a tile to open them. The rest of the tile leads to the page it counts from. The last tile has no arrow and leads nowhere. Four tiles take [the color of their state](#the-colors-of-the-tiles).

A site without Slurm has "Hosts OK" in place of the infrastructure, and no tile on the compute nodes, the jobs, the CPUs or the GPUs. A site without GPUs has "CPU allocated" alone in the last tile.

"What needs someone" has the first rows of [Operations](#operations), as many as your window holds, from 5 to 10, or at most 6 on a phone. [You can also choose 5 or 10](#the-display-button). They come in [the same order](#the-order-of-the-list), without the nodes that are back in production. Click a row to open its issue there. The links under the list lead to all the alerts that fire, to the nodes in an unknown state, and to the next plan. On a live site, the nodes in maintenance can share one row until you open Operations, which says who started each maintenance and why.

The map follows the size of the cluster: [see its views](#the-map). The switch beside it shows the hosts by Supervision, power, Slurm or alerts.

"Load and power" draws what Slurm has given to jobs, CPUs and GPUs in percent, beside the power of the cluster in kilowatts. The time range and "Pause" in its header change these charts alone: the numbers at the top are always of now.

For operators, "What happened" lists the errors, the alerts and the actions of the last 24 hours, newest first, at most 30. Each action has one line, with who asked for it and how it went. When nodes failed, click the red text to see [which ones](#what-an-action-did). "Actions" keeps only what someone did. A site without Loki has the actions of Operation and Slurm alone. A live site has the alerts since you opened the page, and [not the errors of Supervision yet](../install/live-site.md).

[![The Overview: the issues that nobody is on, the alerts, the nodes in production, the jobs, the list of what needs someone, the cluster map and the charts](../images/readme/overview-light.png#only-light)](../images/readme/overview-light.png)
[![The Overview: the issues that nobody is on, the alerts, the nodes in production, the jobs, the list of what needs someone, the cluster map and the charts](../images/readme/overview-dark.png#only-dark)](../images/readme/overview-dark.png)

### The last 24 hours of the services

In the window of "6 services OK", each service that Prometheus measures has 48 marks, one for each half hour, up to now:

- **Green:** it was up the whole half hour.
- **Red:** it was down for a part of it. The last mark is red as long as the service is down.
- **Gray:** nobody knows. When all the services lack the same half hour, Prometheus itself was stopped: that mark is red on its own line, and gray on the others.

On the line of Prometheus, the half hours before its first measure stay gray: it may have been installed since. A stop of Prometheus of less than an hour can leave no red mark once it is back.

While Prometheus is down, the window keeps the marks it had read, until you leave the Overview. If it had none, it says "No history while Prometheus does not answer".

Operation and Slurm have "No history: nothing measures it". The same words on another line mean that Prometheus does not measure that service, or under another name: see [the history of the services](../configure/tiles.md#the-history-of-the-services).

### The services of the management nodes

Under the 24 hours, an operator can have a line such as "On mg1, mg2, by Supervision", with the system services of these hosts as Supervision last checked them:

- **Green:** the service runs, on each host where Supervision checks it.
- **Red:** it is down, and the line names the host: "slurmctld down on mg1".
- **Gray:** "slurmctld not known". Supervision could not check it, does not answer, or has not probed the host for more than three of its periods. A host in maintenance is gray too: Supervision stops probing it, until somebody asks for a probe or ends the maintenance.

The line comes when your site [names these hosts](../configure/tiles.md#the-services-of-the-management-nodes). These services do not count in "6 services OK".

### When a service does not answer

A banner says it on every page, in words such as these:

- **Red:** "Prometheus has not answered for 12 minutes. No charts, no CPU and GPU numbers, and no new alert can fire." It comes at the second read in a row that fails: one missed answer changes nothing. A service that refuses your account is named at once.
- **Amber:** "Operation gives old data, 9 minutes old. The power states and the BMCs may have changed since." The pack answers, with data older than three of its refresh periods.

Each service has its line, up to three. With more, one line has all the names. At the right, "The 5 others answer" says that the rest is well. The host list, slurmrestd and BBUI's store have a line too when they do not answer, though "6 services OK" does not count them.

The [bell](#what-an-action-did) has a line too when a service stops answering, and another when it answers again. Old data and a refusal have the banner alone.

When BBUI itself does not answer, as while it restarts or your network is cut, nobody knows how the services are. One line says so, and names none of them: "BBUI has not answered for 5 minutes. The page shows what it read before, and nothing can be saved." At the top of the Overview, "6 services OK" becomes "Services not known", in gray. Click it to see when each one last answered. Once BBUI is back, the page reads everything again by itself, and says "Checking the services" until each has answered.

[Troubleshooting](../run/troubleshooting.md#has-not-answered-for-5-minutes) says where to look.

### The colors of the tiles

Four tiles take the color of their state. The counts under the number say the same thing in words. Where they are hidden, the arrow of the tile opens them.

| Tile                  | Red                                                                                                       | Orange                             | Green                                   |
| --------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------- | --------------------------------------- |
| Issues, nobody on it  | Never                                                                                                     | One or more                        | None                                    |
| Firing alerts         | A critical one                                                                                            | A warning, and no critical one     | None, or only some of severity info     |
| Infrastructure OK     | A host in error                                                                                           | A host in an unknown state         | The rest, hosts in maintenance included |
| Compute in production | Too many nodes down, or a whole rack: [your site says](../configure/tiles.md#when-the-overview-turns-red) | A node down, but not a drained one | The rest                                |

"Hosts OK" follows the limits of the compute nodes, on the hosts in error: below them, a host in error turns it orange. "Jobs running" and "CPU and GPU allocated" have no color: many jobs or few is neither good nor bad.

A tile whose number may be wrong is not filled. When Alertmanager or Prometheus stops answering, "Firing alerts" is never green. "Issues, nobody on it" stays orange when there is at least one, since a missing source can only add some.

You can keep the color for "Firing alerts" alone, or have none, with [the "Display" button](#the-display-button).

#### The tiles in the other styles

The tiles follow [the style of the node map](../configure/look.md#node-map-style): yours, when you chose one in Profile, or your site's. With a style other than BlueBanquise, a shape beside the name, or beside the number where the name has no room for it, also tells the state: a diamond for critical, a triangle for a warning, a check when all is well.

| Style           | Critical                         | Warning    | All is well |
| --------------- | -------------------------------- | ---------- | ----------- |
| Colorblind-safe | Dark orange, with a thick border | Yellow     | Blue        |
| High contrast   | Red, with a thick border         | Orange     | Not filled  |
| Shapes only     | Not filled                       | Not filled | Not filled  |

The bars, the rings and the charts take the colors of the style too, even when you chose no color for the tiles. The CPUs and the GPUs keep their two colors, which say no state. With High contrast, what is fine is gray. With Shapes only, every state is, and the worst one stands out the most from the tile.

### The "Display" button

"Display", at the top right, opens a drawer where you choose what is on the Overview and how it looks, for you alone. Each choice applies at once, and your browser keeps it. The page stays in use behind the drawer, except on a phone, where the drawer takes the whole screen.

[![The drawer of the Display button: the lines of widgets with their arrows, then the looks of the tiles](../images/shots/display-light.png#only-light)](../images/shots/display-light.png)
[![The drawer of the Display button: the lines of widgets with their arrows, then the looks of the tiles](../images/shots/display-dark.png#only-dark)](../images/shots/display-dark.png)

#### The widgets

"What needs someone" is always on the first line. The cluster map beside it can be hidden: the list then takes the whole width. Under them, each line holds one to four widgets, and "Load and power" counts for two.

| To                | Do this                                                                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Move a widget     | Press its arrows. It changes place with the one beside it, then goes on a line of its own, then joins the next line. It passes a line that has no room |
| Move a whole line | Press the arrows beside its name                                                                                                                       |
| Take a widget off | Press its cross. It goes under "Not on the page"                                                                                                       |
| Put a widget back | Press "Add". It goes at the end of the last line, or on a new one when there is no room or when "Load and power" is there                              |
| Change its form   | Press one of the names under its title, on a widget that has several forms                                                                             |
| Undo everything   | Press "Back to the site's choice", which also gives back the look of the page                                                                          |

These widgets are not on the page until you or your site put them there:

| Widget             | What it shows                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Slurm queue        | How many jobs wait, and why. "Partitions" has a row for each partition with a job, five at most: the jobs that run, those that wait, a bar of the reasons, and how long the oldest has waited. A job submitted to two partitions counts in both. "Reasons" has a row for each reason, four at most, with a few words on the common ones. The other reasons show as Slurm gives them, in gray. A viewer has the two totals alone, and so does a site without slurmrestd. |
| Maintenances       | Those planned in the next 7 days, on a week or in a list. Click one to open it in Operations, where you [plan them](plan-a-maintenance.md). A red one was not started, and waits for somebody. The list also says the kind of each one, such as "Update", and when one is late: "Due since 08:00", or "was due to end 08:00" for one that still runs. The week says it under the days, when it shows every maintenance                                                  |
| My nodes           | The lines of [Operations](#operations) that you took, and the nodes of a maintenance that you started and that nobody took: their state, the cause, and how old it is or how many nodes are ready to go back. A name opens its line in Operations. A node that you took and that Operations no longer lists has a line too                                                                                                                                              |
| Racks to look at   | The racks with a node not OK. Those with the most nodes in error come first, then those with the largest share of nodes not OK. The bar starts with what is wrong, and a name opens the rack's nodes in Hosts                                                                                                                                                                                                                                                           |
| My nodes and racks | Both in one widget, with fewer lines                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Storage            | The four fullest file systems, as bars or as curves over 7 days, once your site has written [its expression](../configure/tiles.md#storage). "Full in about 9 days" is the pace of the last 7 days: a purge or a large copy changes it                                                                                                                                                                                                                                  |

The drawer only offers the widgets that your site and your role have. When your site changes [its own lines](../configure/tiles.md#the-map-and-the-widgets) or [its own look](../configure/tiles.md#how-the-first-row-starts), your choice on that point goes.

#### The look of the tiles

| Look          | What a tile has                                                                          |
| ------------- | ---------------------------------------------------------------------------------------- |
| Bars          | A bar under the number, cut by state                                                     |
| Rings         | The same parts around a ring. In the last tile, the CPUs are outside and the GPUs inside |
| Mixed         | A chart of its own, listed below                                                         |
| Bars compact  | The bar beside the number, in a lower tile                                               |
| Rings compact | A small ring beside the number, in a lower tile                                          |

The two compact looks have no tile for the CPUs and GPUs. "Load and power" still draws both, while it is on the page.

Where the tiles have less room, the ring or the compact bar goes under the number, and a compact tile keeps its words behind an arrow. A phone always has the bars, so its drawer does not offer the looks.

With Mixed, point at a column or a mark to read what it counts:

- **Issues**: how many there are of each age. The colors say whether somebody is on them.
- **Firing alerts**: how many fired in each of the last 24 hours, by severity. The silenced ones are in the columns, though not in the number. An alert that fires for several hours is in each of them, and one whose labels change counts twice. An hour that Prometheus knows nothing of stays empty.
- **Infrastructure OK**: a mark per host, by function. Above 200 hosts, a column per rack, or per island as for the nodes.
- **Compute in production**: a column per rack, cut by state. The demo has 16. With one or two racks and up to 200 nodes, it is a column per node, and above 40 racks a column per island.
- **Jobs running**: the jobs that ran and those that waited, over the last 24 hours. This one has nothing to point at.
- **CPU and GPU allocated**: the same two bars as with Bars.

The alerts and the jobs have their bar until Prometheus has answered with enough of the day to draw. The bar also comes back when Prometheus fails, until it answers again.

The drawer has three more options: which tiles take [the color of their state](#the-colors-of-the-tiles), whether the CPUs and GPUs have a tile, and how many rows "What needs someone" has. With "Auto", the whole page fits in your window when it can. When the map is higher than the list, fewer rows would not help: in a window of 2560x1270, the page with Mixed is 3 px too high. The number changes with the size of the window and with what you choose for the display, and never because a problem came or went.

### The map

The map has five views. A switch beside its title offers those that make sense for the number of hosts, and BBUI starts with one of them. You can [choose another](../configure/look.md#the-view-you-choose).

| View  | What it shows                                                       | Offered                                        | Starts it, with `auto`          |
| ----- | ------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------- |
| Hosts | A tile per host, with its name and its state                        | Up to 200 hosts, on the Overview               | Up to 60 hosts                  |
| Marks | A mark per host                                                     | At any size                                    | Up to 1,000 hosts               |
| Racks | A tile per rack                                                     | Above 60 hosts with racks, above 1,000 without | Above 1,000 hosts               |
| Bars  | A line per island or group, its bar cut by state                    | Above 60 hosts                                 | When you or your site choose it |
| Dots  | A dot per node, rack by rack. On trial: a later version may drop it | Above 1,000 hosts                              | When you or your site choose it |

60 and 1,000 are [settings of your site](../configure/look.md#the-map-of-the-cluster). Your site can also [set the view](../configure/look.md#the-map-of-the-cluster) that the map starts with, in place of `auto`. The map of the Slurm page has no Hosts view: up to 200 hosts, that page has [tiles and a table](#slurm) of its own.

Racks, Bars and Dots draw lines of racks, so they need one. A site without Slurm whose function groups have 200 hosts or fewer has none, and gets none of the three: above 1,000 hosts, it starts with Marks. On a live site above 60 hosts, a map with no such line yet waits for the first answer of Slurm: until then it shows the marks, with no switch.

**Hosts.** The card is then named "Hosts". Its tiles are sorted by function group. A tile also says why the host is out, or what it runs: the name of its job, or how many jobs. Viewers read the name and the state alone.

[![The map of a cluster of 20 hosts, with a tile for each host that gives its name, its state and its job](../images/shots/map-hosts-light.png#only-light)](../images/shots/map-hosts-light.png)
[![The map of a cluster of 20 hosts, with a tile for each host that gives its name, its state and its job](../images/shots/map-hosts-dark.png#only-dark)](../images/shots/map-hosts-dark.png)

**Marks.** Point at a mark to read what each source says of the host: a problem is in color, with the mark that the map gives it. A click opens the page of the host, for [operators](roles.md).

[![The cluster map, with one mark for each host and the legend of the states](../images/shots/map-light.png#only-light)](../images/shots/map-light.png)
[![The cluster map, with one mark for each host and the legend of the states](../images/shots/map-dark.png#only-dark)](../images/shots/map-dark.png)

**Racks.** Each island has its line, with a tile per rack. A function group of nodes with no island has one too. A tile has the mark of a state when most of the rack is in it, more than 75 % unless your site [says otherwise](../configure/tiles.md). It is amber, with a number, when at least two of its nodes and 10 % of them are out. Otherwise it is in the color of a node that works, with the number of nodes out when there is one. A tile with a mark has the most frequent of the states that are out, when only several of them together are most of the rack. Nodes with no rack are cut in tiles of 32 names, also on a cluster with racks. A function group with no Slurm node and at most 200 hosts keeps a mark per host, under the lines.

A click on a tile opens the rack at the side: its nodes, what is wrong on them, "See in Hosts" and, for operators, "Drain" and "Start maintenance".

[![The map of a cluster of 10,000 hosts, with a tile for each rack on the line of its island](../images/shots/map-racks-light.png#only-light)](../images/shots/map-racks-light.png)
[![The map of a cluster of 10,000 hosts, with a tile for each rack on the line of its island](../images/shots/map-racks-dark.png#only-dark)](../images/shots/map-racks-dark.png)

**Bars.** Each line counts its states in words and names its whole racks. A click on a name opens the same panel.

**Dots.** Point at a dot to read the name of its node and its state. A click opens its rack, as in Racks. Above the dots are the number of nodes in each state and a button for each whole rack. A dot has a color and no shape: when your style of marks gives one color to a node that is out and to one that works, the dots take the colors of Colorblind-safe, and the map says so.

## What an action did

The bell, at the top right, lists the alerts that fire. For [operators](roles.md), it also lists the actions that ended, whoever sent them. The line of an action says how many nodes failed. You can also have [what is new since your visit](#choose-where-the-news-shows) at the top of it.

A new line also shows for ten seconds at the bottom right, with a button. For an alert, the line and the button open its detail on the Alerts page, or the list when several alerts came together. The detail of an alert that has ended since says so.

Click the line of an action to see every node that failed, under the reason its pack gave. You can open a node, copy the names, or open them all in Hosts. The nodes that are done are counted, and "Show" gives their names. The red text of "What happened" on the Overview opens the same window, and so does the red badge, such as "44 failed", in the tables of actions of Slurm and of a host's page.

Some actions end with no result for any node, for example when the pack restarted in the middle. The window then gives the message of the pack. Some of the nodes may have been done: check their state before you ask again.

The bell also says when a service stops answering, such as "Prometheus does not answer", and what you miss. When it answers again, a second line says how long it did not. The button "See services" opens the Overview. The open page is what watches the services:

- With BBUI closed, an outage leaves no line. A service that is already down when you open the page has the banner alone, until it has answered once.
- When BBUI itself does not answer, the bell says "BBUI does not answer", then "BBUI answers again" and after how long. It says nothing of the services meanwhile: [nobody knows how they are](#when-a-service-does-not-answer). These two lines have no button, as there is nothing more to open.
- "After at least 10 minutes without an answer" means that BBUI could not tell for a while, for example because the tab was hidden or your computer slept.
- These lines make no sound and no browser notification, which stay for the alerts.
- A viewer has them too, except for Loki, which they do not read.

The bell keeps its last 40 lines, until you load the page again. On a live site, the tables keep what the packs still list, and both have the actions of Operation and Slurm only: Supervision keeps no list of its own.

## Operations

What needs someone, and who is on it. Click a row to open its panel, then "Take it" to tell the others you are on it, or "Take over…" when somebody already is. A rack that falls has its own row, apart from the nodes that fail elsewhere for the same cause. A set of nodes too long for its cell gives how many nodes it has and in how many racks: click the number of nodes to list them in Hosts. The Journal tab keeps what the team did and wrote, for operators.

[![Operations, on the Now tab, with the panel of an issue open beside the list](../images/readme/operations-light.png#only-light)](../images/readme/operations-light.png)
[![Operations, on the Now tab, with the panel of an issue open beside the list](../images/readme/operations-dark.png#only-dark)](../images/readme/operations-dark.png)

### Find an issue, or an old entry

Now has the issues as they are at this moment. Click a stage at the top, such as "Taken", to see only its rows, and click it again to see them all. "Mine" keeps yours, and "Unclaimed" those that nobody is on. The search looks in the names of the nodes, the causes and the people. At first, the list groups the nodes by cause. "Group by person" cuts a row by who has its nodes, with those that nobody has apart. "Group by rack" cuts it by rack, and is there when your inventory gives racks.

The Journal shows the last 90 days, the longest period that it offers. Search a word in it, such as the serial number of a part. You can also keep one kind of entry, such as "Notes" or "Maintenances", or the entries of a node or a set, of a group or of a person. It has only what was done through BBUI: a command typed in a terminal is not there, nor an action from the page of a pack.

### How old, and what is new

"Age" counts from when the failure began. When the packs do not say it, it counts from when BBUI first saw the failure, which can be [a little later](../install/packs.md#when-failures-began).

"Last update" has the newest thing that somebody wrote or did about the nodes since then, such as a note or a drain, or what a planned maintenance did to them. A plan that did not start is not there, since it would hide the note of a colleague: a banner says it.

### What is new since your visit

"10 new", beside the title of the Overview and of Operations, counts the new issues, the returns to production, the notes of the others and the maintenances that they started. A return counts as one, whatever the number of nodes. On a live site, BBUI does not count the returns nor the maintenances yet. When nothing is new, there is no counter.

Click it for the list: the six newest issues, then how many more there are, and a link for each of the other counts. "All of it in Operations" opens the Now tab with "New" on the issues that began since your visit.

**Your visit ends when you click "Mark as seen"**, and only then. To open a page or to close BBUI ends nothing, so the news stays until you say that you have seen it. The counter then goes from both pages, for you alone. If you have never clicked it, the list has the last 24 hours.

The news can also be in a banner or in the bell: [choose its place](#choose-where-the-news-shows).

An orange "News not known" means that nothing new came, but that a source has no fresh data: there may be something new that BBUI cannot see. Click it to read which one. On a phone, it is an orange triangle alone.

A viewer cannot open the notes nor the maintenances, which are in the Journal. On a live site, a viewer may have fewer issues in the count: BBUI leaves out those whose start it does not know, and it only knows some of them for an operator.

### The order of the list

The issues that nobody is on come first, then those that somebody took, the maintenances, and the nodes that are back in production. Among the issues of each part, the most serious come first, by what the row says in "What":

1. a critical alert, such as a node that is down;
2. a probe that failed, or a node that Slurm says is down;
3. a warning alert;
4. an alert for information, or a node drained in Slurm.

A node with a failed probe and an alert is listed by its probe, even when the alert is critical, unless the alert says that the node is down.

Of two issues that are as serious, the older comes first. In Operations, you can sort by a column instead.

Above 1,000 hosts, unless your site [says otherwise](../configure/look.md#the-map-of-the-cluster), the list of the Overview changes this a little, since it has room for a few rows only. Among the issues of each part, whole racks come first. Then, of two rows that are as serious, the one with more nodes comes first.

### Planned maintenances

"Plan a maintenance" asks which nodes, why, and from when to when. BBUI drains the nodes 4 hours before the start, so that their jobs can end: "Drain from" changes that. It puts them in maintenance at the start. At the end, it checks them and brings them back. No page has to be open. The Planned tab has the plans in a calendar, or as a list of the next 7 days on a phone. Click a plan to see its nodes and what it did so far. When their names are too long to read, its panel gives how many nodes there are and in how many racks: point at the number to read every name. Until it starts, you can cancel it. While it runs, "End now…" checks the nodes at once: those that pass go back to production, and the others stay in maintenance. After a "Drain only", which has no maintenance, they all go back at once.

A plan that is over can be Held: some nodes were not back, or a step failed on them. Its panel sorts them by how they are now, such as "Still out of production" or "Refused by Slurm".

When BBUI cannot run the plans, a red banner in Planned says so, with the reason. [Troubleshooting](../run/troubleshooting.md) says what to do.

### When a plan did not start

BBUI can be down when a plan is due, or a pack may not answer. Up to 15 minutes late, the plan still starts by itself. After that it waits for you, since the time you chose may no longer suit. A banner says so in Now and in Planned, with what was done to the nodes, and the calendar shows the plan in red.

- **"Start now…"** does at once what is late. The end does not move, so check that enough time is left.
- **"Open the plan"** says why it did not start, and has "Cancel…". If nodes were drained, they go back to production.

If nobody does either, BBUI cancels the plan at its end.

## Hosts

Every host, with its state and the reason when it is not OK. Search, filter by state, or type a set such as `c[001-032]` in the Nodes field and press `Enter`. Operators can select several hosts and act on them together.

[![The list of hosts, with the state of each one and the reason](../images/shots/hosts-light.png#only-light)](../images/shots/hosts-light.png)
[![The list of hosts, with the state of each one and the reason](../images/shots/hosts-dark.png#only-dark)](../images/shots/hosts-dark.png)

The Racks tab has a line per rack, when your inventory gives racks: its hosts, a bar cut by state, and how many are not OK. The racks with the largest share of their hosts not OK come first. Search a rack or an island by name, and click a line to list the hosts of the rack. A window under 1,400 px leaves out the count of each state.

[![The Racks tab of a cluster of 10,000 hosts, with the rack that is down on the first line](../images/shots/racks-light.png#only-light)](../images/shots/racks-light.png)
[![The Racks tab of a cluster of 10,000 hosts, with the rack that is down on the first line](../images/shots/racks-dark.png#only-dark)](../images/shots/racks-dark.png)

The Groups tab, for [operators](roles.md), has a line per group that sets something for Supervision in the inventory: its probes, with their arguments, and whether a failure runs a command, such as the one that drains the node. Point at "Yes" or "Yes, drain" to read this command. A probe with a dashed border runs on the management host, the others on the host itself. Search a group or a probe by name, keep one kind of group, such as "Hardware", or click a line to list the hosts of the group. [Today's packs do not give the groups](../install/live-site.md#what-depends-on-your-site), so a site that runs them has no such tab.

The watch list, in the menu on the left, names the first hosts that need a look. Above 1,000 hosts, unless your site [says otherwise](../configure/look.md), it counts them by state instead: click "Error" to list the hosts in error.

An operator can prepare a new probe for Supervision with "Add a probe", at the top of the Groups tab, or of the list of hosts on a site without that tab. It can be a script of the pack, or a Prometheus query compared with a threshold, such as the memory temperature of the GPUs above 95. BBUI tries a query on the hosts you choose as you write it. It says which ones would fail now and whether Slurm would drain them, and draws the last 7 days. Then it gives the lines to copy into the inventory: BBUI adds nothing itself.

In the demo, "Add a probe" also tries a script of the pack, once, on the hosts you name, 16 at most. Nothing runs until you press "Try it". A table gives the result, the time and the output for each host, and BBUI says which ones the probe would stop once added, and how many hosts were not tried. The trial itself stops nothing: no error, no drain. When every host you tried fails and the probe goes on more than 16 hosts, BBUI asks you to type their number before it gives the lines. A real site cannot try a script yet: BBUI then says how to do it by hand.

"Your own script" helps to write a probe that the pack does not have. Give it a name: one that starts with `ssh_` runs on the host, any other on the management host. BBUI then gives a script to start from, which you change to check what you want, and the command that installs it on the management host. BBUI never sends nor runs the script. Once it is installed, choose it in "Probe of the pack" to get its lines. If your Supervision does not list its scripts, as today's packs do not, type its name there.

On a live site, a query has 30 seconds to answer. After that, it may be too heavy, or Prometheus may be down: BBUI cannot tell which. It still gives the lines where Supervision has a probe on a Prometheus query ([today's packs do not](../install/live-site.md#what-depends-on-your-site)), and above 16 hosts it asks you to type their number first.

The last 7 days are a second question, heavier than the first, so it can fail when the first one works. What BBUI shows for now stays, and it says that it could not read the last 7 days, and why.

## A host's page

Everything about one host: its probes, charts, jobs, logs, console and journal. When it is out of production, "Back to production" lists the steps left. For [operators](roles.md).

In the demo, "Test a probe", on the Probes tab, runs one probe once on the host, with the arguments you want, and shows what it answers. It opens on the probe that failed, if one did. The host keeps no trace of it: the last pass and its errors stay as they were. "Add it to a group…" then prepares the lines for the inventory. On a real site, the button is "Add a probe".

On the GPUs tab, each chart has a curve per GPU. Click a GPU in the legend of a chart to hide its curve there, and click it again to bring it back.

[![The page of g042, out of production, with the steps to bring it back](../images/readme/host-light.png#only-light)](../images/readme/host-light.png)
[![The page of g042, out of production, with the steps to bring it back](../images/readme/host-dark.png#only-dark)](../images/readme/host-dark.png)

## Slurm

The partitions, the nodes out of production with their reason, and the jobs, running and pending. For [operators](roles.md).

"Node map" has [the views of the map](#the-map) but for Hosts, by Slurm state. If you may act, a click on a node adds it to the "Drain or resume" form. In Racks, Bars and Dots, a click on a rack adds its nodes. A second click takes them out.

Up to 200 hosts, the switch at the top of the page chooses how it shows the nodes. Up to 60 hosts it starts with Table, above with Map. [Your site can choose](../configure/look.md#the-nodes-of-a-small-cluster), and so can you.

| View  | What it shows                                                                                                                                                              |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Table | A line per node: its state, its partitions, its jobs with their users, why it is out and since when. If you may act, "Drain…" asks for a reason, and "Resume" acts at once |
| Tiles | A tile per node, with why it is out or what it runs. If you may act, a click puts the node in the "Drain or resume" form, and a second click takes it out                  |
| Map   | The partitions, the node map, the form and "Out of production", as on a larger cluster                                                                                     |

[![The Slurm page of a cluster of 20 hosts, with a line for each node, its jobs or why it is out](../images/shots/slurm-small-light.png#only-light)](../images/shots/slurm-small-light.png)
[![The Slurm page of a cluster of 20 hosts, with a line for each node, its jobs or why it is out](../images/shots/slurm-small-dark.png#only-dark)](../images/shots/slurm-small-dark.png)

A line names two jobs at most and counts the others: point at them to read them all, or open the node. A window under 1,400 px leaves out the partitions and the time a node went out. A site without slurmrestd has no jobs there.

"Out of production" lists the nodes that are drained or down, by node or by reason. By reason, a line is a state and a reason, with its nodes, who wrote it, and since when. A drained node that no longer answers counts there as down. Open the line to see each node. If you may act, "Pick" puts its nodes in the form, in place of the ones there.

On a cluster of more than 1,000 hosts, the map is right under the numbers, and the nodes out are listed by reason. The partitions with the largest share of their nodes out come first, and "Why jobs wait" counts the pending jobs by reason, by partition and by user, when the site has slurmrestd.

[![The Slurm page, with its counters, the partitions, the node map and the nodes out of production](../images/shots/slurm-light.png#only-light)](../images/shots/slurm-light.png)
[![The Slurm page, with its counters, the partitions, the node map and the nodes out of production](../images/shots/slurm-dark.png#only-dark)](../images/shots/slurm-dark.png)

## Alerts

The alerts, grouped by name, and the silences. Click an alert to see its details and the alerts related to it. The Rules tab lists the alert rules that Prometheus runs.

[![The Alerts page, with the alerts grouped by name](../images/shots/alerts-light.png#only-light)](../images/shots/alerts-light.png)
[![The Alerts page, with the alerts grouped by name](../images/shots/alerts-dark.png#only-dark)](../images/shots/alerts-dark.png)

A group of more than 10 alerts starts closed. Its line says the racks where most nodes have the alert, then how many other hosts have it. Once it is open, each of these racks has one line, and the other alerts are in a table. "Silence rack r202 2 h" opens the silence of [an operator](roles.md) on the nodes of the rack that its line names, those that have the alert: you can change its length, and it asks for a comment. A node of the rack that gets the alert later is not silenced.

[![The alert NodeDown on a cluster of 10,000 hosts, open: a line for the whole rack, then a table of the other alerts](../images/shots/alerts-storm-light.png#only-light)](../images/shots/alerts-storm-light.png)
[![The alert NodeDown on a cluster of 10,000 hosts, open: a line for the whole rack, then a table of the other alerts](../images/shots/alerts-storm-dark.png#only-dark)](../images/shots/alerts-storm-dark.png)

"By cause" puts each alert under the issue of its host, as [Operations](#operations) names it. A rack that is down is one line with all the alerts of its nodes, where "By name" has them in several groups. The hosts with the same issue share a line. Those in maintenance have a line for each reason, or one line for all when you cannot read the reason or BBUI has not read it yet. The alerts that no issue explains are at the end, under "No cause known". The filters work in both, the browser remembers your choice, and [your site chooses how the page starts](../configure/look.md#the-groups-of-alerts).

## Logs

The logs of every host, filtered by host, group, rack, unit, level or text. The rack filter is there when your inventory gives racks. New lines come in while you watch. For [operators](roles.md), on a site with Loki.

- **Hosts** takes the start of a name: `g04` keeps g041 and g042. Separate several with commas, such as `g04, io`. With a bracket anywhere in the field, every name must be whole, as in `c[001-016], io01`.
- **error**, **warning** and **info** are the levels. With the three on, the page also has the lines whose level BBUI does not know. Turn one off, and they go too.
- **Line contains** looks for exactly this text, in capitals or not. It is not a regular expression.

The page shows the newest 400 lines of [the time range](shortcuts.md#choose-the-time-range). To read older ones, narrow the filters. Click a line to read it whole. The "+" button beside its host then keeps the lines of that host.

[![The Logs page, with the filters above the newest lines](../images/shots/logs-light.png#only-light)](../images/shots/logs-light.png)
[![The Logs page, with the filters above the newest lines](../images/shots/logs-dark.png#only-dark)](../images/shots/logs-dark.png)

## Profile

Your own preferences: theme, where the news shows, time zone, notifications, keyboard, map style and saved filters. Open it from the user menu, at the top right. This browser keeps them.

[![The Profile page, on the Appearance tab, with the themes to choose from](../images/shots/profile-light.png#only-light)](../images/shots/profile-light.png)
[![The Profile page, on the Appearance tab, with the themes to choose from](../images/shots/profile-dark.png#only-dark)](../images/shots/profile-dark.png)

### Choose where the news shows

The Overview and Operations say [what is new since your visit](#what-is-new-since-your-visit). "New since your visit", in Preferences, has three cards, each with a drawing of the page. The choice holds for both pages.

- **Counter**, the one you start with: a number beside the title. Click it for the list. It takes no room on the page.
- **Banner**: a line under the title, with the three newest issues by name and how many others there are. The cross does what "Mark as seen" does: the line goes, and comes back when there is more. It adds a line to the page, so the list of the Overview may have fewer rows, or the page may go past your window.
- **Bell**: at the top of the notifications, on every page, with the three newest issues by name. The number on the bell counts the news with the notifications. When you open the bell, the notifications are read. The news stays in the number until you click "Mark as seen". The bell beats for a notification that you have not read, never for the news alone.

With nothing new, nothing shows. When nothing new came but a source has no fresh data, the banner turns orange and says which one. The bell says it too, with no number.

### Be told of a new alert

BBUI can show a notification of your system, or play a sound, when an alert starts to fire. Both are off until you turn them on, in Preferences. Then try them with "Send a test".

- **Keep BBUI open in a tab.** The notification comes only while the page is hidden, behind another tab for example. When it is not, the page itself shows the alert. The sound comes in both cases.
- **Notifications need HTTPS,** and your permission, which the browser asks for. Chrome on Android cannot show them: use the sound there.
- **The sound waits for a click each time you open or reload the page,** anywhere on it: the browser wants one first.
- **Only critical alerts count at first.** Choose "Warning and up" in "From" to add the warnings.
- **Alerts that start within 10 seconds make one notification and one sound,** at the end of the 10 seconds. Turn "Group bursts" off to be told of each alert apart, without the wait.

## Settings

The configuration of the site, for [admins](roles.md). You can try changes in the demo. On a live site the page is read only, and the values come from the [configuration](../configure/index.md).

[![The Settings page, open as an admin](../images/shots/settings-light.png#only-light)](../images/shots/settings-light.png)
[![The Settings page, open as an admin](../images/shots/settings-dark.png#only-dark)](../images/shots/settings-dark.png)
