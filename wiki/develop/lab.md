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

The control page plays the three scenarios of [the demo](../use/demo.md): `gpu`, `rack` and `plan`. It shows the step, the alert to expect and how long until it fires. From a terminal:

```bash
make lab-reset                   # a new cluster
make lab-scenario S=gpu          # the next step
make lab-scenario S=gpu AUTO=1   # a step every 45 seconds
make lab-logs                    # what the simulated site logs
```

- **Some hosts are already in error or in maintenance** after `make lab-reset`. This is the normal start.
- **Go step by step to see every alert fire.** A rule can wait a minute, longer than a step of `AUTO=1`.
- **The `gpu` scenario writes in BBUI,** as `jdoe`: a claim on `g042`, then a line in its logbook. The claim ends by itself about 13 minutes after the reboot of the node: an alert says for 10 minutes that it has just rebooted. Take the "Probe now" step 2 minutes or more after the claim: an earlier probe proves nothing, and the claim then waits for the regular one, 30 minutes at most. `make lab-reset` leaves both. To play the scenario again sooner, log in as `jdoe` and say "I'm done" on the page of `g042`.
- **The first step of `plan` shows nothing in BBUI,** which has no plans on a live site yet. From the second step, you see the nodes drain and go into maintenance.
- **`make lab-reset` also leaves the data of the tools:** Prometheus still has the old curves.

## With and without the optional answers

BBUI can use a few answers that it does not need: the groups of each host, the configuration of the probes, a probe on a Prometheus query, and a probe that says it could not check. The lab gives them all. To start it without them:

```bash
make lab-up LAB_PROPOSED=0
```

Or switch them off while it runs, and back on with `true`:

```bash
curl -H 'Content-Type: application/json' -d '{"on": false}' http://127.0.0.1:18080/lab/api/proposed
```

Today's packs give none of them, so check a change to a page both ways. [The lab's reference](https://github.com/SckyzO/bluebanquise-ui/blob/main/lab/reference/README.md) describes each one.

## Memory

The limits of the containers add up to 5.2 GiB, and Grafana has the largest share. Keep 6 GB free before you start the lab.

## When something is not up

http://127.0.0.1:18080/lab/api/health checks each part but Grafana, and names the one that fails. If `make lab-up` says that the lab of another folder is running, run `make lab-down` in that folder first.
