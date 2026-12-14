# Overview KPI tiles: PromQL expressions, a GPU tile, the global time range

Date: 2026-12-14. Status: approved by the maintainer on 2026-12-14, with the GPU tile on the Slurm page added. The three choices below marked "maintainer" were made by multiple choice on 2026-12-14. Everything marked "my call" is mine.

## Why

The maintainer's notes after using the demo:

- "7 min ago" under the CPU allocated and Power state sparklines never changes. It is the left edge of a sliding 90-point window (7.5 minutes at 5 s), so it reads like stale data.
- The cluster has GPUs, but the Overview shows only CPU allocation. The simulated cluster has 64 `fn_gpu` nodes with 4 GPUs each, 256 GPUs in all. Slurm allocates them as GRES, and the simulator does not model that.
- The numbers should come from Slurm metrics through the maintainer's slurm_exporter. Each tile's Prometheus expression should be settable, probably in Settings.

The slurm_exporter already exposes what is needed (`docs/metrics.md` in its repository):

- the `gpus` collector: `slurm_gpus_alloc`, `slurm_gpus_idle`, `slurm_gpus_other`, `slurm_gpus_total`, `slurm_gpus_utilization`, with no labels;
- the `cpus` collector: `slurm_cpus_alloc` and `slurm_cpus_total`.

The CPU tile already imitates them. The simulator serves `cluster:slurm_cpus_alloc:ratio`, whose comment reads `sum(slurm_cpus_alloc) / sum(slurm_cpus_total)`.

## Goals

1. **The KPI sparklines follow the global time range** (5 minutes to 7 days), as the Cluster power chart does: the same range picker, pause and generated-history note. Maintainer.
2. **A "GPU allocated" tile.** It is a fifth KPI on the Overview, hidden when the cluster has no GPU. Maintainer.
3. **Each Prometheus-backed tile is defined by a PromQL expression.** There is a default in code, an override in `config.json`, and an admin section in Settings > Configuration. Maintainer.
4. **The defaults are the raw exporter metrics:** `sum(slurm_cpus_alloc) / sum(slurm_cpus_total)` and `sum(slurm_gpus_alloc) / sum(slurm_gpus_total)`. They need no recording rule. Maintainer.
5. **The simulator models Slurm GPU allocation** on the `fn_gpu` nodes, so the GPU tile shows something true to the simulated jobs.
6. **The Slurm page gets a "GPUs allocated" tile** next to "CPUs allocated", under the same rules (maintainer).

## Non-goals

- **A real Prometheus client.** Phase 2 brings the HTTP source. The demo answers only the default expressions (maintainer).
- **GPU allocation on the host page or the node map.** Listed for later.
- **Per-model GPU views** (`slurm_node_gres_*` with `gres_type`).
- **Reordering or resizing the cards:** that is the deferred layout feature.

## Anti-goals

- A tile that shows a number for a cluster where the number means nothing, such as "GPU allocated 0 %" on a cluster with no GPU.
- An edited expression that the demo silently ignores while still showing data as if it had run it.
- A change to the seeded simulation that moves numbers other screens and tests depend on, such as "442 / 448" in production or the scenario steps.
- PromQL in a `BBUI_*` environment variable. A label matcher carries double quotes, and the template inserts values unescaped: the e2e image test relies on exactly that to prove the bad-config banner.

## Approaches

**Where the expressions are set.**

| Approach | Chosen? |
|---|---|
| `config.json` plus an admin Settings section, with a draft and Save like the rest of Configuration | Chosen (maintainer) |
| `config.json` only, shown read-only in Settings | Simpler, and nothing false in the demo |
| Hard-coded until phase 2 | Nothing to configure |

The first one wins because an admin tries an expression where the result shows. The demo's limit is made visible on the tile instead of hidden.

**Which expressions by default.**

| Approach | Chosen? |
|---|---|
| Raw exporter metrics | Chosen (maintainer): works on any Prometheus that scrapes the exporter |
| Recording rules (`cluster:slurm_gpus_alloc:ratio`) | Cheaper over 7 days, but someone has to ship the rule |

**How the simulator models GPUs** (my call).

| Approach | Chosen? |
|---|---|
| Derive a job's GPUs from its CPUs on a GPU node: 24 CPUs per GPU, since an `fn_gpu` node has 96 CPUs and 4 GPUs | Chosen: no new random draw, so the seeded sequence and every number downstream stay the same |
| Draw a GPU count per job | Shifts the seeded random sequence and moves every seeded number and scenario |

## Design

### The expressions

Three tiles plot Prometheus series. Each gets one expression:

| Key | Tile | Default |
|---|---|---|
| `cpuAllocated` | CPU allocated | `sum(slurm_cpus_alloc) / sum(slurm_cpus_total)` |
| `gpuAllocated` | GPU allocated | `sum(slurm_gpus_alloc) / sum(slurm_gpus_total)` |
| `clusterPower` | Power state sparkline and the Cluster power chart | `sum(ipmi_dcmi_power_consumption_watts)` |

- Hosts OK and Firing alerts come from Supervision and Alertmanager, not from PromQL. They get no expression. The count of powered-on hosts in Power state comes from Operation. Its sparkline already plots the cluster power in kW (`s.metrics.clusterPowerW`), not the `poweredOn` ring, and keeps doing so.
- `config.json` gains `"kpis": { "cpuAllocated": "…", "gpuAllocated": "…", "clusterPower": "…" }`. Every key is optional.
  - `validateConfig` accepts a non-empty string of at most 1000 characters.
  - Anything else falls back to the default, with the existing warning.
- The `BBUI_*` template does not carry them. A deployment that changes them mounts its own `config.json`. The README says how, checked against the image's start script.
- The overrides stored in this browser (`bbui.config`) gain `kpis`. The `config.json` download includes it.

### Settings

Settings > Configuration gets an "Overview tiles" section, admin only. It has one text row per key, with the default named in the row's description, and the same draft, validation and Save as the other sections.

The section's description says what the demo does: it draws its own data and answers the default expressions only. It carries the same "Phase 2" badge as Data sources.

### The tiles

- **Range.** CPU allocated, GPU allocated and the Power state sparkline each run `useRangeQuery` over the global range, with the page's pause, as `PowerChart` does.
  - The headline value comes from a second query of `CURRENT_RANGE_MS`, frozen at the chart's end, as in `PowerChart`.
  - The axis under the sparkline then says the window the reader picked ("30 min ago", "6 h ago").
  - `HistoryNote` marks the generated past.
  - The accessible names say the range in words (`rangePhrase`), not "last 7 minutes".
- **No GPU.** The GPU tile is hidden when the answer has no points after normalize. An exporter that emits no `slurm_gpus_total` gives an empty result, and one that emits `slurm_gpus_total 0` gives `"NaN"` samples (0 / 0), which `fromPromRange` drops: both end empty. Its place is not reserved.
- **Changed expression.** When a tile's expression differs from the default, the tile shows a "Simulated" badge. The Cluster power chart runs the same `clusterPower` expression, so it gets the same badge (my call, from the anti-goal). Its tooltip reads: "The demo draws its own data. A real Prometheus would run: <expression>". On a tile still on its default, the expression is shown in the tile's help tooltip.
- **Layout.** The KPI row holds four or five tiles.
  - At 1600 px it stays on one row.
  - Below that it wraps without clipping a legend or a value.
  - Four tiles, with GPU hidden, still fill their row.
  - The e2e tests pin both widths.

### The Slurm page

- The Slurm page's KPI row gains "GPUs allocated" after "CPUs allocated".
  - It is a value with no sparkline, like its CPU neighbor.
  - It is read from the snapshot, like the CPU one, so the snapshot's cluster metrics gain `gpuAllocRatio`. That covers the wire, normalize and model, all in step with `cpuAllocRatio`.
- The tile is hidden when that series is empty.
- **Badge.** The CPU and GPU tiles here run the same `cpuAllocated` and `gpuAllocated` expressions, so they carry the same "Simulated" badge when those expressions change.
- **Layout.** The row takes four or five tiles under the same rule as on the Overview.
- **Sub line.** The GPU sub line states no count. That would need Slurm's GRES in the node data, which is left for later.

### The simulator

- Each Slurm node gets `gpus` (from its group) and `gpuAlloc`.
- A job on a GPU node takes `cpus / 24` GPUs per node, rounded up: a whole-node job takes 4, and a shared 24- or 48-CPU job takes 1 or 2.
- `endJob` and `requeue` give the GPUs back as they give the CPUs.
- A new 360-point ring `gpuAllocRatio` is sampled with `cpuAllocRatio`: the sum of `gpuAlloc` over the sum of `gpus`, drained and down nodes included as for CPUs.
  - It gets a backfill.
  - It gets a scale for the generated past.
  - `history.measured` knows it, as it must for `cpuAllocRatio`, which today has neither.
- `RangeMetric` gains `cpuAllocRatio` and `gpuAllocRatio`.
- The serialized range answer for each of the three cluster series carries the labels a real Prometheus gives a `sum(...)` or a ratio of sums: none, not a recording-rule name.
- No new random draw anywhere. A test pins that the seeded figures on the Overview and the Slurm page stay the same.

## Left to the builder

- The exact grid classes of the KPI row, chosen from screenshots at 1600 and 1280 px.
- The GPU tile's sub line, the badge's placement and the copy. The copy pass (PR 7.4) comes after this PR and rereads them.
- Whether the snapshot's `cpuAllocRatio` stays for the Slurm page (it does unless the Slurm page moves to a range query), and keeping the wire and normalize types in step.

## Delivery

- **One pull request, PR 7.5**, merged when CI is green and the review is clean, before the copy pass (PR 7.4).
- **Three tasks:**
  1. the simulator and the data layer: GPUs, the new range metrics and labels;
  2. the configuration and Settings: `kpis` and the section;
  3. the tiles: on the Overview, the range, the GPU tile, the badge and the layout; on the Slurm page, the GPU tile and the badge.
