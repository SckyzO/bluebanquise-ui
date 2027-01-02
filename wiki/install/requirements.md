---
icon: lucide/list-checks
---

# What your site needs

BBUI is one container, on the management node or on a machine that reaches it. It reads the tools you already run, and has a database of its own.

## The machine

- **Docker.**
- **1 GB of memory** for the container. To keep it under that, add `--memory 1g` to the `docker run` command of [your installation](start.md). On a test database of 200,000 journal entries, BBUI took 600 MB at most. With a limit of 400 MB, Docker stopped it as it read the whole journal.
- **Apache in https,** the one that serves the packs under `/webui/`. BBUI goes under the same name, for example `https://mgmt1.example.org/webui/bbui/`: the browser asks the packs itself, at `/webui/<pack>/api/` on the address of the page.
- **The packs' accounts,** in `/etc/bluebanquise/webui/users.yml`. BBUI has none of its own.

## The sources

| Source                                              | Needed   | What is missing without it                                                                                                                             |
| --------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The cluster's host list, `/webui/cluster/api/hosts` | yes      | The hosts, the map and every count of hosts. Nobody can write a note on a host                                                                         |
| Alertmanager                                        | yes      | The firing alerts and the silences                                                                                                                     |
| Prometheus                                          | yes      | Every chart, the CPU and GPU tiles, the pending alerts, the alert rules                                                                                |
| The Supervision pack                                | optional | The probes of the hosts, and most of what says that a host is in error                                                                                 |
| The Operation pack                                  | optional | The power state and the console of the hosts                                                                                                           |
| The Slurm pack                                      | optional | The Slurm page, the Slurm state of the nodes, and the Jobs section of a host                                                                           |
| Loki                                                | optional | The Logs page, the logs of a host, the alerts and the actions of Supervision in "What happened", and the actions of the packs in the Journal of a host |
| slurmrestd                                          | optional | The Slurm jobs, running and pending. The Slurm page stays                                                                                              |

BBUI reads them. It acts on Slurm and Supervision in one case, the [planned maintenances](live-site.md#planned-maintenances). A pack that is not there says "Not installed on this site". When Alertmanager or Prometheus does not answer, a banner on every page says so.

The oldest versions that I have tried BBUI with are Prometheus 2.55.1, Alertmanager 0.28.1 and Loki 3.0.0. Older ones may work, but I have not tried them.

To see whether a pack answers, ask for its summary with one of the packs' accounts:

```bash
curl -s -u alice https://mgmt1.example.org/webui/supervision/api/summary | grep -o '"pack": *"[a-z]*"'
```

You must see `"pack":"supervision"`, with or without a space. Replace `supervision` with `operation` or `slurm` for the others.

## What Prometheus must have

| Exporter                                 | Series                                                                         | What it feeds                                                                                            |
| ---------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| node_exporter, on every host             | `node_load1`, `node_hwmon_temp_celsius`                                        | The load and the temperature of a host                                                                   |
| A [recording rule](#the-recording-rules) | `instance:node_memory_used:percent`                                            | The memory of a host                                                                                     |
| ipmi_exporter, one target per BMC        | `ipmi_dcmi_power_consumption_watts`                                            | The BMC power of a host, the power of the cluster                                                        |
| slurm_exporter                           | `slurm_cpus_alloc`, `slurm_cpus_total`, `slurm_gpus_alloc`, `slurm_gpus_total` | The CPUs and the GPUs allocated, on the Overview and the Slurm page                                      |
| slurm_exporter                           | `slurm_jobs_running`, `slurm_jobs_pending`                                     | The jobs of the last 24 hours, on the Overview with the [Mixed look](../use/index.md#the-display-button) |
| Prometheus itself                        | `ALERTS`, `prometheus_build_info`                                              | The alerts of the last 24 hours, with the same look                                                      |
| Prometheus itself                        | `up`, for the scrape job of each service                                       | [The last 24 hours of the services](../configure/tiles.md#the-history-of-the-services)                   |
| The exporter that you choose             | What you write in `storageUsed`                                                | The [Storage widget](../configure/tiles.md#storage)                                                      |
| dcgm-exporter, on the GPU nodes          | `DCGM_FI_DEV_GPU_TEMP_CELSIUS` and [the others](#the-gpu-series)               | The GPUs of a host                                                                                       |

A chart with no series stays empty, and the rest of BBUI works. For the CPUs and GPUs allocated, the jobs of the last 24 hours and the power of the cluster, you can [change the expressions](../configure/tiles.md).

Prometheus makes `ALERTS` from its alert rules. It has `prometheus_build_info` only if it scrapes itself, as its default configuration does. Without it, BBUI cannot tell an hour with no alert from an hour in which Prometheus did not run, and leaves both empty.

### The recording rules

Your Prometheus must record the memory of the hosts, in percent. No exporter gives these two series: add the rules to its rule files, unless it has them already.

```yaml
groups:
  - name: bbui
    rules:
      - record: instance:node_memory_used:percent
        expr: 100 * (1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes)
      - record: instance:node_memory_available:percent
        expr: 100 * node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes
```

- Without `instance:node_memory_used:percent`, the Memory used chart of every host is empty.
- `instance:node_memory_available:percent` is for [your alert rules](../configure/alert-rules.md). Without it, a rule that compares it never fires, and the chart does not have its line.

BBUI reads no other recorded series.

### The GPU series

BBUI takes the names that dcgm-exporter 4.10.0 gives. An exporter that says `DCGM_FI_DEV_GPU_TEMP`, without `_CELSIUS`, shows no GPU: this series tells BBUI which hosts have some.

- For the charts and the table: `DCGM_FI_DEV_GPU_TEMP_CELSIUS`, `DCGM_FI_DEV_MEMORY_TEMP_CELSIUS`, `DCGM_FI_DEV_GPU_UTIL_RATIO`, `DCGM_FI_DEV_FB_USED_BYTES`, `DCGM_FI_DEV_BOARD_POWER_WATTS` and `DCGM_FI_DEV_SM_CLOCK_HERTZ`.
- For the table alone: `DCGM_FI_DEV_FB_CAPACITY_BYTES`, `DCGM_FI_DEV_XID_ERROR`, `DCGM_FI_DEV_PCIE_REPLAY_TOTAL` and `DCGM_FI_DEV_GPU_ENERGY_JOULES_TOTAL`.

## The labels BBUI reads

| Where             | Label                                | What it says                                                                                                    |
| ----------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Alerts and series | `host`, else `node`, else `instance` | The host, by its name in the inventory. `c001:9100` and `c001-bmc` in `instance` are `c001`                     |
| Alerts            | `alertname`                          | The name. `NodeDown` means that the host is down                                                                |
| Alerts            | `severity`                           | `critical`, `warning` or `info`. Anything else counts as `warning`                                              |
| GPU series        | `gpu`, `modelName`, `pci_bus_id`     | Which GPU it is                                                                                                 |
| Logs              | `job`                                | BBUI reads the lines with `job="syslog"`                                                                        |
| Logs              | `host`                               | The host                                                                                                        |
| Logs              | `app`                                | The program, such as `sshd`. The packs' actions are the `AUDIT` lines whose `app` matches `bluebanquise-.*-api` |
| Logs              | `level`                              | The level, such as `error`, `warning` or `info`                                                                 |

If your site has other names, [tell BBUI](../configure/names.md): the labels of the hosts and of the logs, and the name of the "host is down" alert, are settings.

When all this is there, [start BBUI](start.md).
