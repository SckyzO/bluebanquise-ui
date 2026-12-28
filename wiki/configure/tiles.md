# Tiles and Operations thresholds

Add these keys to [your template](index.md#use-a-template) to change what the tiles ask Prometheus, and when the Operations page groups or flags a problem:

```json
{
  "kpis": {
    "gpuAllocated": "sum(slurm_gpus_alloc{cluster=\"zephyr\"}) / sum(slurm_gpus_total{cluster=\"zephyr\"})"
  },
  "operations": {
    "stormWindowMin": 10,
    "ageRedMin": 240
  }
}
```

A key that you leave out keeps its default. None has a variable.

## Tile expressions

| Key            | Where                                                                          | Default                                         |
| -------------- | ------------------------------------------------------------------------------ | ----------------------------------------------- |
| `cpuAllocated` | CPU allocated on the Overview, CPUs allocated on the Slurm page                | `sum(slurm_cpus_alloc) / sum(slurm_cpus_total)` |
| `gpuAllocated` | GPU allocated on the Overview, GPUs allocated on the Slurm page                | `sum(slurm_gpus_alloc) / sum(slurm_gpus_total)` |
| `clusterPower` | The Cluster power chart of the Overview, and the curve of its Power state tile | `sum(ipmi_dcmi_power_consumption_watts)`        |

Each is a PromQL expression of 1 to 1000 characters that gives one series:

- For `cpuAllocated` and `gpuAllocated`, a ratio from 0 to 1. BBUI shows it as a percentage.
- For `clusterPower`, watts. BBUI shows kilowatts.

A GPU tile whose expression gives nothing is not shown.

PromQL has double quotes, and so does JSON: write each one as `\"`, and each backslash as `\\`. See [the quoting traps](index.md#quoting-traps).

The help icon of a tile shows its expression. The demo draws its own data whatever the expression, and marks the tile "Simulated" when it is not the default.

## Operations thresholds

| Key                | Default | Range      | What it sets                                                                    |
| ------------------ | ------- | ---------- | ------------------------------------------------------------------------------- |
| `stormWindowMin`   | `5`     | 1 to 60    | Minutes within which nodes with the same cause are grouped                      |
| `stormRackPercent` | `75`    | 50 to 99   | The share of a rack, in percent, above which a group takes the name of the rack |
| `ageAmberMin`      | `30`    | 1 to 1440  | The age, in minutes, at which an item turns amber                               |
| `ageRedMin`        | `120`   | 2 to 2880  | The age, in minutes, at which an item turns red                                 |
| `noUpdateMin`      | `120`   | 10 to 2880 | Minutes without an update after which an item that somebody took is flagged     |

Write whole numbers, such as `10` or `"10"`.

`ageAmberMin` must stay below `ageRedMin`. If you set `ageRedMin` to 30 or less, set `ageAmberMin` too: otherwise the banner shows, and both ages go back to their defaults.

In the demo, an admin can try other values in Settings, Operations.
