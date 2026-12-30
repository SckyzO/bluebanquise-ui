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
- An error under a maintenance is flagged, a latched one too. The map draws it as a red dot.
- A pack that does not answer is left out, and the map names it. Supervision is the exception: its hosts turn gray with the age of its data.

**Code:** `fedState` and `hasHiddenError` in `src/data/rules.ts`, `isLeftOut` in `src/data/packs.ts`.
**Tests:** `src/data/rules.test.ts`, "federated state", and `src/data/normalize/index.test.ts`, "a pack that does not answer".

## Drained is maintenance, down is error

Drained and draining nodes are in maintenance. Down nodes are in error, and so are resuming ones.

The Slurm tile of a host's page says "Draining" while jobs still run on the node, and "Drained" once the last one ends. The counts, the filters and the map say "Drained" for both.

**Code:** `slurmPackState` in `src/data/rules.ts`, `isDraining` in `src/data/normalize/summaries.ts`, `src/data/systemStates.ts`.
**Tests:** `src/data/rules.test.ts`, "Slurm state", `src/data/normalize/summaries.test.ts` and `src/data/systemStates.test.ts`.

## A drained node that stops answering stays Drained

It shows "not responding", with who drained it, why and when. The pack's state for it is error, so the federated state is error too, or a maintenance with the red dot.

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
