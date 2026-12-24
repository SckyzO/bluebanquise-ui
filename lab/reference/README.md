# The reference monitoring configuration

This folder holds the monitoring configuration the lab runs. It is written as BlueBanquise inventory variables, so the monitoring rewrite of the collection can take it as it is. `make lab-render` turns these four files, the simulator's inventory and the lab's own rules (`lab/config/rules/prod/`, `lab/config/demo.yml`) into `lab/.render/`. What the four files cover, the lab's containers take from the render only. Loki, Apache, BBUI and Grafana also mount files of their own from `lab/config/`. The design is in the lab spec, `docs/superpowers/specs/2026-12-16-lab-design.md`, section 9.

The comments in `prometheus.yml`, `prometheus_alerts.yml` and `alertmanager.yml`, and the table below, give each variable one of these statuses. In `loki.yml`, every variable is the loki role's except `loki_group_label`, which is proposed.

- **Exists:** the `prometheus` or `loki` role has the variable today.
- **Planned:** the rewrite of the `prometheus` role plans it.
- **Proposed:** the lab proposes it, in proposals 1 to 4 below. Proposal 5 changes a probe of the Supervision pack, proposal 6 adds two routes to it, proposal 7 adds a field to an answer of the federator, and proposal 8 changes the status of a refusal of the Operation pack: none of the four is a variable.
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
| BBUI's tolerance settings (lab spec, section 8)                                               | None                                                                             | `bluebanquise_ui_env` of the `bluebanquise_ui` role (store spec, section 13) | With S8                            |

## The proposals

Proposals 1 to 4 are items for the pull request of the rewrite that owns each one. None of them changes `instance` or a job name, by the rewrite's own non-regression rule. Proposals 1, 3 and 4 are off by default. Proposal 2 changes the role's default inhibition rule: it changes nothing where alerts carry no `host`, and its section says who sees a difference. Proposal 5 changes a probe of the Supervision pack, outside the rewrite. It changes what the probe finds on a node with several GPUs, and its section says how. Proposal 6 adds two read routes to the pack and changes no existing answer. It also makes `hosts.yml` larger, which `check_bmc` must be changed to read quickly, and lets operators read `on_fail`. Its section gives the cost of the first, and says what a site with a secret in `on_fail` does. Proposal 7 adds one field to the federator's list of hosts, and lets a viewer read the groups of every host. Proposal 8 fixes an error of the Operation pack, which no page of the pack causes.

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
- **Memory and the dead man switch at rest in the lab.** `HostOutOfMemory` fires on mg1 alone, warning only, about 5 min after Prometheus starts (`OUT_OF_MEMORY_USED`, 93 %, constant); `HostMemoryWillExhaustIn4Hours` never goes pending. `PrometheusAlertmanagerE2eDeadManSwitch` fires forever, at `critical`, by design: its rule says that its absence from the notification channel means the alerting chain is broken. BBUI is to hide it through a setting (lab spec, section 8, `alerts.ignore`).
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
- **Why.** BBUI's log views filter by function group. Without the label, BBUI has to filter a group by the names of its hosts (lab spec, section 8, `logs.labels.group`). The label has the name of the Prometheus label of proposal 1.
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

`GET /api/hosts/<host>/config` gives the merged configuration of a host, with a 404 (`<host> is not a supervised host`) for a host that is not supervised. For g042 of the simulated site:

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
      "value": "sudo /usr/bin/scontrol update nodename=$SUPERVISION_HOST state=drain reason=\"[supervision] $SUPERVISION_PROBES\"",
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
