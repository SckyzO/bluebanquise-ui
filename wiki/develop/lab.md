---
icon: lucide/flask-conical
---

# The lab

The lab is a simulated BlueBanquise site on your machine. The simulator plays the packs, slurmrestd and the exporters, behind Apache. Prometheus, Alertmanager, Loki and Grafana are real, and BBUI runs there in live mode, from its image.

Use it to work on what a live site reads. For the pages alone, `make dev` is enough.

```bash
make build-image install   # once
make lab-up
```

`make lab-up` builds the images, waits until everything answers, and prints the addresses. Open BBUI, http://127.0.0.1:18080/webui/bbui/, and log in as `jdoe`, password `jdoe-lab`.

| What                                   | Address                                                                          | To move the port        |
| -------------------------------------- | -------------------------------------------------------------------------------- | ----------------------- |
| BBUI                                   | http://127.0.0.1:18080/webui/bbui/                                               | `LAB_HTTP_PORT`         |
| The control page                       | http://127.0.0.1:18080/lab/                                                      | The same                |
| The packs, by their API, without pages | http://127.0.0.1:18080/webui/supervision/, and `operation`, `slurm` or `cluster` | The same                |
| Grafana                                | http://127.0.0.1:18300/                                                          | `LAB_GRAFANA_PORT`      |
| Prometheus                             | http://127.0.0.1:19090/                                                          | `LAB_PROMETHEUS_PORT`   |
| Alertmanager                           | http://127.0.0.1:19093/                                                          | `LAB_ALERTMANAGER_PORT` |

One lab runs per machine. After a change to the code, run `make lab-up` again.

## Stop it

```bash
make lab-down    # stops it and keeps its data
make lab-clean   # stops it and drops its data
```

## Accounts

| User       | Password       | Role     |
| ---------- | -------------- | -------- |
| `alice`    | `alice-lab`    | admin    |
| `jdoe`     | `jdoe-lab`     | operator |
| `mlefevre` | `mlefevre-lab` | operator |
| `akim`     | `akim-lab`     | viewer   |
| `bbui`     | `bbui-lab`     | operator |

`bbui` is [BBUI's own account](../install/packs.md#let-bbui-end-the-claims), whose password is in `lab/users/bbui.password`.

These passwords are public: never use them on a site. Grafana, Prometheus, Alertmanager and the control page ask for no login. They listen on `127.0.0.1` alone, but anyone with an account on your machine can open them. Stop the lab when you no longer need it.

## Play a scenario

The control page plays three scenarios of [the demo](../use/demo.md): `gpu`, `rack` and `plan`. The fourth, "Missed plan", stops the BBUI of the demo, and nothing in the lab stops its own. The page shows the step, the alert to expect and how long until it fires. From a terminal:

```bash
make lab-reset                   # a new cluster
make lab-scenario S=gpu          # the next step
make lab-scenario S=gpu AUTO=1   # a step every 45 seconds
make lab-logs                    # what the simulated site logs
```

- **Some hosts are already in error or in maintenance** after `make lab-reset`. This is the normal start.
- **Go step by step to see every alert fire.** A rule can wait a minute, longer than a step of `AUTO=1`.
- **The `gpu` scenario writes in BBUI,** as `jdoe`: a claim on `g042`, then a line in its logbook. The claim ends by itself about 13 minutes after the reboot of the node: an alert says for 10 minutes that it has just rebooted. Take the "Probe now" step 2 minutes or more after the claim: an earlier probe proves nothing, and the claim then waits for the regular one, 30 minutes at most. `make lab-reset` leaves both. To play the scenario again sooner, log in as `jdoe` and say "I'm done" on the page of `g042`.
- **The first step of `plan` plans a maintenance in BBUI,** as `jdoe`, on `c[065-068]`: 10 minutes ahead, for 10 minutes. The pages do not show the plans of a live site yet, but the Journal of Operations has what BBUI does for them. BBUI drains the nodes and brings them back at the times of the plan. The second step only says in `make lab-logs` when it starts. The third ends it, but not before it has started: take it 11 minutes or more after the first, or let the plan end by itself.
- **`make lab-reset` leaves the plan in BBUI,** which still takes the nodes out at its time, and refuses the first step of `plan` until it is over. To play the scenario again sooner, cancel it. Its number, `p-1` here, is in the Journal's answer:

    ```bash
    curl -u jdoe:jdoe-lab 'http://127.0.0.1:18080/webui/bbui/api/v1/journal?hosts=c065'
    curl -u jdoe:jdoe-lab -H 'Content-Type: application/json' -d '{"reason": "Played again"}' \
      http://127.0.0.1:18080/webui/bbui/api/v1/plans/p-1/cancel
    ```

    A plan that has started is ended instead, with `end` in the place of `cancel`.

- **`make lab-reset` also leaves the data of the tools:** Prometheus still has the old curves.

## With and without the optional answers

BBUI can use a few answers that it does not need: the groups of each host, the configuration of the probes, the list of the probe scripts installed, a probe on a Prometheus query, a probe that says it could not check, and a test of one probe alone. The lab gives them all, but BBUI does not ask for the last one on a live site yet: only the demo does. To start it without them:

```bash
make lab-up LAB_PROPOSED=0
```

Or switch them off while it runs, and back on with `true`:

```bash
curl -H 'Content-Type: application/json' -d '{"on": false}' http://127.0.0.1:18080/lab/api/proposed
```

Today's packs give none of them, so check a change to a page both ways. [The lab's reference](https://github.com/SckyzO/bluebanquise-ui/blob/main/lab/reference/README.md) describes each one.

## How it is made

- **One cluster, on the real clock.** The site runs the simulator of the demo, with the same scenarios. Prometheus, Alertmanager and Loki stamp everything with the time, so the lab cannot speed it up. What takes hours is tested in unit tests, with a clock of their own.
- **One target for each host and each exporter that runs on it.** One container plays the 488 hosts, and tells them apart by the `Host` header. A host that is off closes the connection, so its `up` drops to 0 as on a site. A container for each host would be too heavy, and metrics pushed to Prometheus would lose `up`.
- **Reading the lab changes nothing.** The noise of the metrics comes from a hash of the host, the metric and the time, never from the simulator's random draws. A scrape does not change what the cluster does next.
- **No code for the lab in BBUI.** It reads the lab as it reads a site. The scenarios have their own page and API, which the tests use too.
- **The production rules stay as they are,** with their real delays. They are [copied unchanged](https://github.com/SckyzO/bluebanquise-ui/blob/main/lab/config/rules/prod/SOURCE.md). The lab adds a few alerts of its own, with short delays, a name that starts with `Demo` and the label `demo="true"`.
- **Four alerts of the demo never fire here:** `NodeHighLoad` on `login3`, `NodeClockSkew` on `svc4`, `LustreOSTSpaceLow` on `io11` and `SlurmNodesDrainedLong`. The demo writes them itself. No metric of the lab shows the first three, and no production rule has the name of the last.
- **The monitoring is written as BlueBanquise inventory variables,** in `lab/reference/`. A convention is tried here before it is proposed to the collection. `make lab-render` turns them into the tools' files: never edit those by hand.

## Memory

The limits of the containers add up to 5.2 GiB, and Grafana has the largest share. Keep 6 GB free before you start the lab.

## When something is not up

http://127.0.0.1:18080/lab/api/health checks each part but Grafana, and names the one that fails. If `make lab-up` says that the lab of another folder is running, run `make lab-down` in that folder first.
