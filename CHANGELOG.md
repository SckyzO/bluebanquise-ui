# Changelog

What each version changes for the people who run BlueBanquise UI (BBUI) and for those who use it. [Upgrade and go back](https://sckyzo.github.io/bluebanquise-ui/run/upgrade/) has the commands.

## 0.4.0 (2027-01-02)

On a real site, BBUI now does some of the work: it ends the claims, and it runs the maintenances you plan. The Overview is new.

**The tiles of the Overview take the color of their state as soon as you upgrade.** To keep them plain, set [`overview.tilesColor`](https://sckyzo.github.io/bluebanquise-ui/configure/tiles/#how-the-first-row-starts) to `alerts` or `none`. Each person can also change it with "Display".

### New

- **Planned maintenances.** Say which nodes, why and when, in Operations or from a script. At those times, BBUI drains the nodes, puts them in maintenance, then checks them and brings them back, with no page open. It needs [an account on the packs](https://sckyzo.github.io/bluebanquise-ui/install/packs/#let-bbui-end-the-claims).
- **Claims end by themselves** once the nodes are back in production, with the same account.
- **A new Overview.** What needs someone comes first, then the nodes in production, the jobs, the load and the power, and what happened in the last 24 hours. "Display" changes what is on the page and how it looks, for you alone.
- **The state of the services,** in one word at the top of the Overview. The bell says when one stops answering and when it is back. When BBUI itself does not answer, the pages say so and blame no service. With Prometheus, the window of the services shows the last 24 hours of each one you [name the job of](https://sckyzo.github.io/bluebanquise-ui/configure/tiles/#the-history-of-the-services). An operator can also see there the system services of your management nodes, such as `slurmctld`, once you [name these nodes](https://sckyzo.github.io/bluebanquise-ui/configure/tiles/#the-services-of-the-management-nodes).
- **Views for small and large clusters,** from 20 to 10,000 hosts and more: a tile per host, a mark per host, or a tile per rack. [`maps`](https://sckyzo.github.io/bluebanquise-ui/configure/look/#the-map-of-the-cluster) says how yours starts.
- **Alerts by cause.** A rack that is down is one line, and so are its alerts.
- **Add a probe** tries a Prometheus query on your hosts before you copy its lines, and helps you write a script of your own.
- **When lines of the logs may be missing** after an outage of Loki, the page says from when to when.
- **The tiles follow the style of the node map.** With a style other than BlueBanquise, they take its colors, and a shape tells the state too. The stages and the ages of Operations take its colors as well.
- **Choose what the Overview shows.** ["Display"](https://sckyzo.github.io/bluebanquise-ui/use/#the-display-button) opens a drawer where each person adds, removes and moves the widgets, and hides the map. [`overview.map` and `overview.widgets`](https://sckyzo.github.io/bluebanquise-ui/configure/tiles/#the-map-and-the-widgets) set what your site starts with.
- **Six more widgets for the Overview:** the Slurm queue, the planned maintenances, your nodes, the health of your racks, these two in one, and [how full your file systems are](https://sckyzo.github.io/bluebanquise-ui/configure/tiles/#storage), once you have written the Prometheus expression for it. None is on the page until you or your site [put it there](https://sckyzo.github.io/bluebanquise-ui/use/#the-widgets). Some have two forms, which [`overview.forms`](https://sckyzo.github.io/bluebanquise-ui/configure/tiles/#the-map-and-the-widgets) sets for your site.
- **The demo online,** at <https://sckyzo.github.io/bluebanquise-ui/demo/>, with nothing to install. It opens on a login page, and you [change role by changing account](https://sckyzo.github.io/bluebanquise-ui/use/demo/#open-it-on-a-login-page). In the image, `BBUI_DEMO_LOGIN=yes` opens the demo on that page. It is off by default, and a real site does not have it.
- **A guide for each task** in the documentation, with pictures: [take an issue](https://sckyzo.github.io/bluebanquise-ui/use/take-an-issue/), plan a maintenance, search the logs, add a probe, and more.

Apart from the planned maintenances, BBUI still does not act on the cluster: its pages send no probe, drain or power command on a real site. See [what works on a live site](https://sckyzo.github.io/bluebanquise-ui/install/live-site/).

### Changed

- A group of the inventory called `rack1` or `rack-r05` is now a rack, as `rack_r05` was, and one called `iceberg2` an island. If yours have other names, [say which](https://sckyzo.github.io/bluebanquise-ui/configure/names/#racks-and-islands).
- In Operations, a whole rack that fails has a row of its own.
- A page shows its data about a second sooner. On a site of 10,000 hosts, a page left open uses less than half the processor it did.
- In the charts of the GPUs, click a name in the legend to hide its curve. The header of a table stays at the top of the page.
- With the keyboard, the ring around what has the focus stands apart from it, so it shows on a colored button too. On a phone, the open tab is in view as the page opens.
- In the dark themes, the number on a tab that is not open is easier to read.
- When a source is missing from the cluster map, the line under its title says so with a warning sign.
- The [documentation site](https://sckyzo.github.io/bluebanquise-ui/) now describes the last release.

### Fixed

- Past 5,000 failures, some had no age in Operations.
- A rack that fell just after a few other nodes was not named.
- A check that failed behind another one for more than a day could look new in Operations.
- "Open in Prometheus" gave a 404 with Prometheus 2.
- When another operator logged in on a page left open, "Mine" could show the claims of the one before for up to ten seconds.
- On a computer whose clock is wrong, the charts first showed another moment than now.

### To upgrade from 0.3.1

1. **Back up the database.** It changes at the first start, and 0.3.1 cannot open it after that. With SQLite, BBUI also makes a copy first. With PostgreSQL, your `pg_dump` is the only one.
2. **If several BBUI share a database, stop them all** before you start the first new one.
3. **Is there already an account called `bbui` in the packs?** This name is now for BBUI's own account: give the person another one.
4. **If you want the claims to end by themselves and the planned maintenances,** [make that account](https://sckyzo.github.io/bluebanquise-ui/install/packs/#let-bbui-end-the-claims). Without it, both stay off, and BBUI says so in its log.

Your settings stay as they are. [From v0.3.1](https://sckyzo.github.io/bluebanquise-ui/run/upgrade/#from-v031) has the details, and what changes for scripts.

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
