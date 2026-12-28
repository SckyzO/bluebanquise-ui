# Match your site's names

BBUI finds the host of an alert, a chart or a log line by its labels. If your site uses other names than the defaults, say so in [your template](index.md#use-a-template):

```json
{
  "hosts": {
    "verdictColor": "${BBUI_HOST_VERDICT_COLOR}",
    "labels": ["nodename"],
    "bmcName": "bmc-{host}"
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

## Hosts

| Key             | Default            | What it sets                                                                        |
| --------------- | ------------------ | ----------------------------------------------------------------------------------- |
| `hosts.labels`  | `["host", "node"]` | The labels that name the host, in order                                             |
| `hosts.bmcName` | `{host}-bmc`       | How `instance` names a BMC: `{host}` once, where the host's name goes, and no colon |

BBUI takes the first of these labels that the alert has. With none of them, it takes `instance` without its port: `c001:9100` is `c001`, and so is `c001-bmc` with the default `bmcName`. The charts of a host find its series in Prometheus the same way.

A name that is not in the cluster's list of hosts is no host: the alert then counts for the whole cluster.

## Alerts

| Key                  | Default                | What it sets                                                                                                                             |
| -------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `alerts.hostDown`    | `alertname="NodeDown"` | The alert that means "this host is down"                                                                                                 |
| `alerts.ignore`      | none                   | The alerts BBUI leaves out of its lists, counts and notifications. The Rules tab still lists [their rules](alert-rules.md#the-rules-tab) |
| `alerts.clusterWide` | `[]`                   | The names of the alerts that are about no host, though a label names the machine that measures                                           |

On the Operations page, the `hostDown` alert names the problem of its node before a failed check does: "Node down", or "Rack r05 is down" when [most of a rack](tiles.md#operations-thresholds) is.

`hostDown` and `ignore` take what goes between the braces of a PromQL selector: one or more matchers, separated by commas, which must all hold. The operators are `=`, `!=`, `=~` and `!~`. A regex must match the whole label, and a label that the alert does not have reads as empty. Mind [the quotes](index.md#quoting-traps).

The browser reads the regex, not Prometheus. It refuses `[[:alpha:]]`, `\A`, `\z`, a leading `(?i)`, and a backslash before a character that needs none, as in `node\-down`.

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

BBUI also finds the actions of the packs by the unit label: its value must match `bluebanquise-.*-api`. With a wrong label, these actions are missing and no error says so.

Without `logs.labels.group`, BBUI filters a group by the names of its hosts. Past about 2800 names of 5 characters, fewer when they are longer, the Logs page says "Too many hosts".

To find the uid, open the Loki data source in Grafana: it is in the address of the page. The links also need [`BBUI_EXPLORE_URL`](variables.md).

## Slurm's time zone

Slurm gives the time of a drain in the local time of its server, with no zone. Set `slurm.timeZone` to that server's zone, such as `Europe/Paris`. Without it, BBUI takes the zone of the browser, and the age of a drain is wrong for anyone in another one.
