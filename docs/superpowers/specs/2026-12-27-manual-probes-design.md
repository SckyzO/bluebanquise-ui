# Probes added by hand

BBUI helps an operator prepare a probe, try it before it stops a node, and copy it into the inventory. It writes nothing itself.

This is the third and last part of issue #122. Part 1 is `2026-12-22-probe-config-design.md` (which probes a host runs, and which group sets them), part 2 is `2026-12-23-alert-thresholds-design.md` (what the alert rules watch). The plan is `../plans/2026-12-27-manual-probes.md`.

The mockup is in `.superpowers/sdd/2026-12-27-manual-probes/shots/` of the batch worktree (local, git-ignored). Every string a test asserts on is written here. "My call" marks what I settled while writing, without a question.

## Decided on 2026-12-27

| Question | Answer |
|---|---|
| Where | One panel, opened from the Groups tab or from a host |
| Prometheus knows nothing | The probe says "Not checked": no error, no drain |
| A script of the site | Installed on the management host by the site. BBUI helps to write it and never receives it |
| Order | The panel, then the one-off test, then the help for a script |
| What Copy gives | Both: the lines to add, and the whole block |
| The unit of a query | None: the number alone |
| A probe not checked, and the way back to production | It holds a node back only if an error names it: the latched one, or one from the seven days before the node was taken out, or since (decided on 2026-12-28), or if it failed when it was last checked (#417) |
| The number to type above 16 hosts | Asked too when nothing could be tried |

Decided before, and kept: BBUI shows the lines and the site applies them, #138 will write them; the probe on a Prometheus query is a probe of the pack, proposed to BlueBanquise, which stops a host like any other; a high load and a full memory are normal on nodes that run jobs.

## Why

- The Groups tab ends at "Set in the inventory: `bluebanquise_supervision_checks.<group>`". The reader has to know the syntax, the names of the scripts and their arguments.
- A host's Probes section has "Probe now" only. It runs every probe, with the arguments of the inventory, and outside maintenance a failure puts the host in error and drains it. It is no way to try something.
- Nothing says how many hosts a new probe would stop. On the demo cluster a probe on `node_load1` above 60 would drain 317 of the 384 compute nodes, all of them healthy.

## What the packs can do today

Read in the Supervision role of `user_interface` (31b159c) and of `bluebanquise` (dfaa2f1), which agree on these points.

| Need | Today | Missing |
|---|---|---|
| A probe of the pack on a group | A block in the inventory, then the role is applied | A route that says what the groups set: proposal 6, already written |
| The same on one host | Only through a group made for it | Nothing: BBUI writes the group too |
| The same script twice on a host | No: `probes` is keyed by script name | Proposal 9 |
| A probe on a Prometheus query | No | Proposal 9 |
| A result that is neither passed nor failed | No: any exit code but 0 is a failure | Proposal 10 |
| One probe, once, with no error and no drain | No | Proposal 11 |
| A script of the site | A file in the probes folder of the management host, which the role leaves there | The list of the scripts installed: proposal 12 |
| Trying a query | BBUI's relay already opens Prometheus' `query` and `query_range` | Nothing |

Three facts of the pack shape the design:

1. **`on_fail` belongs to the host, not to a probe.** Every probe of a host whose group drains can drain it. There is no probe that only warns.
2. **A host whose error nobody has acknowledged writes no new event and runs no new action.** A mild probe that puts a host in error would hide the drain of a serious failure that comes later. So BBUI offers no "warning" probe: a warning is an alert rule.
3. **Removing a probe clears nothing.** The hosts it stopped stay in error and drained until someone acknowledges and resumes them. One acknowledged before its probe is gone fails again at the next pass, and is drained again.

## The panel

A drawer, "Add a probe", with the subtitle "BBUI prepares it and tries it. The inventory holds it." where the panel can try the probe, and "BBUI prepares it. The inventory holds it." where it cannot: the trial of a query comes with the third pull request, that of a probe of the pack with the one-off test ("Build order"). It is 80rem wide with two columns, one column under 1100 px, and the whole screen on a phone. It has four numbered steps, all in view. It closes on Close, Escape and the cross, and the focus goes back to the button. What was typed is lost with it (my call: it is a form of a minute, and nothing was sent).

It opens from two places:

| Place | Button | Filled in |
|---|---|---|
| Hosts, in the page's header | `Add a probe`, primary | Nothing |
| A host, in the header of its Probes card | `Add a probe`, secondary | "Some hosts", with that host |

- On Hosts the button is there on the Groups tab. A site that does not give its groups has no tabs: the button is then on Hosts itself (my call; every real site is in that case today).
- On a host the button becomes `Test a probe` once Supervision can test one ("The one-off test"). It stays `Add a probe` where it cannot.
- Operators and admins have the button. A viewer has none. It writes nothing, so it is there on a live site too, where BBUI does not act on the packs yet.

A segmented control gives the kind: `Probe of the pack`, `Prometheus query`, `Your own script`. A kind joins it with the pull request that builds it.

### 1. What it checks

**Probe of the pack**

- `Probe`: the scripts, by label and name, "Filesystem mounted `ssh_check_fs_mount`". Under it, what it checks and where it runs: "The file system is mounted, from the expected source. Runs on the host, over SSH.", or "Runs on the management host.".
- `Arguments`, with the script's usage under it.
- The list is what the site's Supervision says is installed (proposal 12). Without that route, it is the scripts the pack ships, which BBUI knows, and any other name can be typed: "BBUI does not know this script. If it is not on the management host, every host fails at its first pass." `ssh_gather` is not a probe, and is never listed.
- The arguments of a probe that runs on the host are plain words: letters, digits and `/ . , : @ + - _ = %`. Anything else is refused: "Only letters, digits and / . , : @ + - _ = %."

**Prometheus query**

- `Name`: lowercase letters, digits and `_`, 40 characters at most. "Shown on the hosts, in the errors and in the drain reason." The pages write `gpu_memory_temperature` as "GPU memory temperature".
- `Query`, one line. "One value for each host, by its host label. The same language as the alert rules."
- `Fails when it is`: `above` or `below`. `Threshold`: a number.
- Two examples fill the form in one press: "GPU memory temperature" (`max by (host) (DCGM_FI_DEV_MEMORY_TEMP_CELSIUS)`, above 95) and "Node temperature" (`max by (host) (node_hwmon_temp_celsius{chip!~"…"})`, above 95, with the chips that the production rule of `lab/config/rules/prod/hwmon.yml` leaves out). It takes every other sensor of the node, so it is not named after the processors. Neither is about load or memory use.
- In a box: "If Prometheus does not answer, or has no value for a host, the probe says Not checked. It stops no host."

An argument or a query that contains `{{`, `{%` or `{#` is refused: "Ansible would read this as a template."

### 2. Where

`Groups` or `Some hosts`.

**Groups** takes one or more. The list is the groups of Supervision's route, then the function, hardware, OS and rack groups that the inventory names. Any other name can be typed.

**Some hosts** takes a node set, and `Name of the new group`, since Supervision sets probes on groups only: "2 hosts. Supervision sets probes on groups only, so the lines make a group for them." The name is `probes_<probe>` until it is edited, a name Ansible accepts, not one the site has, and not one that starts with `fn_`, `hw_` or `os_`, by which the packs sort the hosts. Under it, always: "BBUI cannot see every group of the site: check that this name is free." A group of another kind with no block is in no list.

Under the field:

- **How many hosts, and what a failure does to them.** "64 hosts. All of them are Slurm nodes, and fn_gpu drains a node on its first failed probe." or "These hosts are not drained: they are not Slurm nodes. A failed probe puts them in error." The `on_fail` of a host is that of the last of its groups that sets one. On a site that does not give its groups: "BBUI cannot see whether a failed probe drains these nodes." On a site whose Slurm BBUI cannot read, without the Slurm pack or before it has answered: "BBUI cannot see whether a failed probe drains these hosts.", unless the groups are known and no `on_fail` applies to them: "No group drains them. A failed probe puts them in error."
- **Who sets this probe already.** "fn_storage sets this probe on them with / 90. Yours wins, because its lines come after." or "fn_login sets this probe too, with the same arguments. No host is in both groups." The groups that share a host with the choice are named, one sentence each. Only when none does, the others are, in one sentence: "fn_login and 2 more groups set this probe too. No host is in both." With several groups chosen, the end is "It shares no host with yours." or "They share no host with yours." When a later group wins on some of the hosts, the panel names it and says on how many.
- **A group nobody knows.** "BBUI does not know which hosts are in this group, so it cannot say how many this probe would stop." Among several groups it is named, "are in gpu_old, so…", and the others follow when they hold hosts: "The other group: 64 hosts.", with what a failure does to them. Who sets the probe already is then not said: the lines of the unknown group may come after.

### 3. Try it

Nothing here writes anything: no error, no event, no action, no change to the last pass.

#### A query

It is tried by itself, 600 ms after the last change, and at once on Enter. An answer to an older form is dropped.

**Now.** BBUI asks the query as it was typed, so Prometheus judges it as the probe will send it, and compares in the browser. The verdict comes first, in words:

| Case | Text |
|---|---|
| None fails | "No host would fail. 64 of 64 have a value. The highest now is g002, at 57." |
| Some have no value | The same, then "Not checked on 3 hosts: g[013,020,041]." |
| None has a value | "No value for these hosts: the probe would be Not checked on all of them." |
| Some fail | "317 of 384 hosts would fail now, and Slurm would drain them." The last words follow step 2: "and Slurm would drain 12 of them", or "and go in error" |

- When some fail, "Among them: c[004-005,007-008,011,013-016] and 308 more." with `Show them all`, and a box: "A probe says that a node must stop taking jobs. To be told and keep the node, write an alert rule in Prometheus instead."
- When the query names a load, CPU or memory-use series and every failing host runs a job: "They are busy, not broken: a high load or a full memory is normal while jobs run." When some do: "312 of them run jobs: a high load or a full memory is normal there."
- A host is named by the site's host labels, and by `instance` without its port, as the probe does it. A series that names a BMC is no host's: the probe would not find it either.
- A node runs jobs when Slurm says it is allocated or mixed.
- `NaN` is no value, as for the probe. The numbers carry no unit: BBUI does not know it.
- Hosts in maintenance count. The probe would stop nothing there today, and would once they are back.

A query is refused, with the reason:

| Reason | Text |
|---|---|
| Prometheus refuses it | Its own message |
| It gives a range (`x[5m]`), which Prometheus accepts | "This query gives a range. Wrap it, for example in max_over_time(…)." |
| Several values for a host | "Several values for g001. Keep one for each host, with max by (host) (…)." |
| It gives a number of its own (`1`, `time()`), or no series can be tied to a host | "No series names a host of the inventory." |
| Two labels name the hosts | "Some series name their host by host, others by instance. Keep one label, with max by (host) (…)." |

**Over 7 days.** One point every 30 minutes: the highest value of the chosen hosts (the lowest for `below`), with the threshold as a dashed line "fails above 95". Under it, "The highest of the 64 hosts, over the last 7 days. No pass would have failed." or "…12 passes would have failed, on 3 hosts." When Prometheus has less, the text says from when: "The highest of the 64 hosts, since 26 Dec." It is a second question, and the verdict does not wait for it. If it fails, the chart's place says why and the rest stays.

The queries, checked with promtool on Prometheus 3.17 and 2.55:

```promql
# the highest of the chosen hosts, as a range query
max(
  label_replace((<query>), "bbui_in", "1", "<label>", "<names>")
  and on (bbui_in) label_replace(vector(1), "bbui_in", "1", "", "")
)
# the passes that would have failed, by host
count_over_time(((<query>) > <threshold>)[7d:30m])
```

- `<label>` is the one that named the hosts in the first answer. `<names>` are the hosts, escaped, with an optional port when the label is `instance`.
- A line break goes before the parenthesis that closes `<query>`, so a `#` at the end of the query does not comment it out.
- 384 names of four characters take 2.7 kB in the address, and 488 names of 39 characters take 26 kB. Apache refuses a request line over 8190 bytes. Above 4000 characters of names, BBUI asks in parts and keeps the highest.
- The second query has no names. The browser keeps the chosen hosts, and adds up the series one host may have had one after the other.

#### A probe of the pack

It comes with the one-off test (proposal 11): `On these hosts, 16 at most`, with the first four of step 2, a `Try it` button in the footer, `Try again` once it has run, then Host, Result, Took and Output for each. When all of step 2 were tried: "Both pass. Once added, this probe would stop no host." When some were not: "None of the 4 fails. The other 380 were not tried." When one fails: "1 of 4 fails. Once added, this probe would stop c003 and Slurm would drain it. The trial itself stopped nothing."

Until then, and where Supervision cannot test: "This site's Supervision cannot run one probe alone. To try it: put one host in maintenance, add the probe for it, apply the role, then use Probe now. If it fails, take the lines out and apply the role again before you end the maintenance."

### 4. Add it to the inventory

The lines to add, marked among those that say where they go. The block is titled `group_vars/all/bluebanquise_supervision.yml`, the usual place, and under it: "Put them in the file where your site already sets bluebanquise_supervision_checks, indented as that file is. Never set it in a second file: Ansible keeps only one, and the probes of the other are gone." For some hosts, whose group goes in another file, it starts "Put the probe's lines in the file".

```yaml
bluebanquise_supervision_checks:
  fn_gpu:
    probes:
      check_prometheus@gpu_memory_temperature: >-
        'max by (host) (DCGM_FI_DEV_MEMORY_TEMP_CELSIUS)' above 95
```

**Two buttons in the footer.**

- `Copy the lines`, the primary one, gives the marked lines only, with their indentation.
- `Copy the whole block` gives everything. Pasted in a file that already sets `bluebanquise_supervision_checks`, it would set it a second time, and YAML keeps the last one: every other probe of the site would go. So the footer says, beside the buttons: "The whole block is only for a site that does not set bluebanquise_supervision_checks yet. Where it is set, it would replace every other probe."

Both are disabled while there are no lines, or while they ask for a number. On a phone the sentence is above the buttons, and `Close` leaves the footer: the header has the cross. The block itself has no copy button.

| What the group has | Marked lines |
|---|---|
| Probes | The probe |
| A block without probes | `probes:` and the probe |
| No block | The group, `probes:` and the probe, after "# … after every other group": the order decides which group wins |
| This probe already | The probe, and "This replaces the line fn_gpu has: / 90." Two lines with one key would lose one of them |
| Not known (a site that does not give its groups) | The probe, and "If the group has this probe already, replace its line. If its block has no probes: line, add that line too. If it has no block, add the line with its name as well, after every other group. Never add a second bluebanquise_supervision_checks: line." Several groups give it once |

- Several groups give one block for each, with a `Copy` button that gives its marked lines. `Copy the lines` is then not in the footer, and `Copy the whole block` gives one block with every group.
- For some hosts, first the group, in `cluster/groups/<name>`: `[probes_scratch_servers]`, then one Ansible range for each run of numbers, `io[07:08]`, with its zeros. It has a `Copy` button of its own. Then the block of the group, after "# … after every other group", for the two buttons of the footer.
- The query stays one argument, and the value is written for YAML. A test reads both back.

Then: "Then apply the `bluebanquise_supervision` role on the management host. Its probe daemon restarts, and a pass of every host starts at once." and "To take it back: remove these lines and apply the role again. The hosts it stopped keep their error and their drain, until you acknowledge and resume them." When the lines replace one: "To take it back: put / 90 back and apply the role again." For some hosts: "Remove the group from cluster/groups too."

**The typed count.** When the trial says that more than 16 hosts would be stopped, the lines are hidden: "Type 317 to see the lines", "Asked when more than 16 hosts would be stopped, as for every action." The same when nothing was tried on more than 16 hosts, because Prometheus is silent or Supervision cannot test: "Type 384 to see the lines", "Asked because nothing was tried on these 384 hosts." That is when a mistake costs the most. A change in the form empties the field.

**No lines yet** while the form has an error, or the trial of a query is still out. If Prometheus does not answer, the lines are there, with "BBUI could not try this query: Prometheus does not answer."

**A Supervision without `check_prometheus`.** A query can be tried, and step 4 says "This site's Supervision has no probe on a Prometheus query yet." It gives no lines: the pack would call the probe failed, for a missing script, on every host. BBUI knows from proposal 12's list, and takes a site without that route as one without the probe.

## Not checked

A third result, beside passed and failed. `check_prometheus` gives it when Prometheus does not answer, refuses the query, or has no value for the host.

| Place | What it shows |
|---|---|
| A host's Probes | An amber `Not checked`, after the failed ones, with what the probe wrote: "Prometheus did not answer (http://mg1:9090, timeout after 10 s)". In the card's header, `1 not checked`. Then what it last found, when the pack keeps it: "Failed when last checked, 09:46" |
| The Supervision tile | `10 of 11 passed, 1 not checked`. It stays green: the host is OK |
| `Probe now`, once done | "g042: 10 of 11 passed, 1 not checked", where it says that every probe passed |
| The Overview's probes card | The probe, with the same badge |
| The Groups tab | On the probe's chip, "Not checked on 64 hosts" |

- A pass with a probe not checked and none failed is no error. A host that has nothing but probes not checked stays `unknown`. An error that is already there stays, since nothing said it is over.
- **Back to production:** a pass with one probe passed at least and none failed ends the "probe" step, as the pack itself finds nothing wrong. The step then says "Node temperature was not checked". Blocking it would keep nodes out of production for as long as Prometheus is down. One exception: while the host is held (a latched error, a maintenance, a drain or a down), a probe not checked holds the step when it is in the latched error, or in any Supervision error from the seven days before the host was taken out, or since. So does one that failed when it was last checked, however long ago (#417): Supervision writes no event for a fault it finds in a maintenance, or on a host already in error. A last check that passed releases nothing. A GPU node that has just started has no temperature yet, and the fault that stopped it would go unseen. The step then says "Node temperature stopped this host, and the last pass did not check it.", or only "Node temperature was not checked" when that error was acknowledged before the host was taken out. When nothing but its last result holds the host: "Node temperature failed when it was last checked, and the last pass did not check it." BBUI also waits when it cannot tell: the host's events are not read, an error does not say which probes failed, or Slurm has no fresh data and may still hold the host. The steps that such a probe alone keeps greyed, the acknowledge and Resume, say "Once the probe is checked."
- A probe that has never run stays `Unknown`, "not run yet". The two are not the same.
- With today's pack an exit code 3 is a failure, and BBUI shows it as one: it reads `error`, and looks at the code only when `error` is false.

## The one-off test

`Test a probe` on a host opens a narrower panel, 45rem, "Test a probe on c017", "One probe, once, with the arguments you want."

- The probe, and its arguments, filled with those the host has today: "fn_compute sets crit on this host." `Run`, then `Run again`.
- The result: `Critical`, `OK` or `Not checked`, "exit code 2, in 0.6 s", "just now, by you", and the whole output.
- "The host keeps no trace of it. Supervision writes no error, runs no action and keeps the last pass as it was."
- `Add it to a group…` opens the full panel with the same probe and arguments.

Operators may use it, since an operator may already run every probe of a host, power it off and drain it. It needs a source that acts on the packs, so a live site gets it when BBUI's actions reach live mode. In the full panel the 16 hosts are asked one job each, and one that fails does not stop the others.

## A script of the site

BBUI gives a skeleton and never receives the script: it would run as root on every host of the group.

- Three steps, `What it is`, `Start from this` and `Install it on the management host`, and a `Copy the script` button in the footer.
- `Name`, `ssh_check_site_health`, not one of the pack's own, which the role would write over. "A name that starts with ssh_ runs on the host. Any other runs on the management host, with the host's name first."
- The skeleton, with the rules of the pack in it: a `# Usage:` line, `sudo -n`, `< /dev/null` on the command, 0 and 2. The script reaches the host on bash's standard input, so a command that reads it would swallow the rest of the script. For 3, a `# Exit 3: not checked` line. "0 is healthy, 2 is an error, 3 is not checked. A command that fails is never “no error found”." The words on 3 are there only when the site has `check_prometheus`, which comes with it.
- The command: `install -m 755 ssh_check_site_health /usr/lib/bluebanquise/bluebanquise-supervision/probes/`. "BBUI never sends a script: it would run as root on every host of the group. Keep yours with the inventory, and install it from your playbook."
- "Once it is there, it is in the list of “Probe of the pack”: try it on one host, then add it to a group." Without proposal 12: "…type its name in “Probe of the pack”…".

## Who, and the way back

| Kind | Who prepares and tries it | Who adds it | The way back |
|---|---|---|---|
| Probe of the pack | Operator | Whoever writes the inventory; an admin, with #138 | Remove the lines, apply, acknowledge, resume |
| Prometheus query | Operator | The same | The same |
| One-off test | Operator, 16 hosts at most, installed scripts only | Nothing is added | Nothing to undo |
| Script of the site | Operator, for the skeleton | Root on the management host | Remove the lines, apply, remove the file |

## Proposed to BlueBanquise

They join `lab/reference/README.md` as proposals 9 to 12, or the next free numbers, each with the pull request that uses it. Nothing goes out without me.

**9. `check_prometheus`, and a name after `@`.** The daemon looks for a script named as the whole key, as today, then for the one named before the `@`. The whole key is the probe's name everywhere else: in the events, in `SUPERVISION_PROBES`, in the exporter. It serves every script: `ssh_check_fs_usage@var: /var 85` beside `ssh_check_fs_usage: / 90`. `templates/hosts.yml.j2` writes the BMC's access for the key `check_bmc` only: it does so for `check_bmc@…` too. `check_prometheus <host> <query> above|below <threshold>` runs on the management host, keeps the series of that host, compares, and writes the value and the threshold. Every host of a pass has the same question: the script keeps an answer for a minute, so 384 hosts ask Prometheus once and not 384 times. Two settings of the role: the address of Prometheus, and the label that names a host, `host` by default. With `instance`, the port is taken off. When the trial's hosts were named by another label than `host`, the panel says so: "These series name their host by instance. Supervision has to be set to that label."

**10. "Not checked", for the scripts that ask for it.** Exit code 3 means it only for a script that has the line `# Exit 3: not checked`, as `check_prometheus` does. For any other script 3 stays a failure: `systemctl status` ends with 3 for a stopped service, and a site's script may pass it on. The result has `error: false` with `exit_code: 3`: no error, no action, an error not acknowledged stays. The result keeps what the probe last found, in `last_checked`: `time` and `error`, null when no pass could check it. The host's summary gets a list, `not_checked`, beside `failed`, and a host with nothing but probes not checked is `unknown`. The job of an on-demand probe, and the command line, say "1 not checked" where they say "every probe passed". The exporter leaves `bluebanquise_supervision_probe_ok` out for that probe, and has `bluebanquise_supervision_probe_not_checked` at 1.

**11. One probe, once.** `POST /api/hosts/<host>/test` with `{"probe", "args"}`, for operators, answers 202 with a job. The finished job has `result`, with the fields of a probe in `probes.yml`. It takes the name of an installed script only, never a path. It writes no event, runs no action and leaves `probes.yml` alone. The audit log has it. It is for a supervised host, and `check_bmc` for a host whose configuration has the BMC's access: the answer to any other is a 409 that says so.

**12. The scripts installed.** `GET /api/probes`, for operators:

```json
{
  "test": false,
  "probes": [
    { "name": "check_bmc", "runs_on": "management", "usage": null },
    { "name": "ssh_check_fs_usage", "runs_on": "host", "usage": "ssh_check_fs_usage /path 80" }
  ]
}
```

`usage` is the first `# Usage:` line of the script. `test` says whether the pack has proposal 11: BBUI cannot find out by trying a POST.

## On a live site and in the demo

- **A live site** asks the pack for proposals 6 and 12, and does without what is not there, as said above. The packs are read directly, so the relay gets no new path.
- **The demo** has every proposal. Its `fn_gpu` gets one probe on a query, `check_prometheus@node_temperature`, above 95: a sensor of the demo stays under 65 °C, so no scenario moves. "GPU memory temperature", the first example, is then new there.
- **Prometheus silent in the demo.** The Director gets a switch, `Stop Prometheus`, beside `Freeze Operation data`. While it is on, every question the pages ask of Prometheus is refused, its rules among them, and the next pass of the GPU hosts is "Not checked". The alerts stay as they are.
- **The demo has no PromQL engine.** It reads one of the series BBUI charts, with its matchers, alone or in `max by (host) (…)`, and for anything else says "The demo reads a single series, or max by (host) of it."
- **The lab.** With `LAB_PROPOSED=0` the site leaves out the probe on a query, `not_checked` and the new routes, so `make lab-packs` still compares it with today's packs.

## Cosmos

Used as they are, in 0.21.0: `Drawer`, `SegmentedControl`, `Combobox`, `TagInput` for the groups (`MultiSelect` takes no typed name), `AlertBanner`, `CodeBlock` without its copy button, `Clipboard`, `LineAreaChart`, `HealthCheckList`. The results of a trial are an `AppTable` of the tables design. The numbered titles are BBUI's: `Stepper` is for steps taken one after the other.

One thing to propose there: a `copyValue` on `CodeBlock`, for what its button copies.

## What differs from the pictures

Each is said where it applies, and none changes the layout.

| Picture | Here |
|---|---|
| "BBUI prepares it and tries it." in every picture | "BBUI prepares it.", where the panel has no trial of the probe |
| `Copy` on the block, and `Copy the lines` | `Copy the lines` and `Copy the whole block`, in the footer (`foot-2560`, `foot-390-end`) |
| "The hottest now is g002, at 57 °C" | "The highest now is g002, at 57" |
| No example under Query | Two, in a line of links |
| 384 hosts of which 4 were tried, no reserve | "The other 380 were not tried" |
| Nothing tried, the lines are there | The number is asked above 16 hosts |
| "Only this page has the result" | "The host keeps no trace of it": the job has it for some days |
| The skeleton without `< /dev/null` | With it |
| `cluster/groups` | `cluster/groups/<name>` |
| g042 has a probe on the GPU memory temperature | On the node temperature, so that the first example stays new |

## Tests

- **Unit:** the lines for each case of step 4, read back with a YAML parser and split as the pack does; the ranges; the queries; each verdict and each refusal; the drain of a host in several groups.
- **Simulator:** over the threshold, an error and a drain; Prometheus stopped, "not checked" on 64 hosts with no event and no drain; an error already there stays; the way back to production.
- **promtool,** on the lab's two versions: the two queries over 7 days, in `make lab-check`.
- **Lab:** the routes with the proposals on and off; a query tried on the real Prometheus.
- **End to end:** a viewer has no button; the 317 nodes ask for their number; the copied text; a test that changes no state; axe on the panel, dark and light, desktop and phone.
- **Screenshots** against the mockup, at 2560 and 390 px.

## Build order

1. The panel: a probe of the pack, "Where", the lines.
2. "Not checked", with the demo's probe on a query.
3. The query and its trial.
4. The one-off test, from a host and in step 3.
5. The help for a script.

Each is one pull request that leaves the app working. The fifth ends #122. 1 to 3 are the first delivery I approved, cut in three instead of two so that the change of the model is reviewed apart from the panel (my call).

## Out of scope

Writing the inventory (#138), changing the threshold of a probe in place, writing alert rules, thresholds in Settings.
