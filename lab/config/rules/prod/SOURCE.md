# Where these rules come from

These seven files are alert rules from my own repository, `SckyzO/alerts_prometheus`, which holds the rules I run in production. I copied them here unchanged so the lab's Prometheus evaluates the same rules a real site does. They are generic: they carry no client configuration, and I authorize this use of them. Nothing is fetched at run time; what you see here is what the lab loads.

Six files come from commit `00f2c4925b4a8130259267f1e3a8960f3fc2c300` (2026-07-09). `slurm.yml` comes from a later commit, `52cc0d91735e7e0e2736fd88d39387c0d518c82f` (2026-12-18). At the first commit, its `cluster:slurm_job_failure_rate:ratio15m` rule read `slurm_scheduler_jobs_failed_total` and `slurm_scheduler_jobs_submitted_total`, the names slurm_exporter dropped in v1.8.2. The later commit reads `slurm_scheduler_jobs_failed` and `slurm_scheduler_jobs_submitted`, as the exporter's own rules do. Besides that rule, it changes only comments and commented-out examples.

| File | Commit | Git blob id | Why the lab loads it |
|---|---|---|---|
| `up.yml` | `00f2c4925b4a8130259267f1e3a8960f3fc2c300` | `6510d5f47ed0ed94327048b80fba780b181951f4` | `HostInstanceDown` and `HostSystemReboot`: the hosts the lab kills and reboots |
| `cpu.yml` | `00f2c4925b4a8130259267f1e3a8960f3fc2c300` | `21725dbc4ab551f67151d9711b3c0296ff1d3e06` | The CPU recording rules and alerts, fed by the per-CPU series of the login and service hosts |
| `memory.yml` | `00f2c4925b4a8130259267f1e3a8960f3fc2c300` | `278d57c361933b5b26c22bf60980c564caa4baee` | The memory recording rules and alerts: `HostOutOfMemory`, warning, on mg1, which the baseline holds out of memory, and on no other host at rest, since a full node keeps a quarter of its memory free |
| `hwmon.yml` | `00f2c4925b4a8130259267f1e3a8960f3fc2c300` | `4807b326185379ecd55d9f5bc1a04869dfd1e63e` | `HostPhysicalComponentTooHot` on `node_hwmon_temp_celsius`, which follows a host's load and stays under both thresholds: the GPU scenario heats GPU 2, not its host |
| `ipmi_exporter.yml` | `00f2c4925b4a8130259267f1e3a8960f3fc2c300` | `eb719c0fec1d0a8210fc4867dea1c8a445c3dfa1` | `IpmiExporterDown` (once per collector) and `IpmiChassisPowerOff` |
| `slurm.yml` | `52cc0d91735e7e0e2736fd88d39387c0d518c82f` | `be3384d874a2c35fee2b8bfbe730c580aa966e7d` | `SlurmNodeCritical`, `SlurmNodeWarning` and `SlurmPartitionNodesDown` |
| `prometheus-alert.yml` | `00f2c4925b4a8130259267f1e3a8960f3fc2c300` | `b3639cc3eff932d3b44ab58635347d1b5880ab9f` | The pipeline's own health, the dead man switch, and the `prometheus_master` and `alertmanager` jobs it expects |

## What I checked before copying

I read the seven files in full. None holds a client name, an address or an e-mail address. Every file has commented `runbook_url` and `dashboard_url` lines on `wiki.company.local` and `grafana.company.local`. Those are example values that point nowhere, and I left them as they are. The test accepts those two hosts and no other.

## Updating them

Copy the files again from a newer commit of `SckyzO/alerts_prometheus`, in a pull request of its own. Then change the commit and blob id columns above and run `make check`: the test compares each file's blob id with its row.

Try of the filter.
