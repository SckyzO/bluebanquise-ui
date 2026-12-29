# Changelog

What each version changes for the people who run BlueBanquise UI (BBUI) and for those who use it. [Upgrade and go back](https://sckyzo.github.io/bluebanquise-ui/run/upgrade/) has the commands.

## 0.3.0 (2026-12-29)

On a real site, your team can now write in BBUI, and the pages show the logs and the Slurm jobs.

### New

- **Say who is on a problem.** An operator takes an issue, comments on it, and writes notes and repairs on the hosts. In 0.2.0, only scripts could.
- **Logs.** With Loki, operators read and follow the logs of the cluster or of one host, and see who did what in the packs.
- **Slurm jobs.** With slurmrestd, operators see the running and pending jobs, and those of each host.
- **Why a host is not OK, and since when,** in the list of hosts. Check several hosts there to add a note to all of them.
- **Add a probe** prepares the lines to copy into your inventory. BBUI does not write there itself.
- **Remove text…** lets an admin take a password out of a note.
- **Log out,** in the user menu.
- **A [documentation site](https://sckyzo.github.io/bluebanquise-ui/)**, from the installation to the scripts.

BBUI does not act on the cluster yet: it sends no probe, drain or power command on a real site. See [what works on a live site](https://sckyzo.github.io/bluebanquise-ui/install/live-site/).

### Changed

- On the Slurm map, with the default colors, a node that works is green and a free one is blue.
- After ten failed logins in five minutes, an address has to wait, even with the right password.
- A viewer no longer gets the comment and the author of a silence.
- Charts ask Prometheus every 15 seconds instead of 5, so it has less to answer.

### Fixed

- When Alertmanager restarts, BBUI no longer notifies you again of the alerts you already know.
- A drained node that you power off stays Drained, with its reason. It used to turn Down.
- Operations gives an issue the age of its first sign, not of its last alert.

### To upgrade from 0.2.0

1. **Back up the database.** It changes at the first start, and 0.2.0 cannot open it after that. With SQLite, BBUI also makes a copy first. With PostgreSQL, your `pg_dump` is the only one.
2. **If you set `BBUI_EXPLORE_URL`,** give [`logs.datasource`](https://sckyzo.github.io/bluebanquise-ui/configure/names/#logs) in [a template of `config.json`](https://sckyzo.github.io/bluebanquise-ui/configure/#use-a-template). Without it, the links that open the logs in Grafana Explore are gone.
3. **If BBUI listens on another address than `127.0.0.1`,** set [`BBUI_TRUSTED_PROXY`](https://sckyzo.github.io/bluebanquise-ui/run/logins/#tell-bbui-which-proxy-to-trust). Until then, failed logins are not limited.
4. **Look for scripts with an old password.** They would now keep everyone at the same address out. Behind a load balancer, that is [everybody](https://sckyzo.github.io/bluebanquise-ui/run/logins/#with-a-load-balancer).

The rest of your settings stays as it is. [From v0.2.0](https://sckyzo.github.io/bluebanquise-ui/run/upgrade/#from-v020) has the details, and what changes for scripts.

## 0.2.0 (2026-12-27)

The first version for a real site. With `BBUI_MODE=live`, BBUI shows your own cluster, behind the login of the packs. Without it, you get the demo.

- A real site has the hosts, the state the packs give them, the alerts and the charts. Notes, claims and the logbook are open to scripts, in a SQLite or PostgreSQL database.
- New pages: Hosts, Operations (what needs someone, the journal, the planned maintenances), Profile and Settings. A real site does not have the planned maintenances yet.
- A new page for each host, with the steps back to production, its GPUs and its journal.
- To upgrade: if you mount your own template, move it from `/etc/nginx/templates/` to `/etc/bluebanquise-ui/`. The old path still works, for now.

## 0.1.1 (2026-12-12)

- A viewer no longer has links to Loki, whose logs are for operators.
- After an upgrade, the browser downloads less.

## 0.1.0 (2026-12-12)

The first version: a demo on a simulated cluster of 488 hosts, in your browser. It has the cluster map, a page for each host, Slurm, the alerts and the logs, and scenarios to play.
