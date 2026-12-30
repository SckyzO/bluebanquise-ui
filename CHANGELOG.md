# Changelog

What each version changes for the people who run BlueBanquise UI (BBUI) and for those who use it. [Upgrade and go back](https://sckyzo.github.io/bluebanquise-ui/run/upgrade/) has the commands.

## 0.3.1 (2026-12-30)

0.3.0 with a newer Node.js, which fixes a critical fault. Nothing else changes.

### Fixed

- **[CVE-2026-143945](https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability), in Node.js.** Malformed JSON sent to the server could crash it, or run code in it. 0.2.0 and 0.3.0 have the fault: upgrade, there is no other way to avoid it. On a real site, BBUI reads the JSON of a request only from an operator or an admin, once they are logged in, but it also reads the answers of the packs, Alertmanager and slurmrestd. The demo reads no JSON from its visitors.

### To upgrade from 0.3.0

Get the new image, or build it again from `v0.3.1`, then remove the container and create it again: one that keeps running keeps the old Node.js. The database does not change. From 0.2.0, follow the steps of 0.3.0 below.

## 0.3.0 (2026-12-29)

On a real site, your team can now write in BBUI, and the pages show the logs and the Slurm jobs.

### New

- **Say who is on a problem.** An operator takes an issue, comments on it, and writes notes and repairs on the hosts. In 0.2.0, only scripts could.
- **Logs.** Give BBUI [the address of Loki](https://sckyzo.github.io/bluebanquise-ui/configure/variables/), and operators read and follow the logs of the cluster or of one host, and see who did what in the packs.
- **Slurm jobs.** [Connect slurmrestd](https://sckyzo.github.io/bluebanquise-ui/install/slurmrestd/), and operators see the running and pending jobs, and those of each host.
- **Why a host is not OK, and since when,** in the list of hosts. Check several hosts there to add a note to all of them.
- **Add a probe** prepares the lines to copy into your inventory. BBUI does not write there itself.
- **Remove text…** lets an admin take a password out of a note. [Change the password too](https://sckyzo.github.io/bluebanquise-ui/run/remove-a-secret/).
- **Log out,** in the user menu. It logs you out of the packs too.
- **A [documentation site](https://sckyzo.github.io/bluebanquise-ui/)**, from the installation to the scripts.

BBUI does not act on the cluster yet: it sends no probe, drain or power command on a real site. See [what works on a live site](https://sckyzo.github.io/bluebanquise-ui/install/live-site/).

### Changed

- On the Slurm map, with the default colors, a node that works is green and a free one is blue.
- After ten failed logins in five minutes from one IP address, BBUI refuses every login from it for a while, even with the right password.
- A viewer no longer gets the comment and the author of a silence.
- Charts ask Prometheus every 15 seconds instead of 5, and every minute for the power of the hosts.
- A node that you have just resumed in Slurm shows Resuming until it answers, not Down.

### Fixed

- When Alertmanager restarts, BBUI no longer notifies you again of the alerts you already know.
- In Slurm, a drained node that you power off stays Drained, with its reason. It used to turn Down.
- Operations gives an issue the age of its first sign, not of its last alert.

### To upgrade from 0.2.0

1. **Back up the database.** It changes at the first start, and 0.2.0 cannot open it after that. With SQLite, BBUI also makes a copy first. With PostgreSQL, your `pg_dump` is the only one.
2. **If you set `BBUI_EXPLORE_URL`,** give [`logs.datasource`](https://sckyzo.github.io/bluebanquise-ui/configure/names/#logs) in [a template of `config.json`](https://sckyzo.github.io/bluebanquise-ui/configure/#use-a-template). Without it, the links that open the logs in Grafana Explore are gone.
3. **Check [`BBUI_PACKS_URL`](https://sckyzo.github.io/bluebanquise-ui/install/packs/#check-it).** BBUI needs the right address of the packs each time somebody writes on a page.
4. **If BBUI listens on another address than `127.0.0.1`,** set [`BBUI_TRUSTED_PROXY`](https://sckyzo.github.io/bluebanquise-ui/run/logins/#tell-bbui-which-proxy-to-trust). Until then, failed logins are not limited.
5. **Look for scripts with an old password.** They would now keep everyone at the same address out. Behind a load balancer, that is [everybody](https://sckyzo.github.io/bluebanquise-ui/run/logins/#with-a-load-balancer).

The rest of your settings stays as it is. [From v0.2.0](https://sckyzo.github.io/bluebanquise-ui/run/upgrade/#from-v020) has the details, and what changes for scripts.

## 0.2.0 (2026-12-27)

The first version for a real site. With `BBUI_MODE=live`, BBUI shows your own cluster, behind the login of the packs. Without it, you get the demo.

- A real site has the hosts, the state the packs give them, the alerts and the charts. Notes, claims and the logbook are open to scripts, in a SQLite or PostgreSQL database.
- New pages: Hosts, Operations, Profile and Settings. On a real site, Operations has only the list of what needs someone. The journal and the planned maintenances are in the demo.
- The page of a host is new, with the steps back to production and its GPUs.
- To upgrade: if you mount your own template, move it from `/etc/nginx/templates/` to `/etc/bluebanquise-ui/`. The old path still works, for now.

## 0.1.1 (2026-12-12)

- A viewer no longer has links to Loki, whose logs are for operators.
- After an upgrade, the browser downloads less.

## 0.1.0 (2026-12-12)

The first version: a demo on a simulated cluster of 488 hosts, in your browser. It has the cluster map, a page for each host, Slurm, the alerts and the logs, and scenarios to play.
