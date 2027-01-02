---
icon: lucide/tags
---

# Match your site's names

BBUI finds the host of an alert, a chart or a log line by its labels, and the rack of a host by the groups of your inventory. If your site uses other names than the defaults, say so in [your template](index.md#use-a-template):

```json
{
  "hosts": {
    "verdictColor": "${BBUI_HOST_VERDICT_COLOR}",
    "labels": ["nodename"],
    "bmcName": "bmc-{host}",
    "rackPrefix": "bay",
    "islandPrefix": ["cell", "iceberg"]
  },
  "alerts": {
    "hostDown": "alertname=~\"HostDown|InstanceDown\", job=\"node\"",
    "ignore": "alertname=\"Watchdog\"",
    "clusterWide": ["SlurmJobsPendingHigh"]
  },
  "logs": {
    "selector": "{job=\"journal\"}",
    "labels": { "unit": "unit", "group": "fn" },
    "datasource": "my-loki-uid"
  },
  "slurm": {
    "partitionsLayout": "${BBUI_SLURM_PARTITIONS_LAYOUT}",
    "partitionsCardsMax": "${BBUI_SLURM_PARTITIONS_CARDS_MAX}",
    "timeZone": "Europe/Paris"
  }
}
```

Keep only the keys you need. None has a variable. On a live site, Settings shows the values in use to an admin. The demo reads its simulated data with the defaults, so check your names on the live site.

The names of the hosts and of the alerts also decide [when an assignment ends](#what-ends-a-claim).

## Hosts

| Key             | Default            | What it sets                                                                        |
| --------------- | ------------------ | ----------------------------------------------------------------------------------- |
| `hosts.labels`  | `["host", "node"]` | The labels that name the host, in order                                             |
| `hosts.bmcName` | `{host}-bmc`       | How `instance` names a BMC: `{host}` once, where the host's name goes, and no colon |

BBUI takes the first of these labels that the alert has. With none of them, it takes `instance` without its port: `c001:9100` is `c001`, and so is `c001-bmc` with the default `bmcName`. The charts of a host find its series in Prometheus the same way.

A name that is not in the cluster's list of hosts is no host: the alert then counts for the whole cluster.

## Racks and islands

A rack is a group of your inventory, and so is an island: a part of a large cluster, which BlueBanquise calls an iceberg. BBUI knows them by the start of their name.

| Key                  | Default                 | What it sets                                |
| -------------------- | ----------------------- | ------------------------------------------- |
| `hosts.rackPrefix`   | `rack`                  | What the groups that are racks start with   |
| `hosts.islandPrefix` | `["island", "iceberg"]` | What the groups that are islands start with |

Each key takes a text, or a list of 8 at most. A prefix has 1 to 40 letters, digits, `_` or `-`. An empty list, `[]`, means that your site has none.

After the prefix, the group's name must go on with `_`, `-` or a digit:

| Group                      | With the defaults                                                          |
| -------------------------- | -------------------------------------------------------------------------- |
| `rack_r05`, `rack-r05`     | The rack r05                                                               |
| `rack1`                    | The rack 1                                                                 |
| `racks_storage`            | No rack                                                                    |
| `island_2`, `iceberg2`     | Island 2 and Iceberg 2, two islands                                        |
| `r101`                     | No rack. With `"rackPrefix": "r"`, the rack 101, and `rocky` is still none |
| `rack1` and `rack_1`, both | Two racks, which BBUI calls by these full names                            |

A prefix that ends with `_` or `-` takes all that follows it: `rack_` reads `rack_r05`, and not `rack1`.

When a host is in several of these groups:

- The first prefix of the list that one of them has decides. With the defaults, a host in both `iceberg2` and `island3` is in Island 3. Write `["iceberg", "island"]` for the opposite.
- Among the groups of that prefix, BBUI takes the first with `_` after it, then the first of the others.

The two keys cannot have a prefix in common, `rack` and `rack_` being the same one: BBUI then takes both defaults, and a banner says so.

The `rack` label of an alert can be the name that BBUI shows, `r05`, or the whole group, `rack_r05`. BBUI shows any other text as it is, as a rack of its own.

A live site has racks and islands only if its federator gives the groups of each host, which [today's packs do not](../install/live-site.md).

## Alerts

| Key                  | Default                | What it sets                                                                                                                             |
| -------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `alerts.hostDown`    | `alertname="NodeDown"` | The alert that means "this host is down"                                                                                                 |
| `alerts.ignore`      | none                   | The alerts BBUI leaves out of its lists, counts and notifications. The Rules tab still lists [their rules](alert-rules.md#the-rules-tab) |
| `alerts.clusterWide` | `[]`                   | The names of the alerts that are about no host, though a label names the machine that measures                                           |

`alerts.groupBy` is about the look of the Alerts page: [see its values](look.md#the-groups-of-alerts).

On the Operations page, the `hostDown` alert names the problem of its node before a failed check does: "Node down", or "Rack r05 is down" when [most of a rack](tiles.md#operations-thresholds) is.

`hostDown` and `ignore` take what goes between the braces of a PromQL selector: one or more matchers, separated by commas, which must all hold. The operators are `=`, `!=`, `=~` and `!~`. A regex must match the whole label, and a label that the alert does not have reads as empty. For `ignore`, choose labels that the alert rules give, and not the `external_labels` of Prometheus: "Firing alerts" with [the Mixed look](../use/index.md#the-display-button) counts the last 24 hours in Prometheus, where the alerts do not have those. With `cluster!="zephyr"`, its columns would all be empty. Mind [the quotes](index.md#quoting-traps).

The browser reads the regex, not Prometheus. It refuses `[[:alpha:]]`, `\A`, `\z`, a leading `(?i)`, and a backslash before a character that needs none, as in `node\-down`.

### What ends an assignment {#what-ends-a-claim}

With [an account on the packs](../install/packs.md#let-bbui-end-the-claims), BBUI ends an assignment once its nodes are back in production, and a node with an alert is not back. It finds these alerts with four of the keys above:

- `hosts.labels` and `hosts.bmcName` say which node an alert is about. An alert whose node BBUI does not find counts for the whole cluster, and the assignment can end while it is still there.
- An alert that `alerts.ignore` leaves out, or that `alerts.clusterWide` names, keeps no assignment.

A wrong value takes its default here too. The banner of the pages says so, and [the log](index.md#when-a-value-is-wrong) when BBUI starts.

## Logs

| Key                 | Default                   | What it sets                                                                                                                          |
| ------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `logs.selector`     | `{job="syslog"}`          | The streams BBUI reads. At least one matcher must be `=` or `=~` and refuse an empty value: `{job=~".+"}` works, `{job!=""}` does not |
| `logs.labels.host`  | `host`                    | The label that names the host                                                                                                         |
| `logs.labels.unit`  | `app`                     | The label that names the unit, or the program                                                                                         |
| `logs.labels.level` | `level`                   | The label of the level                                                                                                                |
| `logs.labels.group` | none                      | The label of the function group, the group that says what a host is for, such as `fn_compute`. Only if your streams have one          |
| `logs.datasource`   | none (`loki` in the demo) | The uid of Loki in your Grafana, for the links from the logs to Explore                                                               |

BBUI reads these levels, in any case:

- **error**: `emergency`, `emerg`, `panic`, `fatal`, `alert`, `critical`, `crit`, `error`, `err`
- **warning**: `warning`, `warn`
- **info**: `notice`, `informational`, `info`, `debug`, `trace`

`logs.selector` chooses what the pages read. It hides nothing: [an operator's session can ask Loki for the rest](../run/logins.md#what-a-session-can-ask-the-tools).

BBUI also finds the actions of the packs by the unit label: its value must match `bluebanquise-.*-api`. With a wrong label, these actions are missing and no error says so.

Without `logs.labels.group`, BBUI filters a group by the names of its hosts. Past about 2800 names of 5 characters, fewer when they are longer, the Logs page says "Too many hosts".

To find the uid, open the Loki data source in Grafana: it is in the address of the page. The links also need [`BBUI_EXPLORE_URL`](variables.md).

## Slurm's time zone

Slurm gives the time of a drain in the local time of its server, with no zone. Set `slurm.timeZone` to that server's zone, such as `Europe/Paris`. Without it, BBUI takes the zone of the browser, and the age of a drain is wrong for anyone in another one.
