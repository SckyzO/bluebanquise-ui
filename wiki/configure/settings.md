---
icon: lucide/settings-2
---

# The Settings page

Each setting, in the order of the demo's tabs, then what only a live site shows: its name on screen, its key in `config.json`, and its values. The "?" of a section opens this page at that section.

Only an [admin](../use/roles.md) has Settings, in the menu.

- **On a live site**, the page is read only. To change a value, edit [your template](index.md#use-a-template) or the variable, then restart BBUI. What you left at its default is in gray.
- **In the demo**, you can change most values, for your browser alone. Nothing is saved until you choose "Save changes", in the bar that comes up at the bottom with your first change. "Discard" drops what you have not saved.

A name such as `maps.layout` is the key `layout` of the object `maps`. Where a value has a name on screen, the tables give both: Auto is `auto`. "None" in the default of a live site means that the key is not set.

## General

### Cluster

| On the page  | Key, and variable                  | Default                         | Values |
| ------------ | ---------------------------------- | ------------------------------- | ------ |
| Cluster name | `clusterName`, `BBUI_CLUSTER_NAME` | `atlas`, or `Cluster` when live | A text |

The name is under the logo, and at the top of the Overview and of Operations.

### Services

Where the links of BBUI lead: the Tools of the sidebar and, but for Thanos, the links of the pages. Your browser opens them. BBUI reads its data at other addresses, which [the `..._API` variables](variables.md) give.

| On the page  | Key, and variable                             | Default in the demo              |
| ------------ | --------------------------------------------- | -------------------------------- |
| Grafana      | `links.grafana`, `BBUI_GRAFANA_URL`           | `http://mg1:3000/d/bb-node/node` |
| Loki         | `links.explore`, `BBUI_EXPLORE_URL`           | `http://mg1:3000/explore`        |
| Alertmanager | `links.alertmanager`, `BBUI_ALERTMANAGER_URL` | `http://mg1:9093`                |
| Prometheus   | `links.prometheus`, `BBUI_PROMETHEUS_URL`     | `http://mg1:9090`                |
| Thanos       | `links.thanos`, `BBUI_THANOS_URL`             | `http://mg1:10902`               |

Each is an `http` or `https` address. A live site has a link only for those you set.

### Custom links

| On the page  | Key           | Default | Values           |
| ------------ | ------------- | ------- | ---------------- |
| Custom links | `customLinks` | none    | 20 links at most |

A link has a name, an address, an icon, and "Operators only", which hides it from viewers and protects nothing. See [the keys of a link](look.md#custom-links).

### Wiki of BBUI

Where the "?" of the sections lead. Only a live site shows it, in "General".

| On the page  | Key, and variable          | Default   | Values                                  |
| ------------ | -------------------------- | --------- | --------------------------------------- |
| Wiki of BBUI | `wikiUrl`, `BBUI_WIKI_URL` | this wiki | The address of your own copy, or `none` |

With `none`, for a site without Internet, a "?" still explains its section, without the link. To host a copy, run `make docs-pictures` and `make docs` in the repository, at the tag of your version: the site is in `dist-wiki/`.

## Pages

How each page starts. Where a page has a switch of its own, each person can choose otherwise for themselves. That choice holds until the site changes the same setting: then everyone has the new one.

### Overview

| On the page                       | Key                       | Default                                      | Values                                                                                                |
| --------------------------------- | ------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| The nodes tile turns red at       | `overview.downRedPercent` | 5                                            | 1 to 100 % of the compute nodes down                                                                  |
| Red too when a whole rack is down | `overview.downRedRack`    | Yes                                          | Yes `true`, No `false`                                                                                |
| Charts in the tiles               | `overview.tilesLook`      | Bars                                         | Bars `bars`, Rings `rings`, Mixed `mixed`, Bars compact `bars-compact`, Rings compact `rings-compact` |
| CPU and GPU tile                  | `overview.cpuGpuTile`     | Yes                                          | Yes `true`, No `false`. Without effect with a compact look, except on a phone                         |
| Colored tiles                     | `overview.tilesColor`     | All                                          | None `none`, Alerts `alerts`, All `all`                                                               |
| Rows in What needs someone        | `overview.needsRows`      | Auto                                         | Auto `auto`, 5 or 10                                                                                  |
| Scrape jobs of the services       | `overview.serviceJobs`    | The names of BlueBanquise, and none for Loki | A job of Prometheus, or `null`, [for each service](tiles.md#the-history-of-the-services)              |
| Hosts with their services         | `overview.serviceHosts`   | `mg1`, or none when live                     | A node set of [4 hosts at most](tiles.md#the-services-of-the-management-nodes)                        |
| Cluster map on the Overview       | `overview.map`            | Yes                                          | Yes `true`, No `false`                                                                                |
| Widgets of the Overview           | `overview.widgets`        | One line: Load and power, What happened      | Lines of [widgets](tiles.md#the-map-and-the-widgets)                                                  |
| Forms of the widgets              | `overview.forms`          | The first form of each                       | [A form](tiles.md#the-map-and-the-widgets) for Slurm queue, Maintenances and Storage                  |

In the demo, **Map and widgets** sets the last three: "Choose…" opens the panel of [the "Add widget" button](../use/index.md#the-add-widget-button) on what the site starts with, and nothing changes on the Overview before you save. The demo has no field for the two about the services. See [when the Overview turns red](tiles.md#when-the-overview-turns-red) and [how the first row starts](tiles.md#how-the-first-row-starts).

### Cluster map

| On the page           | Key             | Default | Values                                                                             |
| --------------------- | --------------- | ------- | ---------------------------------------------------------------------------------- |
| Layout                | `maps.layout`   | Auto    | Auto `auto`, Hosts `hosts`, Marks `marks`, Racks `racks`, Bars `bars`, Dots `dots` |
| A tile per host up to | `maps.hostsMax` | 60      | 0 to 200 hosts, 0 for never                                                        |
| A mark per host up to | `maps.marksMax` | 1000    | 100 to 20000 hosts                                                                 |

The last one does more than the map. Above it, the Overview reads the cluster by rack, the watch list of the menu counts the hosts instead of naming them, and the partitions of the Slurm page are always a table. See [the map of the cluster](look.md#the-map-of-the-cluster).

### Slurm

| On the page              | Key, and variable                                             | Default                | Values                                                                                                        |
| ------------------------ | ------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| Nodes of a small cluster | `slurm.nodesLayout`                                           | Auto                   | Auto `auto`, Table `table`, Tiles `tiles`, Map `map`. [Up to 200 hosts](look.md#the-nodes-of-a-small-cluster) |
| Partitions layout        | `slurm.partitionsLayout`, `BBUI_SLURM_PARTITIONS_LAYOUT`      | Auto                   | Auto `auto`, Cards `cards`, Table `table`                                                                     |
| Cards limit              | `slurm.partitionsCardsMax`, `BBUI_SLURM_PARTITIONS_CARDS_MAX` | 4                      | With Auto, [the most partitions shown as cards](look.md#partitions)                                           |
| Nodes out of production  | `slurm.outOfProduction`                                       | Auto                   | Auto `auto`, By node `node`, By reason `reason`. [What Auto does](look.md#the-nodes-out-of-production)        |
| Slurm time zone          | `slurm.timeZone`                                              | The one of the browser | The zone of [the server of Slurm](names.md#slurms-time-zone), such as `Europe/Paris`                          |

The demo has no field for the time zone.

### Alerts

| On the page      | Key              | Default | Values                                                           |
| ---------------- | ---------------- | ------- | ---------------------------------------------------------------- |
| Group the alerts | `alerts.groupBy` | By name | By name `name`, [By cause](look.md#the-groups-of-alerts) `cause` |

### Host page

| On the page                       | Key, and variable                               | Default | Values                                                     |
| --------------------------------- | ----------------------------------------------- | ------- | ---------------------------------------------------------- |
| Color of a host out of production | `hosts.verdictColor`, `BBUI_HOST_VERDICT_COLOR` | By risk | By risk `risk`, Always amber `amber`, Worst system `worst` |

See [what each one does](look.md#a-host-out-of-production).

## Node map

| On the page                                               | Key, and variable                             | Default      | Values                                                                                                    |
| --------------------------------------------------------- | --------------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------- |
| The four styles, or "Preset" on a live site               | `nodeMapStyle.preset`, `BBUI_NODE_MAP_PRESET` | BlueBanquise | BlueBanquise `bluebanquise`, Colorblind-safe `colorblind`, High contrast `contrast`, Shapes only `shapes` |
| The list of each state, or "Edited states" on a live site | `nodeMapStyle.states`                         | none         | A color, a fill and a shape                                                                               |

Choose a style first, then change a state if you need to. The preview shows both at once. See [the names of the states and of their looks](look.md#node-map-style).

A person who picked a style of their own in Profile does not see yours.

## Operations

### Grouping

| On the page                 | Key                           | Default | Values               |
| --------------------------- | ----------------------------- | ------- | -------------------- |
| Group the same cause within | `operations.stormWindowMin`   | 5       | 1 to 60 minutes      |
| A rack counts as whole past | `operations.stormRackPercent` | 75      | 50 to 99 % of a rack |

The second one is for every page that names a whole rack: Operations, the Overview, the maps, Slurm and Alerts.

### Age colors

| On the page        | Key                      | Default | Values                               |
| ------------------ | ------------------------ | ------- | ------------------------------------ |
| Age turns amber at | `operations.ageAmberMin` | 30      | 1 to 1440 minutes, below the red age |
| Age turns red at   | `operations.ageRedMin`   | 120     | 2 to 2880 minutes                    |
| No update after    | `operations.noUpdateMin` | 120     | 10 to 2880 minutes                   |

See [the thresholds of Operations](tiles.md#operations-thresholds).

## Data & deployment

### Metrics

What BBUI asks Prometheus, in PromQL. Change one when your exporter has other names.

| On the page   | Key                 | Default                                         | Where you see it                                   |
| ------------- | ------------------- | ----------------------------------------------- | -------------------------------------------------- |
| CPU allocated | `kpis.cpuAllocated` | `sum(slurm_cpus_alloc) / sum(slurm_cpus_total)` | The Overview and the Slurm page                    |
| GPU allocated | `kpis.gpuAllocated` | `sum(slurm_gpus_alloc) / sum(slurm_gpus_total)` | The Overview and the Slurm page                    |
| Power         | `kpis.clusterPower` | `sum(ipmi_dcmi_power_consumption_watts)`        | The Power charts of the Overview                   |
| Jobs running  | `kpis.jobsRunning`  | `sum(slurm_jobs_running)`                       | The tile "Jobs running", with the Mixed look alone |
| Jobs pending  | `kpis.jobsPending`  | `sum(slurm_jobs_pending)`                       | The same tile                                      |
| Storage used  | `kpis.storageUsed`  | none on a live site                             | The widget "Storage"                               |
| Storage free  | `kpis.storageFree`  | none on a live site                             | The widget "Storage"                               |

See [what each expression must give](tiles.md#tile-expressions), and [those of the storage](tiles.md#storage), which have no field in the demo.

### config.json

"Download config.json" gives every value in use, in the shape of a template. In the demo, save first. Before you mount this file on a live site, read [the two things to do](index.md#see-the-values-in-use).

### Reset

In the demo only. "Back to the deployed config" drops every change saved in your browser, after it asks.

## On a live site only

The demo has no field for these: its simulated data has the default names. Its downloaded file has the keys.

### Alerts and hosts

| On the page                     | Key                  | Default                | Values                                           |
| ------------------------------- | -------------------- | ---------------------- | ------------------------------------------------ |
| Host down alert                 | `alerts.hostDown`    | `alertname="NodeDown"` | [Matchers](names.md#alerts) of PromQL            |
| Ignored alerts                  | `alerts.ignore`      | none                   | [Matchers](names.md#alerts) of PromQL            |
| Cluster-wide alerts             | `alerts.clusterWide` | none                   | Names of alerts                                  |
| Labels that name the host       | `hosts.labels`       | `host`, `node`         | [Labels](names.md#hosts), in order               |
| Name of a BMC                   | `hosts.bmcName`      | `{host}-bmc`           | A text with `{host}` once, and no colon          |
| Racks: groups that start with   | `hosts.rackPrefix`   | `rack`                 | [8 prefixes at most](names.md#racks-and-islands) |
| Islands: groups that start with | `hosts.islandPrefix` | `island`, `iceberg`    | [8 prefixes at most](names.md#racks-and-islands) |

They also decide [when an assignment ends](names.md#what-ends-a-claim).

### Logs

| On the page        | Key                 | Default          | Values                                                    |
| ------------------ | ------------------- | ---------------- | --------------------------------------------------------- |
| Selector           | `logs.selector`     | `{job="syslog"}` | The streams of Loki that BBUI reads                       |
| Label of the host  | `logs.labels.host`  | `host`           | A label                                                   |
| Label of the unit  | `logs.labels.unit`  | `app`            | A label                                                   |
| Label of the level | `logs.labels.level` | `level`          | A label                                                   |
| Label of the group | `logs.labels.group` | none             | A label, if your streams have one                         |
| Loki in Grafana    | `logs.datasource`   | none             | The uid of Loki in your Grafana, for the links to Explore |

See [the names of your logs](names.md#logs).
