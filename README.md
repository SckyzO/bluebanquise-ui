# bluebanquise-ui

One pane over a BlueBanquise cluster. It puts what the packs know (Supervision, Operation, Slurm) next to the alerts of Alertmanager, a few metrics from Prometheus and the logs from Loki, with the actions that go with them: probe, acknowledge, maintenance, drain, power.

It does not replace Grafana, Alertmanager or Loki. It shows what matters now and links to those tools, host prefilled, for the deep dive.

This is a proof of concept. By default it is a demo: it runs on a simulated 488-host cluster, in the browser, and reloading the page resets the cluster. The data layer follows the real API formats, so real sources can replace the simulator. That has started: [live mode](#live-mode) puts the UI on a real site, behind the site's login, and shows what its packs say of the hosts, with its alerts, its metrics, its logs and its Slurm jobs, the page of each host, what needs someone now, and what the team writes in BBUI: who is on what, notes and repairs.

Screens, as the demo has them:

- **Overview**: the cluster map and the KPIs, the firing alerts, an event feed and one tile per source. Recent actions shows 5, 10 or 20 rows, 10 by default; the choice is kept with the preferences.
  - The CPU allocated, GPU allocated and Power state tiles follow the time range and the Pause of the page. The GPU tile is hidden on a cluster with no GPU.
  - A tile, the Cluster power chart or a Slurm tile whose expression in Settings is not the default says "Simulated", and its help shows the expression.
  - Under the KPIs, one line gives the news since your last visit, in the words and with the links of the Operations band, and four tiles open Operations on what they count: the issues nobody is on, the maintenances, the nodes back in production today and the plans of the next 7 days. Each tile's number is the one Now or Planned shows. A viewer's Planned tile gives the nodes of the next plan, not its reason.
  - The firing alerts are listed most severe first, then newest. Each links to its detail on Alerts.
  - For an operator, each feed event links to its host.
  - Each source tile says, on a line under its title, whether its data still comes in: "Updated 12 seconds ago" while it is fresh, "Stale" with the age once it is older than three refresh intervals, "No data yet" when the source never answered. Hover or focus the time for the full time of the data. A pack's tile has an info mark after its title with its refresh period and version. A stale or silent source shows no state badge. None of it says anything about the state of the hosts.
- **Hosts**: every host, by state, group, rack and pack. For an operator, the page has two tabs.
  - **Hosts** lists the hosts, the ones that need a look first. Each row says the state of a host and, when it is not OK, for how long and why, in the words of Operations' Now. Then come its Supervision, power and Slurm states, its group and its rack. Chips pick the states, a search and the column filters narrow the list, and `?group=` keeps the hosts of one inventory group, with a tag that removes it. A Nodes field takes a node set, such as `c[001-032]`, and says so when the set does not read or names a host the inventory does not have, with the set the list still shows; a phone has no such field. An operator or an admin checks hosts, one by one or all those the filters keep with the box of the header, which a phone does not have, and gets Probe now, Power and Actions for them, with the dialogs, the reason and the result per node of the other pages. The selection stays through the filters, the sort, the pages, the Groups tab and an action, and a reload clears it. When the filters hide some of the selected hosts, the bar says how many, as an action takes them too. From 1024 px wide, the table scrolls in its own frame and the column names stay in view. Below 1600 px the Supervision column leaves, with its filter, and below 1400 px the group's too; the search still finds a host by both. On a phone each host is a card of two lines.
  - **Groups** lists the inventory groups that have a block in `bluebanquise_supervision_checks`, in merge order. Each row shows what the group sets by itself, before any merge: its probes with their arguments, the drift check, the on-fail action and the SSH user. Chips pick a kind (function, hardware, OS or custom), and a search covers the names of the groups and of the probes. A probe that some hosts could not check at their last pass says on how many. A click on a group lists its hosts. On a phone each group is a card. The list is read only. For an operator, **Add a probe** prepares one for the inventory. You pick a probe of the pack and where it goes, on inventory groups or on some hosts. The panel says how many hosts that is, whether a failure drains them in Slurm and which groups set the probe already, then gives the lines to copy. Above 16 hosts it asks for their number first. BBUI does not write to the inventory: you paste the lines and apply the `bluebanquise_supervision` role.
- **Host page**: one host. The header is the one every page has, the same on every section: the host's name, its groups, OS, rack and address, then the verdict as a badge (In production, Out of production: N to fix, or State unknown), in a colour that follows risk by default (`BBUI_HOST_VERDICT_COLOR`, also in Settings › Pages), a line that says why, who is on it, and Open in: icon buttons for Grafana, Loki, Prometheus and Alertmanager. It holds Probe now, Power and Actions (Supervision, Slurm and, for an admin, inventory) on its first line; the verdict, the why line, who is on it and Open in take a line of their own under them, Open in at its end. The four system tiles and a row of links to eight sections, nine on a host with GPUs, follow on every section, so the top stays in place from one section to another, each at its own URL (`/hosts/c017`, then `/hosts/c017/probes` and so on): Overview (the to-do card out of production, then the cards: three columns from 1880 px of content (probes and jobs; metrics, the GPUs card on a host with GPUs, and logs; the Journal and identity), two below, one on a phone), Probes, Metrics (with [the thresholds of the alert rules](#the-thresholds-of-a-hosts-charts) on memory and temperature), GPUs (a host with GPUs only: a table of each GPU now with its totals, then a chart per metric, one line per GPU, with the `ssh_check_gpu_nvidia` probe's threshold on the temperature; its link counts the GPUs in trouble), Jobs, Journal, Logs, Console and Inventory. Out of production, the next step and how far the way back has gone open every section but the Overview, which has the to-do card instead. The Journal merges the host's notes, its logbook and its events, newest first; the Overview card shows the last 24 h, and the Journal shows everything, with a filter. An old `?tab=` link still lands on its section. Notes, claims and the logbook are kept in the simulated BBUI store.
  - **Probes**: every check of the last pass, failed first, then those that were not checked, with its arguments and the output of one that did not pass. Beside the list, or under it on a narrow page, **Where the probes come from** shows the host's inventory groups in merge order: the probes, drift check, on-fail command and SSH user each one sets, the values that lost and the group that wins, then the result. Pointing at a group, or focusing its host count, lights its checks in the list; the count links to the hosts of the group. That card is read only. **Add a probe** opens the same panel as on Groups, on this host.
  - **I'm on it**: while the host has something to handle, or someone is on it, a line under the header says who. "I'm on it" claims the host, "I'm done" lets it go, and "Take over" takes someone else's claim after asking first. A claim ends on its own once the host is back in production with no alert firing.
  - **Actions**: every action that changes the host asks a reason, prefilled from the first thing left to handle, and the dialog then shows the result per node. The Actions menu has an **Alertmanager** group too: **Silence…** mutes one alert or every alert of the host for a while, or until its maintenance ends, and **Expire silence** ends the silences that match it. **Take out of production** (Actions menu) drains the node in Slurm, then starts maintenance: the next line or the card follows that run, not the dialog.
  - **Back to production**: while the host is out of production, a to-do card opens the Overview, under the row of section links, and folds the steps done into one line and lists the steps left (drain it in Slurm, write down what was done, probe, acknowledge the error, end maintenance, resume). Each step has its own button, or **Run the remaining steps** sends them in order, stops at the first one that fails, and can be stopped from the card or from the next line, on any section.
  - **Logbook**: the repairs of the node, each with what was done, the part, its serial and its ticket or RMA, who wrote it and when. It lives in the Journal, and is written from the Journal's add field with "Logbook entry". The first step of Back to production offers "Logbook entry…" too, where an entry counts as the written record, as a note does.
- **Operations**: what was done through BBUI. Its header holds Plan a maintenance and Add a note, which writes a note on a set of nodes such as `c[001-004]`. The Journal tab, after Now (below), lists every note, maintenance, logbook entry, action (Drain, Power reset, silences, claims) and removed text sent through BBUI, newest first, 25 to a page. Probe now is not written, since it changes nothing. A search covers the action, the text, the part, the serial, the ticket, the author and the nodes. Chips pick All, Notes, Maintenances, Logbook or Actions, and filters narrow it by period (90 days by default), node, group and person. All of it is in the URL. A viewer gets a lock, because notes and reasons are for operators.
  - **Now**, the tab that opens first: what needs someone, by stage (Detected, Taken, In maintenance, Back today), the unclaimed and the worst first. The stage counters filter the table, Mine, Unclaimed and a search narrow it, and Group by splits it by cause, person or rack, all in the URL. **Take it** claims the free nodes of an item, Take over… takes someone else's after asking, and Finish opens the host. The nodes of a row open their page, or their list on Hosts; a click elsewhere on it, or Enter, opens its **issue panel** beside the table, kept in the URL as `?issue=<node>`. The panel lists the item's nodes (cause, Slurm state, jobs, power, who holds each), what they have in common, and a thread of what was done on them since the issue began, or since a node failed when that is earlier, where a comment can be added. Probe now, Power and Actions act on the nodes checked in it, and an action takes the free nodes for you, except Probe now, Silence, Expire silence and Add note. A Back today row opens the same panel, with the time out, and its actions take nothing: its nodes are back in production. A band under the header says what changed since your last visit, until Mark as read.
  - **Planned**: the planned maintenances in a calendar colored by kind (Maintenance, Drain only, Update), in the zone of Profile, Time. It shows a week by default, kept in the URL, and a month or a day on demand; below `md`, a list of the next 7 days. A plan opens its panel: what it holds, its nodes and their state, its journal, and Cancel… while it is scheduled or End now… while it runs, each with a reason. **Plan a maintenance**, from the header or from an empty slot of the calendar, asks the kind, the nodes, a reason, the start and the end, when to drain and who intervenes, and refuses a node another plan holds at that time. At its times the plan drains the Slurm nodes and starts their maintenance, as `bbui`, then probes them at its end and brings back those whose checks pass, on its signed reason (a Drain only plan drains, then resumes). The others stay in maintenance and show in Now as "Plan ended: still fails" and the check, or "Plan ended: not checked" when no probe fails but the one that may have stopped the node could not be checked. A viewer sees the kind and the nodes of each plan, not its reason, and cannot plan, cancel or end a plan.
- **Slurm**: partitions, jobs and the nodes out of production. The KPIs include CPUs and GPUs allocated, and the GPU one is hidden on a cluster with no GPU. The nodes out of production say since when and for how long, each with its Resume. The jobs sort on every column and filter by user and partition, and a search finds one by its id, its name, its user or any of its nodes. The nodes of a job open the host, or their list on Hosts.
- **Alerts**: the simulated Alertmanager inhibits the BlueBanquiseHostError and NodeBMCUnreachable alerts of a host while its NodeDown fires. A click on an alert opens its detail in a side panel, with its labels, the silence actions for an operator and the alerts that share a rack, a group, a partition or a name. The panel is in the URL as `?alert=`. "Show all" next to each group of related alerts opens the list filtered on that label. A second tab, [Rules](#the-rules-tab), lists every alert rule Prometheus runs, for every role.
- **Logs**: Loki, with filters and a live view.
- **Profile** (user menu or command palette), for every role: six tabs, each at its own URL (`/profile?tab=`). Account has the photo (cropped to a square and kept in this browser only), the username and, in the demo, the role switch. Appearance applies the theme at once, with a button that opens the Customize drawer. Preferences hold Time, Notifications and Keyboard. Node map is your own node map style, Saved filters lists yours with Open, Rename and Delete, and Browser data resets your preferences and forgets the stored records. A tab switch asks nothing; leaving the page with an unsaved own style does.
- **Settings** (the admin's, from the bottom of the sidebar or the command palette): the site configuration in five tabs, General, Pages, Node map, Operations and Data & deployment, with Save and Discard in the page header. Anyone else who opens it lands on Profile, and an old link to a section lands on its tab.

## Quick start

The image is on GHCR as `ghcr.io/sckyzo/bluebanquise-ui`, tagged with each release (`v0.1.0` is the first) and `latest`.

The image runs as an unprivileged user and works with a read-only root filesystem. `/tmp` is the only path the demo needs writable; a live site also writes its [data directory](#the-database):

```bash
docker run --read-only --tmpfs /tmp -p 8080:8080 ghcr.io/sckyzo/bluebanquise-ui
```

Then open http://localhost:8080, or http://localhost:8080/?director=1 to have the [Director](#presenter-keys-and-the-director) open at load.

To build and run it from the sources instead, the host needs `docker` and `make`:

```bash
make run     # builds bluebanquise-ui:latest, runs it read-only on http://localhost:8080
```

`make run` binds to 127.0.0.1 and passes through the variables of the table below that are set in your shell, all but `BBUI_LISTEN`. It always runs the demo: it does not pass `BBUI_MODE` or the other variables of [live mode](#live-mode).

## Configuration

One image for every environment. It runs a small Node server that serves the app, `/healthz` and `/metrics` (request counts, Prometheus format; both outside the base path). It renders `/config.json` from these variables, in memory, so the root filesystem can stay read-only. The defaults are the demo's; [live mode](#live-mode) says what a real site gets for a variable that is not set.

| Variable                          | Meaning                                                                           | Default                          |
| --------------------------------- | --------------------------------------------------------------------------------- | -------------------------------- |
| `BBUI_CLUSTER_NAME`               | Cluster name shown in the topbar                                                  | `atlas`                          |
| `BBUI_GRAFANA_URL`                | Deep link to a Grafana dashboard                                                  | `http://mg1:3000/d/bb-node/node` |
| `BBUI_EXPLORE_URL`                | Deep link to Grafana Explore (logs)                                               | `http://mg1:3000/explore`        |
| `BBUI_ALERTMANAGER_URL`           | Deep link to Alertmanager                                                         | `http://mg1:9093`                |
| `BBUI_PROMETHEUS_URL`             | Deep link to Prometheus                                                           | `http://mg1:9090`                |
| `BBUI_THANOS_URL`                 | Deep link to Thanos Query                                                         | `http://mg1:10902`               |
| `BBUI_SLURM_PARTITIONS_LAYOUT`    | How the Slurm page shows partitions: `auto`, `cards` or `table`                   | `auto`                           |
| `BBUI_SLURM_PARTITIONS_CARDS_MAX` | With `auto`, the most partitions shown as cards; more than that, a table          | `4`                              |
| `BBUI_HOST_VERDICT_COLOR`         | The host page's verdict colour out of production: `risk`, `amber` or `worst`      | `risk`                           |
| `BBUI_NODE_MAP_PRESET`            | The node map style's preset: `bluebanquise`, `colorblind`, `contrast` or `shapes` | `bluebanquise`                   |
| `BBUI_BASE_PATH`                  | The path the UI is served under, for a reverse proxy that keeps the prefix        | `/`                              |
| `BBUI_LISTEN`                     | Address and port the server listens on (`make run` maps 8080 itself)              | `0.0.0.0:8080`                   |

```bash
docker run -p 8080:8080 -e BBUI_CLUSTER_NAME=zephyr ghcr.io/sckyzo/bluebanquise-ui
```

In the demo, an admin can change these values in Settings. The five tabs edit one draft: nothing is applied until Save, and while the draft differs from what is applied the page header shows "Unsaved changes" beside Discard and Save, and a dot marks each tab that holds a change. Switching tabs keeps the draft and asks nothing. Leaving the page or the browser, or switching the role, with unsaved changes asks first. Those overrides sit on top of the deployed `/config.json`, in that browser only: after you change `BBUI_CLUSTER_NAME` and restart, a browser that still holds an override for the name keeps showing the override. "Back to the deployed config" asks first, then clears them; the data sources stay. "Download config.json" writes the values in use, and waits while a draft is open. The image does not read an edited file back, so copy the values of the other keys into the `BBUI_*` variables above and restart the container, which renders `/config.json` again at start. The `kpis` are the exception: the downloaded `config.json` is already a valid template, and you can mount it as one (see Tile expressions below). Two catches. A literal `${BBUI_...}` in an expression would be substituted. And the downloaded file holds `clusterName`, `links`, `slurm` and `hosts` as plain values, not as `${BBUI_...}`, so once you mount it the `BBUI_*` variables no longer apply to them: edit those back to `${BBUI_...}` in the template if you still want them. The same goes for `nodeMapStyle`: the file holds the preset as a plain value, so a mounted download ignores `BBUI_NODE_MAP_PRESET`.

Values must not contain `"` or `\`. They are substituted into JSON as they are: a `"` makes `config.json` invalid, and the app then falls back to the defaults and shows a warning banner. The same banner appears for a value that is not an http(s) URL; only that field falls back. An unknown `slurm.partitionsLayout`, or a `slurm.partitionsCardsMax` that is not a positive integer, shows the banner too and falls back to the default for that key. An unknown key under `kpis`, `links`, `slurm`, `hosts`, `alerts`, `operations`, `customLinks` or `nodeMapStyle` shows the banner too, and is ignored, except under `customLinks`, where the entry is left out whole.

### Node map style

How the maps, their legends, the partition bars and the host badges draw each state: a color, a fill and a shape per state. Four presets, set by `BBUI_NODE_MAP_PRESET`:

- `bluebanquise`: the default.
- `colorblind`: blue and orange in place of green and red, occupancy in one color told by its fill.
- `contrast`: gray for what is fine, color only for what needs a look.
- `shapes`: everything in gray, the fill and the shape carry the state.

Every preset tells the states of a layer apart by more than color. `config.json` takes a `nodeMapStyle` key: the preset, and optionally edits to single states, written with the public ids below.

```json
"nodeMapStyle": {
  "preset": "colorblind",
  "states": { "slurm": { "mix": { "intent": "teal", "fill": "half", "shape": "square" } } }
}
```

- Layers: `federated`, `supervision`, `power`, `slurm`, `alerts`.
- States: `federated` and `supervision` have `ok`, `error`, `maintenance`, `unknown`; `power` has `on`, `off`, `bmc`, `unknown`; `slurm` has `idle`, `mix`, `alloc`, `resuming`, `drain`, `down`, `unknown`, `none`; `alerts` has `critical`, `warning`, `none`.
- A look is `intent` (`success`, `warning`, `danger`, `info`, `neutral`, `teal`, `violet`, `orange`, `pink` or `indigo`), `fill` (`solid`, `hatched`, `half`, `hollow` or `dashed`) and `shape` (`square`, `diamond` or `circle`). Any part left out takes the preset's.

A bad value shows the banner and takes the preset's value for that part. Two states of a layer drawn the same cannot be refused in a deployed file: the banner names them ("nodeMapStyle draws Mixed and Allocated the same.") and the map draws them as written.

There is no `BBUI_*` variable for the edits. Deploy them by mounting a template at `/etc/bluebanquise-ui/config.json.template`, as for `kpis`, with the `nodeMapStyle` object written in it. In the demo, an admin's override replaces the deployed style whole, in that browser only.

Each person can pick their own style in Profile, Node map. It is kept in this browser, and once saved the admin's changes to the site style no longer reach it; "Site style" goes back to following them.

### Tile expressions

`config.json` also takes a `kpis` object: the PromQL behind the tiles that come from Prometheus: the CPU, GPU and Power state tiles of the Overview, its Cluster power chart (`clusterPower`), and the CPUs and GPUs allocated tiles of the Slurm page. Each is a string of 1 to 1000 characters, trimmed; a blank, a non-string or a longer one shows the warning banner and falls back to the default for that key.

| Key            | Default                                         |
| -------------- | ----------------------------------------------- |
| `cpuAllocated` | `sum(slurm_cpus_alloc) / sum(slurm_cpus_total)` |
| `gpuAllocated` | `sum(slurm_gpus_alloc) / sum(slurm_gpus_total)` |
| `clusterPower` | `sum(ipmi_dcmi_power_consumption_watts)`        |

There is no `BBUI_*` variable for them: a PromQL label matcher carries double quotes, and the image substitutes variables into the JSON as they are. A deployment sets `kpis` by mounting its own template at `/etc/bluebanquise-ui/config.json.template`, with each quote written as `\"` and each backslash as `\\` (a PromQL regex such as `\\.` is `\\\\.` in the JSON). The server renders it in memory, and it still substitutes the `BBUI_*` variables you write in it. The old nginx path, `/etc/nginx/templates/config.json.template`, still works for two releases, with a warning line in the log:

```json
{ "clusterName": "${BBUI_CLUSTER_NAME}", "kpis": { "gpuAllocated": "avg(gpu_util{job=\"dcgm\"})" } }
```

```bash
docker run --read-only --tmpfs /tmp -p 8080:8080 \
  -v "$PWD/config.json.template:/etc/bluebanquise-ui/config.json.template:ro" \
  ghcr.io/sckyzo/bluebanquise-ui
```

Your template replaces the whole file, so copy the other keys from `docker/config.json.template` into it. The demo answers the default expressions only; Settings shows them for an admin, and "Download config.json" writes them.

### The alert that says a host is down

`config.json` also takes an `alerts` object. Its `hostDown` key holds the Prometheus matchers of the alert that means "this host is down". On the Operations page, that alert names the issue of its node before a failed check does, as "Node down", or "Rack r05 is down" for most of a rack, and the Silence dialog says whether it still notifies. Set it when your rules name that alert otherwise.

| Key        | Default                |
| ---------- | ---------------------- |
| `hostDown` | `alertname="NodeDown"` |

The value is what goes between the braces of a PromQL selector: one or more matchers, separated by commas, which must all hold. The operators are `=`, `!=`, `=~` and `!~`. As in Prometheus, a regex must match the whole label, and a label the alert does not have reads as empty. Values go in double quotes, where `\\` is a backslash, `\"` a quote and `\n` a line feed. Text that does not parse, or a regex that does not compile, shows the warning banner, and the default applies.

The browser's regex engine reads the pattern, not Prometheus' own. A form it does not know is refused with the banner, even if Prometheus takes it: POSIX classes such as `[[:alpha:]]`, `\A` and `\z`, a leading `(?i)`, or a backslash before a character that needs none, as in `node\-down`.

There is no `BBUI_*` variable for it: a deployment sets `alerts` in its own template, mounted as for `kpis` above, with each quote written as `\"` and each backslash as `\\`. Settings has no field for it, but "Download config.json" writes the value in use, and on a live site Settings shows it. With two matchers, for two alert names and the node exporters only:

<!-- prettier-ignore -->
```jsonc
{
  "clusterName": "${BBUI_CLUSTER_NAME}",
  // The other keys of docker/config.json.template stay, as they are.
  "alerts": { "hostDown": "alertname=~\"HostInstanceDown|DemoHostDown\", job=~\".+_node_exporter\"" }
}
```

### The Slurm server's time zone

On a live site, Slurm gives the time of a node's drain reason in the local time of its server, with no zone. `slurm.timeZone` names that zone, such as `Europe/Paris`. When it is not set, BBUI reads the time in the zone of the browser, and the age of a drain is wrong for whoever sits in another one. A name that is not a time zone shows the warning banner.

There is no `BBUI_*` variable for it: a deployment sets it in its own template, mounted as for `kpis` above. Settings has no field for it, but "Download config.json" writes the value in use, and on a live site Settings shows it. The demo does not use it.

<!-- prettier-ignore -->
```jsonc
{
  "clusterName": "${BBUI_CLUSTER_NAME}",
  // The other keys of docker/config.json.template stay, as they are.
  "slurm": { "partitionsLayout": "${BBUI_SLURM_PARTITIONS_LAYOUT}", "partitionsCardsMax": "${BBUI_SLURM_PARTITIONS_CARDS_MAX}", "timeZone": "Europe/Paris" }
}
```

### The logs of the site

BBUI writes its LogQL from these settings of `config.json`. The defaults are what the `loki` role of BlueBanquise ships, so a site that runs it has only the last two to look at:

| Key                 | Default          | What it sets                                                                                                                                                                        |
| ------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `logs.selector`     | `{job="syslog"}` | The streams BBUI reads. Loki wants at least one matcher that does not accept an empty value                                                                                         |
| `logs.labels.host`  | `host`           | The label that names the host                                                                                                                                                       |
| `logs.labels.unit`  | `app`            | The label that names the unit, or the program                                                                                                                                       |
| `logs.labels.level` | `level`          | The label of the level. BBUI reads the long and the short names of syslog, `fatal` and `trace`, in any case                                                                         |
| `logs.labels.group` | none             | The label of the function group, if your agent sets one. Without it, BBUI filters a group by the names of its hosts, at most about 2800 of 5 characters, fewer when they are longer |
| `logs.datasource`   | none             | The uid of Loki in your Grafana. Without it, a live site has no link from the logs to Explore. The demo has `loki`                                                                  |

A wrong value shows the warning banner, and the default applies. The demo's own log lines carry the default labels, whatever these keys say. There is no `BBUI_*` variable for them, and no field in Settings: a deployment sets them in its own template, mounted as for `kpis` above, and "Download config.json" writes the values in use. On a live site, Settings shows them.

<!-- prettier-ignore -->
```jsonc
{
  "clusterName": "${BBUI_CLUSTER_NAME}",
  // The other keys of docker/config.json.template stay, as they are.
  "logs": { "selector": "{job=\"journal\"}", "labels": { "unit": "unit", "group": "fn" }, "datasource": "P8E80F9AEF21F6940" }
}
```

### Which host an alert is about

BBUI looks for the host of an alert in its labels: `host`, then `node`, then `instance` without its port. When `instance` is the name of a BMC, the host is the one the BMC belongs to. A name that is not in the inventory is no host, and the alert then counts for the whole cluster. Four keys of `config.json` change this for a site that labels its alerts otherwise:

| Key                  | Default            | What it sets                                                                                                                                                                             |
| -------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hosts.labels`       | `["host", "node"]` | The labels that name the host, in order: the first one the alert has decides. `instance` comes after them                                                                                |
| `hosts.bmcName`      | `{host}-bmc`       | How `instance` names a BMC, with `{host}` once, where the host's name goes, and no colon                                                                                                 |
| `alerts.ignore`      | none               | The alerts BBUI leaves out of its lists, counts and notifications: Prometheus matchers, written as `hostDown` is above. A host's charts and the Rules tab say "Ignored by BBUI" for them |
| `alerts.clusterWide` | `[]`               | The names of the alerts that are about no host, though a label names the machine that measures                                                                                           |

A wrong value shows the warning banner, and the default applies. The demo reads its simulated alerts with the defaults, whatever these keys say. There is no `BBUI_*` variable for them, and no field in Settings: a deployment sets them in its own template, mounted as for `kpis` above, and "Download config.json" writes the values in use. On a live site, Settings shows them.

<!-- prettier-ignore -->
```jsonc
{
  "clusterName": "${BBUI_CLUSTER_NAME}",
  // The other keys of docker/config.json.template stay, as they are.
  "hosts": { "verdictColor": "${BBUI_HOST_VERDICT_COLOR}", "labels": ["nodename"], "bmcName": "bmc-{host}" },
  "alerts": { "ignore": "alertname=\"Watchdog\"", "clusterWide": ["SlurmJobsPendingHigh"] }
}
```

### The thresholds of a host's charts

The Memory and Temperature charts of a host, and their tiles on its Overview, draw the thresholds of the alert rules your Prometheus runs: amber for a warning, red for a critical one. The tooltip of a chart or a tile lists them under the value; the GPU temperature chart does the same with its probe's threshold. BBUI reads the rules every minute while one of these charts, or [the Rules tab](#the-rules-tab), is open. No threshold is written in BBUI, and there is none to set in it: change the rule, and the line follows. In the demo, the rules are the simulator's.

BBUI knows three series. A rule draws a line when it compares one of them, with or without matchers, to a number:

| Series                                   | Chart       | Comparison  | Line at              |
| ---------------------------------------- | ----------- | ----------- | -------------------- |
| `instance:node_memory_used:percent`      | Memory used | `>` or `>=` | the number           |
| `instance:node_memory_available:percent` | Memory used | `<` or `<=` | 100 minus the number |
| `node_hwmon_temp_celsius`                | Temperature | `>` or `>=` | the number           |

For example, `instance:node_memory_available:percent{fn!="fn_compute"} < 10` draws a line at 90 %, on the hosts its matchers keep. A rule written another way has no line: one that computes the percentage itself, or that joins two conditions with `and`. An `info` rule has none either. A rule with no `severity` label, or with a value other than `critical`, `warning` and `info`, counts as a warning.

BBUI asks Prometheus which of these rules cover the host, by the labels of [the section above](#which-host-an-alert-is-about). When two rules of the same severity cover it, the line is the lowest.

The Temperature chart draws the hottest sensor of the host. When a rule leaves that sensor out, the value can turn amber or red with no alert.

In the Metrics section, a text beside the min, average and max names the rule, with a link to its row in the Rules tab, and says where its alert stands on this host, for example "Pending HostOutOfMemory, warning, fires in 2 min". Three other texts can stand there:

- **"No alert threshold to draw for this host"**: no rule that BBUI can draw covers it.
- **"Thresholds unknown: Prometheus did not give its rules"**: the rules never answered, or Prometheus did not say which ones cover the host. The chart has no line and the value no colour.
- **"…, alert state unknown"**, after the rule and its delay: BBUI has no recent answer about the alerts, or Prometheus cannot evaluate one of the rules, or has not done it yet. The lines stay.

An alert that `alerts.ignore` leaves out still has its text there, with the badge "Ignored by BBUI".

### The Rules tab

The Rules tab of Alerts (`/alerts?tab=rules`) lists the alert rules your Prometheus runs, those that draw no line too. It is read only: to change a rule, change its file. Rules of the same name share a row, so a warning and a critical stand side by side.

- **Thresholds and Measure**: the rule's expression in two parts, when it compares one thing to a number. Any other expression is written whole, with the severity alone under Thresholds.
- **Fires after** is the rule's `for`, and **Then held** its `keep_firing_for`.
- **Now** says on how many hosts the rule fires, and which ones. A host counts once, even with several alerts of the rule, and an alert that is about no host adds one. When nothing fires, it counts the pending alerts the same way, then the silenced ones, then the inhibited ones. A click leads to the alerts of the rule. From 1600 px, the hosts have a column of their own, **Nodes**, which opens their page or their list on Hosts.

Four other words can stand under Now:

- **"Quiet"**: Prometheus evaluated the rule, and it has no alert.
- **"Unknown"**: BBUI has no recent answer about the alerts, or Prometheus has not evaluated the rule yet.
- **"Ignored by BBUI"**: `alerts.ignore` leaves its alerts out. It also stands when that leaves out only some of the rule's alerts and the rule has no other now.
- **"Error"**: Prometheus cannot evaluate the rule. Its message shows on hover and on keyboard focus. The alerts of the rule, and those of the other rules of its name, do not show under Now; if one of them fires, the row is still under the "Firing now" chip.

"Firing now" has no count while BBUI does not know every rule that fires: it has no recent answer about the alerts, or Prometheus has not evaluated every rule yet.

When Prometheus stops giving its rules, the last ones stay, with their age.

### Operations thresholds

`config.json` also takes an `operations` object: the five thresholds of the Operations page. Each is a whole number, as a JSON number or as a string of digits (what a template writes with `"${VAR}"`). One outside its range, or not a number, shows the warning banner and falls back to the default for that key. An amber age that is not below the red one does the same for both ages.

| Key                | Default | Range                        | What it sets                                                         |
| ------------------ | ------- | ---------------------------- | -------------------------------------------------------------------- |
| `stormWindowMin`   | `5`     | 1 to 60                      | Minutes within which nodes with the same cause are grouped           |
| `stormRackPercent` | `75`    | 50 to 99                     | Share of a rack, in percent, past which a group is named by its rack |
| `ageAmberMin`      | `30`    | 1 to 1440, below the red one | Age, in minutes, at which an item turns amber                        |
| `ageRedMin`        | `120`   | 2 to 2880                    | Age, in minutes, at which an item turns red                          |
| `noUpdateMin`      | `120`   | 10 to 2880                   | Minutes without an update after which an item is flagged             |

There is no `BBUI_*` variable for them: a deployment sets `operations` in its own template, mounted as for `kpis` above, and in the demo an admin can change them in Settings, Operations, then download the file.

<!-- prettier-ignore -->
```jsonc
{
  "clusterName": "${BBUI_CLUSTER_NAME}",
  // The other keys of docker/config.json.template stay, as they are.
  "operations": { "stormWindowMin": 10, "ageRedMin": "240" }
}
```

### Custom links

`config.json` also takes a `customLinks` list: more links for the Tools of the sidebar, after the five services. Each is a `name` (1 to 40 characters), a `url` (`http` or `https` only) and, if you want them, an `icon` and `operatorsOnly: true`, which hides the link from viewers. It only hides it on screen: `config.json` is the same for everyone, so a viewer can still read the address there. These are the only keys an entry accepts. The `icon` is a [lucide](https://lucide.dev/icons/) icon name in kebab-case, such as `book-open`; with none, or one this build does not know, the link shows the `link` icon. There can be at most 20. A bad entry shows the warning banner and is left out.

There is no `BBUI_*` variable for them. Set them in your own template, mounted as for `kpis` above, or, in the demo, in Settings, General, where an admin adds and removes links under "Custom links", picks each one's icon (30 at hand, every lucide icon behind All icons) and then downloads the file. In the demo, a click shows a "Would open" toast, as the services do.

<!-- prettier-ignore -->
```jsonc
{
  "clusterName": "${BBUI_CLUSTER_NAME}",
  // The other keys of docker/config.json.template stay, as they are.
  "customLinks": [
    { "name": "Wiki", "url": "https://wiki.example.org/cluster", "icon": "book-open" },
    { "name": "Ticketing", "url": "https://tickets.example.org", "operatorsOnly": true }
  ]
}
```

## Live mode

With `BBUI_MODE=live`, the same image serves a real site instead of the demo. It is part of [phase 2](#phase-2): the pages read the packs, Alertmanager, Prometheus, Loki, slurmrestd and the federator. What a site gets today:

- **The packs' login.** Everything under the base path asks for it, the pages included. The accounts are those of the site's `users.yml` and `users.d/*.yml`, and the level written there is the role in the UI. Both are read again when they change. **Log out**, in the user menu, has the browser forget the login, for BBUI and for the packs, which share it on one address, then shows a page with a "Log in" button. The other tabs of BBUI ask for the login at their next read. When BBUI does not answer, the page says that Log out was not confirmed: close the browser to be sure. Log out lets a change under way end, for 5 seconds at most, and the page says so when your last change may not have been saved. Grafana keeps its own login. Not tested: Safari, and a Grafana that Apache protects with the packs' login.
- **A relay** to Alertmanager, Prometheus, Loki and slurmrestd, read only.
- **Alerts**: the alerts and the silences of Alertmanager, with the pending alerts of Prometheus, and above the list those that fire in Prometheus and have not reached Alertmanager after 2 minutes. A second tab lists [your alert rules](#the-rules-tab). BBUI notifies of an alert that fires while a page is open. A restart of Alertmanager, which empties its list for a moment, brings no notification again: an alert that is gone has resolved once Prometheus fires it no more, or after 2 minutes when Prometheus cannot say.
- **Overview**: the cluster map, the hosts that are OK, the firing alerts, the CPU allocated and GPU allocated tiles, the Power state tile (Cluster power without the Operation pack), the Cluster power chart, a tile for each pack, Alertmanager, Prometheus and Loki, and for an operator the recent actions of the Operation and Slurm packs. An operator also has the Activity card: the packs' actions of the last 24 hours, with who did what and on which hosts, read from Loki, beside the alerts that fired or resolved while BBUI was open. Loki's tile counts these actions; for a viewer it says "For operators only". The CPU allocated tile also gives an operator the number of running and pending jobs. One line gives the new issues and notes since your last visit, and two tiles lead to Operations: the issues nobody is on, and In maintenance, which counts nodes.
- **Hosts**: every host, with its state, what Supervision says of it, its power and its Slurm state, and for an operator the probe groups in a second tab, with **Add a probe**. The watch list of the sidebar and the search hold the same states.
- **Slurm**, for an operator: the partitions, the nodes by Slurm state, the CPUs and GPUs allocated, the nodes out of production with their reason and since when, the running and pending jobs of slurmrestd, and the last drains and resumes.
- **Logs**, for an operator: the newest lines of the time range, 400 at most, with the filters on the hosts, the group, the unit, the level and the text. New lines come in while the page is open; paused, it counts them. A viewer sends no request to Loki.
- **A host's page**, `/hosts/<name>`, for an operator: its verdict, who is on it, the way back to production, with no button on the steps, the four system tiles, its probes, its load, memory, temperature and BMC power, with [the thresholds of your alert rules](#the-thresholds-of-a-hosts-charts), its GPUs when it has some, its Journal, its console and its inventory with its addresses. The Journal holds the notes and the logbook of the host, which you write there, its Supervision events, the packs' actions on it in the last 24 hours, read from Loki, and the last jobs of Operation and Slurm that name it. An action on several hosts is in the Journal of each. Where the probes come from shows only on a site that has [the proposed route](lab/reference/README.md). The Logs section follows the lines of the host, and the Logs card of its Overview shows its last five warnings and errors of 24 hours. The Jobs section lists the Slurm jobs that run on the host, the newest first, and the Jobs card of its Overview the first three. A site without Supervision has no probes, and the only events of its Journal are the packs' actions and the alerts of the host that fired or resolved while BBUI was open. A site without Operation has no console, and one without the Slurm pack no Jobs section. An alert's host links to the page, and an operator's search finds it.
- **Operations**: Now and the Journal.
  - Now lists what needs someone, by stage (Detected, Taken, In maintenance), with the stage filters, Mine and Unclaimed, the search, and the rows grouped by cause, by person or by rack where the racks are known. Above it, a band gives what is new since your last visit. An operator takes an issue, takes it over or says "I'm done", and writes comments in the thread of the issue panel. A host in maintenance says who started it, why, since when and its next step.
  - The Journal tab searches what was written through BBUI, notes, claims, logbook entries and removed texts, and nothing else.
  - A viewer sees who took what, and who wrote last and when. They read no note, no reason and no thread, and the Journal is locked. A maintenance that nobody took has no name for them.
  - Planned comes with the worker of BBUI's server, and Back today with the actions.
- **Settings**, for an admin only: the values of the site's `config.json` in use, read only. To change one, edit its template or the `BBUI_*` variables on the server, then restart BBUI ([Configuration](#configuration)). "Download config.json" writes them as plain values: once you mount that file as the template, the `BBUI_*` variables no longer apply to them.
- **The rest of the UI**, with the name and the role of whoever is logged in. On a site with no slurmrestd, the Jobs card and tile of Slurm and the Jobs card and section of a host's page say "Not configured". On a site with no Loki, the Logs page and a host's Logs section and card are not there, the Activity card and Loki's tile say "Not configured", and a host's Journal does not have the packs' actions. Profile works as in the demo, without the role switch. The links to Grafana and the other tools open in a new tab.
- **BBUI's store**: the notes, the claims, the logbook of each node and the journal, in [a database](#the-database) of its own. The pages and [your scripts](#the-api-for-scripts) read and write the same store. A change that BBUI refuses says "Not saved". One with no clear answer says "Not confirmed": it may have been saved, so check before you try again. BBUI never sends it again by itself. In both cases, what you typed stays in its field.

BBUI writes to its own store alone for now: no silence and no action goes out. On Hosts, the bar of the selected hosts then has Actions with Add note… alone. The pages read Alertmanager every 10 seconds, the board of the store every 10 too (who is on what, and who wrote last on each host), the alerts of Prometheus every 15, its alert rules every minute while a host's charts or the Rules tab are open, the packs every 30 seconds, the packs' actions in Loki and the jobs of slurmrestd every 30 too, and the list of hosts every 10 minutes. The Logs page and a host's Logs section ask Loki for the new lines every 5 seconds, or every 30 while it fails, and a host's Logs card asks every 30; [a host](#what-is-read-of-one-host), the journal and a thread are read while a page shows them; a tab in the background reads Alertmanager alone. When a source misses two reads in a row, a banner says which one and since when, and the pages keep what it gave last, with some exceptions. The general state of the hosts does without a silent Operation or Slurm. And once the data of a pack is older than three of its refresh periods, Now leaves out what the pack said: the failed checks and maintenances of Supervision, the drains and downs of Slurm. On a host's page, its state in production and the steps back then read "unknown" too. On Now, a host in maintenance that Supervision still reads stays listed, and so do the last alerts of Alertmanager. The banner goes with the next answer.

The list of hosts comes from the BlueBanquise federator, at `/webui/cluster/api/hosts` on the address BBUI is served from. Until it answers, any name that an alert gives counts as a host, and a host's page is its name and four charts, with a line that says why once the list has failed.

The browser asks the packs itself, at `/webui/<pack>/api/` on the same address, with the login of whoever reads:

- **Every role** reads the summary of each pack, `api/summary`.
- **An operator** also reads Slurm's nodes and the last jobs of Operation and Slurm every 30 seconds, and Supervision's hosts every 2 minutes, or at once when its summary changes a host. A viewer sends no request to these routes, nor to those of [one host](#what-is-read-of-one-host): they have no host page, no Slurm page, no reason and no job.
- **A pack that is not there.** When the summary of a pack is a 404, the pack counts as not installed: its tile says so, and its columns, its map layer and, for Slurm, its page are gone.
- **A pack that says nothing.** A request that hangs is given up after 35 seconds, and the pack is then left alone for 2 minutes. When the same list hangs again though the pack has answered another request since, that list alone is left alone for 2 minutes, and the rest of the pack goes on. A pack that refuses a login BBUI accepts is left alone for 10. When it is Operation or Slurm, the general state of the hosts does without it, and the map and the Hosts page say so: "Not on the map: Slurm (unavailable).", "State without Slurm (unavailable)." A node that only Slurm had drained then reads OK. The pack's own layer and columns keep its last data, and turn gray once it is older than three of its refresh periods. A tab that was hidden, or a machine that slept, comes back with the states the hosts had, until each pack answers, refuses, or fails twice in a row, and for 35 seconds in front of you at most: BBUI had stopped asking, and the pack was not silent. Until then Now and the two tiles of the Overview that lead to it judge the data as of when BBUI stopped, and keep what they listed. When Supervision is silent, its hosts turn gray by the same age, unless another pack puts them in error or in maintenance. While Supervision is installed and has never answered, no host reads OK: each is Unknown, unless another pack puts it in error or in maintenance. The Hosts OK tile then gives no figure.

The packs of today work as they are. The groups of each host in the federator's list, and Supervision's `api/groups` and `api/hosts/<host>/config`, are [proposals to BlueBanquise](lab/reference/README.md): without them, Hosts has no Groups tab, no rack, hardware or OS is known, and a host's probes do not say which group set them. **Add a probe** is then on Hosts itself, and its panel says that BBUI cannot see which groups set the probe already. A probe on a Prometheus query and a probe "not checked" are proposals too: with the packs of today a probe passes or fails, and no page says "Not checked". Set [`slurm.timeZone`](#the-slurm-servers-time-zone) to the zone of the Slurm server.

BBUI finds a site's hosts, alerts and metrics by their names, so check these settings of `config.json` against yours: [which host an alert is about](#which-host-an-alert-is-about), [the expressions of the tiles](#tile-expressions) and [the labels of the logs](#the-logs-of-the-site). What a site must run is in [docs/monitoring-requirements.md](docs/monitoring-requirements.md).

A live site never loads the simulator, so it has no Director. The settings that a demo saved in the same browser are ignored: the deployed ones apply. A site with no Loki set up has no Logs page.

### What is read of one host

No list gives these, so BBUI asks for them for the hosts a page watches, for an operator only:

| While                                                        | Supervision's state and events of the host                                                 | What BBUI's store has of it                                           | Its probe configuration and its addresses | Its console                                                                  |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------- |
| Its page is open                                             | Every 30 seconds                                                                           | Its notes and its logbook, at once and after each change in the store | Every 10 minutes                          | Every 5 seconds while the Console section shows, and every 30 while it fails |
| It is in maintenance and Operations or the Hosts tab is open | At once, again when the summary or the list says something else of it, and every 5 minutes | Its last note or repair, at once and after each change in the store   | Not read                                  | Not read                                                                     |
| It is in error and Operations or the Hosts tab is open       | Its events only, as often                                                                  | Not read                                                              | Not read                                  | Not read                                                                     |

A site without the probe configuration route answers it with a 404: BBUI asks again a minute later, then once an hour. The addresses come from the federator, at `/webui/cluster/api/hosts/<name>`, and the console from Operation. What the store has of the hosts in maintenance comes in one request for them all. Past 100 hosts in maintenance, the first 100 by name are read, and Now says so. The hosts in error are read in the places left among those 100, by name too. A host that no page shows any more is kept for 5 minutes.

### Starting it

BBUI speaks plain http and the login is Basic, so the password travels with every request. Put BBUI behind the site's TLS proxy, as the packs are, on the same origin, and let nothing but the proxy reach BBUI's own port: whoever connects to it directly sends their password in clear.

This example runs it on the management host, beside Apache and the tools. v0.2.0 is the first release with live mode: an older image ignores `BBUI_MODE` and starts the demo. The commands use the name that `make image` gives, `bluebanquise-ui:latest`. To run the release instead, write `ghcr.io/sckyzo/bluebanquise-ui:v0.2.0` in its place. As root, make the directory of [the database](#the-database), then start BBUI:

```bash
install -d -o 1000 -g 1000 -m 0700 /var/lib/bluebanquise-ui
docker run --read-only --tmpfs /tmp --network host --group-add 990 \
  -v /etc/bluebanquise/webui:/etc/bluebanquise/webui:ro \
  -v /etc/bluebanquise-ui:/etc/bluebanquise-ui:ro \
  -v /var/lib/bluebanquise-ui:/var/lib/bluebanquise-ui \
  -e BBUI_MODE=live \
  -e BBUI_LISTEN=127.0.0.1:8099 \
  -e BBUI_BASE_PATH=/webui/bbui/ \
  -e BBUI_CLUSTER_NAME=zephyr \
  -e BBUI_PACKS_URL=https://mg1.example.org/webui \
  -e BBUI_LOKI_API=http://127.0.0.1:3100 \
  -e BBUI_SLURMRESTD_API=http://127.0.0.1:6820 \
  -e BBUI_SLURMRESTD_USER=bbui-reader \
  -e BBUI_SLURMRESTD_TOKEN_FILE=/etc/bluebanquise-ui/slurmrestd.token \
  bluebanquise-ui:latest
```

And in the https virtual host of Apache:

```apache
RedirectMatch "^/webui/bbui$" "/webui/bbui/"
ProxyPass "/webui/bbui/" "http://127.0.0.1:8099/webui/bbui/"
ProxyPassReverse "/webui/bbui/" "http://127.0.0.1:8099/webui/bbui/"
<Location "/webui/bbui/relay/">
    AddOutputFilterByType DEFLATE application/json
</Location>
```

- `--network host` is there for the addresses on `127.0.0.1`: BBUI listens there, out of the network's reach, and finds the tools there. Without it, `127.0.0.1` is the container itself. Listen with `BBUI_LISTEN=0.0.0.0:8099`, publish with `-p 127.0.0.1:8099:8099` and never a bare `-p 8099:8099`, set `BBUI_TRUSTED_PROXY` for [the limit of failed logins](#failed-logins), and give every tool an address the container can reach, Alertmanager and Prometheus included.
- The `<Location>` compresses the tools' answers, which BBUI passes on as they come: it compresses its own files alone. It needs `mod_deflate` and `mod_filter`. On the lab's 488 hosts, the list of the 256 GPUs goes from 84 kB to 5 kB, and the alerts of Prometheus from 9 kB to 1.4 kB. It matters on a slow link, since an answer has 30 seconds to arrive whole.
- Serve the site over HTTP/2 when people keep several windows open (`mod_http2`, with `Protocols h2 http/1.1` in the virtual host, and not the `prefork` MPM): over HTTP/1.1 a browser opens six connections per site in all, and its windows share them. A window has at most 3 questions out to Prometheus at once, and 2 on a site with Loki or slurmrestd, which take the third place.
- Mount the directories, not the files. A file replaced by a new one is not seen through a mount of the file itself.
- `users.yml` holds the password hashes and the token file opens slurmrestd, so not everyone on the host may read them. Give the token file mode 0640 and a dedicated group, and pass its number to `--group-add` (990 here). The packs read `users.yml` too: leave its owner and mode as they are, and repeat the option with the number of the group that can read it.
- The container runs as uid 1000, which may be somebody's account on the host. Do not make the files belong to it: that person could read them. The data directory is the exception, since BBUI writes in it.
- A `config.json` template of your own goes in `/etc/bluebanquise-ui` too, as `config.json.template`, since the example mounts the whole directory. Put every `${BBUI_...}` in quotes in it, the numbers too: in live mode a variable that is not set renders as nothing, and without its quotes the whole file is invalid.

| Variable                     | Meaning                                                                                    | Default                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------- |
| `BBUI_MODE`                  | `demo` or `live`                                                                           | `demo`                                    |
| `BBUI_USERS_DIR`             | The directory of `users.yml` and `users.d/`                                                | `/etc/bluebanquise/webui`                 |
| `BBUI_TRUSTED_PROXY`         | The proxy's addresses or ranges, separated by commas. See [Failed logins](#failed-logins)  | see there                                 |
| `BBUI_ALERTMANAGER_API`      | Alertmanager, as the server reaches it                                                     | `http://127.0.0.1:9093`                   |
| `BBUI_PROMETHEUS_API`        | Prometheus, as the server reaches it; a path prefix is allowed                             | `http://127.0.0.1:9090`                   |
| `BBUI_PACKS_URL`             | The packs, as the server reaches them. See [The packs' address](#the-packs-address)        | `http://127.0.0.1/webui`                  |
| `BBUI_LOKI_API`              | Loki. Not set: no Logs page, and none of the packs' actions                                | none                                      |
| `BBUI_SLURMRESTD_API`        | slurmrestd. Not set: no Slurm jobs                                                         | none                                      |
| `BBUI_SLURMRESTD_VERSION`    | The API version in slurmrestd's paths                                                      | `v0.0.46`                                 |
| `BBUI_SLURMRESTD_USER`       | The Slurm account BBUI reads the jobs with                                                 | none                                      |
| `BBUI_SLURMRESTD_TOKEN_FILE` | The file that holds that account's token                                                   | none                                      |
| `BBUI_DATABASE_URL`          | [The database](#the-database): `sqlite:/<path>` or `postgresql://<user>@<host>/<database>` | `sqlite:/var/lib/bluebanquise-ui/bbui.db` |
| `BBUI_DATABASE_URL_FILE`     | A file that holds that address, for one with a password                                    | none                                      |

The variables of [Configuration](#configuration) work too, `BBUI_BASE_PATH` and `BBUI_LISTEN` with the same defaults. None of the demo's names and addresses reaches a live site: with no `BBUI_CLUSTER_NAME` the cluster is called "Cluster", and a link that is not set is not shown. The `…_URL` variables are the links people click; the `…_API` ones, and `BBUI_PACKS_URL`, are what the server calls.

BBUI refuses to start, with exit status 1 and one line that says what is wrong, when:

- `BBUI_MODE` is neither `demo` nor `live`;
- `BBUI_LISTEN` is not `<host>:<port>`, or `BBUI_BASE_PATH` is not a plain path;
- `BBUI_TRUSTED_PROXY` is not a list of IP addresses or ranges, or lacks the loopback address that BBUI listens on;
- `BBUI_PACKS_URL` or one of the four `…_API` addresses is not an http or https URL, or it has a query, a fragment or an `@` anywhere, since a login does not belong there;
- `BBUI_SLURMRESTD_API` is set without its user or its token file, or the version does not look like `v0.0.46`;
- `BBUI_DATABASE_URL` and `BBUI_DATABASE_URL_FILE` are both set, the file cannot be read, or the address is not one of the two forms above or has an `@` after its host;
- `users.yml` cannot be read or parsed (the line gives the reason);
- the `config.json` template cannot be read;
- BBUI cannot listen on `BBUI_LISTEN`: the port is taken, or is below 1024 with `--network host`, or the machine does not have the address;
- the database does not open: the data directory is not mounted or does not belong to uid 1000, PostgreSQL does not answer, a migration fails, or a newer BBUI has already migrated it.

An empty `users.yml` is not refused: BBUI starts, `/readyz` says 200 and nobody can log in. The line BBUI prints at its start gives the number of users, so look there first. It ends with the database: `new SQLite database at schema 3` the first time, `SQLite database at schema 3` after that. If it still says `new` after a restart, the data directory is not the one you think. BBUI does not check at start that the tools answer, or that the token file is there. Those show in the relay's answers and in the log.

### Failed logins

BBUI limits the failed logins of each client address, as the packs of `user_interface` do. After 10 failures within 300 seconds, that address gets a 429 with `Retry-After` until enough of them are more than 300 seconds old, even with a good login. BBUI's answer says so: `Too many failed logins from 192.0.2.10, try again in 240 seconds`. A page that is open says until when instead, `BBUI tries again by itself at 09:21`, in the time zone of your profile. It keeps what it read last, and goes on by itself. Someone who opens BBUI gets the sentence alone, and reloads the page after the wait. BBUI logs one line for each address it refuses. It never locks a user name, since anyone could then lock an administrator out.

The packs' own settings change both numbers, in `users.yml` and not in `users.d`:

```yaml
login:
  max_failures: 10
  failure_window: 300
```

BBUI and each pack count on their own. A login that BBUI could not check, because `users.yml` cannot be read or too many logins are waiting, does not count.

**Which proxy to trust.** Behind a proxy, every request comes from the proxy's address, so BBUI reads the client's in `X-Forwarded-For`. It reads the last entry, the one your proxy adds, and only when the request comes from an address in `BBUI_TRUSTED_PROXY`. A request from any other address counts for that address.

- **BBUI listens on `127.0.0.1`,** as in the example above: nothing to set. BBUI trusts the machine's own proxy.
- **BBUI listens on another address,** and `BBUI_TRUSTED_PROXY` is not set: BBUI cannot tell the proxy from a client, so it limits nothing and says so in one line at its start. Set the variable to your proxy's address.
- **In a container without `--network host`,** Apache on the host reaches BBUI from the gateway of the container's network, often `172.17.0.1`. This command gives it, with the name of your network in place of `bridge`:

  ```bash
  docker network inspect bridge -f '{{(index .IPAM.Config 0).Gateway}}'
  ```

The proxy must add the client's address at the end of the header, or replace the header. Apache adds it unless `ProxyAddHeaders` is `Off`. As long as a trusted proxy has given no address, BBUI does not limit its requests, and logs one line at the first login that fails. Once it has given one, the requests that come without count together, for the proxy's own address.

What the limit does not do:

- **It does not hold whoever reaches BBUI's own port,** such as someone with a shell on the management host. They can write any address in the header: a new one at each try to escape the limit, or somebody else's to have that person refused. A proxy that passes on the client's header without adding to it opens the same to everyone, and any one of them can then have everyone who comes without an address refused. The packs trust the header in the same way.
- **People who share an address share the limit,** and BBUI takes them for one client: behind a NAT, or a load balancer in front of Apache. If the address in the 429 is the one of your proxy, `BBUI_TRUSTED_PROXY` is wrong: until you correct it, ten failures keep everyone out.
- **An IPv6 address counts whole.** Someone who has a range of them can try from each.

`logout` is a reserved user name, as in the packs of `user_interface`: BBUI ignores an entry of that name in the users files, with a line in its log, and never counts it as a failure. It is what the Log out button sends: with the `X-BlueBanquise-Logout: 1` header, BBUI answers it 200 and gives it nothing, and the browser then keeps this login in place of the real one. Without the header, it gets the 401 that has the browser ask for a login.

**After an upgrade from v0.2.0,** which had no limit: a site that follows the example has it at once, with nothing to set. A site where BBUI listens on another address works as before, with the new line at its start.

### Watching it

Three paths stay outside the base path and need no login. Ask BBUI's own port for them, as in `http://127.0.0.1:8099/metrics`: through Apache, under `/webui/bbui/`, the same names give the HTML page.

- `/healthz` answers 200 whenever the process answers. The image's health check uses it, so a container stays healthy with a `users.yml` it can no longer read, or a database that does not answer.
- `/readyz` answers 200 while `users.yml` can be read and the database answers. Otherwise it answers 503 and says which: `users.yml cannot be read`, `the database does not answer`, or `BBUI is starting` while the database opens. Watch this one.
- `/metrics` counts the requests, and the relay's answers by tool and status code. `bbui_store_revision` is the number of the store's last change: each write that changes something adds one. It is absent until BBUI has read it from the database.

While `users.yml` cannot be read, a login that fails gets a 503 and not a 401, since it may be a good one. The pages already open stay as they are and ask again every minute. The accounts of `users.d` still work.

BBUI checks two passwords at once and keeps 200 more waiting, 8 seconds or so for the last one. A login that waits keeps its place when its browser leaves, and its password is still checked: Apache does not tell BBUI that the browser has left. Once those 200 places are taken, a login it does not remember gets a 503 with `Retry-After: 5`, and not a 401. A script that tries passwords over more connections than that keeps out whoever is not logged in yet, for as long as it goes on, while those already logged in go on working: stop it in Apache or at the firewall. A login that passed does not wait: BBUI remembers it until it has not been used for 5 minutes, or until a users file changes. In `/metrics`, `bbui_http_requests_total` counts these answers with `code="503"`.

While the database does not answer, the pages, the login and the relay still work, and the store answers 503. BBUI logs one line when it stops answering and one when it answers again. With PostgreSQL, it also logs `lost a connection to …` for each idle connection that drops.

`/api/v1/status` is under the base path and behind the login, for every role. It gives BBUI's version, the schema of its database and the engine: `{"version":"…","schema":3,"engine":"sqlite"}`, or `postgresql`.

A connection that stalls is cut after two to four minutes, in the demo too.

### The relay

The browser gets the tools' data through BBUI, under `relay/<tool>/` in the base path. BBUI passes on these paths only. Anything else is a 404, and only GET is allowed:

| Tool           | Paths                                                                 | Level    |
| -------------- | --------------------------------------------------------------------- | -------- |
| `alertmanager` | `api/v2/alerts`, `api/v2/silences`                                    | viewer   |
| `prometheus`   | `api/v1/query`, `api/v1/query_range`, `api/v1/alerts`, `api/v1/rules` | viewer   |
| `loki`         | `loki/api/v1/query_range`, `loki/api/v1/label/<name>/values`          | operator |
| `slurmrestd`   | `jobs`                                                                | operator |

The relay gives the user's login to no tool. Only [the packs](#the-packs-address) receive it, when BBUI checks a node. A tool has 30 seconds to answer.

### The slurmrestd account

Give BBUI a Slurm account of its own with no privilege, never `slurm`. The token stays in the server, but whoever gets hold of it can do what the account can.

If slurmrestd runs on another machine, reach it over https: over `http://`, the token crosses the network in clear.

The token file is a regular file that holds the token alone. `scontrol token` prints `SLURM_JWT=` before it: leave that out. A token lives 30 minutes by default, so the site has to renew it; BBUI reads the file again when it changes, without a restart. When slurmrestd refuses the token with a 401 or a 403, as it may once the token has expired, the banner says that slurmrestd has not answered; the server's log gives the reason, `slurmrestd refused BBUI's request (401)`.

One answer of slurmrestd serves every reader for 15 seconds, and so does one that BBUI cannot read. The browser gets the running and pending jobs alone, with 11 fields of each: its number, its name, its user, its account, its partition, its nodes, its CPUs, its state, the reason Slurm gives, and when it was submitted and started. The rest stays on the server, the working directory and the command line among them. So does what slurmrestd writes in an error: the reader gets BBUI's own message in its place.

The server cuts the list job by job as it comes. With 10,000 jobs, it holds the other requests for 21 ms at worst, and the whole process takes 189 MB of memory. With 40,000 jobs, in a container limited to 1 GB, that is 34 ms and 209 MB. I made the records for this measure, about 170 fields and 6 KB each: they do not come from a real slurmrestd.

Check once, on the real slurmrestd, **that the account sees everyone's jobs**. On a site that sets `PrivateData=jobs`, Slurm may give an account with no privilege an empty list, which would read as "No running job". If it does, leave `BBUI_SLURMRESTD_API` unset.

### The packs' address

A write in BBUI's store names nodes, and BBUI checks first that the cluster has them. It reads the federator's list, at `cluster/api/hosts` under `BBUI_PACKS_URL`, with the login of whoever writes, or asks for a node's record (`GET api/v1/hosts/<name>`). BBUI keeps that list for 10 minutes. The default, `http://127.0.0.1/webui`, is Apache on the same machine with `--network host`.

- **The address must reach Apache from inside the container.** Without `--network host`, `127.0.0.1` is the container itself.
- **On a site in https, set `https://<name>/webui`,** where `<name>` is the one the certificate was made for. The default often gets a redirect to https there, and BBUI refuses to follow it: it would send the login to an address you did not give.
- **If a private authority signed the certificate,** mount its own certificate, in PEM, as a file that uid 1000 can read, and name it: `-e NODE_EXTRA_CA_CERTS=/etc/bluebanquise-ui/ca.pem`. BBUI reads it when it starts.
- **Use plain http only when Apache is on the same machine.** The login goes with the request, so over a network anyone on the way could read it.

Until BBUI has read the list once since its start, a write that names a node gets a 503, except a release, which always lets go of what you hold. BBUI's log says why, for example `the packs answered 302: check BBUI_PACKS_URL`. After that, BBUI keeps the last list when the packs stop answering.

### The database

BBUI keeps what people write in it in a database of its own: the notes, the claims, the logbook, the journal, and when each user last read what is new. The planned maintenances come later.

By default it is a SQLite file, `/var/lib/bluebanquise-ui/bbui.db`, and there is nothing to install. The image has no such directory, on purpose: without the mount BBUI does not start, instead of keeping the data in a container that the next upgrade removes. Keep the directory on a local disk, not on NFS.

PostgreSQL 15 or later works too. Create an empty database that belongs to BBUI's user, and give its address:

```
postgresql://bbui:<password>@db.example.org/bbui?sslmode=verify-full
```

- Put that line in a file and name it in `BBUI_DATABASE_URL_FILE`, not in `BBUI_DATABASE_URL`: `docker inspect` shows the variables. Give the file the group and the mode of slurmrestd's token.
- In the password, write `%`, `@`, `/`, `?` and `#` as `%25`, `%40`, `%2F`, `%3F` and `%23`.
- `sslmode=verify-full` encrypts the connection and checks the server's certificate. With a private CA, add `&sslrootcert=<path>`, a file the container can read. BBUI reads the certificate files when it starts: restart it after renewing one. Today `require`, `prefer` and `verify-ca` do the same as `verify-full`, with a warning at the start. With no `sslmode`, nothing is encrypted, the data included.
- The data directory is not needed then.

#### Backups

With SQLite, BBUI makes the copy, while it runs:

```bash
docker exec <container> node /app/dist-server/bbui.js backup /var/lib/bluebanquise-ui/backup.db
```

It prints `bbui: backup written to <file>`. The path is the container's, so write it in the data directory, then move the file to another machine. The data directory must be mounted writable, wherever the file goes: SQLite needs it to read a database in use. A name that is taken is refused, with `<file> already exists`, and a directory that does not exist gives `cannot write <file>: …`. Do not copy `bbui.db` itself while BBUI runs: the last writes may be in the file beside it, `bbui.db-wal`.

To restore a backup, as root in the data directory:

```bash
docker stop <container> &&
  cp <backup> restored.db &&
  aside=$(mktemp -d aside.XXXXXX) &&
  find . -maxdepth 1 \( -name bbui.db -o -name bbui.db-wal -o -name bbui.db-shm \) -exec mv -t "$aside" {} + &&
  mv restored.db bbui.db &&
  chown 1000:1000 bbui.db &&
  docker start <container>
```

Each step runs only when the one before it worked. After a mistyped container name, nothing has moved and BBUI still runs. After a mistyped file name or a full disk, BBUI stays stopped, and the old database is where it was or in `aside.*`. `find` moves `bbui.db-wal` and `bbui.db-shm` too when they are there, since SQLite would replay an old one over the backup.

With PostgreSQL, use `pg_dump` and your site's own restore. `backup` refuses.

#### Removing a text

A password, a token or a person's details can end up in a note. An admin can take the text out of a note or of a logbook entry: "Remove text…", in the "…" at the end of its line, in the Journal of a host, in the Journal tab of Operations and in the thread of an issue. It asks for a reason, which operators read. The entry stays, with its author, its time, its nodes and, for a repair, its part, serial and ticket. In place of the text, it says who removed it, when and why. The journal gets an entry for the removal. There is no way back.

**Change the password all the same.** BBUI removes the text from its pages, its API and its database. It cannot reach what has left it, or what repeats it:

- **The copies made before an upgrade,** `bbui.db.schema-*`, hold the texts as they were. BBUI keeps the three latest. Delete them once you trust the new version: without them you cannot go back to the version before.
- **Your backups, and what a restore set aside in `aside.*`.** Delete these directories once you trust the restored database. Restoring a backup made before the removal brings the text back to the pages: remove it again. With SQLite, a backup or a copy made while BBUI's log says that a removed text may still be in the files holds it too: wait for the line that says it has left them, make a new backup, and delete that one.
- **An action whose reason repeats it.** "Back to production" proposes the text of the last note or repair as its reason, so it may have gone to the pack, to its `AUDIT` line and to Slurm. BBUI cannot remove the reason of an action.
- **The part, the serial and the ticket of a logbook entry.** They stay as they were written.
- **The reason of the removal,** if someone writes the secret again there. It cannot be removed either.
- **The address of the Journal tab,** which holds what you search for: it stays in the history of the browser, and in the log of the web server if the page was loaded with it. A script that searches with `GET /api/v1/journal?q=` leaves it in that log too. Look for the note by its node or its author, not by its text.
- **The blocks of a disk that a file no longer uses.**

BBUI's own log and its `AUDIT` lines never hold a text.

With SQLite, each removal writes the whole database again, since a plain update would leave the text in the free space of the file. BBUI answers nobody meanwhile: about 0.2 s for a database of 90 MB, more on a slow disk. It takes as much free disk as the size of the database, and about as much memory. A full disk or a `bbui backup` under way can hold this back. The text has then left the pages all the same, BBUI's log says that it may still be in `bbui.db` or `bbui.db-wal`, and BBUI tries again every minute, then says when it is done. On a full disk, each try fills it again for a moment: make room.

Once a text has been removed, each start writes the database again too, in case the last stop came too soon, and says so in the log first. If BBUI stops right after that line, give its container more memory.

With PostgreSQL, the old text stays in the files of the table, where no query shows it. PostgreSQL may also keep it as a sample value in its statistics, where a query on `pg_stats` does show it. The two commands below lock the tables: run them when BBUI writes little, as at night, in this order and as the owner of the database:

```sql
VACUUM (FULL, ANALYZE, VERBOSE) entries;
VACUUM (FULL, VERBOSE) pg_statistic;
```

The second one clears the old statistics from the files. A warning that says it skips a table means that this account does not own the database: nothing was cleared there.

If either says that dead row versions cannot be removed yet, with another number than 0, an older transaction, a replica or a replication slot still needs the old rows, and the text may still be there: end it, then run both commands again.

The text is still in PostgreSQL's WAL, its archives and its replicas for as long as you keep them, and in its log if it logs the statements with their parameters. A `pg_dump` made after the removal does not have it.

#### Upgrades

`make image` gives the new image the name of the old one. Keep the old one under another name before you build, to be able to go back:

```bash
docker tag bluebanquise-ui:latest bluebanquise-ui:previous
```

A new image migrates the database when it starts. The migrations pass together or not at all, so after one that fails the previous image still starts.

Schema 2 adds the tables of the notes, the claims, the logbook and the journal. With SQLite, a copy at schema 1 is made first. Schema 3 adds who [removed the text](#removing-a-text) of a note or a logbook entry, when and why. Its copy is at schema 2, and holds every text written before the upgrade. Going back to it puts the texts removed since on the pages again: they have to be removed again after the next upgrade. An image that knows an older schema only refuses the new database: going back to it means putting that copy back, and losing what was written since.

With SQLite, BBUI first copies the database beside itself, as `bbui.db.schema-<n>.before-<version>`, where `<n>` is the schema the copy holds and `<version>` the new version. The line it prints at its start names the copy. It keeps the three latest copies and leaves every other file alone. When it cannot make the copy, for lack of space for instance, it does not migrate and does not start.

An older image refuses a database that a newer one has migrated, and names the most recent copy it can read, when there is one. To go back, put the copy in place, then run the previous image. What was written since the upgrade is lost. As root in the data directory:

```bash
docker stop <container> &&
  cp bbui.db.schema-<n>.before-<version> restored.db &&
  aside=$(mktemp -d aside.XXXXXX) &&
  find . -maxdepth 1 \( -name bbui.db -o -name bbui.db-wal -o -name bbui.db-shm \) -exec mv -t "$aside" {} + &&
  mv restored.db bbui.db &&
  chown 1000:1000 bbui.db &&
  docker rm <container>
```

Then give the `docker run` of [Starting it](#starting-it) again, with `bluebanquise-ui:previous` in place of `bluebanquise-ui:latest`. Do not `docker start` the old container: it runs the newer image, which would migrate the copy again.

With PostgreSQL, BBUI makes no copy. Run `pg_dump` before an upgrade.

### The API for scripts

A script can leave a note, take nodes, write a repair down and read the journal, under `api/v1/` in the base path. It needs:

- **A login of the packs,** at the operator level to write or to read the journal. That login is the author of what the script writes.
- **`Content-Type: application/json`** on every write.

The examples run on [the lab](#the-lab), with its accounts:

```bash
api=http://127.0.0.1:18080/webui/bbui/api/v1
json='Content-Type: application/json'
```

On a site, put its `https://` address in `api`, since the login goes with every request. `-u` would show the password to everyone who can list the processes: put `machine <name> login <user> password <password>` in a file that only the script's user can read, and replace `-u …` with `--netrc-file <file>`.

curl exits 0 even when BBUI refuses. In a script, add `--fail-with-body` (curl 7.76 or later): it still prints the reason, and exits 22.

**A note**, on one node or several:

```bash
curl -u jdoe:jdoe-lab -H "$json" -d '{"hosts": "c[017-018]", "text": "Fan 3 noisy, to watch"}' $api/notes
```

```text
{"id":"n-1","hosts":"c[017-018]","text":"Fan 3 noisy, to watch","redacted":null,"author":"jdoe","created_at":"2026-12-24T07:44:22.389Z"}
```

**A claim** says who is on the nodes:

```bash
curl -u jdoe:jdoe-lab -H "$json" -X PUT -d '{"hosts": "c[017-018]", "take_over": false}' $api/claims
```

```text
{"id":"c-1","hosts":"c[017-018]","user":"jdoe","since":"2026-12-24T07:44:22.395Z"}
```

`hosts` in the answer is what you took. The nodes that someone already holds are left out, with no error, and the answer is `null` when nothing was left to take. `"take_over": true` takes the others' nodes too.

A claim lasts until its holder releases it, or until someone takes it over. BBUI does not end it when the nodes are back in production, so a script that takes nodes must release them, also when it fails. A later BBUI will end a claim itself, once all its nodes are in production with no alert. So do not use a claim to reserve healthy nodes, and read a 409 to a release as nothing left to release.

**A release** answers 204 with no body. It lets go of your nodes among these, and answers 409 when none of them is yours:

```bash
curl -u jdoe:jdoe-lab -H "$json" -d '{"hosts": "c[017-018]"}' $api/claims/release
```

**A repair**, in the logbook of one node. `part`, `serial` and `ticket` are optional:

```bash
curl -u jdoe:jdoe-lab -H "$json" -d '{"text": "GPU 2 swapped", "serial": "1652GPU0042", "ticket": "RMA #4471"}' $api/hosts/g042/logbook
```

```text
{"id":"l-4","text":"GPU 2 swapped","redacted":null,"part":null,"serial":"1652GPU0042","ticket":"RMA #4471","author":"jdoe","created_at":"2026-12-24T07:44:22.405Z"}
```

**The journal** has all of these, the newest first:

```bash
curl -u jdoe:jdoe-lab -G --data-urlencode "hosts=c[017-018]" -d limit=1 $api/journal
```

```text
{"entries":[{"id":"j-3","kind":"claim","hosts":"c[017-018]","action":"release","text":"","redacted":null,"part":null,"serial":null,"ticket":null,"plan":null,"author":"jdoe","created_at":"2026-12-24T07:44:22.400Z"}],"total":3,"authors":["jdoe"]}
```

curl gives a meaning of its own to the brackets of an address, so pass a node set with `--data-urlencode`, as here. The `text` of a note may hold line breaks (`\n`), here and in `GET /hosts/<name>`: a script that writes one line per entry must replace them. `total` counts what was found on all pages: ask for the next one with `offset`. The other filters are `q` (a text), `by` (a user), `chip` (`notes`, `maintenances`, `logbook` or `actions`) and `since` (a time such as `2026-12-24T09:30:00Z`).

`$api/hosts/<name>` gives the notes, the claim and the logbook of one node. A viewer can read it too, without the texts. `$api/status` is for [watching BBUI](#watching-it).

The calls that this section shows only grow within v1: `POST /notes`, `PUT /claims`, `POST /claims/release`, `POST /hosts/<name>/logbook`, `GET /journal`, `GET /hosts/<name>` and `GET /status`. A later BBUI may add a field to an answer, or a `kind` to the journal. It may also answer with a status that is not in the table below. A script must not fail on a field or a kind it does not know. Nor must it fail on a `text` that is null: a viewer gets no text, and nobody gets one that an admin [removed](#removing-a-text). `redacted` then says who, when and why, with no reason for a viewer; it is null while the text is there. The removal is an entry of its own in the journal, of the kind `removal`.

The other calls, `POST /journal` and the searches among them, are for BBUI's own pages and may change along with them, so a script does not use them. [`src/data/wire.ts`](src/data/wire.ts) describes those of the store.

The limits:

| What                   | At most                                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| The body of a request  | 1 MiB                                                                                                                                |
| A node set             | 10,000 nodes, 200,000 characters for the names of one element once written out, and 2048 characters in the address of `GET /journal` |
| A node set in a body   | 16 brackets for each element, and 1,000,000 characters once every name is written out                                                |
| A page of the journal  | 200 entries with `limit`, 50 without it                                                                                              |
| A note                 | 1000 characters, on one line or several. A line ends with a line feed (`\n`) alone                                                   |
| A repair               | 1000 characters, on one line                                                                                                         |
| A part, serial, ticket | 100 characters each, on one line                                                                                                     |

BBUI says why it refuses in `{"error": "…"}`, except for a 401 and for `BBUI is starting`, which are plain text. When BBUI is stopped, Apache answers in its place: a 503 with a page in HTML. After a 500, a 502 or a 504, or with no answer at all, you cannot tell whether a write was saved: read the journal before you send it again.

| Status | Meaning                                                                                                   |
| ------ | --------------------------------------------------------------------------------------------------------- |
| 400    | The body, a node set, a text or a parameter is not valid                                                  |
| 401    | No login, or a wrong one                                                                                  |
| 403    | The login is a viewer's, or not an admin's to remove a text                                               |
| 404    | The cluster has no such node, the journal no such entry, or the API no such address                       |
| 405    | The address does not take this method                                                                     |
| 409    | A release of nodes that are not yours, or a text already removed                                          |
| 413    | The body is over 1 MiB                                                                                    |
| 415    | A write or a search without `Content-Type: application/json`                                              |
| 429    | Too many failed logins from this address: nothing was read or written. Wait the seconds of `Retry-After`  |
| 500    | `Internal error`: a fault of BBUI's. Its log says more                                                    |
| 503    | BBUI cannot answer now: see the messages below. With `"unconfirmed": true`, the write may have been saved |

The messages of a 503:

- `BBUI's database does not answer. Try again later.` Nothing was written: send it again later.
- `The database did not confirm the write. Check before you try again.` It may have been written. Read the journal first, or you may write it twice. This answer has `"unconfirmed": true` beside `error`, for a script to test. None of the other messages here has it.
- `BBUI cannot read the cluster's host list. Try again later.` Nothing was written. BBUI asks the packs again after 30 seconds at the earliest, so wait that long. If it goes on, check [the packs' address](#the-packs-address).
- `BBUI cannot check logins at the moment. Try again later.` BBUI cannot read `users.yml`. An administrator has to repair it.
- `BBUI is checking too many logins at once. Try again in a few seconds.` Nothing was written. Wait the 5 seconds of its `Retry-After`, then send it again.
- `BBUI is starting`: wait a few seconds.

A note, a claim, a release, a repair, an action or a removed text (`entry.redact`) that changes something prints an `AUDIT` line in BBUI's output, as the packs do, with `result="ok"`. So does a last visit (`visit.mark`). Its message is the id of what was written, with the length of the text for a note, a repair or an action, that of the reason for a removed text, and is empty for a release and a visit. A write refused with a 403 or a 415 (`result="refused"`), or lost by the database (`result="failed"`), prints one too, which says why. A refused search prints none, since it writes nothing. The report of when problems were first seen, which every open page sends, prints none when it is written or lost. No line ever holds a text.

### Hashing a password

`hash-password` makes the `password_hash` of an account in `users.yml`. It asks for the password twice and shows nothing of it:

```bash
docker run --rm -it bluebanquise-ui:latest hash-password
```

A script gives the password on one line through a pipe, with `-i` alone:

```bash
printf '%s\n' "$password" | docker run --rm -i bluebanquise-ui:latest hash-password
```

Do not send the output of the first form to a file: the questions would end up in it too.

## Presenter keys and the Director

| Key              | Action                                                                                                                                             |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ctrl+K / Cmd+K   | Command palette: jump to a page or a host (Enter on an exact host name opens it, Enter on a node set shows its hosts), run an action on a node set |
| Shift+D          | Show or hide the Director                                                                                                                          |
| `→` or Page Down | Next step of the chosen scenario (works with the Director hidden, so a remote clicker does)                                                        |
| `←` or Page Up   | Back to the previous step, once a step has run                                                                                                     |
| Esc              | Close the Director when it has focus                                                                                                               |

The Director also opens at load with `http://localhost:8080/?director=1`. The shortcuts do not fire while you type in a field or while a dialog is open, and `→` and `←` stay with widgets that use the arrows (tabs, radios, menus, sliders).

### Filters in the URL, and saved filters

The filters of Alerts (severity, state, search and the rack, group, hardware group and partition, and on the Rules tab its chip and its search), Hosts (states, node set, inventory group and search, and which tab is open) and Logs (host, group, unit, levels, text and time range) live in the URL: a reload or a shared link keeps them, and a default value stays out of it. The sort, the page, "Show all" and the column filters of the hosts table, and the kind, the search and the sort of the Groups tab, are not in the URL: they last while the Hosts page is open, from one tab to the other, and so do the hosts selected there.

Each of these pages has a Save filter button, which keeps the filters now set under a name (prefilled from them, at most 50 per page, a name used once per page), and a Saved menu that opens one again. On Alerts, a filter saved on the Rules tab opens that tab. The saved filters are also in the command palette (Ctrl + K) and in Profile, Saved filters, with Open, Rename and Delete. They stay in this browser, in the preferences. A filter saved on Logs is left out of the palette and the menus for a viewer, who cannot open Logs; Profile still lists it, so it can be deleted.

The time range is one value shared by Overview, Host and Logs, from 5 minutes to 7 days. The page header picks it, and it stays in the URL (`?range=`): a reload or a shared link keeps it, a page you reach after picking one opens at it, and a range that arrives in a link becomes the range of the session. The default (30 minutes, or the default chart range of Profile, Time) never goes into the URL. Logs opens at that default range too. A saved Logs filter always keeps the range in effect.

The charts of Overview (the cluster power) and of a host page (load, memory, temperature and BMC power, and the GPU charts of a host with GPUs) follow the range and draw at most 360 points: the step grows with the range. The value above each chart is the newest sample on the 5-second grid of a 30 s query (at most 5 s old when it is read, as Prometheus steps), whatever the range; paused, it is the value at the chart's frozen end. It is read again every 5 s in the demo, and on a live site every 15 s, or every minute for the power, which comes from the BMCs; the GPU charts give each GPU's value now in their legend instead. A host's Metrics section draws each series with its axes, its tooltip, and the min, average and max over the range under its title; Memory and Temperature add [the thresholds of the alert rules](#the-thresholds-of-a-hosts-charts) as dashed lines over tinted bands, and the value turns amber above the warning and red above the critical. Pause freezes a chart at the end it shows, and the time of that end replaces "now" beside the value of a host's Metrics charts; Resume asks again, and the pause lifts when you leave the page. The demo has no recorded past, so a chart that reaches back before the start of its series' measured history (the start of the run, or the oldest sample the ring still holds, which is 15 minutes for a host and 30 for the cluster) draws a generated history there: a daily rhythm that joins the measured samples without a jump and stays where it was drawn. A series with no sample at all, such as a BMC that does not answer, has no generated past. An info mark after the chart's title says "Before HH:MM: generated history (demo)", and one on the GPUs panel's title says it for its six charts. A real Prometheus has no such note.

A notification for several alerts that share a rack, a group, a hardware group or a partition opens the Alerts page filtered on it.

### Keyboard shortcuts

`?` opens the list of every shortcut; Profile, Keyboard has the switch that turns all single-key shortcuts off (Ctrl+K and the presenter keys keep working). The list shows only the keys your role can use.

| Key               | Action                                                                  |
| ----------------- | ----------------------------------------------------------------------- |
| `/`               | Focus the filter of the page                                            |
| `g` then a letter | Go to a page: `o` Overview, `a` Alerts, `h` Hosts, `s` Slurm, `l` Logs  |
| `j` / `k`         | Alerts: focus the next or previous alert (collapsed groups are skipped) |
| Enter             | Alerts: open the focused alert                                          |
| `s` / Shift+S     | Alerts: silence the focused alert, or its host, for 2 h (operator)      |
| `x`               | Alerts: fold or unfold the group of the focused alert                   |
| Enter             | Operations, Now: open the issue panel of the focused row                |
| Escape            | Operations, Now: close the issue panel, the focus goes back to its row  |

Three scenarios, each run step by step or on autoplay:

1. GPU failure on g042: one incident followed end to end. A GPU overheats, Xid 79 lands in the kernel log, `GPUXidError` fires, the probe fails and drains the node, whose job goes on, then the presenter acknowledges, starts maintenance, swaps the GPU and writes it in g042's logbook, power resets it, which puts the job back in the queue, probes, ends maintenance and resumes it in Slurm.
2. Rack r05 power loss: 32 compute nodes (`c[129-160]`) go dark at once, BMC errors and Slurm nodes down, Alertmanager groups the alerts, then power returns, the rack is probed, acknowledged and resumed.
3. Planned maintenance on c[065-068]: jdoe plans an Update that drains at its start, 10 minutes ahead, for 10 minutes. The Director moves its start to now, then its end: the plan drains the four nodes, puts them in maintenance, probes them and brings them back on its own, and Back today lists them.

Previous step shows a step again. A step cannot be undone, so the Director rebuilds the cluster from its seed and replays the run up to the step before, with the same waits between the steps (a wait over 30 minutes counts as 30, and the jobs and logs of the rest of the cluster then differ): the cluster is as it was when that step ran, frozen Operation data included, on the clock of now. What you did by hand since the start (acknowledge, silence, notes) is lost, as with Reset cluster, and autoplay stops. The page waits for the replay: an instant at the usual pace of a demo, up to a few seconds after long waits on the steps. The notifications of the replay are in the bell, without a second toast. The lab only goes forward: Prometheus, Alertmanager and Loki keep their history.

The Director also has Follow (the UI follows each step to its page), Freeze Operation data, Stop Prometheus, and Reset cluster, which returns to the baseline. While Prometheus is stopped, the pages read nothing from it and the GPU nodes' temperature probe, which asks it, is not checked at the next pass: no node goes in error for that. Start Prometheus brings both back.

## The BlueBanquise rules the UI keeps

People who know BlueBanquise will check these first, so the simulator follows them (rules from the pack READMEs, covered by unit tests):

- An error is latched until acknowledged, even if the probe passes again.
- A host in maintenance is not probed by the loop, gets no event and no action.
- A probe that could not be checked, because Prometheus does not answer for example, is neither passed nor failed: it raises no error, drains nothing, and does not clear an error already latched. This is [a proposal to BlueBanquise](lab/reference/README.md) (proposal 10), not a rule of today's pack. BBUI adds one of its own: such a probe keeps a host out of production only when Supervision's drain names it, or an error does: the one still latched, or one of the 7 days before the host was taken out, or since. An error that BBUI cannot read counts too.
- A host adds up the checks of every inventory group it is in, in the order `bluebanquise_supervision_checks` writes them. For one probe or action name the later group wins, and the drift check and the SSH user come from the last group that sets them.
- A host powered off is not an error for Operation. A BMC that does not answer is.
- Data older than 3 x the pack's refresh period is unknown (gray), never green. When a live site's tab was hidden or its machine slept, the age stops there until the pack answers, refuses, or fails twice in a row, and for 35 seconds on screen at most.
- The federated state has the priority maintenance > error > unknown > ok. A pack with nothing to say about a host does not count. A pack that does not answer is not used, and the map names it. Supervision is the exception: its hosts turn gray with the age of its data.
- In Slurm, drained and draining nodes are maintenance, down nodes are error. The Slurm tile of a host's page says Draining while jobs still run on the node, and Drained once the last one ends; the counts, the filters and the map say Drained for both.
- A drained node that stops answering, as one powered off for a repair, stays Drained, "not responding", with who drained it, why and when. Slurm writes the time of the loss over the one of the drain, so BBUI takes the time of the drain from the jobs of the Slurm pack. With no such job in the list, as for a viewer or a drain sent by hand, it shows no time. The Slurm pack says that the node is in error, so the federated layer does too, or shows a red dot under a maintenance.
- A node just resumed is Resuming, "Waiting for its slurmd to answer", until its `slurmd` registers again, and Down if it has not after 5 minutes (Slurm's default `SlurmdTimeout`). Slurm says `idle*` of it, as of a node whose `slurmd` is gone: the resume is what tells them apart, and it is read in the jobs of the Slurm pack. So a viewer, or a resume sent by hand, sees Down in the meantime. Its old drain reason, which some versions of Slurm keep, is not shown.
- A drain reason is stored as `[<user>] <reason>`. Supervision's is `supervision: <checks>`, as its role's README writes the `on_fail` command; `[supervision] <checks>` is read the same way.
- A viewer gets the summaries only.
- A status is never told by color alone. With an editable node map style, the presets keep the rule, an edit that breaks it (two states of a layer that differ by color alone) shows a warning in the style editor (Settings, Node map, or Profile, Node map), and two states drawn the same cannot be saved.

Roles (in the demo, switched in the user menu; on a live site, the level in `users.yml`). On a live site the table applies to the pages that are connected. An operator writes there in BBUI's store, and BBUI cannot send any action to the packs yet:

| Role     | Can                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| viewer   | Overview (summaries, map, firing alerts), Operations, Hosts and Alerts, read only. They get what a silence covers and until when, but BBUI does not give them its comment or its author. Hosts has no checkbox, no Groups tab, no group filter and no **Add a probe**, and ignores `?tab=` and `?group=`. Host pages and actions are locked, and there is no link to Loki Explore. Slurm and Logs are not in the sidebar nor in the palette, and a direct link to either shows the page-level lock |
| operator | Everything per host and per node, every action, but power on, off and reset on more than one node                                                                                                                                                                                                                                                                                                                                                                                                  |
| admin    | Same as operator, plus power on, off and reset on more than one node, [removing the text](#removing-a-text) of a note or a logbook entry, access to Settings and an "Edit inventory" button that is disabled ("Coming next")                                                                                                                                                                                                                                                                       |

On Operations, a viewer reads Now's states and names: who, when and the kind of the last update, never a note or a reason. Take it, Take over…, Finish, Plan a maintenance, Cancel…, End now… and Add a note are disabled for a viewer ("Operator role needed."), and the Journal tab is locked; Mark as read works for every role. An operator gets all of it. In the demo, the admin also sets its thresholds in Settings, Operations; on a live site they come from `config.json`. A live site has no Finish and no plan yet, and a viewer reads neither who started a maintenance nor since when, which only an operator's route gives.

## Development

Container-first: the host needs `docker`, `make` and `git`. Nothing else is installed on it. Every target runs in a container as your UID/GID.

One more tool, `flock` (util-linux, which Linux has): the heavy runs of one machine take turns under one lock. `make check`, the image builds (`make build-image`, `make image`, `make lab-image`, and the builds that `make run`, `make test-e2e-image` and the lab targets start with) and the test runs (`make test-e2e`, `make test-e2e-image`, `make test-pg`, `make test-screens`, `make lab-test`, `make lab-test-slow` and `make lab-packs`) take it themselves, and a second one waits for the first, printing a line to say so. What keeps running does not hold it: the server of `make run`, `make lab-up`, `make lab-packs-up` and `make dev`. `lab-down`, `lab-clean`, `lab-scenario`, `lab-reset`, `lab-logs`, `clean-lab-image`, `lab-packs-down` and `clean-lab-packs` do not take it. Run these targets as they are: inside an outer `flock` on the same file, a run would wait on itself, so it stops at once and says why. Other heavy work on the same machine can take its turn too, with `flock /tmp/bbui-e2e.lock <command>`. The lock file is `/tmp/bbui-e2e.lock`; `E2E_LOCK=<path>` moves it, for example `make check E2E_LOCK=$HOME/.bbui-e2e.lock`.

Playwright starts one browser per two cores, 8 at most (`tests/workers.ts`): on a 32-core machine its default, 16, takes most of 16 GB of memory. A `make test-e2e`, `make test-e2e-image`, `make test-pg` or `make test-screens` that is stopped (Ctrl-C, `kill`) removes its containers before it gives the lock back. One killed with `kill -9` cannot: the next run that takes the lock removes what it left, and says so.

`make install` installs exactly what `pnpm-lock.yaml` records (`pnpm install --frozen-lockfile`): it never rewrites the lockfile. After a merge that changes the lockfile, `make check` runs it first, since `node_modules` no longer matches. To change a dependency, `./devctl run pnpm up <package>@<version>` (or `pnpm add`) updates `package.json` and `pnpm-lock.yaml` together: commit both. pnpm takes no version published less than a day ago, Cosmos excepted, since most hijacked releases are found within hours: `pnpm-workspace.yaml` holds this wait and says how to lift it for an urgent security fix.

Each worktree's `make test-e2e-image` builds and tests an image of its own, `bluebanquise-ui:e2e-<8 hex of the worktree path>` (the tag scheme of the lab's site), so one worktree's run never tests another's build and never touches `bluebanquise-ui:latest`, the tag of `make run` and of a release. `make clean-e2e-image` removes this worktree's image; this removes every worktree's:

```bash
docker image ls bluebanquise-ui --format '{{.Repository}}:{{.Tag}}' | grep ':e2e-' | xargs -r docker image rm
```

`make test-screens` proves that a refactor changes nothing on screen. It builds the runtime image of `SCREENS_BASE` (`origin/main` by default; `make test-screens SCREENS_BASE=<ref>` for another, fetched first) and the one of the working tree, uncommitted changes included. It pictures the pages of `tests/screens/screens.spec.ts` on the base, at 1440 and 390 px, with the clock frozen so that the simulator builds the same cluster on both sides, and with reduced motion so that the charts do not draw their lines. Then it pictures the working tree's pages, those with a time axis a second time with fonts that come late, and fails on any pixel that differs. On a failure, the expected, actual and diff pictures are in `test-results/screens/run/`, until the next `make test-e2e` or `make test-e2e-image` empties `test-results/`. `SCREENS_RESULTS=test-results/<folder>` moves them; the target refuses a folder outside `test-results/`, since it empties it first. Its two images, `bluebanquise-ui:e2e-<hash>-screens-base` and `-screens-head`, are removed when it ends.

`make run IMAGE=<tag>` (or `make image IMAGE=<tag>`) builds and runs another tag, for example `bluebanquise-ui:demo` to keep a demo apart from `latest`.

```bash
make help        # list the targets
make build-image # build the dev image (once)
make install     # pnpm install --frozen-lockfile
make dev         # Vite dev server on http://localhost:5173
```

| Target                 | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `make lint`            | ESLint                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `make format`          | Prettier, writes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `make format-check`    | Prettier, checks: fails on a file `make format` would change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `make typecheck`       | `tsc --noEmit`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `make test`            | Vitest                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `make test-pg`         | The database tests against PostgreSQL 15 and 18, on a private docker network. Takes the machine lock                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `make test-make`       | Checks that `make run` passes only the `BBUI_*` variables set in your shell, that the machine lock makes heavy runs take turns and never waits on itself, that `make check`, the image builds and the test runs hold it and no server does, that `make check` installs when `node_modules` is behind `pnpm-lock.yaml`, that a stopped or killed e2e run leaves no container beside the next one, the lab-test, lab-test-slow and lab-packs teardown, the lab-up guard, the SIGHUP order, `lab-check`, the tmpfs modes, the tools' healthchecks, `lab-down`, the guards and calls of `lab-scenario`, `lab-reset` and `lab-logs`, that the compose services never run as root, even with `UID` and `GID` unset, and that `make help` lists every target with a `##` description (no docker) |
| `make build`           | Production build into `dist/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `make test-build`      | Checks that no JavaScript chunk in `dist/` passes 500 kB, the size above which Vite only warns, that the full icon set loads on demand, that the simulator is in the demo's chunk alone, which a live site never loads, that no page says "Not connected yet", and that the build carries the licenses of what it bundles                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `make check`           | Under the machine lock: `make install` when `node_modules` is behind `pnpm-lock.yaml`, then lint, format-check, typecheck, test, test-make, build and test-build                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `make lab-render`      | Renders `lab/reference/` and the simulated site's inventory into `lab/.render/` (Prometheus, Alertmanager, Alloy and compose files), in the dev image on the installed dependencies, so `make build-image install` comes first                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `make lab-check`       | Loads the render in promtool and amtool, at the versions the lab runs and at the oldest ones it must still load in (Prometheus 2.55.1, Alertmanager 0.28.1), then checks the render's `config.alloy` with `alloy validate` and `lab/config/loki.yml` with `loki -verify-config`, at the versions the lab runs                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `make lab-test`        | The lab tests: the site's packs and BBUI through Apache, with Prometheus, Alertmanager and Alloy running on the rendered configuration and Loki on `lab/config/loki.yml`, then BBUI's pages in a browser, the last test while Prometheus stops and starts again, on a compose project of their own that publishes no port. Takes the machine lock, and tears the project down on every exit. About nine minutes once the images are built, without the wait for the lock                                                                                                                                                                                                                                                                                                                  |
| `make lab-test-slow`   | The slow lab tests: the scenarios that wait for the rules' real `for` delays and for `group_wait` (a dead BMC, the world and the chain agreeing, the rack chain, the per-host inhibition), a few minutes each, then the Logs page in a browser while Loki stops and starts again, run like `make lab-test`. Takes the machine lock too                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `make lab-up`          | The lab, once its health answers; it prints the URLs. The ports and their variables are in [The lab](#the-lab). One per machine: a second worktree's `make lab-up` is refused until `make lab-down` runs in the first. Running it again reloads a configuration rendered again                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `make lab-down`        | Stops the lab. The data of Prometheus, Alertmanager, Loki, Grafana and BBUI stays in their volumes for the next `make lab-up`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `make lab-scenario`    | `make lab-scenario S=gpu` (or `rack`, `plan`) plays the next step of that scenario on the running lab, and `AUTO=1` starts its autoplay. It selects the scenario first when another, or none, is selected                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `make lab-reset`       | A new world on the running lab: the scenarios start again. The tools keep their data                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `make lab-logs`        | Follows the site's log, the audit lines and the errors, from its last 100 lines                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `make lab-clean`       | Stops the lab, drops its data and removes `lab/.render/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `make lab-image`       | Builds the lab's two images, the simulated site and BBUI's runtime image, each under a tag of this worktree's own (`bluebanquise-ui-lab-site:<hash>` and `bluebanquise-ui:lab-<hash>`). The lab targets that need them run it first                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `make clean-lab-image` | Removes those two images                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `make lab-packs`       | Sends the same requests to the real BlueBanquise packs, those of `bluebanquise` and those of `user_interface`, and to the lab, and fails on each difference that has no written reason. `PACKS_FROM=<one of them>` compares with that one. See [The real packs](#the-real-packs)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `make lab-packs-up`    | The real packs and three small nodes on `127.0.0.1:18180`, to call their API and open their pages: those of `bluebanquise`, or `PACKS_FROM=user_interface`. One per machine                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `make lab-packs-down`  | Stops them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `make clean-lab-packs` | Removes the images of the real packs and of their nodes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `make test-e2e`        | Playwright against the dev server (compose network, no host port needed)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `make image`           | Runtime image `bluebanquise-ui:latest`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `make run`             | Run that image read-only on http://localhost:8080                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `make test-e2e-image`  | Playwright against this worktree's own runtime image (`bluebanquise-ui:e2e-<hash>`, removed by `make clean-e2e-image`), on a private docker network. It also starts a second container with a broken `BBUI_CLUSTER_NAME` to check the warning banner. Then it checks the image in live mode with a database, SQLite and PostgreSQL                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `make test-screens`    | Proves that a change leaves every page as it was: pictures the pages on `SCREENS_BASE` (`origin/main` by default) and on the working tree, and fails on any pixel that differs. See below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

## The lab

The lab is a simulated BlueBanquise site: the packs, the federator, slurmrestd and the exporters play the simulator's cluster behind Apache, with real Prometheus, Alertmanager, Loki, Alloy and Grafana reading them. BBUI runs there in [live mode](#live-mode), from the runtime image, and shows what a live site reads of the lab; for every screen, use `make run`. The lab is for building phase 2 against real tools and the packs' wire formats. Never run it on a site: its accounts, data and open ports are for one machine. Its design is in [the lab spec](docs/superpowers/specs/2026-12-16-lab-design.md), and its reference configuration, with what it proposes to the BlueBanquise collection, is in [`lab/reference/`](lab/reference/README.md).

```bash
make lab-up      # start it, and print the URLs
make lab-down    # stop it, data kept
make lab-clean   # stop it, drop its data and its render
```

`make lab-up` publishes four ports on `127.0.0.1`:

| What                                                                                                                                                                                    | URL                         | Variable                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ----------------------- |
| The control page. On the same port, BBUI is at `/webui/bbui/`, and the packs' APIs at `/webui/supervision/`, `/webui/operation/`, `/webui/slurm/` and `/webui/cluster/` (the federator) | http://127.0.0.1:18080/lab/ | `LAB_HTTP_PORT`         |
| Grafana                                                                                                                                                                                 | http://127.0.0.1:18300/     | `LAB_GRAFANA_PORT`      |
| Prometheus                                                                                                                                                                              | http://127.0.0.1:19090/     | `LAB_PROMETHEUS_PORT`   |
| Alertmanager                                                                                                                                                                            | http://127.0.0.1:19093/     | `LAB_ALERTMANAGER_PORT` |

The packs' addresses are APIs: the lab does not have the packs' web pages. `/webui/` leads to the federator's, as on a site. After the login, each one opens on a short page that lists the API addresses to try, such as `api/summary` (the federator's has `api/hosts` only), and links back to the control page.

The lab never uses port 8080, which is the demo's (`make run`), and `make lab-up` refuses it for any of the four. The `make lab-test` runs publish nothing. One lab runs per machine.

`make lab-down` keeps the data of Prometheus, Alertmanager, Loki, Grafana and BBUI in five named volumes, so a restart picks up where the lab stopped. `make lab-clean` drops them. If you left a lab running from before the control page, its containers have anonymous volumes that the new `make lab-down` does not remove: run `make lab-clean` once.

### Accounts

BBUI and the packs ask for a login. The accounts are in `lab/users/users.yml`, for the lab only:

| User       | Password       | Level    |
| ---------- | -------------- | -------- |
| `alice`    | `alice-lab`    | admin    |
| `jdoe`     | `jdoe-lab`     | operator |
| `mlefevre` | `mlefevre-lab` | operator |
| `akim`     | `akim-lab`     | viewer   |

Grafana has no login. Anyone who reaches its port is an anonymous Editor, which Explore needs. Prometheus, Alertmanager and the control API have no login either. They listen on `127.0.0.1`, so only your machine reaches them, but every local process and user on it can. Grafana redirects a request made with another host name, and Prometheus lets no other site's page read its answers. A web page that points its own domain name at `127.0.0.1` can still reach Prometheus, Alertmanager and the control API, which check no host name. The data is simulated. Stop the lab with `make lab-down` when you are not using it.

### Driving a scenario

The control page, http://127.0.0.1:18080/lab/, runs the same three scenarios as the Director: `gpu`, `rack` and `plan`. It shows the step, what the simulated site does at that step, the alert that step should raise and how long it has left, and links to Grafana, Prometheus and Alertmanager. From a terminal:

```bash
make lab-reset                 # a new world
make lab-scenario S=gpu        # the next step of the gpu scenario (rack, plan)
make lab-scenario S=gpu AUTO=1 # autoplay
make lab-logs                  # follow the site's log
```

Start from `make lab-reset`, so that the world is at its baseline. The baseline is not all green: some hosts are already in error or in maintenance. Autoplay moves every 45 seconds, and a rule's `for` can be a minute: in the GPU scenario, `BlueBanquiseHostError` is still pending after step 4 when step 5 comes and resolves it. Go step by step to see every alert fire. The GPU scenario also writes in BBUI's store, as `jdoe`: step 5 takes `g042`, unless someone holds it already, and step 6 writes the swap in its logbook. `make lab-reset` leaves both there, and nothing ends the claim: say "I'm done" on the page of `g042`, as `jdoe`, to start again without it. The site's log says when BBUI refuses one of them, or when there was nothing to take. A step's link opens its page in BBUI.

### Today's packs

The simulated site also answers what BBUI proposes to BlueBanquise: the groups of each host in the federator's list, two routes of Supervision that give the probe configuration, and the probe on a Prometheus query, which can be not checked ([proposals 6, 7, 9 and 10](lab/reference/README.md)). `make lab-up LAB_PROPOSED=0` starts it without them, as today's packs are. On a running lab:

```bash
curl -H 'Content-Type: application/json' -d '{"on": false}' http://127.0.0.1:18080/lab/api/proposed
```

### The rules

Prometheus evaluates seven files of production rules, copied unchanged from my alerts repository at named commits, with my authorization. They sit beside the lab's own rules. `lab/config/rules/prod/SOURCE.md` gives the commits and the files.

### Memory and health

The lab runs eight containers and sets a limit on each. A ninth gives BBUI its data directory, then ends. Together they can use up to about 5.2 GiB, the sum of the limits. Grafana takes the largest share. After two hours, with the three scenarios run through, the seven other than BBUI used about 1.9 GiB. BBUI peaked at 259 MiB in a burst of logins and reads.

When something is not up, open http://127.0.0.1:18080/lab/api/health. It checks the site, Prometheus with its targets and rules, Alertmanager, Loki, Alloy and BBUI, and says which one fails.

## The real packs

The lab plays the BlueBanquise packs itself, and BBUI's live mode is written against it. `make lab-packs` checks that it answers as the real ones do. It runs the real federator and the real Supervision, Operation and Slurm packs, installed by their own roles, with three small nodes in containers and their simulated BMCs. No Slurm runs: `sinfo`, `squeue` and `scontrol` are stand-ins, written from Slurm's source: they play 25.11 without accounting. It sends the same requests to them and to the lab: the same logins, writes and mistakes, on hosts in the same state. It also checks [the rule that colors a host](#the-rule-of-the-general-state), which BBUI copies from the federator's page.

The packs come from two repositories, each at a pinned commit, and the two count the same:

- [`bluebanquise/bluebanquise`](https://github.com/bluebanquise/bluebanquise), which the sites install.
- [`bluebanquise/user_interface`](https://github.com/bluebanquise/user_interface), where the packs are developed. It is ahead.

BBUI has to work with both, so the run compares the lab with each, side by side, and fails when either differs. The `infrastructure` collection, which the packs need, comes from `bluebanquise` in both cases: `user_interface` does not have it.

```bash
make build-image                          # once: the comparison runs in the dev image
make lab-packs                            # both repositories: about four minutes once the images are built
make lab-packs PACKS_FROM=user_interface  # one of them
```

It publishes nothing and removes its containers when it ends. Run it when `lab/site/` or `src/sim/` changes what a pack answers, and when a pinned commit moves. What each side answered stays in `dist-lab/packs/<repository>/`.

### Reading the report

Each pack has its own report, and its first line names the repository and the commit. With both repositories, the reports come at the end, `bluebanquise` first. The two sides hold different hosts at different times. So a field is compared by its type (a number, an empty string, a time that ends in `Z`), and by its value where the request or the state of the host sets it. A new difference looks like this:

```text
gpu-xid/host, gpu-lost/host
  answer body.probes.probes.ssh_check_gpu_nvidia.exit_code
    real: 2
    lab:  1
```

The first line names the cases: a situation, then a request. They are in `lab/packs/cases/`, in `federator.ts`, `supervision.ts`, `operation.ts` and `slurm.ts`. The report calls the federator `cluster`, as in its address. The second line says what was compared (an answer, the end of a job, the events, the exporter's series or the `AUDIT` lines) and the field.

The text of a console is not compared. No `conmand` runs, so the text of the real side is one that `lab/packs/` writes itself. In its place, each side says where the text starts: `from the start`, `what is new`, or empty when there is none. It is replaced before the files are written, so the files in `dist-lab/packs/` do not hold the text either.

The run also fails when a case does not do what it says (the real pack gives another status than expected), when a side stops half way or lacks an answer, an event, a series or a log line that the case must give, when an exception matches nothing, and when the container of the packs or of the BMCs has stopped, even after the last answer. The calls that the BMCs refused and the command lines that Slurm's stand-ins refused are shown after the report and do not fail the run: a new version of the packs may ask for something that `lab/packs/node/bmc.py` or `lab/packs/image/slurm/lab-slurm` does not play.

### Settling a difference

- **BBUI reads the field, or will:** fix the lab, with a unit test.
- **BBUI does not, or the lab is ahead on purpose:** add an exception to the pack's list in `lab/packs/exceptions.ts`, with its reason. The pack's list serves both repositories; what only `user_interface` answers goes in `USER_INTERFACE`, in the same file. An exception holds the cases, the field and both sides. `*` stands for one segment of a case or of a path.

An exception covers that difference alone: another value on either side is a new difference. After a change to the cases or the exceptions, record the run again: copy `<pack>.real.json` and `<pack>.lab.json`, for `cluster` (the federator), `supervision`, `operation` and `slurm`, from `dist-lab/packs/bluebanquise/` to `lab/packs/recorded/`, and the `AUDIT` lines of `packs.log` and `site.log`, then run `make format`. `make check` compares that recorded run, with no container, and adds to it what `user_interface` answers more.

### The rule of the general state

The federator's page works out the general state of a host in the browser: the most important of what the packs say, and data past three refresh periods is old. BBUI has a copy of that rule, `fedState` and `isStale` in `src/data/rules.ts`, and every host of its map takes its color from there. `make lab-packs` takes the rule out of the page that the real federator serves, runs it, and compares its answers with BBUI's, in the case `page/rule` of the report on `cluster`.

- **A line differs:** upstream changed the rule. Change `src/data/rules.ts` first, then `BBUI_ANSWERS` in `lab/packs/rule.ts`, which a unit test holds to it.
- **`the federator's page has no hostState any more`:** upstream renamed the function or wrote it otherwise. Read the page, then fix `lab/packs/rule.ts`, and the rule too if it changed.

### Moving a pinned commit

The commits are `PACKS_COMMIT` (`bluebanquise`) and `USER_INTERFACE_COMMIT` in `lab/packs/packs.sh`, and nowhere else. Change one, run `make lab-packs`, and settle what the new version changes. The same file has the commits of the two public Ansible collections that the roles use, `ansible.posix` and `community.general`: they come from GitHub too, so the build does not need Ansible Galaxy. The versions of the packages are fixed too, in the two Dockerfiles of `lab/packs/`. A package that has left its repository fails the build with its name. When `bluebanquise` takes in what `user_interface` had first, the run shows it as new differences on that side: move their exceptions from `USER_INTERFACE` to the pack's list, or have the lab answer the same.

### Trying a changed probe

`PACKS_DIR` builds from a clone of either repository instead of a pinned commit, and mounts its probe scripts. The comparison is then with that clone alone. An edited probe is used by the next pass, with no new build:

```bash
make lab-packs-up PACKS_DIR=../bluebanquise
make lab-packs PACKS_DIR=../bluebanquise
```

`make lab-packs-up` prints the address of each pack, and the commands that set a fault or write to a console by hand. The accounts are those of [the lab](#accounts). What a node, its BMC, its console and Slurm do is set by files in `/faults/`:

| File                 | Content                                                | Effect                                                                   |
| -------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------ |
| `<host>/dmesg`       | `<level>\|<text>` lines, such as `crit\|EXT4-fs error` | The node's kernel log has these lines                                    |
| `<host>/gpus`        | One temperature per line, on `g001`                    | The node has one GPU per line; without the file, four at 52 °C           |
| `<host>/stopped`     | One service per line                                   | `systemctl` says these services are inactive                             |
| `<host>/no-ssh`      | Empty                                                  | The node refuses SSH                                                     |
| `<host>/bmc`         | `dead` or `slow`                                       | The BMC closes the connection, or holds each request until the file goes |
| `<host>/slurm`       | `job` or `down`, one per line                          | `job`: a job runs on the node. `down`: Slurm loses it, drained or not    |
| `slurm-ctld`         | `slow` or `dead`                                       | Slurm's commands wait until the file goes, or fail                       |
| `console/<host>.log` | The lines of the console                               | Operation serves them; without the file, the host has no console log     |

The probe scripts are the real ones. The commands they call on a node (`dmesg`, `nvidia-smi`, `systemctl` and others) are stand-ins, in `lab/packs/node/bin/`. The BMCs answer in Redfish, from `lab/packs/node/bmc.py`. No `conmand` runs: a console is only its file. Slurm's three commands are one file, `lab/packs/image/slurm/lab-slurm`, which keeps the state of the nodes: one that went down stays down once its file goes, until a resume. A probe that finds a new error drains its node there: Supervision's `on_fail` calls `scontrol`.

### Memory

The limits of the comparison's containers add up to 1.88 GiB for one repository, so 3.75 GiB for both. Read every five seconds or so, the sixteen containers of a run with both used 764 MiB at most. The packs' container peaked at 234 MiB during a run, at 321 MiB under a burst of logins to one pack, and at 707 MiB under bursts to the four at once.

## CI and release

- `.github/workflows/ci.yml`, on pull requests to `main` and pushes to `main`, four jobs: `make build-image install check`, `make image`, `make build-image install test-e2e-image`, and `make build-image install test-pg`.
- `.github/workflows/release.yml`, on `v*` tags: builds the image and pushes `ghcr.io/sckyzo/bluebanquise-ui` to GHCR, tagged with the Git tag and `latest`. While the UI runs on the simulator, `latest` follows every tag, pre-releases included; once real sources replace the simulator, it will follow final releases only.

Changes reach `main` through pull requests, and I merge them once CI is green.

<a id="phase-2"></a>

## Phase 2

[Live mode](#live-mode) has the login, the relay, and the pages that read the packs, Alertmanager, Prometheus, Loki, slurmrestd and the federator, a host's page and Operations among them, with what BBUI's own store keeps. The actions on the packs come next, as [the sources spec](docs/superpowers/specs/2026-12-22-real-sources-design.md) lays out. The plan, first written in [the design spec](docs/superpowers/specs/2026-12-11-bluebanquise-ui-poc-design.md) (section 6.7), is to put the real sources behind the same normalizers:

- the packs' APIs (summary contract v1), Alertmanager v2, the Prometheus HTTP API and Loki;
- the cross-host event feed and the `AUDIT` lines from Loki, Slurm batch jobs from slurmrestd (done);
- a relay in BBUI's own server (done);
- authentication with the user's own login, never a service secret in the browser (done);
- BBUI's own store (notes, claims, logbook, journal, plans), served by a small backend, SQLite by default; its wire format is in `src/data/wire.ts`, its rules in `src/store/` (done but for the plans).
- BBUI's backend runs the planned maintenances.
- BBUI's backend ends the claims whose nodes are back in production.
- The journal entry of a power change in batches names only the hosts sent, not those of the batches a closed tab stopped.
- BBUI's backend expires the silences set until a maintenance ends.
- Expire silence ends several silences one by one. If one fails midway, the ones already ended stay ended, and the journal records none.
- Every action's result follows its job by id. After the Director's Reset cluster or Previous step, or past the 60-job cap, a result can lose track of its job.
- BBUI's backend writes the "not sent" entry of a power change in batches whose user became a viewer before the last batch, since the store refuses a viewer's writes.

The simulator already speaks the wire formats of these sources, so phase 2 is a change of transport, not a rewrite of the screens.

## Known limitations

- Simulated data only, and no login in the demo. A [live site](#live-mode) has the login, and shows only what the packs, Alertmanager, Prometheus, Loki, slurmrestd and the federator give, and what BBUI's store keeps. The browser keeps, in `localStorage`, the appearance, the preferences of the Profile page, the memory of the alerts already notified, the admin's config overrides and the simulated data sources, and the profile photo (`bbui.avatar`). Nothing else survives a reload.
- On a live site, Now takes who started a maintenance, and why, from Supervision, for the first 100 hosts in maintenance by name. A maintenance that ends and another that starts on a host between two reads of the summary leaves the old author and reason on Now until the next read, 5 minutes at most.
- On a live site, the age of a failed check on Now comes from the events of its host. Some checks have none: Supervision writes no event for one that begins to fail when the host already has an error to acknowledge, and BBUI does not read the events of a host past the 100. For an operator, their age then counts from when BBUI first saw them, which can be later than the failure. A viewer reads neither the events nor that time: for them the age of a failed check comes from the alerts of its hosts, or is "unknown" without any, and the hosts that fail the same check stay one row, however far apart they failed.
- On a live site, the first time a list of a pack hangs, nothing of that pack is read for about 2 min 30: with one of Slurm's lists, whose pack refreshes every 30 s, its nodes are then gray for more than a minute. While the list goes on hanging, the pack's summary is read every 30 to 65 s. Its data can already be up to one refresh period old when it is read, so Slurm's nodes may still turn gray for a few seconds. With a list that refuses a login BBUI accepts, the summary is read every 10 minutes, and the nodes are gray for most of that time.
- BBUI reads the summary of a pack every 30 seconds, and a host turns gray once its data is older than three refresh periods of its pack. With a refresh period under about 15 seconds, hosts can turn gray between two reads.
- In the demo, notes, claims, the logbook, Operations' journal and the plans live in the simulated BBUI store, which resets with the cluster. On a live site they are in [the database](#the-database), without the plans, which come with the worker of BBUI's server.
- In the demo and the lab, a fault that a probe finds while its host is in maintenance, or already in error, is in no event. If the next pass cannot check that probe, nothing keeps the fault: the way back to production goes on, and a plan brings the node back. The packs of today have no probe "not checked", so a live site is not concerned.
- On a live site, a claim does not end by itself yet when its nodes are back in production: its holder says "I'm done", or someone takes it over.
- Operations' journal holds only what was sent through BBUI: a command run from a shell leaves no entry there. The command shows in the packs' AUDIT lines on Logs, which a live site without Loki does not have.
- The packs' actions that BBUI reads from Loki inform, they do not prove. The line that counts is in the journal of the pack's service, on the management host.
- On a live site, only the newest 1000 of these actions, of the last 24 hours, are read. When there are more, Loki's tile and the Journal of each host say so.
- On a live site, a page of logs opened, a filter changed or a pause ended in the minutes after an outage of Loki lacks the lines that reach Loki late. After an outage of more than about an hour and a quarter, a page left open lacks the oldest lines, and does not say so. A reload shows what Loki has.
- "Open in Explore" on a list of about 1000 hosts has an address of about 8.5 KB: a proxy in front of Grafana that refuses those over 8 KB can refuse it.
- Back today, on Operations in the demo, reads the journal's End maintenance and Resume entries: actions run outside BBUI leave no entry, so their nodes do not show there.
- A power change on more than 8 nodes goes in batches from the browser, so its tab must stay open and in front: a browser slows the timers of a hidden tab (Chrome, once it has been hidden five minutes, to about one a minute), and the batches go late. Closing the tab stops the batches not sent yet, and the journal entry, written with the first batch, still names every host.
- A silence set "until the maintenance ends" has no end in Alertmanager, which needs one: the simulator ends it 7 days after it is made, and the dialog and the Alerts page read "Silenced until" that time. The silence is meant to end with the maintenance; the backend of phase 2 does that.
- Operations reads a host regex silence only as a list of names or a prefix followed by `.*`. Alerts still lists every silence.
- The Slurm page's Drain or resume form and its Out of production list do not go through the action dialog: they ask no typed count above 16 nodes, and their Resume asks no reason.
- The lists of log lines do not repeat the zone on every line: in UTC, the Logs status line, the host Logs section and the Logs card of the host Overview each say "Times in UTC." once. The detail of a line writes the zone after its time.
- On the Slurm map, occupancy reads by fill: Idle is hollow, Mixed half filled and Allocated solid, and Not a Slurm node is a small dashed outline. The partition cards draw the same marks, shapes included, with the app's own `StateMark`. [docs/cosmos-ports.md](docs/cosmos-ports.md) lists the gaps the UI found in Cosmos, and what Cosmos 0.13.0 to 0.22.0 closed.

## Documentation

For now there is this README, and [the design spec](docs/superpowers/specs/2026-12-11-bluebanquise-ui-poc-design.md) for why things are the way they are.

A user guide will follow once the UI is finished: a Zensical site that lists everything the UI covers, with a screenshot of everything you can do in it. I will take the screenshots from the simulator: it plays a scenario the same way every time, so one command refreshes them all when the UI changes.

## License

MIT, see [LICENSE](LICENSE).

The build also includes other people's packages and fonts, each under its own license (MIT, ISC and the SIL Open Font License among them). `make build` lists them with their full texts in `dist/licenses.txt` for the page and `dist-server/licenses.txt` for the server. The image has both files under `/app`, next to `/app/LICENSE`, and serves the page's at `licenses.txt` under `BBUI_BASE_PATH`, behind the login on a live site.
