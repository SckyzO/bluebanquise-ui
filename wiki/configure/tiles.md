---
icon: lucide/layout-grid
---

# Tiles and Operations thresholds

Add these keys to [your template](index.md#use-a-template) to change what the tiles ask Prometheus, when the Overview turns red, where the history of the services comes from, which hosts have their services listed, and when the Operations page groups or flags a problem:

```json
{
  "kpis": {
    "gpuAllocated": "sum(slurm_gpus_alloc{cluster=\"zephyr\"}) / sum(slurm_gpus_total{cluster=\"zephyr\"})"
  },
  "overview": {
    "downRedPercent": 10,
    "widgets": [["load"], ["happened"]]
  },
  "operations": {
    "stormWindowMin": 10,
    "ageRedMin": 240
  }
}
```

A key that you leave out keeps its default. None has a variable.

## Tile expressions

Settings calls them "Metrics".

| Key            | Where                                                                                                                       | Default                                         |
| -------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `cpuAllocated` | The tile "CPU and GPU allocated" and the CPU line of "Allocated by Slurm" on the Overview, CPUs allocated on the Slurm page | `sum(slurm_cpus_alloc) / sum(slurm_cpus_total)` |
| `gpuAllocated` | The same tile and the GPU line of "Allocated by Slurm" on the Overview, GPUs allocated on the Slurm page                    | `sum(slurm_gpus_alloc) / sum(slurm_gpus_total)` |
| `clusterPower` | The Power charts of the Overview                                                                                            | `sum(ipmi_dcmi_power_consumption_watts)`        |
| `jobsRunning`  | The running curve of the tile "Jobs running" on the Overview, with the Mixed look                                           | `sum(slurm_jobs_running)`                       |
| `jobsPending`  | The pending curve of the same tile                                                                                          | `sum(slurm_jobs_pending)`                       |

Each is a PromQL expression of 1 to 1000 characters that gives one series:

- For `cpuAllocated` and `gpuAllocated`, a ratio from 0 to 1. BBUI shows it as a percentage.
- For `clusterPower`, watts. BBUI shows kilowatts.
- For `jobsRunning` and `jobsPending`, a count of jobs. BBUI asks for them only while the first row has the Mixed look.

If an expression gives several series, BBUI takes the first. If the one of the GPUs gives none, the Overview has the CPUs alone in its tile, with no GPU line, and the Slurm page has no GPU tile.

An expression that Prometheus refuses gives no banner. The tile says "The query failed", and the card of the chart on the Overview names what it lacks, such as "Could not read the power", with the answer of Prometheus. The other lines stay. For the jobs, the tile keeps its bar and does not say why: a bar in "Jobs running" with the Mixed look can mean an expression that is refused or gives nothing.

PromQL has double quotes, and so does JSON: write each one as `\"`, and each backslash as `\\`. See [the quoting traps](index.md#quoting-traps).

The help icon of a line, of a Power chart or of a tile of the Slurm page shows its expression. The tile of the Overview has none: its two expressions are beside the lines of "Load" and "Load and power". Those of the jobs show only in Settings. The demo draws its own data whatever the expression. When it is not the default, it marks it "Simulated", but for the jobs.

## Storage

The widget "Storage" of the Overview shows how full your file systems are. Only you know which ones count, so a live site has no default: until you write `storageUsed`, the widget says "Not configured" and asks Prometheus nothing.

| Key           | What it gives                                                                          |
| ------------- | -------------------------------------------------------------------------------------- |
| `storageUsed` | The share used of each file system, from 0 to 1                                        |
| `storageFree` | The bytes left of each one. Without it, the widget does not say how much space is left |

Each is a PromQL expression of 1 to 1000 characters that gives a series for each file system, named by its label `mountpoint`. An empty text or `null` is the same as no expression. node_exporter on a login node is the simplest source:

```json
{
  "kpis": {
    "storageUsed": "max by (mountpoint) (1 - node_filesystem_avail_bytes{fstype=~\"lustre|nfs4?\"} / node_filesystem_size_bytes{fstype=~\"lustre|nfs4?\"})",
    "storageFree": "min by (mountpoint) (node_filesystem_avail_bytes{fstype=~\"lustre|nfs4?\"})"
  },
  "overview": {
    "widgets": [["load", "happened"], ["storage"]]
  }
}
```

- **Several series for one mountpoint**, such as one for each login node, count as one file system. BBUI keeps the fullest, and the least space left. Keep `max by (mountpoint)` and `min by (mountpoint)` in your expressions all the same: without them, when every node mounts the same file system, Prometheus sends 7 days of values for each node every 5 minutes.
- **A series without the label** shows as "no mountpoint".
- **A bar** turns orange from 80 % and red from 90 %. A quota that is passed shows above 100 %.
- **"Full in about 9 days"** follows the slope of the last 7 days. It is there when the file system fills, has at least a day of values, and would be full in less than 6 months. These words are red from 90 %, and when it would be full within 7 days, even below 90 %.
- **"No value since 08:00"** is a file system that Prometheus no longer measures, with the time of the last of its hourly values, which stays, in gray. One that had no number at all in 7 days, such as one of size 0, is not there.
- **Over four file systems**, the widget says how many it leaves out, and whether one of them is from 80 %, is full within 7 days or has no value.

BBUI asks for the last 7 days, a point an hour, every 5 minutes while the widget is on the page. When Prometheus refuses the expression or does not answer, the widget says so with its answer. When the expression gives percentages, such as 91, the widget says "Not a share from 0 to 1" and draws nothing: divide it by 100.

The demo draws its own file systems whatever the expression. Settings of a live site shows both, and the demo has no field for them.

## When the Overview turns red

| Key              | Default | Range         | What it sets                                                                                                                                  |
| ---------------- | ------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `downRedPercent` | `5`     | 1 to 100      | The share of the compute nodes that are down, in percent, from which their tile turns red. One node down never does: it turns the tile orange |
| `downRedRack`    | `true`  | true or false | Whether the tile also turns red when a whole rack is down, whatever its share of the cluster                                                  |

Write a whole number for the first, such as `10` or `"10"`, and `true` or `false` for the second.

A node is down when Slurm says that it is down, or when Slurm drains it and no longer hears it. A node in maintenance is not counted as down for that second reason. BBUI reads the maintenances from Supervision: while Supervision does not answer, a drained node that Slurm no longer hears counts as down.

[`stormRackPercent`](#operations-thresholds) says from which share of its nodes a rack is whole. Nodes that have no rack are taken by slices of 32, in the order of their names. A slice never mixes two islands or two function groups.

On a real cluster, a viewer cannot see that a node was just resumed: it stays down for them until it answers. After a rack is resumed, the tile can be red for a viewer and not for an operator, who reads "32 resuming".

A site without Slurm has the tile "Hosts OK" in place of the compute nodes: it follows both keys, on the hosts in error. The tile "Infrastructure OK" follows neither: it turns red from the first host in error.

In the demo, an admin can try other values in Settings, Pages.

## How the first row starts

Four more keys of `overview` say how the Overview looks for whoever has not changed it. Each person can then choose otherwise with the "Display" button of the page: see [the "Display" button](../use/index.md#the-display-button).

| Key          | Default | Values                                                      | What it sets                                                                                                                        |
| ------------ | ------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `tilesLook`  | `bars`  | `bars`, `bars-compact`, `rings`, `rings-compact` or `mixed` | The charts in the tiles                                                                                                             |
| `cpuGpuTile` | `true`  | true or false                                               | Whether the tile of the CPUs and the GPUs is there. It has no effect with a compact look, which has no such tile, except on a phone |
| `tilesColor` | `all`   | `all`, `alerts` or `none`                                   | Which tiles take the color of their state: the four that have one, "Firing alerts" alone, or none                                   |
| `needsRows`  | `auto`  | `auto`, 5 or 10                                             | The most rows in "What needs someone". A phone shows 6 at most                                                                      |

With `auto`, the list has from 5 to 10 rows:

- On a wide screen, where the page has two columns, the most rows with which the whole page fits in the window. When it cannot fit, as many as the map beside the list leaves room for, or 5 without the map.
- On a narrower one, the most rows with which the list ends in the window.

When you change a value, the choice that a person had made for it goes, and they see yours.

[What each color means](../use/index.md#the-colors-of-the-tiles) is the same on every site, but for the red of the compute nodes, which follows [the two keys above](#when-the-overview-turns-red). With `alerts` or `none`, the other tiles keep a red border and a red number when they turn red, and "Issues, nobody on it" an orange one.

Those are the colors of the `bluebanquise` preset of [the node map style](look.md#node-map-style). With another preset, `tilesColor` still says which tiles tell their state, and the preset says how: [other colors, a shape, or both](../use/index.md#the-tiles-in-the-other-styles).

While Prometheus does not answer, "Firing alerts" and "Issues, nobody on it" are never green: BBUI can no longer tell whether their number is complete. Red and orange stay.

`tilesColor` takes the place of `alertsRed`, which no release had. A `config.json` that still has it works: `false` gives `none`, and `true` gives `alerts`. When both are there, `tilesColor` wins. A later version will stop reading `alertsRed`, so write `tilesColor` instead.

In the demo, an admin can try other values in Settings, Pages.

## The map and the widgets

The first line of the Overview has "What needs someone", with the cluster map beside it. The lines under it hold widgets. Three keys of `overview` set what is there for whoever has not changed it with [the "Add widget" button](../use/index.md#the-add-widget-button):

| Key       | Default                                                             | What it sets                                                                                            |
| --------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `map`     | `true`                                                              | Whether the cluster map is there. Without it, the list takes the whole width                            |
| `widgets` | `[["load", "happened"]]`                                            | The lines under the first one, from top to bottom, each a list of names. `[]` is a page without widgets |
| `forms`   | `{ "queue": "partitions", "plans": "timeline", "storage": "bars" }` | How a widget that has several forms is drawn                                                            |

| Widget       | What it is                                                                                                                                                                                                                                            | Places |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `allocated`  | "Load": the CPUs and the GPUs that Slurm has given to jobs. Only on a site with the Slurm pack                                                                                                                                                        | 1      |
| `power`      | "Power": the power of the cluster                                                                                                                                                                                                                     | 1      |
| `load`       | "Load and power": the two in one. Without the Slurm pack, it has the power alone                                                                                                                                                                      | 2      |
| `happened`   | "What happened". A viewer does not have it, nor does a site with neither Loki nor the Operation or Slurm pack: the other widgets take its room                                                                                                        | 1      |
| `queue`      | "Slurm queue": how many jobs wait, and why. Only on a site with the Slurm pack. A viewer has the totals alone, and so does a site without [slurmrestd](../install/slurmrestd.md)                                                                      | 1      |
| `plans`      | "Maintenances": those planned in the next 7 days. Only on a site where BBUI has [an account on the packs](../install/packs.md#let-bbui-end-the-claims). A viewer reads their kind and their nodes, and not their reason                               | 1      |
| `mine`       | "My nodes": the nodes that the reader took, and the maintenances that they started, in five lines. A viewer does not have it                                                                                                                          | 1      |
| `racks`      | "Rack health": the five racks with the most nodes in error. Only on a site that has a pack, and racks in its inventory. Today's packs [do not give the racks](../install/live-site.md#what-depends-on-your-site), so a live site does not have it yet | 1      |
| `mine-racks` | "Nodes and racks": two lines of the first and three of the second. It needs what both need                                                                                                                                                            | 1      |
| `storage`    | "Storage": how full the file systems are, the four fullest. Until you write [its expression](#storage), it says "Not configured"                                                                                                                      | 1      |

Three widgets have several forms. The first is the default:

| Widget    | In `forms`   | What it shows                                                                                |
| --------- | ------------ | -------------------------------------------------------------------------------------------- |
| `queue`   | `partitions` | A row for each partition: the jobs that run, those that wait, why, and the oldest            |
|           | `reasons`    | A row for each reason to wait: how many jobs wait for it, and how long the oldest has waited |
| `plans`   | `timeline`   | The next 7 days side by side, with a bar for each maintenance, 5 at most, and a line for now |
|           | `list`       | When each one starts, for how long, what it is and who does it, 4 at most                    |
| `storage` | `bars`       | A bar for each file system, with the space left and when it would be full                    |
|           | `curves`     | The space used of each one over the last 7 days                                              |

A site that shows the queue by reason, on a line of its own:

```json
{
  "overview": {
    "widgets": [["load", "happened"], ["queue"]],
    "forms": { "queue": "reasons" }
  }
}
```

A line has four places, and its widgets share its width by their places. "Load and power" beside one widget of one place takes three fifths of it, in line with the map. From 1400 to 1880 px of window, a row has two places, so "Load and power" is alone on its own. On a narrower window, each widget has a row. The order never changes.

"What happened" beside another widget scrolls in the height of its row. Alone, it is as tall as its list.

BBUI corrects what it cannot use, and the banner of the configuration says it:

| In `widgets` or `forms`                                                 | What BBUI does                                            |
| ----------------------------------------------------------------------- | --------------------------------------------------------- |
| It is not a list of lists of names                                      | It takes the default                                      |
| A name that it does not know                                            | It leaves it out. `map` is one: it has its own key        |
| The same name twice                                                     | It keeps the first                                        |
| More than four places on a line                                         | What does not fit goes on a new line, right under         |
| `forms` is not an object                                                | It takes the first form of each widget                    |
| In `forms`, a form that it does not know, or a widget that has only one | It leaves that one out, and the widget has its first form |

In the demo, an admin can arrange them in Settings, Pages, with "Choose…" on the line "Map and widgets", then download the `config.json` that says so.

When you change the map, the lines or the form of a widget, the choice that a person had made for it goes, and they see yours.

A widget that is on no line asks nothing of any source. BBUI asks Prometheus for the CPUs and the GPUs on the Overview only while "Load", "Load and power" or their tile is there, and for the power only while "Power" or "Load and power" is. What several of them show is asked once.

## The history of the services

The window of "6 services OK" shows [the last 24 hours of each service](../use/index.md#the-last-24-hours-of-the-services). BBUI reads them in Prometheus, from the metric `up` of a scrape job for each service. `serviceJobs`, in `overview`, names these jobs:

| Key            | Default                    | What to add to Prometheus                                                                             |
| -------------- | -------------------------- | ----------------------------------------------------------------------------------------------------- |
| `supervision`  | `bluebanquise_supervision` | A job for the exporter of the Supervision pack, in `prometheus_exporters_to_scrape` of your inventory |
| `alertmanager` | `alertmanager`             | A job for Alertmanager, on port 9093 by default                                                       |
| `prometheus`   | `prometheus_master`        | Nothing: the role of BlueBanquise makes this job                                                      |
| `loki`         | `null`                     | A job for Loki, on port 3100 by default, and its name here                                            |

For example, on a site that also measures Loki, and where the job of Prometheus has another name:

```json
{
  "overview": {
    "serviceJobs": {
      "prometheus": "prometheus",
      "loki": "loki"
    }
  }
}
```

With `null`, or a job that Prometheus does not have, the line says "No history: nothing measures it". Operation and Slurm have no key, since nothing measures them.

The job of Supervision reads its exporter, which listens on `127.0.0.1:9810` by default. For a Prometheus on another host, give the exporter another address with `bluebanquise_supervision_exporter_bind`. Its marks say that the exporter was up, not that the pages of the pack answered.

The half hours before the first measure of Prometheus stay gray, even on its own line: a new Prometheus does not look as if it had been down.

On a live site, Settings shows these names. The demo knows the default names alone: with others, its services have no history.

## The services of the management nodes

Under its 24 hours, the window of "6 services OK" can list the system services of a few hosts, such as `slurmctld`, `httpd` and `sshd` on the management nodes. Name these hosts with `serviceHosts`, in `overview`:

```json
{
  "overview": {
    "serviceHosts": "mg[1-2]"
  }
}
```

It is a node set of 4 hosts at most. Its default is `null`: the window has no such line.

BBUI takes the services from the check `ssh_check_services` of the Supervision pack. The inventory says which ones it looks at, with a list such as `sshd,httpd,slurmctld` in `bluebanquise_supervision_checks`. Write this list without a space. For a host without this check, the window says "No check of the services on mg2".

Only operators and admins have the line, since a viewer may not read the checks of a host. BBUI reads these hosts every 30 seconds while the window is open, and not at all once it is closed. What it shows is what the last pass of Supervision found.

On a live site, Settings shows the hosts. The demo lists the services of `mg1`.

## Operations thresholds

| Key                | Default | Range      | What it sets                                                                                                                                                                                                                                                         |
| ------------------ | ------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stormWindowMin`   | `5`     | 1 to 60    | Nodes with the same cause are grouped within this many minutes of the first one. The window does not slide. A rack has a window of its own, so it is named whatever fell just before. Racks that start to fall within this many minutes of the first one share a row |
| `stormRackPercent` | `75`    | 50 to 99   | The share of a rack, in percent, above which the rack has a row of its own, under its name. A rack of one node never counts as whole                                                                                                                                 |
| `ageAmberMin`      | `30`    | 1 to 1440  | The age, in minutes, at which the dot of an item turns amber                                                                                                                                                                                                         |
| `ageRedMin`        | `120`   | 2 to 2880  | The age, in minutes, at which the dot of an item turns red, or the color of an error in [the style of the map](look.md#node-map-style)                                                                                                                               |
| `noUpdateMin`      | `120`   | 10 to 2880 | Minutes without an update after which an item that somebody took is flagged                                                                                                                                                                                          |

Write whole numbers, such as `10` or `"10"`.

`ageAmberMin` must stay below `ageRedMin`. If you set `ageRedMin` to 30 or less, set `ageAmberMin` too: otherwise the banner shows, and both ages go back to their defaults.

In the demo, an admin can try other values in Settings, Operations.
