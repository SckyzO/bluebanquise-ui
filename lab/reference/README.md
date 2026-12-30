# The reference monitoring configuration

This folder holds the monitoring configuration the lab runs. It is written as BlueBanquise inventory variables, so the monitoring rewrite of the collection can take it as it is. `make lab-render` turns these four files, the simulator's inventory and the lab's own rules (`lab/config/rules/prod/`, `lab/config/demo.yml`) into `lab/.render/`. What the four files cover, the lab's containers take from the render only. Loki, Apache, BBUI and Grafana also mount files of their own from `lab/config/`. [The lab](../../wiki/develop/lab.md) says how the rest is made.

The comments in `prometheus.yml`, `prometheus_alerts.yml` and `alertmanager.yml`, and the table below, give each variable one of these statuses. In `loki.yml`, every variable is the loki role's except `loki_group_label`, which is proposed.

- **Exists:** the `prometheus` or `loki` role has the variable today.
- **Planned:** the rewrite of the `prometheus` role plans it.
- **Proposed:** the lab proposes it, in proposals 1 to 4 below. Proposal 5 changes a probe of the Supervision pack, proposal 6 adds two routes to it, proposal 7 adds a field to an answer of the federator, proposal 8 changes the status of a refusal of the Operation pack, proposal 10 adds a third result to a probe of the Supervision pack, and proposal 12 adds a route to that pack: none of the six is a variable. Proposal 9 adds a probe to that pack, with two variables of its role that no file here sets.
- **Lab:** only the lab uses it, and it is not proposed.

## The files

| File (`inventory/group_vars/all/`) | Holds                                                                                                                                                                                 |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prometheus.yml`                   | The global settings, the hosts of Prometheus, Alertmanager and the IPMI exporter, the scrape mode, the labels, the exporters (one address, or per group) and the IPMI hardware groups |
| `prometheus_alerts.yml`            | The choice of alert files, and the `bluebanquise` group                                                                                                                               |
| `alertmanager.yml`                 | The role's Alertmanager configuration. Only the route's `group_by` and the inhibitions differ from the role's default                                                                 |
| `loki.yml`                         | The loki role's variables, and the proposed `fn` label                                                                                                                                |

## What the lab renders from it

| Lab file (rendered)                                                                           | Inventory variable today                                                         | Planned or proposed successor                                                | Status                             |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------- |
| `prometheus.yml`, `global`                                                                    | `prometheus_server_configuration_global`                                         | The same                                                                     | Exists                             |
| Jobs `<group>_node_exporter`, `fn_gpu_dcgm_exporter`                                          | `prometheus_exporters_groups_to_scrape`                                          | The same                                                                     | Exists                             |
| Jobs `ipmi_<hardware group>`                                                                  | `prometheus_ipmi_scrape_hardware_groups`, `prometheus_server_ipmi_exporter_host` | Plus `prometheus_ipmi_collectors: [bmc, ipmi, chassis, dcmi]`                | Planned                            |
| Jobs `slurm_exporter`, `bluebanquise_supervision`                                             | `prometheus_exporters_to_scrape`                                                 | The same                                                                     | Exists                             |
| Jobs `prometheus_master`, `alertmanager`                                                      | The role (the first one)                                                         | `prometheus_server_scrape_alertmanager: true`                                | Planned                            |
| `targets/<job>/bb_targets.yml`                                                                | None (`static_configs`)                                                          | `prometheus_server_scrape_mode: file_sd`                                     | Planned                            |
| `cluster` on every target                                                                     | None                                                                             | `prometheus_additional_labels: { cluster: … }`                               | Planned                            |
| `host`, `fn`, `rack` per target                                                               | None                                                                             | `prometheus_target_inventory_labels: [host, fn, rack]`, default `[]`         | Proposed, new                      |
| `rules/prod/*.yml`, copied from my alerts repository (`lab/config/rules/prod/SOURCE.md`)      | `prometheus_server_additional_alerts`, default `[]`                              | The same variable, with the alerts repository's generic files in the role    | Planned                            |
| `rules/bluebanquise.yml`                                                                      | `prometheus_server_custom_alerts`                                                | A `bluebanquise` file in the role, or `prometheus_server_custom_alerts_dir`  | Proposed                           |
| `alertmanager.yml`                                                                            | `prometheus_server_alertmanager_raw_configuration`                               | The same, in `*_matchers`                                                    | Exists; the inhibition is proposed |
| `config.alloy` listener, `job`, `host`, `app`, `level`                                        | The loki role (`loki_syslog_ip`, `loki_syslog_port`)                             | The same                                                                     | Exists                             |
| `config.alloy` `fn` rules                                                                     | None                                                                             | `loki_group_label: fn`: the role renders one rule per function group         | Proposed, new                      |
| `lab/config/loki.yml`, the role's render written once by hand: the lab proposes nothing there | The loki role (`loki_retention_period`…)                                         | The same                                                                     | Exists                             |
| `demo.yml`, the webhook receiver, the demo inhibition                                         | None                                                                             | None                                                                         | Lab                                |
| BBUI's tolerance settings (`wiki/configure/`)                                                 | None                                                                             | `bluebanquise_ui_env` of the `bluebanquise_ui` role (store spec, section 13) | With S8                            |

## The proposals

Proposals 1 to 4 are items for the pull request of the rewrite that owns each one. None of them changes `instance` or a job name, by the rewrite's own non-regression rule. Proposals 1, 3 and 4 are off by default. Proposal 2 changes the role's default inhibition rule: it changes nothing where alerts carry no `host`, and its section says who sees a difference. Proposal 5 changes a probe of the Supervision pack, outside the rewrite. It changes what the probe finds on a node with several GPUs, and its section says how. Proposal 6 adds two read routes to the pack and changes no existing answer. It also makes `hosts.yml` larger, which `check_bmc` must be changed to read quickly, and lets operators read `on_fail`. Its section gives the cost of the first, and says what a site with a secret in `on_fail` does. Proposal 7 adds one field to the federator's list of hosts, and lets a viewer read the groups of every host. Proposal 8 fixes an error of the Operation pack, which no page of the pack causes. Proposals 9 and 10 go together: a probe on a Prometheus query, and a result for a probe that could check nothing. No result of a probe moves until a site uses them; proposal 10 says what a client of the API and a rule on the exporter meet then. Proposal 12 adds one read route to the same pack and changes no existing answer. The number 11 is kept for a probe run once, alone, which nothing here uses yet.

### 1. Inventory labels on every target (the labels and file_sd PR)

`prometheus_additional_labels` (planned) adds `cluster` to every target. `prometheus_target_inventory_labels` (proposed, new, default `[]`) adds, to every target of a host, the labels it names, taken from the inventory:

| Target                   | `instance`                                | `host`                                | `fn`               | `rack`   | `cluster` |
| ------------------------ | ----------------------------------------- | ------------------------------------- | ------------------ | -------- | --------- |
| node, dcgm               | `<host>:<port>`, as today                 | `<host>`                              | Its function group | Its rack | Yes       |
| ipmi                     | `<host>-bmc`, the BMC name, as today      | `<host>`, the host the BMC belongs to | The same           | The same | Yes       |
| slurm, supervision       | `mg1:<port>`                              | None                                  | None               | None     | Yes       |
| prometheus, alertmanager | `<host>:<port>`, as the role renders them | None                                  | None               | None     | Yes       |

- **`host` names the host a series is about.** An exporter that reports on other hosts gets no `host` on its target. The Supervision exporter's own `host` label then reaches Prometheus unchanged: `honor_labels` stays false, and since the target has no `host`, nothing is renamed to `exported_host`.
- **Why.** An alert or a chart finds its host in one label, whatever the exporter. Today the host of an IPMI series is only in the BMC name, and the host of a node series is in `instance`, with its port. `rack` lets Alertmanager group a rack's alerts. `fn` lets a rule select the hosts it watches (proposal 3), and it is the name of the log label of proposal 4.
- **Off by default.** With `[]`, the targets carry what they carry today.
- **Open.** The lab takes `rack` from the simulator's inventory. Where a BlueBanquise inventory keeps racks is a question for the rewrite.

### 2. The default inhibition compares the host (the Alertmanager PR)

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

- **The role's default** (`source_match`, `target_match`, `equal: [alertname, cluster, service]`) compares no host. A critical alert on one host then mutes the warning of the same alert on every host of the cluster. When one host is under 5 % of memory available, `HostOutOfMemory` fires on it at critical: with the role's default, it would also mute a `HostOutOfMemory` warning on any other host. With `host` in `equal`, it mutes the warning on that host only.
- **Shown by a lab test.** Test 9 (`lab/tests/slow/inhibit.test.ts`, `make lab-test-slow`) posts a critical and a warning of one alert on c040 and a warning on c041. The critical mutes c040's warning and leaves c041's.
- **What changes for a site.** Alertmanager treats a missing label and an empty one as the same. On a site whose alerts carry no `host`, the rule mutes exactly what it mutes today, and none of the alert files the role ships carries `host`. A site whose alerts already carry `host`, through its own relabeling, sees the change: a critical alert stops muting the same alert's warning on its other hosts. That is the fix, and the rewrite's release notes should name it as a behaviour change. The move to `*_matchers` is already planned.
- **The second rule** is what BBUI expects: a host down mutes its error and its BMC. It names alerts that a site gets only from proposal 3 and the alerts repository, so it does nothing before they load, and it belongs to the alerts lot. The `host=~".+"` guard on the source matters on a site with no `host` label: without it, any down node would mute every `IpmiExporterDown` that has no `host` either.
- **A limit.** Three alerts of the alerts repository's `cpu.yml` carry no `host`: `HostHighCpuLoad`, `HostCpuHighIowait` and `HostSystemSaturation`. Their recording rules keep `instance`, `job` and `cluster`, or only `instance` and `cluster` for the load per core. Their critical still mutes their warning on every host of the cluster. The fix belongs to the alerts lot: keep `host` (and `fn`, see proposal 3) in those recording rules. In the lab, only the login and service hosts serve per-CPU series.

**Not a proposal: the route.** The reference groups by `[alertname, cluster, rack]`, so that a rack without power gives one notification. The role's default groups by `[alertname, job]`. A site that wants the lab's grouping sets it in its own inventory, and the role's default stays as it is.

### 3. The `bluebanquise` group and the choice of alert files (the alerts PR)

- **The choice.** `prometheus_server_additional_alerts: [up, cpu, memory, hwmon, ipmi_exporter, slurm, prometheus-alert]` names the alerts repository's generic files that the lab loads, copied unchanged at the commits `lab/config/rules/prod/SOURCE.md` names. The role's default is `[]`. The role ships `general.yml`, `ipmi_exporter.yml` and `node_exporter.yml` today, and the alerts repository's `ipmi_exporter.yml` has the same name as the role's: the alerts lot decides which file keeps it, since a site that lists `ipmi_exporter` today would get other alerts.
- **The `bluebanquise` group** holds what BBUI needs from Prometheus:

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

  - The metric comes from `bluebanquise-supervision-exporter`, which the Supervision pack already ships (`127.0.0.1:9810` by default). No new metric is needed.
  - The pack never sets a host in maintenance to `error`, so the rule never fires on one. The `for` of one minute keeps a scrape between two passes from making it flap.
  - The recording rule feeds BBUI's memory chart. It aggregates nothing, so `host` stays.
  - In the role, the group would be a `bluebanquise` file, or a file in `prometheus_server_custom_alerts_dir`.

- **CPU-load alerts must leave the compute nodes out.** A busy compute node is at full load, so `HostHighCpuLoad` (utilization above 85 %) would fire on every one of them. With the `fn` label, the collection's copy of `cpu.yml` can select the hosts it watches. The selector has to go into the recording rules (for example `node_cpu_seconds_total{mode="idle", fn!~"fn_compute|fn_gpu"}`), or the rules have to keep `fn` in their `by`, since the alerts read the recorded series. The lab's copy stays unchanged: its compute and GPU nodes serve no per-CPU series.
- **Memory and the dead man switch at rest in the lab.** `HostOutOfMemory` fires on mg1 alone, warning only, about 5 min after Prometheus starts (`OUT_OF_MEMORY_USED`, 93 %, constant); `HostMemoryWillExhaustIn4Hours` never goes pending. `PrometheusAlertmanagerE2eDeadManSwitch` fires forever, at `critical`, by design: its rule says that its absence from the notification channel means the alerting chain is broken. BBUI can hide it with its setting `alerts.ignore`.
- **Off by default.** The variable keeps its default, and a file loads only when a site names it.

### 4. The `fn` label in Loki (the loki role PR)

`loki_group_label: fn` (proposed, new) makes the role render one Alloy relabel rule per function group of the inventory. The rule matches the syslog hostname against the group's hosts and sets the label:

```alloy
rule {
  source_labels = ["__syslog_message_hostname"]
  regex = "c001|c002|…"
  target_label = "fn"
  replacement = "fn_compute"
}
```

- **The rest is the role's.** `job="syslog"`, then `host`, `app` and `level` copied from the syslog fields. `level` keeps Alloy's long severity names (`informational`, `warning`, `error`…), with no mapping. Loki 3 adds `service_name`, copied from `app`.
- **Why.** BBUI's log views filter by function group. Without the label, BBUI has to filter a group by the names of its hosts. The setting is `logs.labels.group`. The label has the name of the Prometheus label of proposal 1.
- **One group per host.** A unit test (`lab/render/alloy.test.ts`) checks that every host of the simulator falls in exactly one rule, its own group. The render refuses a host name that is not a DNS label, since the regex would need it escaped.
- **Off by default.** Without the variable, the role renders no rule.

### 5. `ssh_check_gpu_nvidia` checks every GPU's temperature (a Supervision pack PR)

The Supervision pack's `ssh_check_gpu_nvidia` (`collections/management/roles/bluebanquise_supervision/files/probes/`) compares one temperature with its argument, 85 °C by default:

```bash
TEMP=$(nvidia-smi --query-gpu=temperature.gpu --format=csv,noheader | head -n1)
```

The query prints one line per GPU, and `head -n1` keeps the first. On a node with several GPUs, any GPU after the first can run above the argument while the probe passes. The ECC check of the same script reads the lines of every GPU. The pack README says only that the probe checks the "temperature".

- **The change.** Compare every line with the argument, and fail when a GPU is above it. The message names each such GPU, numbered from 0 in the order of the lines, with its temperature:

  ```text
  CRITICAL: GPU temperature too high (GPU 2: 92C, threshold 85C)
  ```

  When several GPUs are above it, they share the parentheses, separated by commas. The "Checks" column of the pack README would then say "temperature of every GPU".

- **The simulator already does it.** Its probe reads each GPU in whole degrees, as nvidia-smi writes them, and writes the same message without `CRITICAL: ` (`hotGpus` in `src/sim/supervision.ts`). The `ssh_check_gpu_nvidia` tests in `src/sim/supervision.test.ts` cover the cases: a GPU at the argument passes, one a degree above fails, several GPUs above are all named, and a host that boots passes, since its GPUs have no reading yet.
- **Shown by the GPU scenario.** At its first step (`make lab-scenario S=gpu`), GPU 2 of g042 heats toward 92 °C, and the simulated probe fails from its first pass above 85 °C. The script as written would pass until step 2, when an Xid line reaches the kernel log. `make lab-packs` holds an exception for it (`lab/packs/exceptions.ts`), to remove the day the pack takes this proposal.
- **What changes for a site.** A node with one GPU sees no change. On a node with several, a GPU other than the first above the argument now fails `ssh_check_gpu_nvidia`. The host goes into error until someone acknowledges it, and the site's `actions.on_fail`, if it has one, runs on that first error (the pack README's example drains the node in Slurm). That is the fix, and the collection's release notes should name it as a behaviour change.

### 6. The API says which group gives each setting (a Supervision pack PR)

**What the pack does today.** `templates/hosts.yml.j2` merges `bluebanquise_supervision_checks` for each host, going through the groups in the order they are written in the variable. For one probe or action name the later group wins, and `drift_check` and `ssh.username` come from the last group that sets them. `hosts.yml` keeps the result and not where it came from. `GET /api/hosts/<host>` answers the last probe pass, with each probe's name and arguments, and no route answers the configuration. An operator who wants to change a probe has to work out from the inventory which group set it.

**The change to `templates/hosts.yml.j2`.** The template notes the source of each setting in the loop that merges them. Nothing it writes today changes.

- Before `hosts:`, a namespace for the members of each group:

  ```jinja
  {% set members = namespace(data={}) %}
  ```

- Four more entries in the host's namespace (`ns`):

  ```jinja
  groups=[], probe_sources={}, action_sources={},
  drift_source={'value': false, 'group': none, 'overrides': []},
  ssh_source={'value': bluebanquise_supervision_ssh_username, 'group': none, 'overrides': []}
  ```

- In the loop over the groups, after `ns.found = true`:

  ```jinja
  {% set ns.groups = ns.groups + [group_name] %}
  {# For each setting: the value, the group that gives it and the values that lost #}
  {% for name, value in (group_checks['probes'] | default({}, true)).items() %}
    {% set old = ns.probe_sources[name] | default({'group': none, 'overrides': []}) %}
    {% set ns.probe_sources = ns.probe_sources | combine({name: {'value': value, 'group': group_name,
        'overrides': old.overrides + ([{'group': old.group, 'value': old.value}] if old.group else [])}}) %}
  {% endfor %}
  {% for name, value in (group_checks['actions'] | default({}, true)).items() %}
    {% set old = ns.action_sources[name] | default({'group': none, 'overrides': []}) %}
    {% set ns.action_sources = ns.action_sources | combine({name: {'value': value, 'group': group_name,
        'overrides': old.overrides + ([{'group': old.group, 'value': old.value}] if old.group else [])}}) %}
  {% endfor %}
  {% if group_checks['drift_check'] is defined %}
    {% set old = ns.drift_source %}
    {% set ns.drift_source = {'value': group_checks['drift_check'] | bool, 'group': group_name,
        'overrides': old.overrides + ([{'group': old.group, 'value': old.value}] if old.group else [])} %}
  {% endif %}
  {% if group_checks['ssh'] is defined and group_checks['ssh']['username'] is defined %}
    {% set old = ns.ssh_source %}
    {% set ns.ssh_source = {'value': group_checks['ssh']['username'], 'group': group_name,
        'overrides': old.overrides + ([{'group': old.group, 'value': old.value}] if old.group else [])} %}
  {% endif %}
  ```

- For a supervised host, just before `{{ host }}:` is written:

  ```jinja
  {% set host_data = host_data | combine({'groups': ns.groups, 'sources': {
      'probes': ns.probe_sources,
      'drift_check': ns.drift_source,
      'actions': ns.action_sources,
      'ssh_username': ns.ssh_source
  }}) %}
  {% for group_name in ns.groups %}
    {% set members.data = members.data | combine({group_name: members.data[group_name] | default([]) + [host]}) %}
  {% endfor %}
  ```

- At the end of the file, each group's own block. It is a list because `to_nice_yaml` sorts the keys of a mapping, and the order written is the merge order:

  ```jinja
  {% set blocks = namespace(list=[]) %}
  {% for group_name, group_checks in bluebanquise_supervision_checks.items() %}
    {% set blocks.list = blocks.list + [{
        'name': group_name,
        'hosts': members.data[group_name] | default([]),
        'probes': group_checks['probes'] | default({}, true),
        'drift_check': (group_checks['drift_check'] | bool) if group_checks['drift_check'] is defined else none,
        'actions': group_checks['actions'] | default({}, true),
        'ssh_username': (group_checks['ssh'] | default({}, true))['username'] | default(none)
    }] %}
  {% endfor %}
  groups:
  {{ blocks.list | to_nice_yaml(indent=2) | indent(2, true) }}
  ```

I rendered the template with these additions (ansible-core 2.21) from the simulator's inventory and groups. For its 488 hosts and 12 groups, `sources` and `groups` hold what the simulator answers, with each group's hosts sorted by name, and every key the daemons read today is as before.

**The change to `files/probes/check_bmc`,** in the same pull request. The probe reads the whole of `hosts.yml` with `yaml.safe_load`, the pure Python loader. It would choose its loader as `files/lib/common.py` does: `yaml.CSafeLoader` when PyYAML has libyaml.

**The two routes.** The API daemon reads both from `hosts.yml`, at startup like the rest. Both need the `operator` level, so both go in `ROUTE_LEVELS`. `load_hosts` (`files/lib/common.py`) returns the `hosts` key only, and the CLI, the probe daemon and the exporter share it: it stays as it is, and the API reads `groups` itself.

`GET /api/hosts/<host>/config` gives the merged configuration of a host, with a 404 (`<host> is not a supervised host`) for a host that is not supervised. For g042 of the simulated site, without the probe of proposal 9:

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

- Every setting has one shape: its value, the group that gives it, and the values that lost, in merge order. `group` is null for a role default (no drift check, or `bluebanquise_supervision_ssh_username`).
- `groups` lists the host's groups that have a block in the variable, `all` included, in merge order, each with its number of supervised hosts.
- The pack's answer gives the probes by name, not in the order of this example, since `to_nice_yaml` sorts the keys of a mapping.

`GET /api/groups` gives each group's own block, before any merge, in the order written, as `{"groups": [...]}`. One of the 12 entries of the simulated site:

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

- `hosts` holds the names of the group's supervised hosts, so that a WebUI can filter on a custom group, which nothing else describes. A group whose hosts are not supervised has an empty list.
- `null` is "not set by this group". For a probe, it is "no argument".

**What the routes never return.** The `bmc` entry of a host, with its address and its credentials, and the `expected` values of the drift check: neither route reads them.

**Secrets.** Showing `on_fail` is new. No route returns the command today: it is in `hosts.yml`, which root and the daemons' group read, and in the probe daemon's journal when it runs. After the upgrade every operator can read it, whether or not the site uses the routes, so a site with a secret in `on_fail` moves it out before it upgrades. The routes show it, and the probe arguments, as the role writes them into `hosts.yml`: `$SUPERVISION_HOST` and `$SUPERVISION_PROBES` stay as names, but an Ansible variable is replaced by its value, from a vault too.

**The simulator and the lab already do it.** `supervisionConfig` and `supervisionGroups` in `src/sim/serialize/supervision.ts` answer both routes, with `mergeChecks` (`src/sim/checks.ts`) as the role's merge, and the lab serves them behind Apache (`lab/tests/config.test.ts`).

**What changes for a site,** even one that never calls the routes: operators can read `on_fail` (above), and `hosts.yml` grows, from 243 kB to 899 kB for the 488 hosts of the simulated site, since every host repeats where its settings come from. `check_bmc` reads that file each time it runs: on my machine one read goes from 0.21 s to 0.92 s with `safe_load`, and takes 0.13 s with the loader change, less than today. The daemons and the CLI, which already load it that way, go from 0.03 s to 0.13 s. The first run of the new role rewrites the file and restarts the services, as any change to it does.

### 7. The host list gives each host's groups (a federator PR)

**What the federator does today.** `GET /webui/cluster/api/hosts` (viewer) gives each host with its function group only. The other groups of a host are in `GET /webui/cluster/api/hosts/<host>` (operator), one request per host.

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

It is one line in `get_hosts` (`collections/management/roles/bluebanquise_federator/files/bluebanquise-federator`):

```python
# today
answer.append({'host': hostname, 'group': hosts[hostname]['group']})
# proposed
answer.append({'host': hostname, 'group': hosts[hostname]['group'], 'groups': hosts[hostname]['groups']})
```

The role's template does not change: `hosts.yml` already holds the groups of each host, sorted, for the host page.

**Why.** BBUI reads the rack, the hardware and the OS of a host from its `rack_`, `hw_` and `os_` groups, for its columns, its filters and "Group by rack". With today's list it would need one request per host, and the operator level. Without the field, BBUI works and leaves those parts out.

**It widens what a viewer sees.** Today a viewer gets the function group of each host, and reading its other groups needs the operator level. With the field, every viewer can read the names of all the inventory groups of every host, a site's own groups included, not only the three kinds BBUI uses. The network interfaces stay at the operator level. That is for the BlueBanquise developers to accept.

**The lab already does it.** `lab/site/http/federator.ts` plays both routes, with `groupsOf` (`src/sim/checks.ts`) for the groups. With `LAB_PROPOSED=0` at the start of the site, or `{"on": false}` posted to `/lab/api/proposed` while it runs, the field is left out and the two routes of proposal 6 are a 404, as on today's packs.

**What changes for a site.** The answer is longer, and nothing it holds today changes: a client that does not know the field ignores it.

### 8. A negative `offset` of a console is refused (an Operation pack PR)

**What the pack does today.** `GET /webui/operation/api/hosts/<host>/console?offset=-1&inode=<inode>`, with the inode of the host's log, answers a 500 and Flask's error page. `get_host_console` (`collections/management/roles/bluebanquise_operation/files/bluebanquise-operation-api`) takes any whole number, and `read_console` (`files/lib/common.py`) then seeks before the start of the file, which Python refuses. With another inode, the log is read again from its start and the offset does not matter.

**The change.** The answer that an offset such as `x` already gets, a 400 with `offset and inode must be numbers`. One more condition, in the block that reads both:

```python
offset = int(request.args.get('offset'))
inode = int(request.args.get('inode'))
if offset < 0:
    raise ValueError
```

**Why.** A 500 tells the operator that the pack is broken, and writes a traceback in the journal, for a mistake of the caller.

**The lab does not do it.** It gives the whole log again, as for an offset past the end. `make lab-packs` holds an exception for the difference (`lab/packs/exceptions.ts`), to look at again the day the pack takes this proposal.

**What changes for a site.** Nothing for the pack's page or for BBUI: both send back the offset of the last answer, which is never negative.

### 9. A probe on a Prometheus query, and a name after `@` (a Supervision pack PR)

**What the pack does today.** Every probe but `check_bmc` runs on the host. What Prometheus already has, the temperature of a node's sensors or of a GPU's memory, cannot stop a node: an alert tells someone, and drains nothing. And `run_probe` (`collections/management/roles/bluebanquise_supervision/files/bluebanquise-supervision-probe`) looks for a script that has the name of the probe, so a host runs each script once: `ssh_check_fs_usage` watches `/` or `/var`, not both.

**The change,** in two parts. This one needs proposal 10, in the same pull request or before it: with today's daemon every exit code but 0 is an error, and a Prometheus that is down would put each host with such a probe in error, and drain it where `on_fail` does so.

**A name after `@`,** for every script. The daemon looks for a script named as the whole key, as today, then for the one named before the `@`:

```yaml
bluebanquise_supervision_checks:
  fn_gpu:
    probes:
      ssh_check_fs_usage: / 90
      ssh_check_fs_usage@var: /var 85
      check_prometheus@node_temperature: "'max by (host) (node_hwmon_temp_celsius)' above 95"
```

The whole key stays the name of the probe everywhere else: in `probes.yml`, in the events, in `SUPERVISION_PROBES`, in the exporter, and in the merge of the groups, where a later group wins for the same key.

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

- `templates/hosts.yml.j2`: a host gets the address and the credentials of its BMC when it has the key `check_bmc`. With `check_bmc@night` alone it would not, and the probe would fail. The condition becomes:

  ```jinja
  {% if ns.probes | select('match', '^check_bmc(@|$)') | list | length > 0 and hv['bmc'] is defined and hv['hw_board_authentication'] is defined %}
  ```

**The script, `files/probes/check_prometheus`.** The role installs every file of that folder. It runs on the management host, as `check_bmc` does: `check_prometheus <host> <query> above|below <threshold>`. The query is written between quotes, since it is one argument.

- It keeps the series whose label is the host, and compares. With several, one beyond the threshold is enough, and the text has the furthest. A value equal to the threshold passes.
- It writes the value and the threshold, `Value too high (97.4, threshold 95)`, or `Value too low (…)` with `below`, and ends with 2. A value so near that its short form is the threshold's is written in full: `Value too high (95.0000001, threshold 95.0)`.
- It ends with 3, "not checked", when there is nothing to compare: `Prometheus did not answer (http://mg1:9090, timeout after 10 s)`, or another cause in its place, such as `connection refused`, `unknown host` or `certificate refused: …`, a query that Prometheus refuses, with its own words, `No value for g013 in Prometheus`, or a value that is not a number. So does a mistake in the arguments or in the settings: it says nothing of the host.
- **One question for a whole pass.** Every host of a group asks the same thing. The first one asks, the others wait for its answer, which is kept for a minute. A silence is kept too: without that, each host would wait its 10 seconds after the others, and the daemon counts a probe it stops after 60 seconds as failed. So a value, or a silence, can be a minute old, for "Probe now" as well. The script stops by itself after 30 seconds, name servers that do not answer included.

```python
#!/usr/lib/bluebanquise/venv/bin/python3
"""
Local probe: compares what a Prometheus query gives for the host with a threshold.

Usage (as invoked by the probe daemon): check_prometheus <hostname> <query> above|below <threshold>
Example: check_prometheus c001 'max by (host) (node_hwmon_temp_celsius)' above 95

The query is asked once for all hosts: the series of the host is the one whose label
prometheus_host_label (settings) is its name. With the label instance, the port is taken off. If
the host has several series, one beyond the threshold is enough.

Every host of a pass asks the same thing: the answer is kept 60 seconds in prometheus_cache_path,
and a silent Prometheus too, so that one host waits for it and not all of them.

Exit 0 / "OK: ..." when no value is beyond the threshold, exit 2 / "Value too high|low ..." when
one is. Exit 3 when there is nothing to compare: no answer, a refused query, no value for the host.
"""
# Exit 3: not checked

import fcntl
import hashlib
import http.client
import json
import math
import os
import re
import socket
import ssl
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import yaml

SETTINGS_FILE = '/etc/bluebanquise/bluebanquise-supervision/bluebanquise-supervision.yml'
TIMEOUT = 10
# The whole probe, the wait for another host's question included. Below local_probe_timeout: the
# daemon counts a probe it stops as failed.
MAX_TIME = 30
TOO_LONG = 'No answer from Prometheus after {} s'.format(MAX_TIME)
KEPT = 60
USAGE = 'usage: check_prometheus <hostname> <query> above|below <threshold>'


class NotChecked(Exception):
    pass


def place_of(url):
    """Scheme, host and port of the address, for the texts. An address with a login is refused, and
    not written: the probe does not log in."""
    found = re.match(r'https?://[^/?#@]+', url)
    if found is None or '@' in url:
        raise NotChecked('Not an address of Prometheus (http://host:port, without a login): '
                         'see bluebanquise_supervision_prometheus_url')
    return found.group()


def cause_of(error):
    """Why there is no answer, in short"""
    if isinstance(error, urllib.error.URLError) and isinstance(error.reason, Exception):
        error = error.reason
    if isinstance(error, socket.timeout):
        return 'timeout after {} s'.format(TIMEOUT)
    if isinstance(error, ConnectionRefusedError):
        return 'connection refused'
    if isinstance(error, socket.gaierror):
        return 'unknown host'
    if isinstance(error, ssl.SSLCertVerificationError):
        return 'certificate refused: {}'.format(error.verify_message)
    if isinstance(error, ssl.SSLError):
        return 'no TLS'
    if isinstance(error, (ConnectionResetError, http.client.HTTPException)):
        return 'connection closed'
    return (getattr(error, 'strerror', None) or 'connection failed').lower()


def ask(url, query):
    """The values of a query, by host label: {'series': [[labels, value], ...]}, or {'error': why}"""
    place = place_of(url)
    data = urllib.parse.urlencode({'query': query}).encode()
    try:
        with urllib.request.urlopen(url.rstrip('/') + '/api/v1/query', data, TIMEOUT) as response:
            body = response.read()
    except urllib.error.HTTPError as e:
        # Prometheus says what is wrong with the query in the body of a 400 or a 422
        body = e.read()
        if e.code not in (400, 422):
            return {'error': 'Prometheus answered {} ({})'.format(e.code, place)}
    except (OSError, http.client.HTTPException) as e:
        return {'error': 'Prometheus did not answer ({}, {})'.format(place, cause_of(e))}
    try:
        answer = json.loads(body)
        if answer['status'] != 'success':
            return {'error': 'Prometheus refused the query: {}'.format(answer['error'])}
        if answer['data']['resultType'] != 'vector':
            return {'error': 'The query gives a {}, not a value for each host'.format(answer['data']['resultType'])}
        return {'series': [[s['metric'], s['value'][1]] for s in answer['data']['result']]}
    except (ValueError, KeyError, TypeError, IndexError):
        return {'error': 'Not an answer of Prometheus ({})'.format(place)}


def keep(f, answer):
    f.seek(0)
    f.truncate()
    json.dump({'time': time.time(), 'answer': answer}, f)
    f.flush()


def answer_of(settings, query):
    """The answer to a query, asked at most once every KEPT seconds: the lock of the file makes the
    other hosts wait for the one that asks."""
    url = settings['prometheus_url']
    folder = settings['prometheus_cache_path']
    name = hashlib.sha256((url + '\n' + query).encode()).hexdigest()
    with open(os.path.join(folder, name), 'a+') as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        f.seek(0)
        try:
            kept = json.load(f)
        except ValueError:
            # A new file, or one whose writer was stopped
            kept = None
        if kept is not None and 0 <= time.time() - kept['time'] < KEPT:
            return kept['answer']
        # Kept before the question: if this probe has to stop first, the next hosts do not wait too
        place_of(url)
        keep(f, {'error': TOO_LONG})
        try:
            answer = ask(url, query)
        except Exception as e:
            answer = {'error': 'Could not check: {!r}'.format(e)}
        keep(f, answer)
        return answer


def values_of(hostname, answer, label):
    if 'error' in answer:
        raise NotChecked(answer['error'])
    values = []
    for labels, value in answer['series']:
        name = labels.get(label, '')
        if label == 'instance':
            name = re.sub(r':\d+$', '', name)
        if name == hostname:
            values.append(float(value))
    if len(values) == 0:
        raise NotChecked('No value for {} in Prometheus'.format(hostname))
    return values


def texts_of(value, threshold):
    """Both in short, or in full when a value beside its threshold would read as equal to it."""
    short = '{:.6g}'.format(value), '{:.6g}'.format(threshold)
    if value != threshold and short[0] == short[1]:
        return repr(value), repr(threshold)
    return short


def check(hostname, args):
    if len(args) != 3 or args[1] not in ('above', 'below'):
        raise NotChecked(USAGE)
    query, side = args[0], args[1]
    try:
        threshold = float(args[2])
    except ValueError:
        threshold = math.nan
    if not math.isfinite(threshold):
        raise NotChecked('Not a threshold: {} ({})'.format(args[2], USAGE))

    with open(SETTINGS_FILE, 'r') as f:
        settings = yaml.safe_load(f)
    if not settings['prometheus_url']:
        raise NotChecked('No address of Prometheus: set bluebanquise_supervision_prometheus_url')

    values = values_of(hostname, answer_of(settings, query), settings['prometheus_host_label'])
    numbers = [value for value in values if not math.isnan(value)]
    if side == 'above':
        beyond = [value for value in numbers if value > threshold]
        worst, word = max(numbers, default=None), 'high'
    else:
        beyond = [value for value in numbers if value < threshold]
        worst, word = min(numbers, default=None), 'low'
    if len(beyond) > 0:
        print('Value too {} ({}, threshold {})'.format(word, *texts_of(worst, threshold)))
        return 2
    # A NaN is neither above nor below: it must not pass
    if len(numbers) < len(values):
        raise NotChecked('A value for {} in Prometheus is not a number'.format(hostname))
    print('OK: {} (threshold {})'.format(*texts_of(worst, threshold)))
    return 0


def too_long():
    """Ends the probe at once, from another thread: a signal would wait for the name servers."""
    print(TOO_LONG, flush=True)
    os._exit(3)


def main():
    limit = threading.Timer(MAX_TIME, too_long)
    limit.daemon = True
    limit.start()
    try:
        sys.exit(check(sys.argv[1], sys.argv[2:]))
    except NotChecked as e:
        print(e)
    except Exception as e:
        # A fault of this script or of its settings says nothing of the host
        print('Could not check: {!r}'.format(e))
    sys.exit(3)


if __name__ == '__main__':
    main()
```

**Two settings of the role,** in `defaults/main.yml`:

```yaml
# check_prometheus probe: the address of Prometheus (http://mgt1:9090), and the label that names the
# host in its series. With instance, the port is taken off.
bluebanquise_supervision_prometheus_url: ''
bluebanquise_supervision_prometheus_host_label: host
```

- `host` is the label of proposal 1, or one that the site sets itself. A site without it sets `instance`: `g013:9100` is then g013, and the series of an exporter that reports on other hosts, as the IPMI one, belong to none.
- `templates/bluebanquise-supervision.yml.j2` writes both, as `prometheus_url` and `prometheus_host_label`, with `prometheus_cache_path`. That folder, `/var/lib/bluebanquise-supervision/prometheus`, is one more fixed path in `vars/main.yml` and one more line in "Create data directories" (`tasks/main.yml`).

**A limit: a Prometheus with a login, or with a certificate the system does not know.** The script sends no login, and trusts the certificate authorities of the system. The `prometheus` role has a setting for each, both off by default:

- `prometheus_server_enable_basic_auth: true`: every host with such a probe is "not checked", with `Prometheus answered 401 (http://mg1:9090)`.
- `prometheus_server_enable_tls: true`: the address starts with `https://`, and every such host is "not checked" until the management host trusts the authority of the certificate, which must have the name in the address.

A login written in the address does not help: the script refuses that address, and does not write it, since the text of a probe is shown on the pages.

**The pack's README:** a row for `check_prometheus` under "Probes", the `@` under "Define what to check", the two variables.

**Tried** on a copy of the role, in a container with the pack installed. The template, rendered for four hosts before and after: a host with `check_bmc@night` alone gets its BMC, and nothing else moves. The script, against a small HTTP server that answers as Prometheus does: a value, several, none, a series with no such label, NaN, a refused query, the errors 401 and 503, no answer, an answer that never ends, which the next host does not wait for, a connection closed, no server, an unknown host, a certificate the system does not know, then the same one known, addresses with a login, each threshold on both sides and very near. 384 runs, 100 at a time, asked once and took less than 2 s in all. 64 runs at once with a silent server asked once, and all ended after 10 s. With two name servers that do not answer, four hosts started over 20 s all ended with 3, after 30 s at most. Not tried: a real Prometheus, a real SSH probe with a name after `@`, the role's tasks.

**The simulator already does it.** `fn_gpu` has `check_prometheus@node_temperature`, above 95 (`src/sim/checks.ts`). `askPrometheus` (`src/sim/supervision.ts`) writes the same texts, with the value to one decimal, and a timeout as the only cause of no answer. It reads one of the series BBUI charts, not any query, and only `above`. The lab plays it on the simulator too, not on its Prometheus.

**What changes for a site.** Nothing until it writes a probe with a `@` or sets the address: no key has one today, and a script named with one still comes first. The settings file changes, so the first run of the new role restarts the services. A probe on a query is a probe like the others: over the threshold, it latches an error and runs `on_fail`.

### 10. "Not checked", for the scripts that ask for it (a Supervision pack PR)

**What the pack does today.** A probe passes, exit code 0, or is an error, anything else. A script that could check nothing has to choose: an error that drains a healthy node, or an "OK" that nobody verified.

**The change.** Exit code 3 means "not checked", only for a script that has this line, as `check_prometheus` does:

```text
# Exit 3: not checked
```

For any other script 3 stays an error: `systemctl status` ends with 3 for a stopped service, and a site's own script may pass it on.

A probe not checked is no error: it writes no event, runs no action, and does not end an error that is not acknowledged. The host's state counts the rest of its pass. A host with nothing else, not even the SSH gate or the drift check, is `unknown`: nobody looked at it.

It keeps what the probe last found, in `last_checked`: whether that was an error, and the end of that pass. No event says it of a fault seen in a maintenance, or while the host was already in error, and the next pass overwrites `probes.yml`. Without it, a probe that failed, then could not be checked, would look like one that never failed, and its host could go back to production.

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

- **`files/bluebanquise-supervision-api`.** `GET /api/hosts` and `GET /api/hosts/<host>` have the list from `host_summary`, and `GET /api/hosts/<host>/summary` gets it beside `failed`. `GET /api/hosts/<host>` gives the results of `probes.yml` as they are, `last_checked` among them. In `contract_host`, the text of an `unknown` host with a last probe is `1 not checked`, and no longer `never probed`.
- **`files/bluebanquise-supervision`.** `show` writes `[NOT CHECKED]` where it would write `[OK]`, with `failed when last checked, <time>` after a failure, and `status` adds `not checked: <probes>` to its last column. Its last line counts `unknown` hosts, not `never probed` ones. `probe` ends with 3 when no probe failed and one was not checked: 0 still means that every probe passed, for a script that waits for it before it ends a maintenance.
- **`files/bluebanquise-supervision-exporter`.** A probe not checked has no `bluebanquise_supervision_probe_ok`, which could only be wrong, and has `bluebanquise_supervision_probe_not_checked` at 1, with the same labels. The others do not have that metric.
- **`files/webui/templates/`.** `host.html` reads `error` alone, and would show a green `OK`: it gets a `NOT CHECKED` tag, with the same words as `show`. In `index.html`, `Never probed` becomes `Unknown`, and the text of a host names its probes not checked.
- **The pack's README:** the exit codes under "Adding a probe", those of `probe` under "Command line tool", the grey hosts under "WebUI" and the states under "Summary, for the federator", where `unknown` is "never probed" alone, `success` under "Probe jobs", which no longer means that every probe passed, and the metric. In `user_interface`, `files/openapi.yaml` too, which says the same of `success` and of `unknown`: `HostState` there and the answer of `/api/hosts/{hostname}/summary` get `not_checked` beside `failed`, and the result of a probe gets `last_checked`.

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

**Tried** on the same copy as proposal 9, with small scripts: one that ends with 3 and has the line, one that ends with 3 without it, and `check_prometheus` over its threshold, then with no value. The second alone is an error with its event and its action. The error of the last one stays, with one event and one action. The daemon, its jobs, the exporter's text, the API's text for a host, `status`, `show` and the exit code of `probe` give what is said here. `last_checked` was tried on its own, on a copy of the pack's daemon: after a pass, after a failure in maintenance and one beside a latched error, neither of which has an event, over several passes not checked, on a host never probed, with a probe taken out of the inventory then put back, and from a file without the field. Not tried: the two pages in a browser, and the words `show` adds for it.

**The simulator and the lab already do it.** `probePass`, `lastChecked` and `supervisionState` (`src/sim/supervision.ts`) hold the rules, and the serializers write the answers and the exporter's text. There, the text of a probe is in `stderr`, where the script writes on `stdout`: BBUI reads both. With the proposals off (proposal 7), the site leaves out the probe on a query, `not_checked` and the metric, as a site that never had them (`src/sim/serialize/proposed.ts`, `lab/tests/config.test.ts`). One thing stays: an error or a job that names the probe on a query alone still names it, and so does the reason of a drain.

**What changes for a site.**

- No script of the pack has the line today, so no result moves by itself, and none has `last_checked`. The `not_checked` list is new in the answers, empty until then.
- **An alert on `bluebanquise_supervision_probe_ok == 0` ends when the probe is no longer checked:** the series goes away, and Prometheus resolves the alert though nobody saw the fault end. `bluebanquise_supervision_host_state{state="error"}`, which proposal 3 uses, does not: the host stays in error until someone acknowledges it. A site with rules on `probe_ok` adds one on `bluebanquise_supervision_probe_not_checked == 1`, with a `for` longer than a pass. No rule of this reference reads `probe_ok`.
- **A job of a probe ends `success` when nothing failed, and no longer only when every probe passed.** Its message then says `g001: 10 of 11 passed, 1 not checked`. A client of the API that waits for `success` before it brings a node back has to read that message, or `not_checked` of the host.
- A client that reads `unknown` as "never probed" now meets it for a host that has a `last_probe`. When Prometheus stops, a host with nothing but a probe on a query is `unknown`, and so is the state of the whole cluster in `/api/summary`, unless a host is in error.

### 12. The API lists the probe scripts installed (a Supervision pack PR)

**What the pack does today.** A site puts its probe scripts in the folder of the pack's own, on the management host. Nothing in the API says which ones are there. Someone who writes a new probe in the inventory finds out at the first pass: a script that is missing is an error on every host of the group, and drains them where `on_fail` does so.

**The change.** One read route, for operators, `GET /api/probes`:

```json
{
  "test": false,
  "probes": [
    { "name": "check_bmc", "runs_on": "management", "usage": null },
    { "name": "ssh_check_fs_usage", "runs_on": "host", "usage": "ssh_check_fs_usage /path 80" }
  ]
}
```

- `probes` has the executable files of the folder, by name. `ssh_gather` is among them, though it is no probe: a client leaves it out.
- `runs_on` is `host` for a name that starts with `ssh_`, which the daemon runs over SSH, and `management` for any other.
- `usage` is the text after the first `# Usage:` of the script, or null.
- `test` says whether the pack can run one probe alone, on demand, which is proposal 11. It is `false` until then: a client cannot find that out by trying, since a trial that works runs a probe.

**What BBUI does with it.** "Add a probe" lists the scripts of the site, its own among them. A probe on a Prometheus query gets its lines only when `check_prometheus` (proposal 9) is in the list. Without the route, BBUI lists the scripts that the pack ships, and takes the site as one without `check_prometheus`: a query can be tried, and has no lines to copy.

**The simulator and the lab already do it.** `supervisionProbes` (`src/sim/serialize/supervision.ts`) writes the answer. With the proposals off, the site has no such route (`lab/tests/trial.test.ts`). Not tried: the route on the pack itself.

**What changes for a site.** One more route to read. It shows names and usage lines to operators, and no argument, no path and no content of a script.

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
