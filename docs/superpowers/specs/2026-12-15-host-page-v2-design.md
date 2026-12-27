# The host page, version 2

Status: approved by the maintainer (2026-12-15)

The target is the approved mockup `host-page-v2.html` and its render `host-page-v2.png`. The Actions menu comes from variant D of `host-actions-mockup.html`, and Back to production from R5 of `host-page-mockup-2.html`. All three are in `.superpowers/sdd/2026-12-15-host-page-v2/` (local, git-ignored), copied from the session scratchpad. The mockups fix the structure and the look: layout, density, sizes and the look of each card. This spec fixes the content. The page uses Cosmos components, and builds the look itself where Cosmos cannot give it, with a row in `docs/cosmos-ports.md`.

The maintainer's decisions are in `.superpowers/sdd/2026-12-14-open-points-choices.md`, sections "Host page actions", "HOST PAGE DECISIONS", "BBUI STORE DECISIONS", "COMPLIANCE IDEA" and "NEXT". Below, "(maintainer)" marks the maintainer's decisions and "(my call)" marks mine. The maintainer answered the draft's questions on 2026-12-15: each answer is written where it applies, and the answers are listed at the end with my calls.

## Why

- Today's page shows seven panels and a row of seven buttons. Nothing says which system a button acts on: Resume acts on Slurm, Acknowledge on Supervision, and only the dialog says so.
- On a node out of production, nothing says what to do first, nor what is left before it takes jobs again.
- Notes are written as Supervision events. No BlueBanquise pack has a note call (maintainer): monitoring is Prometheus, Thanos and Grafana. The POC invented one, against its own anti-goal "fake data that contradicts BlueBanquise semantics".

## Goals

1. **A new page at `/hosts/<node>`.** The current page moves to `/hosts_oldpage/<node>`, and no link leads to it (maintainer).
2. **A header with three controls:** `[Probe now] [Power ▾] [Actions ▾ (N)]`, one tooltip each (maintainer).
3. **One name per action, everywhere:** "Acknowledge error" and "End maintenance" on the host page, in the palette, in the toasts and in Recent actions (maintainer).
4. **A Needs attention band** on every tab: each problem, its reason (who, when, why) and its one action (maintainer).
5. **Eight tabs:** Overview, Probes, Metrics, Jobs, Events, Logs, Console, Inventory. Overview has two columns (maintainer).
6. **Back to production:** steps computed from the real state, "Run the remaining steps", and the reverse, "Take out of production" (maintainer).
7. **A BBUI store, simulated in the browser:** notes, "I'm on it" and the node logbook, with a wire format of its own, so phase 2 changes only the transport (maintainer).
8. **`supervision.note` removed**, with its tests (maintainer).

## Out of scope

- **The full BBUI store.** Shared saved filters, the team watch list, action history, alert comments, following a node or a group, alert history and stats, planned maintenance windows, server-side site configuration, accounts and roles. They need a backend, and the container stops being nginx only. That is the subject of its own spec (maintainer). This spec defines only the part the host page reads: notes, claims and the logbook.
- **Compliance.** The mockup's Compliance row is not built. Nothing goes into the code until the feature exists, and it gets its own brainstorm (maintainer).
- **The finished Slurm jobs of a node.** The mockup's "The last one, 4211873 (alice, gromacs), ended 2 h ago" needs slurmdbd accounting, which the model does not have. The Jobs card lists running jobs only (my call).
- **Editing or deleting a note.** Who may do it depends on accounts (my call).
- **A claim shown anywhere but the host page.** The Operations page shows claims across the cluster; it has its own design (my call).
- **R4's node stack and BMC sensors, R6's neighbours.** Not chosen.
- **New palette actions.** The palette gets the new names, not new items.
- **Hosts bulk actions.** There are none today (checked in `src/pages/Hosts.tsx` and `src/pages/hosts/`). When they come, they take their names from the module of section 2.
- **Single-key shortcuts on the host page.**
- **Deleting the old page.** It stays while we iterate.
- **Edit inventory.** It stays disabled, and the admin alone sees it, as today (maintainer).

## Anti-goals

- A step that someone ticks by hand, or a tick that disagrees with what the packs say.
- A run that goes on after a step failed, or that runs a step whose pack has no fresh data.
- A note written into a pack's data. That is the error this spec removes.
- Notes, claims or logbook entries that look shared and kept, while they live in one browser tab until the next reload.
- A state drawn green, or "done", from data older than three refresh periods of its pack.
- A disabled control that does not say why.
- A change to the seeded figures that other tests pin. No new random draw anywhere.

## Before the code

- **Cosmos wave 1 is released, and BB UI is on it (8.4).** PRs 9.3 to 9.5 need it (see "Cosmos"). The code of those PRs starts after the release, and 9.3 waits for it (maintainer).
- **8.3 is merged.** The page shows each check by its readable label and its short id, as 8.3 defines them: "SSH reachable" `ssh`, "BMC answers" `bmc`, "Kernel errors" `dmesg`, "Filesystem usage" `fs_usage`, "Filesystem mounted" `fs_mount`, "Services running" `services`, "InfiniBand errors" `ib_errors`, "Machine check errors" `mce`, "Memory ECC errors" `ram_ecc`, "NVIDIA GPUs" `gpu_nvidia`, "PCIe errors" `pcie_aer`, "Disk health (SMART)" `disk_smart`, "Matches the inventory" `drift`. After 8.3 the on_fail drain reason is `[supervision] <id>`. This spec reads the label and the id wherever 8.3 puts them, and renames nothing itself.
- **PRs 9.1 and 9.2 need neither.** They can land on Cosmos 0.12, before the release.

## Approaches

All seven are my calls.

**Where "Take out of production" lives.**

| Approach | Chosen? |
|---|---|
| On request: an item of the Actions menu, shown while the node is in production | Chosen |
| Always: the Back to production card turns into a Take out card on a node in production | A disruptive action would lead the Overview of the 480 healthy nodes |

**Whether the simulated store persists.**

| Approach | Chosen? |
|---|---|
| In the simulated world: it resets on reload and on the Director's Reset cluster | Chosen |
| In `localStorage`: it survives a reload | Rejected |

Reasons for the reset:

- The notes, claims and logbook entries talk about the simulated incidents, and those reset on reload. A note "waiting for the new NVMe" kept on a c017 that is healthy again tells a story the cluster no longer shows.
- The scenarios, the e2e tests and the user guide's screenshots start from a known state. A store kept in the browser would make the second run differ from the first.
- The world is deterministic: times come from the world clock (`w.now`), ids from a counter. Nothing in `src/sim/` reads `Date.now` or `Math.random`.
- Keeping data is the job of the phase 2 backend (SQLite by default, PostgreSQL as an option). A `localStorage` copy would prove nothing about it: one browser, no other user, no concurrent write.
- The README already says that a reload resets the cluster, and lists the few things the browser keeps.

**Where the host page reads the store.**

| Approach | Chosen? |
|---|---|
| In `HostDetail`, built per host by `hostDetail(name)`, as the Supervision detail is | Chosen: phase 2 asks the BBUI backend for one host, with the rest of the host detail |
| In the snapshot, for every host | Phase 2 would read every note of the cluster every second |

**How the steps of Back to production are counted.**

| Approach | Chosen? |
|---|---|
| Steps written as target states ("no latched error", "not in maintenance"), each done when its target holds; drain and maintenance shown above them as facts, not counted | Chosen |
| R5's seven steps, Drain and Start maintenance counted | "Start maintenance" and "End maintenance" cannot both be done: ending the maintenance undoes the second step during the run itself |

The mockup's "2 of 7 done" becomes two ticked facts above the list ("Drained…", "In maintenance…") and "0 of 5 done". The order and the words of the steps stay.

**How a run gets its reasons.**

| Approach | Chosen? |
|---|---|
| One dialog before the run, one reason for Acknowledge error and End maintenance, prefilled with what step 1 wrote down | Chosen |
| A dialog per step | Two dialogs in a row in a flow meant to run on its own |

**Who owns a run.**

| Approach | Chosen? |
|---|---|
| The page, next to `HostActionDialogs`; the band shows the run's progress and a Stop button on every tab | Chosen: a run survives a tab switch, and the user can follow it and stop it from any tab |
| The Back to production card | The card lives in the Overview tab: opening another tab would end the run |

**When Take out of production sends its second step.**

| Approach | Chosen? |
|---|---|
| As soon as the drain job succeeds | Chosen: drain and maintenance do not depend on each other, so nothing is gained by waiting |
| When Slurm shows the node drained | Up to one Slurm refresh (30 s) of waiting for nothing |

Back to production keeps waiting for the real state, because there a step depends on the ones before it: the probes must pass before Acknowledge error, End maintenance and Resume.

## Where the page differs from the mockup

Each one comes from a rule or a call below.

- The pill reads "Out of production: 3 to handle", not "3 issues": the count is N, and alerts are not counted (section 3).
- The band's link counts the steps left ("5 steps to production"), not a fixed 3 (section 4).
- Back to production shows the drain and the maintenance as facts and counts five steps, not seven. Steps 3 to 5 are three rows, not one grouped row (section 7).
- The Supervision row under maintenance shows Maintenance, not Error (section 6).
- The Compliance row is not built (out of scope).
- Identity has no rack unit ("U12"): the inventory has none.
- The Jobs card does not name the last finished job: the model has no Slurm accounting.
- The Power menu reads "Power reset…", not "Reset…", so the name is the same everywhere (section 2).
- The "phase 2" badges become one "Demo" badge with a tooltip on the notes, the claim and the logbook.

## Design

### 1. Routes, and what the old page keeps

- `/hosts/:name` renders the new page, `src/pages/Host.tsx` rewritten, inside `RequireOperator what="Host pages"` as today. The top bar title is the host name.
- `/hosts_oldpage/:name` renders `HostOldPage` from `src/pages/host-old/HostOldPage.tsx`, inside the same lock. Its top bar title is "<name> (old page)".
- Every link to a host keeps `/hosts/<name>`: Hosts rows, the palette, the map, the feeds, the alert detail, the Director's views. Nothing links the old page.
- **The old page keeps** its layout, its panels and its tests, as 9.1 and 9.2 leave them: the new action names, and the notes from the store in a Notes panel at the bottom. It gets nothing else: no band, no tabs, no Back to production, no claim, no logbook. Its Vitest tests and its layout e2e tests move with it and keep passing.
- Deleting the old page later means deleting `src/pages/host-old/`, its route and its tests. The panels both pages use stay in `src/pages/host/`.

### 2. One name per action

Two modules hold every name, so no screen spells an action its own way.

- `src/data/actionNames.ts` names a pack job from its pack and its wire action: `actionName(pack, action)`. The bell (`src/data/feed.ts`), Recent actions (`ActionsTable`) and the host's Actions table read it. An action it does not know is shown as the pack wrote it.
- `src/components/actionAsks.ts` holds, for each action a screen runs: its label, its menu description, its tooltip, its dialog (title, text, field label, length limit, confirm label) and the call it sends. The old and new host pages, the band, the Back to production card and the palette read it. It replaces `ASKS` in `HostActions.tsx` and the texts written inline in `Palette.tsx`.

| Wire action | Name | Menu description | Dialog |
|---|---|---|---|
| supervision `probe` | Probe now | (a button) | none |
| supervision `acknowledge` | Acknowledge error | Clears the latched error. If the problem is still there, the next pass writes a new one. | Reason, 1000 characters |
| supervision `maintenance start` | Start maintenance | The probe loop skips this host: no event and no action until it ends. | Reason, 1000 characters |
| supervision `maintenance stop` | End maintenance | The probe loop takes the host back: events and actions start again. | Reason, 1000 characters |
| slurm `drain` | Drain | Running jobs finish, no new job starts. | Reason, `drainReasonMax(USER)`, no leading `-`, danger |
| slurm `resume` | Resume | The node takes jobs again. | none |
| operation `power on` | Power on | Powers the node on through its BMC. "Already on." when it is on. | none |
| operation `power off` | Power off | Running jobs on it are killed. Asks first. | Confirmation, danger, as today |
| operation `power reset` | Power reset | Running jobs on it are killed. Asks first. | Confirmation, danger, as today |
| operation `boot pxe` | Next boot: network (PXE) | Reinstalls the node at its next boot. | none |
| operation `boot disk` | Next boot: disk | Boots the installed system. | none |
| operation `boot bios` | Next boot: BIOS setup | Stops in the firmware setup at the next boot. | none |

- **Toasts.** A pack action says `<name> <node set>`: "Acknowledge error c017", "Drain c[001-004]", then "Job 4f2a1c started" as today. A store write says what it did: "Note added to c017", "Logbook entry added to c017", "You are on c017".
- **Recent actions and the host's Actions table** read "Supervision: Acknowledge error". **The bell** reads "Supervision: Acknowledge error done".
- **The AUDIT lines** in the event feeds keep the packs' own words (`acknowledge: c017 acknowledged (…)`): they are the journal as the pack writes it.
- **Menus.** An item that opens a dialog ends with "…" ("Acknowledge error…"). Inside the Power menu's "Next boot device" group, the items read "Network (PXE)", "Disk" and "BIOS setup", as the group already names the action.
- **The palette** renames "Probe" to "Probe now". Drain…, Start maintenance… and Power reset… keep their names.
- **The 2026-12-14 open points** put these names in 8.2. They move to 9.1, the PR that sets one name per action, and 8.2 drops that item (my call).

### 3. The header

From the start of the line: the breadcrumb (Hosts › c017), the `h1` (the host name) and the production pill beside it, then the meta on a line of its own, in secondary text with no icon (`fn_compute, hw_supermicro_as2125, os_rocky9 · 10.10.4.17, rack r01`). PR 9.5 adds the claim line under it (section 9). At the end of the first line: the time range with its Pause, Probe now, Power ▾, Actions ▾. The meta and the claim line run under the controls, so each holds on one line from 1280 px (amended 2026-12-16: the mockup's three lines).

**The production pill.** It is computed by `productionOf(host)` in `src/pages/host/production.ts`, from the packs' states (`host.packs`), which `normalize` already turns to `unknown` when they are stale:

| State | When | Pill |
|---|---|---|
| In production | Supervision says `ok`, and for a Slurm node Slurm says `ok` (idle, mixed or allocated) | "In production", success |
| Out of production | Supervision says `maintenance` or `error`, or Slurm says `maintenance` (drain) or `error` (down) | "Out of production: 3 to handle", warning; "Out of production" when nothing counts |
| Unknown | Anything else: a needed pack is stale, or the host was never probed | "State unknown", neutral, with the reason in its tooltip ("No fresh data from Slurm since 10:02 UTC") |

- Operation is not part of it. A host powered off fails its SSH check, so Supervision already says it, and a BMC that does not answer has its own row in the band.
- "To handle" counts the states that have an item in the Actions menu: a latched error, a Slurm drain or down, a maintenance. It is the N of the Actions button. Firing alerts are not counted: they have no action in the menu.
- The federated state moves from the header to the State card (section 6).

**Probe now.** A primary button.
- Tooltip: "Runs this host's probes now, outside the regular loop."
- It sends `act.probe([host])`.
- While a Supervision probe job holds the host (`Snapshot.actions`), the button reads "Probing…" with a spinner and is disabled.

**Power ▾.** Today's `PowerMenu`, drawn as a secondary Button (wave 1 `Menu.Trigger`).
- Tooltip: "Operation runs bluebanquise-power through the BMC. Off and reset kill the running jobs."
- Groups as today: "Through bluebanquise-power (BMC)" with Power on, Power off…, Power reset…; then "Next boot device" with Network (PXE), Disk, BIOS setup.
- Each item has its description from section 2.
- Power on is disabled when Operation says the host is on, with the description "Already on.". Power off is disabled when it says off, with "Already off.". With stale Operation data, nothing is disabled: the pack answers for itself.
- Off and reset ask first, as today.

**Actions ▾ (N).** A secondary Button with a count badge when N > 0.
- Its name is "Actions" or "Actions, 3 to handle".
- Tooltip: "Supervision, Slurm and inventory actions on this host." When N > 0 it adds "3 to handle: their items carry a dot."
- Menu width 27 rem, the mockup's, so that each description holds on one line, and a line between two groups (amended 2026-12-15: at `w-80` the descriptions broke on two lines). The groups:

| Group | Items, by state | Shown |
|---|---|---|
| Production | Take out of production… "Drains it in Slurm, then starts maintenance. Asks a reason first." (PR 9.4) | A Slurm node in production |
| Supervision | Acknowledge error… (disabled with "Nothing to acknowledge: no latched error." when not latched); Start maintenance… or End maintenance…; Add note… "A note for the team, kept by BBUI." | Always |
| Slurm | Drain…, or Resume when drained or down | A Slurm node |
| Inventory | Edit inventory, disabled, with a "Coming next" badge. Description: "Edits this host in the BlueBanquise inventory." | The admin only, as today (maintainer) |

- The items that N counts (Acknowledge error when latched, End maintenance, Resume) carry a small dot: Cosmos `HealthDot` with `status="WARN"`, `size="sm"` and `label="to handle"`, the bare dot of the mockup, read out by its label (amended 2026-12-15: a `Badge` with `appearance="dot"` drew a pill). There is no "Suggested" section (maintainer).
- Cosmos skips a disabled item with the arrow keys. Its description is then out of a keyboard user's reach. The State card and the band say the same thing, so nothing is lost.

**One place for the dialogs.** `HostActionDialogs` holds the page's one open dialog: the reason dialogs, the power confirmations, the note dialog, and later the run and take-out dialogs. The header, the band and the card open them through one `open(kind)`. A role change closes the open dialog and sends nothing, as today.

**One place for a run** (my call). The page owns `useStepRun`, next to `HostActionDialogs`, not the Back to production card. A run of Back to production or of Take out of production therefore goes on when the user opens another tab. The band and the card read its state from the page (sections 4 and 7).

### 4. Needs attention

A section between the header and the tabs, on every tab. Its `h2` reads "Needs attention". It is hidden when it has no row. The band is an amber frame, its `h2` and its status in an amber header line, then one row per thing to handle: a chip in a column of its own, a title line, a reason line, and its one action at the end, with the action's icon (amended 2026-12-16, as the mockup draws it: `StackedList` cannot put the chip first or the action under the reason on a phone, so the band draws its own list, see `docs/cosmos-ports.md`).

| Row | When | Chip | Title (who, when) | Reason | Action | In N |
|---|---|---|---|---|---|---|
| No fresh data | A pack the host depends on is stale (Supervision, Operation, Slurm for a node) | Unknown | "Slurm: no fresh data since 10:02 UTC" | "Its state is unknown until it answers again." | none | no |
| Latched error | `host.latched` | Error | "Supervision: Kernel errors (`dmesg`) failed 15 min ago" | The first line of the check's output; "It passes now: acknowledge it to clear it." when nothing fails now | Acknowledge error… | yes |
| Failing under maintenance | In maintenance, a check fails, not latched | Error | "Supervision: Kernel errors (`dmesg`) fails under maintenance" | The first line of the output | none | no |
| Drained | Slurm `drain` | Drained | "Slurm: drained 2 h ago by mlefevre" | "Reason: [mlefevre] disk swap. No new job starts." | Resume | yes |
| Down | Slurm `down` | Down | "Slurm: down since 09:02 UTC" | "Reason: Not responding." | Resume | yes |
| Maintenance | `supervision.maintenance` | Maintenance | "Supervision: in maintenance since 09:12 UTC by mlefevre" | "<reason>. The probe loop skips this host until it ends." | End maintenance… | yes |
| BMC error | `host.power === 'bmc'` | BMC error | "Operation: the BMC does not answer" | "Power actions fail until it does." | none | no |
| Firing alert | An alert of the host, state `firing` | Its severity | "Alert BlueBanquiseHostError, firing for 3 h" | Its summary | Alertmanager (the alert, external link) | no |

- **Order:** the rows above, top to bottom. Alerts come most severe first, then newest. At most three alert rows; past three, one more row: "2 more firing alerts", which links to `/alerts?q=<host>`.
- **A stale pack.** Its row replaces the rows that pack would give. Stale Slurm data shows no Drained row. A drain may be over, and the rule says stale data is unknown.
- **The time of "no fresh data".** For Operation and Slurm it is the pack's `asOf`. Supervision has no read time for the cluster, so its row gives the host's last pass ("Supervision: no fresh data, last pass at 09:40 UTC"), or "Supervision: never probed".
- **Who and when:**
  - latched: the time of the newest `Error` event of the host in `Snapshot.events`, written by `supervision`. When that event has left the feed's cap, the title says "latched, not acknowledged" with no time.
  - Slurm: `slurmReason` read as `[<user>] <reason>` and `slurmReasonAt`. A reason without brackets has no "by". A reason with no time has no "when".
  - maintenance: `since`, `by` and `reason`.
  - alerts: `since`.
- **Its link.** Out of production, the end of the heading line has a link "5 steps to production" (PR 9.4): it opens the Overview tab and moves the focus to the heading of the Back to production card.
- **A run in the band** (my call). While a run of Back to production or of Take out of production goes, the band shows it on every tab, in place of the link: the run's name, its progress ("Back to production: step 2 of 5, Probe now…", "Taking out of production: Drain…") and a Stop button. The band shows for a run even when it has no row, as on a healthy node being taken out: it is then that one line, tinted blue while the run goes, green once it is done and red on a stop, and its heading is for a screen reader only (amended 2026-12-15: a heading over an empty band read as an alert with nothing in it). When the run ends, the line gives its last status ("Stopped at step 2: …", "c017 is back in production") until the next run or until the state changes, then the link comes back. This line is the run's live region (section 7).
- **Actions** open the same dialogs as the Actions menu. Resume runs at once, as today. The band does not block an action that the card would mark as blocked: the card guides, the band and the menu act, as the packs allow.

### 5. The tabs

- Overview, Probes, Metrics, Jobs, Events, Logs, Console, Inventory, in that order, with Cosmos `Tabs`.
- **Badges:** Probes shows "1/9" (failed of all) when a check fails, nothing otherwise. Jobs shows the running Slurm jobs of the node. The others show none.
- **URL:** the tab is `?tab=probes` and so on. Overview, the default, stays out of the URL. An unknown value opens Overview. A tab change replaces the URL entry and keeps the other parameters (`range`), as Settings does.
- **Links from Overview:** "All 9", "Metrics tab", "Jobs tab", "Logs tab", "All events", and the Drift row of Identity are links to `?tab=…`. After one, the focus goes to the trigger of the selected tab.
- **The time range and the pause** stay in the header on every tab, as today. Only the Overview's metric tiles and the Metrics tab read them. The pause belongs to the page and lifts when another host opens, as today.
- A Cosmos `Tabs.Panel` renders only the active tab, so the Overview tiles and the Metrics tab never run their queries twice.

### 6. The Overview tab

Two columns from `xl`, the left one two thirds wide. One column below, in DOM order: the left column, then the right one (section 12).

**Left column**, top to bottom:

1. **Back to production** (PR 9.4), only while the host is out of production. See section 7.
2. **Probes.**
   - The failed checks first. Each row: a "Critical" status badge, the label and the id in mono ("Kernel errors `dmesg`"), the first line of the output, and the time of the last pass.
   - Then the checks that never ran ("Unknown").
   - Then one line for the passed ones: "8 passed: SSH reachable, BMC answers, …". It is a disclosure button (`aria-expanded`) that lists them in place.
   - Header: "Probes", a "1 failed" or "All passed" badge, and the "All 9" link.
   - Data: `HostDetail.supervision` (`lastProbe`, `probes`), labels and ids from 8.3.
3. **Metrics.**
   - Four tiles: Load (1 min), Memory used, Temperature, Power (BMC). Each has its value and a sparkline with no axis.
   - The tiles follow the range and the pause, with the same queries as the Metrics tab (`useRangeQuery`).
   - The header has "Metrics", the range in words, the `HistoryNote` and the "Metrics tab" link.
   - Four tiles to a row from a card width of 36rem, two by two below (container query).
4. **Jobs and Latest logs**, side by side from `xl`.
   - Jobs: the running Slurm jobs of the node, at most three, each with its id in mono, name, user and start ("48107 train_llm, cnguyen, 5 h ago"). Then the "Jobs tab" link. Data: `Snapshot.jobs.running`, where `nodes`, expanded, holds the host. Keep the expansion per job id, so a tick does not expand every node set again.
   - Latest logs: the three newest lines of the host, newest first, with their time, unit and text. Then the "Logs tab" link. Data: `Snapshot.logs`.

**Right column**, top to bottom:

1. **State.** One row per system, each with its badge and its reason. This replaces R1's compact state strip (maintainer).
   - **The federated state** heads the card: a group named "Federated state" holding `StateBadge` and, when there is one, "Error under maintenance" (`hiddenError`). That is today's header group, moved.
   - **Supervision:** the pack's state, then its facts, one per line. With an error latched under maintenance, the badge says Maintenance, as the pack does, and the error is a fact under it. The mockup's "Error" badge there would break the rule that maintenance wins.
     - "In maintenance since 09:12 UTC by mlefevre: disk swap";
     - "Error latched 15 min ago: Kernel errors (`dmesg`) failed";
     - "Kernel errors (`dmesg`) fails at the last pass, 2 min ago";
     - "Every probe passed, last pass 2 min ago";
     - "Never probed".
   - **Slurm:** the Slurm look (`SLURM_LOOKS`), or "Not a Slurm node". Then "Drained 2 h ago by mlefevre: disk swap", "Down since 09:02 UTC: Not responding", or the look's text and the partitions.
   - **Power:** the Operation look of today's `POWER` table, and its text ("The BMC answers, the host is powered on").
   - **Alerts:** the worst severity firing, the names and how long ("BlueBanquiseHostError, 3 h"), or "None firing".
   - **Freshness:** each row of a pack carries a Cosmos `StaleBadge`, after the system's name on the badge's line (at the end of the reason, the pill would leave the reason a third of the column): `since` is the pack's `asOf`, `staleAfter` is three refresh periods, `now` is the snapshot's. Fresh, it reads "Updated 23 seconds ago". A stale row shows the badge "Unknown" and the text "No fresh data from Slurm since 10:02 UTC". It shows no last state.
   - **Supervision has no global read time,** so its row has no `StaleBadge`: its own `unknown` state, applied per host by `normalize`, says it.
2. **Identity.** A compact list of labels and values, as the mockup's: a label column, each value right after its label, no rule between rows (drawn by the card, see `docs/cosmos-ports.md`):
   - Groups: the three groups, one per line, in mono.
   - Address: eth0.
   - InfiniBand: ib0, only when the host has it.
   - BMC: "c017-bmc, 10.10.104.17".
   - Rack. The mockup's "U12" is dropped: the inventory has no rack unit.
   - Drift: "Matches the inventory" (success), "Differs: 2 findings" (danger, a link to the Inventory tab), "No drift check", or "Not run yet".
3. **Open in.** A group named "Open in" with four buttons, each opening the tool with the host set:
   - Grafana: `grafanaUrl`.
   - Loki: `exploreUrl` on `toLogQL({ host })`. Every Loki link goes through Grafana Explore, and the tooltip says so.
   - Prometheus: a new `prometheusUrl(links, host)` that gives `<prometheus>/query?g0.expr={instance="<host>"}`. `/query` is the expression browser of Prometheus 3 (Context7, Prometheus `getting_started.md`). Whether `/graph` works on Prometheus 2 is to confirm in phase 2.
   - Alertmanager: `alertmanagerUrl`.
   - The POC opens nothing: each shows its target in a toast, as `ExternalLinkButton` does.
4. **Notes** (built in PR 9.2, see section 9).
   - The newest five notes, oldest of them first, each with its text, then "jdoe, 3 h ago". "Show all 12" lists the rest in place.
   - Under them, a field and its "Add" button on one line. The field is named "Add a note for the team" and shows "Add a note for the team…" as its placeholder, with no label above it, as the mockup draws it (amended 2026-12-16). Enter adds too. A note written here is one line of at most 1000 characters; one of several lines is written with Add note… (#347). The error shows under the field.
   - On success, the field clears, the focus stays in it, and a toast says "Note added to c017".
   - A "Demo" badge sits after the title. Its tooltip: "Kept in this tab until reload. BBUI keeps notes in its own database in phase 2, shared by the team."
5. **Timeline.**
   - The three newest events of the host, newest first, as the mockup's thin line of small dots: the pack in coloured capitals, then the event's title and the pack's own words, the time under them. The colours are the looks of `Feed`. The card draws the list itself, see `docs/cosmos-ports.md`.
   - Then the "All events" link.
   - Data: `Snapshot.events` of the host.

### 7. Back to production

A card at the top of the Overview's left column, shown while `productionOf` says "out". On a node in production, the reverse is the Actions item "Take out of production…" (section 3).

**The facts above the steps.** They say how the host was taken out. They are not counted.
- Drained: "Drained in Slurm 2 h ago by mlefevre: disk swap", ticked.
- Down: "Down in Slurm since 09:02 UTC: Not responding", with a red mark. Down is not a step anyone took.
- In maintenance: "In maintenance since 09:12 UTC by mlefevre: disk swap", ticked.
- **Suggestions,** until step 1 is done:
  - "Still takes jobs. Drain it before the repair." with Drain…, on a Slurm node that takes jobs;
  - "Not in maintenance. Starting it keeps the probe loop away during the repair." with Start maintenance….
  - Both are optional, and the run does not do them.

**The steps.** Numbered, each with its state, one line of reason and its button. A step is done when its target holds, whatever made it hold.

| # | Step | Done when | Blocked until | Button |
|---|---|---|---|---|
| 1 | Repair it, then write down what was done | The store holds a note or a logbook entry on the host, written at or after the time it left production | never | Add note…, and from PR 9.5 "Logbook entry…" |
| 2 | Probe now: every probe passes | The last pass found every check passing, and ended after the record of step 1 when there is one | never | Probe now |
| 3 | Acknowledge the error | `host.latched` is false | step 2 is done: "Probes still fail: acknowledge once they pass." | Acknowledge error… |
| 4 | End maintenance | `supervision.maintenance` is null | steps 2 and 3 are done: "Once the probes pass and the error is acknowledged: the loop takes the host back at once." | End maintenance… |
| 5 | Resume in Slurm | Slurm says idle, mixed or allocated | steps 2 to 4 are done: "Once Supervision is clear." | Resume |

- **The record names who wrote it and when** (maintainer). The store keeps both with each note and each logbook entry (`by` and `at` in the model, `author` and `created_at` on the wire), and every place that shows a record shows them: step 1 once done ("Written 20 min ago by jdoe: DIMM B2 replaced", with "note" or "logbook entry"), the Notes card, the Logbook table, and the run's dialog.
- **A non-Slurm node** has no step 5, so it counts four steps.
- **When it left production** is the earliest of: the maintenance's `since`, `slurmReasonAt` of a drain or a down, and the time of the newest `Error` event while the host is out of production, acknowledged or not, so that acknowledging does not move the start (a new error moves it forward). When none is known, any note or entry counts, and step 1 says so: "No start time is known: any note or logbook entry counts." (amended 2026-12-16: the hint named the note only.)
- **Step 2 asks for a new pass after the record.** A pass from before the repair proves nothing. Writing a note can therefore untick step 2, which is right.
- **States of a step:** done (a check mark, and what made it so, "No latched error"; step 2 reads "Last pass 2 min ago: every check passed", amended 2026-12-15: "Every probe passes" repeated its title), next (the first one to do, in the accent color), to do, blocked (its button disabled and the reason under it), running (a spinner, "Probing…"), failed (step 2 only: "Kernel errors (`dmesg`) still fails, 2 min ago"), and unknown ("No fresh data from Slurm since 10:02 UTC": not done, not blocked, its button disabled).
- **Header:** "Back to production", "0 of 5 done", a Cosmos `ProgressBar` of the same value, and "Run the remaining steps".
- **The band's link** counts the steps not done ("5 steps to production").
- **The buttons are guides, not locks.** A blocked step's button is disabled in the card. The same action stays in the Actions menu and the band, as the packs allow it.

**Run the remaining steps.** It runs steps 2 to 5 in order and stops at the first failure (maintainer).
- **A written record is required** (maintainer). The button stays disabled until step 1, "Repair it, then write down what was done", has a record. The reason under it reads "Write down what was done first (step 1)."
- **It is also disabled,** with the reason under it, when a pack the steps read has no fresh data ("Slurm has no fresh data: the steps cannot be checked."), and while Take out of production still runs ("Taking out of production is still running."). One run at a time on a page.
- **It asks first.** When step 3 or 4 is left, a reason dialog: title "Back to production: c017", text "Runs Probe now, Acknowledge error, End maintenance and Resume, in this order. It stops at the first step that fails. The reason goes to Acknowledge error and End maintenance.", a Reason field (1000 characters) prefilled with the text of step 1's record, and the confirm "Run 4 steps". Under the field, the dialog says whose record it took and when ("From jdoe's note, 20 min ago"). With no reason needed, a confirmation with the same text and no field.
- **How it goes,** for each step not done, in order. Every step of Back to production waits for the real state before the next one, because each depends on those before it: the probes must pass before Acknowledge error, End maintenance and Resume (my call).
  - a blocked or unknown step stops the run with its reason;
  - otherwise the run sends the step's action through the one gate of `useRunAction`, with its toast;
  - then it waits, and goes to the next step once this one is done;
  - its job failed: it stops with the result of that host ("Stopped at step 2: Kernel errors (`dmesg`) still fails.");
  - its job succeeded, but the step is still not done three refresh periods of its pack later: it stops with "The job succeeded, but Slurm does not show it yet." The Slurm pack reads its data every 30 s, so Resume can take that long to show.
  - its job is still running two minutes after it was sent: it stops with "Probe now is still running after 2 minutes: the run stops, the job goes on."
  - an action the pack refuses stops it, with the pack's message.
- **When every step is done,** the card goes (the host is in production) and a toast says "c017 is back in production".
- **A run survives a tab switch** (my call). The page owns it (section 3), so opening the Probes or the Logs tab does not end it. While it goes, the band shows its progress and a Stop button on every tab (section 4).
- **A run ends** when the user leaves the page, opens another host, loses the operator role, or presses Stop. It ends after the step in flight. A job already sent is never cancelled, nothing is undone, and nothing more is sent.
- **Stop** is the band's button, on every tab. On the Overview, the card's Run button turns into a second Stop while the run goes. Once the step in flight is over, the band says "Stopped by you after Probe now."
- **Status.** The band's run line is the one live region (`role="status"`): "Back to production: step 2 of 5, Probe now…", then "Stopped at step 2: …" or "c017 is back in production". A stop message stays until the next run or until the state changes. The card shows the step in flight with its spinner, and does not announce it a second time.
- **The runner is a pure reducer,** `nextRunMove(run, steps, jobs, now, refresh)` in `production.ts`. It gives "send step k", "wait", "stop with a reason" or "done". Each step says how the run goes on after it: `'state'`, once the step shows done, or `'job'`, once its job succeeded. The hook `useStepRun`, owned by the page, applies the reducer on each snapshot, so the logic is tested without React and without timers.

**Take out of production.** An Actions item, on a Slurm node in production.
- A reason dialog: title "Take c017 out of production", text "Drains it in Slurm (running jobs finish, no new job starts), then starts maintenance (the probe loop skips it). It stops if a step fails.", confirm "Take out".
- The limit is the drain's (`drainReasonMax(USER)`, no leading `-`), shorter than Supervision's 1000.
- It runs two steps with the same reducer, both `'job'` steps: Drain, then Start maintenance.
- **It chains on the job, not on the visible state** (my call). Start maintenance is sent as soon as the drain job succeeds: the two steps do not depend on each other, and Slurm can take one refresh (30 s) to show the drain.
- The run ends when the Start maintenance job succeeds, and a toast says "c017 is out of production". It stops on a failed job, a refusal, or a job still running two minutes after it was sent, as Back to production does. It has no three-refresh check: it does not wait for the state.
- The band's run line shows it from the start ("Taking out of production: Drain…"), on every tab, even on a healthy node whose band has no row.
- The state then follows on its own: the card appears as soon as Supervision shows the maintenance, and the Drained fact ticks when Slurm next reads its data.

### 8. The other tabs

| Tab | Content | From |
|---|---|---|
| Probes | Today's `Probes` panel, as 8.3 leaves it, with `HealthCheckList card={false}` and its two-line rows (wave 1) | `src/pages/host/Probes.tsx` |
| Metrics | Today's `Metrics` panel: four charts with their axes, `HistoryNote`, "Open in Grafana" | `src/pages/host/Metrics.tsx` |
| Jobs | The running Slurm jobs of the node, in a `DataTable card={false}`: Job (mono), Name, User, Account, Partition, Nodes (mono), CPUs, Started | new, `JobsTab.tsx` |
| Events | Today's `HostEvents` feed, then `HostJobs`, the pack jobs on the host, named "Actions" as today | `src/pages/host/` |
| Logs | The host's lines in a `LogViewer`, and the Explore link, taken out of `HostTabs` into `HostLogs` | new `HostLogs.tsx`, which the old `HostTabs` uses too |
| Console | Today's `Console` | `src/components/Console.tsx` |
| Inventory | Today's `Inventory` panel, today's `Drift` panel, and from PR 9.5 the Logbook | `src/pages/host/` |

**The Logbook** (PR 9.5).
- A card "Logbook", with the "Demo" badge of the Notes card.
- A `DataTable card={false}`, newest first: When (absolute time), What was done, Part, Serial (mono), Ticket or RMA, By.
- "Add entry" opens a dialog titled "Add a logbook entry for c017", with four fields:
  - "What was done", required, one line, 1000 characters;
  - Part, Serial, and Ticket or RMA, each optional, one line, 100 characters.
- The toast says "Logbook entry added to c017". Step 1's "Logbook entry…" opens the same dialog.

### 9. The BBUI store

BBUI's own data. Phase 2 serves it from a small backend, SQLite by default and PostgreSQL as an option (maintainer). In the POC, the simulated world plays that backend, as it plays the packs and Alertmanager. The data goes wire, then `normalize/`, then the model, as every other source does.

**Wire format,** a new section of `src/data/wire.ts`, "BBUI store, API v1". Times are ISO 8601 in UTC. In phase 2 the backend takes the author from the login, never from the body.

```ts
/** `GET /api/v1/hosts/<host>`: what BBUI keeps about a host. Lists newest first. */
export interface BbuiHostRecord {
  host: string;
  notes: BbuiNote[];
  claim: BbuiClaim | null;
  logbook: BbuiLogbookEntry[];
}
export interface BbuiNote { id: string; text: string; author: string; created_at: string }
export interface BbuiClaim { user: string; since: string }
export interface BbuiLogbookEntry {
  id: string;
  text: string;
  part: string | null;
  serial: string | null;
  ticket: string | null;
  author: string;
  created_at: string;
}
```

The writes, for phase 2. The POC calls the same operations on the simulated world.

| Call | Body | Answer |
|---|---|---|
| `POST /api/v1/hosts/<host>/notes` | `{ text }` | 201, `BbuiNote` |
| `PUT /api/v1/hosts/<host>/claim` | none | 200, `BbuiClaim`: takes the claim, or takes it over |
| `DELETE /api/v1/hosts/<host>/claim` | none | 204; 409 when the claim is someone else's |
| `POST /api/v1/hosts/<host>/logbook` | `{ text, part, serial, ticket }` | 201, `BbuiLogbookEntry` |

An error answers `{ "error": "<message>" }`: 400 for a text the checks refuse, 404 for an unknown host.

**Model** (`src/data/model.ts`). Times in ms:

```ts
export interface HostNote { id: string; text: string; by: string; at: number }
export interface HostClaim { by: string; since: number }
export interface LogbookEntry {
  id: string; text: string; part: string | null; serial: string | null;
  ticket: string | null; by: string; at: number;
}
// HostDetail gains:
store: { notes: HostNote[]; claim: HostClaim | null; logbook: LogbookEntry[] };
```

**Normalize** (`src/data/normalize/bbui.ts`): `fromBbuiHost(wire)`. It drops an entry whose time does not parse or whose text is empty, and sorts newest first.

**Source** (`src/data/source.ts`):
- `DataSource` gains `store: StoreActions`, next to `act`:
  - `addNote(host, text, user): string`;
  - `claim(host, user): void`;
  - `release(host, user): void`;
  - `addLogbookEntry(host, entry, user): string`.
- Each throws, and changes nothing, for an unknown host, a refused text, or a release of a claim that is not the user's. Each publishes a new snapshot, so `useHostDetail` reads again.
- They are apart from `act` because they start no pack job and have no job id.
- A hook `useStoreWrite` gates them as `useRunAction` gates the actions: a role that lost the right sends nothing. It shows the toast, or the refusal.

**Simulator:**
- `src/sim/bbui.ts` holds the writes on `World.bbui`: `{ notes, claims, logbook, nextId }`. Times are `w.now`, ids `n-<counter>` and `l-<counter>`.
- `src/sim/serialize/bbui.ts` writes `BbuiHostRecord`, and `createSimulatorSource` adds `store` to the host detail.
- A new cap, `caps.store: 200`, bounds notes and logbook entries in all, the oldest dropped first, so a demo left running stays bounded (`caps.test.ts`).
- The Director's Reset cluster rebuilds the world, and so the store.
- No `Date.now`, no `Math.random`.

**Seeds** (`baseline.ts`). Fixed texts, times from `now`, no random draw:
- PR 9.2: g013's note leaves the Supervision events for the store: "Firmware 96.00.AF staged, waiting for vendor ack", mlefevre, four hours ago.
- PR 9.5: on c211, a logbook entry "DIMM B2 replaced", part "32 GB DDR5 RDIMM", serial "S2B2C211", ticket "RMA 88217", jdoe, 90 minutes ago. So c211 shows a full run back to production.
- PR 9.5: c017 claimed by mlefevre 20 minutes ago. So "Take over" can be seen.
- PR 9.5: the GPU scenario's step "GPU swapped, power reset through the BMC" also writes a logbook entry on g042: "GPU 2 swapped", part "NVIDIA H100 SXM", serial "1652GPU0042", ticket "RMA #4471". The Director gets `store` next to `act` for it.

**"I'm on it"** (PR 9.5). A line under the header's meta:
- **No claim:** an "I'm on it" button. Tooltip: "Tells the team you handle this host. Kept by BBUI."
- **Your claim:** an `Avatar` (your initials), "You are on it since 09:10 UTC", and "I'm done".
- **Someone else's:** their `Avatar`, "mlefevre is on it since 09:10 UTC", and "Take over". Take over asks first: "mlefevre is on c017 since 09:10 UTC. Take over?", confirm "Take over".
- The line carries the "Demo" badge.
- A claim ends when it is released or taken over, or on its own once the host is back in production with no alert firing. Its end is logged (the Operations journal, store S5). A new problem on the host starts with no claim (maintainer, 2026-12-15, from the Operations page answers).
- The line shows while the host has something to handle (a latched error, a drain or down state, a maintenance or a firing alert), and also while a claim is held. Otherwise there is nothing to be on (my call).

### 10. Removing `supervision.note`

In PR 9.2:
- **Code:**
  - `note` leaves `src/sim/supervision.ts` and `Actions` (`src/data/source.ts`);
  - the `Note` kind leaves `SupervisionEvents` (`wire.ts`), `WIRE_KINDS` (`serialize/supervision.ts`), `ClusterEvent.kind` (`model.ts`) and the looks of `Feed.tsx`;
  - `act.note` leaves `src/sim/index.ts`;
  - the baseline's g013 `Note` event moves to the store.
- **Tests:**
  - `sim/supervision.test.ts` loses the note case. Its checks of the text (a tab, an unknown host) move to `maintStart`.
  - `sim/index.test.ts` checks the one-line rule on `store.addNote`.
  - `caps.test.ts` drives `ack` and `maintStart` instead of notes, and adds the store cap.
  - `normalize/supervision.test.ts` and `groupEvents.test.ts` use another kind in their fixtures. `normalize/audit.test.ts` uses `acknowledge` for its sample action.
  - The `Actions` stubs of `source.test.tsx` and `useRangeQuery.test.tsx` lose `note` and gain a `store` stub.
- **Docs:**
  - The README has no mention of a Supervision note to remove (checked).
  - The 2026-12-11 design spec gets an amendment line under 6.1: "No pack has a note call. Notes moved to BBUI's own store (2026-12-15 host page spec)."
- **The old page's "Add note"** writes to the store, and the old page shows the notes in a full-width Notes panel at its bottom (`NotesCard`). Its layout tests do not see that row.
- **Event ids.** The g013 event leaves the baseline, so the ids of the events after it move by one. No screen shows them, and the builder checks that no test pins one.

### 11. Roles

- **Viewer:** both routes show the page lock, as today.
- **Operator:** everything above, without Edit inventory: the Actions menu has no Inventory group.
- **Admin:** the same, plus the Inventory group with Edit inventory, disabled, "Coming next", as today (maintainer).
- A role change closes the open dialog, sends nothing, and ends a run after the step in flight. The page lock then replaces the page, as today. Store writes and pack actions check the role when they send, not when their handler was made.
- The README's roles table does not change.

### 12. Narrow screens

**390 px:**
- Header: the title and the pill wrap. The meta wraps. The claim line sits on its own line. Someone else's claim wraps onto two lines. The controls wrap on two lines: the time range, Pause and Probe now, then Power and Actions, each with its text, all visible and nothing clipped (amended 2026-12-15, the wrap the page has).
- Band: each row stacks the chip and the title, then the reason, then the action at full width.
- Tabs: the list scrolls sideways inside itself, the active tab kept in view (Cosmos `Tabs` does it).
- Overview: one column in DOM order, the left column then the right one. State is not moved up with CSS `order`: the reading order and the focus order would then differ from what the eye sees. On a phone, the pill and the band already say what matters.
- Metric tiles: two by two. Tables: the `DataTable` mobile layout.
- No tab has a horizontal scroll of the page.

**1280 to 1440 px**, sidebar open: the main column is about 1000 to 1150 px.
- Overview has its two columns from `xl` (1280 px): the left one about 650 to 760 px, the right one about 330 to 380 px. A right card is never narrower than 18rem.
- The header holds on one line at 1440 px. At 1280 px the controls may wrap under the title, never over it. (Amended 2026-12-19: the controls end the title's line; the meta is a line of its own under them, which holds on one line from 1920 px, and below that Open in alone may drop one line.)
- The metric tiles go four across from a card width of 36rem.
- Below `xl`, one column.

### 13. Keyboard and focus

- **Tab order:** time range, Pause, Probe now, Power, Actions, then the meta line under them: the claim button, the line's Demo badge (a tab stop of its own, as its tooltip needs), the four Open in buttons (amended 2026-12-19: the header has no breadcrumb, and its meta is a line of its own under the controls, read after them as it is drawn), the band's link or, while a run goes, its Stop button, at the end of the band's heading line (amended 2026-12-15, as section 4 places it), the band's actions in row order, the tab list (arrows between tabs, as Cosmos does), then the panel.
- **Menus:** Cosmos `Menu`. ArrowDown on the trigger opens on the first item, the arrows skip a disabled item, and Escape closes and gives the focus back to the trigger. Each description is linked to its item (`aria-describedby`, Cosmos #699).
- **Dialogs:** wave 1's `initialFocus` puts the focus on the field. `returnFocus` gives it back to the opener. A dialog opened from a menu item gives it back to the menu's trigger, wave 1's chain past an opener that is gone.
- **When the opener has gone,** because the action resolved its row or its step:
  - In the band, the focus goes to the action of the row that took its place, or to the one before when it was the last row. With no row left, it goes to the page's `h1`, as today's Acknowledge test wants.
  - In the card, the focus goes to the button of the next step, else to "Run the remaining steps", else to the card's heading.
  - With wave 1, BB UI computes that target and passes it as `returnFocus`. `restoreFocus` keeps its last resort, the page heading.
- **Links to a tab** move the focus to that tab's trigger. "5 steps to production" moves it to the card's heading (`tabIndex={-1}`).
- **The run's line in the band** is the live region, on every tab. A stop is read out once. When a run ends while its Stop button has the focus, the focus goes to the band's link, else to the band's heading; with no row, the band's heading is for a screen reader only, and the page's `h1` takes the focus, as when no row is left (amended 2026-12-15: a hidden heading shows no focus ring).
- **No new single-key shortcut.**

### 14. Empty, error and stale states

One pattern: Cosmos `EmptyState`, with a sentence that says why (open point 7 of 2026-12-14, in 8.2).

| Where | Empty | Error |
|---|---|---|
| Band | Hidden | none |
| Probes card | "Never probed": "The loop has not reached this host yet. Probe now runs its checks." | none |
| Metric tile | "No sample", or "No sample: the BMC does not answer" | `ErrorState` compact, "Could not read this series", as today |
| Jobs tab | "No job runs on c017.", plus "It is drained: no new job starts." or "Not a Slurm node: no job runs here." | none |
| Jobs card | One line of text: "No job: c017 is drained.", or "No job runs on c017." with the same reason | none |
| Latest logs | "No line from c017 in what Loki holds now." | none |
| Notes | One line of text: "No note yet. Notes are for the team: what you tried, what you wait for." | A refused write: the message under the field, nothing sent |
| Timeline | "Nothing happened on this host yet." | none |
| Logbook | "No entry yet": "Write down each part swapped, with its serial and its ticket." | A refused write: the message in the dialog |
| Back to production | (the card shows only out of production) | The run's stop message in the band's run line |
| Unknown host | Today's "No host named …" | none |

**Stale data, the three refresh periods rule:**
- The State rows show `StaleBadge` and "Unknown", never a last state.
- The band replaces that pack's rows by one "no fresh data" row.
- `productionOf` gives "unknown" when it cannot tell.
- A step whose pack is stale is "unknown", and Run is disabled.
- The "Freeze Operation data" switch of the Director shows it all on Operation.

### 15. Times

- **Relative and absolute.** A one-off event reads in relative time, "failed 15 min ago", with `RelativeTime` and the snapshot's `now`, and no tooltip: a tooltip would add a tab stop to every row. A lasting state reads in absolute time: "since 09:12 UTC", "on it since 09:10 UTC", "down since…". The Events tab and the Logbook give every time in full.
- **Zone.** Absolute times follow the Times preference (Local or UTC) and end with "UTC" when UTC is chosen (open point 2 of 2026-12-14, in 8.1). The page writes them with `formatWhen(t, now, timeZone)`, new in `src/app/time.ts`: "09:12" on the same day in that zone, "14 Dec 09:12" otherwise, then " UTC" for UTC. If 8.1 adds an equivalent first, the page uses it instead.
- **Logs.** The Latest logs card follows the Logs page's rule from 8.1.

## Cosmos

The page uses 0.12 where it has what is needed, and these pieces of the wave 1 release (spec `docs/specs/bbui-ports-wave-1.md` in the Cosmos repository):

| Wave 1 area | Prop or component | Where |
|---|---|---|
| 1 Overlays | `Modal` `initialFocus` and `returnFocus`; the focus chain past an opener that is gone; `Modal.Alert` described by its message | Every dialog of the page, the dialogs opened from a menu item |
| 4 Menu trigger | `Menu.Trigger` `variant`, `icon`, `chevron` | Power ▾ and Actions ▾ |
| 4 Menu (PR #699) | `Menu.Item` `description`: a second line, linked by `aria-describedby`. Its exact type is to read once #699 merges | Every item of Power and Actions |
| 6 Tables | `DataTable` `card={false}` | Jobs, the Actions table, Drift, Logbook |
| 7 Monitoring | `HealthCheckList` `card={false}` and its two-line rows | Probes tab |
| 8 TooltipHelp | `icon="info"` | `HistoryNote` on the metric tiles |
| 10 StaleBadge | `StaleBadge` with `since`, `staleAfter`, `now` | State rows |
| 11 TimeRangeSelect | `TimeRangeSelect` with the pause | Header (8.4 brings it) |

From 0.12, unchanged: `Tabs` (`badge`, the list that scrolls), `Menu.Group` with its `label`, `Menu.Item` `badge` and `disabled`, `HealthDot`, `Tooltip`, `StackedList`, `Timeline`, `ProgressBar`, `Avatar`, `DescriptionList`, `EmptyState`, `ErrorState`, `Spinner`, `Input`, `Textarea`, `Sparkline`, `LogViewer`.

The Back to production steps and the band were to be `StackedList` items. `StackedList` cannot carry a step's state and button, nor the band's chip column, as the mockup draws them: both draw their own lists, and `docs/cosmos-ports.md` holds the gaps (amended 2026-12-16).

**If the release is late:**
- PRs 9.1 and 9.2 need nothing new, so they go first, on 0.12.
- PRs 9.3 to 9.5 wait for the release (maintainer). Nothing in BB UI imitates a prop that is coming: it would be code to delete a week later.

## Tests

**Vitest, new:**

| File | What it pins |
|---|---|
| `src/data/actionNames.test.ts` | Every row of the names table; an unknown action shown as written |
| `src/pages/host/production.test.ts` | `productionOf` on each fixture below. The facts and suggestions above the steps. Each step's done, blocked and unknown states and their reasons. Step 2 unticked by a newer record. The count. `nextRunMove`: sends in order; after a `'state'` step, waits for the state, even when the job has succeeded; after a `'job'` step, goes on as soon as the job succeeds; stops on a failed job, on a refusal, on three refresh periods with no change (`'state'` steps only), on a job running for two minutes; ends done; Stop after the step in flight. The take-out steps: Start maintenance sent on the drain job's success, before Slurm shows the drain |
| `src/pages/host/attention.test.ts` | The rows, their order, who and when (with and without brackets, with and without a time), the alert limit and the "more" row, a stale pack replacing its rows, N |
| `src/data/normalize/bbui.test.ts` | Wire to model, sorting, a bad entry dropped |
| `src/sim/bbui.test.ts` | Each write and its refusals; the same ids and times for the same world; the cap; a new world from the seed has only the seeds |
| `src/pages/Host.test.tsx` (new, for the new page) | Header controls and tooltips; Actions groups, dots, count and name per state; disabled items and their descriptions; no Slurm group on a non-Slurm node; the Inventory group for the admin only; the band opens the same dialogs; a run survives a tab switch, with its progress and Stop in the band on another tab; a run ends on Stop, on another host and on a downgrade, after the step in flight; `?tab=` both ways; links to a tab move the focus; a downgrade with a dialog open sends nothing (moved from the old test); the pause lifts on another host (moved) |
| `NotesCard.test.tsx`, `BackToProduction.test.tsx`, `Logbook.test.tsx`, `ClaimLine.test.tsx` | Each card's states, its empty state and its refusal. `BackToProduction`: Run disabled with its reason until step 1 has a record; the record's author and time on step 1 and in the run's dialog |

Fixtures for `production` and `attention`:
- c017 as seeded: latched `dmesg`, drained by on_fail;
- the mockup's c017: latched, drained by mlefevre, in maintenance;
- c098: a drain only;
- g013: maintenance and drain;
- c211 and c212: maintenance, drain, c212 off;
- io01 in maintenance, not a Slurm node;
- a healthy c001;
- stale Slurm;
- never probed.

**Vitest, changed:** `Palette.test.tsx` ("Probe now"), `ActionsTable.test.tsx` and `feed.test.ts` (names), the old page's tests (names in 9.1, moved in 9.3), and the tests of section 10.

**End to end, new** (`tests/e2e/host-page.spec.ts`). Each waits on the page, never on a sleep:
1. c211 back to production. Write a note, run the remaining steps with the prefilled reason, then open the Logs tab: the band shows the run's progress there. Wait for "In production". Resume waits for Slurm to show the node back, which can take one refresh (30 s), so the test gets a 60 s timeout, as the scenario test has. From PR 9.5 the seeded logbook entry ticks step 1, and the test still writes its note.
2. c017: Run is disabled until a note is written, then step 1 shows "by jdoe". The run then stops at step 2 and names Kernel errors (`dmesg`).
3. c001: "Take out of production…". The run does not wait for Slurm: its end toast, the In maintenance fact and the pill "Out of production" come within the default timeout. The Drained fact and "2 to handle" come with the next Slurm read: that one assertion waits up to 40 s, in a test of 60 s.
4. Notes: add one on c017. It shows with "jdoe". After a reload it is gone. That test documents the reset decision.
5. Claim on c017: Take over mlefevre's claim (it asks first), then "I'm done", then "I'm on it" (PR 9.5).
6. `?tab=probes` survives a reload. "All 9" moves the focus to the Probes tab.
7. 390 px: every tab with no horizontal scroll, and the three header buttons visible.
8. 1280 and 1440 px: two columns, no card over another, nothing clipped, right cards at least 18rem.
9. The band: Acknowledge error on c017 moves the focus to the next row's action. On a host with one row, to the `h1`.
10. Stop from the band: start the run on c211, open the Events tab, press Stop in the band. The run ends after the step in flight, and the band says "Stopped by you after Probe now."

**End to end, today's flows on the host page:**

| Test | File | What happens |
|---|---|---|
| `/hosts/c017` renders its h1 with no console error | smoke | Keeps passing. 9.3 adds `/hosts_oldpage/c017` to the routes |
| viewer sees the lock on /hosts/c017, /slurm and /logs | roles | Keeps passing. 9.3 adds the old route |
| switching to viewer with the Drain dialog open closes it and sends nothing | roles | Rewritten in 9.3: Drain from the Actions menu; the job ids read on `?tab=events`, in the Actions table |
| the GPU scenario runs to the end and g042 is back to OK | scenario | Keeps passing: the Federated state group is in the State card of Overview. 9.4 adds: the Back to production card is gone and the pill reads "In production" |
| a reason dialog opens on its field and gives the focus back to its button | focus | Renamed in 9.1. Rewritten in 9.3: Actions, Add note…; the focus comes back to the Actions trigger |
| Acknowledge hands the focus to the page heading | focus | Renamed in 9.1 ("Acknowledge error"). Rewritten in 9.3 as new test 9 |
| an admin's Grafana link reaches the Open in Grafana toast | settings | Its locator changes in 9.3: the Grafana button of the "Open in" group |
| a scroll region is a tab stop only where it scrolls (the host part) | layout | Points to `/hosts_oldpage/c330` in 9.3 |
| host page at 1 920 px, the longest probe name keeps one line | layout | Points to the old route in 9.3, with the name 8.3 gives |
| host page rows end together, at 1 600 px | layout | Old route |
| on a host with several alerts the first row still ends with Inventory | layout | Old route |
| just below xl the host page flows | layout | Old route |
| 6 hours on Overview carries to a host page and shows the generated-history note | layout | Updated in 9.3: the range carries; the note and "6 h ago" are checked on the Metrics tab |

The old page's layout tests go when the old page goes.

## Files

**Create:**
- 9.1: `src/data/actionNames.ts`, `src/components/actionAsks.ts`.
- 9.2: `src/data/normalize/bbui.ts`, `src/sim/bbui.ts`, `src/sim/serialize/bbui.ts`, `src/components/useStoreWrite.ts`, `src/pages/host/NotesCard.tsx`.
- 9.3, in `src/pages/host/`:
  - the page: `HostPageHeader.tsx`, `ActionsMenu.tsx`, `HostActionDialogs.tsx`, `NeedsAttention.tsx`, `attention.ts`, `production.ts` (`productionOf` only), `tabs.ts`;
  - Overview: `OverviewTab.tsx`, `StateCard.tsx`, `IdentityCard.tsx`, `OpenIn.tsx`, `ShortTimeline.tsx`, `ProbesSummary.tsx`, `MetricTiles.tsx`, `JobsCard.tsx`, `LatestLogs.tsx`;
  - the other tabs: `JobsTab.tsx`, `HostLogs.tsx`, `EventsTab.tsx`, `InventoryTab.tsx`;
  - and `tests/e2e/host-page.spec.ts`.
- 9.4: `src/pages/host/BackToProduction.tsx`, `src/pages/host/useStepRun.ts` (called by the page in `src/pages/Host.tsx`, next to `HostActionDialogs`), `src/pages/host/RunLine.tsx` (the run's line and Stop in the band). `production.ts` gains the steps and the reducer.
- 9.5: `src/pages/host/Logbook.tsx`, `LogbookDialog.tsx`, `ClaimLine.tsx`.
- Each with its tests.

**Move** (9.3, `git mv`):
- `src/pages/Host.tsx` and `Host.test.tsx` go to `src/pages/host-old/HostOldPage.tsx` and `HostOldPage.test.tsx`.
- `src/pages/host/` `HostActions.tsx`, `HostActions.test.tsx`, `HostActions.focus.test.tsx`, `HostHeader.tsx`, `HostStates.tsx`, `HostAlerts.tsx` and `HostTabs.tsx` go to `src/pages/host-old/`.
- `Metrics`, `Probes`, `Drift`, `Inventory`, `HostEvents`, `HostJobs`, `NotesCard` and `logHeight` stay in `src/pages/host/`.

**Change:**
- Data: `src/data/wire.ts`, `model.ts`, `source.ts`, `validate.ts` (the logbook limits), `feed.ts`, `normalize/index.ts`.
- Simulator: `src/sim/world.ts` (`bbui`, `caps.store`), `baseline.ts`, `index.ts`, `supervision.ts`, `serialize/supervision.ts`, `director.ts` and `scenarios.ts` (the logbook entry, 9.5).
- App: `src/app/routes.tsx`, `src/app/links.ts` (`prometheusUrl`), `src/app/time.ts` (`formatWhen`), `src/app/Palette.tsx`.
- Components: `src/components/PowerMenu.tsx` (descriptions, disabled states, trigger), `Feed.tsx`, `ActionsTable.tsx`, `ReasonDialog.tsx` (a prefilled value for the run).
- Host page: `src/pages/host/HostJobs.tsx` (names).
- Docs: `README.md` (next section), `docs/superpowers/specs/2026-12-11-bluebanquise-ui-poc-design.md` (the amendment).

## The README

- 9.2:
  - Known limitations: "Notes live in the simulated BBUI store, which resets with the cluster."
  - Phase 2: "BBUI's own store (notes, claims, logbook), served by a small backend, SQLite by default; its wire format is in `src/data/wire.ts`."
- 9.3: the Host page line under Screens. The roles table stays as it is: Edit inventory is still the admin's alone.
- 9.4: Back to production and Take out of production, under the Host page.
- 9.5: the logbook and "I'm on it". The Known limitations line names claims and logbook too.
- "The BlueBanquise rules the UI keeps" does not change.

## Delivery

Five pull requests, each with a working app at its end. 9.1 and 9.2 land before or after the Cosmos release. 9.3 to 9.5 come after it, after 8.3, and after 8.4.

| PR | Title | Content | Needs |
|---|---|---|---|
| 9.1 | `refactor: name each action the same way everywhere` | The two name modules; the current page, the palette, the toasts, Recent actions and the bell use them | nothing |
| 9.2 | `feat(store): keep host notes in a simulated BBUI store` | The store with notes (wire, normalize, model, source, simulator, cap, seed); `supervision.note` and the `Note` kind removed; a Notes panel on the current page | nothing |
| 9.3 | `feat(host): the new host page` | Old page moved to its route; header, Actions and Power menus, band, tabs, Overview without Back to production, the other tabs; e2e moves | Cosmos wave 1 (it waits for the release), 8.3, 8.4 |
| 9.4 | `feat(host): walk a node back to production` | The steps, the facts, the run owned by the page, its line and Stop in the band, Take out of production, the band's link | 9.3 |
| 9.5 | `feat(store): a logbook and "I'm on it"` | Claims and logbook in the store, the claim line, the Logbook card and dialog, step 1's second button, the seeds, the GPU scenario's entry | 9.4 |

## Left to the builder

- The grid and container classes of the Overview, checked against the mockup at 1280, 1440 and 390 px.
- The icons of the chips and the steps, within "status is never color alone".
- The copy not fixed above, in the UI's tone. The copy of the dialogs and the descriptions is fixed.
- How `useStepRun` keeps its state across renders, within the pure reducer.
- How the band's own rows lay out the chip, the reason and the button (amended 2026-12-16: not `StackedList` slots, see section 4).

## My calls

1. "Take out of production" lives in the Actions menu, on request, not as a standing card.
2. The simulated store resets on reload and on Reset cluster.
3. The store reaches the page through `HostDetail`, not the snapshot.
4. The steps are target states. Drain and maintenance are facts above them, not counted ("0 of 5", not "2 of 7").
5. Acknowledge error, End maintenance and Resume are blocked in the card until the steps before them are done. The menu and the band never block.
6. Step 2 needs a pass newer than the record of step 1.
7. Run asks one reason for both Supervision steps, and stops on a job failure, a refusal, three refresh periods with no change, or two minutes of a running job.
8. Steps 3 to 5 are separate rows, not the mockup's one grouped row: each ticks itself.
9. The production pill replaces the header's federated state, which moves to the State card.
10. Firing alerts and BMC errors are rows of the band, but N does not count them.
11. A stale pack's rows give way to one "no fresh data" row.
12. Notes have at most 1000 characters, on one line or several since #347, append only.
13. The claim never expires, and only its holder releases it. Anyone can take it over, after a confirmation.
14. Notes, claims and the logbook carry a "Demo" badge.
15. Jobs lists running Slurm jobs only.
16. "Add note…" in the Actions menu opens a dialog. The Notes card has its own field.
17. The palette only renames "Probe" to "Probe now".
18. The action names move from 8.2 to 9.1, the PR that sets one name per action.
19. The GPU scenario writes a logbook entry, and the seeds add a claim on c017 and a logbook entry on c211.
20. "Open in Prometheus" targets `/query`, Prometheus 3's expression browser.
21. A run survives a tab switch. The page owns `useStepRun`, next to `HostActionDialogs`. While a run goes, the band shows its progress and a Stop button on every tab, for Back to production and for Take out of production. A run ends when the user leaves the page, opens another host, loses the role, or presses Stop.
22. Take out of production sends Start maintenance as soon as the drain job succeeds, as the two steps do not depend on each other. Back to production still waits for the real state, since its later steps depend on the probes passing.

## The maintainer's answers (2026-12-15)

Each is written where it applies:

1. Edit inventory is shown to the admin only, as today (sections 3 and 11).
2. A written record is required before "Run the remaining steps". The record keeps its author and its time, and every place that shows it shows them (section 7).
3. PR 9.3 waits for Cosmos wave 1 ("Before the code", "Cosmos", "Delivery").
4. The action names move from 8.2 to 9.1. That one stays my call (section 2, my call 18).
