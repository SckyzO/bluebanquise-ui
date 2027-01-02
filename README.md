<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/logo/dark.svg">
    <img alt="BlueBanquise UI" src=".github/logo/light.svg" width="430">
  </picture>
</h1>

BlueBanquise UI (BBUI) is a web page for the people who look after a cluster managed with [BlueBanquise](https://github.com/bluebanquise/bluebanquise). It shows which hosts are in trouble and why, and who is already working on them. For that, it reads Prometheus, Alertmanager, Loki, and BlueBanquise's own web services: Supervision (health checks), Operation (power and consoles) and Slurm. It does not replace Grafana, Alertmanager or Loki.

This is a proof of concept. By default it is a demo, with a simulated cluster of 488 hosts that runs in your browser. The same image can also read a real cluster: that is live mode.

<p align="center">
  <a href="https://sckyzo.github.io/bluebanquise-ui/demo/"><img alt="Try Demo" src=".github/readme/try-demo.svg" width="264"></a>
</p>

<a href="https://sckyzo.github.io/bluebanquise-ui/use/#overview">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://sckyzo.github.io/bluebanquise-ui/images/readme/overview-dark.png">
    <img alt="The Overview: the issues that nobody is on, the alerts, the nodes in production, the jobs, the list of what needs someone, the cluster map and the charts" src="https://sckyzo.github.io/bluebanquise-ui/images/readme/overview-light.png">
  </picture>
</a>

## What you can do

On the demo and on a real cluster:

- See every host on one map, colored by its health, its power, its Slurm state or its alerts.
- Open a host and find its health checks, charts, GPUs, jobs, logs and console on one page.
- Take a problem, so that the others know you are on it, and leave notes for them.
- Keep a logbook of the repairs of each host.
- Read the alerts of Alertmanager and the logs of Loki, filtered by host or by group.
- See what is left to do before a host goes back to production.

From its pages, in the demo alone for now: run a check, drain a host, put it in maintenance, power it off, or silence an alert. On a real cluster, the pages do not act on the hosts yet, except for one thing: they [plan a maintenance](https://sckyzo.github.io/bluebanquise-ui/use/#planned-maintenances), and BBUI runs it at its time. [What works on a live site](https://sckyzo.github.io/bluebanquise-ui/install/live-site/) has the details.

A host out of production, with the steps to bring it back:

<a href="https://sckyzo.github.io/bluebanquise-ui/use/#a-hosts-page">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://sckyzo.github.io/bluebanquise-ui/images/readme/host-dark.png">
    <img alt="The page of g042, out of production, with the steps to bring it back" src="https://sckyzo.github.io/bluebanquise-ui/images/readme/host-light.png">
  </picture>
</a>

What needs someone, and who is on it:

<a href="https://sckyzo.github.io/bluebanquise-ui/use/#operations">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://sckyzo.github.io/bluebanquise-ui/images/readme/operations-dark.png">
    <img alt="Operations, on the Now tab, with the panel of an issue open beside the list" src="https://sckyzo.github.io/bluebanquise-ui/images/readme/operations-light.png">
  </picture>
</a>

## Try the demo

**[Try it online](https://sckyzo.github.io/bluebanquise-ui/demo/)**, with nothing to install. Click a name on the login page, then "Log in". The cluster runs in your browser: you have one of your own, and nothing you do leaves it.

To run it on your machine, you need Docker:

```bash
docker run --rm --read-only --tmpfs /tmp -p 127.0.0.1:8080:8080 ghcr.io/sckyzo/bluebanquise-ui:latest
```

Then open <http://localhost:8080/?director=1>. The panel at the bottom right, the Director, breaks things for you: pick "GPU failure on g042", then "Start". [The demo and its Director](https://sckyzo.github.io/bluebanquise-ui/use/demo/) has the other scenarios.

The demo touches nothing real, and a reload puts the cluster back as it was. `Ctrl` + `C` in the terminal stops it.

## Install it on a site

BBUI is one container, behind the Apache that already serves BlueBanquise's web pages in https. People log in with the accounts they have there. Alertmanager and Prometheus are required, Loki and Slurm are not. BBUI reads these tools, and acts on the cluster in one case: a planned maintenance, through the Slurm and Supervision packs. What your team writes goes to a database of its own, a SQLite file unless you choose PostgreSQL.

Check first [what your site needs](https://sckyzo.github.io/bluebanquise-ui/install/requirements/), then [start BBUI](https://sckyzo.github.io/bluebanquise-ui/install/start/).

## Documentation

The documentation is at <https://sckyzo.github.io/bluebanquise-ui/>:

- [Use](https://sckyzo.github.io/bluebanquise-ui/use/): the screens, what the states mean, the shortcuts.
- [Install](https://sckyzo.github.io/bluebanquise-ui/install/requirements/) and [run](https://sckyzo.github.io/bluebanquise-ui/run/logins/): from the first start to backups and upgrades.
- [Configure](https://sckyzo.github.io/bluebanquise-ui/configure/): the variables, and the names your site uses.
- [Scripts](https://sckyzo.github.io/bluebanquise-ui/scripts/): write notes and repairs from your own tools.
- [Develop](https://sckyzo.github.io/bluebanquise-ui/develop/): how BBUI is built, its tests, and its lab, a simulated site.

The [changelog](CHANGELOG.md) says what each version brings, and what to do to upgrade.

## Contributing

Everything runs in containers. With `docker`, `make`, `git` and `flock` (from util-linux) on your machine:

```bash
make build-image install   # once
make check                 # before each commit
```

[Get started](https://sckyzo.github.io/bluebanquise-ui/develop/) says how to send a change, and the [issues](https://github.com/SckyzO/bluebanquise-ui/issues) what is planned.

## License

MIT, see [LICENSE](LICENSE). The image also holds other people's packages and fonts, each under its own license: their texts are in `/app/dist/licenses.txt` and `/app/dist-server/licenses.txt`. The fonts of the wiki, in `wiki/fonts/`, are under the SIL Open Font License.

A line to try the CI.
