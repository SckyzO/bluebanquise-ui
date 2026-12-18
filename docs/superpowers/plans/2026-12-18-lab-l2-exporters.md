# The lab, L2: exporters, Prometheus and Alertmanager. Implementation plan

**Goal:** The lab runs the simulated site with its exporters, a real Prometheus that scrapes one target per host and per exporter, and a real Alertmanager that groups, inhibits and notifies the site's webhook. The lab's tests 1 to 3 and 7 to 9 prove the chain end to end, from a rack that loses power in the world to one Alertmanager notification. They run at two levels: `make lab-test` runs the quick ones in about two minutes, and `make lab-test-slow` runs the scenarios that wait for the rules' real delays. `make lab-up` keeps the same chain running on `127.0.0.1:18080`, and the control API drives the scenarios. `make lab-check` checks the rendered configuration with the pinned tools and with the floor versions the rewrite targets.

**Architecture:** The world gains two facts it lacked: `upAt`, when each host's last boot ended, and `xid`, the last Xid of each GPU. Pure exporter views in `src/sim/serialize/exporters.ts` write the world in the Prometheus text format, as node_exporter, dcgm-exporter, ipmi_exporter, slurm_exporter and the Supervision exporter would. They take their noise from the hash of `metrics.ts`, never from `w.rand`, and they hold the lab's "host answers" predicate. The site listens on one port per kind of exporter and tells the hosts apart by the `Host` header: a host that does not answer gets its connection closed with no response, so Prometheus records `up` 0. A render (`lab/render/`, built by Vite and run in the dev image) turns the reference inventory variables of `lab/reference/` and the simulator's inventory into `lab/.render/`: the file_sd targets, `prometheus.yml`, the rules, `alertmanager.yml`, and a compose override that gives the site its 488 host names. The prod rules come from my alerts repository, copied unchanged, with their source and git blob ids in `SOURCE.md`. The site reads its world through a reference that a reset renews, runs the Director with a 45 s autoplay, and serves the control API on port 8081, behind Apache at `/lab/`: scenarios, reset, freeze, the expected state, Alertmanager's webhook and the lab's health.

**Tech Stack:** Node 26 (`node:http`, `node:net`, `node:crypto`), TypeScript, Vite 8 SSR builds (the site, and the render through the CLI's `--ssr` and `--outDir`), Vitest 5 (`expect.poll`), `yaml` 2.9.1 (already a dependency; its `customTags` read Ansible's `!unsafe`), Prometheus 3.17.0 and promtool, Alertmanager 0.35.1 and amtool, promtool 2.55.1 and amtool 0.28.1 (the floors), Apache httpd 2.4.72, Docker Compose.

**Spec:** `docs/superpowers/specs/2026-12-16-lab-design.md`, corrected on 2026-12-18 while planning this PR: "Constraints", sections 1 (topology), 2 (what the world gains, the site's world), 3 (the routes the site serves), 4 (exporters and Prometheus), 5 (`BlueBanquiseHostError`), 7 (rules and Alertmanager), 9 (the reference configuration), 10 (the control API, not the page), 11 and 12 (profiles, make targets), "Tests" (unit tests, lab tests 1 to 3 and 7 to 9, and their two levels), "Files", "Delivery" (row L2), and the maintainer's answers 10 to 13 (2026-12-18). The role's `prometheus.yml.j2` and README (`collections/infrastructure/roles/prometheus` in `bluebanquise/bluebanquise`) for job names, the IPMI relabeling and the variables. The prod rules come from `SckyzO/alerts_prometheus`:
- six files at `00f2c4925b4a8130259267f1e3a8960f3fc2c300`, still its head on 2026-12-18;
- `slurm.yml` at the commit that merges its failure-rate fix (answer 11). The fix brings it in line with `monitoring/prometheus/rules.yml` of the maintainer's slurm_exporter (`16609d6` on 2026-12-18).

## Global Constraints

- L1 is merged (#93): this plan extends its site (`lab/site/`), its compose files, `lab/lab.sh`, `tests/make/lab.sh` and its lab tests.
- Everything runs in containers: `make …` and `./devctl run …`, never pnpm or node on the host.
- **Heavy runs take turns.** `make check`, `make lab-test`, `make lab-test-slow`, `make lab-check`, `make lab-image` and `make lab-up` run one at a time on a machine: `flock "$BUILD_LOCK" make …`, where `BUILD_LOCK` is the lock the machine's heavy runs share. Never an outer flock on `/tmp/bbui-e2e.lock` itself: `lab-test` and `lab-test-slow` take that one, and they would wait on themselves.
- **Task 7 waits on the alerts repository.** It starts once the pull request that fixes `slurm.yml`'s failure-rate rule is merged there (maintainer, answer 11). Tasks 1 to 6 do not need it.
- The simulator stays deterministic: no `Date.now`, `Math.random`, `setTimeout` or `setInterval` in `src/sim/` outside `index.ts`. The exporter views read `w.now` and the hash, never `w.rand`. The site's clock and `Date.now()` stay in `lab/site/`.
- The browser demo does not change: `index.test.ts`, the scenario tests and `derivedAlerts` stay as they are and pass.
- No code without a user by the end of the PR. Not in this PR: the syslog sender, Alloy, Loki, the `loki.yml` reference variables, the health's log check (L3); the control page, Grafana, the other published ports, the named volumes, `lab-scenario`, `lab-reset`, `lab-logs` and the README's "The lab" section (L4); `lab/reference/README.md` and `docs/monitoring-requirements.md` (L5); the `bbui` service.
- No new dependency. The supply-chain settings are not touched.
- Tests publish no host port, and port 8080 is never used. Lab tests wait on conditions with `expect.poll`, with deadlines taken from the rule's `for` plus one scrape (15 s), one evaluation (15 s) and, for a notification, `group_wait` (45 s). None sleeps.
- Prod rules are copied as they are: never edited, renamed or reformatted (`.prettierignore` holds their directory). That includes their commented example links on `wiki.company.local` and `grafana.company.local` (maintainer, answer 10).
- No client name, hostname, address, internal URL or file in the repository. The source repository's client directories are never read into it.
- Pinned images:
  - Prometheus `prom/prometheus:v3.17.0@sha256:a6f2ddb4d32d78318cb4b13444db5bc15121785be19b74599ae1067a9a20761c`;
  - Alertmanager `prom/alertmanager:v0.35.1@sha256:4e3d029e69c7f61dd53a2b31a3dc427a2b81736cffca185c0854075e07969e36`;
  - the floors, for `lab-check` only: `prom/prometheus:v2.55.1@sha256:2659f4c2ebb718e7695cb9b25ffa7d6be64db013daba13e05c875451cf51b0d3` and `prom/alertmanager:v0.28.1@sha256:27c475db5fb156cab31d5c18a4251ac7ed567746a2483ff264516437a39b15ba` (Docker Hub, 2026-12-18).
- Conventional commits in English, in the maintainer's voice, with no trailer. The message is written to a file and committed with `git commit -F`, never amended.
- One pull request: `feat(lab): exporters, Prometheus and Alertmanager`.

## Review Focus

1. **A drain reason with a quote breaks the whole Slurm scrape.** Reasons are typed by people, and `"bad DIMM"` is common. An unescaped `"` or `\` in a label value makes the exposition unparsable: Prometheus fails the scrape, `up{job="slurm_exporter"}` drops to 0, and every Slurm alert of the prod set goes quiet. Label values escape `\`, `"` and line feeds. Test: Task 3 (a reason with both).
2. **Alertmanager's webhook refused for its size.** Alerts whose series carry no `rack`, such as `SlurmNodeCritical` and `BlueBanquiseHostError`, group cluster-wide. At about 1 KiB an alert, two racks down make one notification near the 64 KiB the packs accept, and a row of racks well past it. A 413 makes Alertmanager retry and count failures, and the notification never shows. The control API takes bodies up to 8 MiB. Test: Task 12 (a 1 MiB webhook body is stored).
3. **A reset that leaves part of the site on the old world.** The site holds the world in the packs, slurmrestd, the exporters, the clock and the journal printer. One of them left on the old world answers from a dead cluster while the others move on, or ticks a world nobody reads. Every consumer reads the world through one reference, and the clock and the printer start over from a new world. Test: Task 5.
4. **A changed reference not applied by `make lab-up`.** `lab-render` rewrites `lab/.render/` in place, but a running Prometheus or Alertmanager reads its configuration and rules once: compose sees no change in its own files and keeps the containers. `lab-up` sends SIGHUP to both after `up`. Test: Task 13 (`tests/make/lab.sh`).
5. **A health check that hangs on a mute tool.** `lab-up`, `lab-test`, `lab-test-slow` and the control page wait on `/lab/api/health`. A Prometheus that accepts and never answers (starting, swapping, paused) would hold the check, and so the whole wait, past its deadline. Every call of the check has a 2 s timeout, and a part that times out says so. Test: Task 11.
6. **A critical alert that hides warnings on other hosts.** The role's default inhibition compares `alertname`, `cluster` and `service`, not the host. One host at critical then mutes the same alert's warning on every host of the cluster, and those hosts never notify. The reference adds `host` to `equal` (maintainer). Test: Task 9 (the rendered rule), Task 16 (test 9, through the real Alertmanager).

## File Structure

| Path | Task | Content |
|---|---|---|
| `src/sim/world.ts`, `operation.ts`, `scenarios.ts`, their tests | 1 | `upAt` and `xid` |
| `src/sim/metrics.ts`, `src/sim/serialize/exporters.ts`, `exporters.test.ts` | 2 | `loadRatio`, `hostSample`; the node, dcgm and IPMI views; `hostAnswers` |
| `src/sim/serialize/exporters.ts`, `exporters.test.ts` | 3 | The Slurm and Supervision views |
| `src/sim/director.ts`, `scenarios.ts`, `director.test.ts` | 4 | The autoplay interval; `ScenarioStore` |
| `lab/site/world.ts`, `clock.ts`, `journal.ts`, `site.ts`, `main.ts`, `http/pack.ts`, `http/slurmrestd.ts`, `http/testing.ts`, tests | 5 | The site's world through `WorldRef` |
| `lab/site/http/exporters.ts`, test; `site.ts`, `Dockerfile` | 6 | The exporter listeners |
| `lab/config/rules/prod/*.yml`, `SOURCE.md`, `lab/render/prod-rules.test.ts`, `.prettierignore`, `vite.config.ts` | 7 | The copied prod rules |
| `lab/reference/inventory/group_vars/all/prometheus.yml`, `prometheus_alerts.yml`, `lab/render/reference.ts`, `prometheus.ts`, tests | 8 | The reference and the Prometheus render |
| `lab/reference/inventory/group_vars/all/alertmanager.yml`, `lab/config/demo.yml`, `lab/render/alertmanager.ts`, `render.ts`, tests | 9 | Rules, `alertmanager.yml`, the compose override |
| `lab/render/write.ts`, `main.ts`, test; `Makefile`, `.gitignore`, `.dockerignore` | 10 | `make lab-render` |
| `lab/site/health.ts`, test | 11 | The lab's health |
| `lab/site/director.ts`, `notifications.ts`, `http/control.ts`, tests; `server/auth/check.ts`, `site.ts`, `main.ts`, `Dockerfile` | 12 | The lab's Director and the control API |
| `lab/compose.yml`, `compose.test.yml`, `lab/config/apache/`, `lab/lab.sh`, `tests/make/lab.sh`, `Makefile`, `README.md`, `CLAUDE.md` | 13 | Prometheus, Alertmanager, the render in compose, `lab-check` |
| `lab/tests/lab.ts`, `chain.test.ts`, `rules.test.ts`, `vitest.config.ts` | 14 | The quick lab tests, 1 and 7, in `make lab-test` |
| `lab/tests/vitest.slow.config.ts`, `lab/tests/slow/bmc.test.ts`, `slow/agree.test.ts`, `lab/lab.sh`, `tests/make/lab.sh`, `Makefile`, `README.md`, `CLAUDE.md` | 15 | `make lab-test-slow`, with tests 3 and 8 |
| `lab/tests/slow/rack.test.ts`, `slow/inhibit.test.ts`, `lab/compose.yml` | 16 | Tests 2 and 9, the memory limits |

---

### Task 1: The world gains `upAt` and `xid`

**Files:**
- Modify: `src/sim/world.ts`, `src/sim/operation.ts`, `src/sim/scenarios.ts`
- Test: `src/sim/world.test.ts`, `src/sim/operation.test.ts`, `src/sim/scenarios.test.ts`

**Interfaces:**
- `SimHost.upAt: number`: when the host's last boot ended, ms since 1970.
- `SimHost.xid: number[]`: the last Xid of each GPU, 0 for none, one per GPU; empty on a host with no GPU.
- `createWorld` sets, from the hash of `metrics.ts` (no draw):
  - `upAt = day − (1 + floor(hash(i, 13, 0) × 29)) × 86 400 000 − floor(hash(i, 14, 0) × 86 400) × 1000`, with `day = floor(now / 86 400 000) × 86 400 000` (the start's UTC day) and `i` the host's index. A boot 1 to 30 days before the day of the start, on a whole second (my call: tied to the day, so a reset on the same day keeps every boot time, and the per-CPU counters of Task 2 never go back);
  - `xid = new Array(group.gpus).fill(0)`.
- `bootSequence` sets `h.upAt = w.now + <the time it returns>`. It serves power on and reset, and the rack scenario's return of power.
- `scenarios.ts`: `const GPU = 2`, "GPU 2". Step 2 (the Xid) sets `host(w, GPU_HOST).xid[GPU] = 79`; step 6 (the swap) sets it back to 0.

- [ ] **Step 1: Record the seed's first draws.** On this branch before any change, note the first three values of `createWorld(NOW).rand()`. The test of step 2 pins them.
- [ ] **Step 2: Write the failing tests.** `NOW = Date.UTC(2026, 11, 11, 9, 0, 0)`.
  - **`world.test.ts`:**
    - every host's `upAt` is a whole second, after `Date.UTC(2026, 11, 11) − 30 days` and at most `Date.UTC(2026, 11, 11) − 1 day`;
    - `createWorld(NOW)` and `createWorld(NOW + 3_600_000)` give every host the same `upAt`;
    - `g001` to `g064` have `xid` `[0, 0, 0, 0]`, every other host `[]`;
    - the first three `rand()` of `createWorld(NOW)` are those of step 1.
  - **`operation.test.ts`:**
    - `power(w, ['c001'], 'reset', 'jdoe')` at `t0`, then `advance(w, t0 + 1300)` (its first batch): `c001.upAt` is `t0 + 1300 + 5600` (20 boot lines at 260 ms, then 400 ms);
    - the same on `g001` gives `t0 + 1300 + 6380` (23 lines);
    - `power on` of `c212` sets its `upAt` the same way;
    - `power off` of `c002` leaves its `upAt` as it was.
  - **`scenarios.test.ts`,** with the `demo()` helper:
    - **gpu:** after step 2, `g042.xid` is `[0, 0, 79, 0]`. After step 6, `[0, 0, 0, 0]`;
    - **rack:** after step 3, every host of `c[129-160]` has an `upAt` later than the time of the step.
- [ ] **Step 3: Run.** `./devctl run pnpm vitest run src/sim/world.test.ts src/sim/operation.test.ts src/sim/scenarios.test.ts`. Expected: FAIL on the new cases only.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run** the three files, then `flock "$BUILD_LOCK" make check`. Expected: PASS, every existing scenario and index test unchanged.
- [ ] **Step 6: Commit.** `feat(sim): record each host's boot end and each GPU's last Xid`

### Task 2: The host exporters: node, dcgm and IPMI, and the lab's predicate

**Files:**
- Create: `src/sim/serialize/exporters.ts`, `src/sim/serialize/exporters.test.ts`
- Modify: `src/sim/metrics.ts`

**Interfaces:**
- `metrics.ts`:
  - `export function loadRatio(h: SimHost, shift = 0): number`: the `r` `hostSample` already computes (the allocation of a Slurm node, 0.35 on a login host, 0.12 otherwise), moved out of it;
  - `hostSample` is exported, unchanged.
- `exporters.ts`, which imports nothing that draws:
  - `TEXT_FORMAT = 'text/plain; version=0.0.4; charset=utf-8'`, the text format of client_golang;
  - `hostAnswers(w: World, h: SimHost): boolean`, the lab's predicate. A host does not answer when it is off, when its BMC is mute while Slurm lost it (`power.state === 'bmc' && slurm?.down === true`, the condition of the world's `NodeDown`), or while `w.now < h.upAt`;
  - `bmcName(host: string): string` gives `<host>-bmc`, as the simulator's console names the BMC. The IPMI view and the render (Task 8) both use it;
  - `nodeExporterMetrics(w: World, name: string): string | null`, null when the host does not answer;
  - `dcgmMetrics(w: World, name: string): string | null`, the same, for a host with GPUs;
  - `ipmiMetrics(w: World, target: string): string`.
- **The text.** Each family is `# HELP`, `# TYPE`, then its samples, as `name{label="value",…} value`, labels in the order below. The HELP texts are upstream's. A family with no sample is left out. Values print as JavaScript numbers, `NaN` as `NaN`.

**Values,** all at `t = w.now`, `s = floor(t / 1000)`, `i` the host's index, `r = loadRatio(h)`:

| Series | Value |
|---|---|
| `node_load1` | `hostSample(h, i, t, 0)[0]` |
| `node_load5`, `node_load15` | The mean of that load at `t − k·60 s`, for `k` from 0 to 4, and from 0 to 14 |
| `node_memory_MemTotal_bytes` | `274877906944` (256 GiB, the boot console's memory) |
| `node_memory_MemAvailable_bytes` | `round(total × (1 − mem / 100))`, `mem` from `hostSample` |
| `node_hwmon_temp_celsius{chip="platform_coretemp_0",sensor="temp1"}`, `sensor="temp2"` | `hostSample`'s temperature, and 2 °C less |
| `node_boot_time_seconds` | `floor(h.upAt / 1000)` |
| `node_cpu_seconds_total{cpu,mode}`, `fn_login` and `fn_service` only | `cpu` "0" to "63", `mode` `idle`, `user`, `system`, `iowait`: `(t − h.upAt) / 1000` times `1 − r`, `0.7 r`, `0.25 r`, `0.05 r` |
| `DCGM_FI_DEV_GPU_TEMP_CELSIUS{gpu,device,modelName,pci_bus_id,hostname}` | `38 + 30 r + 2 (hash(i, 20 + g, s) − 0.5)`, plus `h.heat` on GPU 2 |
| `DCGM_FI_DEV_XID_ERROR{…}` | `h.xid[g]` |
| `ipmi_up{collector}` | 1 for `bmc`, `chassis`, `dcmi`, `ipmi`, in that order |
| `ipmi_chassis_power_state` | 1, or 0 when the host is off |
| `ipmi_dcmi_power_consumption_watts` | `hostSample`'s watts, 0 when off |

- **dcgm labels,** for GPU `g` from 0 to 3:
  - `gpu="<g>"`, `device="nvidia<g>"`, `modelName="NVIDIA H100 80GB HBM3"` (the boot console's);
  - `pci_bus_id` is `00000000:41:00.0`, `00000000:81:00.0`, `00000000:C1:00.0` and `00000000:E1:00.0`, GPU 2 on the bus of the scenario's Xid line;
  - `hostname="<host>"`;
  - no `UUID` (my call: nothing reads it).
- **The GPU heat.** On g042 at full allocation, `r` is 1: GPUs 0, 1 and 3 read 68 ± 1 °C, and GPU 2 reaches 92 at the top of the scenario's ramp (`heat` 24) and 86 after it (`heat` 18).
- **A mute BMC,** or a target that is not a BMC of the inventory, gives the four `ipmi_up` at 0 and nothing else, as the remote ipmi_exporter answers a BMC it cannot reach (my call for the unknown name).

- [ ] **Step 1: Write the failing tests,** on `createWorld(NOW)`. A helper `samples(text)` reads the sample lines into a map from `name{labels}` to number.
  - **The predicate:**
    - `c212` (off): `nodeExporterMetrics` is null;
    - after `power(w, ['c001'], 'reset', 'jdoe')` and its batch, at `upAt − 1`, null. After `computeAlerts(w, w.now)`, the browser's `w.alerts` still holds no `NodeDown` for c001: it ignores a boot. At `upAt`, a text;
    - `g001` reset the same way: `dcgmMetrics` null while it boots;
    - a rack host with `power.state` `bmc` and its Slurm node down: null. `c330` (mute BMC, Slurm up): a text.
  - **Per-CPU series:** `login1` and `svc1` have 256 `node_cpu_seconds_total` samples. `c001`, `g001`, `mg1` and `io01` have none.
  - **IPMI:**
    - `c330-bmc` gives exactly four samples, `ipmi_up{collector="bmc"} 0` and the three others;
    - `nope-bmc` gives the same;
    - `c212-bmc` gives `ipmi_up` 1 four times, `ipmi_chassis_power_state 0` and `ipmi_dcmi_power_consumption_watts 0`.
  - **The values follow the world:**
    - c001's `node_load1`, its temperature and its available memory match `hostSample(c001)` to 6 digits;
    - c001's `node_boot_time_seconds` is `floor(upAt / 1000)`;
    - login1's `node_cpu_seconds_total{cpu="0",mode="idle"}` grows by `0.65 × 15` between `t` and `t + 15 s`;
    - with `g042.heat = 24`, its GPU 2 reads between 91 and 93, and GPUs 0, 1 and 3 below 80;
    - with `g042.xid[2] = 79`, `DCGM_FI_DEV_XID_ERROR{gpu="2",…}` is 79.
  - **The format:** every view's text has `# HELP` and `# TYPE` before each family's first sample, and every sample line matches `^[a-zA-Z_:][a-zA-Z0-9_:]*(\{[a-zA-Z_][a-zA-Z0-9_]*="(\\.|[^"\\\n])*"(,[a-zA-Z_][a-zA-Z0-9_]*="(\\.|[^"\\\n])*")*\})? (NaN|[-+]?[0-9.e+-]+)$`.
- [ ] **Step 2: Run.** `./devctl run pnpm vitest run src/sim/serialize/exporters.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `loadRatio`, then the views.
- [ ] **Step 4: Run** the file and `src/sim/metrics.test.ts`, then `flock "$BUILD_LOCK" make check`. Expected: PASS, and `grep -nE 'Date\.now|Math\.random|setTimeout|setInterval|w\.rand' src/sim/serialize/exporters.ts` finds nothing.
- [ ] **Step 5: Commit.** `feat(sim): serve node_exporter, dcgm-exporter and ipmi_exporter views of the world`

### Task 3: The cluster exporters: slurm_exporter and the Supervision exporter

**Files:**
- Modify: `src/sim/serialize/exporters.ts`, `src/sim/serialize/exporters.test.ts`

**Interfaces:**
- `slurmExporterMetrics(w: World): string`, the series of section 4, as the maintainer's slurm_exporter writes them with `--no-collector.nodes.feature-set`: `slurm_nodes_*` carry `partition` only (my call: the spec's label list; the exporter's default adds `active_feature_set`).
- **No `slurm_scheduler_jobs_*`.** No lab test and no demo step needs `SlurmJobFailureRateHigh`, and the simulator keeps no scheduler statistics, so the view serves neither `slurm_scheduler_jobs_failed` nor `_submitted`: the fixed failure-rate rule loads, stays healthy and yields nothing (test 7).
- `supervisionExporterMetrics(w: World): string`, the five metrics of the Supervision README.
- Label values escape `\` as `\\`, `"` as `\"` and a line feed as `\n`, in every view.

**Values:**

| Series | Value |
|---|---|
| `slurm_cpus_alloc`, `_idle`, `_total` | Allocated CPUs of every node; unallocated CPUs of the nodes neither down nor drained; all CPUs |
| `slurm_gpus_alloc`, `_idle`, `_total` | The same with `gpuAlloc` and `gpus` |
| `slurm_nodes_alloc`, `_idle`, `_mix`, `_down`, `_drain{partition}` | Per partition of `partitionsOf`, the nodes in that `slurmState`. Every partition gets every state, 0 included (my call) |
| `slurm_node_cpu_total{node,status,partition}` | The node's CPUs, once per partition; `status` is `slurmHosts`' `slurm_state` (`down*`, `drained`, `draining`, `idle`, `mixed`, `allocated`) |
| `slurm_node_drain_reason_info{node,reason}` | 1, for a node with a reason |
| `slurm_node_drain_since_timestamp_seconds{node}` | `floor(reasonAt / 1000)`, when it has one |
| `slurm_jobs_pending`, `slurm_jobs_running` | `w.pending.length`, `w.running.size` |
| `bluebanquise_supervision_host_state{host,group,state}` | 1 for `supervisionState(h)`, 0 for the three other states, in the order `ok`, `error`, `maintenance`, `unknown` |
| `_host_latched{host,group}`, `_host_maintenance{host,group}` | 0 or 1 |
| `_host_last_probe_timestamp_seconds{host,group}` | `floor(h.sup.last / 1000)`, for a host probed once |
| `_probe_ok{host,group,probe}` | For each probe of `h.inv.probes`: 0 when `h.sup.failed` holds it, else 1 |

`group` is the host's function group, as `supervisionHosts` gives it.

- [ ] **Step 1: Write the failing tests.**
  - **Slurm, at the baseline:**
    - `slurm_cpus_total 55296`, `slurm_gpus_total 256`;
    - `slurm_node_cpu_total{node="c145",status="down*",partition="cpu"} 128`, and the same in `preempt`;
    - `slurm_nodes_down{partition="cpu"} 1`;
    - c098's `slurm_node_drain_reason_info` holds `[mlefevre] IB link flapping, investigating`, and its `slurm_node_drain_since_timestamp_seconds` is `floor((NOW − 26 h) / 1000)`;
    - for every Slurm node, the `status` of its series equals its `slurm_state` in `slurmHosts(w)`;
    - `slurm_jobs_pending` equals `w.pending.length`.
  - **Review Focus 1.** With c001's Slurm node set to `drain: true`, `reason: '[jdoe] say "hi" \ back'`, `reasonAt: w.now`:
    - the text holds `slurm_node_drain_reason_info{node="c001",reason="[jdoe] say \"hi\" \\ back"} 1`;
    - every sample line still matches Task 2's line pattern.
  - **Supervision, at the baseline:**
    - `bluebanquise_supervision_host_state{host="c017",group="fn_compute",state="error"} 1`, and its `ok` 0;
    - c211 has `state="maintenance"` 1 and `_host_maintenance` 1;
    - c145 has `_host_latched` 1;
    - c017 has `_probe_ok{…,probe="dmesg"} 0` and `probe="ssh"` 1;
    - c001's `_host_last_probe_timestamp_seconds` is `floor(c001.sup.last / 1000)`.
  - **A scrape never moves the world.** `a = createWorld(NOW)`, `b = createWorld(NOW)`, and `pick = mulberry32(7)`, the test's own draws. 1000 times:
    - with `pick() < 0.3`, both worlds tick one second, `tick(w, w.now + 1000, STEPS)`;
    - then one of the five views is asked of `a`, at a host or a BMC picked by `pick`.

    Then the next five `a.rand()` equal the next five `b.rand()`, and `slurmHosts(a)` equals `slurmHosts(b)`. The explicit timeout is 30 000.
- [ ] **Step 2: Run.** `./devctl run pnpm vitest run src/sim/serialize/exporters.test.ts`. Expected: FAIL on the new cases.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the file, then `flock "$BUILD_LOCK" make check`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(sim): serve slurm_exporter and Supervision exporter views of the world`

### Task 4: The autoplay interval, and the store the scenarios use

**Files:**
- Modify: `src/sim/director.ts`, `src/sim/scenarios.ts`, `src/sim/director.test.ts`

**Interfaces:**
- `export const AUTOPLAY_MS = 7000`, and `createDirector(env: DirectorEnv, autoplayMs = AUTOPLAY_MS): Director`. `DirectorEnv` is exported.
- `export type ScenarioStore = Pick<StoreActions, 'claim' | 'addLogbookEntry' | 'plan'>`, the store writes the scenarios make. `DirectorEnv.store` and `ScenarioContext.store` take it. `index.ts` still passes its whole store (my call: the lab then implements three writes, not eleven).

- [ ] **Step 1: Write the failing tests.** In `director.test.ts`, on `createWorld(NOW)`, the clock moved by `advance(w, t)`, and a `run` that returns an id:
  - `createDirector(env, 45_000)` on the rack scenario with `autoplay(true)`: step 1 runs at once. At `NOW + 44_999`, `step` is 0; at `NOW + 45_000`, 1;
  - with no argument, the second step comes at `NOW + 7000`, as today.
- [ ] **Step 2: Run.** `./devctl run pnpm vitest run src/sim/director.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the file and `src/sim/scenarios.test.ts`, then `flock "$BUILD_LOCK" make check`. Expected: PASS.
- [ ] **Step 5: Commit.** `refactor(sim): take the Director's autoplay interval as an argument`

### Task 5: The site reads its world through a reference a reset renews

**Files:**
- Create: `lab/site/world.ts`, `lab/site/world.test.ts`
- Modify: `lab/site/http/pack.ts`, `lab/site/http/slurmrestd.ts`, `lab/site/http/testing.ts`, `lab/site/clock.ts`, `lab/site/journal.ts`, `lab/site/site.ts`, `lab/site/main.ts`, and the tests of each

**Interfaces:**
- `type WorldRef = { get(): World; renew(now: number): World }`, and `createWorldRef(first: World): WorldRef`. `renew` builds `createWorld(now)` with the default seed, keeps it and gives it.
- The world becomes a getter, `world: () => World`, in:
  - `PackDeps`;
  - the deps of `createSlurmrestdHandler` and `startSite`;
  - `startClock(world, onChange, log)` and `createJournalPrinter(world, out)`.

  Each request reads `world()` once, as it starts.
- **The clock** keeps the world it ticks. When `world()` gives another one, it starts over from it: `lastTick` becomes its `now`, and the pump is armed on its timers.
- **The printer** keeps the world it prints. When `world()` gives another one, it passes over that world's lines without printing them, as it does at creation.

- [ ] **Step 1: Write the failing tests,** with fake timers at `NOW` (Review Focus 3):
  - **`world.test.ts`:** `renew(NOW + 5000)` gives a world whose `now` is `NOW + 5000`, and `get()` gives it;
  - **`clock.test.ts`:** the clock runs on `ref.get`. At `NOW + 5000`, `ref.renew(NOW + 5000)`. One second later, the new world's `now` is `NOW + 6000`, and the old one's has not moved since the renew;
  - **`journal.test.ts`:** after a renew, the printer prints nothing of the new world's existing lines. It then prints a new `audit` line of the new world, and none of the old one;
  - **`supervision.test.ts`:** c001 in maintenance in the first world. After a renew, `GET api/hosts/c001` answers `maintenance` false, from the new world;
  - **`slurmrestd.test.ts`:** after a renew, the jobs equal `slurmrestdJobs` of the new world;
  - **`site.test.ts`:** `startSite` takes `world: () => w`, and the existing cases pass on it.
- [ ] **Step 2: Run.** `./devctl run pnpm vitest run lab/site`. Expected: FAIL.
- [ ] **Step 3: Implement.** `main.ts` builds `createWorldRef(createWorld(Date.now()))` and passes `ref.get`.
- [ ] **Step 4: Run** the directory, then `flock "$BUILD_LOCK" make check`. Expected: PASS.
- [ ] **Step 5: Commit.** `refactor(lab): read the site's world through a reference that a reset renews`

### Task 6: The exporters on the site

**Files:**
- Create: `lab/site/http/exporters.ts`, `lab/site/http/exporters.test.ts`
- Modify: `lab/site/site.ts`, `lab/site/site.test.ts`, `lab/site/main.ts`, `lab/site/Dockerfile`

**Interfaces:**
- `type ExporterKind = 'node' | 'dcgm' | 'ipmi' | 'slurm' | 'supervision'`.
- `createExporterHandler(kind: ExporterKind, deps: { world(): World; log(line: string): void }): RequestListener`.
- `SitePorts` gains `node`, `dcgm`, `ipmi`, `slurmExporter` and `supervisionExporter`. `SITE_PORTS` gives them 9100, 9400, 9290, 9341 and 9810. `startSite` opens one listener per kind, after slurmrestd's.
- The Dockerfile's `EXPOSE` gains the five ports. The start line names them: `exporters on 9100, 9400, 9290, 9341 and 9810`.

**The handler,** guarded as the packs are: a throw is a 500 and one log line.
- A method other than `GET`: 405 with `Allow: GET`.
- **node and dcgm.**
  - The path is `/metrics`, and the host is the `Host` header without its `:<port>`, in lower case.
  - A host the inventory does not have, or one with no GPU for dcgm: 404 `unknown host <name>\n`.
  - A view that gives null: `req.socket.destroy()`, with nothing written. Prometheus gets no response, and `up` is 0.
  - Otherwise: 200, `Content-Type: TEXT_FORMAT`.
- **ipmi.** The path is `/ipmi`.
  - `module` is not a hardware group of the inventory: 400 `unknown module "<module>"\n` (my call: a wrong render shows as a down target, not as a scrape that works).
  - No `target`: 400 `target is needed\n`.
  - Otherwise `ipmiMetrics(w, target)`.
- **slurm and supervision.** The path is `/metrics`.
- Any other path: 404 `Not found\n`.

- [ ] **Step 1: Write the failing tests,** each kind on `127.0.0.1:0` over `createWorld(NOW)`, requests sent with `node:http`'s `request` and an explicit `Host`:
  - `c001:9100` gets 200, the content type `text/plain; version=0.0.4; charset=utf-8`, and the body of `nodeExporterMetrics(w, 'c001')`;
  - **`c212:9100`:** the request errors with no response (`ECONNRESET` or `socket hang up`) within 1 s, and a raw `net` socket sending the same request reads 0 bytes before its end;
  - **a dead host on a kept-alive connection.** On one `Agent({ keepAlive: true, maxSockets: 1 })`: c001 answers; `power(w, ['c001'], 'off', 'jdoe')` and its batch run; c001's next request errors; then c002 on the same agent gets 200;
  - `nope:9100` gets 404, c001 on the dcgm port 404, `g042:9400` 200;
  - `/ipmi?module=hw_supermicro_as2125&target=c330-bmc` gets four `ipmi_up` at 0. `module=nope` gets 400, and no `target` 400;
  - the Slurm and Supervision `/metrics` get 200;
  - `POST /metrics` gets 405 with `Allow: GET`;
  - a handler whose `world()` throws answers 500 and logs one line, and the next request gets the same 500: the process is still up;
  - **`site.test.ts`:** `startSite` on all ports 0 opens nine listeners, and `siteAnswers` is true on them.
- [ ] **Step 2: Run.** `./devctl run pnpm vitest run lab/site`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the directory, then `flock "$BUILD_LOCK" make check`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(lab): serve the exporters on the site, one listener per kind, hosts told apart by Host`

### Task 7: The prod rules, copied with their source

**Files:**
- Create: `lab/config/rules/prod/up.yml`, `cpu.yml`, `memory.yml`, `hwmon.yml`, `ipmi_exporter.yml`, `slurm.yml`, `prometheus-alert.yml`, `lab/config/rules/prod/SOURCE.md`, `lab/render/prod-rules.test.ts`
- Modify: `.prettierignore` (`lab/config/rules/prod/`: `make format` would rewrite them), `vite.config.ts` (the `lab` project includes `lab/render/**/*.test.ts`)

**Interfaces:**
- Produces the seven files the render copies (Task 9), and `SOURCE.md` with one table row per file: `` | `<file>` | `<commit>` | `<git blob id at that commit>` | <why the lab loads it> | ``.

**When it starts.** Once the pull request that fixes `slurm.yml` in `SckyzO/alerts_prometheus` is merged (maintainer, answer 11). The fix brings `slurm.yml`'s `cluster:slurm_job_failure_rate:ratio15m` in line with `monitoring/prometheus/rules.yml` of the maintainer's slurm_exporter: `rate(slurm_scheduler_jobs_failed[15m]) / (rate(slurm_scheduler_jobs_submitted[15m]) > 0)`. At `00f2c49` it reads `slurm_scheduler_jobs_failed_total` and `_submitted_total`, which slurm_exporter dropped in v1.8.2. `FIX` below is the commit that merges it, which the maintainer gives.

**The files, and why each one** (spec section 7: the domains whose metrics the lab serves). Six come from `00f2c49`, and `slurm.yml` from `FIX` (maintainer):

| File | Blob at `00f2c49` | Why |
|---|---|---|
| `up.yml` | `6510d5f47ed0ed94327048b80fba780b181951f4` | `HostInstanceDown` (`up == 0`, 5 min) and `HostSystemReboot` (`node_boot_time_seconds`): the hosts the lab kills and reboots |
| `cpu.yml` | `21725dbc4ab551f67151d9711b3c0296ff1d3e06` | The CPU recording rules and alerts, fed by the per-CPU series of the login and service hosts |
| `memory.yml` | `278d57c361933b5b26c22bf60980c564caa4baee` | `HostOutOfMemory` on full nodes |
| `hwmon.yml` | `4807b326185379ecd55d9f5bc1a04869dfd1e63e` | `HostPhysicalComponentTooHot` on `node_hwmon_temp_celsius`, which the GPU scenario's heat moves |
| `ipmi_exporter.yml` | `eb719c0fec1d0a8210fc4867dea1c8a445c3dfa1` | `IpmiExporterDown` (once per collector) and `IpmiChassisPowerOff` |
| `slurm.yml` | Not taken from `00f2c49` (`96f63f1983394d6bab3fdb1e08a7babab84f1bbc` there). Its blob at `FIX` goes in `SOURCE.md`, filled in by the builder | `SlurmNodeCritical`, `SlurmNodeWarning`, `SlurmPartitionNodesDown` |
| `prometheus-alert.yml` | `b3639cc3eff932d3b44ab58635347d1b5880ab9f` | The pipeline's own health, the dead man switch, and the `prometheus_master` and `alertmanager` jobs it expects |

- [ ] **Step 1: Take the source, outside the worktree.** `gh repo clone SckyzO/alerts_prometheus "$ALERTS"`, with `ALERTS` a scratch directory outside the worktree, and its whole history. Then lay out the seven files in `$PICK`, another scratch directory:
  - `git -C "$ALERTS" show 00f2c4925b4a8130259267f1e3a8960f3fc2c300:alerts/<file> > "$PICK/<file>"` for the six;
  - `git -C "$ALERTS" show "$FIX:alerts/slurm.yml" > "$PICK/slurm.yml"`.

  `git -C "$ALERTS" merge-base --is-ancestor 00f2c49 "$FIX"` exits 0, and `git -C "$ALERTS" diff --stat 00f2c49 "$FIX"` names what else the fix changed. If `FIX` is missing or the pull request is not merged, stop and ask the maintainer.
- [ ] **Step 2: Review each file before copying.** Read the seven files in `$PICK` in full, `slurm.yml` again since the fix changed it, then run these checks. Each must find nothing:
  - the names of the source's client directories, which stay out of this repository: `for name in $(git -C "$ALERTS" ls-tree --name-only "$FIX" client/ | xargs -n1 basename); do grep -il -- "$name" "$PICK"/*.yml; done`;
  - `git hash-object "$PICK/<file>"` for each of the six equals the table above;
  - `grep -nE 'slurm_scheduler_jobs_[a-z]+_total' "$PICK/slurm.yml"`: the fix leaves none;
  - the patterns of step 3's test, run with `grep -nE` on the seven files: only the two example hosts match.

  On 2026-12-18 the review of `00f2c49` found no client name, address or e-mail. Every file has commented `runbook_url` and `dashboard_url` lines on `wiki.company.local` and `grafana.company.local`, example values that point nowhere. They are copied as they are, and the test allows those two hosts only (maintainer, answer 10).
- [ ] **Step 3: Write the failing test** `lab/render/prod-rules.test.ts`:
  - the directory holds exactly the seven files and `SOURCE.md`;
  - each file's git blob id, `sha1('blob ' + byteLength + '\0' + bytes)`, equals its row in `SOURCE.md`;
  - `SOURCE.md` names `SckyzO/alerts_prometheus`. Its commit column is `00f2c4925b4a8130259267f1e3a8960f3fc2c300` for the six, and another full commit id for `slurm.yml`;
  - `slurm.yml` holds `slurm_scheduler_jobs_failed[` and `slurm_scheduler_jobs_submitted[`, and no `slurm_scheduler_jobs_<name>_total`: a copy taken again from `00f2c49` fails here;
  - no line of the seven files holds:
    - an IPv4 address, `\b(\d{1,3}\.){3}\d{1,3}\b`;
    - an e-mail address, `[\w.+-]+@[\w-]+(\.[\w-]+)+`;
    - a URL, `[a-z][a-z0-9+.-]*://([^/\s'"]+)`, whose host is not `wiki.company.local` or `grafana.company.local`;
    - a dotted name, `\b[a-z0-9-]+(\.[a-z0-9-]+)*\.(local|lan|internal|intra|corp|home|com|net|org|fr|eu|io)\b`, other than those two;
  - each file parses with `yaml` into a `groups` list, each group with a `name` and `rules`.
- [ ] **Step 4: Run.** `./devctl run pnpm vitest run lab/render/prod-rules.test.ts`. Expected: FAIL, nothing is copied yet.
- [ ] **Step 5: Copy** the seven files from `$PICK` with `cp`, and write `SOURCE.md`, in my voice:
  - where the files come from: the repository, and both commits with their dates (`00f2c49`, 2026-07-09, for six files; `FIX` for `slurm.yml`);
  - why `slurm.yml` comes from a later commit: its failure-rate rule read the names slurm_exporter dropped in v1.8.2;
  - that I authorize this use of my generic rules, and that nothing is fetched at run time;
  - the table, with its commit column;
  - the review of step 2, the two example hosts included;
  - how to update them: copy again from a newer commit, in a pull request of its own, then change the table and run `make check`.
- [ ] **Step 6: Run** the test, then `flock "$BUILD_LOCK" make check`. Expected: PASS, and `git diff --no-index "$PICK/up.yml" lab/config/rules/prod/up.yml`, and the same for the six others, shows nothing.
- [ ] **Step 7: Commit.** `chore(lab): copy the generic prod rules from my alerts repository, with their source`

### Task 8: The reference inventory and the Prometheus render

**Files:**
- Create:
  - `lab/reference/inventory/group_vars/all/prometheus.yml`, `prometheus_alerts.yml`;
  - `lab/render/reference.ts`, `lab/render/reference.test.ts`;
  - `lab/render/prometheus.ts`, `lab/render/prometheus.test.ts`.

**Interfaces:**
- `class RenderError extends Error`: the message names the file or the variable.
- `UNSAFE`, a `yaml` scalar tag `{ tag: '!unsafe', resolve: (text) => text }`: Ansible's `!unsafe` reads as the string it holds.
- `type Reference = { prometheus: PrometheusVars; alerts: { additional: string[]; custom: string }; alertmanager: Record<string, unknown> }`. Task 9 adds the `alertmanager` file; until then the field holds `{}`.
- `readReference(dir: string): Reference` parses each file with `{ version: '1.1', customTags: [UNSAFE] }`, as Ansible reads YAML 1.1. A missing variable or a wrong type is a `RenderError`.
- `type Inventory = { groups: readonly Group[]; hosts: readonly InventoryHost[] }`, the simulator's `GROUPS` and `INVENTORY`.
- `type TargetGroup = { targets: string[]; labels: Record<string, string> }`.
- `renderPrometheus(ref: Reference, inv: Inventory): { config: Record<string, unknown>; targets: Map<string, TargetGroup[]> }`, keyed by job name.

**The reference,** `prometheus.yml`, each variable with a comment saying whether it exists in the role, is planned or is proposed (section 9):

```yaml
prometheus_server_configuration_global: { scrape_interval: 15s, evaluation_interval: 15s }
prometheus_server_prometheus_host: prometheus
prometheus_server_alertmanager_host: alertmanager
prometheus_server_ipmi_exporter_host: mg1
prometheus_server_scrape_mode: file_sd                 # planned
prometheus_server_scrape_alertmanager: true            # planned
prometheus_additional_labels: { cluster: atlas }       # planned
prometheus_target_inventory_labels: [host, fn, rack]   # proposed
prometheus_exporters_to_scrape:
  - { name: slurm_exporter, address: mg1, port: 9341, scrape_interval: 30s }
  - { name: bluebanquise_supervision, address: mg1, port: 9810 }
prometheus_exporters_groups_to_scrape:
  fn_compute: [{ name: node_exporter, port: 9100 }]
  fn_gpu: [{ name: node_exporter, port: 9100 }, { name: dcgm_exporter, port: 9400 }]
  fn_management: [{ name: node_exporter, port: 9100 }]
  fn_login: [{ name: node_exporter, port: 9100 }]
  fn_storage: [{ name: node_exporter, port: 9100 }]
  fn_service: [{ name: node_exporter, port: 9100 }]
prometheus_ipmi_scrape_hardware_groups:
  - { name: hw_supermicro_as2125 }
  - { name: hw_dell_xe8640 }
  - { name: hw_dell_r660 }
  - { name: hw_dell_r760xd2 }
```

- `cluster` is `atlas`, BBUI's default cluster name (my call).
- `prometheus_ipmi_collectors` is left out until something reads it: the site serves the four collectors of section 4, and L5's table lists the variable as planned (my call: no variable without a reader).

`prometheus_alerts.yml` holds:
- `prometheus_server_additional_alerts: [up, cpu, memory, hwmon, ipmi_exporter, slurm, prometheus-alert]`;
- `prometheus_server_custom_alerts: !unsafe |`, the `bluebanquise` group of section 5 written as a rule file: `BlueBanquiseHostError` and `instance:node_memory_used:percent`. `!unsafe` keeps Ansible from reading `{{ $labels.host }}` as Jinja, as the role's README writes it.

**The render, as the role's template orders and names the jobs:**
- **The jobs, in order:**
  1. `prometheus_master` (`scrape_interval: 30s`, as the role) on `prometheus:9090`;
  2. `alertmanager` on `alertmanager:9093`;
  3. `prometheus_exporters_to_scrape`, in order;
  4. each group of `prometheus_exporters_groups_to_scrape` with each of its exporters, as `<group>_<name>`;
  5. `ipmi_<hardware group>`.
- **Every job** has `file_sd_configs: [{ files: ['/etc/prometheus/targets/<job>/*.yml'] }]`. A job sets `scrape_interval` only when its variable gives one, and no job sets `honor_labels`.
- **The IPMI jobs** have:
  - `params: { module: [<hardware group>] }`, `metrics_path: /ipmi` and `scheme: http`;
  - the role's three relabel rules: `__address__` to `__param_target`, `__param_target` to `instance`, and `__address__` replaced by `mg1:9290`.
- **The rest of `prometheus.yml`:**
  - `global` is `prometheus_server_configuration_global`;
  - `alerting.alertmanagers` is `[{ static_configs: [{ targets: ['alertmanager:9093'] }] }]`;
  - `rule_files` lists `/etc/prometheus/rules/prod/<name>.yml` for each name of `prometheus_server_additional_alerts`, then `/etc/prometheus/rules/bluebanquise.yml` and `/etc/prometheus/rules/demo.yml` (my call: an explicit list, so a stray file loads nothing).
- **The targets:**
  - one target group per host, with the labels of `prometheus_target_inventory_labels` (`host` the name, `fn` the function group, `rack`), then `prometheus_additional_labels`;
  - an IPMI target is `bmcName(host)`, with its host's labels;
  - the jobs of `prometheus_exporters_to_scrape`, `prometheus_master` and `alertmanager` get `prometheus_additional_labels` only: they speak about other hosts.
- **Refused,** each with a `RenderError` naming the variable:
  - a group or a hardware group that the inventory does not have;
  - a `prometheus_server_scrape_mode` other than `file_sd`;
  - an inventory label other than `host`, `fn` and `rack`.

- [ ] **Step 1: Write the failing tests.**
  - **`reference.test.ts`:**
    - the real reference reads, and `alerts.custom` is a string that starts with `groups:` and holds `{{ $labels.host }}`;
    - a file with `prometheus_server_configuration_global: 3` gives a `RenderError` naming that variable.
  - **`prometheus.test.ts`,** on the real reference and the simulator's inventory:
    - **the jobs:** exactly the 15 in order: `prometheus_master`, `alertmanager`, `slurm_exporter`, `bluebanquise_supervision`, `fn_compute_node_exporter`, `fn_gpu_node_exporter`, `fn_gpu_dcgm_exporter`, `fn_management_node_exporter`, `fn_login_node_exporter`, `fn_storage_node_exporter`, `fn_service_node_exporter`, `ipmi_hw_supermicro_as2125`, `ipmi_hw_dell_xe8640`, `ipmi_hw_dell_r660`, `ipmi_hw_dell_r760xd2`;
    - **the counts:** 488 targets over the `*_node_exporter` jobs, 64 in `fn_gpu_dcgm_exporter`, 488 over the `ipmi_*` jobs;
    - **the labels:**
      - c001: `{ targets: ['c001:9100'], labels: { host: 'c001', fn: 'fn_compute', rack: 'r01', cluster: 'atlas' } }`;
      - g042 in dcgm: `g042:9400`, `rack` `g03`;
      - `ipmi_hw_supermicro_as2125` holds `c129-bmc` with `{ host: 'c129', fn: 'fn_compute', rack: 'r05', cluster: 'atlas' }`;
      - `slurm_exporter` holds `{ targets: ['mg1:9341'], labels: { cluster: 'atlas' } }` with `scrape_interval: 30s`, and `prometheus_master` and `alertmanager` hold `prometheus:9090` and `alertmanager:9093`;
    - **the IPMI parameters:** `ipmi_hw_dell_r660` has `params: { module: ['hw_dell_r660'] }`, `metrics_path: '/ipmi'`, and the three relabel rules, the last with `replacement: 'mg1:9290'`;
    - **the rest:** `rule_files` ends with `bluebanquise.yml` and `demo.yml`, and no job has `honor_labels`;
    - **refusals:** `fn_nope` in the groups gives a `RenderError` naming `prometheus_exporters_groups_to_scrape`, and `prometheus_server_scrape_mode: static` one naming it.
- [ ] **Step 2: Run.** `./devctl run pnpm vitest run lab/render`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the directory, then `flock "$BUILD_LOCK" make check`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(lab): render the Prometheus targets and configuration from the reference inventory`

### Task 9: The rules, Alertmanager's configuration and the site's host names

**Files:**
- Create:
  - `lab/reference/inventory/group_vars/all/alertmanager.yml`;
  - `lab/config/demo.yml`;
  - `lab/render/alertmanager.ts`, `lab/render/alertmanager.test.ts`;
  - `lab/render/render.ts`, `lab/render/render.test.ts`.
- Modify: `lab/render/reference.ts`

**Interfaces:**
- `LAB_WEBHOOK = 'http://site:8081/lab/api/alertmanager'`; `LAB_RECEIVER = { name: 'lab-webhook', webhook_configs: [{ url: LAB_WEBHOOK, send_resolved: true }] }`; `LAB_ROUTE = { receiver: 'lab-webhook', group_wait: '45s', group_interval: '1m' }`; `LAB_INHIBIT`, the demo rule below. These are the render's constants, not a file (my call: three values and one rule).
- `renderAlertmanager(raw: Record<string, unknown>): Record<string, unknown>`. The reference with:
  - `receivers` replaced by `[LAB_RECEIVER]`;
  - `route` merged with `LAB_ROUTE`;
  - `LAB_INHIBIT` added after the reference's inhibitions.

  The input is not changed.
- `type RenderInput = { reference: Reference; inventory: Inventory; prodRules: ReadonlyMap<string, string>; demoRules: string }`, with `prodRules` keyed by file name.
- `render(input: RenderInput): Map<string, string>`, keyed by path under the render directory:
  - `compose.yml`;
  - `prometheus/prometheus.yml` and `prometheus/targets/<job>/bb_targets.yml`;
  - `prometheus/rules/prod/<name>.yml`, `prometheus/rules/bluebanquise.yml` and `prometheus/rules/demo.yml`;
  - `alertmanager/alertmanager.yml`.
- **The header.** Every file the render writes starts with `# Rendered by make lab-render from lab/reference/ and the simulator's inventory: do not edit.` The copied prod rules and `demo.yml` are written byte for byte.
- **`compose.yml`** gives the site its names and the prod rules its health checks:

```yaml
services:
  site:
    networks:
      default:
        aliases: [c001, c002, …, mg1, mg2, …]   # the 488 inventory names, in inventory order
    environment:
      LAB_PROD_RULES: up.yml,cpu.yml,memory.yml,hwmon.yml,ipmi_exporter.yml,slurm.yml,prometheus-alert.yml
```

  Compose appends sequences when it merges files, so the base file keeps no alias of its own: one list, from the inventory (my call; Task 13 removes L1's `mg1`).
- **Refused,** each with a `RenderError`: a name of `prometheus_server_additional_alerts` with no file in `prodRules`, and a file of `prodRules` that no name lists.

**The reference,** `alertmanager.yml`: the role's default `prometheus_server_alertmanager_raw_configuration`, with only `route.group_by` and `inhibit_rules` changed (my call: a site can diff it against the role's default):
- `global` (`smtp_smarthost: 'localhost:25'`, `smtp_from: 'alertmanager@your_domain'`, `smtp_require_tls: false`), and the receiver `sys-admin-team` with its e-mail, as the role ships them;
- `route`: `group_by: [alertname, cluster, rack]`, `group_wait: 1m`, `group_interval: 10m`, `repeat_interval: 3h`, `receiver: sys-admin-team`;
- `inhibit_rules`: the two of section 7:
  - the role's default rule, rewritten in `*_matchers`, with `host` added: `source_matchers: ['severity="critical"']`, `target_matchers: ['severity="warning"']`, `equal: [alertname, cluster, service, host]`. A critical alert then mutes the same alert's warning on its own host only (maintainer). L5 proposes this to the collection. A comment above the rule says what it changes from the role's default and why;
  - then `HostInstanceDown` with `job=~".+_node_exporter"` and `host=~".+"`, inhibiting `BlueBanquiseHostError|IpmiExporterDown` with `equal: [host]`.
- **What `host` does not reach.** An alert with no `host` label compares an empty value, so the fix leaves those as before. In the copied rules, `cpu.yml` aggregates its recording rules `by (instance, job, cluster)`: `HostHighCpuLoad`, `HostCpuHighIowait` and `HostSystemSaturation` carry `instance` but no `host`. A critical one still mutes their warning on every host. The lab keeps the rule as decided. The report brings this to the maintainer for L5, since `instance` in `equal`, or `host` kept by those recording rules, would cover them.

**The lab's inhibition,** `LAB_INHIBIT`: `source_matchers: ['alertname="DemoHostDown"', 'host=~".+"']`, `target_matchers: ['alertname=~"BlueBanquiseHostError|IpmiExporterDown|DemoBMCDown"']`, `equal: [host]`.

**`lab/config/demo.yml`,** group `demo`, each alert with `labels: { severity, demo: 'true' }` and a `summary` like its browser counterpart:

| Alert | `expr` | `for` | `severity` | `summary` |
|---|---|---|---|---|
| `DemoGPUThermalThrottling` | `DCGM_FI_DEV_GPU_TEMP_CELSIUS > 85` | 20s | warning | `GPU {{ $labels.gpu }} of {{ $labels.host }} throttles at {{ printf "%.0f" $value }} °C` |
| `DemoGPUXidError` | `DCGM_FI_DEV_XID_ERROR != 0` | 10s | critical | `Xid {{ $value }} on {{ $labels.host }} GPU {{ $labels.gpu }}` |
| `DemoHostDown` | `up{job=~".+_node_exporter"} == 0` | 15s | critical | `{{ $labels.host }} is not answering (node_exporter down)` |
| `DemoBMCDown` | `ipmi_up{collector="bmc"} == 0` | 15s | warning | `BMC of {{ $labels.host }} does not answer` |

- [ ] **Step 1: Write the failing tests.**
  - **`alertmanager.test.ts`,** on the real reference:
    - `route.receiver` is `lab-webhook`, `group_by` `[alertname, cluster, rack]`, `group_wait` `45s`, `group_interval` `1m`, and `repeat_interval` `3h`, the reference's;
    - `receivers` is `[LAB_RECEIVER]`;
    - `inhibit_rules` is the reference's two, then `LAB_INHIBIT`. The first one's `equal` is exactly `[alertname, cluster, service, host]`;
    - the reference object is unchanged afterward (a deep copy taken before, compared).
  - **`render.test.ts`:**
    - **the names:** `compose.yml`'s aliases are the 488 inventory names, unique, `mg1` among them, and `LAB_PROD_RULES` is the list above;
    - **the rules:** the seven prod files are written equal to their input, with no header. `rules/bluebanquise.yml` parses into the group `bluebanquise`: `BlueBanquiseHostError` (its `expr`, `for: 1m`, `severity: critical`) and the record `instance:node_memory_used:percent`. `rules/demo.yml` has the table's four alerts;
    - **refusals:** without `slurm.yml` in `prodRules`, a `RenderError` names `slurm`. With an extra `ntp.yml`, one names `ntp.yml`;
    - **the header:** every file but the prod rules and `demo.yml` starts with the header line, and every file parses;
    - **the render and the site agree.** Every target of the node, dcgm and IPMI jobs, and of `slurm_exporter` and `bluebanquise_supervision`, gets 200 from Task 6's handlers on a fresh world. The handlers listen on `127.0.0.1:0`, and the request carries the target's `Host`, or the job's `/ipmi?module=…&target=…`. The one exception is c212's node target: the baseline has it off. The explicit timeout is 20 000.
- [ ] **Step 2: Run.** `./devctl run pnpm vitest run lab/render`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the directory, then `flock "$BUILD_LOCK" make check`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(lab): render the rules, Alertmanager's configuration and the site's host names`

### Task 10: `make lab-render`

**Files:**
- Create: `lab/render/write.ts`, `lab/render/write.test.ts`, `lab/render/main.ts`
- Modify: `Makefile`, `.gitignore` (`lab/.render/`), `.dockerignore` (`lab/.render`)

**Interfaces:**
- `writeRender(dir: string, files: ReadonlyMap<string, string>): { written: number; removed: number }`:
  - it writes each file, creating its directories;
  - it removes the files under `dir` that `files` does not hold;
  - it never removes a directory. A bind mount follows a directory's inode, so a render under a running lab must not replace them (my call).
- `lab/render/main.ts` runs from the repository's root:
  - it reads `lab/reference/inventory/group_vars/all`, `lab/config/rules/prod/*.yml`, `lab/config/demo.yml` and the simulator's inventory;
  - it writes `lab/.render`, and prints `render: <n> files in lab/.render/ (<m> removed)`;
  - a `RenderError` prints `render: <message>` and exits 1.
- **The Makefile.** `lab-render: ## Render lab/reference/ and the simulator's inventory into lab/.render/ (dev image)` runs `$(DOCKER_RUN) $(DEV_IMAGE) sh -c 'pnpm exec vite build --config vite.lab.config.ts --ssr lab/render/main.ts --outDir dist-lab/render && node dist-lab/render/main.js'`. The CLI's `build` options override the config file's (Vite 8.4's `cli.js` passes them as the inline config's `build`), so the site's image keeps only the site (my call: one build config, the render built beside the site's bundle).

- [ ] **Step 1: Write the failing tests** in `write.test.ts`, in a `mkdtempSync` directory:
  - a first write of `a/b.yml` and `c.yml` creates both;
  - a second write of `c.yml` alone removes `a/b.yml`, keeps the directory `a`, and rewrites `c.yml`;
  - `statSync(dir).ino` and `statSync(join(dir, 'a')).ino` are the same before and after;
  - the counts are `{ written: 1, removed: 1 }`.
- [ ] **Step 2: Run.** `./devctl run pnpm vitest run lab/render/write.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement,** then the target.
- [ ] **Step 4: Run** `flock "$BUILD_LOCK" make check`, then `make lab-render`. Expected:
  - PASS, then `render: 27 files in lab/.render/ (0 removed)`: `compose.yml`, `prometheus.yml`, 15 target files, 9 rule files and `alertmanager.yml`;
  - a second `make lab-render` writes the same 27 and removes none;
  - `git status --short` shows nothing under `lab/.render/` or `dist-lab/`.
- [ ] **Step 5: Commit.** `feat(make): make lab-render writes the lab's configuration into lab/.render/`

### Task 11: The lab's health

**Files:**
- Create: `lab/site/health.ts`, `lab/site/health.test.ts`

**Interfaces:**
- `type HealthPart = { name: 'site' | 'prometheus' | 'targets' | 'rules' | 'alertmanager'; ok: boolean; detail: string }`.
- `type HealthReport = { ok: boolean; parts: HealthPart[] }`, `ok` when every part is.
- `checkHealth(deps: { world(): World; now(): number; prometheus: string; alertmanager: string; prodRules: readonly string[]; timeoutMs?: number }): Promise<HealthReport>`. The calls run at once, each with `AbortSignal.timeout(timeoutMs)`, 2000 by default.
- `waitHealthy(url: string, deadlineMs: number, deps: { now(): number; sleep(ms: number): Promise<void>; fetch: typeof fetch }): Promise<HealthReport | null>`. It asks `url` once a second until it answers 200 or the deadline passes. It gives the last report, or null when none was read.

**The parts,** as the corrected spec says (section 10):

| Part | OK when | `detail` |
|---|---|---|
| `site` | `now() − world().now` is below 2000 | `lag <n> ms` |
| `prometheus` | `GET /-/ready` answers 200 | The status, or the error |
| `targets` | `GET /api/v1/targets?state=active`: no target's `health` is `unknown`, so each was scraped once | `<n> targets`, or `<k> targets not scraped yet` |
| `rules` | `GET /api/v1/rules`: no rule's `health` is `err` or `unknown`, and each file of `prodRules` has a group whose `file` ends with `/rules/prod/<file>` | The first failing rule with its `lastError`, `<k> rules not evaluated yet`, or the missing file |
| `alertmanager` | `GET /-/ready` answers 200 | As `prometheus` |

A call that times out gives `timed out after 2000 ms`. L3 adds Loki and Alloy, and BBUI's live mode adds its `/readyz`.

- [ ] **Step 1: Write the failing tests,** against stand-in servers on `127.0.0.1:0` that answer canned JSON:
  - **all good:** `ok`, five parts ok, and `site`'s detail is `lag 300 ms` with `now()` 300 ms after the world's;
  - **failures:**
    - with a lag of 2500 ms, `site` fails;
    - one target with `health: 'unknown'`: `targets` fails with `1 target not scraped yet`;
    - a rule with `health: 'err'` and `lastError: 'many-to-many matching'`: `rules` fails and names it, and a rule `unknown` fails it too;
    - with `prodRules` `['ntp.yml']`, `rules` fails and names `ntp.yml`;
    - Alertmanager's `/-/ready` at 503: `alertmanager` fails;
  - **Review Focus 5.** Prometheus is a `net` server that accepts and never answers. `checkHealth` with `timeoutMs: 500` resolves within 1500 ms, `prometheus`, `targets` and `rules` fail with `timed out after 500 ms`, and `site` and `alertmanager` are ok;
  - **`waitHealthy`,** with a `now` and a `sleep` that move a fake clock:
    - a stand-in that answers 503, 503, then 200 gives an ok report after three calls;
    - one that always answers 503 gives its last report at the deadline (3000 ms), with no call after it.
- [ ] **Step 2: Run.** `./devctl run pnpm vitest run lab/site/health.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the file, then `flock "$BUILD_LOCK" make check`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(lab): the lab's health: the site's clock, Prometheus, its targets and rules, Alertmanager`

### Task 12: The lab's Director and the control API

**Files:**
- Create:
  - `lab/site/director.ts`, `lab/site/director.test.ts`;
  - `lab/site/notifications.ts`;
  - `lab/site/http/control.ts`, `lab/site/http/control.test.ts`.
- Modify:
  - `server/auth/check.ts`: `isJson` is exported, unchanged;
  - `lab/site/site.ts`: `SitePorts` gains `control`, 8081;
  - `lab/site/main.ts`, `lab/site/Dockerfile` (`EXPOSE 8081`).

**Interfaces:**
- `LAB_AUTOPLAY_MS = 45_000`.
- `labActions(world: () => World): Actions` calls the world functions, as the packs' API does (`ack`, `maintStart`, `maintStop`, `probe`, `drain`, `resume`, `power`), and gives the job id. `silence` and `expireSilence` throw `In the lab, silences go to Alertmanager`.
- `labStore(world: () => World): ScenarioStore` writes to the world's simulated store (`claimHosts`, `addLogbookEntry`, `createPlan`), which nobody reads in the lab.
- `createLabDirector(deps: { ref: WorldRef; now(): number; afterWrite(): void }): Director` is `createDirector(env, LAB_AUTOPLAY_MS)`, with:
  - `run(request) = request.send(labActions(ref.get))`;
  - `rebuild() = ref.renew(now())`;
  - `publish = afterWrite`;
  - an `identify` that does nothing: BBUI is not in the lab yet.
- `type Notifications = { add(body: unknown, at: number): void; list(): { received_at: number; notification: unknown }[] }`, and `createNotifications(max = 100)`, newest first.
- `type ControlDeps = { world(): World; director: Director; notifications: Notifications; health(): Promise<HealthReport>; now(): number; log(line: string): void; afterWrite(): void }`.
- `createControlHandler(deps: ControlDeps): RequestListener`, guarded as the packs are.
- **`main.ts`:**
  - `serve` reads `LAB_PROMETHEUS_URL`, `LAB_ALERTMANAGER_URL` and `LAB_PROD_RULES` (a comma list). A missing one is a `SiteError`: `<name> is not set`, exit 1;
  - it builds the Director, the notifications and `checkHealth` on them, and the start line adds `control on 8081`;
  - a new command, `wait-healthy <seconds>`, runs `waitHealthy('http://127.0.0.1:8081/lab/api/health', seconds × 1000, …)`. On 200 it exits 0. Otherwise it prints `site: not healthy after <s> s: <name> (<detail>), …` for each failing part, or `no answer`, and exits 1.

**The API,** under `/lab/api/`, with no login. A write that is not JSON (`isJson`) gets 415 `{"error":"Writes are JSON (Content-Type: application/json)"}`; a body over 8 MiB, 413; an unknown path, 404; a known path with another method, 405 with `Allow`. Every write calls `afterWrite()`. The answers:

| Call | Answer |
|---|---|
| `GET state` | `{ now, run_start, seed, tick_lag_ms, scenario, step, auto, error, operation_frozen }`: `now` and `run_start` in ms since 1970, `scenario` an id or null, `tick_lag_ms` is `now() − world().now` |
| `GET scenarios` | `[{ id, title, desc, steps: [{ label, view }] }]`, `view` the step's route under `/webui/bbui`, or null |
| `POST scenario` `{ id }` | 200 with the state. An unknown id gets 400 `Unknown scenario <id>: gpu, rack, plan` |
| `POST scenario/next` `{}` | 200 with the state. 409 `Select a scenario first` with none; 409 `<title> has no step left` past the last (my call); 409 with the Director's `error` when a pack refused the step |
| `POST scenario/autoplay` `{ on }`, `POST operation/freeze` `{ on }` | 200 with the state. 400 `on must be true or false` |
| `POST reset` `{}` | 200 with the state of the new world |
| `GET health` | 200 or 503, with the report |
| `GET expected` | `{ not_answering, bmc_mute, supervision_error }`, host names in inventory order: by `hostAnswers`, `power.state === 'bmc'` and `supervisionState` |
| `GET notifications` | `{ notifications }`, newest first, at most 100 |
| `POST alertmanager` | 200 `{}` and stored with `received_at` `now()`. 400 for a body that is not an object with an `alerts` array |

- [ ] **Step 1: Write the failing tests.**
  - **`director.test.ts`:**
    - `labActions(ref.get).probe(['c001'], 'jdoe')` starts a Supervision job whose `AUDIT` line is jdoe's, as the pack writes it;
    - `silence` throws the lab's message;
    - `labStore(ref.get).claim(['c001'], 'jdoe', false)` gives `['c001']`;
    - with fake timers and the site's clock, `createLabDirector` on autoplay runs the rack's second step 45 s after the first.
  - **`control.test.ts`,** on `127.0.0.1:0` with `createWorldRef(createWorld(NOW))`, the lab Director, and a `now()` the test moves:
    - **refusals:** a form `POST scenario/next` gets 415; `GET /lab/api/nope` 404; `GET /lab/api/reset` 405 with `Allow: POST`;
    - **next:**
      - before any `select`, `next` gets 409 `Select a scenario first`;
      - `select` gpu gives `scenario: 'gpu'`, `step: -1`, then `next` gives `step: 0`;
      - **the refused step.** After steps 1 to 5, `power(w, ['g042'], 'reset', 'mlefevre')` holds g042 in an Operation job. `next` gets 409 `{"error":"Already in a running job, wait for its end: g042"}`, `state.error` says the same, and `step` stays 4;
      - past the plan scenario's last step: 409 `Planned maintenance on c[065-068] has no step left`;
    - **the state:** `freeze` `{ on: true }` gives `operation_frozen: true` and `w.packs.operation.frozen`. `autoplay` `{ on: 'yes' }` gets 400;
    - **reset:** `ref.get()` is a new world, `scenario` is null, and `run_start` is `now()`;
    - **expected:** at the baseline, `{ not_answering: ['c212'], bmc_mute: ['c330'], supervision_error: ['c017', 'c145', 'c330', 'io07'] }`;
    - **the webhook:**
      - a body `{ version: '4', status: 'firing', alerts: [] }` gets 200, and `notifications` lists it first, with `received_at` `now()`;
      - after 150 posts, 100 are kept, newest first;
      - `{ alerts: 3 }` gets 400;
    - **Review Focus 2.** A 1 MiB body, 1000 `SlurmNodeCritical` alerts as a row of racks down would send, gets 200 and is stored whole;
    - **guarded:** a `health()` that throws gives a 500, and the next request is served.
- [ ] **Step 2: Run.** `./devctl run pnpm vitest run lab/site`. Expected: FAIL.
- [ ] **Step 3: Implement,** then wire `main.ts`.
- [ ] **Step 4: Run** the directory, then `flock "$BUILD_LOCK" make check`. Then `./devctl run pnpm exec vite build --config vite.lab.config.ts` and `./devctl run node dist-lab/main.js serve` with no `LAB_PROMETHEUS_URL`: it exits 1 with `site: LAB_PROMETHEUS_URL is not set`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(lab): the control API: scenarios, reset, freeze, the expected state and Alertmanager's webhook`

### Task 13: Prometheus and Alertmanager in the lab, and `make lab-check`

**Files:**
- Create: `lab/config/apache/lab.conf`
- Modify:
  - `lab/compose.yml`, `lab/compose.test.yml`, `lab/config/apache/httpd.conf`;
  - `lab/lab.sh`, `tests/make/lab.sh`, `Makefile`;
  - `README.md` (Development), `CLAUDE.md` (Commands, Layout).

**Interfaces:**
- **`lab.sh` holds the tools' images**, current and floor side by side: `LAB_PROMETHEUS_IMAGE`, `LAB_ALERTMANAGER_IMAGE`, `PROMETHEUS_FLOOR_IMAGE`, `ALERTMANAGER_FLOOR_IMAGE`, the digests of the Global Constraints. The first two are exported for compose (my call: one place to bump what the lab runs and what `lab-check` checks).
- **The compose clients:**
  - `up`, `run`, `exec` and `kill` add `-f lab/.render/compose.yml`;
  - `down` keeps the base files only, so that `lab-down` and `lab-clean` work with no render (my call).
- **`lab/lab.sh test`:**
  1. `up -d --wait --wait-timeout 60`;
  2. `exec -T site node /app/dist-lab/main.js wait-healthy 60`;
  3. `run --rm runner`;
  4. `down`, on every exit, as in L1. The exit code is the runner's, or that of the step that failed first.
- **`lab/lab.sh up`:** the L1 guards, then:
  1. `up -d --wait --wait-timeout 60`;
  2. `kill -s SIGHUP prometheus alertmanager`, which reloads a configuration rendered again (Review Focus 4);
  3. `exec -T site node /app/dist-lab/main.js wait-healthy 60`;
  4. the URLs, with `http://127.0.0.1:<port>/lab/api/health` added.
- **`lab/lab.sh check`** reads the render from `LAB_RENDER`, `lab/.render` by default. That setting lets `tests/make/lab.sh` check a render of its own.
  - Without `$LAB_RENDER/prometheus/prometheus.yml`: `lab-check: run make lab-render first`, exit 1.
  - Otherwise six checks, each announced as `lab-check: <tool> <version> <check>`:
    - `docker run --rm -v "$LAB_RENDER/prometheus:/etc/prometheus:ro" --entrypoint promtool <image> check config /etc/prometheus/prometheus.yml`;
    - `… check rules`, with every `.yml` under `rules/`, sorted, as container paths;
    - each with `LAB_PROMETHEUS_IMAGE`, then `PROMETHEUS_FLOOR_IMAGE`;
    - `amtool check-config /etc/alertmanager/alertmanager.yml`, mounted the same way, with both Alertmanager images.
  - Every check runs, and the exit code is 1 when one failed (my call: one run shows every failure).
- **The Makefile:**
  - `lab-test: lab-image lab-render` and `lab-up: lab-image lab-render`;
  - `lab-check: lab-render lab-image ## Check the rendered configuration with promtool and amtool, the pinned versions and the floors` runs `lab/lab.sh check`;
  - `lab-clean` runs `lab/lab.sh clean`, then `rm -rf lab/.render`.

**`lab/compose.yml`:**
- **`site`:**
  - `environment: { LAB_PROMETHEUS_URL: http://prometheus:9090, LAB_ALERTMANAGER_URL: http://alertmanager:9093 }`;
  - L1's `aliases: [mg1]` goes: the render gives the 488 names.
- **`prometheus`:**
  - `image: ${LAB_PROMETHEUS_IMAGE:?}`, `read_only: true`;
  - `./.render/prometheus:/etc/prometheus:ro`;
  - `command: [--config.file=/etc/prometheus/prometheus.yml, --storage.tsdb.path=/prometheus, --storage.tsdb.retention.time=2d]`;
  - `depends_on: site: condition: service_healthy`, so the first scrape finds the site;
  - a healthcheck `['CMD', 'wget', '-q', '-O', '/dev/null', 'http://127.0.0.1:9090/-/ready']` every 2 s. The image is busybox, with `wget`;
  - `mem_limit: 1024m`, provisional until Task 16 measures it.
- **`alertmanager`:**
  - `image: ${LAB_ALERTMANAGER_IMAGE:?}`, `read_only: true`;
  - `./.render/alertmanager:/etc/alertmanager:ro`;
  - `command: [--config.file=/etc/alertmanager/alertmanager.yml, --storage.path=/alertmanager, --cluster.listen-address=]`: one instance, no gossip;
  - the same healthcheck on 9093, and `mem_limit: 128m`, provisional.
- **Both** keep their image's anonymous volume for data until L4 names the volumes, and carry the worktree label.
- **Apache** includes `conf/lab/lab.conf`: `ProxyPass "/lab/" "http://site:8081/lab/"` and its `ProxyPassReverse`.

**`lab/compose.test.yml`:**
- `prometheus` gets `tmpfs: [/prometheus]`, and `alertmanager` `tmpfs: [/alertmanager]`;
- the runner gains `LAB_PROMETHEUS: http://prometheus:9090`, `LAB_ALERTMANAGER: http://alertmanager:9093` and `LAB_CONTROL: http://site:8081`.

- [ ] **Step 1: Write the failing cases** in `tests/make/lab.sh`.
  - The stand-in `docker` answers `exec` with `$FAKE_EXEC_STATUS` (0 by default) and `kill` with 0.
  - L1's expectations take the render file in `up` and `run`, and keep `down` on the base files.
  - **test:** the calls are exactly `up`, `exec -T site node /app/dist-lab/main.js wait-healthy 60`, `run --rm runner`, `down`. With `FAKE_EXEC_STATUS=1`, it exits 1, `run` is not called, and `down` is.
  - **up (Review Focus 4):** the calls are `up`, then `kill -s SIGHUP prometheus alertmanager`, then the `exec`, under `-p bbui-lab`. The output holds `http://127.0.0.1:18080/lab/api/health`.
  - **check:** `LAB_RENDER` is a temporary directory holding `prometheus/prometheus.yml`, `prometheus/rules/prod/up.yml` and `prometheus/rules/demo.yml`.
    - The six `run` calls come in the order above, with `/etc/prometheus/rules/demo.yml /etc/prometheus/rules/prod/up.yml`.
    - With `FAKE_RUN_STATUS=1`, all six still run, and it exits 1.
    - With an empty `LAB_RENDER`, it exits 1 with `run make lab-render first`, and calls nothing.
  - **the images:** `lab/compose.yml` reads `${LAB_PROMETHEUS_IMAGE:?}` and `${LAB_ALERTMANAGER_IMAGE:?}`.
- [ ] **Step 2: Run.** `tests/make/lab.sh`. Expected: FAIL.
- [ ] **Step 3: Implement** the compose files, Apache, `lab.sh` and the Makefile.
- [ ] **Step 4: Docs.**
  - **README, Development:**
    - two rows, `make lab-render` and `make lab-check`. The render runs in the dev image on the installed dependencies, so `make build-image install` comes first, as for the other targets;
    - `lab-test` now runs Prometheus and Alertmanager on the rendered configuration, and stays at about two minutes (Task 15 adds `lab-test-slow` for the rest);
    - `lab-up` waits for the lab's health and prints its URL.
  - **CLAUDE.md:**
    - Commands: `make lab-render` and `make lab-check`;
    - Layout: `lab/render/`, `lab/reference/` and `lab/config/rules/prod/` (copied prod rules, `SOURCE.md`).
- [ ] **Step 5: Run** `flock "$BUILD_LOCK" make check`, then `flock "$BUILD_LOCK" make lab-check`, then `flock "$BUILD_LOCK" make lab-up`. Expected: PASS, the six checks pass, and `lab-up` prints the health URL within 2 minutes. Then:
  - `docker exec bbui-lab-site-1 node /app/dist-lab/main.js wait-healthy 5` exits 0;
  - with `scrape_interval: 20s` in the reference, `make lab-up` reloads: `docker exec bbui-lab-prometheus-1 wget -qO- http://127.0.0.1:9090/api/v1/status/config` shows `20s`. The reference goes back to `15s`, and `make lab-up` again;
  - `make lab-down`, then `make lab-clean`: no container is left, and `lab/.render/` is gone.
- [ ] **Step 6: Commit.** `feat(lab): run Prometheus and Alertmanager on the render, with make lab-check`

### Task 14: The quick lab tests, 1 and 7

**The two levels** (maintainer, answer 13). A test that waits only on scrapes and rule evaluations is quick: it runs in `make lab-test`, which stays at about two minutes, the lab's start included. A test that waits for an alert to fire, through a rule's `for`, or for a notification, through `group_wait`, is slow: it runs in `make lab-test-slow` (Task 15). So:

| Test | Level | What it waits on |
|---|---|---|
| 1, the chain is up | `lab-test` | One scrape of every target |
| 7, the prod rules | `lab-test` | Two evaluations |
| 5, 6 and the direct checks of L1 | `lab-test` | A pack job |
| 3, a dead BMC | `lab-test-slow` | `DemoBMCDown`'s `for` |
| 8, the world and the chain agree | `lab-test-slow` | `DemoHostDown`'s `for`, three times |
| 2, an alert travels the real chain | `lab-test-slow` | `for`, `group_wait`, a reboot |
| 9, the default inhibition holds per host | `lab-test-slow` | `group_wait` |

**Files:**
- Create: `lab/tests/chain.test.ts` (test 1), `lab/tests/rules.test.ts` (test 7)
- Modify: `lab/tests/lab.ts`, `lab/tests/vitest.config.ts` (`include: ['lab/tests/*.test.ts']`: the top level only, so `lab/tests/slow/` stays out)

**Interfaces,** in `lab/tests/lab.ts`:
- `PROMETHEUS`, `ALERTMANAGER` and `CONTROL`, from `LAB_PROMETHEUS`, `LAB_ALERTMANAGER` and `LAB_CONTROL`. A missing one throws, as L1's settings do;
- `query(expr: string): Promise<{ metric: Record<string, string>; value: [number, string] }[]>`, from `/api/v1/query`;
- `activeTargets()`, `promRules()` and `promAlerts()`, the `data` of `/api/v1/targets?state=active`, `/api/v1/rules` and `/api/v1/alerts`;
- `amAlerts(filter: string[]): Promise<AmAlert[]>`, `GET /api/v2/alerts` with each matcher as a `filter`;
- `amPost(alerts: { labels: Record<string, string>; annotations?: Record<string, string>; startsAt: string; endsAt: string }[]): Promise<void>`, `POST /api/v2/alerts`, which throws unless 200;
- `control(path: string, json?: unknown): Promise<Response>`, a `GET`, or a `POST` of `json`;
- `notificationsSince(t0: number)`, the control API's `notifications` whose `received_at` is at or after `t0`;
- `resetWorld(): Promise<void>`, `POST reset`.

Each file runs `resetWorld()` in `beforeAll` (my call: the files share one lab, and Vitest does not run them in a set order).

- [ ] **Step 1: Write the failing tests.**
  - **`chain.test.ts`, test 1:**
    - `/lab/api/health` answers 200 from `CONTROL` and through `${HTTP}/lab/api/health`;
    - **the targets:** 488 of the `*_node_exporter` jobs, 64 of `fn_gpu_dcgm_exporter`, 488 of `ipmi_*`, and one each of `slurm_exporter`, `bluebanquise_supervision`, `prometheus_master` and `alertmanager`: 1044;
    - **the labels:**
      - c001's node target has `{ instance: 'c001:9100', job: 'fn_compute_node_exporter', host: 'c001', fn: 'fn_compute', rack: 'r01', cluster: 'atlas' }`;
      - the IPMI target of c129 has `instance: 'c129-bmc'`, `job: 'ipmi_hw_supermicro_as2125'`, `host: 'c129'`;
      - `slurm_exporter`'s has no `host`;
    - **who is down.** `expect.poll`, within 60 s: the `host` labels of `up{job=~".+_node_exporter"} == 0` equal `/lab/api/expected`'s `not_answering`, and both are `['c212']`. `up{job=~"ipmi_.+|fn_gpu_dcgm_exporter"} == 0` is empty.
  - **`rules.test.ts`, test 7:**
    - **the groups.** Each file of `lab/config/rules/prod/` (read with `yaml` from the workspace) has its groups in `/api/v1/rules`, with `file` `/etc/prometheus/rules/prod/<file>`. So do `bluebanquise` and `demo`;
    - **two evaluations.** Note each group's `lastEvaluation`. `expect.poll`, within 60 s, until every group has a later one; then every rule's `health` is `ok`. That includes `cluster:slurm_job_failure_rate:ratio15m`, which has no data in the lab (Task 3);
    - **the CPU rules.** Within 60 s, `instance:node_cpu_utilization:percent` and `instance:node_load15_per_core:ratio` each give 12 series, `login[1-4]:9100` and `svc[1-8]:9100`;
    - **BBUI's recording rule.** `instance:node_memory_used:percent` gives 487 series, every host but c212.
- [ ] **Step 2: Run.** `flock "$BUILD_LOCK" make lab-test`. Expected: FAIL on the new files, L1's tests passing.
- [ ] **Step 3: Implement** the helpers, and correct what the tests find in Tasks 1 to 13, each fix with its own failing unit test first.
- [ ] **Step 4: Run** `flock "$BUILD_LOCK" make check`, then `time flock "$BUILD_LOCK" make lab-test`, with the image and the render already built. Expected: PASS in about two minutes, the lab's start included (maintainer). Past three, find the slow wait before going on. The 488 aliases work (spec, "Left to the builder"). If they do not, stop and bring the failure to the maintainer before moving to `extra_hosts`.
- [ ] **Step 5: Commit.** `test(lab): the chain is up and the prod rules load`

### Task 15: `make lab-test-slow`, with tests 3 and 8

**Files:**
- Create: `lab/tests/vitest.slow.config.ts`, `lab/tests/slow/bmc.test.ts` (test 3), `lab/tests/slow/agree.test.ts` (test 8)
- Modify: `lab/lab.sh`, `tests/make/lab.sh`, `Makefile`, `README.md`, `CLAUDE.md`

**Interfaces:**
- `lab/tests/vitest.slow.config.ts` takes the quick config's `test` settings and sets `include: ['lab/tests/slow/*.test.ts']`, one file at a time, as the quick set. It spreads them rather than calling `mergeConfig`, which would append the two `include` lists.
- **`lab/lab.sh test-slow`:** the same steps as `test`, with the runner's command `pnpm vitest run --config lab/tests/vitest.slow.config.ts`: `run --rm runner pnpm vitest run --config lab/tests/vitest.slow.config.ts`. One function runs both, so the teardown and the exit code stay L1's.
- **The Makefile:** `lab-test-slow: lab-image lab-render ## The slow lab tests: the scenarios that wait for the rules' delays (no host port, under the e2e lock)` runs `tests/e2e-lock.sh lab/lab.sh test-slow` (maintainer: both levels take the e2e lock).

- [ ] **Step 1: Write the failing tests.**
  - **`tests/make/lab.sh`, test-slow:** the calls are exactly `up`, `exec -T site node /app/dist-lab/main.js wait-healthy 60`, `run --rm runner pnpm vitest run --config lab/tests/vitest.slow.config.ts`, `down`. With `FAKE_RUN_STATUS=3`, it exits 3 and `down` is called.
  - **`slow/bmc.test.ts`, test 3:**
    - within 60 s, `ipmi_up{host="c330"}` gives four series at 0, while `up{job="fn_compute_node_exporter",host="c330"}` is 1;
    - within 90 s, `DemoBMCDown` with `host="c330"` is active in Alertmanager. At that point, `/api/v1/alerts` holds no `DemoHostDown` on c330, pending or firing.
  - **`slow/agree.test.ts`, test 8,** explicit timeout 240 000:
    - **at the baseline:** `expect.poll`, within 60 s (`for` 15 s, a scrape, an evaluation, and margin), until the hosts of `ALERTS{alertname="DemoHostDown",alertstate="firing"}` equal `expected.not_answering`: `['c212']`;
    - **a host off.** `jdoe` posts `{"hosts":"c001","action":"off"}` to `${HTTP}/webui/operation/api/power`, and gets 202. Within 60 s, `not_answering` is `['c001', 'c212']`, and the firing `DemoHostDown` are on the same hosts;
    - **a host back.** `jdoe` powers c001 on. Right after the 202, `not_answering` still holds c001: off until the job's batch, then booting. Within 90 s, both are back to `['c212']`.
- [ ] **Step 2: Run.** `tests/make/lab.sh`, then `flock "$BUILD_LOCK" make lab-test-slow`. Expected: FAIL, `test-slow` is unknown.
- [ ] **Step 3: Implement** the config, `lab.sh test-slow` and the target, then what the tests find, each fix with its own failing unit test first.
- [ ] **Step 4: Docs.**
  - **README, Development:** a row for `make lab-test-slow`: the scenarios that wait for the rules' real delays, a few minutes each; and the `flock` paragraph names it next to `make lab-test`.
  - **CLAUDE.md, Commands:** `make lab-test-slow` next to `make lab-test`.
- [ ] **Step 5: Run** `flock "$BUILD_LOCK" make check`, then `flock "$BUILD_LOCK" make lab-test`, then `flock "$BUILD_LOCK" make lab-test-slow`. Expected: PASS. `make lab-test` runs neither file of `lab/tests/slow/`.
- [ ] **Step 6: Commit.** `test(lab): add make lab-test-slow, with a dead BMC and the world and the chain agreeing`

### Task 16: Tests 2 and 9, and the memory limits

**Files:**
- Create: `lab/tests/slow/rack.test.ts` (test 2), `lab/tests/slow/inhibit.test.ts` (test 9)
- Modify: `lab/compose.yml` (`mem_limit`), `lab/compose.test.yml` (the runner's, if it moved)

**Interfaces:** consumes Task 14's helpers, and `expand` from `src/data/nodeset`.

**Test 9 posts its alerts to Alertmanager** (my call). The difference shows between two hosts at two severities of one alert. No copied rule gives that quickly: every alert of the prod set at both severities waits 5 minutes or more, and the CPU ones carry no `host`. The test sends what Prometheus would send, under an alert name of its own, `LabInhibitionCheck`, which no rule and no other inhibition matches. With the role's default rule, the warning on c041 below would be muted too.

- [ ] **Step 1: Write the failing tests.**
  - **`slow/rack.test.ts`, test 2,** explicit timeout 420 000:
    1. **The rack goes.** Read `state.now` as `t0`, then `select` rack and `next`.
    2. **One alert per host, within 90 s.** Alertmanager's `DemoHostDown` with `rack="r05"` are exactly the 32 hosts of `c[129-160]`, each with `demo="true"`; outside r05, only c212.
    3. **Inhibited, within 150 s** (`for` 1 min, a scrape, an evaluation, and margin). For each of the 32:
       - its `BlueBanquiseHostError` and its `DemoBMCDown` have `status.state` `suppressed`;
       - their `status.inhibitedBy` holds the fingerprint of that host's `DemoHostDown`.
    4. **One notification, within 150 s.** Among `notificationsSince(t0)`, the first `firing` one whose `groupLabels` are `{ alertname: 'DemoHostDown', cluster: 'atlas', rack: 'r05' }` holds 32 alerts, exactly `c[129-160]`.
    5. **Power back.** `next` (step 2), then `next` (step 3). At that moment, that notification is still the only firing one of its group.
    6. **Resolved, within 90 s.** Alertmanager holds no active `DemoHostDown` with `rack="r05"`.
    7. **Rebooted, within 150 s** (`for` 1 min). Prometheus has `HostSystemReboot` firing for the 32 instances `c129:9100` to `c160:9100`.
  - **`slow/inhibit.test.ts`, test 9 (maintainer),** explicit timeout 180 000:
    1. **Three alerts.** Note the time as `t0`. `amPost` three alerts with `alertname: 'LabInhibitionCheck'`, `cluster: 'atlas'` and `rack: 'r02'`: `critical` on c040, `warning` on c040, `warning` on c041. `startsAt` is now, and `endsAt` 10 minutes later, so that they end on their own if the test stops.
    2. **Muted on its own host only, within 60 s.** In `amAlerts(['alertname="LabInhibitionCheck"'])`:
       - the warning on c040 is `suppressed`, and its `inhibitedBy` is exactly the fingerprint of the critical on c040;
       - the warning on c041 is `active`, with an empty `inhibitedBy`;
       - the critical is `active`.
    3. **Notified, within 120 s** (`group_wait` 45 s and margin). The first `firing` notification since `t0` whose `groupLabels` are `{ alertname: 'LabInhibitionCheck', cluster: 'atlas', rack: 'r02' }` holds exactly two alerts: the critical on c040 and the warning on c041.
    4. **Cleanup,** in `afterAll`: the same three, posted again with `endsAt` now.
- [ ] **Step 2: Run.** `flock "$BUILD_LOCK" make lab-test-slow`. Expected: FAIL on the new files.
- [ ] **Step 3: Implement** what they find, each fix with its own failing unit test first. To check that test 9 tells the two rules apart, take `host` out of the reference's rule once, by hand (`make lab-test-slow` renders again, so the rendered file cannot be edited): `flock "$BUILD_LOCK" make lab-test-slow` fails in test 9 at step 2, on c041, and nowhere else. Then `git checkout` the reference.
- [ ] **Step 4: Memory limits,** as L1 measured them.
  1. `make lab-up`.
  2. Read `docker stats --no-stream`, and each container's `/sys/fs/cgroup/memory.peak`:
     - after 10 minutes at rest;
     - during a rack scenario run with `curl -X POST -H 'Content-Type: application/json' -d '{"id":"rack"}' http://127.0.0.1:18080/lab/api/scenario`, then `-d '{}'` to `…/scenario/next`;
     - during a `make lab-test-slow` under its own project.
  3. Each service gets `mem_limit` at about twice its highest reading, rounded up to 64 MiB. The site's comment in `lab/compose.yml` is measured again, as it asks.
  4. `make lab-test` and `make lab-test-slow` again: PASS.
- [ ] **Step 5: Run** `flock "$BUILD_LOCK" make check`, then `flock "$BUILD_LOCK" make lab-test`, then `flock "$BUILD_LOCK" make lab-test-slow`. Expected: PASS, and `docker ps -a --filter label=com.docker.compose.project=<the test project>` empty after each.
- [ ] **Step 6: Commit.** `test(lab): an alert travels the real chain, and a critical alert mutes its own host's warning only`

---

## Calls this plan makes

1. **The site reads its world through `WorldRef`,** and the clock and the journal printer start over from a new world on their own. A reset renews the world, not the tools.
2. **A host that does not answer gets its connection closed with no response,** from the view's null. An unknown host gets 404, so the site's own health check still gets an answer on every port.
3. **IPMI:** a module that is not a hardware group of the inventory gets 400, so a wrong render shows as a down target. A BMC name the inventory does not have answers as a mute BMC, as the remote exporter does for one it cannot reach.
4. **The exporters' values** are pinned in Tasks 2 and 3:
   - 256 GiB of memory, and two hwmon sensors on `platform_coretemp_0`;
   - per-CPU counters as elapsed seconds since the boot times fixed shares, with no noise;
   - GPU temperatures from the allocation, with the scenario's heat on GPU 2;
   - the PCI bus ids, and no `UUID` label;
   - `slurm_nodes_*` without `active_feature_set`, 0 included.
5. **`upAt` before the run** is 1 to 30 days before the start's UTC day, on a whole second, from the hash. A reset on the same day keeps every boot time, so no counter goes back.
6. **`xid` is on every host,** empty on hosts with no GPU, and GPU 2 is index 2.
7. **The Director's store is narrowed to what the scenarios write** (`ScenarioStore`). The lab implements three writes on the world's simulated store. Its silences throw: they go to the real Alertmanager.
8. **The render is built by Vite with CLI overrides** into `dist-lab/render/`, and runs in the dev image. It writes in place and never replaces a directory.
9. **The site's 488 names come from the render's compose override only.** The base file keeps none, since compose appends sequences on a merge.
10. **The lab's Alertmanager parts are constants of the render:** the webhook receiver, `group_wait` 45s, `group_interval` 1m, and the demo inhibition. The reference keeps the role's default `global` and e-mail receiver, and the render replaces the receiver.
11. **`rule_files` lists each file,** and the render refuses a prod file nobody lists, or a listed name with no file.
12. **`prometheus_ipmi_collectors` stays out of the reference** until something reads it.
13. **The cluster is `atlas`,** BBUI's default cluster name.
14. **The tools' images, current and floor, live in `lab.sh`.** Compose reads the current ones from its environment.
15. **`lab-down` and `lab-clean` use the base files only.** `make lab-clean` removes `lab/.render/`, and `lab.sh` never does, so `make test-make` leaves a developer's render alone.
16. **`lab-up`, `lab-test` and `lab-test-slow` wait for the health from inside the site's container** (`wait-healthy`), since the host has no HTTP client among its requirements. `lab-up` sends SIGHUP to Prometheus and Alertmanager after `up`.
17. **The health's `targets` part asks that every target was scraped once,** not that all are up: c212 is off at the baseline. The spec is corrected to say so.
18. **The control API answers each write with the state.** It answers 409 with no scenario and past the last step, and takes bodies up to 8 MiB. It keeps the last 100 notifications.
19. **`lab-check` runs every check** and fails once at the end, and it reads `LAB_RENDER`.
20. **Prometheus and Alertmanager keep their images' anonymous volumes in the demo** until L4 names them. The test profile mounts `tmpfs`.
21. **Each lab test file resets the world first,** and test 8 also powers c001 off and on through the Operation pack.
22. **The prod rules' provenance is a test:** git blob ids against `SOURCE.md`, and a content check that allows only the two example hosts, whose commented links are copied as they are (maintainer). The client names are checked when the files are copied, outside the repository, so that no list of them lands here.
23. **Heavy runs take a shared lock,** `$BUILD_LOCK`, never `/tmp/bbui-e2e.lock` from outside.
24. **Two levels of lab tests** (maintainer). `make lab-test` keeps the tests that wait on scrapes and evaluations, in about two minutes. `make lab-test-slow` keeps those that wait for an alert's `for` or a notification's `group_wait`: tests 2, 3, 8 and 9. Both take the e2e lock. The slow files live in `lab/tests/slow/`, with a config of their own.
25. **`slurm.yml` comes from the alerts repository's fix,** the six other files from `00f2c49`, and `SOURCE.md` names both commits (maintainer). The lab serves no `slurm_scheduler_jobs_*`, since nothing it shows needs `SlurmJobFailureRateHigh` (my call).
26. **The reference's default inhibition compares the host** (maintainer), and L5 proposes it to the collection. Alerts with no `host`, such as the CPU alerts of the copied rules, are not covered, and the report says so.
27. **Test 9 posts its own alerts to Alertmanager,** under a name no rule uses, since no copied rule gives two severities of one alert on two hosts within minutes.
28. **A floor that refuses a copied prod file** is dropped for that file only. `lab.sh check` leaves the file out of that floor's `check rules`, with the tool's message in a comment, and the pull request says so (my call).

## What I could not check

- **Documentation searches.** The documentation service was over its quota on 2026-12-18. I read the projects' own files at their tags instead:
  - Prometheus v3.17.0: `docs/configuration/configuration.md`, `docs/querying/api.md`, `docs/migration.md`;
  - Alertmanager v0.35.1: `docs/configuration.md`;
  - compose-spec: `13-merge.md`;
  - Vite 8.4.2: `cli.js`;
  - `yaml` v2.9.1: `src/schema/types.ts` and `docs/06_custom_tags.md`;
  - dcgm-exporter 4.10.0: `etc/default-counters.csv` and `internal/pkg/metriclabels/labels.go`;
  - slurm_exporter: `docs/metrics.md` and `docs/metrics-examples.md`.
- **Whether 488 network aliases on one container work.** Test 1 decides, as the spec says.
- **Whether promtool 2.55.1 and amtool 0.28.1 accept the render.** In particular the copied prod rules, which cannot be changed. `lab-check` decides. If a floor refuses a prod file, that floor is dropped for that file (call 28).
- **What the alerts repository's fix holds,** besides the failure-rate rule. Task 7 reviews `slurm.yml` at `FIX` again before copying it.
- **What ipmi_exporter answers for an unknown module:** a 400, or its default module. The lab chooses 400.
- **Whether slurm_exporter writes `slurm_nodes_<state>` at 0** for a partition with no node in that state.
- **Docker's default `tmpfs` mode (1777)** for Prometheus and Alertmanager running as `nobody`. `make lab-test` shows it.
- **Checked, not assumed:** Alertmanager v0.35.1's `GET /api/v2/alerts` works out each alert's silence and inhibition when it is read (`predictAlertStatus` in `api/v2/api.go`), not from the last notification. Test 9 sees the inhibition before `group_wait`.
- **Whether Go's HTTP client retries a GET once** on a closed kept-alive connection. Either way, `up` is 0.
- **Whether the loki role keeps Ansible's `!unsafe` in the variables it renders.** That matters for L3 only.
