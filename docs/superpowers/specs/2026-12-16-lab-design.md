# The lab: a simulated BlueBanquise site for phase 2

Status: approved by the maintainer (2026-12-17). Corrected on 2026-12-18 where the packs' code differs, while planning L1, and where the lab's own topology and Prometheus 3 differ, while planning L2. Corrected on 2026-12-20 where the loki role, Alloy and Loki answer what was unverified, while planning L3. Corrected on 2026-12-21 where the L4 brainstorm settled the control page (section 10), and where Grafana, Prometheus's rules API and the README differ, while planning L4, and on 2026-12-21 where #205 shares the predicate with Slurm. Corrected on 2026-12-22 by the sources spec, `2026-12-22-real-sources-design.md`: `bbui` and the federator in the lab (section 1), and the settings of section 8; and the same day where the first pull request of that spec built BBUI into the lab (sections 1 to 3 and 9 to 12, "Files", "Delivery"). Completed on 2026-12-23 by the real packs spec, `2026-12-23-real-packs-design.md`, which runs the pack roles and one container per node beside the lab, for three nodes, to check the lab's packs against the real ones; the lab keeps both decisions. The maintainer's answers of 2026-12-18 (10 to 13) and of 2026-12-21 (14 to 17), at the end, are folded in.

The lab is a docker compose that plays a BlueBanquise site. One Node container, "the site", runs the existing simulator (`src/sim`) on the real clock and answers as the packs, the exporters and rsyslog would. Next to it run a real Prometheus, Alertmanager, Loki with Alloy, Apache, and BBUI in live mode. Phase 2 is built and tested against it.

It serves the store spec, `docs/superpowers/specs/2026-12-15-bbui-store-design.md`, which lists it as out of scope and as a need of S3 to S8 ("Out of scope", "Tests", "Delivery"). It also serves the sources spec, which comes after it.

The maintainer's decisions are in `.superpowers/sdd/2026-12-14-open-points-choices.md`, section "LAB SPEC BRAINSTORM (2026-12-16)". Below, "(maintainer)" marks the maintainer's decisions and "(my call)" marks mine. My calls are listed at the end.

## Why

- **Live mode needs real answers to be built against.** The sources spec and S3 to S8 must handle real label sets, real `for` delays, real grouping and inhibition, and real Basic logins. A fixture proves a shape, not a behavior.
- **No real site is at hand,** and a real site cannot be broken on purpose: a rack cannot lose power on demand.
- **Tests need the same site on every run.**
- **The demo shows a simulated Alertmanager.** The lab shows real alerts, fired by real rules, from the simulated cluster.
- **BlueBanquise's monitoring is about to be rewritten,** and nothing is decided yet. I found three naming sets:
  - the shipped roles: `instance="c001:9100"`, Loki labels `job="syslog"`, `host`, `app` and `level`, and the alert `Exporter_down`;
  - BBUI's expectations: a bare `instance`, `job="systemd-journal"`, `fn`, `unit`, and the alert `NodeDown`;
  - the maintainer's alerts repository: `HostInstanceDown`, `IpmiExporterDown`, `SlurmNodeCritical`…

  The lab is where a convention is tried end to end before it is proposed to the collection (maintainer).

## Vocabulary

- **The lab.** The compose project under `lab/`, and its make targets.
- **The site.** The lab's Node container. It holds the simulated world and plays every BlueBanquise part that is not one of the real tools: the packs, the exporters, slurmrestd, and the management host's rsyslog.
- **The chain.** The real path of the data:
  - scrape, then rules, then Alertmanager;
  - syslog, then Alloy, then Loki;
  - HTTP through Apache to the packs.
- **Prod rules.** The generic alert rules of the maintainer's alerts repository (`SckyzO/alerts_prometheus`), copied into the lab as they are.
- **Demo rules.** `demo.yml`, loaded by the lab only, with short delays (maintainer).
- **The reference configuration.** What the lab proposes to BlueBanquise sites: labels, rules, inhibitions and log labels. It is written as BlueBanquise inventory variables.
- **The render.** The script that turns the reference inventory variables and the simulator's inventory into the files the containers mount.
- **The control page, the control API.** How a person or `make lab-test` drives the scenarios, served by the site.
- **A profile.** `test` or `demo`: which services run, which ports are published, how data is kept.
- **Tolerance settings.** The BBUI settings that let it read a site whatever its labels and alert names (section 8).

## Goals

1. **One `make lab-up` gives a BlueBanquise site on a workstation:**
   - the packs behind Apache, with Basic logins from `users.yml` and `users.d`;
   - 488 hosts with their exporters;
   - a real Prometheus, Alertmanager, Loki and Alloy;
   - BBUI in live mode.
2. **The data travels the real path, in the real formats.** BBUI reads the lab exactly as it reads a site.
3. **The simulator is reused, not rewritten** (maintainer): one world, the same seed, the same scenarios as the browser demo.
4. **One Prometheus target per host and per exporter** (maintainer). A dead host stops answering, and `up` really drops.
5. **`make lab-test` runs the quick lab tests locally,** in about two minutes, and the lab starts fast enough to run them often (section 11). `make lab-test-slow` runs the scenarios that wait for the rules' real delays (maintainer, 2026-12-18). There is no GitHub Actions job (maintainer).
6. **A realistic demo driven from a small control page in another tab** (maintainer). BBUI keeps no demo code in live mode, and the tests use the same API.
7. **The reference monitoring configuration, written as inventory variables** so that it can move into the collection as it is (my call, from the brainstorm).
8. **Nothing on host port 8080,** which is the maintainer's demo. Under `make lab-test`, nothing is published at all.

## Out of scope

- **Running Ansible or the BlueBanquise roles.** The lab renders what the variables say. Writing the role templates is the rewrite's job.
- **Deciding the collection's alert names.**
- **A CI job** (maintainer). The lab is a proof of concept and runs locally. It may move later to the maintainer's own Git server and CI runner, if needed.
- **Thanos, high availability (pcs, DRBD), TLS through haproxy, PostgreSQL.** The store's PostgreSQL job stays its own.
- **Real SSH probes, BMCs and Slurm.** The simulator decides what they say.
- **Moving time.** The world runs on the real clock, because Prometheus, Alertmanager and Loki stamp everything with it. Tests that need hours, such as a plan at 04:00 or 13 months of retention, use injected clocks in unit tests (store spec, "Tests").
- **A full node_exporter.** The lab serves the series of section 4 only.
- **The fixed alerts of the browser baseline.** `NodeHighLoad` on login3, `NodeClockSkew` on svc4 (and its silence) and `LustreOSTSpaceLow` on io11 are held as alerts, not as causes, so no exporter can show them. `SlurmNodesDrainedLong` has its cause in the drain times, but no prod rule of that name. The lab does without them (my call). If the demo wants them later, the world gains their causes then. `NodeMemoryPressure` on c288 has gained its cause: c288 is out of memory from the time the alert goes pending, so the lab's `HostOutOfMemory` fires on it (section 7).
- **Grafana dashboards.** The demo profile provisions the data sources only (my call).
- **Notifications by email or chat.** The lab's Alertmanager notifies the site's webhook (section 7).
- **Logging in with the site directory** (store spec, section 4).

## Anti-goals

- Demo code in BBUI: a lab-only branch, a Director in live mode, a label the UI special-cases for the lab.
- A rendered file edited by hand. What the reference variables cover, the containers take from the render only.
- A clock, a timer or `Math.random` in `src/sim` outside `index.ts`.
- Prod rules tuned or renamed for the lab: they are copied as they are.
- An exporter view that draws from the world's random sequence. A scrape at any moment must not change what the world does next.
- The lab on host port 8080, or a test that publishes a port.
- Fixed sleeps in tests.
- Client names, hostnames, addresses or files anywhere in the lab.

## Constraints

What I checked on 2026-12-16, by source:

- **The packs** (READMEs of `bluebanquise_federator`, `_supervision`, `_operation` and `_slurm`, in `bluebanquise/bluebanquise`, `collections/management/roles`):
  - **Routes and levels.** Each pack's REST table lists its routes. `GET /api/summary` is open to viewers, and every other route needs `operator`.
  - **Ports.** The federator listens on 8090, Supervision on 8091, Operation on 8092 and Slurm on 8095, all on `127.0.0.1`.
  - **Writes.** A write is JSON or it is refused. Texts are one line of at most 1000 characters.
  - **Audit lines.** Every write leaves one: `AUDIT user=… pack=… action=… hosts=… result=ok|failed|refused job=… message=…`. A refusal for a level too low, or for a write that is not JSON, is audited with the method and path as its action. A wrong password, a missing reason or an unknown host leaves none.
  - **Supervision already ships a Prometheus exporter:** `bluebanquise-supervision-exporter`, on `127.0.0.1:9810` by default, serving `/metrics`. Its metrics are `bluebanquise_supervision_host_state{host,group,state}`, `_host_latched`, `_host_maintenance`, `_host_last_probe_timestamp_seconds` (all `{host,group}`) and `_probe_ok{host,group,probe}`. Its README gives `bluebanquise_supervision_host_state{state="error"} == 1` as the way to alert on hosts in error. Section 5 uses this.
  - The Supervision README also lists `POST /api/hosts/<host>/notes` and a `Note` event kind. That contradicts the store decision that no pack has a note call. BBUI does not call it, so the lab does not serve it.
- **The `prometheus` role** (README and `prometheus.yml.j2`):
  - node targets are `<node>:<port>`, so `instance="c001:9100"`;
  - a job is named `<group>_<exporter>`, or `job_name` when given;
  - the IPMI jobs are `ipmi_<hardware group>`. Their target is the BMC name, which also becomes `instance`, and `__address__` is rewritten to the IPMI exporter host on port 9290;
  - the shipped alerts are `general.yml` (`Exporter_down`: `up == 0`, any job), `ipmi_exporter.yml` and `node_exporter.yml`;
  - the variables are `prometheus_server_configuration_global`, `prometheus_exporters_groups_to_scrape`, `prometheus_exporters_to_scrape`, `prometheus_ipmi_scrape_hardware_groups`, `prometheus_server_additional_alerts`, `prometheus_server_custom_alerts` and `prometheus_server_alertmanager_raw_configuration`;
  - the default inhibition still uses `source_match` and `target_match`.
- **The `loki` and `rsyslog` roles** (READMEs). The path is: hosts, then rsyslog on the management host, then Alloy on `127.0.0.1:1514` over TCP, then Loki on `127.0.0.1:3100`. The labels are `job="syslog"`, `host`, `app` and `level`. The role's templates (`bluebanquise/bluebanquise` at `dfaa2f15db`, 2026-12-17) settle the rest:
  - `config.alloy.j2` copies `__syslog_message_severity` to `level` with no mapping, so the values are Alloy's long names;
  - it leaves `use_incoming_timestamp` at its default, false;
  - `rsyslog-loki.conf.j2` forwards in `RSYSLOG_SyslogProtocol23Format` (RFC 5424) with `TCP_Framing="octet-counted"`.
- **The planned rewrite** of the `prometheus` role. It is the base and it is not decided:
  - **file_sd mode.** Targets go in `/etc/prometheus/targets/<job>/*.yml`, with today's job names unchanged.
  - **Labels.** A global `prometheus_additional_labels`, and `labels` per exporter and per IPMI or SNMP hardware group.
  - **IPMI collectors** become a variable.
  - **Alertmanager** inhibitions move to `source_matchers` and `target_matchers`.
  - **Alerts come in a later lot.** The alerts repository's generic files would go in the role's `files/alerts/`, selected by `prometheus_server_additional_alerts`, and per-site files would come from `prometheus_server_custom_alerts_dir`.
  - **Non-regression first.** Every new function is off by default.
  - **Versions.** The rewrite targets Prometheus 2.55 to 3.x and Alertmanager 0.28 to 0.35.
- **The alerts repository** (`alerts/*.yml`, `README_EN.md`):
  - **Use.** It is private. The maintainer authorizes the lab to copy its generic rules (answer 8). Its head is at `00f2c49`, still on 2026-12-18.
  - **A failure-rate rule on old names.** `slurm.yml`'s `cluster:slurm_job_failure_rate:ratio15m` reads `slurm_scheduler_jobs_failed_total` and `_submitted_total`. The maintainer's slurm_exporter renamed them in v1.8.2 to unsuffixed gauges, as its own `monitoring/prometheus/rules.yml` reads them, so the rule yields nothing. It is fixed at the source before the lab copies `slurm.yml` (answer 11).
  - **Recording rules drop `host`.** They aggregate `by (instance, job, cluster)` (`instance:node_cpu_utilization:percent`…), so the alerts made from them carry `instance` but not `host`.
  - **Slurm node alerts name the node elsewhere.** `SlurmNodeCritical` and `SlurmNodeWarning` aggregate `by (node, cluster, env, instance, status)`: the node is in `node`, and `instance` is the Slurm manager.
  - **The dead man switch fires forever.** `PrometheusAlertmanagerE2eDeadManSwitch` is `vector(1)`, at severity `critical`.
  - **Job names.** The repository expects `prometheus_master` (the role's name) and `alertmanager`.
  - **CPU rules flood HPC nodes.** `HostHighCpuLoad` (utilization above 85 %) fires on every busy compute node. The repository's README lists it under "thresholds to calibrate".
- **The exporters**, from their repositories at their latest release:
  - **node_exporter v1.13.1** (README): listens on 9100. The `loadavg`, `meminfo` and `hwmon` collectors are on by default.
  - **ipmi_exporter v1.11.1** (`docs/metrics.md`, README): listens on 9290 and serves `/ipmi` for remote targets. `ipmi_up{collector="<name>"}` is 1 or 0 per collector, `ipmi_dcmi_power_consumption_watts` has no labels, and `ipmi_chassis_power_state` is 1 for on, 0 otherwise.
  - **dcgm-exporter 4.10.0** (`etc/default-counters.csv`, `internal/pkg/appconfig/defaults.go`, `internal/pkg/metriclabels/labels.go`): it listens on `:9400`. GPU temperature is `DCGM_FI_DEV_GPU_TEMP_CELSIUS`, not the `DCGM_FI_DEV_GPU_TEMP` of `docs/monitoring-requirements.md`. `DCGM_FI_DEV_XID_ERROR` is singular, a gauge holding the last Xid. The labels include `gpu`, `device`, `modelName`, `pci_bus_id` and `hostname`.
  - **slurm_exporter** (the maintainer's, `docs/metrics.md` and `docs/configuration.md`): it listens on `:9341`, and a scrape interval of at least 30 s is recommended. It serves `slurm_cpus_alloc`, `_total`, `slurm_gpus_alloc`, `_idle`, `_total`, `slurm_jobs_pending`, `slurm_nodes_down` and `_drain{partition}`, `slurm_node_cpu_total{node,status,partition}`, `slurm_node_drain_reason_info{node,reason}` and `slurm_node_drain_since_timestamp_seconds{node}`.
- **Prometheus** (configuration documentation, `latest`, which links to release 3.17):
  - **file_sd.** A file is a list of `{targets, labels}`. It is watched, and also read again every `refresh_interval` (default 5m).
  - **Relabeling.** Defaults are `regex (.*)`, `replacement $1`, `separator ;` and `action replace`. `instance` takes `__address__` when relabeling does not set it, and `__` labels are dropped afterward.
  - **Scope.** `alert_relabel_configs` applies only to alerts sent to Alertmanager, and `metric_relabel_configs` not to `up`.
  - **`honor_labels: false`** renames a scraped label that clashes with a target label to `exported_<name>`. The global defaults are `scrape_interval` 1m and `scrape_timeout` 10s.
- **Alertmanager** (configuration documentation): an inhibit rule has `source_matchers`, `target_matchers` and `equal`, and "a missing label and a label with an empty value are the same thing". `source_match` and `target_match` are deprecated. Route defaults are `group_wait` 30s, `group_interval` 5m and `repeat_interval` 4h.
- **Alloy `loki.source.syslog`** (component reference, and the source of its syslog target):
  - **Listener defaults:** `protocol` `tcp`, `syslog_format` `rfc5424`, `idle_timeout` 120s, `max_message_length` 8192, `use_incoming_timestamp` false.
  - **Labels.** It sets `__syslog_message_severity`, `_facility`, `_hostname`, `_app_name`, `_proc_id` and `_msg_id`, and drops every `__` label unless `relabel_rules` (a `loki.relabel` export) copies it.
  - **Severity values** come from go-syslog's `SeverityLevels`: `emergency`, `alert`, `critical`, `error`, `warning`, `notice`, `informational` and `debug`.
  - **TCP framing.** The page does not say; the source does (`syslogparser.go` at v1.23.0). The listener picks the framing of a connection from its first byte: a digit means octet counting, `<` means newline framing.
- **Loki** (HTTP API reference, configuration examples):
  - `POST /loki/api/v1/push` takes JSON streams with `[ns, line]` values. `query_range` defaults to `limit` 100 and `direction` `backward`. `tail` is a WebSocket, with `delay_for` at most 5 s and a default `limit` of 100. `/ready` answers 200 when Loki is ready.
  - The local single-binary example is a filesystem store with a `tsdb` index, schema `v13`, `auth_enabled: false`. `max_global_streams_per_user` is 5000 by default (configuration reference). Loki 3 adds a `service_name` label at ingestion, copied from the first label of `discover_service_name` a stream has: `app` here.
- **Apache 2.4** (`mod_proxy`, `mod_proxy_wstunnel`): since 2.4.47, `mod_proxy_http` handles the WebSocket upgrade itself, and `mod_proxy_wstunnel` is deprecated. When the first argument of `ProxyPass` ends with `/`, the second must too. `ProxyPreserveHost` is `Off` by default. Whether `Authorization` reaches the backend unchanged is not on those pages: unverified, and the logins test proves it.
- **Grafana provisioning** (documentation): data sources go in `provisioning/datasources`, with `apiVersion: 1` and a list of `name`, `type`, `access`, `url`, `uid` and `jsonData`. Alertmanager takes `jsonData.implementation`. The exact `type` strings are not on that page: unverified.
- **The images**, checked on Docker Hub and on the projects' latest releases on 2026-12-16. Every one of the table is pinned by digest, as the repository pins its Node image. The Playwright image of the browser tests, `mcr.microsoft.com/playwright:v1.64.1-noble`, is pinned by its tag only, as `make test-e2e` has it (corrected while building live mode):

  | Image | Tag | Index digest |
  |---|---|---|
  | `prom/prometheus` | `v3.17.0` | `sha256:a6f2ddb4d32d78318cb4b13444db5bc15121785be19b74599ae1067a9a20761c` |
  | `prom/alertmanager` | `v0.35.1` | `sha256:4e3d029e69c7f61dd53a2b31a3dc427a2b81736cffca185c0854075e07969e36` |
  | `grafana/loki` | `3.7.11` | `sha256:4c86f2ad5003304c8da84d29da2279b04eb999d716f8089c88e4fa4a44b0781e` |
  | `grafana/alloy` | `v1.23.0` | `sha256:b209f37fad4426ba7ce4bc9911a5b4db3d369502543558845c7d3699fd48fb74` |
  | `httpd` | `2.4.72` | `sha256:9cf7522cf82993ba13c53f0a81ff3b4fff5ae2a7e50daaa95421fbf13f8ec82f` |
  | `grafana/grafana` (demo only) | `13.4.0` | `sha256:0dcf4655bb133fe9f477dadc16c89b28d3da234b4598221ea693c391ac0d68b2` |

  The site's base is the repository's pinned `node:26-bookworm-slim`. The prior art, `monitoring-stack-poc/compose.yml`, pins Prometheus v3.14.0 and Alertmanager v0.34.0: the lab moves to the current releases. Loki 4.0 is a release candidate, so the lab stays on 3.7.
- **This repository:**
  - everything runs in containers;
  - tests publish no host port;
  - S1 bundles the server with a second Vite SSR build (`vite.server.config.ts`, output `dist-server/`);
  - the simulator stays deterministic, and data goes wire, then `normalize/`, then the model.
- **The store's relay** reads Loki by polling, with no WebSocket (store spec, section 6). `docs/monitoring-requirements.md` still says BBUI uses the WebSocket `tail`. The sources spec settles it. Section 1 says what the lab needs either way.

## Approaches

**The lab** (maintainer):

| Approach | Chosen? |
|---|---|
| One Node container plays the site with `src/sim` on the real clock, next to a real Prometheus, Alertmanager, Loki with Alloy, Apache and BBUI live | Chosen: one world for the browser demo and the lab. With one target per host and per exporter, `up` means what it means on a site, and the real tools judge |
| One container per host | 488 containers, too heavy for a workstation, for a node_exporter that would still be simulated |
| The simulator pushes its metrics | `up` loses its meaning: a dead host stops pushing, it does not stop answering |
| Replaying data recorded on a real site | There is no real site to record, and a recording cannot react to a drain or a power action |

**How Prometheus reaches 1040 exporters in one container** (my call):

| Approach | Chosen? |
|---|---|
| One listener per kind of exporter. The targets are `<host>:<port>`, as the role renders them. Docker resolves every host name to the site, and the site tells the hosts apart by the `Host` header | Chosen: the scrape configuration and `instance` are a site's |
| One port, one path per host (`/hosts/c001/node`), with `instance` rewritten by relabeling | The lab's Prometheus would differ from a site's in the very part under test |
| One port per host and exporter | About 1040 ports |

**The form of the reference configuration** (my call, from the brainstorm):

| Approach | Chosen? |
|---|---|
| Inventory variables, turned by the render into the files the lab mounts | Chosen: the files can move into the collection as they are, and the lab runs exactly what they say |
| Plain Prometheus, Alertmanager and Alloy files | A second translation when the collection takes them |
| Ansible with the BlueBanquise roles | The roles cannot render file_sd or labels yet, so the lab would wait on the rewrite |

**The prod rules** (maintainer):

| Approach | Chosen? |
|---|---|
| The generic files the lab needs, copied into `lab/` as they are, with their source and commit named | Chosen: no access to the private repository at run time, and the lab runs offline |
| Fetched from the repository at a pinned commit on every `lab-up` | Every run would need access to a private repository |
| Rewritten for the lab | Two rule sets to keep in line |

## Design

### 1. Topology

```
                         127.0.0.1:18080 (demo profile only)
browser ───────────────> apache (httpd 2.4.72)
                          ├─ /webui/supervision/ ─> site mg1:8091 ┐
                          ├─ /webui/operation/   ─> site mg1:8092 │ the packs: Basic logins
                          ├─ /webui/slurm/       ─> site mg1:8095 │ from users.yml + users.d
                          ├─ /webui/cluster/     ─> site mg1:8090 ┘
                          ├─ /webui/bbui/        ─> bbui:8099       BBUI in live mode
                          └─ /lab/               ─> site:8081       control page and API

site (Node: src/sim on the real clock; DNS names mg1 and the 488 hosts)
  ├─ <host>:9100   node_exporter of every host ──────────┐
  ├─ <host>:9400   dcgm-exporter of every GPU host ──────┤
  ├─ mg1:9290      ipmi_exporter, /ipmi?target=<bmc> ────┤ scraped (file_sd)
  ├─ mg1:9341      slurm_exporter ───────────────────────┤
  ├─ mg1:9810      bluebanquise-supervision-exporter ────┘
  ├─ mg1:6820      slurmrestd
  └─ syslog, RFC 5424 over TCP ──> alloy:1514 ──push──> loki:3100

prometheus (v3.17.0) ──alerts──> alertmanager (v0.35.1) ──webhook──> site:8081/lab/api/alertmanager
bbui ──> prometheus, alertmanager, loki, slurmrestd (relay)
grafana (demo profile, 127.0.0.1:18300) ──> prometheus, alertmanager, loki
users files: lab/users/ mounted read-only at /etc/bluebanquise/webui in site and bbui
```

- **One bridge network per compose project.** The site carries network aliases: `mg1`, `mg2` and every host of the inventory, 488 names, generated by the render (my call). BMC names need no DNS: the IPMI exporter gets them as a parameter.
- **Published ports** exist in the demo profile only, all on `127.0.0.1`: 18080 for Apache (BBUI, the packs and `/lab/`), 18300 for Grafana, 19090 for Prometheus and 19093 for Alertmanager. The variables `LAB_HTTP_PORT`, `LAB_GRAFANA_PORT`, `LAB_PROMETHEUS_PORT` and `LAB_ALERTMANAGER_PORT` move them. 8080 is never used. The test profile publishes nothing: the two test runners join the network.
- **Loki is not behind Apache.** BBUI reads it server-side through the relay, and Grafana reads it directly. If the sources spec makes the browser tail Loki through Apache instead, that path needs `ProxyPass … upgrade=websocket`, which `httpd` 2.4.72 supports through `mod_proxy_http`.
- **BBUI and the federator (mg1:8090) joined the lab with the first pull request of the sources spec**, which describes both in its section 12.

### 2. The site container

**The clock stays outside `src/sim`,** as in `index.ts`:

- The entry is `lab/site/main.ts`. It builds `createWorld(Date.now())`, ticks every second and arms the timer pump, as `index.ts` does. Unlike the browser, it never stops when nobody listens.
- **The catch-up is written once.** The loop that runs every tick due by `now` (at most `MAX_CATCH_UP`, then a jump) and computes the pump's next due time moves to a pure module, `src/sim/drive.ts`, which takes `now` as an argument. `index.ts` and the lab entry both call it with their own `Date.now()`. The browser demo does not change, and `index.test.ts` stays as it is (my call).
- **The Director** is built as in `index.ts`, with the lab's environment:
  - `run` applies a pack action to the world as the pack's API would, with its audit line, as `jdoe`.
  - `store` writes to the world's simulated store, which nobody reads in the lab. From S4 on, it calls BBUI's store API as `jdoe`, so the GPU scenario's logbook entry shows in BBUI (my call).
  - `publish` sends the new log and audit lines to Alloy (section 6).
- **Autoplay waits 45 s between steps** in the lab, not 7 s, so that real rules have time to fire. `createDirector` takes the interval as an argument, with today's 7 s as the default (my call).
- **What the lab does not use.** The Director's `follow`, `setIdentity`, `testSource` and `measuredSince` belong to the browser demo. The lab's charts start empty at `lab-up` and fill as Prometheus scrapes, with no generated past (my call).

**What the world gains** (deterministic: no clock, no draw):

- **`upAt` per host:** when its last boot ended. Power on and reset set it from `bootSequence`, and so does the rack scenario's return of power. The node exporter view uses it for `node_boot_time_seconds`, and does not answer before it. A host not booted during the run reports a boot some days before the run's start, taken from the hash.
- **`xid` per GPU host:** the last Xid of each GPU. The GPU scenario's step 2 sets GPU 2 to 79, next to the alert it already pushes. Step 6 (the GPU swap) clears it.
- **The lab's "host answers" predicate,** in the exporter views only. A host does not answer when it does not run (`hostRuns` in `src/sim/power.ts`, which Slurm's `slurmdAnswers` reads too): when it is off, when it has no power at all (`power.lost`, a rack without power; with off, the condition of the world's `NodeDown`), or while it boots (`w.now` before `upAt`). The browser's `NodeDown` does not fire while a host boots (my call).

Beyond that predicate, the browser's behavior does not change.

**What the site reads.** Every answer comes from the world through `src/sim/serialize`, the same serializers the browser demo normalizes. The new exporter views (`src/sim/serialize/exporters.ts`) are pure functions of the world. They take their noise from the hash of `metrics.ts` (host, metric, time), never from `w.rand`, so a scrape never moves the seed's sequence. They read the world at its last tick, `w.now`.

**The world's own store and alerts** (`w.bbui`, `endClaims`, `w.alerts`, the simulated silences) keep running inside the world, unserved. That is the cost of reusing one world (my call).

**Build and image** (the S1 pattern):

- `vite.lab.config.ts` does an SSR build, with `ssr: 'lab/site/main.ts'`, `outDir: 'dist-lab'` and `noExternal: true`, as S1's `vite.server.config.ts`. It is not part of `pnpm build`: the product image never carries the lab.
- `lab/site/Dockerfile`:
  - a build stage on the repository's pinned `node:26-bookworm-slim` runs `pnpm install --frozen-lockfile`, then the lab build;
  - a runtime stage on the same base, without npm, runs as `node`, with a read-only root filesystem.

  `make lab-up` and `make lab-test` build it, and it is never published (my call). They build BBUI's runtime image too, from the repository's `Dockerfile`, under a tag of the worktree's own (corrected while building live mode).
- `make check` lints, typechecks and unit-tests `lab/` with the rest. `make lab-check` builds both images.

**The HTTP layer** is Node's own `http`, as in S1. One process listens on the ports of section 1.

### 3. The packs

**Routes.** The lab serves the routes whose wire is already in `src/data/wire.ts`, and the writes behind the UI's `act`. A route the sources spec needs later comes with its wire type, in the sources PR that reads it. The federator's `GET api/hosts`, the inventory, and `api/hosts/<host>` came first that way, on `mg1:8090`.

| Pack | Where | Routes (relative to `/webui/<pack>/`) | From |
|---|---|---|---|
| Supervision | `mg1:8091` | `GET api/summary`, `api/hosts`, `api/hosts/<host>`, `api/hosts/<host>/events`, `api/jobs/<job>`; `POST api/hosts/<host>/probe`, `…/acknowledge`; `POST` and `DELETE api/hosts/<host>/maintenance` | `supervisionSummary`, `supervisionHosts`, `supervisionHost`, `supervisionEvents`, `packJobs` |
| Operation | `mg1:8092` | `GET api/summary`, `api/hosts/<host>/console?offset=&inode=`, `api/jobs?host=`, `api/jobs/<job>`; `POST api/power`, `api/boot` | `operationSummary`, `consoleWire`, `packJobs` |
| Slurm | `mg1:8095` | `GET api/summary`, `api/hosts`, `api/jobs?host=`, `api/jobs/<job>`; `POST api/drain`, `api/resume` | `slurmSummary`, `slurmHosts`, `packJobs` |
| Supervision exporter | `mg1:9810` | `GET /metrics`, with no login, as upstream | Section 5 |
| slurmrestd | `mg1:6820` | `GET /slurm/v0.0.46/jobs` | `slurmrestdJobs` |

- `GET` on a pack's root, after the login, gives a short HTML page of the lab's own: it says that the lab plays the API and not the web pages, lists a few addresses to try and links back to the control page. The real pack serves its web page there. Every other unknown path keeps the JSON 404.
- `api/summary` is open to viewers; every other route needs `operator`, as the READMEs say.
- A probe, power, boot, drain or resume answers `202 {"job": "<id>", "url": "api/jobs/<id>", "message": …}`, then the job follows the world's timers. Supervision's acknowledge and maintenance answer at once, `200 {"message": …}` or `409 {"error": …}`, as the pack's code does.
- BBUI logs in to slurmrestd with the header pair of its JWT login, `X-SLURM-USER-NAME` and `X-SLURM-USER-TOKEN` (the sources spec, section 2). The lab checks it against `lab/users/slurmrestd.yml`: the user is `bbui-reader`, since `slurm` reads as the privileged account. BBUI reads the token from `lab/users/slurmrestd.token`, and a unit test checks that the two files agree (corrected while building live mode).

**Logins, by the rules of `webui_auth.py`.** The site uses `server/auth/`, the module the store spec places in S3 (its section 3). It lands with the lab's first PR instead, so the simulated packs and BBUI share one implementation (section 13).

- **The users files.** `users.yml`, then `users.d/*.yml` in alphabetical order. The first definition wins. An entry needs `password_hash` and `role`, and the levels are `viewer` < `operator` < `admin`. The files are read again when one changes.
- **The reader.** The `yaml` package, 2.9.1, reads the files as PyYAML's `safe_load` does in `webui_auth.py`, so a file the packs accept is never refused (maintainer).
- **Hashes.** Werkzeug's `scrypt` and `pbkdf2:sha256`. An unknown user is checked against a dummy hash, so it takes as long as a wrong password.
- **The answers:**
  - 401 with `WWW-Authenticate: Basic realm="BlueBanquise"`, without credentials or with wrong ones;
  - 403 for a level too low;
  - 415 for a write that is not `application/json`;
  - 400 for a text that is not one line of at most 1000 characters, and for a Slurm drain reason over 200 characters with its `[<user>] ` prefix (`MAX_REASON` in the Slurm pack's `common.py`);
  - 404 as JSON for a host in the path that the inventory does not have. A host the pack does not know inside a JSON body (power, boot, drain, resume) gets 400 with the pack's message.
- **Audit lines.** Every accepted write is audited, and so are the 403 and 415 refusals, with the method and path as the action, by the existing `audit` of `src/sim/jobs.ts`. A wrong password, a bad text or an unknown host leaves no line, as the README says. The packs' escaping and 8000-character cut apply. Each line goes to the site's stdout and, as syslog, to Loki (section 6).
- **The lab's users** live in `lab/users/users.yml`:

  | User | Level | Use |
  |---|---|---|
  | `alice` | admin | Settings, every power action |
  | `jdoe` | operator | The presenter: the scenarios' actions are his |
  | `mlefevre` | operator | A second operator for claims and handover |
  | `akim` | viewer | The viewer's filtered views |

  - The passwords are lab-only. The README gives them, and their hashes are committed, made once with Werkzeug (the store spec's fixtures).
  - `users.d/bbui.yml`, the worker's `operator` account, joins with S5.

**The writes that change the world.** Each one calls the world function the browser's `act` already calls, so the job, the states, the console and the audit line are the demo's:

| Route | World | Audit action | What the chain then sees |
|---|---|---|---|
| `POST …/probe` | `probe` | `probe` | `bluebanquise_supervision_*` after the pass; a failed check drains the node (on_fail) |
| `POST …/acknowledge` | `ack` | `acknowledge` | `host_latched` drops; the state leaves `error` if the checks pass |
| `POST`, `DELETE …/maintenance` | `maintStart`, `maintStop` | `maintenance.start`, `.stop` | `host_maintenance`; the probe loop skips the host |
| `POST api/power` | `power` (`on`, `off`, `reset`) | `power.<action>` | An off host stops answering on 9100 and 9400; `ipmi_chassis_power_state` 0; then a new boot time |
| `POST api/boot` | `power` (`pxe`, `disk`, `bios`) | `boot.<device>` | Nothing measured |
| `POST api/drain`, `api/resume` | `drain`, `resume` | `drain`, `resume` | `slurm_node_cpu_total{status}`, `slurm_nodes_drain`, the drain reason and its time |

Silences are not pack writes. They go to the real Alertmanager, and the world's `silence` is not used in the lab.

### 4. Exporters and Prometheus

**One target per host and per exporter** (maintainer):

| Exporter | Target | Job (as the role names it) | Series served | When it is dead |
|---|---|---|---|---|
| node_exporter | `<host>:9100`, 488 targets | `<group>_node_exporter` | `node_load1`, `_load5`, `_load15`; `node_memory_MemTotal_bytes`, `_MemAvailable_bytes`; `node_hwmon_temp_celsius{chip,sensor}` (two sensors); `node_boot_time_seconds` | The host does not answer (section 2): the site closes the connection without a response, and `up` is 0 |
| dcgm-exporter | `<host>:9400`, 64 targets | `fn_gpu_dcgm_exporter` | `DCGM_FI_DEV_GPU_TEMP_CELSIUS`, `DCGM_FI_DEV_XID_ERROR`, per GPU, with `gpu`, `device`, `modelName`, `pci_bus_id`, `hostname` | As node_exporter |
| ipmi_exporter | `<host>-bmc` with `__address__` `mg1:9290`, path `/ipmi`, `module` = hardware group; 488 targets | `ipmi_<hardware group>` | `ipmi_up{collector}` for `bmc`, `ipmi`, `chassis` and `dcmi`; `ipmi_dcmi_power_consumption_watts`; `ipmi_chassis_power_state` | A mute BMC answers 200 with `ipmi_up` 0 on every collector and nothing else: `up` stays 1, as with the real remote exporter |
| slurm_exporter | `mg1:9341`, scraped every 30 s | `slurm_exporter` | `slurm_cpus_alloc`, `_idle`, `_total`; `slurm_gpus_alloc`, `_idle`, `_total`; `slurm_nodes_alloc`, `_idle`, `_mix`, `_down`, `_drain{partition}`; `slurm_node_cpu_total{node,status,partition}`; `slurm_node_drain_reason_info`, `slurm_node_drain_since_timestamp_seconds`; `slurm_jobs_pending`, `_running` | Never in the lab: mg1 does not die |
| Supervision exporter | `mg1:9810` | `bluebanquise_supervision` | The five metrics of the pack README | Never in the lab |

- **The values follow the world.**
  - Load, memory, temperature and BMC power come from `hostSample`, which feeds the browser's charts today.
  - GPU 2 of g042 reaches about 92 °C at the top of the GPU scenario's ramp, the temperature its alert text says, while the other GPUs stay under 80 °C.
  - Slurm states are `slurmHosts`' sinfo states.
- **The `Content-Type`.** The site answers with the text format's `Content-Type`, since Prometheus 3 fails a scrape without a valid one (its migration guide, "Scrape protocols", at v3.17.0).
- **Per-CPU series on login and service hosts only** (my call). The 12 login and service hosts serve `node_cpu_seconds_total{cpu,mode}` (`idle`, `user`, `system`, `iowait`, 64 CPUs each), so the CPU rules of the prod set are exercised. Compute and GPU nodes serve none:
  - per CPU they would add about 57 000 series;
  - full load is normal there, and `HostHighCpuLoad` would fire on every busy node. The reference proposal says CPU-load alerts must exclude compute nodes (section 9).
- **What the lab leaves out** (my call). The lab serves what BBUI reads, what the scenarios change, and what the copied prod rules need to see those changes. Filesystems, `timex` and `systemd` are left out; each is one view function when a scenario needs it.
- **About 38 000 series in all** (my estimate): about 25 per host for node, 20 per BMC, 10 per GPU host, 3000 for the CPUs, and the Slurm and Supervision series.

**The proposed label convention.** The render writes the file_sd targets. `instance` stays as the role renders it today (non-regression), and the inventory adds the rest:

| Target | `instance` | `host` | `fn` | `rack` | `cluster` |
|---|---|---|---|---|---|
| node, dcgm | `<host>:<port>`, as today | `<host>` | Its function group | Its rack | On every target |
| ipmi | `<host>-bmc`, the BMC name, as today | `<host>`, the host the BMC belongs to | The same | The same | Yes |
| slurm, supervision | `mg1:<port>` | None: they speak about other hosts | None | None | Yes |
| prometheus, alertmanager | `<host>:<port>`, as the role renders them: `prometheus:9090` and `alertmanager:9093` in the lab, where they run in containers of their own and `mg1` is the site | None | None | None | Yes |

- **The rule** (my call): `host` names the host a series is about. An exporter that reports on other hosts gets no `host` on its target. So the Supervision exporter keeps the `host` it exposes, with `honor_labels: false` everywhere.
- **`cluster`** is there because the prod rules aggregate by it and print it.
- **`rack`** comes from the simulator's inventory. Where a BlueBanquise inventory keeps racks is a question for the rewrite.
- **Job names** are the role's: `<group>_<exporter>`, `ipmi_<hardware group>`, `prometheus_master`, and the planned `alertmanager` job. The prod rules expect the last two.

**Prometheus** runs with `scrape_interval` 15s and `evaluation_interval` 15s, slurm_exporter at 30s, `honor_labels: false`, and a retention of 2 days in the demo (my call). It loads the rules of section 7 and sends to the lab's Alertmanager.

### 5. BlueBanquiseHostError

The maintainer decided that the lab proposes an export: the Supervision pack exposes its host states as metrics, and a rule turns them into the alert, which BBUI keeps with its inhibition by host down. I found that the export already exists upstream: `bluebanquise-supervision-exporter` (Constraints). So the lab proposes no new metric (my call):

- The site serves that exporter on `mg1:9810`, with its five metrics as the README defines them, from the world's Supervision state.
- The reference configuration proposes the rule, in its own group `bluebanquise`:

```yaml
- alert: BlueBanquiseHostError
  expr: bluebanquise_supervision_host_state{state="error"} == 1
  for: 1m
  labels:
    severity: critical
  annotations:
    summary: '{{ $labels.host }} is in error in Supervision'
```

- A host in maintenance is never `error` in the pack, so the rule never fires on one.
- The `for` of 1 minute keeps a scrape between two passes from making it flap (my call).
- The inhibition is in section 7.
- **The same group holds BBUI's recording rule,** which `docs/monitoring-requirements.md` left to confirm. It aggregates nothing, so `host` stays:

```yaml
- record: instance:node_memory_used:percent
  expr: 100 * (1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes)
```

### 6. Logs

**The site plays rsyslog on the management host** (maintainer: the loki role's path). It forwards everything the hosts "sent":

- every new line of `w.logs`, those of `genLogs` and the scenarios' lines;
- every new audit line of `w.journal`.

It sends them as RFC 5424 over TCP to `alloy:1514`, after each publish:

| Field | Host line | Audit line |
|---|---|---|
| HOSTNAME | The line's host | `mg1` |
| APP-NAME | The line's unit (`kernel`, `sshd`, `slurmd`…) | `bluebanquise-<pack>-api` |
| Severity | `info` 6, `warning` 4, `error` 3 | 6 |
| Facility | `kern` for `kernel`, `daemon` otherwise | `daemon` |
| TIMESTAMP | The line's world time | The line's world time |
| MSG | The text, then the line feed that ends rsyslog's template | `AUDIT user=…`, then the line feed |

- **Dead hosts send nothing.** The world already writes no line for a host that is off.
- **Framing.** Octet counting, as the loki role's rsyslog sends it. The builder checks it with the first line.
- **The audit `APP-NAME`.** `bluebanquise-<pack>-api`, confirmed. The pack roles' units run `/usr/sbin/bluebanquise-<pack>-api` with `StandardOutput=journal` and no `SyslogIdentifier=`. `webui_auth.audit` writes to stdout, so systemd tags the line with the program's name.

**Alloy** (`config.alloy`, rendered):

- `loki.source.syslog` listens on `0.0.0.0:1514`, over `tcp`, in `rfc5424`, with `labels = { job = "syslog" }`. Like the role, it leaves `use_incoming_timestamp` false, so Loki stores Alloy's receive time. In the lab the world runs on the real clock, so that time is within a second of the line's.
- A `loki.relabel` copies three labels, as the loki role names them:
  - `__syslog_message_hostname` to `host`;
  - `__syslog_message_app_name` to `app`;
  - `__syslog_message_severity` to `level`.

  The values stay Alloy's (`informational`, `warning`, `error`…), with no mapping (my call). BBUI maps them (section 8).
- **The proposed `fn` label.** The render writes one relabel rule per function group: `host` matching the group's host names sets `fn`. The loki role could render the same rules from the inventory's groups (section 9).
- `loki.write` pushes to `http://loki:3100/loki/api/v1/push`.

**Loki** runs as one binary, from the documentation's local example:

- a filesystem store with a `tsdb` index, schema `v13`, `auth_enabled: false`;
- a retention of 7 days in the demo, and `tmpfs` under `make lab-test` (my call);
- about 2,500 streams: the world's units give each host about five unit and level pairs. That is under the default limit of 5000, so the lab keeps the role's limits.

**The labels BBUI finds in the lab:**

| Label | Value | Origin |
|---|---|---|
| `job` | `syslog` | The loki role |
| `host` | The host name | The loki role |
| `app` | The program, `kernel` for the kernel | The loki role |
| `level` | Syslog's severity name, long (`informational`) | The loki role |
| `fn` | The function group | Proposed |
| `service_name` | The value of `app` | Loki 3, at ingestion |

### 7. Rules and Alertmanager

**The prod rules** (maintainer: unchanged, with their real delays):

- **Copied, with their source named** (maintainer). The lab takes only the generic rules it needs, as whole files, unchanged, into `lab/config/rules/prod/`. `SOURCE.md` next to them names the repository, the commits they came from (`00f2c49`, and for `slurm.yml` the commit that fixes its failure-rate rule, answer 11), the files, and the maintainer's authorization of this use. Their commented example links on `wiki.company.local` and `grafana.company.local` are copied too (answer 10). Nothing is fetched or cloned at run time, and the lab runs offline.
- **The files** are those whose metrics the lab serves: `up`, `cpu`, `memory`, `hwmon`, `ipmi_exporter`, `slurm` and `prometheus-alert` (my call). Domain files (storage arrays, cooling, specific hardware) and those whose exporter the lab does not simulate (`disk`, `ntp`, `process`, `node_exporter`, `smartctl`, `infiniband`…) are not copied.
- **What fires in the lab:**
  - `HostInstanceDown` after 5 minutes;
  - `HostSystemReboot` after a boot;
  - `IpmiExporterDown` (once per collector), `IpmiChassisPowerOff`;
  - `SlurmNodeCritical`, `SlurmNodeWarning`, `SlurmPartitionNodesDown`;
  - `HostOutOfMemory` on c288, warning and critical, after 5 minutes: the baseline holds c288 out of memory, at 3 % available;
  - the dead man switch, always.

  The CPU rules are evaluated on the login and service hosts (section 4). The others load and stay quiet until a scenario gives them a cause. Besides `HostOutOfMemory` on c288, no memory rule fires at rest: a full node keeps a quarter of its memory free, clear of `HostOutOfMemory` and `HostMemoryWillExhaustIn4Hours`. c288's memory holds one value, so `predict_linear` never falls on it and `HostMemoryWillExhaustIn4Hours` does not even go pending there, whenever Prometheus starts. With noise, a fresh Prometheus's first samples would tilt the line down at random, and the rule would fire on some starts.
- **Updating them** is copying the files again from a newer commit and changing `SOURCE.md`, in its own pull request.

**`bluebanquise.yml`,** the reference group of section 5, loads everywhere.

**`demo.yml`, the lab only** (maintainer: names that say demo, `demo="true"`, short delays). There are two per scenario, because each scenario shows two alerts (my call):

| Alert | Scenario, step | Expression | `for` | Severity |
|---|---|---|---|---|
| `DemoGPUThermalThrottling` | GPU, 1: GPU 2 overheats | `DCGM_FI_DEV_GPU_TEMP_CELSIUS > 85` | 20s | warning |
| `DemoGPUXidError` | GPU, 2: Xid 79 | `DCGM_FI_DEV_XID_ERROR != 0` | 10s | critical |
| `DemoHostDown` | Rack, 1: power lost | `up{job=~".+_node_exporter"} == 0` | 15s | critical |
| `DemoBMCDown` | Rack, 1: the BMCs go too | `ipmi_up{collector="bmc"} == 0` | 15s | warning |

Each carries `demo: "true"` and a `summary` like its browser counterpart. They also fire on the baseline's c212 (off) and c330 (mute BMC). The prod alerts fire too, later.

**Alertmanager.** The reference part is the `prometheus_server_alertmanager_raw_configuration` of section 9:

- **Route.** `group_by: [alertname, cluster, rack]`, so that one rack gives one notification, as the rack scenario says. The other timings are the role's defaults.
- **Inhibitions,** in `*_matchers` as the rewrite plans:

```yaml
inhibit_rules:
  # The role's default, rewritten in matchers, with the host added.
  - source_matchers: [severity="critical"]
    target_matchers: [severity="warning"]
    equal: [alertname, cluster, service, host]
  # What BBUI expects: a host down inhibits its error and its BMC.
  - source_matchers: [alertname="HostInstanceDown", job=~".+_node_exporter", host=~".+"]
    target_matchers: [alertname=~"BlueBanquiseHostError|IpmiExporterDown"]
    equal: [host]
```

- **`host` in the default rule's `equal`** (maintainer, answer 12). The role's default compares no host, so a critical alert on one host mutes the warning of the same alert on every host of the cluster. With `host`, it mutes the warning on its own host only. L5 proposes this fix to the collection.
- **`host=~".+"` on the source** is a guard (my call). A missing label equals an empty one, so without it, a site with no `host` label would let any down node inhibit every `IpmiExporterDown` that has no `host`.
- **Lab-only parts,** added by the render to the reference:
  - `DemoHostDown` inhibits `BlueBanquiseHostError`, `IpmiExporterDown` and `DemoBMCDown` on the same host, as the browser's `NodeDown` inhibits `NodeBMCUnreachable`: a rack that loses power gives one notification (my call);
  - the receiver: a webhook to `http://site:8081/lab/api/alertmanager`;
  - `group_wait` 45s, one scrape plus one evaluation, so that the 32 alerts of a rack land in one notification;
  - `group_interval` 1m (my call).

### 8. What the lab asks of BBUI: tolerance settings for the sources spec

The maintainer chose "BBUI tolerant, the lab proposes". These requests go to the sources spec, which owns their names, validation and screens. They are site settings: the deployed `config.json`, and the admin's overrides from S6.

| Setting (proposed name) | Default | The lab sets | Why |
|---|---|---|---|
| `hosts.labels` | `["host", "node"]` | The default | The host of an alert or a series is the first of these labels present, else `instance` without its `:<port>`. `host` and `instance` are the maintainer's; `node` is my call: the Slurm node alerts name the node in `node` and the manager in `instance` |
| `logs.selector` | `{job="syslog"}` | The default | The loki role's static label |
| `logs.labels.host`, `.unit`, `.level` | `host`, `app`, `level` | The defaults | The loki role's labels |
| `logs.labels.group` | None: BBUI filters a group by its hosts | `fn` | The proposed label |
| `alerts.hostDown` | `alertname="NodeDown"` | `alertname=~"HostInstanceDown\|DemoHostDown", job=~".+_node_exporter"` | The key alert of the Operations cause order, rack naming and inhibition text |
| `alerts.bmcDown` | `alertname="NodeBMCUnreachable"` | `alertname=~"IpmiExporterDown\|DemoBMCDown"` | The same |
| `alerts.ignore` | None | `alertname="PrometheusAlertmanagerE2eDeadManSwitch"` | The dead man switch fires forever at `critical` (my call) |

The sources spec has decided these settings (its sections 5, 6 and 8) and adds `hosts.bmcName` and `alerts.clusterWide`. Where the two differ, the sources spec is right.

- **Reading levels.** BBUI reads `level` with syslog's names, long or short, as its three levels:
  - `error`: `emergency`, `alert`, `critical`, `error`, and `emerg`, `crit`, `err`;
  - `warning`: `warning`, `warn`;
  - `info`: `notice`, `informational`, `info`, `debug`.

  A level filter becomes the matching names.
- **Reading lines.** A line in Loki ends with the line feed of rsyslog's template: rsyslog counts it in the octet-counted frame, and go-syslog's RFC 5424 parser keeps it. BBUI drops one trailing line feed.
- **Host queries.** A host's chart matches a series that names it by either rule of `hosts.labels`. The PromQL is the sources spec's.
- **The audit query** becomes `{<selector>, <unit label>=~"bluebanquise-.*-api"} |= "AUDIT"`.
- **The defaults** (my call):
  - **Logs follow the shipped loki role** (`job="syslog"`, `host`, `app`, `level`), because that is what a BlueBanquise site has today, as the maintainer chose. The in-browser demo's Loki wire and its LogQL follow, in the PR that changes these defaults.
  - **The alert defaults keep today's names,** because no shipped rule names a host down (`Exporter_down` fires for any exporter). The lab proves the setting path.
  - **When the rewrite decides,** the defaults follow it, and only the lab's configuration and BBUI's defaults change (maintainer).

### 9. The reference configuration

**Written as inventory variables** (my call, from the brainstorm). It lives in `lab/reference/inventory/group_vars/all/`, in `prometheus.yml`, `prometheus_alerts.yml`, `alertmanager.yml` and `loki.yml`. The render reads them, with the simulator's inventory for the groups, hosts, racks and BMC names, and writes `lab/.render/`. What these four files cover, the containers take from the render only. Loki, Apache, BBUI and Grafana also mount files of their own from `lab/config/`: `loki.yml`, `apache/`, `bbui/` and Grafana's data sources.

| Lab file (rendered) | Inventory variable today | Planned or proposed successor | Status |
|---|---|---|---|
| `prometheus.yml`, `global` | `prometheus_server_configuration_global` | The same | Exists |
| Jobs `<group>_node_exporter`, `fn_gpu_dcgm_exporter` | `prometheus_exporters_groups_to_scrape` | The same | Exists |
| Jobs `ipmi_<hardware group>` | `prometheus_ipmi_scrape_hardware_groups`, `prometheus_server_ipmi_exporter_host` | Plus `prometheus_ipmi_collectors: [bmc, ipmi, chassis, dcmi]` | Planned |
| Jobs `slurm_exporter`, `bluebanquise_supervision` | `prometheus_exporters_to_scrape` | The same | Exists |
| Jobs `prometheus_master`, `alertmanager` | The role (the first one) | `prometheus_server_scrape_alertmanager: true` | Planned |
| `targets/<job>/bb_targets.yml` | None (`static_configs`) | `prometheus_server_scrape_mode: file_sd` | Planned |
| `cluster` on every target | None | `prometheus_additional_labels: { cluster: … }` | Planned |
| `host`, `fn`, `rack` per target | None | `prometheus_target_inventory_labels: [host, fn, rack]`, default `[]` | Proposed, new |
| `rules/prod/*.yml`, copied from the alerts repository at `00f2c49`, `slurm.yml` at the commit that fixes it | `prometheus_server_additional_alerts`, default `[]` (the role ships `general.yml`, `ipmi_exporter.yml` and `node_exporter.yml`) | The same variable, with the alerts repository's generic files in the role | Planned |
| `rules/bluebanquise.yml` | `prometheus_server_custom_alerts` | A `bluebanquise` file in the role, or `prometheus_server_custom_alerts_dir` | Proposed |
| `alertmanager.yml` | `prometheus_server_alertmanager_raw_configuration` | The same, in `*_matchers` | Exists; the inhibition is proposed |
| `config.alloy` listener, `job`, `host`, `app`, `level` | The loki role (`loki_syslog_ip`, `loki_syslog_port`) | The same | Exists |
| `config.alloy` `fn` rules | None | `loki_group_label: fn`: the role renders one rule per function group | Proposed, new |
| `lab/config/loki.yml`, the role's render written once by hand: the lab proposes nothing there | The loki role (`loki_retention_period`…) | The same | Exists |
| `demo.yml`, the webhook receiver, the demo inhibition | None | None: lab only | Lab |
| BBUI's tolerance settings | None | `bluebanquise_ui_env` of the `bluebanquise_ui` role (store spec, section 13) | With S8 |

**How it feeds the rewrite:**

- **Each proposal becomes an item for the rewrite's PR that owns it:** the inventory labels (labels and file_sd), the inhibition (Alertmanager), the `bluebanquise` group and the choice of alert files (alerts), and the `fn` label (the loki role). `lab/reference/README.md` holds the table above with the reasoning.
- **CPU-load alerts must exclude compute nodes,** where full load is normal: `HostHighCpuLoad` (CPU use above 85 %) would otherwise fire on every busy node, and `HostSystemSaturation` on every node whose load reaches twice its core count. With the proposed `fn` label, the collection's copy of `cpu.yml` can select the hosts it watches (for example `fn!~"fn_compute|fn_gpu"`) inside its recording rules, which keep neither `host` nor `fn`. The lab's copy stays unchanged: it gets no compute-node CPU series (section 4).
- **Non-regression.** `instance` and the job names do not change, by the rewrite's own rule. Every proposal is off by default but one: the inhibition adds `host` to the `equal` of the role's default rule. It changes nothing where alerts carry no `host`, which holds for every alert file the role ships, but it is a change of the role's default, and the Alertmanager PR says so.
- **The lab becomes the rewrite's test bench.** Once the role can render file_sd, the role's render of the lab inventory should equal `lab/.render/`. The lab then swaps its script for the role's output (my call, for later).
- **When the rewrite decides** names and labels, only `lab/reference/` and BBUI's defaults change (maintainer).
- **The floor versions** (my call). `make lab-check` also runs `promtool` 2.55 and `amtool` 0.28, the floor the rewrite targets, on the reference files.

### 10. The control page and its API

**The site serves them** on port 8081, under `/lab/`, behind Apache (maintainer: in another tab; the tests use the same API).

- **There is no login** (my call): the demo publishes on `127.0.0.1` only, and `make lab-test` runs on a private network.
- **Writes are JSON or nothing,** 415 otherwise, as in the packs.

| Call | Body | Answer |
|---|---|---|
| `GET /lab/api/state` | | The world clock (`now`, `run_start`, `seed`, `tick_lag_ms`), the Director's state (`scenario`, `step`, `auto`, `error`), its autoplay interval (`autoplay_ms`), `operation_frozen` |
| `GET /lab/api/scenarios` | | Each scenario: `id`, `title`, `desc`, its steps: `label`, `view` as a BBUI path under `/webui/bbui/`, `expect` (what must appear once the step has run, one sentence) and `alert` (the alert the step makes fire, `{ name, hosts }` with `hosts` a node set, or null) |
| `GET /lab/api/step/alert` | | The `scenario` and `step` of the Director, and the live state of the alert of the step last run, or null when that step names none: its rule's `for`, how many of its hosts have it pending and firing, and the seconds left before the first pending one fires. Read from Prometheus's `/api/v1/rules`, with an `error` when Prometheus does not answer or has no rule of that name |
| `GET /lab/api/links` | | The published URLs of Grafana, Prometheus and Alertmanager, each null when the profile publishes none (the test profile) |
| `POST /lab/api/scenario` | `{ "id": "gpu" }` | Selects it, back at its first step |
| `POST /lab/api/scenario/next` | `{}` | Runs the next step. 409 with the Director's `error` when a pack refused it |
| `POST /lab/api/scenario/autoplay` | `{ "on": true }` | Autoplay, one step every 45 s |
| `POST /lab/api/operation/freeze` | `{ "on": true }` | The Operation worker reads nothing, and its data ages |
| `POST /lab/api/reset` | `{}` | A new world from the seed. The tools keep their data: Prometheus history, Loki lines, silences, BBUI's store |
| `GET /lab/api/health` | | 200, or 503 with each failing part: the site ticking (lag below 2 s), Prometheus ready with every target scraped once (c212 is off at the baseline, so its targets stay down) and every rule healthy, Alertmanager ready, Loki ready with a line received in the last minute, Alloy ready, BBUI's `/readyz` at 200, and the prod rules loaded |
| `GET /lab/api/proposed` | | `{ "on": true }` when the site answers with what BBUI proposes upstream: the federator's `groups` and Supervision's two configuration routes |
| `POST /lab/api/proposed` | `{ "on": false }` | Switches it, off for today's packs. `LAB_PROPOSED=0` sets it off at the site's start, and a reset leaves it as it is |
| `GET /lab/api/expected` | | The world's view by the lab's predicate (section 2): hosts that do not answer, mute BMCs, Supervision errors |
| `GET /lab/api/notifications` | | The last 100 notifications Alertmanager sent, newest first |
| `POST /lab/api/alertmanager` | Alertmanager's webhook body | 200. The lab's receiver |

- **The clock can only be read.** The world cannot be sped up, paused or moved (Out of scope).
- **A clean slate** is `make lab-clean` then `make lab-up`.
- **The alert's state comes from the rules API** (Prometheus HTTP API, checked 2026-12-21). `/api/v1/rules?type=alert&rule_name[]=<name>` gives each rule's `for` as `duration`, in seconds, and its active alerts with their `labels`, `state` (`pending` or `firing`) and `activeAt`. `/api/v1/alerts` gives the alerts without the `for`, so it cannot tell the time left. A host counts when an alert of that rule carries its name in `host`; an alert without `host` counts for none.

**What each step says** (maintainer, answers 15 and 16). Each step of `src/sim/scenarios.ts` gains `expect`, next to `label` and `view`: a sentence of what must appear once the step has run, and the lab alert the step makes fire, by its rule's name and its hosts, when it makes one fire. A step that only resolves alerts, or that changes nothing a rule reads, names none. The sentences name the lab's alerts (`DemoGPUXidError`, not the browser's `GPUXidError`) and hold in BBUI as in Alertmanager or Grafana. One source: the page and `make lab-scenario` read them from the control API. BBUI's Director panel does not show them, and the browser demo does not change. A test checks that every step has its sentence, and that every alert a step names is an alerting rule the render loads.

**The page** is a demo remote: the presenter keeps it beside BBUI, in a narrow window or a tab, and drives the scenario from it (maintainer, answer 14). It is one static HTML file, `lab/site/control/index.html`, with its style and its script in files of their own next to it, no framework and no inline script or style, so that a strict CSP holds (my call). The site serves those files under `/lab/`, with that CSP. The mockup is `mockup/lab-control-page.html`. Dark only (maintainer, answer 17), one column at most 640 px wide, from the top:

- **The lab's health,** one light per part and a word for the whole, and the world clock with its lag.
- **The scenario's title and where it is:** "Step 3 of 8". Until a first step has run, a line under it says that the cluster is not all green: some hosts are already in error or in maintenance.
- **The step last run,** in a card: its label; its view as a link into BBUI, which has no Director to follow in live mode (my call), and whose pages say "Not connected yet" until BBUI reads their source: until then the alert's state and the tools show the step; what must appear; and, when the step names an alert, that alert's state, read by the site from Prometheus: pending with the rule's `for` and the seconds left, with a bar of the time gone, then firing, and how many of its hosts when it names several.
- **Next step,** the largest button, then the label of the step that comes after it.
- **Autoplay** (one step every 45 s) and **Back to the start** (the same scenario selected again).
- **The last notification** Alertmanager sent.
- **The lab's settings, folded:** the scenario choice, the Operation freeze, Reset, and the links to Grafana, Prometheus and Alertmanager that `GET /lab/api/links` gives.

The page reads the API again after each of its writes, and every second (the health and the notifications every five), so two pages, or a page and `make lab-scenario`, never disagree for long. A refused write shows the API's error. Its copy is in English, as BBUI's.

BBUI itself gains nothing.

### 11. Profiles

| | Test (`make lab-test`) | Demo (`make lab-up`) |
|---|---|---|
| Services | site, apache, prometheus, alertmanager, loki, alloy, bbui, the two test runners (Vitest, then Playwright for the pages in a browser) | The same, with grafana and without the runners |
| Ports | None | `127.0.0.1` only (section 1) |
| Data | `tmpfs` | Named volumes: `lab-down` keeps them, `lab-clean` drops them |
| Ready | Health 200 within 60 s on a workstation | The same |

- **Compose files.** `lab/compose.yml` is the base, with no ports. `lab/compose.test.yml` adds `tmpfs` and the two runners; `lab/compose.demo.yml` adds the ports, the named volumes (`prometheus`, `alertmanager`, `loki`, `grafana`) and Grafana. Only the demo loads that file, so Grafana needs no compose profile (corrected while planning L4). `make` picks the files (my call).
- **Grafana** (demo only) provisions three data sources from `lab/config/grafana/provisioning/datasources/lab.yml` (Grafana's provisioning and Alertmanager data source pages, checked 2026-12-21): `type: prometheus`, `type: loki`, and `type: alertmanager` with `jsonData.implementation: prometheus` and `handleGrafanaManagedAlerts: false`, each with `access: proxy`, a fixed `uid` and the tool's address on the lab's network. Prometheus is the default.
- **Grafana opens without a login** (my call): anonymous access with the `Editor` role, which Explore needs, and the login form off. It publishes on `127.0.0.1` only, as the control page, and it sends no usage report and checks no update, as the lab runs offline.
- **Fast to start** (maintainer: the lab runs locally and often). The images are pinned and pulled once. The site's image and BBUI's rebuild only when their sources change, through the build cache. The test profile has no Grafana and starts on empty `tmpfs`. A 15-second scrape puts every target up on its first pass.
- **Memory limits** on every service keep a runaway one from taking the workstation. The builder sets them after measuring with `docker stats` (my call).

### 12. Make targets and the lock

| Target | Does |
|---|---|
| `lab-render` | Reference variables and simulator inventory to `lab/.render/`: targets, network aliases, `prometheus.yml`, rules, `alertmanager.yml`, `config.alloy`. It runs in the dev image |
| `lab-check` | `lab-render`, the images, `promtool check config` and `check rules`, `amtool check-config`, `alloy validate`, `loki -verify-config`, each in its pinned image, and the floor versions of section 9 |
| `lab-up` | `lab-render`, the images, `compose up` with the demo profile, then restarts BBUI, which reads its template once, waits for `/lab/api/health` and prints the URLs. In L1, before the render and the health page exist, the demo file publishes Apache only and `lab-up` waits on the compose healthchecks |
| `lab-down` | Stops the lab, volumes kept |
| `lab-clean` | Stops it, drops the volumes and `lab/.render/` |
| `lab-test` | The test profile under its own project name, the quick tests from a runner container on the network, then those in a browser from a second one, even when the first failed, then down whatever the result. Exit code of the first that failed. About two minutes |
| `lab-test-slow` | The same with the slow tests: the scenarios that wait for the rules' real `for` and `group_wait` (maintainer, answer 13) |
| `clean-lab-image` | Removes this worktree's two images, the site's and BBUI's |
| `lab-scenario S=gpu\|rack\|plan [AUTO=1]` | Selects the scenario unless it is the one selected, then runs its next step, or turns autoplay on, through the control API. It prints the step and what must appear. It runs in the site's container, so the host needs no HTTP client |
| `lab-reset` | `POST /lab/api/reset`, from the site's container |
| `lab-logs` | Follows the site's log from its last 100 lines: audit lines, errors |

**Projects and the lock** (my call):

- **The demo lab is one per machine.** Its project is `bbui-lab`. `make lab-up` refuses when a lab started from another worktree runs, and names that worktree; each container carries the label `org.bluebanquise-ui.lab.worktree`.
- **`lab-test` uses its own project,** `bbui-lab-test-<8 hex of the worktree path>`, so it never touches the demo.
- **`lab-test`, `lab-test-slow`, `test-e2e` and `test-e2e-image` take the shared e2e lock,** `flock /tmp/bbui-e2e.lock`. Two of them never run at once on one machine, and a second one waits with a message. `flock` comes from util-linux: the README lists it next to docker, make and git for these targets (maintainer).

**No CI job** (maintainer). The lab is a proof of concept and runs on a workstation. `make check` stays the gate of a pull request. If the lab moves to the maintainer's own Git server and CI runner, a job there runs `make lab-check lab-test`.

### 13. What this spec changes elsewhere

1. **The store spec.** `server/auth/` (users files, hashes, levels, 401, 403 and 415, audit line format) lands with the lab's first PR as shared code, used first by the simulated packs, then by BBUI's live mode, which the sources spec builds before S3 (corrected while building live mode). Section "Delivery" says what S3 keeps.
2. **`docs/monitoring-requirements.md`** gains, with L5:
   - the label convention;
   - `DCGM_FI_DEV_GPU_TEMP_CELSIUS` in dcgm-exporter 4.10;
   - the Supervision exporter as the source of `BlueBanquiseHostError`;
   - the definition of `instance:node_memory_used:percent`;
   - a column with the lab's alert for each alert BBUI expects.
3. **The sources spec,** to be written, takes section 8 as requirements, and settles Loki tail: polling through the relay, or a WebSocket.
4. **The simulator:**
   - `src/sim/drive.ts`;
   - the autoplay interval as an argument of `createDirector`;
   - each scenario step's `expect`, read by the lab only (section 10);
   - `upAt` and `xid` (the browser's `derivedAlerts` stays as it is);
   - `src/sim/serialize/exporters.ts`.

   The browser demo does not change.

## Tests

**Unit tests, in `make check`:**

- **Exporter views:**
  - an off host and a host booting do not answer, while the browser's `derivedAlerts` still ignores a boot;
  - login and service hosts serve per-CPU series, compute and GPU nodes none;
  - a mute BMC gives `ipmi_up` 0 on every collector and nothing else;
  - the values follow the world (load, temperature, GPU 2 heat, Xid, Slurm states, Supervision states);
  - after 1000 scrapes at random times, the world's random sequence is where it was.
- **The drive refactor:** `index.test.ts` unchanged, plus catch-up and jump cases on `drive.ts`.
- **`server/auth/`:** the store spec's cases (its "Logins"), run against the Werkzeug fixtures.
- **The render:**
  - one target per host and per exporter, with `instance`, `host`, `fn`, `rack` and `cluster` as section 4 says;
  - the IPMI parameters;
  - the alias list;
  - the Alloy `fn` rules give every host exactly one group;
  - the reference alertmanager plus the lab parts.
- **Syslog:** the RFC 5424 bytes of a host line and of an audit line.
- **Control API:** 415, 409 on a step a pack refused, and the webhook stored. With L4: `step/alert` against a stand-in Prometheus (pending, firing, other hosts, no `host`, the errors and a mute Prometheus), `links`, and the page's files with their CSP.
- **The steps' `expect`:** every step has its sentence, each alert's hosts are in the inventory, and every alert named is a rule the render loads.
- **The page:** its view functions, and its drawing and writes in jsdom against a stand-in API.

**Lab tests.** Each one waits on a condition, with a deadline taken from the rule's `for` plus one scrape, one evaluation and `group_wait`. None sleeps. They run at two levels (maintainer, answer 13):

- **`make lab-test`, quick:** tests 1, 4, 5, 6, 7 and 10. They wait on scrapes, rule evaluations, log lines and pack jobs only, so the lab is up and checked in about two minutes.
- **`make lab-test-slow`:** tests 2, 3, 8, 9 and 11. Each waits for an alert to fire, through its rule's `for`, or for a notification, through `group_wait`.

1. **The chain is up.**
   - Health answers 200.
   - Prometheus has 488 node, 64 dcgm and 488 IPMI targets, plus Slurm, Supervision, Prometheus and Alertmanager.
   - `up` is 0 on exactly the hosts the world says down: c212 at the baseline.
2. **An alert travels the real chain.** Rack scenario, step 1:
   - Alertmanager holds `DemoHostDown` firing for exactly `c[129-160]`, with `rack="r05"` and `demo="true"`.
   - Their `BlueBanquiseHostError` and `DemoBMCDown` alerts are inhibited by them.
   - The webhook receives exactly one notification about rack r05: `alertname=DemoHostDown`, with all 32.
   - After step 3, power back, they resolve, and `HostSystemReboot` fires for the rebooted hosts when the prod rules are loaded.
3. **A dead BMC.** On c330:
   - `ipmi_up` is 0 on every collector while its node target is up;
   - `DemoBMCDown` fires and `DemoHostDown` does not.
4. **Logs arrive with their labels.**
   - GPU scenario, steps 1 and 2: Loki returns the Xid line for `{job="syslog", host="g042", app="kernel", fn="fn_gpu"}`, with `level="error"`.
   - A pack write's audit line arrives with `host="mg1"` and `app="bluebanquise-supervision-api"`.
5. **The packs refuse a bad login,** through Apache:
   - without credentials: 401 with the realm;
   - with a wrong password: 401 (the timing of an unknown user is a unit test, not a lab test);
   - a viewer: 200 on `api/summary`, 403 on `api/hosts`, and 403 on a write, with a `refused` audit line;
   - an operator's write sent as a form: 415, with a `refused` audit line;
   - the same write in JSON: 202, then the job ends `success`, and `api/hosts/<host>` shows the change.

   In L1 the `refused` audit lines reach only the site's stdout, which the runner cannot read: unit tests on the same handler cover them, and the lab checks them through Loki from L3.
6. **The summary contract.** Every pack's `api/summary` has the shape of the federator README's example: contract 1 and every field.
7. **The prod rules.** `/api/v1/rules` lists the groups of the copied files, and no rule is unhealthy after two evaluations. The CPU rules have data for the login and service hosts. `HostOutOfMemory` is pending or firing, warning and critical, on c288 alone.
8. **The world and the chain agree.** The hosts that do not answer by `/lab/api/expected`, the lab's predicate, are the hosts with `DemoHostDown` firing, once its `for` has passed.
9. **The default inhibition holds per host** (maintainer, answer 12). A critical alert on one host mutes the warning of the same alert on that host, not on another. The test posts its own alerts to Alertmanager: no copied rule gives two severities of one alert on two hosts within minutes.
10. **The control page and the step's alert** (L4). The page answers through Apache with its CSP. After the GPU scenario's second step, `step/alert` gives `DemoGPUXidError` pending on g042, with its `for` of 10 s and the seconds left.
11. **The baseline's host out of memory.** `HostOutOfMemory` fires, warning and critical, on c288 and on no other host, once its `for` of 5 minutes has passed.

**Owned by other specs, run against the lab:**

- **The sources spec:** its normalizers read the lab's real answers:
  - alert hosts from `host`, from `node` and from the `instance` fallback;
  - Loki read with the settings of section 8;
  - host charts;
  - 401 in live mode, and the relay by level (corrected while building live mode).
- **The store spec** (its "Tests"):
  - a note that survives a restart (S4);
  - the worker drains through the Slurm pack as `bbui`, with its audit line (S5);
  - the rack scenario's 32 alert occurrences recorded in the alert history (S7);
  - BBUI's summary contract (S8).

## Files

| File | Content |
|---|---|
| `lab/compose.yml`, `compose.test.yml`, `compose.demo.yml` | The services, limits, profiles |
| `lab/site/main.ts`, `lab/site/http/`, `lab/site/syslog.ts`, `lab/site/control/`, `lab/site/step-alert.ts`, `lab/site/links.ts`, `lab/site/cli.ts` | The entry and its clock, the packs, the exporters, slurmrestd, the control API and page, the syslog sender, the step's alert read from Prometheus, the published links, the `scenario` and `reset` commands |
| `mockup/lab-control-page.html` | The control page's mockup (section 10) |
| `lab/site/Dockerfile`, `vite.lab.config.ts` | The site's image and build, output `dist-lab/` |
| `lab/render/` | The render: reference variables and simulator inventory to `lab/.render/` |
| `lab/reference/inventory/group_vars/all/*.yml`, `lab/reference/README.md` | The reference configuration and its proposal |
| `lab/config/demo.yml`, `lab/config/apache/`, `lab/config/loki.yml`, `lab/config/grafana/`, `lab/config/bbui/config.json.template` | Lab-only configuration |
| `lab/users/users.yml`, `lab/users/users.d/` | The lab's accounts |
| `lab/config/rules/prod/*.yml`, `lab/config/rules/prod/SOURCE.md` | The copied prod rules, their repository, commit and authorization |
| `lab/tests/` | The lab tests, run from the runner container, and `lab/tests/browser/`, run from the Playwright one |
| `src/sim/drive.ts`, `src/sim/serialize/exporters.ts` | The catch-up, the exporter views |
| `src/sim/scenarios.ts` | Each step's `expect` (section 10) |
| `server/auth/` | The packs' login rules, shared with BBUI's live mode |
| `.gitignore`, `.dockerignore`, `eslint.config.js` | `lab/.render/` and `dist-lab/` |
| `Makefile` | The `lab-*` targets and the lock |
| `docs/monitoring-requirements.md`, `README.md` | Section 13 and the section below |

## The README

A section "The lab", after "Development", which holds the targets (the README has no "Running BBUI on a cluster" section; corrected while planning L4):

- what the lab is, and that it is for development, local tests and demos, never for a site;
- `make lab-up`, the URLs on `127.0.0.1`, `make lab-down` and `lab-clean`;
- the lab's users and their passwords;
- driving a scenario from the control page or with `make lab-scenario`;
- the prod rules: copied from the alerts repository at a named commit, with the maintainer's authorization;
- the profiles, the memory the lab needs, and that it never uses port 8080;
- the health page, for when something is not up;
- a pointer to `lab/reference/README.md`.

## Delivery

The lab comes after S1 and S2 of the store spec, and before the sources spec and S3 to S8 (maintainer). L1 needs S1 only. Each pull request leaves a working app and adds no code without a user. Its own lab tests use what it adds, and the sources' builder uses it next.

| PR | Title | Content | Needs |
|---|---|---|---|
| L1 | `feat(lab): a simulated site that serves the packs` | `src/sim/drive.ts`, with `index.ts` on it; `server/auth/`; the site with the packs' routes and writes, and slurmrestd; `vite.lab.config.ts` and the image; Apache; the users files; the base and test compose files, and a first demo file that publishes Apache only; `lab-up`, `-down`, `-clean`, `-test`; the e2e lock; tests 5 and 6 | S1 merged: the SSR build and the Node runtime image |
| L2 | `feat(lab): exporters, Prometheus and Alertmanager` | `upAt`, `xid`, the lab's predicate; the exporter views and the `Host` dispatch; the render (targets, aliases, `prometheus.yml`, `alertmanager.yml`) from `lab/reference/`; the copied prod rules and `SOURCE.md`; `bluebanquise.yml`, `demo.yml`; the webhook receiver; the control API; `lab-check`; `lab-test-slow`; tests 1 to 3, 7, 8 and 9 | L1, and for `slurm.yml` the alerts repository's fix (answer 11) |
| L3 | `feat(lab): logs through Alloy to Loki` | The syslog sender; `config.alloy` with the `fn` rules; Loki; the health page's log check; test 4 | L2 |
| L4 | `feat(lab): the control page and the demo profile` | Each step's `expect`; the page and `GET /lab/api/step/alert` and `/links`; Grafana and its data sources; the published ports and the named volumes; `lab-scenario`, `-reset`, `-logs`; the memory limits measured again; the README section | L2, L3 |
| L5 | `docs(lab): propose the reference monitoring configuration` | `lab/reference/README.md` with the mapping table and the proposals; `docs/monitoring-requirements.md` | L2, L3 |

- L4 and L5 can be built alongside each other.
- **BBUI joins the lab** in the first PR that gives BBUI a live mode, which is the first of the sources spec. That PR adds the `bbui` service, its `config.json` template and its readiness in the health check. The template holds the name and the links; each setting of section 8 joins it with the pull request that reads it, since the UI warns about a key it does not know (corrected while building live mode).
- S2 does not touch the lab and can land at any time.
- **What this changes in S3** (my call). The Basic-login code arrives with L1 as shared code in `server/auth/`: users files, Werkzeug hashes, levels, the 401, 403 and 415 answers, and the audit line format, with their tests and fixtures. S3 no longer builds them. The first pull request of the sources spec uses them in BBUI's server, so S3 does not build these either (corrected while building live mode):
  - `BBUI_MODE=live`, with the login guarding pages and API under the base path;
  - the 5-minute login cache, emptied when a users file changes;
  - `/me` and the user menu;
  - BBUI's own audit lines (`pack="bbui"`) through the shared format, for refused writes.

  S3 keeps `last_visit` in `/me`, the database, the migrations, `/status`, `hash-password` on the shared hashing, and `backup`.

## Left to the builder

- How the site tells hosts apart by `Host`, and closes a dead host's connection.
- Network aliases, or `extra_hosts`, if about 500 aliases misbehave. Test 1 decides.
- The exact values of the exporter views, within section 4.
- The control page's look, within the mockup.
- The lab tests' runner: Vitest in the Node environment. Playwright runs the tests that need a browser (settled while building live mode).
- The memory limits, after measuring.
- Keeping the floor-version check of `lab-check` if it costs more than a minute.
- The copy of messages not fixed above.

## My calls

From the brainstorm, kept: the lab lives in this repository under `lab/` with `make lab-*` targets; it keeps the 488 hosts; Grafana runs in the demo profile only; the reference files are BlueBanquise inventory variables. Mine:

1. One host-name listener per kind of exporter. Docker resolves every host name to the site, and the site dispatches on `Host`.
2. The catch-up moves to `src/sim/drive.ts`, pure, called by `index.ts` and the lab entry with their own clock.
3. In the lab, autoplay waits 45 s between steps, through an argument of `createDirector`.
4. The world gains `upAt` and a per-GPU `xid`. A booting host does not answer in the lab's exporter views, and its slurmd does not answer Slurm; the browser's `NodeDown` ignores a boot. The expected-state API follows the lab's predicate.
5. The exporter views take their noise from the hash, never from `w.rand`.
6. The lab does without the fixed alerts of the browser baseline and the silence on svc4.
7. No per-CPU series on compute and GPU nodes. Login and service hosts serve them, so the CPU rules are exercised. The reference proposal says CPU-load alerts must exclude compute nodes, where full load is normal. No filesystem, `timex` or `systemd` series.
8. `host` names the host a series is about. `instance` stays as the role renders it, and the IPMI `instance` stays the BMC name. Cluster-level exporters get no `host`. `honor_labels` stays false.
9. The proposed per-target labels are `host`, `fn` and `rack`, through a new `prometheus_target_inventory_labels`, plus `cluster`.
10. No new Supervision metric: the existing exporter, and the rule `BlueBanquiseHostError` with `for: 1m`.
11. BBUI's recording rule `instance:node_memory_used:percent` is in the reference group.
12. The site sends syslog with the world's times. Alloy, as the loki role sets it, stores its receive time and does not map severities.
13. The proposed log label `fn` is rendered as one Alloy rule per function group.
14. The copied prod rules are whole files, unchanged, of the domains the lab feeds: `up`, `cpu`, `memory`, `hwmon`, `ipmi_exporter`, `slurm` and `prometheus-alert`.
15. There are two demo alerts per scenario.
16. In the lab, `DemoHostDown` inhibits `BlueBanquiseHostError`, `IpmiExporterDown` and `DemoBMCDown` on the same host, as the browser does with `NodeDown` and `NodeBMCUnreachable`: one notification per rack. The reference inhibition's source carries a `host=~".+"` guard. The lab's `group_wait` is 45 s and its `group_interval` 1m. The lab's receiver is a webhook to the site.
17. BBUI reads the host of an alert or a series from an ordered label list, `host`, then `node`, then `instance` without its port: the defaults of `hosts.labels`.
18. The log label defaults follow the shipped loki role (`job="syslog"`, `host`, `app`, `level`), as the maintainer chose. The in-browser demo's Loki wire and LogQL follow, in the PR that changes them. The alert defaults keep today's names, and `alerts.ignore` is added.
19. The control API has no login. The page is one static HTML file, with its style and script files next to it. A step's view is a link into BBUI.
20. Reset renews the world, not the tools.
21. Ports 18080, 18300, 19090 and 19093, on `127.0.0.1`, demo only.
22. The profiles are compose override files picked by `make`. Every service has a memory limit, set after measuring.
23. One demo lab per machine. `lab-test` uses its own project. `lab-test`, `lab-test-slow`, `test-e2e` and `test-e2e-image` share the lock `/tmp/bbui-e2e.lock`.
24. The Basic-login code (users files, hashes, levels, audit lines) moves into L1 as shared code in `server/auth/`, used by the simulated packs and by BBUI's live mode, which the sources spec builds before S3 (section "Delivery") (corrected while building live mode).
25. The site's image is built locally, never published, and kept out of `pnpm build`.
26. Prometheus keeps 2 days and Loki 7 days in the demo. The test profile uses `tmpfs`.
27. `lab-check` also checks the reference files with `promtool` 2.55 and `amtool` 0.28.
28. No Grafana dashboards, data sources only.
29. Before S4, the Director's store writes stay in the world. From S4, they go to BBUI's API as `jdoe`.
30. The slurmrestd stand-in checks the JWT header pair against a lab token. The sources spec has settled on that pair (corrected while building live mode).
31. The page's settings are folded under its main column, and Back to the start selects the same scenario again.
32. The time left on a pending alert comes from Prometheus's rules API, the only one that gives the rule's `for`.
33. `GET /lab/api/links` gives the published URLs, which the demo's compose file sets on the site.
34. Grafana opens without a login, as an anonymous `Editor`, on `127.0.0.1` only, and calls nothing outside the lab.
35. `make lab-scenario` and `make lab-reset` run the site's own command in its container: the host keeps needing only docker, make, git and flock.

## The maintainer's answers (2026-12-16)

1. The lab serves building the sources and S3 to S8, automated tests (local for now, answer 9), a realistic demo driven live with real alerts, and the reference monitoring configuration for sites.
2. BBUI is tolerant, and the lab proposes. BBUI reads the host from `host`, else from `instance` without its port. The log labels and the key alerts (host down, BMC down) become site settings with defaults. The lab applies a proposed convention (the alerts repository, the loki role's labels, and what is missing) as input to the collection rewrite. When the rewrite decides, only the lab's configuration and BBUI's defaults change.
3. The prod alerts stay as they are, with their real delays, and a few demo alerts are added.
4. Scenarios are driven from a small control page served by the lab's simulator, in another tab. BBUI stays a real live BBUI with no demo code, and the tests use the same API.
5. Demo alerts live in a separate `demo.yml` loaded by the lab only, with names that say demo and the label `demo="true"`. The prod alerts stay intact and fire too.
6. `BlueBanquiseHostError`: the lab proposes an export, and a rule turns it into the alert. BBUI keeps the alert and its inhibition by host down. Section 5 uses the exporter Supervision already ships.
7. The approach:
   - one Node "simulated site" container reuses `src/sim` on the real clock;
   - it serves the packs' routes behind Apache, with Basic logins from `users.yml`;
   - one Prometheus target per host and per exporter (node, IPMI with DCMI, Slurm, DCGM), so a dead host stops answering and `up` really drops;
   - logs go as syslog to Alloy, then Loki;
   - the control page;
   - a real Prometheus, Alertmanager and Loki.

   Rejected: one container per host, pushing metrics, and replaying recorded data.

After the review (2026-12-16):

8. **Alert rules.** The lab takes only the alerts it needs from the alerts repository, the generic ones that are usable in general. The maintainer authorizes that use. They are copied into the lab, with the commit they came from and their source named. There is no deploy key and no clone at run time. The licence is settled for this subset.
9. **No CI job for now.** The lab runs locally (`make lab-test`), with no GitHub Actions job. It may move later to the maintainer's own Git server and CI runner, if needed. The lab stays a proof of concept, fast to start for local runs.

After planning L2 (2026-12-18):

10. **The example links of the prod rules.** Their commented `runbook_url` and `dashboard_url` lines on `wiki.company.local` and `grafana.company.local` are copied as they are: example values, not client data. A test allows those two hosts only.
11. **`slurm.yml` is fixed at the source.** A pull request in the alerts repository brings its failure-rate rule in line with slurm_exporter's own rules (`slurm_scheduler_jobs_failed` and `_submitted`, unsuffixed gauges). The lab copies `slurm.yml` from the commit that merges it, and the six other files from `00f2c49`.
12. **The default inhibition compares the host.** The reference adds `host` to the `equal` of the role's default rule, so a critical alert mutes the warning of the same alert on its own host only. L5 proposes it to the collection, and a lab test shows it.
13. **Two levels of lab tests.** `make lab-test` stays quick, about two minutes. `make lab-test-slow` runs the scenarios that wait for real `for` and `group_wait` delays. Both take the e2e lock.

After the L4 brainstorm (2026-12-21), on the mockups of the control page:

14. **The page is a demo remote** (mockup D): one column beside BBUI, in a narrow window or a tab, for the presenter.
15. **Each step says what must appear** in BBUI, in one sentence, **and shows its alert's countdown:** pending in Prometheus with the time left, then firing. The site reads Prometheus for it.
16. **That text lives in the scenarios,** next to each step's label and view: one source, checked by a test.
17. **Dark only.**
