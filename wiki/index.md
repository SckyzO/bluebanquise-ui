---
icon: lucide/house
hide:
  - toc
---

<div class="bbui-hero" markdown>

# BlueBanquise UI

See which hosts of your cluster are in trouble, why, and who is already on it.

<div class="bbui-actions" markdown>

[Try it online](https://sckyzo.github.io/bluebanquise-ui/demo/)
[Install it](install/requirements.md)

</div>

</div>

<div class="bbui-shot" markdown>

[![The Overview: the counters, the list of what needs someone, the cluster map and the charts](images/readme/overview-light.png#only-light)](images/readme/overview-light.png)
[![The Overview: the counters, the list of what needs someone, the cluster map and the charts](images/readme/overview-dark.png#only-dark)](images/readme/overview-dark.png)

</div>

<div class="bbui-shots" markdown>

<div markdown>

[![The cluster map, with one mark for each host and the legend of the states](images/shots/map-light.png#only-light)](images/shots/map-light.png)
[![The cluster map, with one mark for each host and the legend of the states](images/shots/map-dark.png#only-dark)](images/shots/map-dark.png)

## The whole cluster at a glance

Each host has its place on the map, colored by its health, its power, its Slurm state or its alerts.

</div>

<div markdown>

[![The page of g042: out of production, with its states and the steps to bring it back](images/shots/home-host-light.png#only-light)](images/shots/home-host-light.png)
[![The page of g042: out of production, with its states and the steps to bring it back](images/shots/home-host-dark.png#only-dark)](images/shots/home-host-dark.png)

## A host on one page

Its health checks, charts, jobs, logs and console, and what is left to do before it goes back to production.

</div>

<div markdown>

[![The panel of an issue: its node, what the nodes have in common, and the notes of the team](images/shots/home-team-light.png#only-light)](images/shots/home-team-light.png)
[![The panel of an issue: its node, what the nodes have in common, and the notes of the team](images/shots/home-team-dark.png#only-dark)](images/shots/home-team-dark.png)

## A team that knows

Take a problem so that the others know, and leave a note for the next shift.

</div>

</div>

## Where to start

<div class="grid cards" markdown>

- [Use it](use/index.md): the screens, what the states mean, the shortcuts and the demo.
- [Install it](install/requirements.md) on your site, starting with what the site needs.
- [Run it](run/logins.md): accounts, monitoring, backups and upgrades.
- [Configure it](configure/index.md) to match your site.
- [Write from a script](scripts/index.md) to its notes, assignments and logbook, or plan a maintenance.
- [Work on the code](develop/index.md): get started, how it is built, the tests and the lab.

</div>

## Good to know

BlueBanquise UI (BBUI) shows what the Supervision, Operation and Slurm packs know, next to the alerts of Alertmanager, the metrics of Prometheus and the logs of Loki. On a live site, BBUI reads the cluster and keeps your team's assignments, notes and logbook. It also runs the [maintenances you plan](use/index.md#planned-maintenances). Its pages do not send actions such as probe, drain or power yet: those work in the demo alone.
