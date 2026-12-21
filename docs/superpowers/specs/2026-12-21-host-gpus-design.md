# The host page: GPU metrics

Part 1 of #122 ("Probes per host group, manual probes, thresholds and GPU metrics"). A host with GPUs gets a GPUs section: one line per GPU with its numbers now, then one chart per metric with one line per GPU. Its Overview gets a GPUs card. Part 2, probes and thresholds, gets its own spec; the decisions it starts from are written down at the end of this one.

The mockup is `mockup/host-gpus.html`. It draws the page at 2560 × 1440, on g042 (4 × H100), and below 1880 px of content (a 1920 screen) the narrower layout of sections 3 and 5. Its bar switches between three layouts (A, B, C), two states (healthy, and the Director's GPU scenario after its Xid) and, for A, between the section and the Overview. I picked A on 2026-12-21. Every string a test asserts on is written here.

## Why

- **A GPU node shows nothing of its GPUs.** g001 to g064 carry 4 GPUs each, and the simulator and the lab already serve their dcgm-exporter metrics (`src/sim/serialize/exporters.ts`). The host page draws load, memory, hwmon temperature and BMC power, so a GPU at 92 °C or one that fell off the bus shows only through the `gpu_nvidia` probe, the kernel log and an alert.
- **Which GPU, and since when.** A probe says "NVIDIA GPUs failed"; an operator then needs to know which of the four, what it did before, and whether the job on the node still uses the others.
- **Usage matters as much as health.** A job that holds four GPUs and uses one is a problem for the users, not for the hardware. Utilization and memory used per GPU answer it.

## Goals

1. **Health per GPU:** GPU and memory temperature, the last Xid, PCIe replays.
2. **Usage by the jobs:** utilization and memory used of its capacity.
3. **Power per GPU,** and their sum next to the node's BMC power.
4. **Clocks and energy:** the SM clock, to see a GPU held back, and the energy over the range.
5. **Now and over time:** a table for now, charts for the range, with the page's range and Pause.
6. **On the Overview:** one line per GPU, so a GPU in trouble shows without opening the section.

## Non-goals

- **Thresholds as settings,** and the alert rules' thresholds: part 2.
- **GPUs on the cluster pages** (Overview, Slurm, Hosts): the GPU allocated tiles stay as they are.
- **ECC counters, NVLink, throttle reasons, encoder and decoder:** dcgm-exporter 4.10.0 leaves ECC and the throttle counters commented out in `etc/default-counters.csv`; the rest is for later, if asked.
- **AMD GPUs:** dcgm-exporter is NVIDIA's. An AMD exporter is another source.

## Anti-goals

- **A second Grafana.** The section reads a few series per GPU with one query each; anything deeper is Open in Grafana.
- **A threshold with no source.** The one line drawn is the host's own probe argument, and the chart says so. No hard-coded GPU threshold.
- **A GPUs link on a host with no GPU.** It shows on GPU hosts only.

## Approaches

Three layouts, in the mockup:

- **A, a GPUs section (picked).** A ninth link, GPUs, after Metrics, on GPU hosts only. A table of one row per GPU says which is wrong at a glance; six charts below, one line per GPU, say since when. The Overview gets a GPUs card under Metrics. It keeps Metrics as it is and gives the GPUs the room of a section.
- **B, inside Metrics.** No new link: the same table and charts under the node's four charts. One place for every number, but the page scrolls on every screen and the GPUs are far from the top.
- **C, one card per GPU.** Four cards with each GPU's numbers; a click on one draws its charts. Good to follow one GPU; comparing the four over time takes four clicks.

## Design

### 1. The GPUs link and section

- **Where.** The links row gains **GPUs** after Metrics, with the Lucide `Gpu` icon (lucide-react 1.90.0, as the mockup draws it). Its URL is `/hosts/<name>/gpus`. A host with no GPU has no such link, and `/hosts/<name>/gpus` on it goes to the host's Overview, as any section the page does not know does (`redirectOf` in `src/pages/host/sections.ts`).
- **Which hosts.** A host has GPUs when its inventory lists them (`hw_specs.gpu`, the list of GPU names the Supervision drift check compares with `nvidia-smi`, `none` for none), or when Prometheus holds dcgm-exporter series for it. The second keeps the section on a site that does not declare `hw_specs.gpu` (my call). In the simulator, the `fn_gpu` hosts declare `4 × NVIDIA H100 80GB HBM3`.
- **Its count.** The link carries a danger count, as Probes does, when GPUs are in trouble: a GPU is in trouble when its last Xid is not 0 or its temperature is above the threshold of section 4. No count otherwise.
- **The panel.** Title **GPUs**, with the info mark the Metrics panel has. Under it: `<count> × <model> · dcgm-exporter, <range> · now, then min and max over the range` (on g042, "4 × NVIDIA H100 80GB HBM3 · dcgm-exporter, last 30 minutes · now, then min and max over the range"). Several models on one host write each, `2 × A · 2 × B`. The action is Open in Grafana, as on Metrics, to the same link.
- **Range and Pause.** The section follows the page's range and Pause exactly as Metrics does, with the same step, the same 360 points at most, and the same generated history before the run (README, "Charts and time range").

### 2. The table: one row per GPU, now

Cosmos `Table`. One row per GPU, by its `gpu` index, then a total row.

| Column | Value | Note |
|---|---|---|
| GPU | a square in the GPU's colour, `GPU <n>`, then its PCI bus id in mono, muted | |
| Temperature | `<v> °C` | amber above the threshold of section 4 |
| Memory temp. | `<v> °C` | |
| Utilization | a Cosmos `ProgressBar` and `<v> %` | |
| Memory used | a `ProgressBar` and `<used> / <capacity> GB` | GB of 10⁹ bytes, as `nvidia-smi` and the H100's "80GB" say |
| Power | `<v> W` | |
| SM clock | `<v> MHz` | |
| PCIe replays | the increase over the range | amber when not 0 |
| Energy | the increase over the range, `<v> kWh`, two decimals | |
| Last Xid | `None`, muted, or a danger label `Xid <n> · <meaning>` | |

- **A row in trouble** (section 1) gets the danger tint and the danger bar at its start, as in the mockup.
- **The total row:** `<count> GPUs`, `max <v> °C`, the average utilization, the memory used of the total capacity, `<sum> W` then, muted, `of <v> W (BMC)` with the node's BMC power, the sum of PCIe replays, the sum of energy. It omits the node's BMC power when the BMC does not answer.
- **Xid meanings.** A short table of the Xids an operator meets most, each with NVIDIA's words, checked against NVIDIA's Xid catalog when it is written: 79 "fallen off the bus" is one. Any other Xid shows its number alone.
- **Colours.** GPU n takes colour n of the Cosmos chart palette with the blue accent first: `#465fff`, `#06b6d4`, `#8b5cf6`, `#ec4899`. The table and the charts use the same ones.

### 3. The charts: one line per GPU, over the range

Six cards in a grid under the table, three to a row from 1880 px of content, two below it, one on a phone: **GPU temperature**, **Memory temperature**, **Utilization**, **Memory used**, **Power**, **SM clock**.

- Each is a Cosmos `LineAreaChart`, variant `line`, one series per GPU, with the round 5-minute ticks and `formatXTick` the Metrics charts use.
- **The card's head:** the title, the threshold key when it has one (section 4), then at its end `min <v> · max <v>` over every GPU and the range.
- **Its legend:** one entry per GPU, its colour, `GPU <n>` and its value now, amber above the threshold. Cosmos's legend writes names only, so this legend is BBUI's own, with the chart's `showLegend` off; it goes in `docs/cosmos-ports.md` as a gap (a legend with values).
- **Scales.** Utilization 0 to 100 %, Memory used 0 to the capacity, the others fitted to the data from a round step, as Metrics does for temperature and power.
- **A GPU with no sample** has no line, and its legend entry says `no sample`.

### 4. The temperature threshold

- **Its source** is the argument of the host's `gpu_nvidia` probe, the maximum temperature in °C that makes the probe fail (`ssh_check_gpu_nvidia [max_temp_celsius]`, default `85` in the Supervision README). On `fn_gpu` the simulator gives it `85`. The simulated probe reads every GPU of the host (#214), so in the GPU scenario it fails once GPU 2 is above 85 °C, before the Xid. The pack's script compares the first GPU only (`head -n1`).
- **Drawn** as the Metrics charts draw theirs: a dashed amber line with a tinted band above it, the key `warn above <v> °C` in the card's head, and the line's own label `gpu_nvidia probe fails above <v> °C`.
- **A host without that probe** has no line and no key, and its GPUs are "in trouble" on the Xid alone.
- **The other charts** have no threshold.
- **Later.** Part 2 shows where each threshold comes from on every page. A Prometheus probe on a dcgm query (decision 4 below) would give this chart a second source; matching a probe to a chart is part 2's.

### 5. The Overview card

- **Where.** A **GPUs** card in the 2 × 2 block of the Overview: in the second column, under Metrics and above Logs, from 1880 px of content; after Metrics in the one- and two-column layouts. That block fills its grid in DOM order, so from 1880 px the card takes an explicit place in it. A host with no GPU has no card, and the block stays as it is today.
- **Head:** the `Gpu` icon, **GPUs**, `<count> × <short model> · dcgm-exporter, now` (the short model drops the vendor and the memory size: "H100"), a danger label `GPU <n>: Xid <x>` for each GPU with an Xid, and the link **GPUs →** to the section.
- **Body:** one line per GPU: its colour and `GPU <n>`, its temperature (amber above the threshold), utilization and memory used as bars with their values, its power, and `no Xid` muted or a danger label `Xid <n>`. A GPU with an Xid writes its name and power in the danger colour.

### 6. When there is nothing to draw

- **The exporter does not answer** (no dcgm series now for a GPU host): the section keeps its panel and says `No answer from dcgm-exporter on <host>: the GPUs have no numbers now.`; the Overview card says the same in one line. The table and the charts are not drawn.
- **A host that does not run** (powered off, BMC down): the same sentence, as the exporter is down with the host.
- **A GPU missing** from what the exporter gives while the inventory lists more: the table says `GPU count <found> of <listed>` under the panel title, in the danger colour. The drift check already fails on it.

### 7. The data

The path stays wire, then `normalize/`, then the model (CLAUDE.md).

- **The queries** (dcgm-exporter 4.10.0 names, from `etc/default-counters.csv`), each selected for the host as the other host queries are (#131 settles the real label; dcgm-exporter also writes `hostname`):

  | Use | Query |
  |---|---|
  | GPU temperature | `DCGM_FI_DEV_GPU_TEMP_CELSIUS` |
  | Memory temperature | `DCGM_FI_DEV_MEMORY_TEMP_CELSIUS` |
  | Utilization | `DCGM_FI_DEV_GPU_UTIL_RATIO` × 100 |
  | Memory used, capacity | `DCGM_FI_DEV_FB_USED_BYTES`, `DCGM_FI_DEV_FB_CAPACITY_BYTES` |
  | Power | `DCGM_FI_DEV_BOARD_POWER_WATTS` |
  | SM clock | `DCGM_FI_DEV_SM_CLOCK_HERTZ` / 10⁶ |
  | PCIe replays over the range | `increase(DCGM_FI_DEV_PCIE_REPLAY_TOTAL[<range>])` |
  | Energy over the range | `increase(DCGM_FI_DEV_GPU_ENERGY_JOULES_TOTAL[<range>])` / 3.6 × 10⁶ |
  | Last Xid | `DCGM_FI_DEV_XID_ERROR` |

  The labels `gpu`, `modelName` and `pci_bus_id` give each GPU its index, model and bus id.
- **Wire and model.** The wire holds what Prometheus answers: an instant vector for the table and a matrix with one series per GPU for each chart. The model gets the host's GPUs (index, model, bus id, the numbers now, the increases) and, per chart, one `Series` per GPU. `InventoryHost` gets the GPU names its inventory lists (empty for `none`, none when it does not say).
- **The simulator** (`src/sim/`, Base BBUI's, which reviews the files before the branch):
  - each GPU host keeps the six series per GPU, sampled every 5 s as the host series are, and the two counters;
  - a GPU follows the node's Slurm GPU allocation: an allocated GPU runs busy (utilization about 90 to 99 %, 60 to 75 GB, 550 to 700 W, 55 to 66 °C, 1980 MHz), a free one idles (about 0 %, under 1 GB, about 70 W, about 34 °C);
  - the GPU scenario keeps what #202 settled: GPU 2 of g042 heats to 92 °C and stays there until the swap. From the Xid on, it also shows 0 %, no memory used, about 110 W and 345 MHz, and its PCIe replays grow during the heat. The swap brings it back;
  - the generated history before the run covers these series like the host's.
- **The lab.** The site's dcgm-exporter (`dcgmMetrics`) serves the new families with the same values, so `make lab-test` can check them through the real Prometheus.

## Decisions for part 2 (probes and thresholds)

Asked on 2026-12-21, in my order of the questions. Part 2 starts from these; its own spec settles the rest.

1. **Show, then edit.** BBUI shows each probe with the group it comes from and its arguments, and the real alert thresholds read from Prometheus, with the inventory variable that sets them. Editing comes in phase 2, with #138 (edit the inventory from the UI).
2. **Order.** The GPU metrics first (this spec), then probes and thresholds.
3. **Probes added by hand, all four:** an existing probe of the pack on a host or a group with its arguments; a probe on a Prometheus query; a one-off check on a host, without adding it to its configuration; a new probe script.
4. **A probe on a Prometheus query is a probe of the pack.** A generic probe added upstream to Supervision (for example `check_prometheus` with a query, a comparison and a threshold, run from the management host as local probes are). Its failure is latched until acknowledged and can drain the node through `on_fail`, which an alert rule cannot. It needs a guard for a Prometheus that does not answer, so that a Prometheus outage does not fail every such probe at once. The simulator plays it until the pack has it.

What I found while asking, for part 2:

- **Probes per group exist in BlueBanquise,** in the inventory: `bluebanquise_supervision_checks.<group>.probes`, for any group (`fn_`, `hw_`, `os_` or custom). A host merges every group it is in, the later group winning for the same probe. The pack's REST API has no route to read or change that configuration.
- **The simulator gives a host only its function group's probes** (`probesFor` in `src/sim/inventory.ts`), under short ids (`dmesg`) where the pack writes `ssh_check_dmesg_errors`, and the Probes panel says `<n> checks for <fn group>`.
- **The Metrics thresholds are hard-coded** in `src/pages/host/metrics.ts`: memory 85 % used, temperature 80 °C. The production rules the lab loads alert on memory available under 10 % and 5 % (`memory.yml`) and on hwmon temperature above 75 °C and 85 °C (`hwmon.yml`).
- **The simulator's drift text** for GPUs (`gpu: expected 4 × NVIDIA H100 80GB HBM3, found 3`) is not the pack's (`gpu: expected 4 (<names>), found 3 (<names>)`, `lib/drift.py`).

## Tests

- **Unit:** the normalizer of each dcgm answer (instant and matrix, several GPUs, a missing GPU, an empty answer); which hosts have GPUs (inventory, series, neither); the threshold from the `gpu_nvidia` argument (present, default, absent); a GPU in trouble (Xid, temperature, both, neither); the total row, with and without the BMC power; the short model; the Xid label, known and unknown.
- **Simulator:** a free GPU idles and an allocated one runs; the scenario's GPU 2 at each step; the counters only grow; the series are deterministic for the seed.
- **Lab:** the dcgm families through Prometheus for g042.
- **End to end:** g042 has the GPUs link and c017 has none; the table has four rows and a total; six charts, the temperature one with its threshold line and the others without; in the GPU scenario, GPU 2's row and the link's count; the Overview card on g042 and not on c017; a direct `/hosts/c017/gpus`.
- **Fidelity:** the section and the Overview of g042, healthy and in the scenario, against the mockup at 2560 and at 1920, with `reducedMotion: 'reduce'` and a frozen clock. The mockup takes the narrower layout below 1880 px of content, so both widths compare with what was approved.

## Files

- `src/sim/` (Base BBUI reviews): `inventory.ts`, `metrics.ts`, `scenarios.ts`, `serialize/exporters.ts`, `serialize/metrics.ts`, and their tests.
- `src/data/`: `wire.ts`, `normalize/`, `model.ts`, `range.ts`, `source.ts`, and the simulator source (`src/sim/index.ts`).
- `src/pages/host/`: `sections.ts`, the links row, a new `Gpus.tsx` section and its parts, `OverviewTab.tsx`, a new Overview card; not `Metrics*`, which outside PR #164 edits.
- `lab/tests/`, `tests/e2e/`, `README.md` (the host page and charts paragraphs), `docs/cosmos-ports.md`.

## Delivery

Two pull requests, each with its checks: `make check`, `make test-e2e`, `make test-e2e-image`, and `make lab-test`. No code lands before what reads it (CLAUDE.md, no dead code).

1. **The simulated GPUs:** each GPU's state following the Slurm allocation and the scenario, its counters, and the lab's dcgm families with their values. The lab's Prometheus and `make lab-test` read them. Nothing changes on screen.
2. **The screens and what they read:** the GPU series the browser's source keeps for the charts, wire, normalize, model and the source, the GPUs section, its link and count, the Overview card, README and `cosmos-ports.md`. Its fidelity shots are in the pull request.

## Left to the builder

- The shape of the source's call for several series (one call per chart that gives one `Series` per GPU, or one call for the section).
- How the simulator keeps the GPU series (rings like the host series, or computed from its deterministic sources), as long as a chart and the lab read the same values.
- The Xid meanings table, against NVIDIA's catalog.
- The section's layout below 1880 px, from the rules of section 3.
