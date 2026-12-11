# BlueBanquise UI POC Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One container (`docker run -p 8080:8080 bluebanquise-ui`) serving a Cosmos-styled single-page
app that shows a simulated 488-host BlueBanquise cluster: five screens, clickable actions, roles,
the Customizer, and two scripted incidents.

**Architecture:** Vite + React SPA. A `DataSource` interface feeds every screen; the POC's only
implementation, `SimulatorSource`, runs a seeded in-browser world, **serializes it into the real
wire formats** (BlueBanquise summary contract v1, Alertmanager v2, Loki, slurmrestd) and runs
them through the same normalizers phase 2 will use, so phase 2 swaps the transport only.
Served by nginx-unprivileged, with `config.json` rendered from env at start.

**Tech Stack:** React 19, TypeScript, Vite, Tailwind CSS 4, `@sckyzo/cosmos-theme` /
`@sckyzo/cosmos-react` / `@sckyzo/cosmos-charts` 0.9.0, React Router, Vitest, Playwright,
pnpm 10 (corepack), nginx-unprivileged, GitHub Actions, GHCR.

**Spec:** `docs/superpowers/specs/2026-12-11-bluebanquise-ui-poc-design.md`
**Behavior reference:** `mockup/src/model.js` (simulator rules, scenarios, baseline) and
`mockup/src/ui.js` (layouts). Port the behavior, not the code structure.

## Global Constraints

- Cosmos: `@sckyzo/cosmos-theme`, `@sckyzo/cosmos-react`, `@sckyzo/cosmos-charts` pinned to exactly `0.9.0`.
- App setup follows Cosmos `docs/getting-started.md` (Vite recipe) to the letter, including both `@source` lines (react and charts). A deviation is a Cosmos bug to report, not to work around.
- A Cosmos prop is used only if the docs, a story or `node_modules/@sckyzo/cosmos-react/dist/index.d.ts` show it.
- Container-first: the host needs `docker`, `make`, `git` only. Toolchain image `node:26-bookworm-slim` + `corepack@0.36.0`, `packageManager: pnpm@10.33.4`, like Cosmos.
- English-only UI. Default appearance: theme `deep-blue`, accent `blue`.
- Runtime image: non-root, listens on `8080`, works with `docker run --read-only --tmpfs /tmp`.
- No dead code: no `HttpSource`, no reverse-proxy locations, no unused export in the POC.
- Seeded PRNG `mulberry32(20261211)`: the same demo every time. One tick per second.
- BlueBanquise semantics (each one is a test somewhere below):
  - errors stay latched until acknowledged;
  - maintenance means no loop probe, no event and no action;
  - powered off is `ok` for Operation, a BMC that does not answer is `error`;
  - data older than 3 × refresh is `unknown`;
  - federated priority is maintenance > error > unknown > ok, and a pack with no opinion does not count;
  - Slurm drained/draining is `maintenance`, down is `error`;
  - a drain reason is stored as `[<user>] <reason>`;
  - a viewer gets the summaries only.
- Reasons: drain reason one line, ≤ 200 chars, not starting with `-`; Supervision reasons and notes one line, ≤ 1000 chars, no control character.
- Commits: conventional commits (`feat(sim): …`), written as the maintainer, no trailer.

## Review Focus

1. **A malformed node set** (`c[010-001]`, `c[001-`, `zz9`, a storage host in a drain) must give an inline error and send nothing. It must never crash or act on part of the set. → Task 4 (nodeset tests) and Task 12 (drain form e2e).
2. **A pasted multi-line or oversized reason** must be refused with a message, never truncated silently. → Task 5 and Task 6 (`validateReason` tests).
3. **A broken `config.json`**, from a `"` in `BBUI_CLUSTER_NAME` or invalid JSON, must still start the app on defaults, with a visible warning banner. → Task 2 (`loadConfig` tests) and Task 15 (e2e with a bad env).
4. **A role downgrade while a host page or an action dialog is open** must lock the page at once, close the dialog and send no action. → Task 11 (e2e).
5. **A demo left running for hours** must keep memory bounded: logs 2000, events 400, action jobs 60, console 400 lines/host, notifications 40. → Task 8 (10 000-tick cap test).

---

## File Structure

```
Dockerfile                     runtime image (build stage → nginx-unprivileged)
docker/Dockerfile.dev          toolchain image
docker/nginx.conf              main conf: temp paths in /tmp, includes /tmp/conf.d/*.conf
docker/bbui.conf.template      server :8080, SPA fallback, gzip, cache, /config.json
docker-compose.yml             dev service (vite on 5173)
Makefile, devctl               container-first wrappers
package.json, tsconfig.json, vite.config.ts, eslint.config.js, playwright.config.ts, index.html
src/main.tsx                   boot: config, appearance, source, router
src/index.css                  Cosmos CSS setup (getting-started)
src/config.ts                  runtime config load + validation
src/data/wire.ts               real API shapes (summary v1, AM v2, Loki, slurmrestd subset)
src/data/model.ts              domain model the screens read
src/data/normalize.ts          wire → model (the phase-2 adapters' core)
src/data/rules.ts              BlueBanquise state rules (pure)
src/data/validate.ts           reason / node set validation (pure)
src/data/source.ts             DataSource + Actions interfaces, React context, hooks
src/sim/rng.ts                 mulberry32
src/sim/nodeset.ts             expand / fold
src/sim/inventory.ts           groups, hosts, probes per group
src/sim/world.ts               mutable world, baseline, tick, caps
src/sim/supervision.ts         probe pass, latch, on_fail, ack, maintenance, note
src/sim/slurm.ts               scheduler, drain, resume, requeue
src/sim/operation.ts           power actions, console, boot sequence
src/sim/alerts.ts              derived + static alerts, silences, group_wait
src/sim/logs.ts                log line generator
src/sim/jobs.ts                action jobs + AUDIT
src/sim/serialize.ts           world → wire formats
src/sim/scenarios.ts           scenarios + director engine
src/sim/index.ts               createSimulatorSource(): DataSource
src/app/                       Shell, routes, RoleProvider, Customizer, palette, notifications, Director
src/components/                ClusterMap, StateBadge, ReasonDialog, PowerMenu, Feed
src/pages/                     Overview, Host, Slurm, Alerts, Logs, NotFound
tests/e2e/                     Playwright specs
.github/workflows/ci.yml, release.yml
README.md, docs/issues/cosmos-nodegrid-custom-status.md
```

Unit tests sit next to their file (`*.test.ts`) as in Cosmos.

---

### Task 1: Repository bootstrap, container-first toolchain

**Files:**
- Create: `docker/Dockerfile.dev`, `docker-compose.yml`, `Makefile`, `devctl`, `package.json`, `tsconfig.json`, `vite.config.ts`, `eslint.config.js`, `.prettierrc`, `index.html`, `src/main.tsx`, `src/index.css`, `src/app/App.tsx`, `src/app/App.test.tsx`, `.gitignore`, `LICENSE` (MIT, as Cosmos)

**Interfaces:**
- Produces: make targets `build-image`, `install`, `dev`, `lint`, `format`, `typecheck`, `test`, `build`, `check` (= lint + typecheck + test + build); `./devctl run <cmd>`.

- [ ] **Step 1:** `git init -b main`. Write `docker/Dockerfile.dev` modelled on Cosmos `config/docker/Dockerfile.dev` (node 26 slim, corepack, uid/gid args) and `devctl`/`Makefile` modelled on Cosmos `devctl` (same `docker run --rm -v $(pwd):/workspace -w /workspace -u uid:gid -e HOME=/home/node` wrapper).
- [ ] **Step 2:** Scaffold the Vite React-TS app per Cosmos getting-started, add the three Cosmos packages at `0.9.0`, `react-router`, `vitest`, `jsdom`, `@testing-library/react`. Put the CSS of getting-started in `src/index.css` verbatim plus the charts `@source` line.
- [ ] **Step 3: Write the failing test** `src/app/App.test.tsx`: `renders the product name` — render `<App />`, `expect(screen.getByText('BlueBanquise')).toBeInTheDocument()`.
- [ ] **Step 4:** Run `make test` → FAIL (no App yet). Implement `App()` rendering a Cosmos `Button` and the text `BlueBanquise`. Run `make test` → PASS. Run `make check` → all green; `make build` CSS is larger than 200 kB (proves `@source` works, see getting-started).
- [ ] **Step 5: Commit** `chore: bootstrap the app with Vite, React and Cosmos 0.9.0`

### Task 2: Shell, routes, roles, Customizer

**Files:**
- Create: `src/app/Shell.tsx`, `src/app/routes.tsx`, `src/app/RoleProvider.tsx`, `src/app/appearance.ts`, `src/app/appearance.test.ts`, `src/config.ts`, `src/config.test.ts`, `src/app/ConfigBanner.tsx`, `src/pages/NotFound.tsx`, placeholder pages `src/pages/{Overview,Host,Slurm,Alerts,Logs}.tsx`
- Modify: `src/main.tsx`, `src/app/App.tsx`

**Interfaces:**
- Produces: `type Role = 'viewer' | 'operator' | 'admin'`; `useRole(): { role: Role; setRole(r: Role): void; canAct: boolean }` (`canAct` = role ≠ viewer); `RequireOperator({ children, what })` renders the Cosmos `EmptyState` "<what> need the operator level" for viewers. `loadAppearance(): CustomizerValue`, `saveAppearance(v)`; storage key `bbui.appearance`. Routes: `/`, `/hosts/:name`, `/slurm`, `/alerts`, `/logs`, `*`.
  - `loadConfig(): Promise<{ config: Config; warning: string | null }>` (fetches `/config.json`), `useConfig(): Config`, where `Config = { clusterName: string; links: { grafana: string; explore: string; alertmanager: string; prometheus: string } }`. Defaults: `atlas`, `http://mg1:3000/d/bb-node/node`, `http://mg1:3000/explore`, `http://mg1:9093`, `http://mg1:9090`. `ConfigBanner` shows the warning with Cosmos `AlertBanner`.

- [ ] **Step 1: Failing tests** `appearance.test.ts`: `defaults to deep-blue and blue` (`loadAppearance()` with empty storage → `theme: 'deep-blue'`, `accent: 'blue'`), `round-trips a saved value`, `ignores a corrupt stored value` (storage holds `'{'` → defaults, no throw).
- [ ] **Step 2: Failing tests** `config.test.ts`:
  - `invalid JSON gives defaults and a warning`;
  - `a non-http link is rejected with a warning`;
  - `a missing file gives defaults and no warning`.
- [ ] **Step 3:** Run → FAIL. Implement the appearance helpers on top of `CUSTOMIZER_DEFAULT_VALUE` and `applyAppearance` (Cosmos appearance guide, Customizer section), then `loadConfig`. Run → PASS.
- [ ] **Step 4:** Build `Shell` from the Cosmos Application shell docs and the `AppShell` story: sidebar sections Monitoring (Overview, Slurm, Alerts, Logs), Watch list (filled in Task 10), Tools (Grafana, Alertmanager, Prometheus, Loki · Explore). Topbar: page title, `CommandPaletteTrigger` (wired in Task 14), the "Simulated cluster" badge, notifications button, the Customizer icon opening `Customizer` (controlled; host applies `layout`/`sidebar`/`container` as the guide's table says), user menu with the role switcher. Wire React Router through `LinkProvider` (Cosmos refs-and-routing guide). Slurm, Logs and Host routes are wrapped in `RequireOperator` (spec 6.4).
- [ ] **Step 5:** `make check` → PASS. Manual: `make dev`, every route reachable from the sidebar, Customizer changes apply live and survive a reload.
- [ ] **Step 6: Commit** `feat(app): add the shell, routes, roles, Customizer and runtime config`

### Task 3: Wire formats, domain model, normalizers, rules

**Files:**
- Create: `src/data/wire.ts`, `src/data/model.ts`, `src/data/normalize.ts`, `src/data/normalize.test.ts`, `src/data/rules.ts`, `src/data/rules.test.ts`, `src/data/fixtures/*.json`

**Interfaces:**
- Produces (`wire.ts`):
  - `PackState = 'ok' | 'error' | 'maintenance' | 'unknown'`;
  - `SummaryV1` `{ contract: 1; pack: string; version: string; as_of: number; refresh: number; cluster: { state: PackState; text: string }; hosts: Record<string, { state: PackState; text: string; url: string; as_of: number }> }`;
  - `AmAlertV2` (`fingerprint`, `labels`, `annotations`, `startsAt`, `endsAt`, `status: { state: 'active' | 'suppressed' | 'unprocessed'; silencedBy: string[]; inhibitedBy: string[] }`);
  - `AmSilenceV2`;
  - `LokiQueryResponse` (`data.result[]` with `stream` labels and `values: [nsString, line][]`);
  - `SlurmrestdJobs`: the subset `job_id`, `name`, `user_name`, `account`, `partition`, `nodes`, `cpus`, `job_state`, `start_time`, `submit_time`, `state_reason`. Check the field names in the slurmrestd OpenAPI (Context7) before writing them.
  - Supervision host detail, events and Operation console: copy the field names from the pack code in `bluebanquise/user_interface` (`bluebanquise-<pack>-api`).
- Produces (`model.ts`): `PowerState = 'on' | 'off' | 'bmc' | 'unknown'`, `SlurmState = 'idle' | 'mix' | 'alloc' | 'drain' | 'down'`, `Host`, `Alert` (`fp`, `name`, `severity: 'critical' | 'warning' | 'info'`, `host: string | null`, `rack?`, `summary`, `since`, `state: 'firing' | 'pending' | 'silenced'`), `LogLine`, `SlurmJob`, `ClusterEvent` (`kind: 'Error' | 'Action' | 'Acknowledge' | 'MaintenanceStart' | 'MaintenanceEnd' | 'Note' | 'Firing' | 'Resolved' | 'AUDIT'`), `ActionJob`, `SourceId = 'supervision' | 'operation' | 'slurm' | 'alertmanager' | 'prometheus' | 'loki'`, `Snapshot`.
- Produces (`rules.ts`): `isStale(asOf, refresh, now): boolean`, `powerPackState(p: PowerState, stale: boolean): PackState`, `slurmPackState(s: SlurmState | null, stale: boolean): PackState | null`, `fedState(states: (PackState | null)[]): PackState`, `hasHiddenError(fed: PackState, states: (PackState | null)[], latched: boolean): boolean`.
- Produces (`normalize.ts`): `fromSummaries(sums: SummaryV1[], now): Map<string, Record<string, PackState>>`, `fromAmAlerts(a: AmAlertV2[]): Alert[]`, `fromLoki(r: LokiQueryResponse): LogLine[]`, `fromSlurmrestd(j: SlurmrestdJobs): { running: SlurmJob[]; pending: SlurmJob[] }`.

- [ ] **Step 1: Failing tests** `rules.test.ts`:
  - `maintenance beats error`: `fedState(['error', 'maintenance'])` → `'maintenance'`;
  - `error beats unknown beats ok`;
  - `a pack with no opinion does not count`: `fedState(['ok', null])` → `'ok'`;
  - `old data turns grey`: `isStale(0, 60, 180_001)` → `true` and `isStale(0, 60, 180_000)` → `false`;
  - `powered off is ok, BMC error is error`;
  - `drained is maintenance, down is error`;
  - `stale Slurm data is unknown`;
  - `an error under maintenance is flagged`: `hasHiddenError('maintenance', ['error', 'maintenance'], false)` → `true`.
- [ ] **Step 2: Failing tests** `normalize.test.ts` on fixtures written from the README examples (the supervision summary in the federator README, an AM v2 alert with `status.state: 'suppressed'` → `state: 'silenced'`, a Loki response with two streams → lines sorted by time, labels `host`, `unit`, `level` mapped).
- [ ] **Step 3:** Run → FAIL. Implement. Run → PASS.
- [ ] **Step 4: Commit** `feat(data): add the wire formats, the domain model and the BlueBanquise rules`

### Task 4: Simulator core and DataSource

**Files:**
- Create: `src/sim/rng.ts`, `src/sim/nodeset.ts`, `src/sim/nodeset.test.ts`, `src/sim/inventory.ts`, `src/sim/inventory.test.ts`, `src/sim/world.ts`, `src/sim/world.test.ts`, `src/sim/serialize.ts`, `src/sim/index.ts`, `src/data/source.ts`, `src/data/validate.ts`, `src/data/validate.test.ts`

**Interfaces:**
- Consumes: Task 3 types, rules, normalizers.
- Produces:
  - `expand(ns: string): string[]` (throws `NodesetError` with a readable message);
  - `fold(names: string[]): string`;
  - `GROUPS`: `fn_compute c[001-384]` (cpu, 128 cores), `fn_gpu g[001-064]` (gpu, 96 cores, 4 GPUs), `fn_management mg[1-2]`, `fn_login login[1-4]`, `fn_storage mds[1-2],io[01-24]`, `fn_service svc[1-8]`. 488 hosts; `hw_`, `os_` and rack values as in the mockup;
  - `probesFor(group): [name, args][]`;
  - `World` with `tick(now)` and `caps`;
  - `createWorld(seed = 20261211, now)`;
  - `serialize(world, now): { summaries: SummaryV1[]; alerts: AmAlertV2[]; silences: AmSilenceV2[]; logs: LokiQueryResponse; jobs: SlurmrestdJobs; … }`.
- Produces (`source.ts`):
  - `interface DataSource { subscribe(l: () => void): () => void; getSnapshot(): Snapshot; hostDetail(name: string): HostDetail | null; act: Actions }`;
  - `DataSourceProvider`;
  - `useSnapshot<T>(select: (s: Snapshot) => T): T`, built on `useSyncExternalStore`, with a new `Snapshot` object per tick.
- Produces (`validate.ts`):
  - `validateReason(text: string, max: 200 | 1000, opts?: { noLeadingDash?: boolean }): string | null` (returns the error message or null);
  - `parseNodeset(input: string, accept: (name: string) => string | null): { hosts: string[] } | { error: string }`.

- [ ] **Step 1: Failing tests**
  - nodeset: `expand('c[001-004,010]')` → 5 names with zero padding kept; `fold(['c001','c002','c003','c010'])` → `'c[001-003,010]'`; `expand('c[010-001]')` and `expand('c[001-')` throw `NodesetError`.
  - inventory: 488 hosts, 448 Slurm nodes, `g042` in `fn_gpu`.
  - world: `same seed, same world after 60 ticks` (deep-equal snapshots); baseline holds c017 latched + drained, io07 latched, c145 down, c330 BMC error, c211/c212 maintenance + drained (c212 off), g013 maintenance, c098 drained, c301–c303 never probed, g042 running pinned job 48107.
  - validate:
    - `parseNodeset('c[001-', …)` → error;
    - `parseNodeset('io01', slurmOnly)` → error naming `io01`;
    - `validateReason('a\nb', 200)` → error;
    - `validateReason('x'.repeat(201), 200)` → error;
    - `validateReason('-x', 200, { noLeadingDash: true })` → error;
    - `validateReason('disk swap', 200)` → `null`.
- [ ] **Step 2:** Run → FAIL. Implement. `createSimulatorSource()` runs `setInterval(tick, 1000)`. Each tick it builds the snapshot via `serialize` → `normalize`, so every value a screen shows went through a normalizer. Run → PASS.
- [ ] **Step 3: Commit** `feat(sim): add the seeded world, node sets and the DataSource`

### Task 5: Supervision simulation

**Files:** Create `src/sim/supervision.ts`, `src/sim/supervision.test.ts`, `src/sim/jobs.ts`

**Interfaces:**
- Produces:
  - `probePass(w, host, now): boolean`;
  - `ack(w, hosts, reason, user)`, `maintStart(w, hosts, reason, user)`, `maintStop(w, hosts, reason, user)`, `note(w, host, text, user)`;
  - `startJob(w, { pack, action, hosts, reason?, stepMs, parallel, perHost }): ActionJob`;
  - `audit(w, pack, action, hosts, result, job, message)`. The line format is copied from the supervision README: `AUDIT user="…" pack="…" action="…" hosts="…" result="…" job="…" message="…"`.

- [ ] **Step 1: Failing tests:**
  - `an error stays latched after the probe passes again`;
  - `acknowledging an error still present writes a new Error on the next pass`;
  - `a host in maintenance is skipped by the loop and gets no event or action`;
  - `an on-demand probe still runs in maintenance`;
  - `on_fail drains a Slurm node 1.6 s after the first error, with reason "supervision: <probes>"` (fake timers; requeuing its jobs is Task 6);
  - `the ssh gate fails every ssh_ probe but check_bmc still runs`;
  - `ack with a multi-line reason throws and changes nothing`.
- [ ] **Step 2:** Run → FAIL. Implement (port `probePass`, `runOnFail`, `ACT.ack/maint*/note` from the mockup). Run → PASS.
- [ ] **Step 3: Commit** `feat(sim): simulate Supervision probes, latching and maintenance`

### Task 6: Slurm simulation

**Files:** Create `src/sim/slurm.ts`, `src/sim/slurm.test.ts`

**Interfaces:**
- Produces: `spawnJob`, `endJob`, `requeue`, `schedule(w, now)` (keeps allocation at or below 0.82; arrival p = 0.4/tick, end p = 0.004/job/tick; never ends a `pinned` job), `drain(w, hosts, reason, user): ActionJob` (160 ms per node, sequential), `resume(w, hosts, user): ActionJob`, `slurmState(node): SlurmState`.

- [ ] **Step 1: Failing tests:**
  - `drain stores "[jdoe] disk swap"`;
  - `a drain reason over 200 chars, multi-line or starting with "-" is refused`;
  - `draining while jobs run reports draining, then drained`;
  - `allocation stays within 0.70–0.85 over 600 ticks`;
  - `resume clears drain and down`;
  - `a node that is drained, down, off or in maintenance gets no new job`;
  - `an on_fail drain requeues the node's running jobs at the head of the queue, reason "Requeued"`.
- [ ] **Step 2:** Run → FAIL. Implement. Run → PASS.
- [ ] **Step 3: Commit** `feat(sim): simulate the Slurm scheduler, drain and resume`

### Task 7: Operation simulation

**Files:** Create `src/sim/operation.ts`, `src/sim/operation.test.ts`

**Interfaces:**
- Produces:
  - `type PowerAction = 'on' | 'off' | 'reset' | 'pxe' | 'disk' | 'bios'`;
  - `power(w, hosts, action, user): ActionJob` (batches of 16, 1.3 s per batch);
  - `consoleOf(w, host): ConsoleLine[]`, capped at 400;
  - `bootSequence(w, host, delayMs)`.

- [ ] **Step 1: Failing tests:**
  - `power off is not an Operation error` (`powerPackState` stays `ok`);
  - `power off kills the jobs and marks a non-drained node down "Not responding"`;
  - `reset appends the boot sequence ending with "<host> login: "`;
  - `a BMC error host fails the job with "BMC error: no answer"`;
  - `32 hosts run in 2 batches`.
- [ ] **Step 2:** Run → FAIL. Implement. Run → PASS.
- [ ] **Step 3: Commit** `feat(sim): simulate power actions and conman consoles`

### Task 8: Alerts and logs simulation

**Files:** Create `src/sim/alerts.ts`, `src/sim/alerts.test.ts`, `src/sim/logs.ts`, `src/sim/caps.test.ts`

**Interfaces:**
- Produces:
  - `computeAlerts(w, now)`: derives `BlueBanquiseHostError`, `NodeBMCUnreachable` and `NodeDown` (with the `rack` label), plus the static ones of the baseline (mockup list);
  - pending alerts fire at `fireAt`;
  - silences matched on `alertname` and/or `host`;
  - `silence(w, fp, hours, user)`, `expireSilence(w, id)`;
  - `GROUP_WAIT_MS = 4000`: one notification per `alertname` group;
  - `genLogs(w, now)` (2–6 lines per tick, templates from the mockup).

- [ ] **Step 1: Failing tests:**
  - `32 NodeDown alerts within 3 s give one notification` (fake timers);
  - `a silenced alert is "silenced", not firing, and does not notify`;
  - `a resolved alert writes a Resolved event`;
  - `caps hold after 10 000 ticks` (logs ≤ 2000, events ≤ 400, jobs ≤ 60, console ≤ 400, notifications ≤ 40).
- [ ] **Step 2:** Run → FAIL. Implement. Run → PASS.
- [ ] **Step 3: Commit** `feat(sim): simulate Alertmanager alerts, silences and Loki logs`

### Task 9: ClusterMap component and the Cosmos issue

**Files:** Create `src/components/ClusterMap.tsx`, `src/components/mapLayers.ts`, `src/components/mapLayers.test.ts`, `docs/issues/cosmos-nodegrid-custom-status.md`

**Interfaces:**
- Produces:
  - `type Layer = 'fed' | 'sup' | 'power' | 'slurm' | 'alerts'`;
  - `cellClass(host: Host, layer: Layer, snapshot: Snapshot): string`;
  - `legend(layer, snapshot): { key: string; label: string; count: number }[]`;
  - `<ClusterMap layer groups onHostClick? />`. Cells are 14 px with a 3 px gap; groups `fn_compute` and `fn_gpu` take full width, the others sit side by side. The tooltip shows one row per source. A click opens `/hosts/:name` for operators and shows a toast for viewers.
- Colors (validated, spec section 8):
  - status: ok `#12b76a`, error `#f04438`, warning `#f79009`, maintenance `#2e90fa` with a 135° hatch, unknown `#98a2b3` at 55% opacity;
  - power off: a 2 px ring in `#667085`;
  - Slurm: idle `#12b76a`, mixed `#0ba5ec`, allocated `#6172f3`, drained hatched `#f79009`, down `#f04438`;
  - a red dot for an error under maintenance.

- [ ] **Step 1: Failing tests:**
  - `off and unknown get different classes on the power layer`;
  - `a non-Slurm host is "none" on the Slurm layer`;
  - `c017 shows the hidden-error dot on the federated layer only`;
  - `legend counts sum to 488`.
- [ ] **Step 2:** Run → FAIL. Implement with Cosmos tokens (`--color-*`) through Tailwind classes. Run → PASS.
- [ ] **Step 3:** Write the issue draft: a custom status palette for `NodeGrid` (per-node color or class, a second encoding, a corner marker), with the BlueBanquise use case. The maintainer files it; switch to `NodeGrid` when it ships.
- [ ] **Step 4: Commit** `feat(map): add the cluster map with the five layers`

### Task 10: Overview page

**Files:** Modify `src/pages/Overview.tsx`; create `src/components/Feed.tsx`, `src/components/feed.ts`, `src/components/feed.test.ts`, `src/components/StateBadge.tsx`

**Interfaces:**
- Consumes: `useSnapshot`, `ClusterMap`.
- Produces: `groupEvents(evs: ClusterEvent[], windowMs = 10_000): GroupedEvent[]`, which merges same `kind` + `src` events on many hosts within the window, even interleaved, and carries `hosts: string[]`. `<StateBadge state />`. The sidebar watch list (non-ok hosts, worst first, 6 at most).

- [ ] **Step 1: Failing tests:** `interleaved Error/Action events of 31 hosts give 2 rows`, `events 11 s apart stay separate`.
- [ ] **Step 2:** Run → FAIL. Implement `groupEvents`. Run → PASS.
- [ ] **Step 3:** Build the page as in the mockup.
  - KPIs: `KpiCard` × 4 (hosts with a segmented bar, firing alerts by severity, CPU allocated with a `Sparkline`, power state with a `Sparkline`).
  - Source tiles × 6, with `StaleBadge` when old.
  - Left column: map card with a `SegmentedControl` for the layers, then a cluster power chart (`RealtimeChart` or `LineAreaChart`, from the charts guide).
  - Right column: firing alerts (6), then the activity feed (30 grouped rows).
  - Full width at the bottom: recent actions (`DataTable`).
  - Hover tooltip and crosshair on every chart.
- [ ] **Step 4:** `make check` → PASS. Manual check in `make dev`.
- [ ] **Step 5: Commit** `feat(overview): add the cluster overview`

### Task 11: Host page and actions

**Files:** Modify `src/pages/Host.tsx`, `Makefile` (`test-e2e`); create `src/components/ReasonDialog.tsx`, `src/components/PowerMenu.tsx`, `src/components/Console.tsx`, `playwright.config.ts`, `tests/e2e/roles.spec.ts`

**Interfaces:**
- Consumes: `DataSource.hostDetail`, `act`, `validateReason`, `useRole`.
- Produces: `<ReasonDialog title text max onConfirm />`, built on Cosmos `Modal`. Confirm stays disabled until `validateReason` returns `null`, and a live counter shows `n/max`.

- [ ] **Step 1:** Build the page from the mockup.
  - Header: crumbs, groups, federated badge plus an "error under maintenance" badge, and 4 source tiles.
  - Actions:
    - Probe now;
    - Acknowledge, enabled only when latched;
    - Start/Stop maintenance;
    - Drain/Resume, Slurm nodes only;
    - Power menu: off and reset confirm first;
    - Add note;
    - admin only: "Edit inventory", disabled, "coming next".
  - Probes: `HealthCheckList`.
  - Metrics: `Sparkline` × 4.
  - Alerts list.
  - Events: `Timeline`.
  - Drift table: the inventory value next to the found value, mismatches highlighted.
  - Inventory: `DescriptionList`.
  - Tabs: Logs (`LogViewer`) and Console. The console is a following terminal with conman lines and keeps the scroll position when the user scrolls up.
  - Deep links: a toast with the target URL built from `config.json`.
- [ ] **Step 2: Failing e2e** `roles.spec.ts`:
  - `viewer sees the lock on /hosts/c017, /slurm and /logs`;
  - `switching to viewer with the Drain dialog open closes it and sends nothing`: count the AUDIT lines before and after.
- [ ] **Step 3:** Add `playwright.config.ts` (base URL: the compose dev server) and `make test-e2e`, which runs `mcr.microsoft.com/playwright:v1.64.1-noble` on the compose network as Cosmos does. Run `make test-e2e` → FAIL. Implement the role-change handling: subscribe to role changes, close the open dialog, re-render the guard. Run → PASS.
- [ ] **Step 4: Commit** `feat(host): add the host page and its actions`

### Task 12: Slurm page

**Files:** Modify `src/pages/Slurm.tsx`; create `tests/e2e/slurm.spec.ts`

- [ ] **Step 1:** Build the page from the mockup:
  - KPIs × 4;
  - partitions with segmented bars (idle, mixed, allocated, drained, down);
  - the drain/resume form;
  - the node map (Slurm layer, `fn_compute` + `fn_gpu`);
  - "out of production": node, state, reason with its age, Resume;
  - jobs: Running/Pending `SegmentedControl`, nodes truncated with the full value in a tooltip;
  - last Slurm actions.
- [ ] **Step 2: Failing e2e** `slurm.spec.ts`:
  - `c[010-001] shows the range error and Drain stays disabled`;
  - `io01 shows "Not Slurm nodes: io01"`;
  - `drain c[001-004] "disk swap" lists 4 nodes as "[jdoe] disk swap"`.
- [ ] **Step 3:** Run → FAIL. Wire the form to `parseNodeset` + `validateReason({ noLeadingDash: true })`. Run → PASS.
- [ ] **Step 4: Commit** `feat(slurm): add the Slurm page with drain and resume on node sets`

### Task 13: Alerts and Logs pages

**Files:** Modify `src/pages/Alerts.tsx`, `src/pages/Logs.tsx`; create `src/pages/logql.ts`, `src/pages/logql.test.ts`

**Interfaces:** Produces `toLogQL({ host, group, levels, contains }): string`, shown read-only and sent with the Explore deep link.

- [ ] **Step 1: Failing tests:**
  - `toLogQL({ host: 'g04', levels: ['error'] })` → `{job="systemd-journal", host=~"g04.*"} | level=~"error"`;
  - a node set host gives an alternation of the expanded names (4 shown, then `|…`);
  - an invalid node set falls back to the raw text without throwing.
- [ ] **Step 2:** Run → FAIL. Implement. Run → PASS.
- [ ] **Step 3:** Alerts page:
  - severity chips;
  - state `SegmentedControl` (all, firing, pending, silenced);
  - search;
  - groups by `alertname`, foldable, showing the `rack` label and node sets;
  - per alert: "Silence 2 h" for operators;
  - Silences card with Expire;
  - Routing card (static text from the mockup).
- [ ] **Step 4:** Logs page:
  - filters: host, group, levels, contains;
  - `LogViewer` keeping 400 lines;
  - Pause/Resume live, with a "n new lines while paused" count;
  - clicking a host filters on it;
  - Open in Explore.
- [ ] **Step 5: Commit** `feat(alerts,logs): add the Alertmanager and Loki pages`

### Task 14: Command palette, notifications, Director

**Files:** Create `src/sim/scenarios.ts`, `src/sim/scenarios.test.ts`, `src/app/Palette.tsx`, `src/app/Notifications.tsx`, `src/app/Director.tsx`

**Interfaces:**
- Produces:
  - `SCENARIOS: { id: 'gpu' | 'rack'; title: string; steps: { label: string; view?: string; run(w): void }[] }[]`, with the steps verbatim from spec 6.5 and the mockup;
  - `createDirector(w): { select(id); next(); autoplay(on: boolean); follow: boolean; freezeOperation(on: boolean); reset() }`.

- [ ] **Step 1: Failing tests:**
  - `gpu scenario ends with g042 ok, resumed, no GPU alert`: run every step, advance fake timers 20 s between steps;
  - `gpu step 4 latches g042 and drains it with "supervision: ssh_check_gpu_nvidia,drift"`;
  - `rack step 1 puts c[129-160] in NodeDown with one notification`;
  - `freezing Operation turns ok hosts unknown after the stale threshold`.
- [ ] **Step 2:** Run → FAIL. Implement. Run → PASS.
- [ ] **Step 3:** UI pieces:
  - Palette: Cosmos `CommandPalette` on Ctrl/Cmd + K. It lists pages and hosts; a node set input offers Probe, Drain…, Start maintenance… and Power reset… (all through `parseNodeset`).
  - Notifications: bell with an unread count, Cosmos `NotificationsPanel`, toasts through the Cosmos `Toaster`.
  - Director panel: hidden, opened by `Shift+D` or `?director=1`. Next step on the button, `→` or `PageDown`, unless focus is in a field. Autoplay waits 7 s per step. Follow navigates to each step's view. It also has "Freeze Operation data" and "Reset cluster".
- [ ] **Step 4: Commit** `feat(demo): add the command palette, notifications and the Director`

### Task 15: Runtime image, config, CI and e2e

**Files:** Create `Dockerfile`, `docker/nginx.conf`, `docker/bbui.conf.template`, `tests/e2e/smoke.spec.ts`, `tests/e2e/scenario.spec.ts`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`; modify `Makefile` (`image`, `run`, `test-e2e-image`), `playwright.config.ts` (base URL from `E2E_BASE_URL`)

**Interfaces:**
- Consumes: `loadConfig` (Task 2).
- Produces: env vars `BBUI_CLUSTER_NAME`, `BBUI_GRAFANA_URL`, `BBUI_EXPLORE_URL`, `BBUI_ALERTMANAGER_URL`, `BBUI_PROMETHEUS_URL`, rendered into `/config.json`.

- [ ] **Step 1:** `Dockerfile`:
  - build stage: the toolchain of Task 1, `pnpm build`;
  - runtime: `nginxinc/nginx-unprivileged` (pin the tag and digest);
  - `NGINX_ENVSUBST_OUTPUT_DIR=/tmp/conf.d`, `NGINX_ENVSUBST_FILTER='^BBUI_'`;
  - `nginx.conf` includes `/tmp/conf.d/*.conf` and moves every `*_temp_path` to `/tmp`;
  - the template serves `dist/` with `try_files $uri /index.html`, gzip, `Cache-Control: immutable` on `/assets/`, and `location = /config.json` returning the JSON built from the `BBUI_*` vars.
- [ ] **Step 2: Failing e2e:**
  - `smoke.spec.ts`: every route renders its `h1` and there is no console error;
  - `scenario.spec.ts`: Shift+D, GPU scenario to the end, g042 back to OK;
  - `BBUI_CLUSTER_NAME='a"b'` → the banner shows and the app works.

  Run them against `docker run --read-only --tmpfs /tmp -p 8080:8080` (Playwright image `mcr.microsoft.com/playwright:v1.64.1-noble`, as Cosmos). Run → FAIL until the image is right, then PASS.
- [ ] **Step 3:** CI:
  - `ci.yml`, on `pull_request` and `push` to `main`: `make check`, `make image`, then the e2e against the image;
  - `release.yml`, on tags `v*`: build and push `ghcr.io/${{ github.repository_owner }}/bluebanquise-ui:<tag>` and `:latest`, with `permissions: packages: write`.
- [ ] **Step 4: Commit** `feat(image): add the runtime image, CI and GHCR release`

### Task 16: README

**Files:** Create `README.md`

- [ ] **Step 1:** Write it in English, as the maintainer:
  - what it is and what it is not (it does not replace Grafana, Alertmanager or Loki);
  - `docker run` quick start, with the read-only variant;
  - the `BBUI_*` env table;
  - presenter keys: Shift+D, →, Ctrl+K;
  - the BlueBanquise rules the UI keeps;
  - dev commands (`make …`);
  - phase 2 sources: packs, Alertmanager, Prometheus, Loki, slurmrestd;
  - a link to the Cosmos issue draft.
- [ ] **Step 2:** `make check` → PASS.
- [ ] **Step 3: Commit** `docs: add the README`
