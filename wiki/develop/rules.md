---
icon: lucide/scale
---

# The BlueBanquise rules

BBUI follows the rules of the packs, and adds a few of its own. This page gives each one exactly, with the code and the test that hold it. Change a rule only against the README of its pack, and change its test with it.

Most of them are pure functions in `src/data/`, which the demo and a live site share. The simulator, in `src/sim/`, plays the packs' side.

## An error is latched

An error of Supervision stays until someone acknowledges it, even if the probe passes again. If the probe still fails after that, the next pass raises a new error.

**Code:** `src/sim/supervision.ts` in the demo, `errorsOf` in `src/data/normalize/index.ts` for what a pack answers.
**Tests:** `src/sim/supervision.test.ts`, `src/data/normalize/index.test.ts`.

## A host in maintenance is left alone

The loop does not probe it, and it gets no event and no action. "Probe now" still runs its probes, with no event and no action either.

**Code:** `src/sim/supervision.ts`.
**Test:** `src/sim/supervision.test.ts`, "maintenance".

## Not checked is neither passed nor failed

Today's packs do not have this state. The demo and the lab play it as [the lab's reference](https://github.com/SckyzO/bluebanquise-ui/blob/main/lab/reference/README.md) describes it.

BBUI reads the probes that the last pass could not check in `not_checked`, in Supervision's list of hosts. For one host, it reads the exit code of each probe: 3, with `error` false. Beside it, `last_checked` says what the probe found when it was last checked, and when. Such a probe raises no error, drains nothing, and does not clear a latched error. A host is unknown when its last pass could check none of its probes, unless it is in maintenance or an error is latched.

BBUI adds a rule. A probe not checked holds back a host that is out of production only in one of these cases:

1. The reason of Supervision's drain names it.
2. An error names it: the one still latched, one from the 7 days before the host was taken out, or one since.
3. It failed when it was last checked, however long ago. Supervision writes no event for a fault it finds in a maintenance, or on a host already in error: only the probe's last result says it.
4. BBUI cannot read which probes an error names. It cannot rule this one out, so the host waits.

A last check that passed does not release a host that one of these cases holds.

The host also waits while BBUI has not read its events. When nobody knows when the host was taken out, the 7 days count from now.

**Code:** `uncheckedErrors` in `src/data/production.ts`, which the host's page and the demo's planner share, `fromSupervisionHost` in `src/data/normalize/supervision.ts`, and `src/sim/supervision.ts`.
**Tests:** `src/data/production.test.ts`, "with a probe that was not checked", and `src/sim/supervision.test.ts`.

## A probe on a query compares strictly, one value for each host

"Add a probe" tries a query and says what the probe would do. It reads the answer as `check_prometheus` would:

- A value equal to the threshold passes, for `above` and for `below`.
- A host with no value, or with `NaN`, is "Not checked". It is not a failure.
- A host is named by the labels of the site, and by `instance` without its port. A series that names a BMC belongs to no host.
- Several values for one of the hosts, two labels to name them, or a range refuse the query.

**Code:** `src/data/trial.ts`, and `trialPastQuery` and `trialFailedQuery` in `src/data/promql.ts`.
**Tests:** `src/data/trial.test.ts`, and `lab/tests/trial.promtool.yml` on Prometheus itself, in `make lab-check`.

## A test of one probe leaves nothing

"Test a probe" and the trial of a script in "Add a probe" run one script once. Supervision then writes no event, runs no `on_fail`, and keeps the last pass, the errors and the state of the host as they were.

- What the test finds is what a pass would find at that moment, with the same arguments.
- Exit code 3 is "Not checked" for the scripts that ask for it, a failure for the others.
- A trial goes on 16 hosts at most. A host with no result is never counted as one that passes.
- When every host that was checked fails and others were not tried, the probe may stop them all. Above 16 hosts, the panel then asks for their number before it gives the lines, as when nothing was tried.
- The page asks `can.testProbe` of its `DataSource`, apart from `can.actions`: true in the demo, false on a live site.

**Code:** `startProbeTest` in `src/sim/probeTest.ts`, `packVerdict` in `src/data/packTrial.ts` for the words of the trial, and `readLines` in `src/components/probes/form.ts` for the number to type.
**Tests:** `src/sim/probeTest.test.ts`, `src/data/packTrial.test.ts`, `src/components/probes/PackTrial.test.tsx`, and `tests/e2e/test-probe.spec.ts`.

## The later group wins

A host adds up the checks of every inventory group it is in, and of `all`, in the order `bluebanquise_supervision_checks` writes them. For example, if `fn_compute` then `rack_g03` both set `ssh_check_fs_usage`, the host gets the value of `rack_g03`.

- For one probe or action name, the later group wins.
- `drift_check` and `ssh.username` come from the last group that sets them.

**Code:** `mergeChecks` in `src/sim/checks.ts`, and `src/data/probeTargets.ts` for "Add a probe".
**Tests:** `src/sim/checks.test.ts`, `src/data/probeTargets.test.ts`.

## Powered off is not an error

For Operation, a host that is off is OK. A BMC that does not answer is an error. A power state not read yet is unknown.

**Code:** `powerPackState` in `src/data/rules.ts`.
**Test:** `src/data/rules.test.ts`, "Operation state".

## Old data is unknown

Data older than 3 times the refresh period of its pack is unknown, never OK. With a refresh of 30 seconds, it is still good at 90 seconds and unknown after.

On a live site, a tab that was hidden or a machine that slept comes back with old data. The states then stay as they were until the pack answers, refuses, or fails twice in a row, and for 35 seconds on screen at most.

**Code:** `isStale` in `src/data/rules.ts`, `keptStates` in `src/live/index.ts`.
**Tests:** `src/data/rules.test.ts`, "stale data", and `src/live/index.test.ts`, "the states of the hosts, when the packs could not be asked".

## The federated state

The federated state is the first of these that a pack gives: maintenance, error, unknown, ok.

- A pack with nothing to say about a host does not count.
- A host that no pack knows is unknown.
- An error under a maintenance is flagged, a latched one too. The map draws it as a red dot, or as a small diamond outside the default style.
- A pack that does not answer is left out, and the map names it. Supervision is the exception: its hosts turn gray with the age of its data.

**Code:** `fedState` and `hasHiddenError` in `src/data/rules.ts`, `isLeftOut` in `src/data/packs.ts`.
**Tests:** `src/data/rules.test.ts`, "federated state", and `src/data/normalize/index.test.ts`, "a pack that does not answer".

## Drained is maintenance, down is error

Drained and draining nodes are in maintenance. Down nodes are in error, and so are resuming ones.

The Slurm tile of a host's page says "Draining" while jobs still run on the node, and "Drained" once the last one ends. The counts, the filters and the map say "Drained" for both.

**Code:** `slurmPackState` in `src/data/rules.ts`, `isDraining` in `src/data/normalize/summaries.ts`, `src/data/systemStates.ts`.
**Tests:** `src/data/rules.test.ts`, "Slurm state", `src/data/normalize/summaries.test.ts` and `src/data/systemStates.test.ts`.

## A drained node that stops answering stays Drained

It shows "not responding", with who drained it, why and when. The pack's state for it is error, so the federated state is error too, or a maintenance with the mark of an error.

Slurm 23.11 and later add ` : Not responding` to the reason, and write the time of the loss over the time of the drain. BBUI removes the text, and takes the time from the drain in the jobs of the Slurm pack. With no such job, as for a viewer or a drain sent by hand, it shows no time.

**Code:** `ownReason`, `whyOf` and `slurmChangesOf` in `src/data/normalize/slurmNodes.ts`, `isDrainSilent` in `src/data/normalize/summaries.ts`.
**Test:** `src/data/normalize/slurmNodes.test.ts`.

## A resumed node is Resuming

It shows "Waiting for its slurmd to answer" until its `slurmd` registers again, and Down if it has not after 5 minutes, the default of Slurm's `SlurmdTimeout`.

Slurm says `idle*` of this node, as of one whose `slurmd` is gone. The resume in the jobs of the Slurm pack tells them apart. A viewer on a live site does not read these jobs, and a resume sent by hand is not among them: both see Down in the meantime. The old drain reason is not shown.

**Code:** `isResuming` and `slurmNodeOf` in `src/data/normalize/slurmNodes.ts`.
**Test:** `src/data/normalize/slurmNodes.test.ts`, "a node that was just resumed".

## A drain reason names its author

- A person's is `[<user>] <reason>`, such as `[alice] DIMM swap`.
- Supervision's is `supervision: <checks>`. `[supervision] <checks>` is read the same way.

**Code:** `supervisionReason` in `src/data/slurmReason.ts`, `slurmReasonParts` in `src/data/production.ts`.
**Tests:** `src/data/slurmReason.test.ts`, `src/data/production.test.ts`, "slurmReasonParts".

## A plan brings back what it took out, and nothing else

A plan writes down which nodes it drained, and which it put in maintenance. A node that was already out is not among them: drained, in maintenance, or `down` for any other reason than that it does not answer. The pack does not say who wrote that reason.

A node that the plan drained and that is back in service before the start is a person's: the plan does nothing more on it.

At its end, a node is still the plan's when `bbui` holds it with the reason of the plan, such as `PDU swap (plan p-1, alice)`. Slurm may add ` : Not responding` or ` : reboot complete` to it. With another reason or user, it is a person's, and counts as back, unless Supervision or Slurm took it out again.

- A node in the maintenance of the plan is probed. It comes out when a probe made for the return, or a later one, finds no failed check and at least one that passes, with no error latched. The rule of [the probes not checked](#not-checked-is-neither-passed-nor-failed) applies. A pass older than 15 minutes is made again.
- A node that the plan drained is resumed once it is out of maintenance. If the plan only drained it, it is not probed.
- A node that Supervision has drained again since is not back, and is in `held`.
- Nor is a node that Slurm refuses as it registers, with less memory than its configuration says for example. Slurm writes its own reason over that of the plan, or clears it, and keeps the node drained once this is corrected. BBUI knows the texts of Slurm up to 26.05.
- A node on which a step failed goes no further, and is in `held`.

**Code:** `stepTargets`, `toEndMaintenance`, `toResume`, `passes`, `outAgain` and `finishOf` in `src/store/plans.ts`, `downOf` and `isRefused` in `src/data/normalize/slurmNodes.ts`, `server/worker/return.ts` and `server/worker/back.ts` on a live site, `src/sim/planner.ts` in the demo.
**Tests:** `src/store/plans.test.ts`, "the return", and `server/worker/return.test.ts`, which plays the same plans on both and compares them. `putBack.test.ts`, `down.test.ts` and `reboot.test.ts`, beside it, have the nodes changed during a plan.

## A step that was missed waits for a person

A drain or a start runs up to 15 minutes late. After that, the plan is `waiting`: nobody expects nodes to leave hours after the time. If its end passes first, the plan is cancelled.

- The start is late from the end of the drain, when that is after its time.
- When another plan has a node of this one, and returns or should, this one opens nothing. It is late only from when that node is free.
- The end runs however late, or nodes would stay out for ever.
- So does the start of a Drain only plan. Its nodes are out already, and the start changes nothing on them.

**Code:** `nextMove`, `readyAt` and `waitsForNodes` in `src/store/plans.ts`, and `server/worker/missed.ts`.
**Tests:** `src/store/plans.test.ts`, "what the worker does with a plan" and "two plans on the same nodes", `server/worker/missed.test.ts` and `src/sim/planner.test.ts`.

## A Slurm pack that answered this week is still expected

A pack that gives 404s, and has never answered since BBUI started, counts as not installed. For the drain and the start of a plan, Slurm's pack must also have been silent for 7 days: else the maintenance would start with no drain. Until then it is a pack that does not answer. On a site where it has never answered, there is nothing to wait for. A return that has nodes to resume waits for the same 7 days, then names them in `held`.

BBUI keeps the time of the last answer in the database, for the servers to come.

**Code:** `presenceFor` and `slurmGone` in `server/worker/nodes.ts`, `server/worker/slurmSeen.ts`.
**Tests:** `server/worker/nodes.test.ts`, `server/worker/plans.test.ts`, "a pack that the site does not have", and `server/worker/return.test.ts`, "Slurm that is gone".

## A viewer gets the summaries only

On a live site, BBUI asks the packs for their summaries alone when the login is a viewer's. The relay refuses a viewer on Loki and slurmrestd. In the demo, the pages hide the same things by role.

**Code:** `src/app/role.ts`, `src/live/asOperator.ts`, `src/live/index.ts`, and `server/relay/paths.ts` for the level of each path.
**Tests:** `src/live/packs.test.ts`, `server/relay/paths.test.ts`.

## Never by color alone

Every state has its own fill or shape, besides its color. The presets of the node map style keep the rule. In the style editor, two states of a layer that differ by color alone give a warning, and two drawn the same cannot be saved.

Dots is the exception: a dot of 4 px has room for a color alone. The counts by state, the names of the whole racks and the tooltip say it in words, and a node that is out never has the color of one that is fine (`src/components/maps/dotColors.ts`).

**Code:** `findings` and `blocksSave` in `src/components/nodeMapStyle.ts`.
**Test:** `src/components/nodeMapStyle.test.ts`.

## An hour of alerts is counted by Prometheus

With the Mixed look, a column of "Firing alerts" counts the alerts that fired at any time in its hour. The hours end now, and not on the hour of the clock.

- An alert is a set of labels, as for Prometheus. One that fires for three hours is in three columns, and one whose label changes counts twice.
- A silenced alert counts: Prometheus does not know the silences.
- Those of `alerts.ignore` are left out. An `external_labels` of Prometheus is on the alerts of Alertmanager and not on `ALERTS`, so a matcher on one does not mean the same here.
- An hour in which Prometheus did not run has no column, which is not the same as zero alerts. BBUI knows that it ran by `prometheus_build_info`.

**Code:** `alertsDayQuery` in `src/data/promql.ts`, `fromAlertsDay` in `src/data/normalize/metrics.ts`, and `src/sim/alertsDay.ts` in the demo.
**Tests:** `src/data/promql.test.ts`, `src/data/normalize/metrics.test.ts`, `src/sim/alertsDay.test.ts`, and `lab/tests/alertsDay.test.ts` on a real Prometheus.
