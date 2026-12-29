# The Operations page

Status: answers folded in (2026-12-15); waiting for the maintainer's review in its pull request

The targets are three mockups in `.superpowers/sdd/2026-12-15-operations/` (local, git-ignored), as HTML and PNG:

- `operations-mockup`: the header, the "Since your last visit" band, the Journal and Planned tabs, and the Overview tiles. Its O1 and O2 are superseded.
- `operations-now-mockup`: the Now tab. O5 (stage counters and a table) is chosen, with O3's detail panel opening on a row click, and the "storm" grouping. O4, O6 and O7 are not.
- `operations-actions-mockup`: A2, the host page's Power ▾ and Actions ▾ menus applied to the checked nodes, with the common dialogs. A1 and A3 are not.

The mockups fix the structure and the content, not the pixels: the page uses Cosmos components.

The maintainer's decisions are in `.superpowers/sdd/2026-12-14-open-points-choices.md`, sections "HOST PAGE DECISIONS", "BBUI STORE DECISIONS", "LATER", "OPERATIONS PAGE brainstorm", "OPERATIONS", "OPERATIONS NOW" and "OPERATIONS ACTIONS". Below, "(maintainer)" marks the maintainer's decisions and "(my call)" marks mine. The maintainer answered the draft's questions on 2026-12-15: each answer is written where it applies, and the answers are listed at the end with my calls.

This spec builds on the host page spec, `docs/superpowers/specs/2026-12-15-host-page-v2-design.md` (PR #51), called "the host spec" below. It reuses its action names, its menus, its simulated BBUI store and its Back to production steps. Where Operations changes something the host spec defines, section 15 says so.

## Why

- Nothing answers "what is broken, and is anyone on it?". Alerts, Hosts and Slurm each hold a part.
- A rack that loses power gives 32 NodeDown alerts, 32 Slurm downs and 32 BMC errors: a hundred rows for one incident.
- Who handles what, what was done last night and what is planned for Thursday live in chat and in people's heads. Nothing records why an operator acted.

One page puts it together: what is broken and whether anyone is on it, what is in maintenance, what is planned, and what changed since I left. It serves four uses (maintainer): the interventions board, the journal, planning, and the handover.

Inspiration: notificator (team acknowledge and claim, comments, history, silences from the UI), and the incident panel of PagerDuty and Opsgenie.

## Vocabulary

- **Signal:** one thing wrong on one node, read from a pack or from Alertmanager: a failed check, a Slurm drain, a firing alert.
- **Cause:** what a signal says is wrong, as a key: `alert:NodeDown`, `check:dmesg`, `slurm:down:Not responding` (section 3).
- **Item:** one row of the Now tab: nodes that share a cause, grouped by the storm rule, in one of four stages.
- **Issue:** an item in the Detected or Taken stage, a problem not yet in maintenance.
- **Claim:** "I'm on it" on a node, as the host spec defines it.

## Goals

1. **A page "Operations" at `/operations`**, in the sidebar, with three tabs: Now, Journal, Planned (maintainer).
2. **Issues are computed, never typed:** nodes in error, drained or down, and firing alerts, grouped by cause, unclaimed first (maintainer).
3. **The storm rule:** the same cause within 5 minutes is one item; past 3/4 of a rack, the item is named by the rack. Both thresholds are in Settings (maintainer).
4. **Four stages, from the real state:** Detected, Taken, In maintenance, Back today. Nobody drags an item (maintainer).
5. **A detail panel** on a row click: the nodes, what they have in common, the actions, the thread (maintainer).
6. **Multi-node actions with the host page's menus**, applied to the checked nodes, with one dialog for every surface: a required reason, the computed impact, the result per node (maintainer).
7. **Guards for large sets:** type the count above 16 nodes; power in batches of 8 every 10 s; power on more than one node is admin only (maintainer).
8. **A journal** of what was done through BBUI, searchable (maintainer).
9. **Planned maintenances** that drain, start maintenance and bring the nodes back at the set time (maintainer).
10. **A handover band** "Since your last visit", and four tiles with the handover line on Overview (maintainer).

## Out of scope

- **A ticket tracker.** No item typed by hand, no close button, no priority, no status set by hand. An item exists while the packs say so (maintainer).
- **More than one Alertmanager** (maintainer).
- **O6's view by person, O7's map, and the single-key shortcuts** of O3 (maintainer).
- **Suggested next steps per alert (A3).** Later, on top of A2 (maintainer).
- **A Stop button for power batches** (maintainer).
- **Hosts bulk actions.** They come later (maintainer, "LATER"). This spec builds the pieces they will share (section 7).
- **Assigning an item to someone else.** A claim is taken by the person who works on it. Assignment needs accounts (my call).
- **The rest of the phase-2 store:** alert history and stats, following a node or a group, shared saved filters, sync between browsers, accounts.
- **Editing a plan, recurring plans, Slurm reservations.** Cancel and plan again (my call).
- **Job end times in the impact.** The model has none, and adding them means a new draw or a scheduler change (my call).
- **O3's "Show rack r04 on the map" button.** It is not in A2.

## Anti-goals

- An item moved between stages by hand, or a stage that disagrees with the packs and the store.
- An item built from data older than three refresh periods of its pack.
- One incident spread over dozens of rows, or one row that hides a different cause.
- A guard that another surface can bypass: the palette, the host page and Hosts go through the same dialog.
- An action on many nodes that does not say, node by node, what happened.
- A disabled control that does not say why.
- A text someone wrote shown to a viewer. The README rule says "A viewer gets the summaries only".
- Claims, notes, journal entries or plans that look shared and kept while they live in one tab until reload.
- `Date.now`, `Math.random`, `setTimeout` or `setInterval` in `src/sim/`. A new random draw, or a change to the seeded pack figures that tests pin.

## Before the code

- **Host spec PRs 9.1 to 9.5 are merged.** Operations reads their action names (`actionAsks.ts`), the store with notes, claims and the logbook, `productionOf` and the Back to production steps, and the Actions menu.
- **Cosmos wave 1 is released, and BB UI is on it (8.4).** 9.3 waits for it, so 10.x comes after it whatever it uses. "Delivery" says which 10.x PR uses which piece.
- **8.3 is merged:** each check has its label and its short id ("Kernel errors" `dmesg`).

## Approaches

All seven are my calls.

**Where a claim lives.**

| Approach | Chosen? |
|---|---|
| On the node, as the host spec's "I'm on it" | Chosen |
| On the item, under a key of its own | An item is computed: it regroups as nodes come and go, by two settings. A node never moves, the host page already shows its claim, and phase 2's store need not know the grouping |

So a claim survives a refresh and any regrouping. An item is Taken when one of its nodes is claimed, and a claim ends when its item ends (section 4).

**Whether a node can be in two items.**

| Approach | Chosen? |
|---|---|
| One item per node: the node's main cause names it, its other signals are listed under "Also on these nodes" | Chosen |
| One item per signal | A dead node is NodeDown, Slurm down, a BMC error and BlueBanquiseHostError: four rows for one fact. Actions apply to nodes, so a node in two rows could be acted on twice |

**The detail panel.**

| Approach | Chosen? |
|---|---|
| A Cosmos `Drawer` at the end, non-modal (`withBackdrop={false}`), in the URL as `?issue=` | Chosen: triage goes row to row, and a click on another row switches the panel |
| A modal `Drawer`, as on Alerts | One more click per row |

**Where power batches run.**

| Approach | Chosen? |
|---|---|
| In the browser: each batch is a pack call with the user's own login | Chosen |
| In the BBUI backend | It would call the Operation pack for the user, with a service account. The README says the user's own login, never a service secret |

The cost: if the tab closes, the batches not sent yet are never sent. The dialog says so.

**Who writes the journal entry of an action.**

| Approach | Chosen? |
|---|---|
| The client, once the pack accepts the action: who, what, which nodes, why | Chosen: in phase 2 the browser calls the packs through nginx, and the BBUI backend does not see the call |
| The store, watching the packs | The backend would have to poll every pack and guess who did what |

The entry records what was sent; the result stays in the pack's job.

**Where the thresholds live.**

| Approach | Chosen? |
|---|---|
| Team-wide, in Settings, Configuration, written to `config.json` | Chosen: the grouping decides what everyone calls one item, and a handover needs the same picture for both people |
| Per user, in Preferences | Two people would see a different number of items |

**What the thread holds.**

| Approach | Chosen? |
|---|---|
| The notes and journal entries of the item's nodes since it started; a comment is a note on every node of the item | Chosen: it shows on each host page too, and it needs no item identity |
| Comments kept on the item | An item has no stable identity to hang them on (first approach) |

## Where the page differs from the mockups

- Silence… carries no dot and Actions ▾ does not count a firing alert, as the host spec counts production states only (section 7).
- The mockups' "Power cycle" is "Power reset", the host spec's name. There is no cycle item.
- The impact does not date job ends ("3 end within 1 h"): it counts running jobs and their users (out of scope).
- The silence durations and the power dialog without Stop are the maintainer's later answers.
- "Take out of production" keeps the host spec's behavior and text: maintenance starts once the drain job succeeds, not "once its jobs end".
- The journal line of the result names the nodes it was sent to, not only those that succeeded. A Retry writes its own line.
- The panel's node table has no temperature column. Its Cause column shows the cause's label on one line, the alert's name for an alert, and the alert's summary is the cell's title, which an operator reads on hover (section 6).
- The panel names the checked nodes in a line under its controls, "On the 4 checked nodes: c[301-304].", not in the first line of the Actions menu as A2 draws it (section 6).
- The Actions menu keeps the host page's group order: Production, Alertmanager, Supervision, Slurm. A2 puts Alertmanager first, then Slurm and Supervision (section 7).
- A journal row opens the node's Events tab, not "the right date": the host page has no time travel.
- The Planned tab follows the Times preference, not always UTC. Racks hold 32 compute nodes, as in the simulator, not 96.
- The mockup's caption has the plan's detail list "the Slurm jobs that end before the window". The model has no job end times (Out of scope), so the panel shows the nodes and their state, and the dialog counts the running jobs.
- The Overview's four Operations tiles share one row from about 1440 px, or with the sidebar collapsed. Below that they sit two by two, and in one column on a phone, as the Cosmos `KpiGrid` steps its columns, the same as the KPI row above them.

## Design

### 1. Placement and routes

- **Route** `/operations`, page `src/pages/Operations.tsx`, title "Operations". Viewers open it (section 12).
- **Sidebar and palette:** a `PAGES` entry "Operations" after Overview, with a `ClipboardList` icon, `operatorOnly: false`. The palette lists it like the other pages. No `g` shortcut: the maintainer did not choose shortcuts for this page.
- **Tabs:** Now (default, out of the URL), Journal (`?tab=journal`), Planned (`?tab=planned`). An unknown value opens Now. A tab change replaces the URL entry and keeps the other parameters, as the host page does, but `?since`: it is the visit on Now and a time on the Journal.
- **Overview:** four tiles and the handover line (section 10).

### 2. Header, band and tabs

**Header.** A Cosmos `PageHeader`:

- Title "Operations", and the line "atlas, 488 hosts. You are jdoe (operator)."
- A "Demo" badge after the title: the host spec's badge, once for the page, for "claims, notes, the journal and the plans". Its tooltip: "Kept in this tab until reload. BBUI keeps claims, notes, the journal and the plans in its own database in phase 2, shared by the team." (my call).
- "Plan a maintenance" (section 9) and "Add a note" (a node set and a text of 1000 characters, on one line or several since #347). For a viewer, both are disabled with "Operator role needed."

**Since your last visit.** A band under the header, on every tab.

- Text: "Since your visit, yesterday 18:04 UTC:", then four counts:
  - "4 new issues" opens Now with `?since=visit`, where the items that started after the visit are marked "New";
  - "2 returned to production" opens Now with `?since=visit&stage=back`;
  - "3 notes" and "1 maintenance started" open Journal, kind Notes or Maintenances, since the visit (`?since=<visit + 1 ms>`), or on its last 24 hours (`?period=24h`) with no visit. For a viewer they are plain text: the Journal is locked.
- A count of 0 is left out; with none, "Nothing new since your visit". At the end: "See what changed", which opens Now with `?since=visit` (my call), and "Mark as read".
- "Nothing new" only when BBUI can tell. With no count, while a source of the issues (Alertmanager, Supervision, Slurm or the host list) has no fresh data, or the store no longer gives its board, the band says so in the words of the empty table: "Supervision has no fresh data since 08:50". A source that sends no action has no returns and no maintenances started, so with no count the band says "No new issue or note since your visit". Before the board's first answer there is no band.
- New issues are Detected and Taken items that started after the visit. Returned counts the board's back entries after it (section 4). Notes and maintenances are the board's `since_last_visit` counts: entries written by someone else, as my own writes are not news to me (my call).
- **Two windows, two names** (my call). The band counts since my visit; the Back today counter and tile count since midnight. They never share a word: the band and the `?since=visit` view say "since your visit", "new" and "returned", the default view and Overview say "today" and "Back today". With `?since=visit`, a removable chip "Since your visit, yesterday 18:04" sits above the table. A counter still counts the rows it filters to, so a pick never shows more than it says: Detected's and Taken's lines read "N new since your visit", and the fourth, "Returned since your visit", counts the returns since the visit.
- **The last visit** is the time of my last "Mark as read", kept per user by the store (section 11). It moves only on that click, so a reload or a visit does not lose the news (my call). With no record, the band counts the last 24 hours and says "In the last 24 hours".
- "Mark as read" sets it to now. A viewer can mark as read: it is a personal marker, not an action on the cluster (my call).

**Tabs.** Cosmos `Tabs`. Now carries a badge with the number of issues (Detected and Taken items). Planned carries the number of plans scheduled or running in the next 7 days. Journal has none.

### 3. Items: signals, causes and the storm rule

The items are computed by a pure function, `itemsOf(snapshot, board, details, config)` in `src/pages/operations/issues.ts` (signature in section 11). It reads the snapshot (hosts, alerts, silences), the board (claims, first-seen times), the host details of the nodes in maintenance, and the thresholds.

**Signals.** A pack with no fresh data gives none (three refresh periods, the BlueBanquise rule).

| Source | Signal on a node | Cause key | Label | Since | Rank |
|---|---|---|---|---|---|
| Supervision | in maintenance | `maint:<by>:<reason>` | the reason ("DIMM B2 swap") | `maintenance.since` | none |
| Alertmanager | `NodeDown`, firing or silenced | `alert:NodeDown` | "Node down" | the alert's `since` | critical |
| Supervision | a failed or latched check | `check:<id>` | "Kernel errors (`dmesg`)" | the newest `Error` event, when it names the check, else first seen (below) | error |
| Alertmanager | another alert with a `host` label, firing or silenced | `alert:<alertname>` | the alert name | the alert's `since` | its severity |
| Slurm | down | `slurm:down:<reason>` | "Slurm: down, Not responding" | `slurmReasonAt`, else first seen (below) | error |
| Slurm | drained or draining | `slurm:drain:<reason>` | "Slurm: drained, IB link flapping" | `slurmReasonAt`, else first seen | info |

- **Which check.** When several checks fail, the cause is the first in the pack's order: the SSH gate, then the checks by name, then `drift`. A latched error whose checks pass now takes the first check named by the host's newest `Error` event ("Failed: …"). When that event has left the feed, the cause is `check:latched`, "Latched error".
- **The Slurm reason** is read without its `[<user>]` or `supervision:` prefix, so `supervision: dmesg`, `[supervision] dmesg` and `[jdoe] dmesg` are the same cause.
- **An inhibited alert** is a signal of its node and never names it: NodeDown already does.
- **A silenced alert** still makes a signal. The problem is still there, and the row marks it "Silenced until 15:00" (my call). It holds a claim on its node too (section 4).
- **A pending alert** is not a signal.
- **An alert with no `host` label** is not an item: it is about no node, and no node action applies (my call). Under the table, a line reads "1 firing alert is not about a host: Alerts", linking to `/alerts`.
- **Stale data.** When Slurm or Operation has no fresh data, the tab shows a notice above the table: "Slurm has no fresh data since 10:02 UTC: drains and downs are left out until it answers." A host whose Supervision state is `unknown` gives no check and no maintenance signal.

**One cause per node** (my call). A node's cause is its first signal in this order:

1. in maintenance;
2. `NodeDown`;
3. a check;
4. another alert, most severe first, then the oldest, then by name;
5. Slurm down;
6. Slurm drained.

The node's other signals are listed with the item ("Also on these nodes: SSH reachable (32), Slurm down (32)"). A node with no signal is in no item.

Why: a maintenance says why someone took the node out; a node that is gone explains everything else on it; BlueBanquiseHostError and NodeBMCUnreachable only restate a check, which on_fail drained the node for; a drain is most often the consequence of the rest.

**Grouping.**

1. The nodes with the same cause key are sorted by the time of their signal.
2. The first node starts a group. A node joins the current group when its time is at most `stormWindowMin` (5 minutes) after the group's first node. Otherwise it starts the next group (maintainer). The window is anchored on the first node, not chained, so a slow cascade over an hour does not become one row (my call).
3. Maintenance groups the same way: same `by`, same reason, started within the window.

**A signal with no time of its own** (a Slurm reason with no `reason_time`; a check the newest `Error` event does not name, as one that starts failing once the error is latched, since a latched host writes no new event) takes its **first seen** time: the snapshot time when the UI first saw it (my call). The UI sends the keys (`<host>|<cause>`) of such signals to the store whenever their set changes, on every revision of the board and at least every ten minutes, with the snapshot's `now`; the store keeps the first time of each key and drops a key a day after it was last sent, so a pack that goes stale for a while does not start the times over (section 11). The UI also sends the keys whose failure is over, as their pack says (the check was run and passed, with no latched error that may be its own; the node is back in Slurm), and the store drops those at once: the next failure starts with its own time. A hidden tab reads no pack: its reports, with `held_only`, keep the times that the store holds and add none, so they do not bring back a failure that is over. With no operator's page shown between the repair and the next failure, nobody says that the first is over: the old time stays for a day, and for as long as a hidden tab goes on reporting it (until the worker reads the packs). Only an operator's or an admin's UI sends them: the keys carry Slurm reasons, and the store answers a viewer 403. So the time survives a re-render and a reload, is the same for two people, and comes from the world clock in the simulator. It goes into the window like any other time, so the rack rule applies to these signals too.

**The whole racks go first** (#473, 2026-12-29). Each rack has a window of its own: the first one, from one of its nodes, where it is whole. Those racks leave the nodes of the cause before steps 1 and 2, so a node that fell just before, elsewhere, no longer keeps a rack from being named. The racks that start to fall within one window share a row. The rack rule below gives the share and the titles.

**The rack rule** (maintainer). For each rack a group touches, the share is the group's nodes in that rack divided by every inventory host with that `rack`, whatever its type: a PDU takes them all (my call). In the simulator `r00` holds 40 service, storage, login and management hosts. A share strictly above `stormRackPercent` (75) names the group by the rack. The rule applies to issue groups only, never to maintenance items, and an issue keeps its rack name once someone takes it (my call):

- `NodeDown`: "Rack r05 is down";
- any other cause: "Kernel errors (`dmesg`) in rack r05";
- several racks: "Racks r05, r06 are down".

With 32 nodes per rack, 24 nodes is exactly 75% and is not named, 25 is. Nodes of the group outside the named racks show as "+ 3 nodes".

**An item's age** (#333, 2026-12-27). A node is as old as its oldest signal with a known time, whichever signal gives the title: a node drained yesterday does not become new when the alert about the drain fires. An issue starts with the first signal that names it, or before when every node with a known time had an older signal: then from when the last of them did, so one old drain does not make a whole rack old. On a live site, where the lists give no time to a failed check, a group of them starts when its last node failed. With no time known, the age is "unknown". The grouping above and "New" still go by the signal that gives the title, and a maintenance starts at its own time.

**Its row** is keyed by its folded node set, the DataTable `rowKey`: a node is in one row at most, and a cause carries free text. The panel's URL holds one node, `?issue=c129`: a node is in one item at most, so the node finds its item after any regrouping. When that node is in no item any more, the panel says "This issue is over" with its last title, as Alerts' panel says an alert is gone.

**The seeded world, at the start,** gives these items. The e2e tests and the user guide's screenshots can rely on them, except Back today, which depends on the time of day:

| Stage | Items |
|---|---|
| Detected | c330 "BMC answers (`bmc`)" 2.2 h; io07 "Disk health (SMART) (`disk_smart`)" 52 min; c145 "Services running (`services`)" 41 min; login3 NodeHighLoad 18 min; svc4 NodeClockSkew 3 h, silenced |
| Taken | c017 "Kernel errors (`dmesg`)", mlefevre; c098 "Slurm: drained, IB link flapping, investigating", alice, no update for 2 h 40; io11 LustreOSTSpaceLow, jdoe |
| In maintenance | g013 "GPU firmware update", mlefevre; c[211-212] "DIMM B2 swap", jdoe |
| Back today | c088 "Fan replaced", alice; c122 "DIMM A1 swapped", mlefevre |

c288's NodeMemoryPressure fires 95 seconds after the start and joins Detected. The claims, notes and back entries come from the store's seeds (section 11).

### 4. Stages

A stage comes from the state, never from a click. "Take it" changes a claim, which is state too.

| Stage | When | Who |
|---|---|---|
| Detected | A problem item none of whose nodes is claimed | nobody |
| Taken | A problem item with at least one claimed node | The holders of its claims |
| In maintenance | A maintenance item | The holders of its claims; with none, "started by mlefevre" |
| Back today | A node that came back to production today (below) | Who brought it back |

- **A partial claim** keeps the item whole. The item is Taken, and its Who cell reads "jdoe, on 21 of 32 nodes" (my call).
- **A claim ends when its item ends** (maintainer): when all its nodes are back in production. A claim holds the nodes taken together by one "Take it" (my call). It ends when every one of them is clear: `productionOf` says in production and no alert fires on it, silenced or not, as a silence mutes the alert and not the problem, and Now keeps its item. So an alert-only issue ends when its alert resolves (my call). The store writes the end in the journal (a `claim` entry `ended`, text "Back in production", by `bbui`), which the Journal shows as "c[301-304]  Claim ended: Back in production". Claim entries read "Took it", "Took it over", "Released" and "Claim ended". In the POC the simulator checks it in a step of the tick, with no draw; in phase 2 the BBUI backend does, as it does for silences. A new problem on the same node starts again from Detected. "I'm done" still ends a claim at once.
- **Back today** comes from the board's `back` entries (section 11), as the packs keep no "back" event:
  - Each End maintenance or Resume entry written since midnight, in the zone of the Times preference, is a candidate. Plan endings write these entries too (section 9).
  - Its nodes count when `productionOf` (host spec) says they are in production now and they are in no item. A node counts once, in its newest entry.
  - Title: the entry's `title`, which the store picks: the newest logbook entry on those nodes written while they were out, else the newest note, else the entry's reason. A viewer gets "Back in production".
  - Back at: the entry's time.
  - Out: the entry's time minus its `out_since` (section 7), or "time out unknown".
  - Actions run outside BBUI leave no entry, so their nodes do not show here. The README says so.

### 5. The Now tab

*Since #176, `2026-12-27-tables-design.md` (sections 2, 3 and 7) sets the order of the columns, what Age and Last update say at each stage, the link on the nodes and the look of the actions, in place of what the table below says.*

**Stage counters.** A Cosmos `PipelineStages`, `showConversion={false}`, selectable. A pick filters the table on that stage, in the URL as `?stage=detected` and so on. A second pick of the same stage clears it (`clearable`, since Cosmos 0.18.0), and while a stage is picked a "Show all stages" button after the strip does the same.

| Stage | Dot | Count | Line under it |
|---|---|---|---|
| Detected | danger | Items | "5 nodes · oldest 3 h (svc4)" |
| Taken | warning | Items | "1 without news for 2 h", else "4 nodes" |
| In maintenance | info | Items | "3 nodes · 1 ready to finish" |
| Back today | success | Rows | "median 2 h 06 out of production" |

A node is "ready to finish" when steps 1 and 2 of its Back to production are done (host spec, section 7): a record is written and every probe passes, so only actions are left.

**Filters,** in one row above the table:

- A `SegmentedControl`: "All 12", "Mine 2", "Unclaimed 5" (`?who=mine`, `?who=unclaimed`).
  - Mine: an item with a node I claim.
  - Unclaimed: an item, Back today aside, with no claimed node.
- "Group by", a `Select`: Cause (the default), Person, Rack (`?groupby=`; `?group=` is the Journal's function group). Person and Rack regroup the rows: an item with nodes claimed by two people, or spread over two racks, becomes one row per person or per rack, with the same cause (my call). `DataTable` has no grouped rows, and a row stays one thing to act on.
- A search, "Filter nodes, causes, people…" (`?q=`). It matches a node name (also inside a folded set), the label, and the names in Who.

**The table.** A Cosmos `DataTable`. Default order: stage (Detected, Taken, In maintenance, Back today), then rank, then the oldest first. So the unclaimed come first, the worst first (maintainer).

| Column | Content | Sort |
|---|---|---|
| Stage | Detected, Taken, Maintenance or Back badge. My items have a blue edge on the row and "yours" read out | Stage order |
| What | The chip (Critical, Error, Down, Warning, Info, Drained, Maintenance), then the label. A second line: "Also: SSH reachable (32), Slurm down (32)", "Silenced until 15:00", "New" | Label |
| Nodes | The folded set in mono, its count, and the named rack: "c[129-160] (r05, 32)" | Count |
| Age | Detected and Taken: the age with its color. Maintenance: "since 09:12". Back: "back 10:41" | Time |
| Who | Avatars and names; "you"; "nobody" in muted text | Name |
| Last update | Below | Time |
| (action) | Detected: "Take it". A one-node maintenance item ready to finish: "Finish". Nothing otherwise | none |

- **Age colors** (maintainer): green under 30 minutes, amber under 2 hours, red beyond. These are the defaults of `ageAmberMin` and `ageRedMin` (section 13). The color is a dot before the text, and the text carries the value, so the color is never alone. They apply to Detected and Taken only: a maintenance is planned work (my call).
- **Last update:**
  - The newest of: the board's `last_updates` entry of each of the item's nodes, and a drain by a person (`[mlefevre] …` at `slurmReasonAt`). Each counts when written after the item's start, or after that node's own failure when it is earlier. Now never reads the paged journal (my call).
  - It reads "25 min · "rebooting it"", or nothing. A claim entry reads by its label ("Claim ended by bbui"), as it has no text of its own. A viewer gets who, when and the kind: "25 min · note by jdoe".
  - Maintenance: "step 2 of 5 · waiting for the NVMe" for one node, the first step not done (host spec, section 7), "2 of 4 ready to finish" for more.
  - Back: "out 3 h 12".
- **No update for 2 h** (maintainer). A Taken item whose last update is older than `noUpdateMin` (120) reads, in amber, "No update for 2 h 10".
- **Take it** claims the item's nodes that nobody holds. When every node is someone else's, the button reads "Take over…" and asks first, with the host spec's text. **Finish** opens `/hosts/<node>`, and `/hosts/<node>#back-to-production` once the host page's Back to production card has that anchor and takes the focus when the hash names it.
- **A row click,** or Enter on a row, opens the panel (`?issue=<first node>`).
- **Empty states** (Cosmos `EmptyState`):
  - no item at all: "Nothing to handle", "No node is in error, drained, down or in maintenance, and no alert fires on a host.";
  - filtered out: `DataTable`'s own "Clear filters".
- **Paging:** 25 rows a page, as the other tables.

### 6. The detail panel

A Cosmos `Drawer`, side `end`, non-modal, 45rem wide (720 px) as O3 draws it, past Cosmos' largest size, `lg` (28rem), and never wider than the screen. It opens on a row click and its node is in the URL (`?issue=c301`). Escape or Close removes the parameter and gives the focus back to the row.

**Header:**

- The chip and the title ("HostHighTemperature in rack r10").
- A line: "4 nodes · since 11:08 (12 min) · nobody on it", or "mlefevre is on 3 of 4 nodes since 09:10".
- The claim button: "Take it", "Take over…" or "I'm done". "I'm done" releases my claims on the item's nodes.
- Then the host page's three controls for the checked nodes: "Probe now", "Power ▾", "Actions ▾ (N)" (section 7).
- Under them: "On the 4 checked nodes: c[301-304]."

**Nodes.** A `DataTable`, `selectable`, every node checked when the panel opens. The check state is not in the URL (my call). One line per node, every node on one page: an item is a rack or a storm group at most. Each column is as wide as what it shows, Cause takes the rest, and Node stays in view when the table scrolls sideways.

| Column | Content |
|---|---|
| Node | Link to `/hosts/<node>` |
| Cause | The node's own signal, on one line: the alert's name, "Kernel errors (`dmesg`) latched 15 min ago", the Slurm state and reason. An operator reads the alert's summary on hover. In maintenance: the Back to production step. A Back today row has no Cause column |
| Slurm | The `SLURM_LOOKS` badge, or "Not a Slurm node" |
| Jobs | Running Slurm jobs on the node |
| Power | The Operation look |
| Who | The claim holder |

**What they have in common,** a list of facts computed by `factsOf(item, snapshot)` in `facts.ts`:

1. Where: "Rack r10: 4 of 32 nodes". The groups when all nodes share them: "fn_compute, hw_supermicro_as2125".
2. When: "Started within 3 minutes of each other", or "Started over 2 h 10".
3. Slurm: "Partitions cpu, preempt", when all share them; "6 running jobs, 4 users".
4. Also on these nodes: the other signals, counted.
5. The same cause elsewhere: other items with the same cause key. For example "Kernel errors (`dmesg`) also on c017, for 3 h, mlefevre is on it" (O3's "c017 had the same").
6. Silences that match: "Silenced until 15:00 by akim: chrony rework on svc4", with "Expire…" for an operator. A viewer reads "Silenced until 15:00" alone (#434).

**Thread.** A Cosmos `CommentThread`, oldest first, for operators only. It holds the entries on the item's nodes since the item's start, or on each node since its own failure when it is earlier (notes, logbook entries, actions and claims, each with its author and time), from the thread read of section 11, not from the paged journal (my call). Under it, a `CommentComposer`: "Add a comment… (signed jdoe)", 1000 characters at most. Since #347, Enter sends it and Shift+Enter adds a line; on a touch screen Enter adds a line and the button sends. A comment is one note on every node of the item, checked or not (my call), so each host page shows it too.

**Footer:** "Show these hosts" opens `/hosts?nodes=<node set>`.

**A Back today row** opens the same panel. Its header reads "Back in production at 10:41 by alice, out 3 h 12". Its thread covers the time out.

### 7. Multi-node actions and the dialogs

One set of pieces in `src/components/actions/`, used by the panel, the host page, the palette and, later, Hosts bulk actions (maintainer). Built once:

| Piece | What it does |
|---|---|
| `menuItems.ts` | For a node list: each item of Power ▾ and Actions ▾, the nodes it applies to, its disabled reason, its dot. Pure |
| `NodeMenus.tsx` | Probe now, Power ▾, Actions ▾ (N) for a node list. It replaces 9.3's `ActionsMenu` and the trigger of `PowerMenu`; the host page passes one node |
| `ActionDialog.tsx`, `SilenceDialog.tsx` | Nodes, reason, impact, typed count, batches, then the result per node |
| `impact.ts`, `guards.ts` | The impact lines; the typed count, the admin rule, the batches. Pure |
| `useBatches.ts`, `BatchRunner` in the `Shell` | Sends power batches 10 s apart, across page changes |
| `src/data/runAction.ts` | Sends an action through `act`, then writes its journal entry (section 11). The Director uses it too |

The names, descriptions and limits stay in the host spec's `actionAsks.ts` (host spec, section 2). The menus are the host spec's (section 3), applied to the checked nodes (maintainer). On more than one node, a description that names its node reads in the plural: "These nodes take jobs again." A disabled item on two nodes says "Both are already on.", on more "All 4 are already on.".

**The menus,** for a list of nodes. An item applies to the nodes it can act on; disabled, it says why (maintainer).

| Group | Item | Applies to | Disabled with |
|---|---|---|---|
| Power: Through bluebanquise-power (BMC) | Power on | Nodes Operation does not say on; all with stale Operation data | "All 4 are already on." |
| | Power off… | Nodes on | "All 4 are already off." |
| | Power reset… | Nodes on | "None of them is on." |
| Power: Next boot device | Network (PXE), Disk, BIOS setup | All | never |
| Production | Take out of production… | Slurm nodes in production | "None of them is a Slurm node in production." |
| Alertmanager | Silence… | All | never: a silence can come before the alert |
| | Expire silence… | Nodes an active silence matches | "No silence on these nodes." |
| Supervision | Acknowledge error… | Nodes with a latched error | "No latched error on these nodes." |
| | Start maintenance… | Nodes not in maintenance | "All 4 are in maintenance already." |
| | End maintenance… | Nodes in maintenance | "None of them is in maintenance." |
| | Add note… | All | never |
| Slurm | Drain… | Slurm nodes not drained | "None of them is a Slurm node." or "All 4 are drained already." |
| | Resume… | Drained or down nodes | "None of them is drained or down." |
| Inventory | Edit inventory | One node, for the admin, as in the host spec | Always ("Coming next") |

- **One node** gets the host page's menu as the host spec draws it: Start or End maintenance, Drain or Resume, whichever applies, and its disabled texts ("Already on.").
- **Admin only** (maintainer). On more than one node, every power change is the admin's: on, off, cycle and reset. The menu has no separate cycle item: Power reset is the host spec's name for it. With two nodes or more, Power on, Power off… and Power reset… are disabled for an operator: "Admin only on more than one node." An operator keeps them on one node, and Next boot device stays open to operators on any number of nodes (maintainer).
- **The dots** are the host spec's: Acknowledge error, End maintenance and Resume, when one of the checked nodes has that state. N is the number of dotted items, as on the host page. Silence… carries no dot, so N stays a count of production states, as the host spec defines it (my call).
- **Probe now** stays a button, as on the host page. It sends `act.probe` on the checked nodes, with no dialog: it changes nothing (my call).
- **The Alertmanager group** joins the host page's Actions menu too, so the menus are the same everywhere (my call, section 15).
- **Left out.** A node the item does not apply to is left out, and the dialog lists it with why: "Left out: c301, c302 (already on)" (my call).

**The dialog** (maintainer: "as mocked … same on host page, Operations and Hosts"). One `Modal`:

- **Title:** "Drain 4 nodes", or "Drain c017" for one.
- **Context:** the system and where it comes from: "Slurm · HostHighTemperature in rack r10".
- **Nodes:** a removable `Tag` per node, or the folded set and "Show the 96" past 16. The last one cannot be removed. Then the left-out nodes.
- **Reason, required, prefilled and signed** (maintainer):
  - Every action that changes a node asks one. "Take it" and notes are store writes, not actions.
  - The prefill comes from where the dialog opens: on Operations, the item's title and ", " ("HostHighTemperature in rack r10, "), with the cursor at the end; on the host page, the title of the first Needs attention row; elsewhere, empty (my call).
  - The limit is the host spec's for the action. The text under the field says where the reason goes:
    - Drain: "Slurm shows it as the drain reason: [jdoe] …";
    - maintenance: "Supervision keeps it with the maintenance.";
    - the others: "Kept in the BBUI journal, signed jdoe."
- **Impact,** computed from the state now by `impact.ts`, one line each:

| Action | Impact |
|---|---|
| Drain | "6 running jobs of 4 users keep running. No new job starts on these nodes." Plus "c303 is idle: it is drained at once." |
| Take out of production | The Drain lines, then "Then maintenance starts: the probe loop skips them." |
| Start maintenance | "The probe loop skips them: no event and no action until it ends." Plus "c017 keeps its latched error." |
| End maintenance | "The probe loop takes them back at once." Plus "c211 failed Kernel errors (`dmesg`) at its last pass: the next pass will latch an error." |
| Acknowledge error | "Clears the latched error on 3 nodes." Plus "c145 still fails: the next pass writes a new error." |
| Resume | "4 nodes take jobs again." Plus, as a warning, "c017 still has a latched error." |
| Power off, Power reset | "Kills 6 running jobs of 4 users." |
| Power on | "Powers on 3 nodes." |
| Next boot | "Sets the next boot of 4 nodes to the network (PXE)." |
| Silence | "Mutes 4 firing alerts now. NodeDown and the other alerts on these nodes still notify." |
| Expire silence | "4 alerts notify again." |

- **Batches** (maintainer). Power on, off and reset on more than 8 nodes go in batches of 8, 10 s apart, in inventory order (rack by rack).
  - The dialog says: "In 12 batches of 8, 10 s apart: about 2 minutes. Keep this tab open until the last batch is sent. Batches cannot be stopped once started."
  - Next boot device goes in one call: it draws no power (my call).
  - Each batch is one pack job and passes the role gate when it is sent.
- **Typed count** (maintainer). Above 16 nodes, for every action on a pack or on Alertmanager: "Type 96 to confirm", and the confirm button stays disabled until the field holds the count. Claims and notes are not actions and are not guarded (my call).
- **Confirm:** "Drain 4 nodes". `danger` for Drain, Take out, Power off and Power reset, as in the host spec.

**The result** (maintainer). After Confirm, the dialog turns into the result.

- Title "Drain 4 nodes · 3 of 4 done" and "Sent at 11:21 by jdoe".
- One row per node from the pack's job results (`ActionJob.results`). Done: a check mark and the pack's detail ("drained"; the pack gives no count of jobs left). Failed: a cross, the detail ("Slurm refused: …") and "Retry". Not done yet: a spinner. Power: "Batch 3 of 12, at 11:21:40".
- "Retry the 2 failed" when more than one failed.
- The journal line: "Journal: jdoe drained c[301-304], "HostHighTemperature in rack r10, checking the cooling"".
- On Operations, when the action claimed nodes: "c[301-304] are now yours."
- Buttons: "Open c304" when exactly one node failed, and Close.
- **Retry** sends the action again for the failed nodes, with the same reason. It is a new action and goes through the same guards for its own count (my call).
- **Closing early** stops nothing: the jobs go on, and Recent actions keeps them.
- **A refusal at send** shows the pack's message under Confirm. Nothing is sent or written.

**Take out of production on several nodes.** The host spec's chaining (section 7 there), on the set: Drain, then Start maintenance on the nodes whose drain succeeded, as soon as the drain job ends. The failed nodes are listed with Retry.

**Acting claims the nodes** (my call, from the mocked "The item moves to Taken, owned by jdoe"). An action sent from the panel claims the nodes it acted on that nobody holds. Probe now, Silence, Expire silence and Add note do not: a probe changes nothing, and muting an alert for the team is not taking the problem. Nor does any action from a Back today row: its nodes are back in production. The host page and Hosts do not claim on an action.

**The silence dialog.** The same frame, with:

- **Scope,** a radio group: "Only HostHighTemperature" for each alert name firing on the checked nodes (the item's alert first), and "Every alert of these nodes".
- **Matchers,** shown as text: `alertname = HostHighTemperature` and `host =~ c301|c302|c303|c304`, one host as `host = c301`. Alertmanager anchors a regex matcher, so `c30` does not match `c301`.
- **For** (maintainer): chips 1 h, 4 h, 12 h, 24 h, 48 h, "Until the maintenance ends", Custom.
  - The default is "Until the maintenance ends" when every checked node is in maintenance, else 4 h (my call).
  - "Until the maintenance ends" is disabled, with "c301 is not in maintenance.", unless every checked node is.
  - Custom shows a date and a time, in the zone of the Times preference, prefilled with the end the selected chip gave. It takes 5 minutes to 30 days from now (my call).
- **Comment, required,** prefilled like a reason, 1000 characters. Alertmanager keeps it.
- **Confirm:** "Create silence". The result: "Silence 3f2a… created, ends 15:20", and the alerts it mutes now.
- **Until the maintenance ends** (my call). Alertmanager has no such end. BBUI gives the silence an `endsAt` 7 days ahead, a safety expiry, and records a link in the store (section 11). When the last of its nodes leaves maintenance, the silence is expired and the journal says "Silence expired: the maintenance of c[211-212] ended". In the POC the simulator does it, in a step of the tick; in phase 2 the BBUI backend does. The 7-day expiry stays in both, for a maintenance that never ends.

**The palette** opens the same dialog for Drain…, Start maintenance… and Power reset… on a node set, so it bypasses no guard.

**The Alerts page** keeps its one-click silence of an alert or a host for 2 h, and its `s` and Shift+S keys, as the README documents them (my call). It goes through `runAction`, so the journal records it.

### 8. The Journal tab

What was done through BBUI, searchable (maintainer, approved mockup).

**Controls,** in the URL:

- A search field (`?jq=`). It matches the action's name, the text, part, serial, ticket and author.
- Kind chips: All, Notes, Maintenances, Logbook, Actions (`?kind=`).
- A period `Select`: Last 24 hours, 7 days, 30 days, 90 days. The default is 90 days, as in the mockup (`?period=`).
- Three filters: Node, a node set field (`?node=`); Group, a `Select` of the function groups (`?group=`); Person, a `Select` of the authors (`?by=`).
- The band's links add `?since=<time>` from a visit, shown as a removable chip "Since your visit", and `?period=24h` with none.

**Kinds:**

| Chip | Entries |
|---|---|
| Notes | Notes |
| Logbook | Logbook entries (host spec) |
| Maintenances | Start maintenance, End maintenance, Take out of production, and the plans' entries: created, started, ended, held, cancelled |
| Actions | Every other action sent through BBUI, the silences, and the claims (take, take over, release) |

Probe now is not written: it changes nothing (my call).

**The table.** A `DataTable` in `manual` mode over `queryJournal` (section 11), 25 rows a page, newest first:

| Column | Content |
|---|---|
| When | "today 09:20", "12 Nov" (host spec, section 15) |
| Kind | A badge: Note, Logbook, Maintenance, Action, Claim, Plan |
| What | The node set in mono, then the text: "c017 NVMe swapped, serial S6EUNX0T412, RMA 88231" |
| Who | Avatar and name |

- **A row's node** opens `/hosts/<node>?tab=events`, or `?tab=inventory` for a logbook entry. A set opens `/hosts?nodes=<set>`.
- **The search** is case-insensitive. It looks in the text, the reason, the part, serial and ticket, and the author. A node name matches an entry whose set holds it: "c017" finds an entry on `c[001-032]`.
- **A note under the field:** "What was done through BBUI. Commands run from a shell are in the packs' AUDIT lines, on Logs."
- **Empty:** "Nothing in the journal for these filters." `DataTable` offers "Clear filters".
- **A viewer** sees the tab's lock, in the pattern of `RequireOperator`: "The journal holds notes and reasons: operators only." (section 12).

### 9. The Planned tab and planned maintenances

**The calendar** (maintainer, approved mockup):

- A Cosmos `EventCalendar` in the week view, Monday first, its `today` set to the snapshot's `now`. The week is in the URL (`?week=2026-12-14`).
- One event per plan. Its color is its kind: Maintenance `brand`, Drain `warning`, Update `violet`. Cancelled plans are not drawn.
- A click on an event opens the plan's panel (`?plan=<id>`).
- For an operator, a click on an empty slot opens the plan dialog at that time.
- **Time zone.** The calendar follows the Times preference. `EventCalendar` 0.12 draws in the browser's zone, so with UTC chosen BB UI shifts the dates it passes by the offset. That goes into `docs/cosmos-ports.md` as a gap, with a `timeZone` prop proposed.
- **Below `md`** the week gives way to a list of the plans of the next 7 days, one card each (my call).

**What a plan holds:**

| Field | Meaning |
|---|---|
| Kind | Maintenance (drain, then maintenance, then back), Drain only (drain, then resume), Update (as Maintenance, labelled as an update) |
| Nodes | A node set, checked against the inventory |
| Reason | Required. The limit is the drain's for the user `bbui`, counted with what BBUI adds |
| Start, end | In the Times preference zone. Start at least 5 minutes from now; end after the start, at most 7 days later (my call) |
| Drain from | At the start, or 1 h, 4 h, 12 h or 24 h before it. Default 4 h before, so running jobs can end (my call) |
| Who intervenes | A user name, default me |
| Author, created | From the store |
| State | Scheduled, Running, Ended, Held (some nodes were not brought back, or a step failed on them), Cancelled |

- **The dialog** shows the node count, the Slurm nodes, their running jobs now. It refuses a plan that overlaps another one on a node: "c065 is in "rack r02 firmware" on Tue 08:00 to 12:00." (my call).
- **The panel** (`Drawer`, `?plan=<id>`): the fields, the nodes and their state, the plan's journal, "Cancel…" while scheduled and "End now…" while running, until its end has run, each with a reason.
- **There is no edit.** Cancel and plan again (my call).

**How it runs.** The BBUI backend runs plans in phase 2 (maintainer). In the POC the simulated world plays it, in `src/sim/planner.ts`, on world timers (`after`). No `Date.now`, no `setTimeout`.

| When | Maintenance, Update | Drain only |
|---|---|---|
| Drain from | Drain the Slurm nodes, as user `bbui`, reason `[bbui] <reason> (plan p-3, alice)` | The same |
| Start | Start maintenance on every node, as `bbui`. Then the plan is Running | Running |
| End | Probe now on every node. When the probe job ends: End maintenance on the nodes whose checks all pass with no latched error, then Resume the Slurm ones once that job ends | Resume |
| A node fails | It stays in maintenance and drained. The plan is Held, with the node listed. In Now the node shows as a maintenance item: "Plan ended: still fails Kernel errors (`dmesg`)" | Supervision's on_fail drains it again. It stays drained, and the plan is Held, with the node listed |

- Each step writes a journal entry of kind Maintenances, by `bbui`, naming the plan's author. The End maintenance and Resume entries carry `out_since`, the start of the drain, so Back today shows the plan's nodes.
- A node already in maintenance, or already drained, at the start is left as it is and named in the journal entry.
- A node changed after the plan took it out is no longer the plan's (maintainer, 2026-12-21). One a person brought back, drained again or put in maintenance is theirs, and counts as back. One that Supervision's on_fail drained again failed: the plan is Held with it, as with a node that fails its probe, unless a person has put it in maintenance since.
- A plan schedules its timers when it is created. A cancelled plan's timers do nothing when they fire. "End now" runs the end at once. Reset cluster rebuilds the world, plans included.
- **The plan's signed reason is the written record** (maintainer). Nodes whose probes pass return to production on their own; the others stay in maintenance and appear in Now. This keeps the host page's rule for "Run the remaining steps", which needs a record first.

**Seeds** (`baseline.ts`, store only, fixed texts). Times start from the next UTC midnight after `now`, so they are at least 8 hours away and no test that runs the cluster for hours meets them:

- "rack r02 firmware", Maintenance, `c[033-064]` (32 nodes), mlefevre, day 1 08:00 to 12:00 UTC;
- "Storage move", Drain only, `c[353-368]`, alice, day 2 12:00 to 16:00;
- "Slurm 24.05.5 on partition gpu", Update, `g[001-032]`, jdoe, day 3 08:00 to 14:00.

Each drains at its start, so no seeded timer fires within 8 hours.

### 10. Overview

A section under the KPI row: the handover line, then four tiles in the wave 1 `KpiGrid`. Each tile is a `KpiCard` with an `href` to Operations, filtered (maintainer).

**Handover line:** "Since your visit, 10 Dec 17:00 UTC: 7 new issues, 2 returned to production, 1 note", and "Operations →" at the end. The counts are the band's, each a link to the same place, and the line keeps the band's words, so "2 returned" since the visit never reads like the tile's "Back in production today".

| Tile | Value | Sub | Link |
|---|---|---|---|
| Issues, nobody on it | Detected items | "of 8 issues, oldest 3 h (svc4)" | `/operations?stage=detected` |
| In maintenance | Maintenance items | "3 nodes, oldest since 06:20 (g013)" | `?stage=maintenance` |
| Back in production today | Back today rows | "median time out 2 h 06" | `?stage=back` |
| Planned, next 7 days | Plans running now or starting within 7 days | "next: Tue 08:00, rack r02 (32 nodes)" | `?tab=planned` |

- The values are those of the stage counters, in the same windows (Back today since midnight), so a click lands on as many rows as the tile says. They read the snapshot and the board, never the journal.
- A viewer sees the tiles and the counts. The Planned sub reads "next: Tue 08:00, 32 nodes", without the plan's reason (section 12).

### 11. Data

**From the packs** (wire, then normalize):

- `Host.failed: string[]`: the checks that failed at the last pass. The Supervision summary already gives them (`SupervisionHosts.hosts[].failed`), and `normalize` drops them today.
- Alerts, silences, Slurm states and reasons, and Supervision events: as today.
- The maintenance of a node in maintenance (`since`, `by`, `reason`) comes from its host detail (`hostDetail`), read for the nodes in maintenance only. The summary does not give it. In phase 2 that is one call per node in maintenance per refresh. The Back to production steps need it anyway.

**Alertmanager silences** keep the Alertmanager v2 wire format. A silence is created by `POST /api/v2/silences` with `matchers` (`name`, `value`, `isRegex`, `isEqual`), `startsAt`, `endsAt`, `createdBy` and `comment`. The answer is `{ silenceID }`. It is expired by `DELETE /api/v2/silence/<id>`, as today.

- `Actions.silence` becomes `silence({ alertname?, hosts?, endsAt, comment }, user)`.
- In the simulator, `SimSilence.matchers` gains `hosts?: string[]`. Serialized, one host is `host="c301"`, several are `host=~"c301|c302"`. `suppressions` matches a host in the list.
- The Alerts page passes its 2 h and its comment.

**The BBUI store,** extending the host spec's (its section 9). A new part of the "BBUI store, API v1" section of `src/data/wire.ts`. Times are ISO 8601 in UTC, and phase 2 takes the user from the login, never from the body.

Three reads, each for one use (my call):

| Read | For | Who |
|---|---|---|
| `GET /api/v1/board?today=<ISO>` | Now, the band, the Overview tiles: exactly what they need | Everyone, filtered by role |
| `POST /api/v1/thread/search` with `{ hosts, since }` | The panel's thread: entries on those nodes since then, the 200 newest, oldest first | Operators; 403 for a viewer |
| `POST /api/v1/journal/search` with the filters | The Journal tab only, paged | Operators; 403 for a viewer |

**The board** is light: no page, no search. `today` is midnight in the user's zone. The answer carries `ETag: "<revision>-<today>-<user>-<role>-<minute>"`, and the client reads it with every refresh with `If-None-Match`: the store answers 304 while none of them moves, so it updates when the revision changes, and once a minute as its windows (`back`, `since_last_visit`) slide. For a viewer every `text`, `title` and `reason` is null, and `first_seen` is empty, as its keys carry Slurm reasons: who, when, node and kind stay, so Last update and Back today work for viewers without the journal, and their untimed ages fall back to the snapshot's time.

```ts
/** `GET /api/v1/board?today=<ISO>`: what Now, the band and the Overview tiles need. */
export interface BbuiBoard {
  /** Goes up with every write, the store's own included: a claim ended, a plan step. */
  revision: number;
  /** One per "Take it": the nodes taken together. */
  claims: { id: string; hosts: string; user: string; since: string }[];
  /** Scheduled and running plans, and those that ended or were cancelled in the last 7 days. */
  plans: BbuiPlan[];
  /** The user of the request. */
  me: { user: string; last_visit: string | null };
  /** The newest entry on each node in the last 7 days, newest first. `hosts` has the nodes it is the newest on, so a node is in one entry only. An item's last update. */
  last_updates: BbuiBoardEntry[];
  /** End maintenance and Resume entries since the earlier of `today` and the last visit, 7 days at most. */
  back: (BbuiBoardEntry & { title: string | null })[];
  /** Entries written by someone else since the last visit, or in the last 24 hours with none. */
  since_last_visit: { notes: number; maintenances: number };
  /** By `<host>|<cause>`: when a UI first saw a signal that has no time of its own. */
  first_seen: Record<string, string>;
}
/** A journal entry as the board gives it. */
export interface BbuiBoardEntry {
  id: string;
  kind: 'note' | 'logbook' | 'action' | 'claim' | 'plan';
  hosts: string;
  action: string | null;
  author: string;
  created_at: string;
  /** End maintenance and Resume: when the nodes left production. */
  out_since: string | null;
  /** The text or the reason; null for a viewer. */
  text: string | null;
}
export interface BbuiPlan {
  id: string;
  kind: 'maintenance' | 'drain' | 'update';
  /** A node set, `c[065-068]`. */
  hosts: string;
  /** Null for a viewer. */
  reason: string | null;
  drain_at: string;
  starts_at: string;
  ends_at: string;
  assignee: string;
  author: string;
  created_at: string;
  state: 'scheduled' | 'running' | 'ended' | 'held' | 'cancelled';
  /** The nodes not brought back, or that a step failed on, as a node set; null otherwise. */
  held: string | null;
}
/** `POST /api/v1/journal/search` with `{ q, chip, hosts, by, plan, since, offset, limit }`, newest first. `chip` is notes, maintenances, logbook or actions. A group is sent as its hosts: the store holds no groups. `GET /api/v1/journal?…` answers the same, for scripts. `POST /api/v1/thread/search` answers `{ entries, more }`, oldest first: `more` is true when older ones were left out. */
export interface BbuiJournalPage {
  entries: BbuiJournalEntry[];
  total: number;
  /** The authors of the entries in the window, sorted: the Person filter's options. */
  authors: string[];
}
export interface BbuiJournalEntry {
  id: string;
  kind: 'note' | 'logbook' | 'action' | 'claim' | 'plan';
  /** A node set. */
  hosts: string;
  /** The action's name (host spec, section 2); take, take over, release; created, started, ended, held, cancelled. Null for a note or a logbook entry. */
  action: string | null;
  /** The note, the logbook text, or the reason. */
  text: string;
  part: string | null;
  serial: string | null;
  ticket: string | null;
  /** End maintenance and Resume: when the nodes left production, as the client saw it. */
  out_since: string | null;
  /** Power in batches: how many. */
  batches: number | null;
  /** The plan an entry belongs to. */
  plan: string | null;
  author: string;
  created_at: string;
}
```

`BbuiNote` gains `hosts: string`, the node set it was written on, so a note on several nodes is one note (my call). The host record lists the notes whose set holds the host.

The writes. The POC calls the same operations on the simulated world. The host spec's per-host calls stay; the list calls do the same for several nodes.

| Call | Body | Answer |
|---|---|---|
| `PUT /api/v1/claims` | `{ hosts, take_over }` | 200, the new claim: the nodes nobody holds; with `take_over`, every node, taken out of their old claims |
| `POST /api/v1/claims/release` | `{ hosts }` | 204: releases the user's claims on them; a claim left with no node ends |
| `PUT /api/v1/first-seen` | `{ at, keys, ended, held_only }` | 204: keeps the time of a key it holds, sets `at` for a new one, drops a key not sent for a day; 403 for a viewer. `ended`, which may be left out, is a list of `{ key, at }`: drops a key first seen before `at`, a time when its failure was over, unless `keys` has it too. `held_only`, false when left out: adds no key |
| `POST /api/v1/notes` | `{ hosts, text }` | 201, `BbuiNote` |
| `POST /api/v1/journal` | `{ hosts, action, text, out_since, batches }` | 201, the entry: the record of an action |
| `PUT /api/v1/me/last-visit` | none | 200, `{ last_visit }`, now |
| `POST /api/v1/plans` | `{ kind, hosts, reason, drain_at, starts_at, ends_at, assignee }` | 201, `BbuiPlan` |
| `POST /api/v1/plans/<id>/cancel` | `{ reason }` | 200, `BbuiPlan`; 409 unless scheduled |
| `POST /api/v1/plans/<id>/end` | `{ reason }` | 200, `BbuiPlan`; 409 unless running and not already ending |
| `POST /api/v1/silence-links` | `{ silence_id, hosts }` | 201: expire that silence when the last of these nodes leaves maintenance |

An error answers `{ "error": "<message>" }`: 400 for a text or a window the checks refuse, 404 for an unknown host or plan, 409 for an overlap or a plan in the wrong state. Claims, notes and logbook entries write their own journal entries in the store. The client writes only the actions'.

**Model** (`src/data/model.ts`). `Claim`, `Plan` and `JournalEntry` mirror the wire, with times in ms, node sets expanded to lists, camelCase fields, and `by` and `at` for the author and the time, as the host spec's records have. The snapshot gains:

```ts
board: Board; // BbuiBoard in ms and camelCase; claims also indexed by host
```

The Now tab's pure functions take the board as an argument, so the tests build one by hand:

```ts
// src/pages/operations/issues.ts. `details` are the host details of the nodes in maintenance.
export function itemsOf(snapshot: Snapshot, board: Board, details: ReadonlyMap<string, HostDetail>, config: OperationsConfig): Item[];
// src/pages/operations/stages.ts. `window` is midnight today, or the last visit with ?since=visit.
export function stagesOf(items: readonly Item[], board: Board, snapshot: Snapshot, window: { kind: 'today' | 'visit'; from: number }): Stages;
export function handoverOf(items: readonly Item[], board: Board): Handover;
```

**Normalize** (`normalize/bbui.ts`): `fromBbuiBoard`, `fromBbuiJournal` and `fromBbuiThread`. They drop an entry whose time does not parse or whose node set does not expand, and sort newest first.

**Source** (`src/data/source.ts`):

- The board comes with the snapshot. `DataSource.queryJournal(q)` and `DataSource.queryThread(hosts, since)` return promises, like `queryLogs`, and are asked again when `board.revision` changes.
- `Director.setIdentity({ user, role })`, called by the role switcher, is the demo's stand-in for the login: the simulated store filters the board and refuses the journal and the thread for a viewer, as phase 2's backend will from the session (my call). It sits on the Director, the one simulator-only API, not on `DataSource`. The Times zone is a real input: `DataSource.setTimeZone` gives the board's `today`.
- The host spec's `store` gains `recordAction`, `markRead`, `plan`, `cancelPlan`, `endPlan` and `linkSilence`.
- `claim`, `release` and `addNote` take a node list. The host page passes one node.
- Each throws, and changes nothing, on a refused input; `useStoreWrite` gates them by role (host spec).
- A write that fails says so in a toast. "Not saved" is a write that was not saved, with the reason: the store refused it, or the role was lost while it waited. "Not confirmed", a warning, is a write that got no clear answer: it may have been saved.

**`runAction`** (`src/data/runAction.ts`, my call). It sends one action through `act`. Once the pack accepts it (a job id), it writes the journal entry through `store.recordAction`, with `out_since` for End maintenance and Resume: the earliest time a node left production, by the host spec's rule (section 7 there). A way back the board already holds on those nodes since they left keeps its `out_since`, so a Resume after End maintenance still counts from the maintenance's start. It is plain TypeScript, so the Director uses it too. `useNodeAction` wraps it with the role gate, the toasts and, for power, the batches.

**Simulator:**

- `src/sim/bbui.ts` (host spec) grows `World.bbui`: claims with their nodes, one list of entries (notes with their node set, logbook entries, actions, claims, plans: the store design's section 5, so no text is stored twice), `lastVisit` per user, plans, silence links, first-seen times and `revision`.
- One step appended at the end of `STEPS`, with no random draw, plays the BBUI backend's worker: it ends the claims whose nodes are all clear and expires the silences whose maintenance ended, each with its journal entry.
- Times come from `w.now`, ids from the store's one counter with the store design's prefixes: `n-<n>` notes, `l-<n>` logbook entries, `j-<n>` the other journal entries, `c-<n>` claims, `p-<n>` plans.
- `serialize/bbui.ts` writes `BbuiBoard` into the wire bundle, rebuilt only when the revision or `today` moves, and answers the journal and the thread.
- `src/sim/planner.ts` runs the plans (section 9).
- The host spec's `caps.store` becomes 500 and bounds every entry, the oldest dropped first (`caps.test.ts`).

**Seeds** (`baseline.ts`, store only). Fixed texts, times from `now`, no draw, no change to a pack's state, so no pinned figure moves:

- Claims, on nodes that are not clear, so the end check keeps them:
  - c017 by mlefevre, 20 min ago (host spec);
  - c098 by alice, 2 h 40 min ago, with no note since: "No update for 2 h" shows;
  - io11 by jdoe, 30 min ago, with jdoe's note "Purging old scratch, 4 TB to go", 25 min ago: Mine shows;
  - g013 by mlefevre, 5 h ago;
  - c[211-212] by jdoe, 1 h 50 min ago.
- Notes: g013's (host spec); c098, mlefevre, 20 h ago, "IB port 1 errors climb, cable to check". None on c017 or c211: the host spec's e2e tests count on their step 1.
- Back today, as journal entries:
  - c088: Resume by alice, 40 min ago, `out_since` 3 h 52 min ago, after the logbook entry "Fan replaced";
  - c122: End maintenance and Resume by mlefevre, 3 h 15 min ago, `out_since` 27 h ago, after the logbook entry "DIMM A1 swapped".
- History for the search, six entries over 90 days. Among them: "NVMe swapped, RMA 87120" on c145, 73 days ago; and "BMC firmware 2.14 to 2.16" on `c[321-352]`, 33 days ago.
- jdoe's last visit: 16 hours ago.
- The three plans of section 9.

**What resets.** The whole simulated store (claims, notes, journal, last visits, plans, silence links, first-seen times) and the silences reset on reload and on Reset cluster, as the host spec decided. The thresholds stay in the admin's config overrides (`localStorage`), the filters in the URL. In phase 2 the store keeps it all.

**Director:**

- The scenarios' presenter steps send through `runAction`, so they reach the journal and Back today.
- The GPU scenario's step "Operator acknowledges and starts maintenance" also claims g042 for jdoe. Its item then walks Detected, Taken, In maintenance, Back today.
- A third scenario, "Planned maintenance on c[065-068]" (`plan`):
  1. jdoe plans an Update that drains at its start, 10 minutes from now, for 10 minutes.
  2. "The plan starts" moves its start to now (a world-only effect, as the rack's power loss is).
  3. "The plan ends" does the same for its end.
  4. "Back in production": view `/operations?stage=back`.
- The Director gets `store` from 9.5, and `startPlanNow` and `endPlanNow`, two functions of the world.

### 12. Roles

| Role | Operations |
|---|---|
| Viewer | States and names only (maintainer): the page and Now, counters, items, nodes, ages, who, and Last update as who, when and kind. No free text: no reasons, notes, comments, records or plan reasons, and no thread. The Journal tab is locked (maintainer). The panel's actions, the header buttons and "Take it" are disabled with "Operator role needed." (actions mockup). Mark as read works (my call) |
| Operator | Everything, except power on more than one node |
| Admin | Everything, and the Operations section of Settings, Configuration |

- **No free text for viewers** (maintainer). This matches the README rule "A viewer gets the summaries only", which already hides the Overview's Activity feed from them. The board and the store enforce it, not only the screens (section 11). A maintenance item reads "In maintenance", a drain "Slurm: drained", a Back today row "Back in production", without the reason or the record.
- A role change closes an open dialog and sends nothing, as in the host spec.

### 13. Settings

A section "Operations" in Settings, Configuration, for the admin. The values are written to `config.json` under `operations`, in the draft-and-Save pattern of the other keys. There is no `BBUI_*` variable: a deployment sets them in its template, as for `kpis` (my call). An invalid value shows the warning banner and falls back to the default for that key.

| Key | Default | Range | Label |
|---|---|---|---|
| `operations.stormWindowMin` | 5 | 1 to 60 | "Group the same cause within (minutes)" |
| `operations.stormRackPercent` | 75 | 50 to 99 | "Name a group by its rack past (percent of the rack)" |
| `operations.ageAmberMin` | 30 | 1 to 1440, below the red one | "Age turns amber at (minutes)" |
| `operations.ageRedMin` | 120 | 2 to 2880 | "Age turns red at (minutes)" |
| `operations.noUpdateMin` | 120 | 10 to 2880 | "No update after (minutes)" |

The guards are fixed by the maintainer and are not settings: the count above 16, batches of 8 every 10 s, the admin rule.

### 14. Narrow screens, keyboard, times

*Since #176, `2026-12-27-tables-design.md` (sections 2 and 6) sets what a row says on a phone and what changes with the width of the window.*

- **390 px:** the counters stack (`PipelineStages` does it below `sm`), the filters wrap, the table uses `DataTable`'s cards, the panel and the dialogs take the full width, Planned shows its list. No horizontal scroll.
- **1280 to 1440 px**, sidebar open: the table has its seven columns. The panel, 45rem wide, covers its right part, and Who and Last update stay readable once it closes.
- **Keyboard:** Enter opens a row. The panel takes the focus on its heading, and Escape gives it back to the row. Menus and dialogs follow the host spec's section 13. When an action resolves the item, the panel says "This issue is over" and keeps the focus on its heading. No single-key shortcut (maintainer).
- **Live regions:** the result's "3 of 4 done" is a `role="status"`, read once at the end, not at every node.
- **Times:** the host spec's section 15, with `formatWhen`.

### 15. What Operations changes in the host spec

1. **Every action that changes a node asks a reason** (maintainer: "same on host page, Operations and Hosts"). Resume, Power on and Next boot device gain the dialog; their reason goes to the BBUI journal.
2. **The dialog shows the result per node** with Retry and the journal line, on the host page too (maintainer).
3. **"Run the remaining steps"** (host spec, section 7) passes its one reason to every step it sends, Resume included.
4. **The Actions menu** is built by `NodeMenus` for a node list, and gains the Alertmanager group (my call). Its N does not change.
5. **Claims show on Operations** (maintainer: team claim). The host spec kept them to the host page (its "Out of scope").
6. **A claim ends when its item ends** (maintainer, section 4). This replaces the host spec's my call 13, "the claim never expires". The host page's "I'm on it" shows only while the host is not clear, as a claim on a clear host would end at the next check (my call).
7. **Notes can name several nodes.** One note on several nodes shows on each host page with "on c[301-304]".
8. **The store holds an action journal and plans,** two parts of the full store the host spec left out.
9. **The palette** uses the shared dialog and its guards.
10. **The Back to production card takes the focus** when the URL's hash is `#back-to-production`, for Operations' Finish.

## Cosmos

From 0.12, unchanged: `DataTable` (`selectable`, `manual`, `searchValue`, sort), `PipelineStages`, `Drawer`, `Modal`, `SegmentedControl`, `Select`, `SearchInput`, `Tag`, `EventCalendar`, `CommentThread`, `CommentComposer`, `Comment`, `Avatar`, `AvatarGroup`, `Badge`, `KpiCard`, `DatePicker`, `TimePicker`, `RadioGroup`, `Textarea`, `Input`, `ProgressBar`, `EmptyState`, `Tabs`, `Tooltip`.

From wave 1 (`docs/specs/bbui-ports-wave-1.md` in the Cosmos repository):

| Wave 1 area | Piece | Where |
|---|---|---|
| 1 Overlays | `Modal` `initialFocus`, `returnFocus`, the focus chain past an opener that is gone | Every dialog |
| 4 Menu | `Menu.Trigger` `variant`; `Menu.Item` `description` (#699) | Power ▾ and Actions ▾ |
| 6 Tables | `DataTable` `card={false}` | The panel's node table |
| 9 KpiCard | `KpiGrid` | Overview's four tiles |
| 10 StaleBadge | `StaleBadge` | The stale-pack notices of Now |

Gaps, for `docs/cosmos-ports.md`:

- `EventCalendar` has no time zone (section 9).
- `PipelineStages` cannot go back to no stage picked: BB UI adds "Show all stages".

## Tests

**Vitest, new:**

| File | What it pins |
|---|---|
| `src/pages/operations/issues.test.ts` | Each signal, none from a stale pack. The cause order on one node. The first failed check, a latched error that passes now, `check:latched`. The `[user]` prefix dropped. Silenced, inhibited and host-less alerts. The window: 5 min joins, 5 min 1 s starts a new group, a chain over 12 min gives three groups. Maintenance groups. A signal with no time placed by its first-seen time. The rack rule: 24 of 32 not named, 25 named, two racks, "+ 3 nodes", `r00` counted with all its host types, never on a maintenance item, kept once taken. `?issue=` finding the item after its first node recovers. The seeded world gives the table of section 3 |
| `stages.test.ts` | Detected and Taken by claims, a partial claim, maintenance; Mine and Unclaimed; the counters' lines; "ready to finish"; the two windows: Back today since midnight, "Returned since your visit" with `?since=visit` |
| `backToday.test.ts` | An End maintenance or Resume entry today on nodes in production; yesterday's left out; a node in an item left out; a node in two entries counted once; title from logbook, note, reason; out time and "unknown"; the median |
| `age.test.ts` | 29:59 green, 30:00 amber, 1:59:59 amber, 2:00:00 red, with other thresholds; "No update for 2 h 10" for Taken only |
| `handover.test.ts` | The four counts from the items and the board, no record means 24 h; a board built by hand, no journal |
| `facts.test.ts` | Each fact, the same cause elsewhere |
| `src/components/actions/menuItems.test.ts` | Each item's nodes and disabled reason for mixed sets; the admin rule on 1 and 2 nodes; the dots and N equal to the host page's on one node; Inventory on one node only |
| `impact.test.ts` | Each line of the impact table |
| `guards.test.ts` | 16 needs no count, 17 does; 8 nodes one batch, 9 two, 96 twelve, in inventory order; Next boot never batched |
| `useBatches.test.ts` | With fake timers: batches 10 s apart, a role lost stops the rest, a page change does not |
| `ActionDialog.test.tsx`, `SilenceDialog.test.tsx` | Prefill, left-out nodes, typed count, result rows, Retry, refusal; scope, matchers, durations, Custom limits |
| `src/data/runAction.test.ts` | Journal entry written after the pack accepts, none on refusal, `out_since` |
| `src/data/normalize/bbui.test.ts` | Board, journal and thread wire to model; a viewer's nulls; bad entries dropped |
| `src/sim/bbui.test.ts` | Claims on lists, take over, release. A claim ends when all its nodes are clear, not when one is; an alert-only claim ends with its alert; the end's journal entry; a new problem then is Detected. One note on several hosts. The board: role filter (no text, title or reason for a viewer), the same board while the revision holds, `last_updates`, `back`, `since_last_visit`. First-seen keys kept, set, dropped. Journal and thread refused to a viewer. The journal query (search, kinds, node in a set, paging). Ids and times the same for the same world; the cap |
| `src/sim/planner.test.ts` | Drain, start, end on the world clock; passing nodes back, a failing one held; Drain only; cancel; end now; overlap refused; the same run for the same world; no seeded timer within 8 h |
| `src/sim/alerts.test.ts` | A silence on a host list mutes those hosts only; the link expires it when the last node leaves maintenance; its 7-day `endsAt` |
| `src/config.test.ts` | The five keys, their ranges, amber below red, the banner |

**Director scenarios:**

- **Rack r05 power loss:** after step 1, one item "Rack r05 is down", `c[129-160]`, 32 nodes, "Also on these nodes: SSH reachable (32), Slurm down (32)". After power returns, "SSH reachable (`ssh`) in rack r05"; after step 5, none. `RACK_PLAY_TIMEOUT`.
- **GPU failure:** g042 is Detected (GPUXidError), Taken after step 5, In maintenance, then Back today after the last step, when jdoe's claim ends with its journal entry.
- **Planned maintenance:** c[065-068] drained, then in maintenance, then back on the plan's record, with the journal entries; a node made to fail stays in maintenance and shows in Now.

**End to end** (`tests/e2e/operations.spec.ts`). Each waits on the page, never on a sleep:

1. The sidebar has Operations. The Now tab shows the seeded counters and rows (section 3), Back today aside.
2. Mine shows io11 and c[211-212]. c098 shows "No update for 2 h".
3. "Take it" on c145 moves it to Taken with "you". After a reload it is Detected again: the reset decision.
4. Storm: the Director's rack scenario, step 1. One row "Rack r05 is down" with 32 nodes, within the default timeout.
5. Panel: click c330's row. `?issue=c330` is in the URL. Drain… shows the prefilled reason, the impact and the result row. The item is Taken by jdoe. The thread shows the action.
6. On the storm item, Start maintenance… asks for "32", and Confirm stays disabled until it is typed.
7. As an operator, Power on the storm item is disabled with "Admin only on more than one node.". As an admin, Power reset on `c[001-017]` from the palette, with "17" typed, shows "Batch 3 of 3", then 17 rows done (60 s timeout).
8. Silence on c145 for 1 h, scope "Every alert of these nodes". The Alerts page shows its alert silenced.
9. Journal: "NVMe" finds the c145 logbook entry. The Notes chip filters. A viewer sees the lock.
10. Planned: the three seeded plans in their weeks. Plan an Update on `c[065-068]` from the dialog. It shows in the calendar.
11. Overview: the four tiles and the handover line. "Issues, nobody on it" opens Now on Detected with as many rows as it says. "See what changed" opens Now with the "Since your visit" chip. "Mark as read" clears the band.
12. Viewer: Last update reads who, when and kind with no text; no thread; the Journal locked; "Take it" disabled with its reason.
13. 390 px: Now, Journal and Planned with no horizontal scroll. 1280 and 1440 px: the table's seven columns and the panel open, nothing clipped.

**Changed:** the host page's dialog tests (reasons, result view), `Palette.test.tsx`, the Alerts silence tests, `caps.test.ts`, `scenarios.test.ts`, `normalize/index.test.ts`.

## Files

**Create:**

- 10.1:
  - `src/pages/Operations.tsx`, `src/pages/operations/JournalTab.tsx`, `useJournal.ts`, `NoteDialog.tsx`, `params.ts`;
  - `src/data/runAction.ts`, `src/data/journalKinds.ts`;
  - `tests/e2e/operations.spec.ts`.
- 10.2, in `src/pages/operations/`:
  - pure: `issues.ts`, `stages.ts`, `backToday.ts`, `age.ts`, `handover.ts`;
  - components: `NowTab.tsx`, `StageCounters.tsx`, `ItemsTable.tsx`, `HandoverBand.tsx`;
  - and `src/pages/settings/OperationsSection.tsx`.
- 10.3, in `src/components/actions/`: `menuItems.ts`, `NodeMenus.tsx`, `ActionDialog.tsx`, `ResultView.tsx`, `impact.ts`, `guards.ts`, `useBatches.ts`, `BatchRunner.tsx`, `useNodeAction.ts`.
- 10.4: `src/pages/operations/IssuePanel.tsx`, `facts.ts`, `Thread.tsx`; `src/components/actions/SilenceDialog.tsx`.
- 10.5: `src/pages/operations/PlannedTab.tsx`, `PlanDialog.tsx`, `PlanPanel.tsx`; `src/sim/planner.ts`.
- 10.6: `src/pages/overview/OperationsTiles.tsx`.
- Each with its tests.

**Change:**

- Data: `wire.ts`, `model.ts`, `source.ts`, `validate.ts` (plan windows), `normalize/index.ts` (`failed`, `board`).
- Simulator: `world.ts` (`bbui`, `caps.store`), `bbui.ts`, `serialize/bbui.ts`, `serialize/index.ts`, `alerts.ts` (host lists, comment, `endsAt`), `steps.ts`, `baseline.ts`, `index.ts`, `scenarios.ts`, `director.ts`.
- App: `pages.ts`, `routes.tsx`, `Shell.tsx` (`BatchRunner`), `Palette.tsx`, `src/config.ts` and `docker/config.json.template` (`operations`).
- Host page: `src/pages/Host.tsx`, `src/pages/host/HostActionDialogs.tsx`, `ActionsMenu.tsx` (replaced by `NodeMenus`), `src/components/PowerMenu.tsx`.
- Alerts: `src/pages/alerts/useAlertActions.ts`. Overview: `src/pages/Overview.tsx`.
- Docs: `README.md`, `docs/cosmos-ports.md`.

## The README

- 10.1:
  - Screens: "Operations", with the Journal tab first.
  - Known limitations: "The journal lives in the simulated BBUI store, which resets with the cluster, and holds only what was done through BBUI."
- 10.2: the Now tab under Screens; Configuration, the `operations` keys; the roles table, Operations per role; Known limitations, claims too; Phase 2, "BBUI's backend ends the claims whose nodes are back in production."
- 10.3: Known limitations, "A power change on more than 8 nodes goes in batches from the browser: closing the tab stops the batches not sent yet."; the roles table, power on more than one node is the admin's.
- 10.4: Phase 2, "BBUI's backend expires the silences set until a maintenance ends."
- 10.5: the Planned tab; Phase 2, "BBUI's backend runs the planned maintenances."; the Director's third scenario.
- "The BlueBanquise rules the UI keeps" does not change.

## Delivery

Six pull requests, each with a working app at its end, and none adding code that no screen uses yet. They come after 9.5, so after the Cosmos wave 1 release. The column "Cosmos" says what each one uses itself.

| PR | Title | Content | Cosmos | Needs |
|---|---|---|---|---|
| 10.1 | `feat(operations): the page and its journal` | Route, sidebar, header with Add a note, the Journal tab; the journal in the store (wire, normalize, `queryJournal`), the board with its `revision` only, notes on several nodes, `runAction` on every surface and in the Director, the claim's end in the journal, the history seeds, one list of entries under `caps.store`, `Director.setIdentity`; e2e 9 | 0.12 | 9.5 |
| 10.2 | `feat(operations): the Now tab` | `Host.failed`; the board's claims (with their end), last visit, `last_updates`, `back` with `out_since` and the production rules in `src/data`, `since_last_visit`, `first_seen`, role filter and `setTimeZone`; `itemsOf`, stages, Back today, counters, table, filters, Take it, Finish, the band; the Settings section and keys; the claim and back seeds; e2e 1 to 4, 12, 13 | 0.12 | 10.1 |
| 10.3 | `feat(actions): one dialog for an action on one node or many` | `src/components/actions/`; the host page and the palette move to it (section 15) | Wave 1: Modal focus, Menu.Item description | 10.1 |
| 10.4 | `feat(operations): the issue panel` | Panel, facts, the thread read and thread, menus on the checked nodes, acting claims, the silence dialog and its Alertmanager changes, "until the maintenance ends" and its link step; e2e 5 to 8 | Wave 1: Menu.Item description, DataTable `card={false}` | 10.2, 10.3 |
| 10.5 | `feat(operations): planned maintenances` | Planner, plan wire and writes, seeds, the Planned tab, Plan a maintenance, dialog, panel, Director scenario; e2e 10 | 0.12 | 10.2 |
| 10.6 | `feat(overview): Operations tiles and the handover line` | Four tiles, the line; e2e 11 | Wave 1: KpiGrid | 10.2, 10.5 |

The tab list shows only the tabs that exist: Journal from 10.1, Now from 10.2 (it becomes the default then), Planned from 10.5. 10.3 can be built alongside 10.2, and 10.5 alongside 10.4.

## Left to the builder

- The copy not fixed above, in the UI's tone. The dialogs' copy and the disabled reasons are fixed.
- The icons of the chips, the stages and the kinds, within "status is never color alone".
- The exact type of `Menu.Item` `description` once #699 merges.
- Which history entries the seeds hold beyond the two named, within six entries.
- How `itemsOf` caches the expanded job node sets per job id between ticks, as the host spec asks for its Jobs card.

## My calls

1. Claims live on nodes, not on items; a claim holds the nodes taken together by one "Take it".
2. One item per node; the node's other signals go under "Also on these nodes".
3. The panel is a non-modal `Drawer`, in the URL as `?issue=<node>`.
4. Power batches run in the browser, with the user's own login.
5. The client writes an action's journal entry once the pack accepts it; the result stays in the pack's job.
6. The thresholds are team-wide, in Settings, Configuration, with no `BBUI_*` variable.
7. The thread is the entries of the item's nodes; a comment is a note on every node of the item.
8. The cause order on a node: maintenance, NodeDown, check, other alerts, Slurm down, Slurm drain.
9. The 5-minute window is anchored on the group's first node.
10. An alert with no `host` label is not an item; a line links to Alerts.
11. A silenced alert still makes an item, marked silenced; an inhibited one never names it.
12. A partial claim keeps the item whole and Taken.
13. Take it takes the free nodes; Take over only when every node is someone else's.
14. An action sent from the panel claims the free nodes it acted on, except Probe now, Silence, Expire silence and Add note. A Back today row's actions claim nothing.
15. Age colors apply to Detected and Taken only.
16. The last visit moves only with Mark as read; my own writes are not news; no record means 24 hours.
17. Viewers can mark as read.
18. Silence… carries no dot, so N stays the host page's count.
19. The Alertmanager group joins the host page's Actions menu.
20. An action applies to the checked nodes it can act on, and lists the others as left out.
21. The typed count guards pack and Alertmanager actions, not claims and notes; Retry is guarded for its own count.
22. Next boot device is never batched.
23. The reason's prefill: the item's title on Operations, the first band row on the host page, empty elsewhere.
24. The journal holds what was done through BBUI; Probe now is not written.
25. Silence defaults and limits: 4 h, or "Until the maintenance ends" when every node is in maintenance; Custom from 5 minutes to 30 days. A maintenance-bound silence gets a 7-day `endsAt` as a safety expiry, and is expired when the last node leaves maintenance: by the simulator in the POC, by the BBUI backend in phase 2.
26. The Alerts page keeps its one-click 2 h silence and its keys.
27. Plans run as `bbui`, drain 4 h before the start by default, refuse overlaps, cannot be edited, and hold the nodes that fail at the end.
28. No job end times in the impact.
29. Planned shows a list below `md`.
30. One "Demo" badge in the page header.
31. Group by Person or Rack splits rows instead of drawing section headers.
32. Finish links to the host page's Back to production, for a one-node item only.
33. Back today and Last update come from the board, which the store builds from its journal; End maintenance and Resume carry an `out_since` the client records.
34. Three reads: a light board for Now, the band and the tiles, sent with every refresh behind an ETag on the revision; a thread read for the panel; the paged journal for the Journal tab only.
35. The board, the thread and the journal are filtered by role in the store; `Director.setIdentity` stands in for the login in the POC.
36. A note on several nodes is one note with a node set.
37. One list of entries, as the store design's section 5, under `caps.store` at 500.
38. Plans and their timers live in the world; the Director moves a plan's start and end for the demo.
39. Assigning an item to someone else is out of scope.
40. The panel's checked nodes are not in the URL: every node is checked when it opens.
41. Probe now stays a button with no dialog, on several nodes too.
42. The band counts since the visit and says "since your visit", "new" and "returned"; Back today counts since midnight and says "today". "See what changed" opens Now with `?since=visit`, where a counter's number is the rows it shows and its line says how many are new.
43. The rack share counts every inventory host of the rack, whatever its type; the rule names issue groups only, never maintenance items, and an issue keeps its rack name once taken.
44. A signal with no time takes the first time a UI saw it, kept in the store by key, and goes into the window like any other.
45. A claim ends when every node it holds is clear: in production and with no firing alert. The simulator's worker step checks it in the POC, the BBUI backend in phase 2.
46. The host page's "I'm on it" shows only while the host is not clear.

## The maintainer's answers (2026-12-15)

Each is written where it applies:

1. Power on more than one node is admin only for every power change: on, off, cycle and reset. Next boot device stays open to operators (section 7).
2. Viewers see states and names only: no free text, and the Journal tab is locked, as the README rule "A viewer gets the summaries only" says (sections 2, 5, 8 and 12).
3. At the end of a planned maintenance, the plan's signed reason is the written record. Nodes whose probes pass return to production on their own; the others stay in maintenance and appear in Now (section 9).
4. A claim ends when its item ends, when all its nodes are back in production, and the end is logged in the Journal. A new problem on the same node starts again from Detected (sections 4 and 15).
