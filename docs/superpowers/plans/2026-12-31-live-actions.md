# The actions on a live site. Implementation plan

**Goal:** On a live site, an operator probes, acknowledges, drains, resumes, puts in maintenance and powers the hosts from BBUI, and sees what became of each one.

**Architecture:** The browser sends each action to the pack itself, through the site's Apache, with the login of the person. `src/live/` gains the one place that writes to a pack, follows its job to the end, and finds out what happened when an answer is lost. `DataSource.act` answers later, in the demo too. The journal of BBUI's store says which nodes an action reached, so that a tab closed in the middle leaves a true entry.

**Tech Stack:** TypeScript, React, Node 26, SQLite and PostgreSQL, Vitest, Playwright, the lab. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-22-real-sources-design.md`, section 11, corrected by the pull request that brings this plan. Issue #264.

The code starts once this plan is approved and the milestone "UI complete" is done. A0 changes the demo alone: it may start as soon as the pace is approved.

## Eight pull requests

| PR | Title | Waits on | Useful alone because | Tasks |
|---|---|---|---|---|
| A0 | `feat(actions): power a whole cluster in minutes` | The word of the maintainer on the pace | The demo shows the new pace before anything real goes at it | P1, P2 |
| A1 | `fix(ui): say why a job failed, and how old the jobs are` | Nothing | Five faults that the demo or the reads of a live site have today | 1 to 4 |
| A2 | `feat(slurm): show the suspended jobs` | A1 | A live site leaves them out of its lists today | 5 |
| A3 | `refactor(ui): wait for the answer of an action` | A1 | Nothing changes on screen: `make test-screens` proves it | 6, 7 |
| A4 | `feat(store): say which nodes an action reached` | A3 | The demo's journal stops naming nodes that nothing was sent to | 8, 9 |
| A5 | `feat(live): take a host out of production and bring it back` | A1, A3, A4, the fixes of #447 | Probe, acknowledge, maintenance, drain, resume | 10 to 14 |
| A6 | `feat(live): change the power of the hosts` | A5 | Power and next boot | 15 to 17 |
| A7 | `ci(release): move latest at the final releases only` | A6 | The rule changes once BBUI acts. It ends #264 | 18 |

A0 goes first, on its own: A3 and A4 change `BatchRunner.tsx` after it. A1 is next: it shares `impact.ts` and `jobsOnHosts.ts` with A2, and the reason dialogs with A3. A2 and A3 can then run side by side. A4 shares no file with S5d of #134, which brings no migration. Power comes last, on its own: it is the action that kills jobs, and by then the path has been used.

#447 changes `src/live/index.ts` (when the first data shows, and what is built again at each answer). A5 starts from its result: an action has to end with a snapshot built from new data, not from a kept one.

## Decisions

Settled by the maintainer on 2026-12-31:

1. **The actions are on by default, and a site can keep them off** with `"actions": { "packs": false }` in `config.json`. This changes what a running site does by default. A site that touches nothing sees, after the upgrade, the buttons of the actions for its operators and its admins, and nothing new for its viewers. The packs already give these rights to the same people on their own pages, and they stay the ones that check. The other way round, off until a site asks, the same site sees no difference at all, and most would never know. Either way, the notes of that release start with it.
2. **A whole cluster is powered in minutes, and each site sets its pace.** "The pace of a power change" says why.
    - Power on and reset: 300 nodes a minute at most, 50 every 10 s, each batch spread over the racks, and never before the pack has ended the one before.
    - Power off: parts of 200 nodes, each once the one before has ended, or one request for a site that prefers it.
    - 50 nodes or fewer go at once.
    - Above 50 nodes, the dialog carries a warning that is seen, not a gray line: how many nodes, how long, what it asks of the power and of the boot servers, whether the tab must stay open, whether it can be stopped.
    - A button stops what is left.
3. **No mockup, but pictures before the merge.** Every screen exists in the demo. "What is new on screen" lists the ten small things that do not. A0, A4, A5 and A6 show theirs before they merge.

Mine, to check while reading:

4. **The browser calls the packs, not BBUI's server.** See "The path of an action".
5. **One call to a pack at a time, not four.** The spec said four. The browser has six connections to the site, and the packs' reads have two of them. An action takes one of the two, and the other stays with the reads: a hundred acknowledges on a slow pack hold back neither the alerts nor the pages of the other packs.
6. **BBUI never sends an action twice by itself.** An answer that is lost is looked for, and a person decides what comes next. When it is not found, the batches that were still to go stay unsent.
7. **The entry of an action says which nodes it reached,** which it did not, and which nobody can tell. A group is marked "no clear answer" before it leaves, and each mark says all that is known of the entry, so one that is lost is repaired by the next. A tab that dies leaves nodes in doubt. It leaves a false "not sent" only when the mark before a group is lost and the tab dies before the next one: two accidents at once, which I accept. This replaces the second entry "Power reset not sent". One rule then covers a closed tab, a role that changed, a batch refused and an answer lost.
8. **A set of nodes too long for a pack is cut in two, and again,** as the worker does: 1000 characters at most in `hosts`.
9. **A node that a pack does not know is left out by the menu,** with why ("no BMC", "not supervised"), as a node that Slurm does not have is today. One unknown name makes Operation and Slurm refuse the whole call.
10. **A busy node refuses the whole call,** in the pack's words, as in the demo. The page does not send the others alone: the person chose a set.
11. **"Admin only on more than one node" stays a rule of BBUI's page,** for power, and nothing behind it holds it. The page applies it three times: the menus (`roleRefusal`), the sender at each batch (`useNodeAction`, `BatchRunner`), and from A6 `act.power` itself, with the number of nodes of the whole action and the level that `/me` has just given. BBUI's server is not on the path of an action, so it cannot check it, and the Operation pack lets an operator power any number of hosts, from its own page or with a script. The wiki says so: it is a guard against a slip, not a protection. Only the pack could make it one.
12. **A take-out whose tab closes between its two steps stops there:** the nodes are drained and not in maintenance. The entry says it, and Now shows them. The worker does not finish it, as it would sign with `bbui` what a person asked.
13. **The trial of one probe (#122) has a gate of its own,** `can.testProbe`, true in the demo and `false` on a live site. Opening the actions does not open it.

## The pace of a power change

### What limits it

| Limit | What is known | What it asks for |
|---|---|---|
| The current that the servers of one rack draw as they start | It adds up on the PDU, and a breaker may trip. Starting them one after the other avoids it: [a patent on clusters](https://patents.google.com/patent/US9360908B2/en), [a maker of PDUs](https://www.vertiv.com/globalassets/products/critical-power/power-distribution/limit-inrush-current--manage-device-power-on-dependencies-on-gu2-switched-rpdus-.pdf). It is short: the [SSI guide for power supplies](https://www.snia.org/sites/default/files/SSIF/2018-05-31/SSI%20PSDG%202008%20Version%201.2.1.pdf) recommends 50 A at most, for a quarter of a cycle | Few nodes of one rack at the same instant. The total time does not matter |
| The network boot: DHCP, TFTP, the image, the file systems | It depends on the site. LANL booted Roadrunner in under 20 minutes, and [describes](https://zenodo.org/records/3552990/files/ws_hpcsysp109.pdf) a boot in groups where a single boot server would be overloaded | A number of nodes a minute that the site can change, for a power on and for a reset |
| The Operation pack | 16 nodes at a time in one job, the next as soon as one is done, and no delay by default. The jobs run side by side. It takes the nodes in the order of their names, so neighbours go together | One job at a time, and batches that BBUI spreads itself |
| A drop of the load, when thousands of nodes go off | Slurm limits it by default, to 60 nodes a minute. No figure found for a site | The warning says it. The default is fast: a power off may be urgent, when the cooling fails |

What the other tools do by default: Slurm wakes [300 nodes a minute](https://slurm.schedmd.com/power_save.html). NVIDIA Base Command Manager leaves [1 s between two devices](https://docs.nvidia.com/base-command-manager/product-manuals/10/admin/power.md) against power surges, and has a mode in batches, 20 s apart. xCAT has [no pause](https://xcat-docs.readthedocs.io/en/stable/guides/admin-guides/references/man5/site.5.html), and a setting for one, at power on alone.

The settings, with what a site that sets nothing has. 0 means one request, at the pace of the pack:

```json
"actions": { "power": { "onPerMinute": 300, "resetPerMinute": 300, "offPerPart": 200 } }
```

Not found: whether a server that starts from its BMC, with its supply already fed, draws the same peak as one that is plugged in; how long a call to a BMC takes. So 1 s and 2 s below are assumptions.

### The time to send

| Nodes | Before: 8 every 10 s | On, reset: 300 a minute | Off, if a BMC takes 1 s to 2 s |
|---|---|---|---|
| 20 | 20 s | at once | 2 to 4 s |
| 488 | 10 min | 1 min 30 | 30 s to 1 min |
| 5,400 | 1 h 52 | 18 min | 6 to 13 min |
| 10,000 | 3 h 28 | 33 min | 10 to 24 min |

These are the shortest times. BMCs that take more than about 2.5 s slow a power on down, since a batch waits for the end of the one before. For a power off, one request or parts of 200 come to the same, but for the 2 s at most that BBUI takes to see the end of each part.

The boot of the last node comes on top: HPE and the Met Office brought the one of a compute node [from 35.5 to 10.4 minutes](https://cug.org/proceedings/cug2025_proceedings/includes/files/pap113s2-file1.pdf).

**Why the default is safe.** One power change is one job of the pack at a time: 16 nodes at most are asked together, and the delay that the site has set in the pack holds, as from the pack's own page. So a batch goes 10 s after the one before **and** once its job has ended. That wait has an end, or a job that hangs would stop everything: 1.2 s a node, 60 s at least. A batch of 50 silent BMCs takes 40 s, so only a pack in trouble, or a delay over 1.2 s, goes past it. Past it, two jobs may run at once.

BBUI adds the spreading: 50 nodes from 75 racks are one a rack, where 8 neighbours were 8 in the same one. In a room of one or two racks, up to 16 nodes of one rack may start together, where BBUI kept to 8. If that is too many, the answer is the delay of the pack (`bluebanquise_operation_power_delay`): it also holds for the page of the pack.

**The parts of a power off** follow the order of the names, with no spreading over the racks: a server that goes off draws no peak, and names that follow each other stay far below the 1000 characters of a request. The wait for the end of a part has the same bound: 4 minutes for 200 nodes. One silent BMC holds one of the 16 places for 10 s, and 200 of them take about 2 minutes: neither stops a power off while the cooling is down.

**A reset goes at the pace of a power on** because its nodes boot from the network together too, not because of the current.

### The clock, not the timer

A browser slows down the timers of a hidden tab. Chrome runs them [once a minute](https://developer.chrome.com/blog/timer-throttling-in-chrome-88) after 5 minutes. A timer in a Web Worker is no way out: Chrome [announced](https://groups.google.com/a/chromium.org/d/topic/blink-dev/8xpEA-iNHwg) that it would slow those too, and Firefox [has the code for it](https://bugzilla.mozilla.org/show_bug.cgi?id=1818463). So a timer only wakes the page, and the clock says what is due:

- the batches due since the last wake go together, in one request: one minute of the pace at most, and no more than the 1000 characters of a request can name. What does not fit moves the schedule. The pack still takes 16 at a time. The spreading over the racks is for the batches that go on time: the pack sorts the names of a request, and in one of 300 nodes neighbours come together again;
- what a slow job takes moves the schedule, what a slow timer takes does not: the time of a job is the one that the pack gives;
- the tab that comes back into view wakes the page at once;
- **more than 5 minutes late, nothing goes by itself.** A laptop closed in the evening in the middle of a reset must not restart, in the morning, nodes that have run jobs all night. The toast says `338 nodes were not sent.`, with "Send them" and "Leave them".

At one wake a minute, 488 nodes on or reset lose nothing, 5,400 take 18 to 36 minutes and 10,000 a bit more than an hour, as the names of 150 to 300 nodes fit in a request. A power off in parts slows down to one part a minute: 50 minutes for 10,000 nodes. A tab that the browser puts to sleep sends nothing: Edge does it [after 15 minutes](https://learn.microsoft.com/en-us/deployedge/microsoft-edge-policies/sleepingtabstimeout) by default. The journal says which nodes are left. The dialog says to keep the tab in view.

### Stopping, and following

- **Between two batches, or two parts,** the button "Stop the rest" sends nothing more. The pack finishes the job it has: it has no call to cancel one.
- **The progress** comes with each batch, since a job gives its results at its end. With one request, only the map shows it, at each read of the power.
- **An answer that is lost** leaves in doubt the nodes of one request: 50, or up to 300 after a late wake.

### For a very large site

Without a tab to keep open: `bluebanquise_operation_power_delay: 0.2` in the pack, and 0 for `onPerMinute` and `resetPerMinute` in BBUI. One request, 0.2 s at least between two starts, 300 nodes a minute, and the tab can be closed. Neighbours then start one after the other, and nothing stops the job.

### Ways left aside

- **On and reset in one request by default:** the fastest, but neighbours together with no delay, no button to stop, and a boot at the pace of the BMCs.
- **600 nodes a minute by default:** 5,400 nodes in 9 minutes, 10,000 in 17. It is one number to change, once a site knows that its boot servers follow.
- **A limit for each rack in BBUI:** the delay of the pack does it better, for every way to power a node.
- **The pace chosen in the dialog:** it is the affair of the site, not of the person who acts in a hurry.
- **The batches sent by BBUI's server:** see "What stays out".

## The path of an action

```
browser ── /webui/bbui/api/v1/me ────────► BBUI        1. is the login still good, and the same person?
browser ── POST /webui/slurm/api/drain ──► Slurm pack  2. JSON, with that login: 202 and a job
browser ── POST …/api/v1/journal ────────► BBUI        3. the entry, with the nodes it reached
browser ── GET /webui/slurm/api/jobs/<id> ► Slurm pack 4. every 2 s until the job ends
```

**Why not through BBUI's server.** The pack writes in its AUDIT line the account that calls it. Through the server, that would be `bbui` for everybody, or BBUI would have to keep the password of each person. The relay stays `GET` only, and the worker keeps its account for what no person asks.

| Risk | What stops it |
|---|---|
| Another site sends an action with the login the browser keeps (CSRF) | The packs refuse a write that is not `application/json` with a 415, and a page of another origin cannot send that type without their permission, which they never give. BBUI adds no route and no such permission |
| BBUI in a frame, and a click that is stolen | `frame-ancestors` and `X-Frame-Options: DENY`, there today |
| A viewer | The buttons are absent or disabled, and the pack answers 403 with its own AUDIT line. BBUI's gate is for comfort, the pack's is the one that counts |
| The login has expired or changed, in the middle of a batch | Before each call, `/me` must have accepted the login less than 5 s ago and since the click, for the same user. Else it is asked again. Refused, or another user: nothing goes, and the entry keeps the nodes left. One case is left: a pack that answers 401 itself opens the browser's window, and the browser sends the same call again with what is typed there. The pack's AUDIT line then has the true name, and BBUI's journal refuses an entry that the person of the click did not write |
| The browser's login window opens over an action | A pack that refused the login, to a read or to an action, is left alone for 10 minutes: an action on it says so at once and sends nothing. An action with no answer begins no such wait by itself; the read that then looks for its job does, as every read |
| A click that leaves late, behind reads that hang | The first call of an action that has not left 30 s after the click does not leave, nor any call 10 s after its turn came, `/me` included: "Slurm was not asked: nothing was sent." |
| A script under BBUI's origin | The policy of today, which allows no inline script. It weighs more from A5 on: no pull request of this plan loosens it |

## A job until its end

- **Followed every 2 s,** one request per pack: `api/jobs/<id>` for one job, `api/jobs` for several, and by its id a job that this list of 50 no longer has. Supervision has no list: its probes are asked by id, the oldest first, 8 at most in a round. The follow goes on in a hidden tab.
- **The tab is closed:** the pack goes on. What was not sent is not sent, so the browser asks before it leaves, and Log out asks too. After a reload, the jobs of Operation and Slurm are in the packs' lists, and the entry says which nodes were reached. A tab that dies between the pack's first answer and the entry, a fraction of a second, leaves the AUDIT line of the pack alone.
- **Log out during a call:** the call that is out, its mark and its entry end together, within the 5 s that Log out gives to the writes. No new call leaves for a pack after the click, not even for the hosts left in a group, and the last mark goes, between two batches too. Log out goes on after 5 s whatever is still out, and the page that follows says that something may not be saved, as today.
- **The role goes down to viewer during a call:** the pack has decided. The entry is refused, and the toast "Not written to the journal" says so. The job can no longer be read (403): it ends on screen with "Your account can no longer read this job.".
- **The pack goes silent:** the job stays "running" on screen, with "Slurm has not answered since 14:02.". The follow falls back to every 30 s, and never ends a job by itself.
- **A 404 on the job:** it ends with "The pack no longer has this job: look at the nodes.", as not confirmed.
- **The pack's worker restarted:** the pack ends the job `failed`, with a sentence and no result. That sentence goes to each node, as not confirmed (Task 1).
- **What is an answer:** a 4xx of the pack in JSON is a refusal, and a 202 with a job, or a 200 of Supervision, a yes. A 503 of Apache with no JSON means that the pack is down and got nothing: a refusal too. Anything else, a 500 or a 202 with no job included, is an answer lost, as are 20 s of silence, a cut, a 502 and a 504.
- **The answer to the call is lost:** BBUI looks once for a job of the same person, action and nodes, that was in no list before and that this tab does not know. Its start may look up to 5 minutes older than the call, as the worker allows (`CLOCKS_MS`): the packs write whole seconds, on a clock of their own. For Supervision, the host's own events tell: an acknowledge, a start or an end of maintenance by this person, with this reason, that this tab had not read before the call or, on a host it had not read, that is not older than the call by more than the same 5 minutes. The search has 10 s: the pack that lost an answer may be down. Found: it goes on as if nothing had happened. Not found: "Not confirmed", and an entry is written all the same with those nodes as `unclear`.
- **The pack is in trouble:** in a set that goes one host at a time, the second lost answer stops the rest, as in the worker. The hosts left are not sent, and the entry says so.
- **Two people at once:** the pack decides. The second one gets its 409, in its words ("Already in a running job, wait for its end: c003"). For Supervision, it is per host ("already in maintenance").
- **A node that is not confirmed has no Retry,** whatever the reason: the pack may have acted.
- **After a resume, the state of the node tells,** never its reason: Slurm may keep the reason until a job starts.

## The points left in #264

| # | Point | Settled how | PR, test |
|---|---|---|---|
| 1 | With no store, an action was journaled for nothing | Nothing left to do: a live site has the store since #388, so an action is journaled as in the demo. The spec is corrected | A5, Task 14, "the entry of a drain" |
| 2 | `failed` with `results: {}` loses the pack's message | Each host of the job gets that message as its result, not confirmed | A1, Task 1 |
| 3 | The reason of a drain may outlive the resume | `outReason`: a node back in production has no reason to be out. A run reads the state | A1, Task 2; A5, Task 12 |
| 4 | "Not written to the journal" for a lost answer | "Not confirmed" for that one | A3, Task 7 |
| 5 | An open "Back to production" keeps a reason whose text was removed | The dialog follows the record, unless the person edited the reason | A1, Task 4 |
| 6 | The first batch's entry names every node | The entry keeps the nodes not reached apart | A4, Tasks 8, 9 |
| 7 | The "not sent" entry of someone who became a viewer is refused | No second entry: the first one, written by an operator, says it already | A4, Tasks 8, 9 |
| 8 | Suspended jobs are not listed | Listed with the running ones, marked "Suspended", and counted, since they hold their nodes | A2, Task 5 |
| 9 | The dialogs count old jobs and do not say so | A line with the time of the read, past 2 minutes | A1, Task 3 |
| 10 | "No job runs" on a draining node, with old Slurm data | "No job listed", whatever the age | A1, Task 3 |
| 11 | "no running job" in the plan form, for a draining node | "no job listed" | A1, Task 3 |
| 12 | 5,400 nodes take almost two hours, tab open | 300 nodes a minute, so 18 minutes, and the settings `actions.power` | A0, Tasks P1, P2; A6, Task 16 |

## What opens with it

| What | Where | PR |
|---|---|---|
| `can.actions` | `src/live/index.ts`, from `actions.packs` | A5 |
| "Back in production today", its tile, the counts of the handover | `hasBack` (`src/pages/operations/params.ts`) follows `can.actions`: no code | A5 |
| Back to production, and Resume, for a node that a plan holds | The same dialogs: the packs take them whoever took the node out, `bbui` included. A lab test proves it | A5 |
| The menus, the palette, the buttons of Slurm and of a host | `allows` and `needOf`: no code but the split of power | A5, A6 |
| The sentences that say "not yet" | `README.md`, `wiki/install/live-site.md` (the introduction, the table, "What waits"), `wiki/use/{index,roles,demo}.md`, `wiki/scripts/index.md`, `wiki/develop/architecture.md` ("A relay that only reads") | A5, then A6 for power |
| The rule of `latest` | `release.yml`, `wiki/develop/tests.md` ("Releases"), `CLAUDE.md` | A7 |

The keys `s` and `Shift+S` of Alerts and every silence stay as they are: #265.

## What is new on screen

None of it is in today's demo. All but 5 and 8 will be there too, 9 and 10 first.

1. The Journal: "150 of 488 nodes reached", "50 not confirmed", in place of the entries "… not sent" (A4).
2. The dialogs and the plan form: "Jobs read at 14:02, 12 min ago." (A1).
3. The Slurm lists: a "Suspended" mark (A2).
4. The menus: "no BMC", "not supervised" under an item (A5, A6).
5. A row and a toast "Not confirmed", and the line of a pack that went silent (A5).
6. "Sending: 12 of 100 nodes", while a pack that takes one host at a time is asked, and a toast with the title and the nodes alone for an action that starts no job (A5).
7. Log out, while nodes are still to be sent: "150 of 488 nodes sent. Log out and leave the others?" (A5).
8. The power dialogs: a warning on a management server (A6).
9. The power dialogs, above 50 nodes: a warning, whose words are in Task P1 (A0).
10. A toast that stays while batches are left: "Power reset: 150 of 488 nodes sent", with "Stop the rest"; after a long sleep, "338 nodes were not sent.", with "Send them" and "Leave them" (A0).

## Read before writing

| Fact, and where I read it | Consequence |
|---|---|
| Operation and Slurm check that no running job holds a node under one lock, then answer 202 and a job, or 409 for the whole call (`start_job` of both) | No check of BBUI before the call: it would only be older |
| `hosts` takes 1000 characters at most. An unknown name is a 400 for the whole call | Decisions 8 and 9 |
| Supervision takes one host a call: 200 or 409 at once for acknowledge and maintenance, 202 and a job for a probe. It has no list of jobs | The live source keeps the entry of those actions itself |
| Job ids are UUIDs, and jobs are kept 7 days | An id is never used twice on a live site: #154 is left with the demo |
| Operation runs its jobs side by side, each with its own delay (`bluebanquise_operation_power_delay`, 0 by default, between two hosts that start; 16 at once) | A batch, a part, or the second half of a set cut in two goes when the job before has ended. BBUI cannot read this delay, so the time in the dialog does not count it |
| That delay is for on and reset, not for off | Off goes at the pack's pace |
| `start_job` keeps the set and not its order, and the API has no route to cancel a job | The batches are what spreads the racks, and what can be stopped |
| A job of Operation or Slurm gives its results when it ends, all at once | A long power-on shows no progress in its result. The map does, at each read of the power |
| The packs' levels: every write is `operator` | Decision 11 |
| The Director replays minutes in one call (`src/sim/scenarios.ts`) | The simulator keeps actions that answer at once, beside the `act` of the pages |
| `useStepRun` stops when its job is not in the snapshot | The source publishes the entry of an action before its promise settles |

## Global Constraints

- **The demo keeps its behavior,** but for A0 and the list above. `make test-e2e` passes, and A3 shows no pixel that differs.
- **A site that sets nothing** gains the buttons, with the pace of decision 2, and `actions.packs` takes them away. That setting does not stop the planned maintenances, which the worker runs with its own account.
- **`config.json` is no protection:** the wiki says that the packs' roles are. `actions` is in that file alone, with no `BBUI_*` variable, as `overview` and `maps`, and no edit in a browser changes it.
- **No password, no `Authorization` header is read, kept or logged by the page.** A redirect of a pack is an error.
- **The rules of the store are written once, in `src/store/`,** and pass `contract.ts` on the simulator, SQLite and PostgreSQL.
- **A merged migration is never edited:** A4 takes the next free number, 0006 today.
- **PromQL, LogQL, times and node sets** go through the modules that hold them. No action builds a node set by hand: `fold`.
- **One place gives the address of a pack** (`baseOf` in `src/live/act.ts`), so that several instances of a pack (#450) stay possible.
- **Containers only,** `make` targets bare. One test file: `./devctl run pnpm vitest run <file>`.
- A test that fails first for each behavior, `make check` before every commit, conventional commits in English, no trailer, never amended. The pull requests write "Refs #264"; only A7 closes it.

## Review Focus

1. **The answer to a power reset is lost, and the pack did it.** The page finds the job, and never resets twice. Test: Task 11, "a lost answer whose job is there".
2. **The tab closes, or the role changes, after batch 3 of 10.** The role changes: the entry names 150 nodes reached and 338 not. The tab closes: 100 reached, 50 in doubt and 338 not; and a later search of the journal on node 400 does not say that it was reset. Tests: Task 8, "reached"; Task 9, "a viewer after the first batch".
3. **Somebody else signs in, in the browser's window, between two batches.** Nothing goes under the new name. Test: Task 10, "another person".
4. **A laptop sleeps for a night in the middle of a reset.** At the wake, nothing goes until somebody says so. Test: Task P1, "a long sleep".
5. **A hundred acknowledges while Supervision is slow.** The alerts still come every 10 s, and one host refused does not stop the others. Tests: Task 10, "one at a time" and "one refused among others".
6. **Slurm keeps the reason after a resume.** The run back to production ends, and the node does not read as drained. Tests: Task 2; Task 12, "a reason that stays".

## Files

| Path | Task | Content |
|---|---|---|
| `src/components/actions/{guards.ts,useNodeAction.tsx,ActionDialog.tsx,BatchRunner.tsx,useBatches.ts,ResultView.tsx}`, `tests/e2e/operations.spec.ts`, `wiki/use/demo.md` | P1, P2 | The pace, and the button that stops |
| `src/data/normalize/jobs.ts`, `src/data/model.ts`, `src/components/actions/ResultView.tsx` | 1 | The message of a job with no result, and no Retry on it |
| `src/data/{production,hostNow}.ts`, `src/pages/slurm/NodesTable.tsx` | 2 | `outReason` |
| `src/data/jobsOnHosts.ts`, `src/components/actions/impact.ts`, `src/pages/operations/{planForm.ts,PlanDialog.tsx}` | 3 | The jobs, their age, "listed" |
| `src/components/ReasonDialog.tsx`, `src/pages/host/HostActionDialogs.tsx` | 4 | The reason that follows its record |
| `src/data/{model,jobsOnHosts}.ts`, `src/data/normalize/slurmrestd.ts`, `src/pages/slurm/{Jobs,Kpis}.tsx`, `src/pages/host/{JobsCard,JobsTab}.tsx` | 5 | Suspended jobs |
| `src/data/{source,runAction}.ts`, `src/sim/{index,director,scenarios}.ts` | 6 | `act` that answers later |
| `src/components/{useRunAction.tsx,actionAsks.ts}`, `src/components/actions/`, `src/pages/host/useStepRun.ts`, `src/pages/slurm/{useResume.ts,DrainForm.tsx}`, `src/pages/alerts/useAlertActions.ts` | 7 | The screens that wait |
| `server/db/migrations/NNNN_entry_reach.*.sql`, `server/db/repository.ts`, `src/store/{entries,checks,operations,board,reads,contract}.ts`, `server/{store/store,http/api}.ts`, `src/data/{wire,storeHttp}.ts`, `src/sim/store.ts` | 8 | Which nodes an entry reached |
| `src/data/runAction.ts`, `src/components/actions/BatchRunner.tsx`, `src/pages/host/useStepRun.ts`, `src/pages/operations/{EntryWords,JournalTab}.tsx`, `src/pages/host/JournalPage.tsx`, `src/data/actionNames.ts` | 9 | The same, on screen |
| `src/live/{http,packs,gate,writes}.ts`, `src/live/act.ts` (new), `src/app/startLive.ts` | 10 | One write to a pack |
| `src/live/follow.ts` (new) | 11 | A job to its end, a lost answer |
| `src/live/index.ts`, `src/config.ts`, `src/app/role.ts`, `src/components/actions/{guards.ts,menuItems.ts,NodeMenus.tsx}` | 12 | The opening |
| `src/app/{leaving.ts (new),Shell.tsx,startLive.ts}`, `src/components/actions/BatchRunner.tsx`, `src/pages/host/useStepRun.ts` | 13 | The tab, Log out |
| `lab/tests/actions.test.ts`, `lab/tests/browser/actions.spec.ts` (new), the wiki | 14, 17 | |

A test sits beside each file.

---

## A0: a whole cluster in minutes, in the demo

### Task P1: the pace

**Files:** `src/components/actions/{guards.ts,useNodeAction.tsx,ActionDialog.tsx,BatchRunner.tsx}`, `tests/e2e/operations.spec.ts`, `wiki/use/demo.md`, and the tests beside them.

**Interfaces:** Produces, in `guards.ts`, in place of `BATCH_SIZE`:

```ts
/** 0 in any of them: one request, at the pace of the Operation pack. */
export interface PowerPace {
  /** Nodes a minute, at most. */
  onPerMinute: number;
  resetPerMinute: number;
  /** Nodes in a part, which goes once the one before has ended. */
  offPerPart: number;
}
export const POWER_PACE: PowerPace = { onPerMinute: 300, resetPerMinute: 300, offPerPart: 200 };
/** Above it, the dialog of a power change carries the warning. */
export const LARGE_POWER_CHANGE = 50;
export const BATCH_GAP_MS = 10_000; // as today
export const CATCH_UP_MS = 60_000;
export const ASK_AFTER_MS = 300_000;
/** How long a batch waits for the end of the job before it. */
export function jobWaitMs(nodes: number): number; // 1_200 a node, 60_000 at least
/** The calls of an action. `racks`: the rack of each host, in the order of the inventory. */
export function batchesOf(key: NodeActionKey, hosts: string[], racks: ReadonlyMap<string, string>): string[][];
/** The warning of a power change on more than `LARGE_POWER_CHANGE` nodes, a sentence a line; else null. */
export function powerWarning(key: NodeActionKey, batches: string[][]): string[] | null;
/** How many batches are due, `late` ms after the next one was. 0: ask first. The runner sends those whose names fit in one request. */
export function dueNow(late: number): number;
```

A batch has `perMinute * BATCH_GAP_MS / 60_000` nodes, rounded down, 1 at least. The next one is due `max(BATCH_GAP_MS, the time of the job)` after it, `jobWaitMs` at most. Parts have no gap, are never put together, and follow the order of the names. To spread the batches, host `i` of the `n` hosts that a rack has in the set gets the place `(i + 0.5) / n`. The hosts are sorted by place, then as in the inventory, and cut in batches. A big rack and a small one so end together. The hosts with no rack, or that the inventory does not know, count together as one rack: they are spread too.

- [ ] **Step 1: Write the failing tests:**
  - 488 nodes on or reset: 10 batches, of 50 but for the last; off: 3 parts, and 200 nodes: one. 50 nodes: one, 51: two. Every host is in one batch, once. Any other action: one call, as given;
  - 5,400 nodes in 75 racks of 72: no batch has two nodes of one rack. 40 nodes in one rack and 80 in another: 50 nodes take 16 or 17 of the first. 10 hosts with no rack among 100: 5 in each batch. A host that is not in the inventory goes too;
  - `powerWarning`, in the banner that the batches have today, `danger` for off and reset and `warning` for on, read with the dialog and before the reason. Null for 50 nodes. The words, for 488 nodes:
    - reset: `488 nodes in 10 batches of 50, one every 10 s: about 2 minutes, more if the BMCs are slow.` `They draw power and boot from the network together: the racks and the boot servers must take it.` `Keep this tab open and in view until the last batch is sent.`; the same for on;
    - off: `488 nodes in 3 parts of 200, each once the one before has ended: the time shows after the first part.` `The load of the room drops as fast.` `Keep this tab open and in view until the last part is sent.`;
    - one request: `488 nodes in one request, at the pace of the Operation pack.`, then the second line above. The same for 51 to 200 nodes off, which are one part;
  - after the first part, the toast says what is left of the time, from the parts ended: `Power off: 200 of 5,400 nodes sent, about 9 minutes left`;
  - "one job at a time": a job of 25 s: the next batch goes when it ends, alone, and the ones after it move by 15 s. A job that never ends: the next batch goes after 60 s, the next part of 200 after 4 minutes;
  - "a hidden tab": the timers answer once a minute. After 5 minutes, as many nodes were sent as with the tab in view, one minute of the pace more or less. 10,000 nodes in 139 racks: a wake sends at least 3 batches and at most 1000 characters, and the question of "a long sleep" never comes. The batches that go together make one job, and each says that job in the result;
  - a request of several batches that is refused: they go one by one, each once the one before has ended, and only the ones refused again stay unsent. Nothing was done at a refusal, so nothing goes twice;
  - "a long sleep": 5 minutes and 1 second late: nothing goes, the toast asks. "Send them": one batch goes, and the next one 10 s later, through the role gate. "Leave them": as "Stop the rest". 4 minutes late: one minute of the pace goes;
  - a power off in a hidden tab: one part a wake, never two together, and the question does not come;
  - the tab comes back into view: what is due goes at once;
  - what holds today still does: the role read at each call, the refused batch, a new cluster that drops the rest, one entry with the number of batches.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/components/actions`. Expected: FAIL.
- [ ] **Step 3: Implement.** The clock is `Date.now()`: `performance.now()` may stand still while a laptop sleeps, and would then miss the night. A clock set back counts as no time gone. The end-to-end test on 17 nodes takes 51, in 2 batches.
- [ ] **Step 4: Run** the same, then `make test-e2e`. Expected: PASS. **Commit** `feat(actions): power a whole cluster in minutes`.

### Task P2: stop the rest

**Files:** `src/components/actions/{BatchRunner.tsx,useBatches.ts,ResultView.tsx,guards.ts}`, and their tests.

**Interfaces:** `Batches` gains `stop(id: string): void`.

- [ ] **Step 1: Write the failing tests:** while batches are left, a toast stays with `Power reset: 150 of 488 nodes sent` and "Stop the rest", whatever page is open, and the result has the same button; stopped after batch 3 of 10: nothing more goes, the 338 nodes left say `Not sent: stopped.`, and the journal has "Power reset not sent" on them, with "stopped" (from A4 on, the first entry says it); a stop during a call lets that call end; the toast goes with the last batch, and when a new cluster drops the rest; `powerWarning` ends with `You can stop what is left.` for batches and parts, and with `Nothing can stop it once it is sent.` for one request.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement. Step 4: Run.** Expected: PASS.
- [ ] **Step 5:** pictures of the dialog with its warning, for each action, of the toast and of the result, at 2560 and 390 px go to the maintainer. With them goes how decision 2 reads their words on the power off: parts of 200, a size that the site sets, 0 for one request. **Commit** `feat(actions): stop the batches that are left`.

---

## A1: what a job, a drain and a reason say

### Task 1: why a job failed

**Files:** `src/data/normalize/jobs.ts`, `src/data/model.ts`, `src/components/actions/ResultView.tsx`, and their tests.

**Interfaces:** a result of `ActionJob.results` gains `isUnclear?: true`: nobody knows whether the pack did it.

- [ ] **Step 1: Write the failing test**

```ts
it('gives each host the message of a job that failed with no result', () => {
  const [job] = fromPackJobs({ supervision: [], operation: [], slurm: [
    { ...DRAIN, hosts: 'c[1-2]', state: 'failed', ended: 20, results: {}, message: 'Worker restarted' },
  ] });
  expect(job!.results).toEqual({
    c1: { ok: false, detail: 'Worker restarted', isUnclear: true },
    c2: { ok: false, detail: 'Worker restarted', isUnclear: true },
  });
});
it('keeps the results of a job that has some, and none of one that runs', …)
// ResultView: an unclear row says "Not confirmed" and has no Retry; "Retry the N failed" leaves it out.
```

- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/data/normalize/jobs.test.ts`. Expected: FAIL, `{}`.
- [ ] **Step 3: Implement:** an ended job whose `results` is absent or empty takes its state and message for every host. A failed one of Operation or Slurm is `isUnclear`; a probe of Supervision, which harms nothing, is not. The notification and the result read them there.
- [ ] **Step 4: Run** the same. Expected: PASS. **Commit** `fix(data): keep why a job failed when it has no result`.

### Task 2: a reason that outlives the drain

**Files:** `src/data/production.ts`, `src/data/hostNow.ts`, `src/pages/slurm/NodesTable.tsx`, and their tests.

**Interfaces:** Produces `outReason(host: Pick<Host, 'slurm' | 'slurmReason'>): string` in `production.ts`: the reason while Slurm has the node drained or down, `''` in any other state.

- [ ] **Step 1: Write the failing tests:** `outReason({ slurm: 'idle', slurmReason: '[alice] DIMM' })` is `''`, and the reason for `drain` and `down`; `hostNow` of that idle node with no job is `no job`, not `DIMM`; the Nodes table shows "none" for it, under Reason and under For, and so does its line on a phone.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement** in those two readers. `slurmReason` stays in the model: the worker needs it for a node that reboots.
- [ ] **Step 4: Run.** Expected: PASS. **Commit** `fix(slurm): give no reason to a node back in production`.

### Task 3: the jobs, their age, and the draining nodes

**Files:** `src/data/jobsOnHosts.ts`, `src/components/actions/impact.ts`, `src/pages/operations/planForm.ts`, `src/pages/operations/PlanDialog.tsx`, and their tests.

**Interfaces:** Produces `jobsAge(reads: Pick<Snapshot['reads'], 'jobs'>, now: number, timeZone?: string): string | null` in `src/data/jobsOnHosts.ts`: null up to `JOBS_OLD_MS = 120_000`, then `Jobs read at 14:02, 12 min ago.`.

- [ ] **Step 1: Write the failing tests:**
  - `impactOf('powerOff', ['c001'], s)` with a draining node, no job on it and Slurm's data stale: `No job listed on this node.`; the same words in the first line of a drain;
  - jobs read 12 minutes ago: `powerOff`, `powerReset`, `drain` and `takeOut` gain the line of `jobsAge`, with `warning: true`; at 119 s, no line;
  - `nodesLine(1, 1, 0, [], true)` ends with `no job listed`, where the new last argument says that a node drains; the plan form shows the age under that line.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement:** `host.draining` alone, not `saysDraining`, which asks for fresh data. **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `fix(ui): say how old the jobs are, and no more than what is listed`.

### Task 4: a reason that follows its record

**Files:** `src/components/ReasonDialog.tsx`, `src/pages/host/HostActionDialogs.tsx`, and their tests.

- [ ] **Step 1: Write the failing tests:** the dialog of Back to production is open with "Fan replaced", from a note; the text of the note is removed: the field is empty and the hint is gone, so Confirm is disabled. The same after the person typed one character: the field keeps what they have. A newer note does not change an open dialog.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement:** `ReasonDialog` keeps `edited`, and shows `initialValue` until then; `HostActionDialogs` holds the record the dialog opened with, and drops its text once `removed` is set on it.
- [ ] **Step 4: Run.** Expected: PASS. **Commit** `fix(host): drop a proposed reason once its text is removed`.

---

## A2: the suspended jobs

### Task 5: listed, marked and counted

**Files:** `src/data/normalize/slurmrestd.ts`, `src/data/model.ts`, `src/data/jobsOnHosts.ts`, `src/components/actions/impact.ts`, `src/pages/slurm/{Jobs,Kpis}.tsx`, `src/pages/host/{JobsCard,JobsTab}.tsx`, `wiki/use/index.md`, and the tests, `server/relay/slurmrestd.test.ts` among them.

**Interfaces:** `SlurmJob` gains `suspended: boolean`. `jobListOf(['SUSPENDED'])` gives `'running'`: that list is the jobs that hold nodes.

- [ ] **Step 1: Write the failing tests:** the relay keeps a job in `SUSPENDED` with its fields; the normalizer puts it in `running` with `suspended: true`; `impactOf('powerOff', …)` says `Kills 2 running jobs of 2 users, 1 suspended.`; the Slurm page says `1 running, 1 suspended and 0 pending`, and nothing of suspended jobs when there is none; the row has a "Suspended" badge.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** The Overview does not change: its figures are Prometheus'.
- [ ] **Step 4: Run** the same, `make test-screens` (no pixel differs: the demo has none), then the suites. Expected: PASS. **Commit** `feat(slurm): show and count the suspended jobs`.

---

## A3: an answer that comes later

### Task 6: `act` in the data source

**Files:** `src/data/source.ts`, `src/data/runAction.ts`, `src/sim/{index,director,scenarios}.ts`, `src/data/fixtures/`, and the tests.

**Interfaces:** Produces

```ts
/** What became of the hosts of one call. One in neither list was refused. */
export interface Answered {
  took: string[];
  unclear: string[];
}
/** What the packs answered to an action. */
export interface Sent extends Answered {
  /** The id of its entry in `Snapshot.actions`, there before this settles. */
  id: string;
  /** The pack's job, null for an action that starts none, or several. */
  job: string | null;
  /** The groups still to be sent, in order: each goes when its `send` is called. Empty when all went. */
  later: { hosts: string[]; send(): Promise<Answered> }[];
}
// Actions: ack, maintStart, maintStop, probe, drain, resume, power give Promise<Sent>.
// silence gives Promise<string>, expireSilence Promise<void>.
// DataSource gains: runs an action and its entry as one, so that Log out waits for both.
asOne<T>(work: () => Promise<T>): Promise<T>;

/** What the journal will say of an action, read before it goes; null for one it does not keep. */
export function entryOf(env: Pick<RunActionEnv, 'outSince'>, request: ActionRequest): ActionRecord | null;
export function runAction(env: RunActionEnv, request: ActionRequest, user: string): Promise<RunResult>;
```

- `act` rejects only when nothing was done, with the pack's sentence. As soon as one host was taken, or may have been, it settles: `took` and `unclear` say which.
- `src/sim/` keeps `SimActions`, today's interface that answers at once. The Director's `run` takes `entryOf`, sends and records in the call, and `ActionRequest.send` is typed on both.

- [ ] **Step 1: Write the failing tests:** in `runAction.test.ts`, `act` that resolves later: no entry before it does, one after; `outSince` is read before the call; one that rejects writes nothing; the call and the entry are inside one `asOne`. `src/sim/scenarios.test.ts` and the snapshot of the Director pass unedited.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement. Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `refactor(data): let an action answer later`.

### Task 7: the screens that send

**Files:** those of the table, and their tests.

**Interfaces:** `useRunAction` gives `Promise<Sent | null>`. `RunResult.journal` is `Promise<{ entry: string | null } | { isUnconfirmed: boolean; message: string }>`: the id of the entry, null when none is kept, or why there is none.

- [ ] **Step 1: Write the failing tests:**
  - while the answer is awaited, Confirm shows its spinner and a second click sends nothing; a dialog closed meanwhile stays closed, and the toast says the result;
  - a direct button (Resume, Probe now) is busy until its answer;
  - a role lost while the answer is awaited changes nothing to what was sent;
  - the run of a host waits: `stop` asked during the call stops after that step; the page left during the call sends no next step;
  - an action whose `job` is null: the toast has the title and the nodes, and no "Job … started";
  - `warnNotJournaled` says `Not confirmed` for an `Unconfirmed`, `Not written to the journal` for a refusal.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement. Step 4: Run**, then `make test-e2e` and `make test-screens`. Expected: PASS, no pixel differs.
- [ ] **Step 5: Commit** `refactor(ui): wait for the answer of an action`.

---

## A4: the nodes an action reached

### Task 8: in the store

**Files:** those of the table.

**Interfaces:** Produces

```ts
// StoreEntry, for an action only, absent when empty:
pending?: string[];   // not reached: nothing was sent yet, or the pack refused
unclear?: string[];   // sent, or about to be, with no clear answer
/** The hosts an entry says were reached: all but those two. */
export function reached(entry: StoreEntry): string[];
/** Those it is the last update of: the ones reached, and for a take-out the pending ones too, which are drained. */
export function updated(entry: StoreEntry): string[];
// ActionRecord gains the same two, and `by`: the person of the click. The server refuses an entry
// whose `by` is not its login. StoreOperations gains:
/**
 * `POST /api/v1/journal/<id>/nodes`: the hosts still pending and those in doubt, all of them; the
 * others are reached, for good. `n` grows with each mark of the entry: one that comes after a later
 * one is ignored. `isLast`: no other will come. The author's own entry, within 24 h of it, whatever
 * their role now.
 */
markNodes(id: string, now: { n: number; pending: string[]; unclear: string[]; isLast: boolean }): Awaitable<void>;
```

Three columns on `entries`, null by default: `pending` and `unclear`, `TEXT`, a folded node set as `hosts` is, and `last_mark`, `INTEGER`, the `n` of the last mark taken. An entry written before has none of them, and reads as today.

- [ ] **Step 1: Write the failing tests,** in `contract.ts`, so three times:
  - an entry on 24 nodes with 16 pending; a mark with 8 `unclear` and 8 pending: 8 are reached; one with 8 pending alone: 16 are; the same mark again changes nothing; `unclear` goes back to `pending` for a batch refused; a node once reached stays reached; mark 2 that comes after mark 3 changes nothing: what mark 3 has in doubt does not go back to pending;
  - `markNodes` by the author who has become a viewer: accepted. 24 h after the entry: `invalid`. By another person, an admin included: `forbidden`. A host that is not in the entry: `invalid`. An unknown entry: `unknown`. An entry that is no action: `invalid`;
  - a node pending or unclear is not in `back`, and is in no return's title. It is not in `last_updates`, but for the pending ones of a take-out. One in doubt never is: it may be the drain that was lost. The journal still finds the entry by that node;
  - an entry with a `by` that is not the login: `forbidden`, "You are now signed in as alice: the entry was not written."; one with no `by`, from a script, is taken as today;
  - an entry whose nodes are all `unclear` is taken, and counts none as reached;
  - `markNodes` moves neither the time of the entry nor its place. The last one moves the revision, and any other when none of this entry has moved it for a minute: 200 batches must not make every open page read the board 200 times, and `records.ts` reads a host again only when the revision moves. After a tab that died, the other pages may so be behind by the marks of its last minute, until somebody writes.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/sim/store.test.ts server/http/store.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement:** the rule in `src/store/entries.ts`, the pair of migrations, the route, and an audit line `journal.nodes` for the last mark, with the id and the counts. The route is no `operator(…)` one, and does not go through `writeOn`, which refuses a viewer and asks the inventory: a mark must pass with the packs down. The comments of `operations.ts` and `roles.ts` that say what a viewer may write, and `wiki/use/roles.md`, change with it. Every reader that asks "was this done on that host" goes through `reached` or `updated`: `board.ts`, and the users of `isReturn` and `isStart`.
- [ ] **Step 4: Run** the same and `make test-pg`. Expected: PASS. **Commit** `feat(store): keep which nodes an action reached`.

### Task 9: on screen, and in the batches

**Files:** those of the table, `wiki/scripts/api.md`, `wiki/use/index.md`.

- [ ] **Step 1: Write the failing tests:**
  - `start` is given 24 nodes in 3 batches of 8. The first one writes one entry on 24 nodes with 16 pending. The mark before batch 2 has its 8 nodes `unclear` and 8 pending, the mark before batch 3 has 8 `unclear` and none pending, and a last one has neither: one mark a batch, and one to end;
  - a mark that is lost: the next one repairs it. The last one is lost: it is tried once more, then the toast says "The journal may say less than what was done.";
  - a page that dies while batch 2 is out: its 8 nodes are `unclear`, those of batch 3 pending;
  - "a viewer after the first batch": the toast "not sent" as today, no second entry, 16 nodes pending;
  - a batch refused goes back to pending, and the next ones go. A batch with no clear answer stays `unclear`, and the next ones do not go: the toast says so, and they can be sent again from the result. When that is the first batch, the entry has its 8 nodes `unclear` and the 16 others pending;
  - the first entry was refused: the batches go on, with no mark, and the toast has said it once. It was lost: BBUI looks in the journal for an entry of this person, this action and these nodes, written since the click on the clock of the server (`now` of the live source). It looks at once, and again before the last mark, since a slow store may write it late. Found: its id is taken and the marks go on. Not found: as refused;
  - an action with groups in `later`: `BatchRunner` sends them one after the other, through the role gate, with the same marks. A group that stops at its second lost answer leaves the next ones unsent;
  - Log out between batch 3 and batch 4: the last mark goes, and batch 3 is reached. "Stop the rest" does the same;
  - late batches that go in one request have one mark before it, with all their nodes `unclear`. Refused, they go back to pending, then have a mark each. No clear answer: all of them stay `unclear`;
  - "Power reset not sent", that P2 writes, goes away with the others;
  - a mark does not wait for the screens, as the other writes of the store do (`shown`): it would hold the batch back;
  - a take-out, from a list or from a host's page, writes its nodes as pending, marks them `unclear` as Start maintenance goes, and reached once it took them. One whose drain had no clear answer is `unclear` from the start, and its maintenance does not go;
  - the Journal says `8 of 24 nodes reached`, `8 not confirmed`, and for a take-out `maintenance not started on 2 of 12 nodes`; a host's Journal says `not sent to this node`, `not confirmed on this node`, or `maintenance not started on this node`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement,** and take out `recordNotSent` and `notSentName` with their tests.
- [ ] **Step 4: Run** the suites and `make docs-pictures`. Pictures of the Journal at 2560 and 390 px go to the maintainer. **Commit** `feat(operations): say which nodes an action reached`.

---

## A5: out of production, and back

### Task 10: one write to a pack

**Files:** `src/live/{http,packs,gate,writes}.ts`, `src/live/act.ts` (new), `src/app/startLive.ts`, and their tests.

**Interfaces:** Produces

```ts
// Http
/** Sends a write to a pack. Resolves with any clear answer, a refusal included. Rejects with
 *  `LoginRefused`, with a `ReadError` when nothing left, with `Unconfirmed` when nobody knows. */
write(name: string, url: string, init: { method: 'POST' | 'DELETE'; json: unknown; by: string }, limitMs: number):
  Promise<{ status: number; body: unknown }>;

// act.ts
export const PACK_WRITE_TIMEOUT_MS = 20_000;
export const START_LIMIT_MS = 10_000; // from its turn to its departure, `/me` included
export const CLICK_LIMIT_MS = 30_000; // from the click to the departure of the first call
// Both are read on the clock just before a call leaves: a timer of a hidden tab may ring a minute late.
export const HOSTS_MAX = 1000;
export const GROUP = 8;
export function createAct(deps: {
  http: Http; packs: Packs; writes: Writes; clock: Clock; basePath: string;
  now(): number; follow: Follow; publish(): void;
}): { act: Omit<Actions, 'silence' | 'expireSilence'>; jobs(): readonly ActionJob[] };

// Writes: an action, its mark and its entry. `end` waits for it, 5 s at most, and `run` still takes what
// it writes. Inside it, no promise stays open: what Log out cuts rejects.
asOne<T>(work: () => Promise<T>): Promise<T>;
```

`write` asks `/me` unless it has answered since the action began and less than 5 s ago (`LOGIN_FRESH_MS`), and goes only if the login is accepted and its user is `by`: the `login` that `createHttp` gets gains `get(): Me`, which the session has already. `packs(pack).write` has the same signature. The writes go one at a time, for all the packs, and the turn is given call by call, in the order they came: an action of one call passes between two hosts of a group. The one whose turn it is takes one of the two places of the packs, before the reads that wait; the other place is never a write's. It does not take the turn of its pack, which is for the reads. It refuses at once while the pack is left alone for a refused login, not after a mere silence.

`startLive.ts` gives `createPacks` the fetch that Log out cuts at once. A write to a pack, the `/me` before it and the search after a lost answer go through the ordinary one and the signal of `writes`, as the writes of the store do: else they would never answer once Log out is clicked. `end` itself resolves at 5 s, whatever is still open.

- [ ] **Step 1: Write the failing tests,** with the fake `fetch` and clock that the tests of `src/live/` use:
  - `drain(['c1', 'c2'], 'DIMM', 'jdoe')` sends `POST /webui/slurm/api/drain` with `{"hosts":"c[1-2]","reason":"DIMM"}`, `Content-Type: application/json`, `redirect: 'error'` and no `X-BlueBanquise-Job`; it settles with the job of the 202, and the entry is in the snapshot by then;
  - a 400, 403, 409 or 415 rejects with the pack's `error`; a 401 with "Slurm refused the login."; a 503 in HTML with "Slurm is not answering: nothing was sent."; after a 500, a 502, a 504, a 202 with no job, a 404 in HTML, a cut or 20 s, and with no job found, it settles with every host `unclear`, whose result is "Slurm gave no clear answer. The action may have gone through: look at the nodes before you try again.";
  - "another person": `/me` gives `alice` where `jdoe` acts: nothing is sent, "You are now signed in as alice: nothing was sent.";
  - a set of 1272 characters goes as two calls, one after the other, with one entry in `Snapshot.actions` that holds the results of both. The second is refused with a 409, or finds another login: `act` settles with the hosts of the first in `took`, and the others have that sentence as their result. Its answer is lost: they are `unclear`;
  - "one at a time": 100 acknowledges, each answered after 20 s: never more than one out; an Alertmanager read asked meanwhile goes at once, and so does a read of Slurm;
  - the timers answer once a minute, and the turn of a call comes 40 s after the click, or `/me` answers 15 s after its turn: the call does not leave, whatever the timers did not say;
  - two reads hang on the two places, or `/me` does: 10 s after its turn, "Slurm was not asked: nothing was sent.", and nothing leaves later. Behind a group of 8 acknowledges of 20 s each, a drain leaves after the one that is out; one whose turn has not come 30 s after the click says the same and never leaves;
  - Log out while host 3 of a group of 8 is out: hosts 4 to 8 do not leave, and the entry has them as pending;
  - a group of 8 with two lost answers stops there: the hosts left were not sent, and say so;
  - "one refused among others": 3 hosts, the second gets a 409: `took` has the two others, its result is the pack's sentence; a first group refused whole: `act` sends the next one by itself; all refused: it rejects with the first sentence;
  - `later` has one item per group of 8 hosts after the first, and nothing of it leaves before `send`;
  - Log out between the call and its 202: the entry is written, then the login is forgotten; an answer after 5 s: nothing more leaves, and `allSaved` is false. Log out during the `/me` before a call, during the search after a lost answer, and with an entry cut at 5 s: `end` resolves each time, at 5 s at the latest;
  - an action is once on screen: the entry of one job has the id of that job, and the jobs of a set cut in two leave the pack's list for their entry.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement. Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(live): send an action to a pack`. Nothing uses it before Task 12, in the same pull request.

### Task 11: to its end

**Files:** `src/live/follow.ts` (new) and its test.

**Interfaces:** Produces

```ts
export const FOLLOW_MS = 2_000;
export const FOLLOW_SILENT_MS = 30_000;
export type Follow = {
  /** Asks this job until it ends. `told` gets each answer, the last one being its end. */
  job(pack: PackId, id: string, told: (job: PackJob) => void): void;
  /** A call whose answer was lost: the job it started, or null. */
  find(pack: 'operation' | 'slurm', sent: { action: string; hosts: string[]; by: string; at: number }): Promise<string | null>;
  /** The same for one host of Supervision, by its events. */
  findEvent(sent: { action: 'ack' | 'maintStart' | 'maintStop'; host: string; by: string; reason: string; at: number }): Promise<boolean>;
};
/** How long a search may take. Past it, nothing was found. */
export const FIND_LIMIT_MS = 10_000;
```

- [ ] **Step 1: Write the failing tests:**
  - one job: asked at 2 s and 4 s, then never again once the job has ended; the summary, the lists and the watched hosts of that pack are then read at once, and the entry ends only with that snapshot or after 5 s;
  - 12 jobs of Operation: one request of `api/jobs` every 2 s, and `api/jobs/<id>` for one the list lacks; 20 probes: 8 requests at most in a round. The follow reads as the other reads of a pack do, one at a time and first in line, and no round starts while a read of that pack has waited since the one before: with 20 slow probes, the lists of Supervision are still read;
  - three failures: every 30 s, the job still `running`, and the result says "Slurm has not answered since 14:02."; an answer brings back the 2 s;
  - a 403 ends it, "Your account can no longer read this job."; a 404 in JSON ends it, "The pack no longer has this job: look at the nodes."; both with every host `isUnclear`; a 404 in HTML is a silence;
  - "a lost answer whose job is there": the list has a job of `jdoe`, `power reset`, on the same nodes, which neither the last list nor this tab knew: `act` settles with it, and one `POST` was sent in all. The same with a `started` cut to the second, so before the call, and with a clock of the pack 4 minutes late. A job of `alice`, on other nodes, known before the call, or 6 minutes older: `unclear`;
  - a lost answer of an acknowledge, of a start and of an end of maintenance: the event of `jdoe` with that reason is on the host, and this tab had not read it before: taken. The same on a host that no page had read, with an event 4 minutes older than the call; 6 minutes older: `unclear`. The pack does not answer the search: `unclear` after 10 s. The host is as wanted, by the hand of `alice`: `unclear`. Of a probe: `unclear`;
  - a job whose `by` is not the person of the click: its result says "Sent as alice.".
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement. Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(live): follow a job to its end`.

### Task 12: the opening

**Files:** `src/live/index.ts`, `src/config.ts`, `src/data/source.ts`, `src/app/role.ts`, `src/components/actions/{guards.ts,menuItems.ts,NodeMenus.tsx}`, `wiki/configure/`, and the tests.

**Interfaces:** `Config` gains `actions: { packs: boolean }`, true by default. `Can` gains `power`, false on a live site until A6, which takes it out again; `needOf('powerOn')` and the five others give `'power'`.

- [ ] **Step 1: Write the failing tests:**
  - a live source has `can.actions` true, and false with `"actions": { "packs": false }`; `"actions": { "packs": "no" }` keeps the default and the banner names the key; an admin's edits kept in the browser do not change it;
  - with it, an operator has Take out of production, Drain, Resume, the maintenances, Acknowledge, Probe now, Back to production, "Back in production today" and its tile; no Power menu at all, no silence, and no test of one probe through the pack (`can.testProbe`, which #122 brings, stays false); the trial of a Prometheus query stays as it is; a viewer has none; with it false, the pages of today;
  - on nodes that Supervision or Slurm does not list, the item leaves them out with "not supervised" or "not a Slurm node"; before the summary is read, it leaves none out, and the pack answers;
  - "a reason that stays": Slurm gives `idle` and still the reason after a resume: the run ends with "c001 is back in production";
  - an acknowledge sent here is once in "What happened", with Loki and without.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement,** and take out `READ_ONLY` from what the packs serve: `silence` and `expireSilence` keep it.
- [ ] **Step 4: Run.** Expected: PASS. **Commit** `feat(live): act on Supervision and Slurm`.

### Task 13: leaving with nodes still to send

**Files:** `src/app/leaving.ts` (new), `src/app/{Shell.tsx,startLive.ts}`, `src/components/actions/BatchRunner.tsx`, `src/pages/host/useStepRun.ts`, and the tests.

**Interfaces:** Produces `useUnsent(): Unsent | null`, where `Unsent` is `{ kind: 'nodes'; sent: number; of: number } | { kind: 'maintenance'; hosts: string[] }`. `BatchRunner` tells it of the groups still to go and of the take-outs that wait for their drain, `useStepRun` of the run of a host's page.

- [ ] **Step 1: Write the failing tests:** `beforeunload` is prevented only while nodes are left to send, never for a job that a pack has; Log out asks then "150 of 488 nodes sent. Log out and leave the others?", and "Log out" in that dialog sends no further node; a take-out between its two steps, from a list or from a host's page: "Maintenance has not started on 12 nodes. Log out and leave them drained?"; with nothing left, Log out is today's; the demo has no Log out, and its tab asks as well.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement. Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): ask before leaving nodes unsent`.

### Task 14: the lab, and the wiki

**Files:** `lab/tests/actions.test.ts`, `lab/tests/browser/actions.spec.ts` (new), the tests of `lab/tests/browser/` that say the buttons are absent, the pages of "What opens with it".

- [ ] **Step 1: Write the tests,** against the site behind Apache:
  - `jdoe` drains c010 in the browser: the AUDIT line of Slurm names `jdoe`, "the entry of a drain" is in the Journal, `alice` sees the node drained and gets the 409 while the job runs;
  - `akim` posts the same by hand: 403, and an AUDIT line `refused`; a form: 415;
  - take out, then Back to production, to its end; the node is in "Back in production today";
  - a node that a plan holds comes back from its page;
  - the site stops answering during a job: the line of the silence, then the end once it is back;
  - Apache with the site stopped answers 503, and nothing was done.
- [ ] **Step 2: Run** `make lab-test`. Expected: PASS. `make lab-packs` too: the same calls on the real packs. Then by hand, once, `make lab-packs-up`: a drain, a resume, a maintenance and a probe from BBUI. The notes go in the pull request.
- [ ] **Step 3: The wiki:** what works, `actions.packs`, what a closed tab does, that the packs' roles are the protection, a held node brought back from its page.
- [ ] **Step 4: Pictures** of 4 to 7 of "What is new on screen", at 2560 and 390 px, dark and light, to the maintainer. **Commit** `docs(live): describe the actions`.

---

## A6: the power

### Task 15: power and next boot

**Files:** `src/live/act.ts`, `src/data/source.ts`, `src/components/actions/{guards,menuItems,impact}.ts`, `src/app/role.ts`, and the tests.

**Interfaces:** `Actions.power(hosts, action, user, of = hosts.length)`: `of` is how many nodes the whole action has, for the admin rule.

- [ ] **Step 1: Write the failing tests:** `power(['c1'], 'reset', 'jdoe')` posts `{"hosts":"c1","action":"reset"}` to `api/power`, and `bootPxe` `{"hosts":"c1","device":"pxe"}` to `api/boot`; 124 nodes go as 3 calls 10 s apart, each with a fresh `/me`; a login refused before the third: 24 nodes pending, and nothing more; `power` on two nodes while `/me` says `operator`: nothing is sent, "Admin only on more than one node.", and the same for the last batch, of one node out of 101; a node Operation does not list is left out with "no BMC"; `impactOf` of a power off, a reset or a boot on a node of `fn_management` gains the warning `mg1 is a management server: the services of the cluster may run on it.`; `can.power` is gone. At a wake, the follow asks for the job first, and the next batch goes on its answer, not at the next wake. Then the batches in a hidden tab, by hand, in Chromium and Firefox ("Not checked").
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement. Step 4: Run.** Expected: PASS. **Commit** `feat(live): change the power of the hosts`.

### Task 16: the pace of the site

**Files:** `src/config.ts`, `src/components/actions/{guards.ts,ActionDialog.tsx,useNodeAction.tsx}`, `src/live/act.ts`, `wiki/configure/`, and the tests.

**Interfaces:** `Config['actions']` gains `power: PowerPace`, `POWER_PACE` by default. `batchesOf` and `powerWarning` take it as their last argument.

- [ ] **Step 1: Write the failing tests:** nothing set: the pace of A0, in the demo and live; `"onPerMinute": 48` gives 8 nodes every 10 s, the pace of before, and `100` gives 16; `"offPerPart": 100` gives 5 parts for 488 nodes; `0` in any of them gives one request, no batch in the entry, and the warning says `Nothing can stop it once it is sent.` and, on a live site, `You can close this tab.`; the typed count and the admin rule stay; a value that is not a whole number, 0 or from 6 to 6,000 for a pace, 0 or from 1 to 10,000 for a part, keeps the default of that action, and the banner names the key; one missing key keeps its own default and not the others'; a request of more than 1000 characters goes in two, the second once the job of the first has ended, and not at all when the first had no clear answer; the warning then says to keep the tab open.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement. Step 4: Run.** Expected: PASS.
- [ ] **Step 5: The wiki:** a page of `wiki/configure/` has the three settings, with their defaults, what 0 does, and the table of the times; `wiki/use/` shows the warning. Then how to choose a number, from what the boot servers take; when a PDU is the limit, the delay of the pack, which the batches respect up to 1.2 s; "For a very large site". Two power changes at once each have their own pace. If the pack's worker restarts, the job ends there: look at the power of the nodes, then ask again for those left.
- [ ] **Step 6: Commit** `feat(actions): let a site set the pace of the power changes`.

### Task 17: the lab, and the wiki

- [ ] **Step 1: Write the tests** in the files of Task 14: an admin resets 100 nodes, closes the tab after the first batch, and the Journal says `50 of 100 nodes reached`; an operator has no such item on two nodes, and the pack takes the same call by hand, which the wiki says; a reset whose answer is cut is found, and the site counts one job. **Step 2: Run** `make lab-test`, `make lab-packs`, and a power off and on by hand on the real pack. Expected: PASS.
- [ ] **Step 3:** the last sentences that say "not yet", but for the silences; pictures of 8 to the maintainer. **Commit** `docs(live): describe the power changes`.

---

## A7: the releases

### Task 18: `latest` at the final releases

**Files:** `.github/workflows/release.yml`, `wiki/develop/tests.md`, `CLAUDE.md`, `tests/docs/docs.mjs` if it reads the tag.

- [ ] **Step 1:** a tag with a hyphen (`v0.5.0-rc.1`) pushes its own tag alone; any other pushes `latest` too. The test of the tag is a line of shell in the step, on `$TAG`, with both cases tried by hand in the pull request.
- [ ] **Step 2:** the two pages say the new rule. In `CLAUDE.md`, these three sentences:

  > `release.yml` publishes `ghcr.io/sckyzo/bluebanquise-ui` on `v*` tags, with `latest` on every tag, pre-releases included. That is the maintainer's choice while the UI runs on the simulator. Once real sources replace it and the BlueBanquise developers have approved the plan, `latest` goes to final releases only.

  become:

  > `release.yml` publishes `ghcr.io/sckyzo/bluebanquise-ui` on `v*` tags. A final release moves `latest`; a pre-release, whose tag has a hyphen (`v0.5.0-rc.1`), does not.

  The condition on the BlueBanquise developers goes: the maintainer tied the rule to the actions on 2026-12-27.
- [ ] **Step 3: Commit** `ci(release): move latest at the final releases only`. The pull request closes #264.

---

## Before each pull request

1. Merge `origin/main`.
2. `make check`, `make test-e2e`, `make test-e2e-image`; `make lab-test` for A2 to A6; `make test-pg` for A4; `make lab-packs` for A5 and A6; `make test-screens` for A2 and A3; `make docs` when `wiki/` changes.
3. For A5 and A6, `make measure-speed PART=refresh` against `main`: an open page that follows nothing must cost what it did.
4. A review of the whole branch, then the review of `server/`, `src/store/`, `src/live/` and `lab/`. For A5, a security review of the path of an action.

## What stays out

| What | Where it goes |
|---|---|
| Creating and expiring silences, `can.silences`, the box "Until the maintenance ends" | #265 |
| The random order that `bluebanquise-power --random` has and the pack does not pass on, which spreads the nodes over the racks; reading the pack's delay | A proposal to BlueBanquise, which waits for the maintainer. Nothing here needs it |
| Several instances of a pack: which one has a node | #450 |
| The trial of one probe on a live site | #528, after this plan |
| Power batches sent by the server | Not planned. No tab to keep open, but the server would have to keep the password of the person, or the AUDIT line of the pack would say `bbui` in place of their name. A very large site has another way: one request, spread by the pack |
| A button "Send without c003" when a busy node refuses the whole call | An issue of its own, after this plan. Until then the person takes the node out of the dialog |
| Following a result by more than its id | #154, for the demo's Director |

## Not checked

- That Apache answers 503, and not 502, when a pack is stopped: Task 14 checks it on the lab's.
- That Chromium and Firefox keep the login window closed when `/me` was accepted a moment before. The reads of a live site rely on it already.
- The batches in a tab that stays hidden, in Chromium and Firefox, and what Edge does of a tab that sends some: P1 plays it with a false clock, and Task 15 looks at it by hand.
- The time of a real call to a BMC, and so of a power off: Task 17 measures it on the real pack, but on the BMCs of the lab, which are not real ones.
- A real Slurm, with the reason kept after a resume: read in its source, and played by a test.
