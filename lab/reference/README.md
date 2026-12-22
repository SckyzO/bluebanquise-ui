# The reference monitoring configuration

This folder holds the monitoring configuration the lab runs. It is written as BlueBanquise inventory variables, so the monitoring rewrite of the collection can take it as it is. `make lab-render` turns these four files, the simulator's inventory and the lab's own rules (`lab/config/rules/prod/`, `lab/config/demo.yml`) into `lab/.render/`. What the four files cover, the lab's containers take from the render only. Loki, Apache and Grafana also mount files of their own from `lab/config/`. The design is in the lab spec, `docs/superpowers/specs/2026-12-16-lab-design.md`, section 9.

The comments in `prometheus.yml`, `prometheus_alerts.yml` and `alertmanager.yml`, and the table below, give each variable one of these statuses. In `loki.yml`, every variable is the loki role's except `loki_group_label`, which is proposed.

- **Exists:** the `prometheus` or `loki` role has the variable today.
- **Planned:** the rewrite of the `prometheus` role plans it.
- **Proposed:** the lab proposes it, in proposals 1 to 4 below. Proposal 5 changes a probe of the Supervision pack, not a variable.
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

Proposals 1 to 4 are items for the pull request of the rewrite that owns each one. None of them changes `instance` or a job name, by the rewrite's own non-regression rule. Proposals 1, 3 and 4 are off by default. Proposal 2 changes the role's default inhibition rule: it changes nothing where alerts carry no `host`, and its section says who sees a difference. Proposal 5 changes a probe of the Supervision pack, outside the rewrite. It changes what the probe finds on a node with several GPUs, and its section says how.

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

- **The role's default** (`source_match`, `target_match`, `equal: [alertname, cluster, service]`) compares no host. A critical alert on one host then mutes the warning of the same alert on every host of the cluster. In the lab, c288 is out of memory, so `HostOutOfMemory` fires on it at critical: with the role's default, it would also mute a `HostOutOfMemory` warning on any other host. With `host` in `equal`, it mutes the warning on c288 only.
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
- **Memory and the dead man switch at rest in the lab.** HostOutOfMemory (warning and critical) fires on c288 alone ~5 min after Prometheus starts (OUT_OF_MEMORY_USED 97 %, constant); HostMemoryWillExhaustIn4Hours never goes pending. `PrometheusAlertmanagerE2eDeadManSwitch` fires forever, at `critical`, by design: its rule says that its absence from the notification channel means the alerting chain is broken. BBUI is to hide it through a setting (lab spec, section 8, `alerts.ignore`).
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
- **Shown by the GPU scenario.** At its first step (`make lab-scenario S=gpu`), GPU 2 of g042 heats toward 92 °C, and the simulated probe fails from its first pass above 85 °C. The script as written would pass until step 2, when an Xid line reaches the kernel log.
- **What changes for a site.** A node with one GPU sees no change. On a node with several, a GPU other than the first above the argument now fails `ssh_check_gpu_nvidia`. The host goes into error until someone acknowledges it, and the site's `actions.on_fail`, if it has one, runs on that first error (the pack README's example drains the node in Slurm). That is the fix, and the collection's release notes should name it as a behaviour change.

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
