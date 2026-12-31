# The reference monitoring configuration

This folder holds the monitoring configuration that the lab runs, and what it proposes to BlueBanquise.

- **BBUI** is the web interface of this repository, for a BlueBanquise cluster.
- **The lab** is a simulated site to try it on.
- **The packs** are BlueBanquise's own web tools: Supervision, Operation and Slurm.
- **The alerts repository** is mine, `SckyzO/alerts_prometheus`. It holds the alert rules that the lab copies.

The configuration is written as BlueBanquise inventory variables, so that the collection can take it as it is. `make lab-render` turns the four files below, the simulator's inventory and the lab's own rules (`lab/config/rules/prod/`, `lab/config/demo.yml`) into `lab/.render/`, which the lab's containers read. Loki, Apache, BBUI and Grafana also mount files of their own from `lab/config/`. [The lab](../../wiki/develop/lab.md) says how the rest is made.

In this page, "the rewrite" is the coming rewrite of the collection's `prometheus` role. Each variable has one of these statuses, here and in the comments of the files:

- **Exists:** the `prometheus` or `loki` role has it today.
- **Planned:** the rewrite plans it.
- **Proposed:** the lab proposes it, below.
- **Lab:** only the lab uses it, and it is not proposed.

## The files

| File (`inventory/group_vars/all/`) | Holds                                                                                                                                                                                 |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prometheus.yml`                   | The global settings, the hosts of Prometheus, Alertmanager and the IPMI exporter, the scrape mode, the labels, the exporters (one address, or per group) and the IPMI hardware groups |
| `prometheus_alerts.yml`            | The choice of alert files, and the `bluebanquise` group                                                                                                                               |
| `alertmanager.yml`                 | The role's Alertmanager configuration. Only the route's `group_by` and the inhibitions differ from the role's default                                                                 |
| `loki.yml`                         | The loki role's variables, and the proposed `fn` label                                                                                                                                |

In `loki.yml`, every variable is the loki role's except `loki_group_label`, which is proposed.

## What the lab renders from it

| Lab file (rendered)                                                                           | Inventory variable today                                                         | Planned or proposed successor                                               | Status                             |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ---------------------------------- |
| `prometheus.yml`, `global`                                                                    | `prometheus_server_configuration_global`                                         | The same                                                                    | Exists                             |
| Jobs `<group>_node_exporter`, `fn_gpu_dcgm_exporter`                                          | `prometheus_exporters_groups_to_scrape`                                          | The same                                                                    | Exists                             |
| Jobs `ipmi_<hardware group>`                                                                  | `prometheus_ipmi_scrape_hardware_groups`, `prometheus_server_ipmi_exporter_host` | Plus `prometheus_ipmi_collectors: [bmc, ipmi, chassis, dcmi]`               | Planned                            |
| Jobs `slurm_exporter`, `bluebanquise_supervision`                                             | `prometheus_exporters_to_scrape`                                                 | The same                                                                    | Exists                             |
| Jobs `prometheus_master`, `alertmanager`                                                      | The role (the first one)                                                         | `prometheus_server_scrape_alertmanager: true`                               | Planned                            |
| `targets/<job>/bb_targets.yml`                                                                | None (`static_configs`)                                                          | `prometheus_server_scrape_mode: file_sd`                                    | Planned                            |
| `cluster` on every target                                                                     | None                                                                             | `prometheus_additional_labels: { cluster: … }`                              | Planned                            |
| `host`, `fn`, `rack` per target                                                               | None                                                                             | `prometheus_target_inventory_labels: [host, fn, rack]`, default `[]`        | Proposed, new                      |
| `rules/prod/*.yml`, copied from my alerts repository (`lab/config/rules/prod/SOURCE.md`)      | `prometheus_server_additional_alerts`, default `[]`                              | The same variable, with the alerts repository's generic files in the role   | Planned                            |
| `rules/bluebanquise.yml`                                                                      | `prometheus_server_custom_alerts`                                                | A `bluebanquise` file in the role, or `prometheus_server_custom_alerts_dir` | Proposed                           |
| `alertmanager.yml`                                                                            | `prometheus_server_alertmanager_raw_configuration`                               | The same, in `*_matchers`                                                   | Exists; the inhibition is proposed |
| `config.alloy` listener, `job`, `host`, `app`, `level`                                        | The loki role (`loki_syslog_ip`, `loki_syslog_port`)                             | The same                                                                    | Exists                             |
| `config.alloy` `fn` rules                                                                     | None                                                                             | `loki_group_label: fn`: the role renders one rule per function group        | Proposed, new                      |
| `lab/config/loki.yml`, the role's render written once by hand: the lab proposes nothing there | The loki role (`loki_retention_period`…)                                         | The same                                                                    | Exists                             |
| `demo.yml`, the webhook receiver, the demo inhibition                                         | None                                                                             | None                                                                        | Lab                                |
| BBUI's tolerance settings (`wiki/configure/`)                                                 | None                                                                             | `bluebanquise_ui_env` of the `bluebanquise_ui` role                         | Not written yet (#137)             |

## The proposals

| Number                                                                           | For                  | In a sentence                                           | What the upgrade changes                                       |
| -------------------------------------------------------------------------------- | -------------------- | ------------------------------------------------------- | -------------------------------------------------------------- |
| [1](#1-inventory-labels-on-every-target-the-labels-and-file_sd-pr)               | The rewrite          | Every target says its host, its function and its rack   | Nothing changes                                                |
| [2](#2-the-default-inhibition-compares-the-host-the-alertmanager-pr)             | The rewrite          | A critical alert mutes the warning of its own host only | Changes where alerts already carry `host`                      |
| [3](#3-the-bluebanquise-group-and-the-choice-of-alert-files-the-alerts-pr)       | The rewrite          | The alerts and the recording rule that BBUI needs       | Nothing changes, unless the site already lists `ipmi_exporter` |
| [4](#4-the-fn-label-in-loki-the-loki-role-pr)                                    | The `loki` role      | The log lines say the function group of their host      | Nothing changes                                                |
| [5](#5-ssh_check_gpu_nvidia-checks-every-gpus-temperature-a-supervision-pack-pr) | The Supervision pack | The GPU probe reads every GPU                           | Changes at once on a node with several GPUs                    |
| [6](#6-the-api-says-which-group-gives-each-setting-a-supervision-pack-pr)        | The Supervision pack | Two routes say where each setting of a host comes from  | Changes at once: operators can read `on_fail`                  |
| [7](#7-the-host-list-gives-each-hosts-groups-a-federator-pr)                     | The federator        | The list of hosts gives the groups of each one          | Changes at once: viewers can read them                         |
| [8](#8-a-negative-offset-of-a-console-is-refused-an-operation-pack-pr)           | The Operation pack   | A wrong offset is a 400, not a 500                      | Nothing changes for the pack's page                            |
| [9](#9-a-probe-on-a-prometheus-query-and-a-name-after--a-supervision-pack-pr)    | The Supervision pack | A probe compares a Prometheus query with a threshold    | Nothing changes                                                |
| [10](#10-not-checked-for-the-scripts-that-ask-for-it-a-supervision-pack-pr)      | The Supervision pack | A probe can say that it could check nothing             | A new field, empty, and `Unknown` in place of `Never probed`   |
| [11](#11-one-probe-runs-once-alone-a-supervision-pack-pr)                        | The Supervision pack | One probe runs once on a host, and leaves nothing       | A new route, which acts on nothing                             |
| [12](#12-the-api-lists-the-probe-scripts-installed-a-supervision-pack-pr)        | The Supervision pack | A route lists the probe scripts installed               | A new route                                                    |

In the proposals for the Supervision pack, a path such as `files/lib/common.py` starts at `collections/management/roles/bluebanquise_supervision/`.

The rewrite must not change `instance` nor a job name: none of the proposals does. Proposal 9 needs proposal 10. The demo alone uses proposal 11.

The simulator and the lab already play proposals 5, 6, 7 and 9 to 12, so that BBUI can be tried with them. [The lab can also run without the optional ones](../../wiki/develop/lab.md#with-and-without-the-optional-answers).

### 1. Inventory labels on every target (the labels and file_sd PR)

**The change.** `prometheus_additional_labels` (planned) adds `cluster` to every target. `prometheus_target_inventory_labels` (proposed, new, default `[]`) adds the labels it names to every target of a host, from the inventory:

| Target                   | `instance`                                | `host`                                | `fn`               | `rack`   | `cluster` |
| ------------------------ | ----------------------------------------- | ------------------------------------- | ------------------ | -------- | --------- |
| node, dcgm               | `<host>:<port>`, as today                 | `<host>`                              | Its function group | Its rack | Yes       |
| ipmi                     | `<host>-bmc`, the BMC name, as today      | `<host>`, the host the BMC belongs to | The same           | The same | Yes       |
| slurm, supervision       | `mg1:<port>`                              | None                                  | None               | None     | Yes       |
| prometheus, alertmanager | `<host>:<port>`, as the role renders them | None                                  | None               | None     | Yes       |

An exporter that reports on other hosts gets no `host` on its target. The Supervision exporter's own `host` label then reaches Prometheus unchanged: `honor_labels` stays false, and nothing is renamed to `exported_host`.

**Why.** An alert or a chart finds its host in one label, whatever the exporter. Today the host of an IPMI series is only in the BMC name, and the host of a node series is in `instance`, with its port. `rack` lets Alertmanager group the alerts of a rack. `fn` lets a rule choose the hosts it watches.

**What changes for a site.** Nothing with `[]`.

**Open.** The lab takes `rack` from the simulator's inventory. Where a BlueBanquise inventory keeps the racks is a question for the rewrite.

### 2. The default inhibition compares the host (the Alertmanager PR)

**Today.** The role's default rule (`source_match`, `target_match`, `equal: [alertname, cluster, service]`) compares no host. A critical `HostOutOfMemory` on one host mutes the `HostOutOfMemory` warning of every other host of the cluster.

**The change.**

```yaml
inhibit_rules:
  # The role's default rule, in matchers, with host added to equal.
  - source_matchers: ['severity="critical"']
    target_matchers: ['severity="warning"']
    equal: [alertname, cluster, service, host]
  # A host down mutes its Supervision error and its BMC.
  - source_matchers: ['alertname="HostInstanceDown"', 'job=~".+_node_exporter"', 'host=~".+"']
    target_matchers: ['alertname=~"BlueBanquiseHostError|IpmiExporterDown"']
    equal: [host]
```

- **The first rule** now mutes the warning on the same host only. `make lab-test-slow` checks it (`lab/tests/slow/inhibit.test.ts`).
- **The second rule** is what BBUI expects: a host that is down mutes its Supervision error and its BMC alert. Its alerts come from proposal 3 and from the alerts repository, so it does nothing before they load. Without `host=~".+"`, on a site with no `host` label, any node down would mute every `IpmiExporterDown`.

**What changes for a site.** Nothing where alerts carry no `host`: Alertmanager treats a missing label and an empty one as the same, and none of the role's alert files has it. A site whose alerts already carry `host` sees that a critical alert no longer mutes the warning on its other hosts. That is the fix, and the release notes should call it a behaviour change.

**A limit.** `HostHighCpuLoad`, `HostCpuHighIowait` and `HostSystemSaturation`, in the alerts repository's `cpu.yml`, carry no `host`, because their recording rules drop it. Their critical still mutes their warning on every host. Those rules should keep `host` and `fn`.

**Not proposed: the route.** The lab groups by `[alertname, cluster, rack]`, so that a rack without power gives one notification. The role's default stays `[alertname, job]`, and a site sets its own.

### 3. The `bluebanquise` group and the choice of alert files (the alerts PR)

**The change,** in two parts.

- **The choice of files.** `prometheus_server_additional_alerts: [up, cpu, memory, hwmon, ipmi_exporter, slurm, prometheus-alert]` names the files of the alerts repository to load. The lab has them unchanged, at the commits that `lab/config/rules/prod/SOURCE.md` names. The role already ships an `ipmi_exporter.yml`, with other alerts: this pull request has to decide which file keeps the name.
- **The `bluebanquise` group,** a file of the role or one in `prometheus_server_custom_alerts_dir`:

  ```yaml
  - alert: BlueBanquiseHostError
    expr: bluebanquise_supervision_host_state{state="error"} == 1
    for: 1m
    labels:
      severity: critical
    annotations:
      summary: '{{ $labels.host }} is in error in Supervision'
  - record: instance:node_memory_used:percent
    expr: 100 * (1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes)
  ```

**Why.** BBUI needs both rules. The first uses a metric that the Supervision pack's exporter already gives, on `127.0.0.1:9810` by default. It never fires on a host in maintenance, which the pack never sets to `error`, and its `for` keeps a scrape between two passes from making it flap. The second feeds BBUI's memory chart.

**CPU alerts must leave the compute nodes out.** A busy compute node is at full load, so `HostHighCpuLoad` (above 85 %) would fire on every one of them. With the `fn` label, the collection's copy of `cpu.yml` can choose its hosts. The selector goes in the recording rules, for example `node_cpu_seconds_total{mode="idle", fn!~"fn_compute|fn_gpu"}`, or the rules keep `fn` in their `by`: the alerts read the recorded series, which have no `fn` today.

**What changes for a site.** Nothing where the variable is `[]`, its default: a file loads only when a site names it. A site that already lists `ipmi_exporter` would get other alerts if the new file takes that name.

Once loaded, `PrometheusAlertmanagerE2eDeadManSwitch` fires forever, at `critical`, by design: its absence means that the alerting chain is broken. BBUI can hide it with `alerts.ignore`.

### 4. The `fn` label in Loki (the loki role PR)

**The change.** With `loki_group_label: fn` (proposed, new), the role renders one Alloy rule per function group of the inventory:

```alloy
rule {
  source_labels = ["__syslog_message_hostname"]
  regex = "c001|c002|…"
  target_label = "fn"
  replacement = "fn_compute"
}
```

The other labels are the role's. A host name that is not a DNS label would need escaping in the regex: the lab's render refuses one.

**Why.** BBUI's Logs page filters by function group. Without the label, it has to list the names of the hosts. The name is that of the Prometheus label of proposal 1, and BBUI's setting for it is `logs.labels.group`.

**What changes for a site.** Nothing: without the variable, the role renders no rule.

### 5. `ssh_check_gpu_nvidia` checks every GPU's temperature (a Supervision pack PR)

**Today.** The probe (`collections/management/roles/bluebanquise_supervision/files/probes/`) compares one temperature with its argument, 85 °C by default:

```bash
TEMP=$(nvidia-smi --query-gpu=temperature.gpu --format=csv,noheader | head -n1)
```

The query prints one line per GPU, and `head -n1` keeps the first. Any other GPU can run above the argument while the probe passes.

**The change.** Compare every line, and fail when a GPU is above the argument. The message names each such GPU, numbered from 0, separated by commas:

```text
CRITICAL: GPU temperature too high (GPU 2: 92C, threshold 85C)
```

The "Checks" column of the pack README then says "temperature of every GPU".

**In the lab.** `make lab-scenario S=gpu` heats GPU 2 of g042, which today's probe would not see. `make lab-packs` holds an exception for the difference (`lab/packs/exceptions.ts`), to remove the day the pack takes this proposal.

**What changes for a site.** Nothing on a node with one GPU. On a node with several, a hot GPU other than the first now fails the probe: the host goes into error until someone acknowledges it, and `actions.on_fail` runs, which may drain the node. That is the fix, and the release notes should call it a behaviour change.

### 6. The API says which group gives each setting (a Supervision pack PR)

**Today.** `templates/hosts.yml.j2` merges `bluebanquise_supervision_checks` for each host, group after group, in the order they are written. For one probe or action the later group wins, and so it does for `drift_check` and `ssh.username`. `hosts.yml` keeps the result and not where it came from, and no route answers the configuration. An operator who wants to change a probe has to work out from the inventory which group set it.

**The change,** in one pull request:

- **`templates/hosts.yml.j2`** notes the source of each setting while it merges them. Nothing that it writes today changes. The lines to add are in [`proposals/hosts.yml.j2.md`](proposals/hosts.yml.j2.md).
- **`files/probes/check_bmc`** reads the whole of `hosts.yml`, which gets larger, with `yaml.safe_load`. It must be changed to read it quickly: `yaml.CSafeLoader` when PyYAML has libyaml, as `files/lib/common.py` does.
- **The API** gets two routes, below, both at the `operator` level (`ROUTE_LEVELS`). It reads both from `hosts.yml` when it starts. `load_hosts` (`files/lib/common.py`) returns the `hosts` key only and is shared: it stays as it is, and the API reads `groups` itself.

`GET /api/hosts/<host>/config` gives the merged configuration of a host, or a 404 (`<host> is not a supervised host`). For g042 of the lab, without the probe of proposal 9:

```json
{
  "host": "g042",
  "groups": [
    { "name": "fn_gpu", "hosts": 64 },
    { "name": "hw_dell_xe8640", "hosts": 64 },
    { "name": "os_rocky9", "hosts": 488 },
    { "name": "rack_g03", "hosts": 16 }
  ],
  "probes": {
    "ssh_check_dmesg_errors": { "value": "crit", "group": "fn_gpu", "overrides": [] },
    "ssh_check_fs_usage": {
      "value": "/ 95",
      "group": "rack_g03",
      "overrides": [{ "group": "fn_gpu", "value": "/ 90" }]
    },
    "ssh_check_services": {
      "value": "sshd,slurmd,nvidia-persistenced",
      "group": "fn_gpu",
      "overrides": []
    },
    "ssh_check_gpu_nvidia": { "value": "85", "group": "fn_gpu", "overrides": [] },
    "ssh_check_ib_errors": { "value": null, "group": "fn_gpu", "overrides": [] },
    "check_bmc": { "value": null, "group": "hw_dell_xe8640", "overrides": [] },
    "ssh_check_pcie_aer_errors": { "value": null, "group": "hw_dell_xe8640", "overrides": [] },
    "ssh_check_disk_smart": { "value": null, "group": "hw_dell_xe8640", "overrides": [] }
  },
  "drift_check": { "value": true, "group": "fn_gpu", "overrides": [] },
  "actions": {
    "on_fail": {
      "value": "sudo /usr/bin/scontrol update nodename=$SUPERVISION_HOST state=drain reason=\"supervision: $SUPERVISION_PROBES\"",
      "group": "fn_gpu",
      "overrides": []
    }
  },
  "ssh_username": { "value": "root", "group": "os_rocky9", "overrides": [] }
}
```

- Every setting has one shape: its value, the group that gives it, and the values that lost, in merge order. `group` is null for a default of the role.
- `groups` lists the host's groups that have a block in the variable, `all` included, in merge order, each with its number of supervised hosts.
- The probes come by name, not in the order of this example: `to_nice_yaml` sorts the keys of a mapping.

`GET /api/groups` gives the block of each group before any merge, in the order written, as `{"groups": [...]}`. One entry:

```json
{
  "name": "rack_g03",
  "hosts": [
    "g033",
    "g034",
    "g035",
    "g036",
    "g037",
    "g038",
    "g039",
    "g040",
    "g041",
    "g042",
    "g043",
    "g044",
    "g045",
    "g046",
    "g047",
    "g048"
  ],
  "probes": { "ssh_check_fs_usage": "/ 95" },
  "drift_check": null,
  "actions": {},
  "ssh_username": null
}
```

- `hosts` has the supervised hosts of the group, and is empty when there is none.
- `null` means "not set by this group". For a probe, it means "no argument".

**What the routes never return.** The `bmc` entry of a host, with its address and its credentials, and the `expected` values of the drift check.

**What changes for a site,** even one that never calls the routes:

- **Every operator can read `on_fail`,** which no route returns today. A site with a secret in it moves the secret out before it upgrades. `$SUPERVISION_HOST` and `$SUPERVISION_PROBES` stay as names, but an Ansible variable is replaced by its value, from a vault too. The routes show the arguments of the probes too, with Ansible variables replaced in the same way. `GET /api/hosts/<host>` already shows those of the last pass.
- **`hosts.yml` grows,** from 243 kB to 899 kB for the 488 hosts of the lab.
- The first run of the new role rewrites the file and restarts the services, as any change to it does.

Tried on the template alone, rendered from the lab's inventory: every key that the daemons read today is as before. Not tried: the routes on the pack itself.

### 7. The host list gives each host's groups (a federator PR)

**Today.** `GET /webui/cluster/api/hosts` (viewer) gives each host with its function group only. Its other groups are in `GET /webui/cluster/api/hosts/<host>` (operator), one request per host.

**The change.** One field, `groups`, on each host of the list:

```json
{
  "hosts": [
    {
      "host": "c017",
      "group": "fn_compute",
      "groups": ["fn_compute", "hw_supermicro_as2125", "os_rocky9", "rack_r01"]
    }
  ]
}
```

It is one line in `get_hosts` (`collections/management/roles/bluebanquise_federator/files/bluebanquise-federator`). `hosts.yml` already holds the groups of each host, sorted:

```python
# today
answer.append({'host': hostname, 'group': hosts[hostname]['group']})
# proposed
answer.append({'host': hostname, 'group': hosts[hostname]['group'], 'groups': hosts[hostname]['groups']})
```

**Why.** BBUI reads the rack, the hardware and the OS of a host from its `rack_`, `hw_` and `os_` groups, for its columns, its filters and "Group by rack". Without the field, it works and leaves those parts out.

**What changes for a site.**

- **A viewer sees more.** Today reading the other groups of a host needs the operator level. With the field, every viewer can read the names of all the inventory groups of every host, not only the three kinds that BBUI uses. The network interfaces stay at the operator level. That is for the BlueBanquise developers to accept.
- The answer is longer, and a client that does not know the field ignores it.

### 8. A negative `offset` of a console is refused (an Operation pack PR)

**Today.** `GET /webui/operation/api/hosts/<host>/console?offset=-1&inode=<inode>`, with the inode of the host's log, answers a 500 and Flask's error page. `get_host_console` (`collections/management/roles/bluebanquise_operation/files/bluebanquise-operation-api`) takes any whole number, and `read_console` (`files/lib/common.py`) then seeks before the start of the file.

**The change.** A 400 with `offset and inode must be numbers`, as an offset such as `x` already gets. One more condition, where both are read:

```python
offset = int(request.args.get('offset'))
inode = int(request.args.get('inode'))
if offset < 0:
    raise ValueError
```

**Why.** A 500 tells the operator that the pack is broken, for a mistake of the caller.

**In the lab.** It does not play this one: it gives the whole log again. `make lab-packs` holds an exception for the difference (`lab/packs/exceptions.ts`), to look at again the day the pack takes this proposal.

**What changes for a site.** Nothing for the pack's page nor for BBUI: neither sends a negative offset.

### 9. A probe on a Prometheus query, and a name after `@` (a Supervision pack PR)

**Today.** Every probe but `check_bmc` runs on the host. What Prometheus already has, such as the temperature of a GPU's memory, cannot stop a node: an alert tells someone, and drains nothing. And a host runs each script once, since `run_probe` (`files/bluebanquise-supervision-probe`) looks for a script that has the name of the probe: `ssh_check_fs_usage` watches `/` or `/var`, not both.

**The change,** in two parts. It needs proposal 10, in the same pull request or before it. With today's daemon every exit code but 0 is an error, so a Prometheus that is down would put every host with such a probe in error, and drain it where `on_fail` does so.

**A name after `@`,** for every script:

```yaml
bluebanquise_supervision_checks:
  fn_gpu:
    probes:
      ssh_check_fs_usage: / 90
      ssh_check_fs_usage@var: /var 85
      check_prometheus@node_temperature: "'max by (host) (node_hwmon_temp_celsius)' above 95"
```

The daemon looks for a script named as the whole key, as today, then for the one named before the `@`. The whole key stays the name of the probe everywhere else: in `probes.yml`, the events, `SUPERVISION_PROBES`, the exporter, and the merge of the groups.

- `files/bluebanquise-supervision-probe`: a function, and `script_path = script_of(settings, probe_name)` in `run_probe`:

  ```python
  def script_of(settings, probe_name):
      """Script of a probe: the one of that name, else the one named before the "@". A name after
      "@" lets a host run a script twice: ssh_check_fs_usage and ssh_check_fs_usage@var."""
      path = os.path.join(settings['probes_path'], probe_name)
      if os.path.isfile(path):
          return path
      return os.path.join(settings['probes_path'], probe_name.split('@')[0])
  ```

- `templates/hosts.yml.j2`: a host gets the address and the credentials of its BMC when it has the key `check_bmc`. A key such as `check_bmc@night` must count too:

  ```jinja
  {% if ns.probes | select('match', '^check_bmc(@|$)') | list | length > 0 and hv['bmc'] is defined and hv['hw_board_authentication'] is defined %}
  ```

**The script, `check_prometheus`,** in `files/probes/`, a folder that the role installs whole. The whole draft is in [`proposals/check_prometheus`](proposals/check_prometheus). It runs on the management host, as `check_bmc` does: `check_prometheus <host> <query> above|below <threshold>`, with the query between quotes.

| Exit code      | When                                                                                                 | What it writes                                                                                                                                             |
| -------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0              | No value is beyond the threshold. A value equal to it passes                                         | `OK: 71.2 (threshold 95)`                                                                                                                                  |
| 2              | A value is beyond it. With several series for the host, one is enough, and the text has the furthest | `Value too high (97.4, threshold 95)`, or `Value too low (…)` with `below`                                                                                 |
| 3, not checked | There is nothing to compare, a value is not a number, or the arguments or the settings are wrong     | `Prometheus did not answer (http://mg1:9090, timeout after 10 s)`, `No value for g013 in Prometheus`, or the words of Prometheus when it refuses the query |

**One question for a whole pass.** Every host of a group asks the same thing. The first one asks, the others wait for its answer, which is kept for a minute, and so is a silence. So a value can be a minute old, for "Probe now" as well. The script stops by itself after 30 seconds, before the daemon does at 60 and counts it as failed.

**Two settings of the role,** in `defaults/main.yml`:

```yaml
# check_prometheus probe: the address of Prometheus (http://mgt1:9090), and the label that names the
# host in its series. With instance, the port is taken off.
bluebanquise_supervision_prometheus_url: ''
bluebanquise_supervision_prometheus_host_label: host
```

- `host` is the label of proposal 1, or one that the site sets itself. A site without it sets `instance`: `g013:9100` is then g013, and the series of an exporter that reports on other hosts belong to none.
- `templates/bluebanquise-supervision.yml.j2` writes both, as `prometheus_url` and `prometheus_host_label`, with `prometheus_cache_path`. That folder, `/var/lib/bluebanquise-supervision/prometheus`, is one more fixed path in `vars/main.yml` and one more line in "Create data directories" (`tasks/main.yml`).

**The pack's README** gets a row for `check_prometheus` under "Probes", the `@` under "Define what to check", and the two variables.

**A limit: a Prometheus with a login, or with a certificate the system does not know.** The script sends no login, and trusts the certificate authorities of the system. The `prometheus` role has a setting for each, both off by default:

- With `prometheus_server_enable_basic_auth: true`, every host with such a probe is "not checked": `Prometheus answered 401 (http://mg1:9090)`. A login in the address does not help: the script refuses that address, and does not write it, since the pages show the text of a probe.
- With `prometheus_server_enable_tls: true`, the address starts with `https://`, and the management host must trust the authority of the certificate, which must have the name in the address.

**What changes for a site.** Nothing until it writes a probe with a `@` or sets the address. The settings file changes, so the first run of the new role restarts the services. A probe on a query is a probe like the others: over the threshold, it latches an error and runs `on_fail`.

Tried on a copy of the role: the template, and the script against a small HTTP server that answers as Prometheus does. Not tried: a real Prometheus, a real SSH probe with a name after `@`, the role's tasks. The simulator and the lab play one such probe, `check_prometheus@node_temperature`, with `above` only. They do not run this script.

### 10. "Not checked", for the scripts that ask for it (a Supervision pack PR)

**Today.** A probe passes, exit code 0, or is an error, anything else. A script that could check nothing has to choose: an error that drains a healthy node, or an "OK" that nobody verified.

**The change.** Exit code 3 means "not checked", only for a script that has this line:

```text
# Exit 3: not checked
```

For any other script 3 stays an error: `systemctl status` ends with 3 for a stopped service, and a site's own script may pass it on.

- **A probe not checked is no error.** It writes no event, runs no action, and does not end an error that is not acknowledged. The rest of the pass gives the state of the host. When nothing else was checked, not even SSH or the drift, the host is `unknown`.
- **It keeps what the probe last found,** in `last_checked`: whether that was an error, and when. No event says it of a fault seen in a maintenance, or on a host already in error. Without it, a probe that failed, then could not be checked, would look like one that never failed, and its host could go back to production.

**File by file:**

- **`files/bluebanquise-supervision-probe`.** `run_probe` reads the script for the line, `probe_host` returns the results it has written instead of the names that failed, and `probe_job` ends the job with a line about them:

  ```python
  def says_not_checked(script_path):
      with open(script_path, 'rb') as f:
          return b'# Exit 3: not checked' in f.read().splitlines()

  # in run_probe
  not_checked = exit_code == 3 and says_not_checked(script_path)
  result = {
      'args': probe_args,
      'exit_code': exit_code,
      'error': exit_code != 0 and not not_checked,
      # the rest as today
  # and its line in the log
  outcome = 'NOT CHECKED' if not_checked else 'ERROR' if result['error'] else 'OK'

  # at the end of probe_host, the line of the whole pass
  logging.info('[%s] Done: %s', hostname, common.verdict(data))

  # in probe_host, before the probes run
  previous = common.read_probes(settings, hostname)
  # and after each of them
  if common.is_not_checked(results[probe_name]):
      results[probe_name]['last_checked'] = common.last_checked(previous, probe_name)

  # in probe_job
  state = 'failed' if data['failed'] else 'success'
  common.update_job(settings, job_id, state, '{}: {}'.format(hostname, common.verdict(data)))
  ```

- **`files/lib/common.py`.** `probes.yml` keeps its format: `exit_code: 3` with `error: false` is a probe not checked. A file written before the upgrade has `error: true` there, and reads as it did. `last_checked` is on a probe not checked alone: the result of the pass before when that one could check, else what that pass had kept, and null when no pass could. Any error counts, one with no exit code too (a timeout, a probe skipped without SSH).

  ```python
  def is_not_checked(result):
      return result['exit_code'] == 3 and not result['error']


  def last_checked(previous, probe_name):
      """What the last pass that could check a probe found, None when none could."""
      if previous is None or probe_name not in previous['probes']:
          return None
      result = previous['probes'][probe_name]
      if is_not_checked(result):
          return result.get('last_checked')
      return {'time': previous['finished'], 'error': result['error']}


  def not_checked_probes(data):
      return [name for name in data['probes'] if is_not_checked(data['probes'][name])]


  def nothing_checked(data):
      """A pass that says nothing of the host. SSH and the drift check are checks too."""
      return (len(data['probes']) > 0 and len(not_checked_probes(data)) == len(data['probes'])
              and data['ssh'] is None and 'drift' not in data)


  def verdict(data):
      """What a pass found, in a line."""
      if len(data['failed']) > 0:
          return 'failed: ' + ', '.join(data['failed'])
      not_checked = len(not_checked_probes(data))
      if not_checked == 0:
          return 'every probe passed'
      total = len(data['probes']) + (data['ssh'] is not None) + ('drift' in data)
      return '{} of {} passed, {} not checked'.format(total - not_checked, total, not_checked)
  ```

  `host_summary` gives `'not_checked': not_checked_probes(probes)` beside `failed`, an empty list for a host never probed, and its test for `unknown` becomes `probes is None or nothing_checked(probes)`.

- **`files/bluebanquise-supervision-api`.** `GET /api/hosts`, `GET /api/hosts/<host>` and `GET /api/hosts/<host>/summary` have the list beside `failed`, and `GET /api/hosts/<host>` has `last_checked` in its results. In `contract_host`, the text of an `unknown` host with a last probe is `1 not checked`, and no longer `never probed`.
- **`files/bluebanquise-supervision`.** `show` writes `[NOT CHECKED]`, with `failed when last checked, <time>` after a failure. `status` adds `not checked: <probes>` to its last column, and its last line counts `unknown` hosts, not `never probed` ones. `probe` ends with 3 when no probe failed and one was not checked: 0 still means that every probe passed.
- **`files/bluebanquise-supervision-exporter`.** A probe not checked has no `bluebanquise_supervision_probe_ok`, which could only be wrong. It has `bluebanquise_supervision_probe_not_checked` at 1, with the same labels.
- **`files/webui/templates/`.** `host.html` gets a `NOT CHECKED` tag, with the same words as `show`. In `index.html`, `Never probed` becomes `Unknown`, and the text of a host names its probes not checked.
- **The pack's README:** the exit codes under "Adding a probe", those of `probe` under "Command line tool", the grey hosts under "WebUI", the states under "Summary, for the federator", `success` under "Probe jobs", and the metric.
- **In [`user_interface`](https://github.com/bluebanquise/user_interface), the repository where the packs are developed, `files/openapi.yaml` too:** `success` no longer means that every probe passed, `unknown` no longer means "never probed" alone, `not_checked` beside `failed` in `HostState` and in the answer of `/api/hosts/{hostname}/summary`, and `last_checked` in the result of a probe.

**An example,** g001 while Prometheus is down, after a maintenance in which its last check found it too hot. `GET /api/hosts/g001`, cut to what changes:

```json
{
  "summary": {
    "host": "g001",
    "state": "ok",
    "latched": false,
    "failed": [],
    "not_checked": ["check_prometheus@node_temperature"]
  },
  "probes": {
    "failed": [],
    "probes": {
      "check_prometheus@node_temperature": {
        "exit_code": 3,
        "error": false,
        "stdout": "Prometheus did not answer (http://mg1:9090, timeout after 10 s)\n",
        "last_checked": { "time": "2026-12-11T09:46:12+00:00", "error": true }
      }
    }
  }
}
```

The job of its probe ends with `g001: 10 of 11 passed, 1 not checked`, and the exporter gives:

```text
bluebanquise_supervision_probe_not_checked{host="g001",group="fn_gpu",probe="check_prometheus@node_temperature"} 1
```

**What changes for a site.** No script of the pack has the line today, so no result moves until a site uses one: `not_checked` is new in the answers, and empty. `Never probed` becomes `Unknown` in the WebUI, and `unknown` in the last line of `status`. Once a site uses one:

- **An alert on `bluebanquise_supervision_probe_ok == 0` ends when the probe is no longer checked:** the series goes away, and Prometheus resolves the alert though nobody saw the fault end. A site with such a rule adds one on `bluebanquise_supervision_probe_not_checked == 1`, with a `for` longer than a pass. `bluebanquise_supervision_host_state{state="error"}`, which proposal 3 uses, does not have this: the host stays in error until someone acknowledges it.
- **A job of a probe ends `success` when nothing failed,** and no longer only when every probe passed. A client that waits for `success` before it brings a node back has to read the job's message, or `not_checked` of the host.
- **`unknown` no longer means "never probed" alone.** When Prometheus stops, a host with nothing but a probe on a query is `unknown`, and so is the whole cluster in `/api/summary`, unless a host is in error.

Tried on a copy of the pack: the daemon and its jobs, the exporter's text, the API's text for a host, `status`, `show`, the exit code of `probe`, and `last_checked`. Not tried: the two pages in a browser, and the words that `show` adds for `last_checked`.

### 11. One probe runs once, alone (a Supervision pack PR)

**Today.** The only way to see what a probe says of a host is to put it in the inventory, apply the role and wait for a pass. If the probe is wrong, or its threshold too low, that pass is an error on every host of the group, and drains them where `on_fail` does so. "Probe now" runs all the probes of a host, with the arguments of the inventory, and counts as a pass.

**The change.** One route, for operators, `POST /api/hosts/<host>/test`, which runs one installed script once on one host:

```json
{ "probe": "ssh_check_fs_mount", "args": "/scratch 10.20.5.1@o2ib:/scratch" }
```

It answers a 202 with a job, as "Probe now" does: `{ "job": "…", "url": "api/jobs/…", "message": "Test of ssh_check_fs_mount on c017 requested" }`. `GET /api/jobs/<job>` gives the job, with `action` at `test`. Once it ends, the job has one more field, `result`, with the fields of a probe in a pass:

```json
{
  "args": "/scratch 10.20.5.1@o2ib:/scratch",
  "exit_code": 2,
  "error": true,
  "duration": 0.4,
  "stdout": "CRITICAL: /scratch is not mounted",
  "stderr": ""
}
```

- **It leaves nothing on the host.** No event, no `on_fail`, no notification, and the last pass stays as it was. The state of the job says whether the test ran, not whether the probe passed.
- `probe` is the name of a script that `GET /api/probes` lists, never a path. A probe with a name after `@` ([proposal 9](#9-a-probe-on-a-prometheus-query-and-a-name-after--a-supervision-pack-pr)) is tested by its script.
- `args` may be left out. For a script that runs on the host (`ssh_…`), they are plain words: letters, digits, spaces and `/ . , : @ + - _ = %`.
- A wrong body, a script that is not installed or other characters are a 400, a host that Supervision does not have a 404, and a `check_bmc` on a host whose configuration has no access to its BMC a 409.
- One `AUDIT` line says who asked, with `action="test"`, the host and the script.

**Why.** "Test a probe" of BBUI, on the page of a host, runs one with other arguments. "Add a probe" tries the new one on 16 hosts at most, and says which would fail, before a line goes in the inventory.

**What changes for a site.** One more route, which operators can call. Nothing runs until one does.

Not tried: the route on the pack itself.

### 12. The API lists the probe scripts installed (a Supervision pack PR)

**Today.** A site puts its probe scripts in the folder of the pack's own, on the management host, and nothing in the API says which ones are there. Someone who writes a new probe in the inventory finds out at the first pass: a missing script is an error on every host of the group, and drains them where `on_fail` does so.

**The change.** One read route, for operators, `GET /api/probes`:

```json
{
  "test": true,
  "probes": [
    { "name": "check_bmc", "runs_on": "management", "usage": null },
    { "name": "ssh_check_fs_usage", "runs_on": "host", "usage": "ssh_check_fs_usage /path 80" }
  ]
}
```

- `probes` has the executable files of the folder, by name. `ssh_gather` is among them, though it is no probe: a client leaves it out.
- `runs_on` is `host` for a name that starts with `ssh_`, which the daemon runs over SSH, and `management` for any other.
- `usage` is the text after the first `# Usage:` of the script, or null.
- `test` says whether the pack can run one probe alone, on demand, which is [proposal 11](#11-one-probe-runs-once-alone-a-supervision-pack-pr). It is `false` without it: a client cannot find that out by trying, since a trial that works runs a probe.

**Why.** "Add a probe" of BBUI lists the scripts of the site, its own among them. A probe on a Prometheus query gets its lines only when `check_prometheus` is in the list. Without the route, BBUI lists the scripts that the pack ships, and takes the site as one without `check_prometheus`.

**What changes for a site.** One more route to read. It shows names and usage lines to operators, and no argument, no path and no content of a script.

Not tried: the route on the pack itself.

## What only the lab uses

The render adds these to the reference. None of them is proposed:

- `lab/config/demo.yml`: four alerts named `Demo…`, with `demo="true"` and short delays, for the scenarios;
- the receiver, a webhook to the site, with `group_wait` 45 s and `group_interval` 1 min, so that a rack's alerts land in one notification;
- one more inhibition: `DemoHostDown` mutes `BlueBanquiseHostError`, `IpmiExporterDown` and `DemoBMCDown` on the same host.

## Checking it

- `make lab-render` writes `lab/.render/`.
- `make lab-check` runs `promtool` and `amtool` on the render, at the versions the lab runs and at the floor the rewrite targets (Prometheus 2.55.1, Alertmanager 0.28.1), then `alloy validate` and `loki -verify-config`.
- `make lab-test` and `make lab-test-slow` run the lab tests against it.

Once the role can render file_sd, its render of the lab's inventory should equal `lab/.render/`, and the lab can swap its own render for the role's. When the rewrite decides names and labels, only this folder and BBUI's defaults change.
