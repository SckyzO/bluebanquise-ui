# BlueBanquise UI — POC design

Date: 2026-12-11 · Status: reviewed, waiting for approval · Mockup: `mockup/bluebanquise-ui-mockup.html`

## 1. Intent

Deploy a BlueBanquise cluster, start one container, and get **one dashboard for everything an
operator needs**: the state BlueBanquise packs know (Supervision, Operation, Slurm), the alerts
of Alertmanager, a few metrics from Prometheus and the logs from Loki, side by side, with the
actions that go with them.

It does **not** replace Grafana, Alertmanager or Loki. It shows what matters now, natively, and
links to those tools (host prefilled) for the deep dive.

The POC is a **demo**: the first goal is a "wow" effect in front of an audience. It runs on a
**simulated cluster** and has no backend. The data layer is shaped so that real sources can
replace the simulator later without rewriting the screens.

## 2. Goals, non-goals, anti-goals

### Goals

1. One container, one command: `docker run -p 8080:8080 bluebanquise-ui`, demo ready.
2. Five screens: **Overview**, **Host page**, **Slurm**, **Alerts**, **Logs**.
3. A cluster that **lives**: states, jobs, metrics and logs change on their own.
4. A **scripted incident** the presenter triggers and steps through, end to end on one screen.
5. **Clickable actions** with fake jobs, per-node progress and audit lines, gated by a **role
   switcher** (viewer, operator, admin).
6. The **Cosmos Customizer** in a drawer, opened from an icon in the topbar: theme, accent,
   density, radius, font, text size, sidebar mode, changed on the fly. Deep-blue by default.

### Non-goals (POC)

- Real data sources, authentication, persistence (a reload resets the cluster; appearance
  choices are kept in `localStorage`).
- Dashboards, arbitrary PromQL, Alertmanager routing, a LogQL explorer: these stay in the real
  tools, reached by deep links.
- Internationalization (English only), right-to-left.
- An upstream contribution to `bluebanquise/user_interface` at this stage.

### Anti-goals (a failure even if it works)

- **A Grafana clone**: charts everywhere. The value is operational state + actions in one place;
  charts are small and serve a decision.
- **Fake data that contradicts BlueBanquise semantics.** People who know BlueBanquise will spot
  it at once. Rules the simulator must keep (from the pack READMEs):
  - an error is **latched** until acknowledged, even if the probe passes again;
  - a host in **maintenance** is not probed by the loop, gets no event and no action;
  - a host **powered off** is not an error for Operation (dark grey), only a BMC that does not
    answer is;
  - **old data turns grey**, never stays green: older than 3 × the pack's refresh period;
  - federated map color priority: **maintenance > error > unknown > ok**; a pack with nothing to
    say about a host does not count;
  - a Slurm drain needs a reason, recorded as `[<user>] <reason>`;
  - a viewer sees the overview and the map, **no host page**.
- A container that needs anything but `docker run`.

## 3. Constraints

- **Cosmos 0.9.0**: `@sckyzo/cosmos-theme`, `@sckyzo/cosmos-react`, `@sckyzo/cosmos-charts`, same
  version, from npm. The app follows Cosmos `docs/getting-started.md` (Vite recipe) to the letter.
  A missing component, prop or a bug is reported to Cosmos, not worked around silently. A prop is
  used only if the docs, a story or the installed types show it.
- **Container-first**, as in Cosmos: the host needs `docker`, `make`, `git`. No `pnpm` on the host.
- The runtime image runs as **non-root**, listens on **8080**, works with a read-only root
  filesystem.
- 500 nodes refreshed every second must stay smooth (60 fps on a demo laptop).

## 4. Approaches considered

| # | Approach | Trade-off | Verdict |
|---|----------|-----------|---------|
| A | **SPA (Vite + React + Cosmos) with an in-browser simulator behind typed data adapters, served by nginx in one container** | One image, no backend; the adapters keep the real API shapes so phase 2 swaps the source, not the screens | **Chosen** (user choice, Q1) |
| B | SPA + a separate fake API container | More realistic HTTP path, but a compose file with 2 services and a second codebase for a demo | Rejected: heavier for no visible gain |
| C | Hard-coded throwaway data | Fastest, but everything is rewritten if the UI becomes real | Rejected: the UI is meant to become real |
| D | Real backend (BFF) now, with a simulated mode | Most solid, slowest; auth and source access decisions forced too early | Deferred to phase 2 |

Integration with Grafana / Alertmanager / Loki: **native Cosmos views + deep links** (user choice,
Q4). Embedded Grafana panels were rejected (style mismatch, `allow_embedding` needed).

## 5. Decisions taken with the user (2026-12-11)

| Topic | Decision |
|-------|----------|
| Data | Simulator + typed adapters (approach A) |
| Screens | Overview, Host page, Slurm & jobs, Alerts & logs |
| Wow | Living cluster + scripted incident scenario |
| Grafana / AM / Loki | Native views + deep links |
| Cluster | ~500 nodes, grouped by BlueBanquise function group |
| Actions | Simulated, with fake jobs, audit lines and a role switcher |
| Theme | Deep-blue by default, Customizer icon in the topbar opening a drawer |
| Language | English only |
| Packaging | Container only, simple and efficient |
| Cluster map | A local `ClusterMap` built on Cosmos tokens; an issue in Cosmos asks `NodeGrid` to accept a custom status palette; the app moves to `NodeGrid` once that release is out |
| Phase-2 sources of the widgets the packs do not serve | Event feed and `AUDIT` lines from Loki (journal of the pack daemons), Slurm batch jobs from slurmrestd; no upstream change |
| Schedule | No fixed demo date: the whole scope, with CI and Playwright tests, before the demo |
| Distribution | CI publishes `ghcr.io/<owner>/bluebanquise-ui` on every tag; the demo machine only runs `docker run` |

## 6. Design

### 6.1 Architecture

```
┌──────────────────────── container: bluebanquise-ui (nginx, :8080) ────────────────────────┐
│  static SPA (Vite build)                                                                   │
│  ┌──────────── screens (React + Cosmos) ────────────┐                                      │
│  │ Overview · Host · Slurm · Alerts · Logs          │── useCluster() hooks                 │
│  └──────────────────────────────────────────────────┘          │                           │
│  ┌──────────── data layer ──────────────────────────────────────▼────────────────────────┐ │
│  │ DataSource interfaces, real API shapes:                                               │ │
│  │  bb.summary(pack) / bb.hostSummary  → BlueBanquise summary contract v1                │ │
│  │  supervision.host / events / probe / ack / maintenance / note                         │ │
│  │  operation.power / console / action      slurm.nodes / jobs / drain / resume          │ │
│  │  alerts (Alertmanager v2)   metrics (Prometheus query/query_range)   logs (Loki)      │ │
│  │ ── POC implementation: SimulatorSource (seeded, in browser) + ScenarioEngine          │ │
│  └────────────────────────────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
phase 2: HttpSource + nginx reverse proxy to /webui/<pack>/api, Alertmanager, Prometheus, Loki
```

> No pack has a note call. Notes moved to BBUI's own store (2026-12-15 host page spec).

- **Layers**: screens never know where data comes from; they call hooks backed by a
  `DataSource`. The POC ships one implementation, `SimulatorSource`. No `HttpSource` and no
  proxy config in the POC (no dead code): they are phase 2.
- **Shapes**: simulator objects use the real formats — summary contract v1
  (`{contract, pack, version, as_of, refresh, cluster, hosts}`), Alertmanager v2 alerts
  (`labels`, `annotations`, `startsAt`, `status.state`, `fingerprint`), Prometheus vectors and
  matrices, Loki streams — so phase 2 is a transport change.
- **Simulator**: seeded PRNG (the same demo every time), one tick per second, a store with
  batched updates and selector hooks, so a tick re-renders only what changed.
- **Runtime config**: `config.json` written at container start from env vars (cluster name,
  Grafana / Alertmanager / Loki base URLs for deep links, initial theme). One image for every
  demo.

  > Amendment (POC): `config.json` carries the cluster name and the Grafana, Explore,
  > Alertmanager and Prometheus URLs only. Every Loki deep link goes through Grafana Explore, so
  > a Loki base URL would have no consumer in the POC; it lands with its consumer (the reverse
  > proxy and `HttpSource`) in phase 2. The initial theme stays a per-browser choice in the
  > Customizer, kept in localStorage; a site-wide default theme can be added if an operator asks.

### 6.2 The simulated cluster

| Function group | Hosts | Notes |
|----------------|-------|-------|
| `fn_management` | `mg1`, `mg2` | where the packs run |
| `fn_login` | `login[1-4]` | |
| `fn_compute` | `c[001-384]` | Slurm partition `cpu` |
| `fn_gpu` | `g[001-064]` | 4 × GPU each, partition `gpu` |
| `fn_storage` | `io[01-24]`, `mds[1-2]` | Lustre `/scratch`, not Slurm nodes |
| `fn_service` | `svc[1-8]` | |

About 500 hosts in all. Every host has `hw_` and `os_` groups, a BMC, network interfaces
(ethernet + InfiniBand), a set of probes per group (as `bluebanquise_supervision_checks` would
define them), metrics, a log stream and a console. Baseline: a few hosts in maintenance, a few
drained, a few powered off, one latched error, one pack with slightly old data, so every state
and color is visible from the start.

### 6.3 Screens

Shell: Cosmos `Shell` + `Sidebar` + `Topbar`. Topbar: cluster name, `CommandPalette` trigger
(Ctrl K: jump to a host, run an action on a nodeset), notifications bell (new alerts and job
results), role switcher in the user menu, **Customizer icon** (opens the Cosmos `Customizer`
drawer).

1. **Overview** `/`
   - KPI row: hosts ok / error / maintenance / unknown; firing alerts by severity; Slurm CPUs
     allocated and jobs running / pending; power on / off / BMC error.
   - Source tiles: Supervision, Operation, Slurm, Alertmanager, Prometheus, Loki — state, data
     age, `StaleBadge` when old, link to the tool.
   - **Cluster map**: one cell per host, grouped by function group, colored by the federated
     state. Cosmos 0.9.0 `NodeGrid` / `HealthMatrix` take only 5 fixed statuses, so the POC ships
     a local `ClusterMap` built on Cosmos tokens (decision above); it needs: off distinct from
     unknown, Slurm idle / mixed / allocated / drained / down, hatching for maintenance and
     drained (second encoding besides color), and a red dot for an error hidden under
     maintenance (the federated priority puts maintenance first). A **layer switch** recolors it by one source
     (Federated, Supervision, Power, Slurm, Alerts). Hover: what each source says. Click: host
     page (operator and above).
   - Right column: firing alerts, a cross-source event feed (Supervision events, jobs, alerts),
     one realtime chart (cluster power or load).
2. **Host page** `/hosts/:host`
   - Header: name, groups, one state chip per source, actions (Probe now, Acknowledge,
     Maintenance, Drain / Resume, Power ▾, Note), deep links (Grafana, Explore, Alertmanager).
   - Probes (`HealthCheckList`, with output), drift (expected vs found), metrics (sparklines:
     load, memory, GPU temperature, IB errors), host alerts, logs (Loki tail), console (conman,
     read only, following), events timeline (Error, Acknowledge, Maintenance, Note, Action, jobs),
     inventory facts (interfaces, BMC).
3. **Slurm** `/slurm`
   - KPIs (in production, drained, down, CPUs allocated, jobs running / pending), partitions
     with usage, nodes map by Slurm state (idle, alloc, mix, drain, down), nodes out of
     production with `[user] reason` and date, jobs table, drain / resume on a nodeset
     (`c[001-004]` syntax), last actions.
4. **Alerts** `/alerts`
   - Alertmanager view: grouped by alert name, severity filters, state (firing, pending,
     silenced, inhibited), silence an alert or a host (simulated), deep link to Alertmanager.
5. **Logs** `/logs`
   - `LogViewer` on a Loki-like stream: filters by host, function group, level, unit; live tail
     with pause; deep link to Grafana Explore with the same query.

### 6.4 Actions, jobs and roles

- Every action creates a **job**: per-node progress, final state (`success` / `failed`), and an
  `AUDIT user=… pack=… action=… hosts=… result=…` line in the event feed, as the packs do.
- Reasons follow the packs: drain reason one line ≤ 200 chars, Supervision reasons and notes one
  line ≤ 1000 chars.
- Roles (demo switcher), aligned on the packs, where a viewer gets `GET /api/summary` only:
  **viewer** — Overview (summaries, map, firing alerts) and Alerts, read only; Slurm details,
  Logs, host pages and actions are locked; **operator** — everything per host and per node,
  every action; **admin** — operator + inventory editing shown as "coming next".

### 6.5 Incident scenarios (the "wow")

A **Director** panel, hidden, opened with `Shift + D` or `?director=1`. Each scenario runs
step by step (presenter clicks "Next") or on autoplay.

1. **GPU failure on g042** — GPU temperature climbs on the host sparkline → Loki log
   `NVRM: Xid 79, GPU has fallen off the bus` → alert `GPUXidError` pending then firing →
   `gpu_nvidia` fails, host latched in error, Error event → `on_fail` action drains the
   node in Slurm (`[supervision] gpu_nvidia,drift`), which takes no new job while its own goes
   on → *presenter*: acknowledge, start maintenance "GPU swap", power reset, which ends the
   job, console shows the boot → probe now: ok → stop maintenance → resume in Slurm → alert
   resolved. One incident followed end to end without leaving the UI.
2. **Rack power loss** — 32 compute nodes stop answering at once: the map lights up, BMC errors,
   Slurm nodes down, Alertmanager groups them into one notification. Shows scale and grouping.
3. **Reset** — back to the baseline.

### 6.6 Container and repository

- Multi-stage `Dockerfile`: build stage (Node, pnpm, `pnpm build`) → runtime
  `nginxinc/nginx-unprivileged` serving `dist/`, SPA fallback, gzip, cache headers on hashed
  assets, `config.json` rendered from env at start.
- `Makefile` + `docker-compose.yml` for dev, container-first like Cosmos: `make dev` (Vite in a
  container), `make build`, `make image`, `make run`, `make check` (lint, typecheck, tests).
- Tests: unit tests on the simulator rules listed in the anti-goals (latching, maintenance,
  stale → grey, color priority, drain reason) and on the scenario engine; one Playwright smoke
  test per screen. CI: GitHub Actions running `make check` and building the image on every
  pull request, and publishing it to `ghcr.io/<owner>/bluebanquise-ui` on every tag. CI and
  tests land before the demo.

### 6.7 Phase 2 (out of the POC, written down so the POC does not block it)

- `HttpSource` per domain, behind the same interfaces.
- An inventory source. The simulator's inventory (groups, rack, hardware, OS, IPs, probes) goes
  straight into `fromWire` and the host page: there is no wire format for it, and the packs do
  not serve one. Phase 2 needs to pick one (an inventory export, or the `group` the summaries
  already carry) and give it a normalizer like the other sources, so that phase 2 stays a
  transport change.
- Sources of the widgets the packs do not serve: the cross-host event feed and the `AUDIT`
  lines from Loki (journal of the pack API daemons), Slurm batch jobs from slurmrestd. The
  POC's simulator objects already follow these formats.
- nginx reverse proxy, enabled by env vars: `/webui/<pack>/api/` on the management host,
  Alertmanager v2, Prometheus HTTP API, Loki.
- Authentication: the packs use HTTP basic auth shared by all WebUI packs, with viewer /
  operator / admin levels; the UI must pass the user's own login (as the federator does) and
  never hold a service secret in the browser.

## 7. Left to the builder

- Exact Cosmos components per widget (the mapping above is a starting point; check the stories
  and types of 0.9.0).
- File layout, state library (a small external store with `useSyncExternalStore` is enough),
  router (React Router), PRNG.
- Visual details within Cosmos conventions; the mockup (`mockup/bluebanquise-ui-mockup.html`,
  built from `mockup/src/` by `mockup/build.py`) is the reference for layout, tone and
  simulator behavior, not for pixels or code structure.

## 8. Calls made without the user (check them)

- Viewer rights follow the packs strictly (section 6.4), not the first draft.
- Map status palette: Cosmos status colors (`#12b76a`, `#f04438`, `#f79009`) plus the
  BlueBanquise maintenance blue; Slurm states idle `#12b76a`, mixed `#0ba5ec`, allocated
  `#6172f3`. Checked with a palette validator on the deep-blue surface: color-blind separation
  passes; amber is slightly out of the lightness band, accepted because it is the Cosmos
  warning color and drained cells are also hatched.
- Alertmanager `group_wait` is shortened to 4 s in the simulator so grouping shows during a
  demo (30 s in the real configuration).
- Simulated scheduler keeps the cluster around 80% allocated, so every Slurm state is visible.
- Deep links (Grafana, Explore, Alertmanager) show a toast with the target URL in the POC;
  their base URLs come from the runtime `config.json`.
- Repository name, license (MIT like Cosmos unless decided otherwise), CI details.
