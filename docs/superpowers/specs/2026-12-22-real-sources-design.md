# The real sources: BBUI on a live cluster

Status: approved by the maintainer (2026-12-22), with its mockup. The reads are built (#258 to #263). Section 11 is left: the actions on the packs (#264) and the silences (#265).

Issue #131. BBUI stops reading the simulator and reads a real BlueBanquise site: the packs, the federator, Alertmanager, Prometheus, Loki and slurmrestd. The in-browser demo stays as it is.

It follows two approved specs and completes them:

- the store spec, `2026-12-15-bbui-store-design.md`: the server, the logins, the relay (sections 1, 3 and 6);
- the lab spec, `2026-12-16-lab-design.md`: the site to build and test against, and the settings it asks of BBUI (section 8).

"(maintainer)" marks a decision of 2026-12-22 or of one of those specs. "(my call)" marks mine. "Unverified" marks what I read in code or documentation and did not see run; section 14 lists it all.

## Why

- **Everything BBUI shows today is invented.** The lab now runs a real Prometheus, a real Alertmanager and a real Loki. BBUI does not read them.
- **The UI was built for this.** Data already goes wire format, then `normalize/`, then the model. Only the transport is missing, plus the places where the UI assumed that data is always there, always fresh and always complete.

## Goals

1. **See BBUI read the lab's real Prometheus and Alertmanager early** (maintainer). They come in the second of four read pull requests.
2. **Then every page, read only** (maintainer), then the actions (maintainer). The store came between the two (#132, #133).
3. **One login** for BBUI and the packs (maintainer).
4. **A silent source keeps its last data, marked with its age** (maintainer).
5. **BBUI works on today's packs.** Each route proposed upstream adds something, and nothing breaks without it.
6. **The demo is unchanged:** `docker run -p 8080:8080` still runs the simulator, with no login.

## Non-goals

- The database, notes, claims, the logbook, the journal, plans, the last visit (#132, #133).
- Editing the settings from the UI (#135). In live mode the Settings page is read only (maintainer).
- Alert thresholds read from Prometheus rules (#122, lot 2).
- Thanos specifics (#139). `BBUI_PROMETHEUS_API` may point at Thanos Query, but nothing here tests it.
- Installing BBUI on a site with Ansible (S8).
- Several clusters in one BBUI.

## Anti-goals

- **Simulated data on a live site.** Live mode never loads the simulator, not even when its configuration is broken.
- **Old data that looks fresh**, or an outage that looks like "all is well". A source that does not answer never reads as zero alerts.
- **A service secret in the browser.** The slurmrestd token stays in the server.
- **BBUI hammering the packs.** Each request to a pack costs it a password hash, about 80 ms. No read goes host by host over the 488 hosts.
- **The simulator's shape leaking into the real source**, or two screens for the two modes. A page does not ask which mode it is in. It asks what the source can do.
- **A second reading of the wire.** The normalizers are the ones the simulator already feeds.

## Constraints

Read in this repository at `6550e68`, and in the packs' sources at `bluebanquise/bluebanquise`, `master`.

- **The browser calls the packs itself**, through Apache, with the user's login (store spec, section 1). The three tools and slurmrestd go through BBUI's server.
- **A viewer reads the packs' summaries and the federator's host list only.** Per-host routes, jobs and logs need the operator level.
- **The federator's `GET /api/hosts`** gives each host and its `fn_` group (`none` when it has none). `GET /api/hosts/<host>` (operator) adds its groups and network interfaces. Neither gives a rack, a BMC address or a GPU list.
- **Supervision gives events per host only**, and has no job list. Operation and Slurm list their last 50 jobs.
- **A Slurm drain's time has no zone:** `reason_time` is the local time of the Slurm server.
- **Three things are synchronous in `DataSource` today** and cannot stay so over HTTP: `hostDetail`, `act` and `store`. About 30 files use them.
- **`canAct` means two things today:** may read operator data, and may act. 33 files use it.
- **Prometheus says of `/api/v1/alerts`** that it does not have the stability guarantees of the rest of API v1 (its documentation, 3.x).
- **Loki's `query_range`** takes `start` inclusive and `end` exclusive, and refuses more than 5000 lines by default (its documentation). BBUI asks for 1000.
- **Seen in the lab:** Loki's line times are the times Alloy received the lines, not the ones written in them. A BMC that does not answer keeps `up=1` and has `ipmi_up=0`, so `up` says nothing about a BMC. `IpmiExporterDown` fires four times for one mute BMC.
- **#122 lot 1 changes `src/data`, `src/sim` and the host page** in three pull requests. This work waits for the files they share (section 13).

## Approaches

**In which order to connect the sources:**

- **A. Source by source (picked, maintainer).** Each pull request connects whole sources, and the pages that need them come alive. The lab shows progress at each merge. Until the last one, some pages say "Not connected yet": that text is written, then removed.
- **B. Page by page.** Alerts first, end to end, then Overview, and so on. Each page is finished once, but most pages need several sources, so each pull request touches every layer.
- **C. Everything in one pull request.** Nothing provisional to write. The review is too large, and nothing shows before the end.

**Who calls the tools:** the store spec settled it. The browser through the relay, not the server on a schedule: with no database, a server-side cache would only add a second age to every piece of data. slurmrestd is the exception, with a short shared answer (section 2).

## Design

The mockup, `mockup/real-sources.html`, shows seven screens of live mode at 2560 x 1440: Now, a host, Alerts, Overview, a silent source, "Not connected yet" and the user menu. All but "Not connected yet" show the read lot as it ends, before the actions.

### 1. Two modes, one UI

`BBUI_MODE` is `demo` (default) or `live`. The server tells the page through a meta tag of `index.html`, `<meta name="bbui-mode" content="live">`, written the way `bbui-base-path` is.

- **Not through `config.json`** (my call, a change to the store spec's section 2). A site may mount its own `config.json` template, which would not carry the mode, and a template that is not valid JSON makes the UI fall back to its defaults. Either way a live site would show the simulator.
- `main.tsx` reads the meta and loads one of two modules on demand: the simulator with its Director, or the live source. The simulator's chunk is not requested in live mode, and a test checks it.
- An optional tool that the site did not set up is in a second meta, `bbui-tools`, which lists `loki` and `slurmrestd` when they are configured.

**The configuration of a live site.** The defaults of `config.json` are the demo's: the name `atlas`, links to `mg1`. They sit in the Dockerfile and in the UI. In live mode there are none (my call): a link that is not set is absent, a cluster name that is not set reads "Cluster", and a `config.json` that cannot be read gives the same with today's warning. The image's defaults move from the Dockerfile to the server, which applies them in demo mode only, so the demo does not change. In live mode the server writes a known `BBUI_*` variable that is not set as an empty string, in its own template and in a mounted one, and the UI reads an empty string as "not set", with no warning.

**What a source can do.** `DataSource` gains `can`, all true in the demo. The live source starts with all of it false. Since the store is on every live site, `can.store` is gone, and `can` has `actions`, `silences`, `plans`, `routing` and `silenceLinks` (corrected on 2026-12-31).

`useRole()` splits `canAct`:

| Field | Means |
|---|---|
| `canRead` | The operator level: hosts' details, logs, jobs, free text |
| `canAct` | The operator level, and `can.actions` |
| `canSilence` | The operator level, and `can.silences` |
| `canWrite` | The operator level |

A control that the source cannot serve is absent, not disabled (my call). Nothing in it is the reader's to unlock, and the read-only state is short.

**Where the packs are.** `/webui/supervision/`, `/webui/operation/`, `/webui/slurm/` and `/webui/cluster/`, on the origin that serves BBUI. This is what the packs' roles set in Apache, and it is not a setting (my call).

### 2. The server in live mode

**Variables.** The store spec's `BBUI_MODE`, `BBUI_LISTEN`, `BBUI_BASE_PATH`, `BBUI_USERS_DIR` and `BBUI_ALERTMANAGER_API`, plus:

| Variable | Default | Meaning |
|---|---|---|
| `BBUI_PROMETHEUS_API` | `http://127.0.0.1:9090` | Prometheus; a path prefix is allowed |
| `BBUI_LOKI_API` | none | Loki. Not set: no Logs page, and no pack events in the feed |
| `BBUI_SLURMRESTD_API` | none | slurmrestd. Not set: no Slurm jobs |
| `BBUI_SLURMRESTD_VERSION` | `v0.0.46` | The API version in its path |
| `BBUI_SLURMRESTD_USER` | none | A dedicated account with no Slurm privilege |
| `BBUI_SLURMRESTD_TOKEN_FILE` | none | Its token, as a file |

- Live mode refuses to start, with one line, when `users.yml` cannot be read or parsed, a URL is not `http` or `https`, or slurmrestd has an address and no user or token file.
- `BBUI_DATABASE_URL` and `BBUI_SERVICE_PASSWORD_FILE` are not read yet. From S3 on, live mode needs a database: the variable keeps the store spec's SQLite default, and BBUI does not start when it cannot open it (corrected on 2026-12-23). The password file becomes required with S5. The release notes of those versions say so.
- `GET /readyz` answers 200 while `users.yml` is readable. Today's reader (`server/auth/users.ts`) logs a file it cannot read and goes on with no user, so it has to report the failure too. S3 adds the database to it. `/healthz`, `/readyz` and `/metrics` stay outside the base path and need no login. `bbui healthcheck` reads the address only, not the live settings.

**Logins.** Every path under the base path asks for the packs' Basic login (`server/auth/`), pages included.

- A checked login is remembered until it has not been used for 5 minutes (each use renews it since 2026-12-24, #268), keyed as the store spec says, and forgotten when a users file changes. Requests that arrive together with the same login share one check: a page load sends a dozen at once, and each check takes about 80 ms and 32 MiB.
- **While `users.yml` cannot be read, a login that fails is a 503, not a 401** (added while building live mode). It may be a good one, and a 401 would tell every open page that its login is refused, and stop its reads until a reload. The answer is the same whether the name exists or not. A request with no login keeps its 401, so the accounts of `users.d` still get in. The packs answer 401 in both cases.
- **Two checks at most run at once, and 200 wait behind them** (added on 2026-12-24, #268). With 32, a script on forty connections kept new logins out: it took each place that came free (measured). With 200, the last one waits about 8 s, under the 10 s of a page's first `/me`. Past that, a login that is not remembered gets a 503 with `Retry-After: 5`, reads and writes alike. Two of Node's four threads stay free for the name lookups and slurmrestd's token file. A remembered login never waits, and requests with the same login still share one check, in line or not.
- **Failed logins are limited per client address, as in the packs of `user_interface`** (added on 2026-12-27, #348): 10 within 300 seconds, or what `login` says in `users.yml`, then a 429 with `Retry-After`. The client is the last entry of `X-Forwarded-For` for a request of `BBUI_TRUSTED_PROXY` (the loopback addresses by default when BBUI listens on one), and the peer for any other. Without a proxy to trust, or as long as a proxy has named no client, nothing is limited; once it has, its requests with no address count for its own. The limit comes before the remembered logins, which each client has for itself, since a pass would tell it that a password is good, and again when a check leaves the line. One failure counts per check, and none that BBUI could not judge.
- **The user `logout` is reserved** (#348): the ordinary 401 with no check, even while `users.yml` cannot be read. With the header `X-BlueBanquise-Logout: 1`, it gets a 200 with `{"message": "Logged out"}` on any path and method, as in the packs (#349). The header with no login gets the ordinary 401: Chromium sends the request once without the login, and waits for that answer to send it.
- `GET <base>/api/v1/me` answers `{ user, role }`. S3 adds `last_visit`, null until S4 writes it.
- Anything else under `<base>/api/` is a JSON 404 in live mode.
- **A refused write** (403, 415) prints an audit line with `pack="bbui"`, from PR 1, as the packs do. A method that a path does not take gets its 405 after the login, not before.
- Hashed assets go out `private` in live mode, not `public`: they are behind a login, and a shared cache must not keep them.

**The relay.** `<base>/relay/<tool>/…`, GET only for reads. A path is on the list or it is a 404.

| Tool | Path | Level |
|---|---|---|
| `alertmanager` | `api/v2/alerts`, `api/v2/silences` | viewer |
| `prometheus` | `api/v1/query`, `api/v1/query_range`, `api/v1/alerts`, `api/v1/rules` | viewer |
| `loki` | `loki/api/v1/query_range`, `loki/api/v1/label/<name>/values` | operator |
| `slurmrestd` | `jobs`, which becomes `slurm/<version>/jobs` | operator |

- **GET only** (my call, a change to the store spec, which allowed POST for Prometheus): a form POST gets the packs' 415. Apache takes a request line of 8190 bytes by default. A list of names that would make the URL longer than 6000 bytes is split into several requests, and their answers are merged. A filter on 384 short names is about 2700 bytes and needs one.
- **New on the list:** `api/v1/alerts`, for the pending alerts, and Loki's label values, for the unit filter of Logs. `<name>` must match `[A-Za-z_][A-Za-z0-9_]*`.
- **Off the list:** Prometheus' `series` and `labels`, Loki's `query` and Alertmanager's `status`, which the store spec had. Nothing here reads them, and `status` would show Alertmanager's configuration to viewers. A path opens with the pull request that uses it.
- **A redirect is never followed:** Node's `fetch` would send slurmrestd's token to the new address. It is a 502.
- **A viewer gets the silences without their comment and their author** (changed by #434; the relay sent both at first). The relay keeps the id, the state, the matchers and the times of each one. An answer it cannot read is a 500, and nothing of it goes out. An operator gets Alertmanager's answer as it came.
- The query string goes through as it is. The user's `Authorization` never does, and neither does a tool's `WWW-Authenticate`: it would open the browser's login window for the wrong service.
- Answers carry the server's security headers and `Cache-Control: no-store`. Of the tool's own headers, only `Content-Type` goes through. The relay waits 30 s at most, and stops the tool's request when the browser leaves.

| What happened | Answer |
|---|---|
| The tool answered 2xx, 400, 404, 422, 429 or 5xx | Its status and its body |
| slurmrestd answered 400, 404, 422, 429 or 5xx | Its status, `{"error": "slurmrestd gave an unexpected answer (500)"}`: its body may hold jobs |
| An answer of slurmrestd that BBUI cannot read | 500, `{"error": "slurmrestd gave an answer BBUI cannot read"}` |
| The tool answered 401 or 403 | 502, `{"error": "<Tool> refused BBUI's request"}` |
| A redirect, or any other status | 502, `{"error": "<Tool> gave an unexpected answer (302)"}` |
| No connection, or a broken answer | 502, `{"error": "<Tool> does not answer"}` |
| No answer in 30 s | 504, `{"error": "<Tool> took more than 30 seconds"}` |
| The tool is not configured | 404, `{"error": "<Tool> is not configured"}` |

`/metrics` gains `bbui_relay_requests_total{tool,code}`.

**slurmrestd** (my call for the details). The server sends `X-SLURM-USER-NAME` and `X-SLURM-USER-TOKEN`. It reads the token file again whenever it changes, because a token lives 30 minutes by default and the site renews it. It waits 3 s at most for that file, and never starts a second read while one is stuck: each stuck read holds one of Node's four threads, which the password checks need too. One answer serves every reader for 15 s, so ten open tabs make one request to slurmctld. The server keeps the running and pending jobs, and the 11 fields of each that the pages read (added with PR 4's plan): 10,000 whole jobs would be about 60 MB at every read of every tab. A reader who leaves does not stop that request, since others wait for it. A failure is shared by those who were waiting, then forgotten: the next reader asks again. An answer that BBUI cannot read is kept 15 s, as a good one.

### 3. The live source

A new folder, `src/live/`, beside `src/sim/`. It implements `DataSource`, and only `main.tsx` imports it.

```
src/live/http.ts        one request: login, timeout, error kinds, JSON
src/live/poller.ts      one read, repeated: last answer, its time, its failure
src/live/packs.ts       summaries, hosts, details, events, jobs, console, federator
src/live/alertmanager.ts  src/live/prometheus.ts  src/live/loki.ts  src/live/slurmrestd.ts
src/live/index.ts       createLiveSource: the pollers, the snapshot, the queries
```

**What it reads, and how often** (my call):

| Read | Period | Level |
|---|---|---|
| Summary of each pack | 30 s | viewer |
| Federator, `api/hosts` | 10 min | viewer |
| Alertmanager alerts and silences | 10 s | viewer |
| Prometheus alerts | 15 s | viewer |
| Prometheus, the Overview's numbers | 30 s | viewer |
| Slurm `api/hosts` | 30 s | operator |
| Supervision `api/hosts` | 2 min, and at once when a summary changes the state or the text of a host | operator |
| Operation and Slurm `api/jobs` | 30 s | operator |
| Loki, the packs' audit lines | 30 s | operator |
| Loki, the names of the units | 10 min | operator |
| slurmrestd jobs | 30 s | operator |
| `/me` | 60 s | viewer |
| The board of BBUI's store (added with S4d, #133) | 10 s | viewer |

- **No general log lines in the snapshot.** `Snapshot.logs` goes: the host page's log card and section, and the Logs page, each run their own query (`queryLogs`), and the unit filter reads the names above. Loki's tile counts the pack events of the last 24 hours.
- **By role.** The source starts after `/me` and never asks for what the role cannot read, so a 403 is a real surprise and not a normal answer.
- **The packs' reads, corrected with PR 3's plan.** Prometheus gets 3 connections, its polls and the charts together; the packs and the federator 2 in all, and 1 each. That leaves 1 for Alertmanager and `/me`. `/me` is asked before a pack's read only when its last answer is more than 5 s old. When one read of a pack has to wait, the others of that pack wait with it. An action takes one of these two places, before the reads that wait, and never the other (added on 2026-12-31).
- **One failure stays alone.** Each read has its own timer, its own last answer and its own error. A read never starts while the one before is still running. A failure is dated from the last answer, the time its tile shows, or from its own question when that left more than 35 s later: a host list read every 10 minutes has not been silent for ten.
- **Loki and slurmrestd, corrected with PR 4's plan.** On a site that has one of them, Prometheus gets 2 connections, and Loki and slurmrestd share the third.
- **The questions of a page** (added while building the live source), its charts and the GPUs table, go to Prometheus three at a time, and the others wait for their turn. The read of the alert rules, which came with the thresholds of a host's charts, takes its turn with them. Over HTTP/1.1 a browser keeps six connections to a site, so a Prometheus that hangs would else hold them all, and the alerts of Alertmanager would come late. A page that is left gives its questions up. When one finds Prometheus down, those that wait fail with it.
- **A hidden tab** keeps Alertmanager only, for the notifications. The rest stops, the charts of the page included, and runs at once when the tab shows again.
- **A new snapshot** comes out at most once a second, and every 5 s with no new data, so ages move.
- **The time.** `snapshot.now` is the browser's clock, corrected by the `Date` header of BBUI's own answers when they differ by more than 2 s. A laptop five minutes late would otherwise turn every host gray.

**The normalizers take parts.** `fromWire` receives one entry per read, `{ data, at, error }`, where `data` is null until the first answer. The simulator gives them all, with no error. So the rule for a missing part is written once, and tested in both modes.

- The inventory becomes one of the reads. In a host, `rack`, `hw`, `os`, `ip`, `ibIp` and `bmcIp` may be null.
- Each tool's tile takes its own time and its own state. Today's `state: 'ok'` and `asOf: now` for Alertmanager, Prometheus and Loki go away.
- **A body is checked before it is used:** JSON, and the fields the normalizer reads at the top level (`contract: 1`, an array, `status: "success"`). One that does not match is a failure of that source, with the text "answered something BBUI cannot read".

**Hosts.** The list comes from the federator. A host that a pack knows and the federator does not is left out, as on the federator's own map.

### 4. The inventory, and the first proposal

BBUI asks BlueBanquise for one optional field on `GET /webui/cluster/api/hosts` (maintainer):

```json
{ "hosts": [{ "host": "c017", "group": "fn_compute",
              "groups": ["fn_compute", "hw_supermicro_as2125", "os_rocky9", "rack_r01"] }] }
```

- The rack is the `rack_` group without its prefix, the hardware the `hw_` one, the OS the `os_` one. With several of a kind, the first counts.
- **Without the field**, no host has a rack, hardware or OS: their columns, filters, facts and "Group by rack" are absent, not empty (maintainer). There is no fallback through Prometheus (maintainer).
- **It widens what a viewer sees.** Today a host's groups need the operator level. The proposal says so plainly, and it is for the BlueBanquise developers to accept. It becomes the next proposal of `lab/reference/README.md`. The change is one field in the route: the federator's `hosts.yml` already holds the groups.
- The lab serves the field, from `groupsOf` (#122, second pull request), and has a switch to leave it out, for the tests.

**Addresses.** On the host page, an operator gets the network interfaces of `GET /api/hosts/<host>`. The first one gives the host's address, and the first whose name starts with `ib` the InfiniBand one (my call). The federator does not give the BMC's address, so its row is absent. In the lists, no address shows, since reading them would take one request per host.

**The GPUs of a host** come from Prometheus (my call): a host has the GPUs that dcgm-exporter reported in the last 7 days. One query for the whole cluster, every 10 minutes, on `last_over_time(DCGM_FI_DEV_GPU_TEMP_CELSIUS[7d])`. A GPU node whose exporter is down therefore still has its GPUs, with "No GPU data", until it has been silent for a week.

### 5. Which host a series or an alert is about

`hosts.labels`, default `["host", "node"]`: the host is the first of these labels present, else `instance` without its `:<port>`.

- **Alerts and instant answers** go through one function, `hostOf(labels)`.
- **A BMC's name.** Today the ipmi exporter's `instance` is the BMC's name, and nothing else names the host. `hosts.bmcName`, default `{host}-bmc`, says how it is built, so `c017-bmc` is c017 (my call). A site with other names sets it, or adds the `host` label the lab proposes.
- **A name the inventory does not have**, such as `prometheus` or `mg1:9341` on a site that does not list mg1, is no host: the alert goes with the cluster-wide ones, and its labels still show it.
- **A query for one host** has to match either rule, so it is a union. Each branch leaves out what a label before its own names, as the silences of section 11 do, so that the query and `hostOf` agree. For load:

```
max(
  node_load1{host="c017"} or node_load1{host="",node="c017"} or node_load1{host="",node="",instance=~"c017(-bmc)?(:[0-9]+)?"}
)
```

- `max` gives one series whatever the labels, and settles the open point of `docs/monitoring-requirements.md`: a node with several temperature sensors shows its hottest (my call). GPU queries use `max by (gpu)`.
- The queries move from `src/sim/serialize/` to `src/data/promql.ts`, the one place that writes PromQL. The simulator imports them from there.

### 6. Alerts

- **Alertmanager is the list.** Prometheus adds the pending ones, as today.
- **From pending to firing** (added while building the live source): the two tools are read apart, so an alert that fires would be missing until Alertmanager's next answer, or be there twice until Prometheus'. An alert seen pending stays listed as pending until Alertmanager has it, for 2 minutes at most, and leaves the pending ones as soon as Alertmanager does. It is not shown as firing before: Prometheus knows no silence, and a silenced alert would be notified. Alertmanager's alert is the one of Prometheus whose labels it all has, the most labels first. When a site changes a label on the way, it is the firing one with the same name and the same host.
- **Two site settings** take Prometheus matchers (`alertname=~"HostInstanceDown|DemoHostDown", job=~".+_node_exporter"`): `alerts.hostDown` (default `alertname="NodeDown"`) and `alerts.ignore` (none). The first names an alert, and the host still comes from its labels. It replaces the name written in `operations/issues.ts` and `actions/impact.ts`. A matcher that does not parse is refused with the configuration warning, and the default applies.
- **Hosts are counted, not alerts,** wherever BBUI says how many hosts or BMCs are down: one mute BMC can fire several alerts.
- **An alert about the whole cluster** can carry a host's name all the same: the lab's `SlurmJobsPendingHigh` has only `instance="mg1:9341"`, the machine that measures it. `alerts.clusterWide` lists such alerts by name (maintainer), none by default. They have no host, whatever their labels, and silencing mg1 leaves them alone (section 11). It is a list of names, not a matcher, because a silence has to leave them out (my call).
- **An ignored alert** is nowhere in BBUI: no count, no list, no notification.
- **An alert that Prometheus fires and Alertmanager does not have** is invisible today, and it is what happens when Alertmanager is down. When it lasts more than 2 minutes, the Alerts page says above its list: "3 alerts fire in Prometheus and have not reached Alertmanager", with their names (maintainer). The counters stay Alertmanager's. An alert counts as reached when Alertmanager holds it, found by its labels as above: the twin of another mount point does not count for it.
- **The group wait** the feed uses for its toasts, 4 s, stays: it is BBUI's own pause before it groups toasts, not Alertmanager's.

### 7. The pages

This is the read lot as it was designed, before the store. A live site has had the store since #388, so what this section leaves out for want of one is there today, and what needs the packs' actions comes with #264 (added on 2026-12-31).

| Page | Live, read only |
|---|---|
| Overview | The map, the watch list, the charts, the source tiles, and an event feed with the alerts and the packs' audit lines. Of the four Operations tiles, two stay, side by side: "Issues", which counts every open issue since nobody can take one, and "In maintenance". The hand-over line, "Back in production today" and "Planned" need the store |
| Alerts | Without the silence buttons and without the Routing card. That card's text is written in the code (its grouping, its 30 s wait, its receiver), and the real one is in Alertmanager's configuration, which the relay does not show |
| Hosts | Whole, without the bulk actions |
| Host | Every tab. Journal is called "Events" and holds the packs' events only, with nothing to write. No notes, no logbook, no "I'm on it" |
| Operations | Now, with Detected and In maintenance |
| Slurm | Whole, without drain and resume |
| Logs | Whole |
| Settings | Admin only, read only |
| Profile | As in the demo: the preferences stay in the browser until #135 |

**The host page** reads what no list gives, while it is open: Supervision's `hosts/<host>` and its `/events` every 30 s, its `/config` and the federator's host every 10 minutes. The Console tab reads the console every 5 s, from the last offset.

- `DataSource` gains `watchHosts(names): () => void`. The page declares the hosts it shows, the source reads them until the page leaves, and `hostDetail(name)` stays a plain read of what has arrived. It gives `{ status: 'loading' }` until the host list answers, then a detail whose parts may each be missing, or null for a host the inventory does not have. So the charts never wait for a pack.
- **"Back to production"** stays. In the read lot it is a list to read, since BBUI cannot act on the packs yet: its buttons come back with the packs' actions (#264), for an operator, whether or not anyone has taken the issue. Until the store, it has no step 2, "Repair it, then write down what was done", since the note is in the store. Five steps are left, numbered 1 to 5.
- **A pack without `/config`** answers 404 (every pack today). The Probes tab then lists the probes of the last pass, with their arguments, and "Where the probes come from" is absent. The Groups tab of Hosts is absent too when `api/groups` answers 404. The source asks again once an hour, not every 30 s.
- **The Groups tab of Hosts** (`queryProbeGroups`) gets what a real request needs (my call): it stops after 35 s, as every read, so the tab offers its Retry instead of loading forever, and the source keeps the answer for 10 minutes, so a visit to Hosts does not ask for all of it again. A refusal shows on the Hosts list too, not only as a missing count.

**Operations > Now without the store** (maintainer: Now stays, the rest is hidden):

- Detected and In maintenance. Taken and Back today are absent, since both come from the store. So are the handover band, the claim buttons, "Add a note", "Plan a maintenance", the Journal and Planned tabs, the All, Mine and Unclaimed filter, and "Group by person". The Action column is absent until the actions come. With one tab left there is no tab bar. A link to `?tab=journal` opens Now.
- Who: the person who started the maintenance. Last update: the steps back to production, without "Write down what was done", which the store holds.
- An issue with no known time shows no age, as Now already does when it has none.
- **The hosts in error** need their events, which say when a check failed (#333). `watchHosts` reads them with one request per host, at the pace of the hosts in maintenance, in the places those leave among the 100, the first by name. These times count for the age alone, never for the grouping, so a group does not split while its hosts are read. A viewer may not read them: the age stays "unknown".
- **The hosts in maintenance** need their detail and events: who, why, which step. `watchHosts` reads them one at a time (section 3), and again only when their summary changes or after 5 minutes. A viewer may not read them: the state shows without the person. Past 100 hosts, the rest show the state without the person, and the table says so.

**The event feed** has the audit lines, so every action made through a pack, by anyone. It does not have Supervision's own "Error" events: the pack gives those host by host. A failing host still shows through its state and its alerts. The host page has both.

**Opening the tools.** In live mode, the links to Grafana, Alertmanager, Prometheus, Loki and the custom links open in a new tab. In the demo they still say where they would go.

**Slurm times.** `slurm.timeZone`, an IANA name, says which zone `reason_time` is in. Not set, it is read as the browser's zone, as today (my call). Without it, a drain read from another zone is hours off.

**In the shell:**

```
 ┌──────────────────────────────┐
 │  jdoe             [operator] │
 │  Signed in as jdoe (operator)│
 │  Log out also logs you out   │
 │  of the packs.               │
 │ ──────────────────────────── │
 │  Profile                     │
 │  Log out                     │
 └──────────────────────────────┘
```

- No role switcher, no "Simulated cluster" badge, no "Demo" badges, no Director.
- `USER` stops being a constant: the name comes with the role.

**Log out** (#349, maintainer, 2026-12-27):

- **After it, a page of its own** takes the place of the app, in the reader's theme: "You are logged out", and a "Log in" button that loads the page again where the reader was. The app already loaded draws it, so the server opens no path. The packs' own page, `/webui/logged-out`, exists only in `user_interface`.
- **The request** is the packs': an `XMLHttpRequest` to the base path with the user `logout` and the header. Not `fetch`, whose header does not replace the login that the browser keeps.
- **The page stops asking first.** The reads with no answer yet are stopped, and nothing new leaves: a read sent once the login is forgotten would open the browser's login window, and the late answer to an earlier one could have the browser keep the login. The icons of the custom links, which load once when the app opens, are not stopped. A write to BBUI's store that is under way has 5 seconds to end first, since one that is cut may be saved or not (added with S4d, #133). When the last change may not have been saved, the page of the logout says so.
- **Until that page comes,** 15 seconds at most, the app stays and says "Logging out…" over it. A second click on Log out does nothing more (added with #384).
- **Without the 200 and its message within 10 seconds,** the browser has most often forgotten the login all the same (measured: always when the button's request gets an error, a cut connection or no answer; in Firefox and WebKit, not in Chromium, when BBUI was already down). So the app does not come back: the same page says "Log out was not confirmed", that the browser may still have the login, and to close it, with a "Back to BBUI" button that loads the page again.
- **Measured** in Playwright 1.64.1's Chromium, Firefox and WebKit, with BBUI, a pack and Grafana on one address: BBUI and the pack then ask for the login, and Grafana, which has its own, gets nothing. Another tab of BBUI gets a 401 at its next read, and the browser opens its login window there. Not measured: Safari itself, and a Grafana that Apache protects with the packs' login.

### 8. Logs

`logs.selector` (default `{job="syslog"}`), `logs.labels.host`, `.unit`, `.level` (defaults `host`, `app`, `level`) and `logs.labels.group` (none), as the lab spec asks.

- **One builder for LogQL**, `src/data/logql.ts`: what runs is what "Open in Explore" opens. A node set gives all its names. The page still shows the short form, with "…".
- **A group filter** uses the group label when the site has one, else the names of the group's hosts.
- **Levels** read syslog's names, long or short, as `error`, `warning` and `info`, with the table of the lab spec. A filter on a level asks for all its names.
- **One trailing line feed is dropped** from a line, in the one function both readers use (`fromLoki` and `fromAudit`). Today an audit line that ends with one is not recognized, and every pack event is lost in silence.
- **Following** is polling (settled here, as the lab spec asked): every 5 s while the page follows, from 10 s before the last line, without the lines already shown. The 10 s catch lines that arrive late. When a long list of hosts is split into several requests (section 2), the newest 1000 of the merged lines stay. An answer that is full at 1000 lines leaves no hole in the page, which keeps the 400 newest: only the count of new lines while paused then says "more than 1000" (corrected with PR 4's plan). A list too long for 4 requests is not asked, and the page says so.
- **The audit query** is `{<selector>, <unit>=~"bluebanquise-.*-api"} |= "AUDIT"`: 24 hours on the first read, then the new ones.
- **The demo follows the same defaults**: its Loki answers carry `job="syslog"` and `app`, so the LogQL on screen is the one of a BlueBanquise site.

### 9. When something fails

| Failure | What the reader sees |
|---|---|
| Two failed reads in a row | A banner at the top of every page. The data stays, except in the general state of the hosts (below), and the source's tile says how old it is: "Does not answer. 1 pending, 2 minutes ago" |
| One failure after which the source is left alone for long: a pack or the federator refuses a good login, or does not answer within 35 s | The same banner, at once. Of a host list that refuses, it says "The cluster's host list refused a login that BBUI accepts. No new data for 2 minutes. Showing its last data." |
| Two answers in a row that BBUI cannot read | The same banner, which then says "Alertmanager has given no answer BBUI can read for 40 seconds." The tile gives its last text and its age, then what came in place of the data: "3 firing, 2 minutes ago. Alertmanager answered something BBUI cannot read." |
| Three refresh periods without a new answer | The tile says "Stale". The pack's own layer and columns turn gray, and with Supervision the general state of its hosts too |
| The summary of Operation or Slurm fails: two reads in a row, one refusal, or one that hangs | The general state of the hosts does without that pack at once, and the others decide. The map says "Not on the map: Slurm (unavailable).", and Hosts "State without Slurm (unavailable)." |
| No answer since the page opened | "No data yet" on the tile; the pages say which source they wait for |
| A pack's summary is a 404, twice in a row when it had answered before | "Not installed on this site": no banner, and its columns and pages are absent. The summary alone is still read, so a pack installed later appears. A summary that then gets no answer (a hang, a 502) changes nothing; a 401, a 403 or a 500 says that the pack is there |
| A pack or the federator does not answer within 35 s | The banner at once, and the next try 2 minutes later: the request may be a login window left open, and each try can open another |
| HTTP 500 | Something answered, with nothing BBUI can read: the banner says so, not "has not answered" |
| 403 | "Your account cannot read <source>." Never an outage, but for the board of BBUI's store: every role may read it, so a refusal is told as an answer that BBUI cannot read (S4d, #133) |
| Alertmanager starts to answer 403, 404 or 400 | No banner. The alerts and the silences stay, under "Could not refresh: Alertmanager answered HTTP 404." |
| Prometheus starts to answer one of these | No banner. The Alerts page says the same of Prometheus, under Pending, and under All when it has nothing to say of Alertmanager |
| 401 from BBUI | The browser opens its own login window, because BBUI and the packs ask for Basic. If the reader cancels it: "Your login is no longer accepted. Reload the page to sign in again.", and the reads stop |
| 429 from BBUI, after too many failed logins (#348) | A banner with the start of BBUI's sentence and the time of the end, `BBUI tries again by itself at 09:21.`: the seconds of the sentence would be wrong as soon as they are drawn. The page keeps what it read last and asks `/me` alone, at the end of `Retry-After` or a minute later at most, then goes on by itself. A page that opens during the wait gets the sentence as plain text, and one that was starting says the same as the banner on the start screen |
| 401 from a pack or the federator | They answer it to a good login too, while `users.yml` is broken. So `/api/v1/me` is asked before each of their reads, and they are asked only when it accepts the login. If one refuses it all the same, the read has failed, and is tried again after 10 minutes at least, since each try opens the login window |
| Loki or slurmrestd not configured | Logs is absent and Loki's tile says "Not configured"; slurmrestd has no tile, so the jobs card says it |

```
┌───────────────────────────────────────────────────────────────────────────┐
│ ⚠ Prometheus has not answered for 40 seconds. Showing its last data.      │
├───────────────────────────────────────────────────────────────────────────┤
│ ⚠ Supervision and Loki have not answered for 2 minutes. Showing their     │
│   last data.                                                              │
└───────────────────────────────────────────────────────────────────────────┘
```

- One banner for all, with the age of the source that has been quiet the longest. The age counts from its last answer, or from its first question that failed when it never answered or had not been asked for more than 35 s, as the host list. After more than three minutes without a question (a hidden tab, a machine asleep), the age starts again from the return, and the banner of a failure that already counted stays. The banner goes away on the first good answer.
- **An error shows as one at a glance**: an amber triangle comes before each "Could not refresh" line, and the source's tile has an amber badge with the same triangle where "OK" sits, "No answer" for a source that is silent and "Error" for one that answers something else than its data.
- **Between one failure and two**, nothing changes on screen: the tile keeps its state until the banner shows. A refusal, a wrong question, or a failure followed by a long wait shows at once.
- **After a failure**, a read comes again after 30 s when its period is longer: the host list would otherwise be missing for 10 minutes.
- **The general state follows the federator's README** (maintainer, 2026-12-26). It has two rules. Old data turns gray, in an answer that still comes. A pack that does not answer is not used, and the map names it. So a silent Slurm does not turn the whole map gray, and a node that only Slurm had drained reads OK meanwhile. A host that no other pack knows is gray. A summary that BBUI did not ask for, while a list of its pack hangs or refuses the login, is not a silence: the pack still counts, and turns gray with the age of its data. Supervision is the exception: when it is silent its hosts still turn gray, because without it nothing says that a host is OK.
- **Gray follows the packs' own rule**, 3 × the `refresh` that the summary gives, counted from `as_of`. A site that probes every 30 minutes turns gray after 90, while the banner has been there since the first minute.
- **A chart** whose query fails keeps its curve and says "Could not refresh" with the tool's own message. When only its value cannot be read, the card says why beside the curve, and does not say "now". A 422 from Prometheus is a mistake in an expression, not an outage: it shows on the tile whose expression it is, and raises no banner.
- **A value with no sample now** does not hide its past. A host that has just died keeps its curves, with "—" and the time of the last point drawn: "last point 08:50:00 UTC". The CPU and GPU tiles say "No sample now", and the GPU tile is absent only when its range has no sample either.
- **An open alert** that fires and does not reach Alertmanager is not over: its drawer says "This alert fires in Prometheus and has not reached Alertmanager".
- **Notifications** start with the first answer of Alertmanager: what fires then was there before. A source that comes back does not replay what it already announced. A new alert is told by its name and host (`src/data/transitions.ts`), and the same fingerprint is the same alert even when its host changes, as it does when the host list arrives after the alerts.

### 10. Not connected yet

From the first read pull request to the last, a page or a card whose source has no code yet shows Cosmos's `EmptyState`: "Not connected yet", with "This page needs the Supervision pack. It comes with a next version." on a page and "This card needs …" in a card. One component, removed by the fourth pull request. A test there checks that nothing uses it.

### 11. The actions

After the reads (maintainer). The store came first in the end, so an action is written in BBUI's journal, as in the demo. The plan is `../plans/2026-12-31-live-actions.md`, and this section was corrected with it on 2026-12-31.

**The packs' actions.** `act` becomes asynchronous in both modes: each call gives a promise that settles when the pack has accepted the action, with the action's id, or fails with the pack's own message when nothing was done. The progress and the result per host come from `Snapshot.actions`, as today.

- The browser posts JSON to the pack, with the user's login, so the pack's audit line names the person. It first checks with `/me` that the login is still good and still the same person's.
- `hosts` takes 1000 characters at most: a longer set goes in several calls, with one result.
- Every action has an entry in `Snapshot.actions`. For acknowledge and maintenance, which the pack does at once with no job, the live source keeps the entry itself.
- An action that answers with a job is followed every 2 s until it ends, with one request per pack. The job goes on when the page closes. A pack that goes silent ends no job on screen.
- **An answer that is lost** is looked for among the pack's jobs, or in the host's events for Supervision. BBUI never sends an action twice by itself: with nothing found, it says "Not confirmed".
- An action the pack takes one host at a time (probe, acknowledge, maintenance) sends one request at a time. Closing the page during it stops the hosts not sent yet, so the browser asks first, and so does Log out.
- When an action ends, the summary and the details it touches are read again at once.
- **The journal says which nodes an action reached,** apart from those that nothing was sent to and those with no clear answer. The pack's audit line stays the other trace, in the event feed and in the Journal of the host.
- **A power change** goes from the page, as in the demo: on and reset at 300 nodes a minute at most, in batches of 50 spread over the racks, and off in parts of 200. A batch or a part waits for the end of the job before it. A site sets the pace of on and reset and the size of the parts, and 0 means one request. Above 50 nodes, the dialog carries a warning. What is left can be stopped, and does not go by itself after a sleep of more than 5 minutes.

**The silences.** The relay opens `POST api/v2/silences` and `DELETE api/v2/silence/<id>` to operators, JSON only. The server sets `createdBy` to the login, whatever the body says, and prints an audit line with `pack="bbui"`, the silence's id and its matchers, without the comment. The audit query of section 8 then also takes the app `bluebanquise-ui`, the name that S8 has to give the service in journald. In the lab, BBUI's output does not go to Loki, so its own lines do not reach the feed there; `lab.sh` checks them in the container's log after the run. Linking a silence to a maintenance needs the store, so that box is absent.

**A silence on a host is several** (maintainer). Alertmanager's API takes one list of matchers, all of which must match, and BBUI finds a host in one of several labels. So "every alert of c017" makes one silence per label, each leaving out the alerts that a label before it names:

| Silence | Matchers |
|---|---|
| 1 | `host="c017"` |
| 2 | `host=""`, `node="c017"` |
| 3 | `host=""`, `node=""`, `instance=~"c017(-bmc)?(:[0-9]+)?"` |

- **The empty matchers matter.** The Slurm node alerts carry `node="c017"` and `instance="mg1:9341"`. Without `node=""`, silencing mg1 would mute the Slurm alerts of every node.
- **Each one also leaves out the alerts of `alerts.clusterWide`**, when the site lists some: `alertname!~"SlurmJobsPendingHigh|SlurmNoGPUsAvailable"`.
- **BBUI shows them as one**, and expires them together: same author, comment, end and hosts, created within 10 s. In Alertmanager they are three.
- **When one of them is refused**, BBUI says which, keeps the others and offers to try again.
- A silence on one alert needs one only, on the label that names its host.
- The page asks the source to silence hosts, not matchers. The simulator, whose alerts all carry `host`, still makes one, so the demo does not change. `hostsOf` (`src/data/silences.ts`) learns to read the three forms. A silence that holds nothing but the host's labels and the names of `alerts.clusterWide` is a part of a host's silence, and the host counts as silenced when all the parts are active: the source says how many there are, one in the demo. Any other silence, such as one on a single alert, is read as today. Whether one alert is silenced is Alertmanager's word (`silencedBy`), as today.

### 12. The lab

With the first pull request:

- **A `bbui` service:** the runtime image under a tag of the worktree's own, never pulled, built by `lab.sh`. `BBUI_MODE=live`, `0.0.0.0:8099`, `/webui/bbui/`, a read-only root, `/tmp` in memory, `lab/users` mounted read-only, the slurmrestd token as a file of its own, `lab/users/slurmrestd.token`; a test checks that it matches what the stand-in expects, whose user becomes `bbui-reader`, since `slurm` reads as the privileged account. `mem_limit` starts at 512m and is then measured as the others were.
- **Apache** serves `/webui/bbui/` and `/webui/cluster/`. On mg1, the site listens on 8090 and plays the federator: `api/hosts` and `api/hosts/<host>`.
- **`lab/config/bbui/config.json.template`** takes the name and the links from the `BBUI_*` variables, which `compose.demo.yml` sets, because the lab's ports are variables there. It gains each setting of sections 5, 6 and 8 in the pull request that reads it: the UI warns about a key it does not know. `alerts.clusterWide` holds the six cluster-wide Slurm alerts of the lab's rules.
- **The health page** has a `bbui` line. In the tests profile, nothing is published.
- **Today's packs:** the site can answer without what BBUI proposes upstream: no `groups` field, 404 on `/config` and `api/groups` (my call). `LAB_PROPOSED=0` sets it at start, and the control API switches it on a running lab.
- **A tests variant of the render:** one host's node target and another host's BMC target lose their `host` label, as on today's sites. The hosts are not c001 or c129, which `chain.test.ts` reads, and the count stays 1044.
- **A second test runner**, on the Playwright image that `make test-e2e` uses, for the tests in a browser. The runners have no access to docker, so `lab.sh` stops and starts Prometheus itself, around the run that needs it.

`make lab-up` then gives BBUI at http://127.0.0.1:18080/webui/bbui/, beside the control page. Playing the GPU scenario there shows a real alert, from the exporter to the screen.

### 13. Delivery

Each pull request leaves a working app. `#132` is the store spec's S3.

| PR | Title | Content | Takes from #132 | Waits for |
|---|---|---|---|---|
| 0 | `fix(logs): read audit lines that end with a line feed` | The shared trim of section 8, with a test that fails first | Nothing | A turn on `src/data/normalize/{audit,loki}.ts` |
| 1 | `feat(server): live mode with the packs' login and the relay` | Sections 1, 2, 10 and 12; `/me`, the user menu; every page "Not connected yet" | `BBUI_MODE=live`, the guard on pages and API, the login cache, `/me`, the user menu | Nothing in `server/` and `lab/`. For the lab's `groups` field, #122's second pull request |
| 2 | `feat(live): read Prometheus and Alertmanager` | `src/live/` with its poller; `fromWire` by parts; the federator's host list; sections 4, 5 and 6; the banner; Alerts, the Overview's charts and tiles, the host's Metrics tab and GPUs | Nothing | PR 1, #122's three pull requests |
| 3 | `feat(live): read the packs` and two more, in `2026-12-24-real-sources-packs.md` | Section 7. 3a: the map, Hosts, Slurm. 3b: the host page, Now, `watchHosts`, a pack without `/config`. 3c: Settings, read only | Nothing | PR 2 |
| 4 | `feat(live): read Loki and slurmrestd`, as three in `2026-12-27-real-sources-logs.md` | 4a: section 8's settings, the one LogQL builder, the demo on the same labels. 4b: Loki and the event feed. 4c: the jobs; "Not connected yet" removed; the README | Nothing | PR 3. 4b also waits for the store on a live site (S4d-3) and #283 |
| 5 | `feat(live): act on the packs`, as seven in `2026-12-31-live-actions.md` | Section 11, the packs | The journal | PR 4, the store on a live site |
| 6 | `feat(live): create and expire silences` | Section 11, the silences | BBUI's audit line format in use (`pack="bbui"`) | PR 5 |

- **The read lot is announced as done after PR 4** (maintainer). The lab shows each step from PR 1.
- **I moved the federator's list from the packs' step to PR 2:** the host page's charts need to know which hosts exist.
- **#132 keeps** the database, both engines, the migrations with the copy, `/status`, `last_visit`, `hash-password` and `backup`. It no longer waits for the actions: it can start after PR 1.
- **Shared files.** PR 0 touches `src/data/normalize/{audit,loki}.ts`. PR 1 stays out of `src/data`, `src/sim` and `src/pages/{host,operations}`, so `canAct` is split in PR 2, where those files are free. From PR 2 on, `wire.ts`, `model.ts`, `source.ts` and `normalize/index.ts` are needed by every one.

**What this changes in the store spec:** the mode in a meta and not in `config.json` (section 2), the relay in GET only for reads with the paths of section 2 here (section 6), and S3's content and order ("Delivery"). **In the lab spec:** section 8 points here for the settings, and section 1 has the `bbui` service and port 8090 as built. This pull request makes those corrections.

### 14. Unverified

- slurmrestd's two headers and its 30-minute token come from its documentation, checked on 2026-12-22. The lab has a stand-in, so no test here runs against a real slurmrestd.
- The packs' and the federator's routes are read in their sources, not seen on a site. So is the 80 ms of a password check, measured in the lab's site and not in the packs.
- 512m for the lab's `bbui`.
- A site that sets Slurm's `PrivateData=jobs` may give an account with no privilege an empty list, which would read as "no jobs". The README says to check it.
- The app name `bluebanquise-ui` in a site's logs: it depends on how the service writes to journald, so S8 has to set it.
- The browser's login window on a 401 met in the background.
- The first network interface as the host's main address.
- `max` over the temperature sensors: right for a CPU, but a site whose hottest sensor is a disk or a card would see that one.

**Checked in the lab on 2026-12-22**, at `6550e68`, against its real tools:

- An empty matcher (`host=""`) means "the label is absent". The three silences of section 11 mute c017 and nothing else, and a silence on mg1 leaves the Slurm alerts of the nodes firing.
- Apache takes a request line of 8,170 bytes and answers 414 to one of 8,190. Loki takes a GET of 7,128 bytes.
- Loki's `start` is inclusive, its `end` exclusive, and a limit of 5001 is a 400.
- The union of section 5 gives one value for load, power and temperature. The query over 7 days gives the 256 GPUs.
- The lost audit events of section 8, on a real line.

**The lab cannot show** `SlurmSchedulerCycleSlow` and `SlurmSchedulerDBDQueueHigh`, which never fire there, nor a CPU alert on a compute node: `node_cpu_seconds_total` exists on 12 hosts only.

## Tests

- **Failing first:** an audit line that ends with a line feed (PR 0).
- **Unit, server:** each relay route by level, a path outside the list, `..` and encoded slashes in a path; a redirect not followed; a list of names long enough to be split; the user's `Authorization` not forwarded; a tool's 401 turned into 502; the timeouts; one check for ten requests together; the cache emptied by a users file; the token file read again; the shared slurmrestd answer when one reader leaves and when it fails; the audit line of a refused write; an unset variable in the built-in template and in a mounted one; each refusal to start.
- **Unit, live source**, on a fake `fetch` and a fake clock: each row of section 9's table; no read for a role that cannot; a slow read never doubled; the hidden tab; the corrected clock.
- **Unit, silences:** the demo's one silence on a host still shows; a silence on one alert reads as today; two parts of three do not make a host silenced.
- **`fromWire` by parts:** each part missing, alone, gives a snapshot that every page renders.
- **The simulator through the same path:** the existing suites pass unchanged, and `make test-screens` shows no difference, except the LogQL text and Loki's tile in PR 4.
- **Lab** (`make lab-test`), against the real tools:
  1. 401 with the realm without a login; akim (viewer) and jdoe (operator) on each relay route;
  2. an alert's host read from `host`, from `node`, and from `instance` with its port;
  3. a host's load, temperature and power, non-empty. The render's tests variant covers the `instance` form of tests 2 and 3;
  4. an audit line of an action appears in the feed, with its author;
  5. in the browser, every page renders when the site answers as today's packs;
  6. Prometheus stopped: the banner, the data kept, then the recovery;
  7. a silence on mg1 leaves a Slurm alert of c017 firing, and a silence on c017 mutes it. The test posts both alerts itself (`amPost`), since the real rules wait minutes. A silence on mg1 also leaves `SlurmJobsPendingHigh` firing.
- **End to end in the lab's browser:** the login window's credentials reach BBUI and the packs; the pages in live mode show no "Demo", no Director, and request no simulator chunk.

## Files

- **New:** `src/live/`, `src/data/promql.ts`, `src/data/logql.ts` (from `src/pages/logql.ts`), `src/data/matchers.ts`, `src/data/hostOf.ts`, `src/app/SourceBanner.tsx`, `server/auth/login.ts` (the cache), `server/relay/`, `server/http/live.ts`, `lab/config/bbui/`, `lab/site/http/federator.ts`.
- **Changed:** `src/main.tsx`, `src/app/{role,RoleProvider,Shell,useIdentify,sources}`, `src/config.ts` and `docker/config.json.template` (the new settings), `src/data/{source,wire,model,feed}.ts`, `src/data/normalize/*`, the pages of section 7, `server/{main,settings}.ts`, `server/auth/users.ts`, `server/http/{handler,configJson}.ts`, `Dockerfile`, `lab/{compose*.yml,lab.sh}`, `lab/config/apache/`, `lab/site/{health,main}.ts`, `Makefile`.
- **Docs:** `README.md` (live mode, its variables, what is missing until the store), `docs/monitoring-requirements.md` (labels, the settings, the temperature; a site that measures Slurm from one machine should fill `alerts.clusterWide`), `lab/reference/README.md` (the `groups` proposal), the two specs above.

## Left to the builder

- How the pollers are scheduled, within the periods and rules of section 3.
- The exact place and wording of the smaller messages, in the UI's tone.
- Whether `node:http` or `fetch` calls the tools.
- How the 33 uses of `canAct` split, file by file, by the table of section 1.
- The order of commits inside each pull request.

## Decisions

**The maintainer's, 2026-12-22:** every page in read only as the first lot; the logins taken ahead from #132; Now kept read only, the store's parts hidden; the actions right after the read, with the packs' audit lines as the trace (the store came first, so BBUI's journal has them too); the `groups` field, no Prometheus fallback, and BBUI working without it; source by source; a silent source's last data kept and marked; Settings read only in live mode; one silence per label, shown as one; a line on Alerts for what did not reach Alertmanager; a setting for the alerts about the whole cluster.

**Mine, to check while reading:** the mode in a meta tag; absent controls rather than disabled ones; the periods of section 3; the corrected clock; the hottest sensor; no demo defaults on a live site; the 10 minutes of the Groups tab; `{host}-bmc`; the GPUs seen in the last 7 days; the empty matchers of the silences; `slurm.timeZone`; following the logs by polling every 5 s; 100 hosts in maintenance read in detail; "not installed" on a 404; the host list in PR 2.
