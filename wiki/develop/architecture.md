---
icon: lucide/layers
---

# How it is built

The same pages show the demo and a live site. Only the source of the data changes:

```text
demo:       simulator  ─┐
                        ├─> real API formats ─> normalize ─> model ─> pages
live site:  packs, tools ┘
```

`src/data/wire.ts` describes the formats, `src/data/normalize/` reads them, `src/data/model.ts` is what the pages get, and `src/data/source.ts` is the interface that both sources implement. The simulator is in `src/sim/`, the live source in `src/live/`.

These are the choices that shape the rest.

## The real formats, from the first day

The simulator does not hand its objects to the pages. It writes what the packs, Alertmanager, Prometheus, Loki and slurmrestd would answer, and the normalizers read that.

The UI began as a demo that had to become real. This way, connecting a real site changed the transport and not the screens, and each demo exercises the code that reads a site. When a page needs a new field, add it to the format first, then to the normalizer and the model.

An open page makes its long lists again only when what they come from has changed (`src/data/normalize/keep.ts`). Two rules follow:

- **Whatever a kept list reads, and that can change, is in its `from`.** If a new field comes from an answer that is not there yet, add that answer too, in `src/data/normalize/index.ts` or `src/live/index.ts`. Without it, the page keeps showing the old value.
- **Nobody writes in a list of the snapshot.** The next snapshot may give the very same list. Copy it before you sort it.

## A simulator that repeats itself

The same seed (`DEFAULT_SEED`, in `src/sim/world.ts`) and the same size, started at the same time, give the same cluster. The simulator takes the time from its own clock and its random draws from a seeded generator. Only `src/sim/index.ts` reads the real clock, to drive the rest.

So a test can run minutes of cluster life at once, and a scenario plays the same way each time. `make lint` refuses `Date.now()`, `Math.random()`, a timer or a Node module in the simulator.

The Director is the only part of the simulator that the pages call. They get it from a React context of its own, `src/app/directorContext.ts`, and never through `DataSource`: a live site has none, and a page then shows none.

A live site never loads the simulator, not even when its configuration is broken: nobody must take an invented cluster for their own. `make test-build` checks it.

## The store's rules, written once

The store is what BBUI keeps itself: the notes, the claims, the logbook, the planned maintenances and the journal. Its rules are in `src/store/`: who may write, what a claim takes, which step of a plan is due, what a viewer sees. The simulator and the server both call them, because two copies would drift apart.

That is also why the server is in TypeScript. The rules run in the browser and in Node, so they read no clock, load no Node module and import only from `src/data/`. One suite, `src/store/contract.ts`, tests the simulated store, then the server on SQLite and on PostgreSQL.

## The browser asks the packs itself

Apache serves BBUI under `/webui/bbui/`, beside the packs. The browser logs in once, with an account of the packs, and sends that login to BBUI and to each pack.

BBUI has no accounts of its own, and what a page shows is never asked in the name of everyone: the pack applies the role of the person who asks. The price is the address: BBUI has to be on the same one as the packs.

## Its own charts, and links to Grafana

BBUI draws a few small charts, each beside the decision it helps with, and links to Grafana for the rest. It embeds no Grafana panel: Grafana refuses to be embedded unless the site allows it, and a panel does not follow the look of the page. Exploring with a query of your own stays in Grafana too.

## Probes stay in the inventory, thresholds in Prometheus

BBUI shows which inventory group gives each probe of a host, and helps to prepare a new one. It never writes the inventory: "Add a probe" gives the lines, and the site adds them and applies the role. Nor does it receive a site's own script, which would run as root on every host of a group.

BBUI offers no probe that only warns. In Supervision, what a failure does belongs to the host and not to the probe, so any probe can stop a node. A host already in error also gets no new event and no new action, so a mild probe would hide a serious failure that comes later. A warning is an alert rule.

The thresholds on a host's memory and temperature charts are those of [the alert rules that Prometheus runs](../configure/alert-rules.md). BBUI has none of its own for them: a high load and a full memory are normal on a node that runs jobs, and only the site knows what should alert.

## Issues are computed, not filed

Nobody opens or closes an issue on the Now tab of Operations. It exists while the packs or Alertmanager say that something is wrong with a node, and its stage follows from the state: a claim makes it Assigned, a maintenance moves it.

A node is in one issue at most. The first of these names it: a maintenance, a host down, a failed probe, another alert, Slurm down, Slurm drained. The others are listed with it, because most often they follow from the first. Nodes with the same cause that fail together are one issue, and whole racks have their own, with [thresholds the site can set](../configure/tiles.md#operations-thresholds). The code is `src/pages/operations/issues.ts`.

## One design for the tables

`src/components/table/` holds what the tables share: the density, the common cells and the widths of the window where columns leave. A page writes its columns with them, so a new table looks like the others, and a rule changes in one place.

## The buttons

An action has one icon, the same in the head of a page, a card, a row, a menu, a dialog and a foot. The icons are in one table, `ACTION_ICONS` (`src/components/actionIcons.ts`), and a button takes its own from there:

- **A button that acts has an icon.** One that only closes ("Cancel", "Close") or only shows something ("Open the plan", "Finish") has none, nor does a choice among others. `actionIcons.test.ts` reads the code of the buttons: it holds the list of the words without an icon, with the reason, and fails on any other. It does not follow an icon that comes in a variable or a prop: check that one by eye.
- **An icon alone has a name and a tooltip:** `tooltip` on an `IconButton`, or an `IconTip` around the button, which stays closed at a tap and when the focus comes from another button. The `title` of the browser does not show for the keyboard.
- **"…" ends the word of a button that asks something first**, in a dialog or a drawer. Nothing is sent at the click.
- **One button is filled in a foot, or in a step of "Back to production"**, and it is the last. So is the "Close" of a window that only says an error.

## The pages

Every page starts with a `PageHead` (`src/components/PageHead.tsx`) in a `PageFrame` (`src/components/PageFrame.tsx`), so that the buttons and the spaces are the same from one page to another. The two that say there is nothing there, an unknown address and an unknown host, have neither. `make lint` refuses the `PageHeader` of Cosmos anywhere else, and `tests/e2e/page-head.spec.ts` measures the pages.

| What they share      | The rule                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Buttons of the head  | 36 px high, 8 px apart. The order is what sets the page (`settings`), the links to a tool (`links`), then what acts (`actions`) |
| The filled button    | One at most, and the last (`main`): what is done the most on this page                                                          |
| Space under the head | 20 px on every page, and on every tab of a host, whose top must not move from one to another                                    |
| Space between blocks | 24 px, as between two cards. The Overview and the Overview tab of a host have 20 (`isTight`), to be seen whole in more windows  |
| Space under the tabs | 20 px, which the `Tabs` of Cosmos leave                                                                                         |
| Space under a filter | 16 px between the filters and the list they filter                                                                              |

## The drawers

Every drawer is an `AppDrawer` (`src/components/AppDrawer.tsx`), so that they all look and act alike. `make lint` refuses the `Drawer` of Cosmos anywhere else. "Customize" is the exception: Cosmos draws it whole.

| What they share  | The rule                                                                                                                                                                                                                                                                                                 |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Width            | `read` for one thing, such as an alert or a plan, `work` to act on it, `wide` for two columns. Each has two sizes: 448, 720 and 1024 px, then 520, 784 and 1280 px in a window of 2400 px or more. On a phone, a drawer takes the whole screen                                                           |
| The page behind  | It stays in use, and a click on another row shows that row in the open drawer. It is veiled under "Test a probe" and "Add a probe" (`hasForm`), where a form is being filled in, and on a phone                                                                                                          |
| Foot             | One line of buttons (two on the narrowest phones), each with [its icon](#the-buttons), the main one filled and last. "Reset", at the start, gives the choices back to the site. No "Close": the cross does it. A drawer with nothing to do has no foot. A link goes in the body, beside what it is about |
| Focus            | On the title when it opens and when it shows another row. Then back to the row that was clicked last, or to the heading of the page                                                                                                                                                                      |
| Keys of the page | They do nothing while the focus is in the drawer. Those of the whole application still work                                                                                                                                                                                                              |
| Slide            | In and out from the side, and at once when the person asks for less motion                                                                                                                                                                                                                               |

`src/components/drawerWidths.ts` alone chooses the widths. An issue takes `work` up to 1920 px and `wide` from there, where its table has room for one more column. It also gives the margin that the calendar of Planned takes beside the drawer of a plan, so that the days at the end of the week stay in sight. No other page makes room.

Draw a drawer inside a `DrawerSlot`, with what it is `of`, or null when it is closed. The slot keeps the last one while it slides out, then unmounts it: a closed drawer asks for nothing, and a form starts empty the next time. Give the drawer its `subject` too, such as the id of the plan: when it changes, the drawer shows another thing, so it goes back to its top and the focus to its title.

## The window of a result

An action has one window for its result, whatever opened it: the dialog that sent it, the bell or a table. `src/components/actions/ResultView.tsx` is the window, and `sentResult.ts`, beside it, says what it counts. Its choices:

- It never gives a count that nobody knows. A pack gives its results as the job ends, so until then the window says "running on 12 nodes".
- A node that was never sent is "Not sent", in orange, and not a failure. A batch that the pack refused is a failure, with its reason.
- "Retry" from the bell or a table asks first, with the nodes and the reason filled in, as the result may be old. There is no "Retry" for a job that ended with no result at all, since some of its nodes may be done, nor for "Probe now".
- It stays short on a large cluster. Past 200 failed nodes for one reason, it gives their set in place of a tag for each, cuts a set past 600 characters, and puts the reasons past the first 50 in one box.
- The notices say nothing of an action while its window is open in the same page. Closed before the end, one says the result.

## Views that follow the size of the cluster

At 10,000 hosts, a mark or a row per host makes a page ten screens tall, and a rack without power is one red line among 300. At 20, the marks are squares with no name. So the size changes what a mark or a row stands for: a host in a small cluster, a rack in a large one. `src/data/clusterSize.ts` cuts the sizes with the two numbers of [`maps`](../configure/look.md#the-map-of-the-cluster), always from the number of hosts in the inventory, so that two pages never disagree.

BBUI chooses the view, a site can set where it starts, and each person can take another one (`src/app/keptChoice.ts`). A view that makes no sense at a size is not offered there.

- **Whole** has one meaning, on the map as in Operations: more than `operations.stormRackPercent` of the hosts of the rack, and never a rack of one host.
- **A tile turns amber** from 10 % of its nodes out, and two of them. On an ordinary day of the demo's 10,000 hosts, that is 6 racks of 328. From 5 % it would be 86, which says nothing.
- **"Compute in production"** also turns red for a whole rack that is down. With 5 % alone, 493 nodes would have to fall.
- **A slice** of 32 names takes the place of a rack where the inventory gives none. It is never called a rack.

Dots, the view with a dot per node, is on trial. It draws on a canvas, which neither the keyboard nor a screen reader can read, so the counts by state and the buttons of the whole racks above it are in words. The counts of each island are in the picture alone: Racks and Bars give them to a screen reader. To remove it, take out `Dots.tsx`, `dotColors.ts` and their tests in `src/components/maps/`, then `dots` from `MapMode` in `modes.ts` and from `MAP_LAYOUTS` in `src/config.ts`: TypeScript names the other places in the code. It does not name the message of `maps.layout` in `src/config.ts`, the browser tests (`sizes.spec.ts`, `axe.spec.ts`) nor the wiki: search them for `dots`, in capitals too. A site that still asks for it then gets `auto`, and the banner names the key.

## The widgets of the Overview

Under "What needs someone" and the map, the Overview is made of lines of widgets. The page knows none of them by name: it draws the lines, and a registry says what each widget is. The lines come from `useOverviewChoices`: those of the site, or those that the reader arranged in the drawer of "Add widget". Settings opens the same drawer on its draft: `WidgetsPanel` is handed the choices that it shows and changes. All the widgets are in one box that wraps, so a card that goes to another line is not mounted again: it asks nothing more and its charts stay. A line has four places. From 1880 px of window it is one row, from 1400 px it has two places a row, and under that, one widget a row.

To add a widget:

1. Give it an id, a title and its number of places, one or two, in `WIDGET_INFO` of `src/components/widgetLines.ts`. The id is then a name that `config.json` may have. That file imports nothing: the configuration reads it, and the cards read the configuration. A widget that can be drawn in several ways has its `forms` there too, the default first. TypeScript then asks for its line in `src/pages/overview/overviewChoices.ts`.
2. Write its card in `src/pages/overview/widgets/`. It fills the height of its row. `isBeside` tells it that another widget shares that row, for a list that has to scroll there.
3. Add its entry in `src/pages/overview/widgets/registry.ts`: the card, its words and its small drawing for the drawer, and `isOffered`, which says whether this site and this reader have it. A widget that is not offered leaves its room to the others. One that only lacks a setting is offered, and its card names the setting. A need that no widget had yet is one more field in `useWidgetSite.ts`.
4. Say what it is in [the widgets that a site may name](../configure/tiles.md#the-map-and-the-widgets). To show it on a site that has written nothing, put its id on a line of `DEFAULT_OVERVIEW.widgets`, in `src/config.ts`.

TypeScript names an entry that is missing, and the drawer offers a widget that is on no line. Such a widget is not mounted, so it must ask for its data itself, in its card.

Four choices hold for every widget:

- **The title, the banner of an outage, the tiles and "What needs someone" are not widgets.** Nobody can hide them or move them: without them, the page could look calm on a bad day. "Display" can hide one tile alone, that of the CPUs and the GPUs.
- **A choice lasts until the site changes its own value.** The lines are one choice, the map another, and so is each form. The browser keeps them (`src/app/keptChoice.ts`).
- **A widget that is not offered now is not lost.** The reader has another role, or a pack went away. The drawer does not show it, and keeps it after the others when a line changes (`withOthers`). It comes back with what it needs.
- **Arrows, and no drag and drop.** They work the same with a mouse, a finger and a keyboard, and a screen reader says the new place.

## A relay that only reads

The browser reaches Alertmanager, Prometheus, Loki and slurmrestd through BBUI's server. The relay takes `GET` only, for the paths listed in `server/relay/paths.ts`, each with the role it needs. Anything else is a 404 or a 405, and never reaches the tool.

A short list is easy to check, and the token of slurmrestd stays in the server. A new path comes in the pull request that uses it.

## A worker for what nobody asks for

A claim ends when its nodes are back in production, with no page open. So the server has a worker, in `server/worker/`, which asks the packs with an account of its own. It reads them every 30 seconds through `src/data/normalize/`, as the pages do, and calls the rules of `src/store/`.

One server per database does this work. It holds a lease in the database, renews it every 10 seconds, and loses it after 60 without a word. Each write of the worker checks the lease in its own transaction (`asLeader`, in `lease.ts`), so a server that was stuck writes nothing late. The packs are never called inside a transaction.

It also keeps when a failure was first seen, for those that the packs do not date, with the rules of the pages: the signals of a node are in `src/data/signals.ts`, which both read. The summaries of a round do not say since when Slurm holds a node, nor what a pass could not check, so this step reads the packs' lists, which are long. It asks for them only when the summaries changed, when a time it holds looks over, and every 10 minutes. It runs last, so that the claims and the plans of a tick do not wait for the lists. The next tick does. A pass can run between a summary and a list, so a check is over only when the list is not the older of the two and does not name it.

The worker also runs the planned maintenances, and there it changes the cluster. Three choices come from that:

- **A step is written before the packs are called, and closed once they have answered.** A server can stop between the two, and an answer can be lost. The next one does not guess: it asks the packs. The reason of a drain and of a maintenance names the plan, and the jobs of the Slurm pack say what became of a call.
- **The nodes are read just before each group of calls.** Somebody may have taken one meanwhile, and a plan must not undo what a person did. The round of reads of the claims is too old for this.
- **A plan needs less than a claim.** It asks Slurm and Supervision, and goes on when Prometheus is down. The worker keeps apart a pack that is silent, for which the plan waits, and a pack that the site does not have, which it does without.

A server that has not renewed its lease for 30 seconds changes nothing on the packs. A call may last 30 more, and another server takes over after 60, so two servers do not act at once. This needs their clocks to agree.

The rules of a plan are in `src/store/plans.ts`, where the simulator takes them too: see [the rules](rules.md#a-plan-brings-back-what-it-took-out-and-nothing-else).

## SQLite by default

One container and one file are enough: there is no database to install, and SQLite comes with Node. A site that already runs PostgreSQL can [use it](../install/database.md).

The queries in `server/db/repository.ts` run unchanged on both. What differs is in `sqlite.ts` and `postgres.ts` beside it. A change of schema is a new pair of files in `server/db/migrations/`, one for each engine. Never edit a merged one: a site may have run it.

The files are named `NNNN_name.sqlite.sql` and `NNNN_name.pg.sql`, numbered without a gap, in plain SQL. They hold no `BEGIN`, `COMMIT`, `ROLLBACK` or `PRAGMA`: the engine opens the transaction.

A new pair also needs:

- the checksum of its files, in `server/db/migrations.test.ts`;
- in `server/db/testing.ts`, rows of what the schema before it was the first to keep (`OLD_ROWS`), and what must come back of them (`testOldRows`);
- the new number of the schema, in `server/main.test.ts`, `docker/db-image.sh` and `lab/tests/relay.test.ts`, and in the examples of this wiki, which `make test-docs` names.

## Data that ages turns gray

A pack says how often it refreshes. Once its data is older than three of these periods, it counts as unknown, and a host that no pack says is in error or in maintenance turns gray. The cluster page of the packs has the same rule, and BBUI's copy is in `src/data/rules.ts`.

Old data must not pass for fresh. So a source that stops answering keeps its last data on the page with its age, and a banner names it and says what is missed: an Alertmanager that is down must not read as "no alerts". One rule decides that a source is down or old (`outagesOf` in `src/data/outages.ts` and `servicesOf` in `src/data/services.ts`), for the banner and for the word at the top of the Overview. If Operation or Slurm goes silent, BBUI leaves that pack out of the state of the hosts, and the map says so. [What works on a live site](../install/live-site.md#how-often-bbui-reads) says what happens with each source.
