# The lab, L4: the control page and the demo profile. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A presenter drives the lab from a dark, narrow control page beside BBUI. For the step just run, the page shows what must appear and the countdown of the alert that step makes fire, read from the real Prometheus. `make lab-up` publishes Grafana, Prometheus and Alertmanager on `127.0.0.1` and keeps their data in named volumes. `make lab-scenario`, `lab-reset` and `lab-logs` drive and follow the lab from a terminal, and the README says how to use it all.

**Architecture:** Each scenario step of `src/sim/scenarios.ts` gains `expect`: one sentence, and the lab alert the step makes fire (rule name, node set). The control API lists them. A new read, `GET /lab/api/step/alert`, asks Prometheus's rules API for that alert's `for` and its pending and firing alerts on those hosts, and gives the seconds left. A second new read, `GET /lab/api/links`, gives the URLs the demo publishes. The page is a static HTML file with its CSS and plain JavaScript modules, typechecked with `checkJs`, served by the site under `/lab/` with a strict CSP. It polls the API and posts the Director's writes. The site's entry gains `scenario` and `reset` commands, which `lab/lab.sh` runs in the site's container, so the host needs no HTTP client. `lab/compose.demo.yml` adds the ports, the named volumes and Grafana with its three provisioned data sources.

**Tech Stack:** Node 26 (`node:http`), TypeScript, plain browser JavaScript (ES modules, JSDoc, `checkJs`), Vitest 5 (node and jsdom environments, `expect.poll`), Prometheus v3.17.0 (`/api/v1/rules`), Grafana 13.4.0 (provisioning), Docker Compose, bash.

**Spec:** `docs/superpowers/specs/2026-12-16-lab-design.md`, corrected on 2026-12-21 while planning this PR (this PR carries the corrections). The mockup is `mockup/lab-control-page.html`, also in this PR. The sections this plan implements:

- section 1 (the published ports);
- section 10 (the control page and its API, the steps' `expect`);
- section 11 (the demo profile, Grafana, the memory limits);
- section 12 (`lab-up`, `lab-down`, `lab-scenario`, `lab-reset`, `lab-logs`);
- section 13, item 4 (the simulator's `expect`);
- "Tests" (the control API's, the steps' and the page's unit tests, and lab test 10, which Task 2 and Task 4 write);
- "Files", "The README", "Delivery" (row L4).

The maintainer's answers 14 to 17 (2026-12-21) settle the page: a demo remote (mockup D), each step's sentence and its alert's countdown, the text in the scenarios, dark only.

## Global Constraints

- L3 is merged (#163, `1519887`). `feat/lab-l4` starts from `main` once this plan is merged.
- Everything runs in containers: `make …` and `./devctl run …`, never pnpm or node on the host.
- **Heavy runs take turns.** `make check`, `make lab-test`, `make lab-test-slow`, `make lab-check`, `make lab-image` and `make lab-up` run one at a time on a machine: `flock "$BUILD_LOCK" make …`, where `BUILD_LOCK` is the lock the machine's heavy runs share: the repository does not define it, so the controller gives its path in each implementer's brief. Never an outer flock on `/tmp/bbui-e2e.lock` itself: `lab-test` and `lab-test-slow` take that one, and they would wait on themselves.
- `make check` runs `format-check`: every new or changed file outside `.prettierignore` is in Prettier's style before its commit (`make format`). `docs/` and `mockup/` stay out of Prettier.
- **`src/sim/` changes only by each step's `expect`.** The browser demo's behaviour does not change: the Director panel and the scenarios run as they do. Two tests that build or compare whole steps gain the field (Task 1), and nothing else in their assertions changes.
- No new dependency. `yaml` and `jsdom` are already in the tree. The supply-chain settings are not touched.
- **No code without a user by the end of the PR.** Not in this PR: `lab/reference/README.md` and `docs/monitoring-requirements.md` (L5), and the `bbui` service. Until BBUI joins the lab, a step's link into BBUI answers 404 (spec, section 10).
- Tests publish no host port, and port 8080 is never used. Lab tests wait on conditions with `expect.poll`, never on a sleep.
- **The page:** dark only, one column at most 640 px wide, copy in English, layout and palette from `mockup/lab-control-page.html`. No inline script, no `<style>`, no `style=` and no `on…=` attribute. It is served with this exact header: `Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`.
- **Ports,** demo only, on `127.0.0.1`: Apache `LAB_HTTP_PORT` (18080), Grafana `LAB_GRAFANA_PORT` (18300), Prometheus `LAB_PROMETHEUS_PORT` (19090), Alertmanager `LAB_ALERTMANAGER_PORT` (19093). `lab/lab.sh` gives the defaults and exports the four, and `compose.demo.yml` reads them with `${…:?}`. `lab-up` refuses 8080 for any of the four.
- **Named volumes,** demo only: `prometheus`, `alertmanager`, `loki`, `grafana`. `lab-down` keeps them, `lab-clean` drops them.
- Grafana's image is pinned in `lab/lab.sh` with the others: `grafana/grafana:13.4.0@sha256:0dcf4655bb133fe9f477dadc16c89b28d3da234b4598221ea693c391ac0d68b2` (Docker Hub, checked for the spec on 2026-12-16).
- Autoplay waits `LAB_AUTOPLAY_MS` (45 s, `lab/site/director.ts`). Nothing restates the number elsewhere in code: the page reads it as `autoplay_ms` from `GET /lab/api/state` (Task 2), and the CLI imports the constant.
- **The page writes every string it gets from the API with `textContent`,** never `innerHTML`: the webhook accepts any JSON, and the CSP blocks scripts, not markup.
- No client name, hostname, address, internal URL or file in the repository.
- Conventional commits in English, in the maintainer's voice, with no trailer. The message is written to a file and committed with `git commit -F`, never amended.
- One pull request: `feat(lab): the control page and the demo profile`, with `Closes #128`.

## Review Focus

1. **Prometheus slow, down or restarting while the page polls every second.** `GET /lab/api/step/alert` answers within its timeout with an `error`, and never hangs or answers 500. The page shows that error in the alert's line and keeps polling. Tests: Task 2 (a mute Prometheus, a 503, a body that is not JSON), Task 3 (an alert with an error).
2. **Two writers at once:** the page and `make lab-scenario`, or two pages. After each write and at each poll, the page renders the server's state, never its own guess. A `step/alert` answer for another step than the state's is not shown. Test: Task 3.
3. **The world reset, or the scenario switched, elsewhere while the page shows a step.** The page shows "No scenario" or "Not started", sets Next accordingly, and drops the old alert. Test: Task 3.
4. **Alerts that are not the step's hosts':** other hosts (c212 has `DemoHostDown` from the baseline), alerts without `host` (prod rules aggregated by `instance`), and several alerts on one host (two GPUs, two IPMI collectors). Each of the step's hosts counts once, firing before pending. Test: Task 2.
5. **Prometheus's times:** `activeAt` with nanoseconds and an offset, and a pending alert past its `for` (rules are evaluated every 15 s). The time left is in whole seconds, never below 0, and the page shows "about to fire" at 0. Tests: Task 2 and Task 3.

## File Structure

| Path | Task | Content |
|---|---|---|
| `src/sim/scenarios.ts`, `scenarios.test.ts`; `lab/render/render.test.ts` | 1 | Each step's `expect` |
| `lab/site/step-alert.ts`, `step-alert.test.ts`; `lab/site/links.ts`, `links.test.ts`; `lab/site/health.ts`; `lab/site/http/control.ts`, `control.test.ts`; `lab/site/main.ts`; `lab/tests/control.test.ts` | 2 | The step's alert, live, and the links |
| `lab/site/control/index.html`, `control.css`, `main.js`, `page.js`, `view.js`, `view.test.ts`, `page.test.ts`, `tsconfig.json`; `lab/tsconfig.json`; `package.json` | 3 | The page |
| `lab/site/http/page.ts`, `page.test.ts`; `lab/site/http/control.ts`, `control.test.ts`; `lab/site/main.ts`; `lab/site/Dockerfile`; `lab/tests/control.test.ts` | 4 | The page served |
| `lab/site/cli.ts`, `cli.test.ts`; `lab/site/main.ts`; `lab/lab.sh`; `Makefile`; `tests/make/lab.sh` | 5 | `lab-scenario`, `lab-reset`, `lab-logs` |
| `lab/compose.demo.yml`; `lab/config/grafana/provisioning/datasources/lab.yml`; `lab/render/grafana.test.ts`; `lab/lab.sh`; `tests/make/lab.sh` | 6 | The demo profile |
| `src/sim/scenarios.ts` (copy only), `lab/site/control/control.css`, `lab/compose.yml`, `lab/compose.demo.yml`, `lab/compose.test.yml` | 7 | The demo run: the sentences, the screenshots, the memory |
| `README.md`, `CLAUDE.md` | 8 | The README's "The lab" and the targets |

---

### Task 1: Each step's `expect`

**Files:**

- Modify: `src/sim/scenarios.ts`, `src/sim/scenarios.test.ts`, `src/app/DirectorHost.test.tsx`, `lab/render/render.test.ts`

**Interfaces:**

- Produces, exported from `src/sim/scenarios.ts`:
  - `type StepAlert = { name: string; hosts: string }`: `name` is a Prometheus alerting rule; `hosts` is a node set (`g042`, `c[129-160]`).
  - `type StepExpect = { text: string; alert?: StepAlert }`.
  - `ScenarioStep` gains `expect: StepExpect`, required, between `view` and `run`, with a doc comment: what the lab's control page and `make lab-scenario` say of the step once it has run; the alert is a lab rule (`lab/config/demo.yml`, the prod rules, `bluebanquise.yml`), so the browser does not read it.

The steps, in order. The text is exact copy; Task 7 corrects it only where the running chain shows otherwise.

| Scenario, step | `expect.text` | `expect.alert` |
|---|---|---|
| gpu 1, GPU 2 of g042 overheats | GPU 2 of g042 passes 85 °C: DemoGPUThermalThrottling on g042, warning, after 20 s. | `DemoGPUThermalThrottling`, `g042` |
| gpu 2, Xid 79 | An Xid 79 line from the kernel of g042, then DemoGPUXidError on g042, critical, after 10 s. | `DemoGPUXidError`, `g042` |
| gpu 3, Alertmanager fires GPUXidError | DemoGPUXidError firing on g042, and Alertmanager's notification of it once group_wait (45 s) has passed. | `DemoGPUXidError`, `g042` |
| gpu 4, probe fails, on_fail drains | g042 in error in Supervision and drained in Slurm, its GPUs idle: DemoGPUThermalThrottling resolves, then BlueBanquiseHostError on g042, critical, after 1 min. | `BlueBanquiseHostError`, `g042` |
| gpu 5, acknowledge and maintenance | g042 acknowledged and in maintenance in Supervision: BlueBanquiseHostError on g042 resolves. | none |
| gpu 6, GPU swapped, power reset | g042 reboots: DemoGPUXidError resolves, then HostSystemReboot on g042, warning, after 1 min. | `HostSystemReboot`, `g042` |
| gpu 7, probe now | Every probe of g042 passes in Supervision. | none |
| gpu 8, back to production | g042 out of maintenance and resumed in Slurm, back in production. | none |
| rack 1, power lost | c[129-160] stop answering: DemoHostDown on the 32 hosts, critical, after 15 s, their BMC alerts inhibited. | `DemoHostDown`, `c[129-160]` |
| rack 2, one notification | One notification for rack r05: DemoHostDown with its 32 alerts, once group_wait (45 s) has passed. | `DemoHostDown`, `c[129-160]` |
| rack 3, power back | DemoHostDown resolves as c[129-160] answer again, then HostSystemReboot on them, warning, after 1 min. | `HostSystemReboot`, `c[129-160]` |
| rack 4, probe the rack | The probes of c[129-160] pass but c145's, whose slurmd failed before the scenario, and Supervision keeps them latched until they are acknowledged. | none |
| rack 5, acknowledge and resume | BlueBanquiseHostError resolves on c[129-160] but c145, whose slurmd still fails, and all 32 nodes are back in Slurm, c145 since it rebooted. | none |
| plan 1, the plan | The plan on c[065-068] waits in BBUI's store, 10 minutes ahead: nothing changes on the nodes yet. | none |
| plan 2, the plan starts | c[065-068] draining in Slurm, drained once their jobs end, and in maintenance in Supervision. | none |
| plan 3, the plan ends | c[065-068] probed at the plan's end, and those that pass come back. | none |
| plan 4, back in production | c[065-068] back in production: out of maintenance and resumed in Slurm. | none |

The rack and plan texts use the scenario's constants (`RACK`, `PLAN_HOSTS`) as the labels do. c145 is the one host of the rack with a fault of its own at the baseline (`src/sim/baseline.ts`, `latch(w, 'c145', { services: … })`): it is latched and down for Slurm before the scenario, and its probe keeps failing.

- [ ] **Step 1: Write the failing tests** in `src/sim/scenarios.test.ts`, in a `describe('what each step says, for the lab')`:
  - `every step says what must appear, in one sentence`: for every step of `SCENARIOS`, `expect.text` is not empty, has no line feed, ends with `.` and is at most 160 characters.
  - `the alerts of the steps, in order`: `SCENARIOS.map((s) => s.steps.map((st) => st.expect.alert ?? null))` equals the table's last column, `null` for none.
  - `a step's alert names hosts of the inventory`: each `alert.hosts` expands (`expand` of `src/data/nodeset`) to at least one name, every one a host of `INVENTORY`.
  - `c145 is the one host of the rack with a fault at the baseline, as the rack's sentences say`: in `createWorld(NOW)`, the hosts of `c[129-160]` whose `faults` is not empty are exactly `['c145']`.
- [ ] **Step 1b: Give the two existing whole-step tests the field.** `src/app/DirectorHost.test.tsx` builds a step literal `{ label, view }` (around line 190): give it `expect: { text: 'The next week of Planned shows.' }`, or `tsc` fails. `src/sim/scenarios.test.ts` compares the plan's fourth step with `toEqual({ label, view })` (around line 368): make it `toMatchObject`. Nothing else in these tests changes.
- [ ] **Step 2: Write the failing test** in `lab/render/render.test.ts`: `every alert a scenario step names is an alerting rule the render loads`. Parse each file of `out` under `prometheus/rules/` with `yaml`, collect `groups[].rules[].alert`, and check that every `expect.alert.name` of `SCENARIOS` is in the set.
- [ ] **Step 3: Run.** `./devctl run pnpm vitest run src/sim/scenarios.test.ts lab/render/render.test.ts`. Expected: FAIL (`expect` is undefined).
- [ ] **Step 4: Implement** the types and the table in `src/sim/scenarios.ts`.
- [ ] **Step 5: Run** the same command, then `flock "$BUILD_LOCK" make check`. Expected: PASS, with the scenario and Director tests green and changed only as Step 1b says.
- [ ] **Step 6: Commit.** `feat(sim): each scenario step says what must appear, for the lab`

### Task 2: The step's alert, live, and the links

**Files:**

- Create: `lab/site/step-alert.ts`, `lab/site/step-alert.test.ts`, `lab/site/links.ts`, `lab/site/links.test.ts`, `lab/tests/control.test.ts`
- Modify: `lab/site/health.ts` (export `describeError`), `lab/site/http/control.ts`, `lab/site/http/control.test.ts`, `lab/site/main.ts`

**Interfaces:**

- Consumes: `StepAlert` and `StepExpect` (Task 1); `describeError(error: unknown, timeoutMs: number): string` from `lab/site/health.ts`, now exported, unchanged.
- Produces, in `lab/site/step-alert.ts`:

```ts
export type StepAlertState = {
  name: string;
  hosts: string;
  /** The rule's `for`, in seconds, as Prometheus has it loaded; null when it has no such rule or did not answer. */
  for_s: number | null;
  /** How many hosts `hosts` names. */
  total: number;
  /** Hosts of `hosts` with an alert of that rule pending and none firing. */
  pending: number;
  /** Hosts of `hosts` with an alert of that rule firing. */
  firing: number;
  /** Whole seconds before the first pending one fires, never below 0; null when none is pending. */
  left_s: number | null;
  /** Why the state is unknown; null otherwise. */
  error: string | null;
};

export async function readStepAlert(
  deps: { prometheus: string; now(): number; timeoutMs?: number },
  alert: StepAlert
): Promise<StepAlertState>;
```

- Produces, in `lab/site/links.ts`: `type Links = { grafana: string | null; prometheus: string | null; alertmanager: string | null }`, and `readLinks(env: Record<string, string | undefined>): Links`. It reads `LAB_LINK_GRAFANA`, `LAB_LINK_PROMETHEUS` and `LAB_LINK_ALERTMANAGER`. Unset or empty gives null. A value that is not an `http:` or `https:` URL throws `SiteError` (`lab/site/site.ts`): `LAB_LINK_GRAFANA must be an http URL, got "<value>"`.
- `ControlDeps` gains `stepAlert(alert: StepAlert): Promise<StepAlertState>` and `links: Links`.
- Control API, in `READS`:
  - `state` gains `autoplay_ms`, the Director's interval (`LAB_AUTOPLAY_MS`), after `auto`. The spec's table is corrected with it;
  - `scenarios`: each step gains `expect` (its `expect.text`) and `alert` (its `expect.alert`, or null), after `view`;
  - `step/alert`: `{ scenario: string | null, step: number, alert: StepAlertState | null }`. The handler reads the Director's scenario and step once, before it calls `stepAlert`, and answers with those, so an answer never pairs a step with another step's alert. `alert` is null before the first step and when the step last run names none, and `stepAlert` is then not called;
  - `links`: `deps.links`.
- `main.ts` wires `stepAlert` to `readStepAlert({ prometheus, now: Date.now }, alert)` and `links` to `readLinks(process.env)`.

**How `readStepAlert` reads Prometheus.** It sends `GET <prometheus>/api/v1/rules`, with `type=alert` and `rule_name[]=<name>` in the query, and a timeout of `timeoutMs` (2000 by default). It takes every rule of that name, in every group: `for_s` from the first rule's `duration`, and the alerts of all of them, each with its own rule's `duration`. An alert counts for a host of `expand(hosts)` when its `labels.host` is that host. An alert without `host`, or on another host, counts for none. A host with a firing alert is firing, else a host with a pending one is pending. `left_s` is `ceil(min over the pending alerts of the hosts counted pending of (activeAt + its rule's duration − now) / 1000)`, at least 0: a firing host gives no countdown. `activeAt` carries up to nine fraction digits and an offset: cut the fraction to three digits before `Date.parse`. The errors, with `total` still the size of the node set, `pending` and `firing` at 0, and `for_s` and `left_s` null:

| Case | `error` |
|---|---|
| No rule of that name | `<name> is not loaded in Prometheus` |
| An answer other than 200 | `Prometheus answered <status>` |
| A body that is not JSON | `Prometheus answered something else than JSON` |
| JSON without `data.groups` as a list of groups with `rules` lists | `Prometheus answered something else than rules` |
| A timeout or a refused connection | `describeError`'s text, e.g. `timed out after 500 ms` |

- [ ] **Step 1: Write the failing tests** in `lab/site/step-alert.test.ts`. A stand-in Prometheus on `127.0.0.1:0` answers `/api/v1/rules` from a fixture, and records the query. `now()` is fixed at `N`.
  - **pending:** rule `DemoGPUThermalThrottling`, `duration` 20, one alert `{ host: "g042", gpu: "2" }`, `pending`, `activeAt` at `N − 7500` ms, for `{ name: 'DemoGPUThermalThrottling', hosts: 'g042' }`: `{ for_s: 20, total: 1, pending: 1, firing: 0, left_s: 13, error: null }`. The query had `type=alert` and `rule_name[]=DemoGPUThermalThrottling`;
  - **firing on all:** `DemoHostDown` for `c[129-131]`, three firing alerts: `firing: 3, pending: 0, left_s: null`;
  - **mixed:** two firing and one pending at `N − 5000` with `duration` 15: `firing: 2, pending: 1, left_s: 10`;
  - **one host, two alerts** (Review Focus 4): `g042` with one firing and one pending alert counts once, as firing;
  - **not the step's hosts** (Review Focus 4): an alert on `c212` and one without `host` count for none, and `total` stays the step's;
  - **past its `for`** (Review Focus 5): `activeAt` at `N − 30000` with `duration` 20 gives `left_s: 0`;
  - **Prometheus's time format** (Review Focus 5): `activeAt` `2026-12-21T11:00:00.123456789+01:00`, with `N` at `Date.UTC(2026, 11, 21, 10, 0, 5, 123)` and `duration` 10: `left_s: 5`;
  - **one name in two groups:** the alerts of both count, and `for_s` is the first rule's;
  - **the errors,** one case per row of the table above, the timeout against a `net` server that accepts and never answers, with `timeoutMs: 500`: the call resolves within 1500 ms (Review Focus 1).
- [ ] **Step 2: Write the failing tests** in `lab/site/links.test.ts`: all three set; none set gives three nulls; an empty value gives null; `ftp://x` throws the `SiteError` above.
- [ ] **Step 3: Write the failing tests** in `lab/site/http/control.test.ts`, with `stepAlert` a stub that records its calls and answers a fixed `StepAlertState`, and `links` a fixed object. L2's case `lists them with their steps and views` compares a step with `toEqual({ label, view })` (around line 110): it now expects `{ label, view, expect: expect.any(String), alert: … }`.
  - `state` gives `autoplay_ms: 45000`;
  - `scenarios` gives gpu step 2 `expect` (Task 1's text) and `alert: { name: 'DemoGPUXidError', hosts: 'g042' }`, and gpu step 5 `alert: null`;
  - `step/alert` before any select: `{ scenario: null, step: -1, alert: null }`, no call;
  - after `scenario {id: gpu}` and `scenario/next`: `{ scenario: 'gpu', step: 0, alert: <the stub's answer> }`, one call with `{ name: 'DemoGPUThermalThrottling', hosts: 'g042' }`;
  - after the fourth step of rack, which names no alert: `alert: null`, and no call for it;
  - `POST step/alert` answers 405 with `Allow: GET`;
  - `links` answers `deps.links`.
- [ ] **Step 4: Run.** `./devctl run pnpm vitest run lab/site/step-alert.test.ts lab/site/links.test.ts lab/site/http/control.test.ts`. Expected: FAIL.
- [ ] **Step 5: Implement** `step-alert.ts`, `links.ts`, the routes, and the wiring in `main.ts`.
- [ ] **Step 6: Write the lab test** `lab/tests/control.test.ts`, `describe('the step's alert, from Prometheus')`, with a test timeout of 150 s. The lab tests share one site and Vitest orders their files by duration, so this test starts from whatever the last one left: `logs.test.ts` leaves g042's Xid and heat set, and their alerts firing.
  - It resets the world, then polls `query('ALERTS{alertname=~"DemoGPU.+", host="g042"}')` (`lab/tests/lab.ts`) until it is empty, within 60 s: one scrape and one evaluation see the new world;
  - it selects `gpu` and runs `scenario/next` twice. The step last run is the Xid, whose alert, `DemoGPUXidError` (`DCGM_FI_DEV_XID_ERROR != 0`, `for: 10s`), does not depend on g042's load, unlike the thermal one;
  - it polls `GET <CONTROL>/lab/api/step/alert` with `expect.poll`, within 60 s, until `alert.pending === 1`. With a 15 s evaluation and `for: 10s`, the alert is pending for one evaluation interval, and the poll reads every second;
  - it checks `alert.name === 'DemoGPUXidError'`, `alert.for_s === 10`, `0 <= alert.left_s <= 10`, `alert.error === null`;
  - it resets the world after.
- [ ] **Step 7: Run** `flock "$BUILD_LOCK" make check`, then `flock "$BUILD_LOCK" make lab-test`. Expected: PASS. The new test adds about a minute to `lab-test`.
- [ ] **Step 8: Commit.** `feat(lab): the control API gives each step's sentence, its alert's countdown and the published links`

### Task 3: The page

**Files:**

- Create: `lab/site/control/index.html`, `control.css`, `main.js`, `page.js`, `view.js`, `view.test.ts`, `page.test.ts`, `tsconfig.json`
- Modify: `lab/tsconfig.json` (`"exclude": ["site/control"]`), `package.json` (`typecheck` gains `&& tsc --noEmit -p lab/site/control`)

**Interfaces:**

- Consumes: the control API of Task 2 and L2, by HTTP only.
- `lab/site/control/tsconfig.json` extends the root one with `lib` `["ES2022", "DOM", "DOM.Iterable"]`, `types` `["node"]`, `allowJs`, `checkJs`, `allowImportingTsExtensions`, and `include` `["."]`. The JavaScript files start with `// @ts-check` and type the API's answers with JSDoc `@typedef`s.
- `main.js` is only: `import { startPage } from './page.js'; startPage({ doc: document, fetch: (input, init) => window.fetch(input, init), every: (run, ms) => setInterval(run, ms) });`.
- `page.js`: `export function startPage(deps: { doc: Document; fetch: typeof fetch; every(run: () => Promise<void>, ms: number): void }): Promise<void>`. It resolves once the first round is drawn, or once it has failed and the error line says so. The first round reads `scenarios` and `links` once, then `state`, `step/alert`, `health` and `notifications`. `every(tick, 1000)`: each tick reads `state` and `step/alert`, and every fifth tick, from the first, also `health` and `notifications`. After a write, it reads `state` and `step/alert` at once.
- **Rounds never draw out of order** (Review Focus 2). A tick that comes while the last tick's reads are not all answered is skipped. Each round, a tick's or a write's re-read, takes a number when it starts, and an answer of a round older than the last one drawn is dropped. A write's re-read always runs. Every read and write is sent with `signal: AbortSignal.timeout(5000)`, so a hung request ends as a failed one and the next tick runs.
- `view.js`, pure functions, exported:
  - `viewName(view: string): string`: the link's text from the API's `view`, `/webui/bbui` cut off. `/` gives `Overview`, `/hosts/<h>` gives `<h>`, `/alerts` gives `Alerts`, `/slurm` gives `Slurm`, `/operations…` gives `Operations`, anything else gives the path.
  - `duration(seconds: number): string`: `10` gives `10 s`, `60` gives `1 min`, `90` gives `1 min 30 s`, `300` gives `5 min`.
  - `alertView(alert: StepAlertState): { tone: 'pending' | 'firing' | 'idle' | 'unknown'; text: string; detail: string; bar: number | null }`:

| State | `tone` | `text` | `detail` | `bar` |
|---|---|---|---|---|
| `error` set | `unknown` | the error | empty | null |
| `firing === total` | `firing` | `<name> firing` | `on all <total> hosts` when `total > 1`, else empty | null |
| `pending > 0` | `pending` | `<name> pending in Prometheus` | `for <duration(for_s)> · <left_s> s left`, or `· about to fire` at 0; then `· <firing> firing, <pending> pending of <total>` when `total > 1` | `(for_s − left_s) / for_s`, within 0 and 1 |
| `firing > 0` | `firing` | `<name> firing` | `on <firing> of <total> hosts` | null |
| otherwise | `idle` | `<name> not active yet` | empty | null |

  - `notificationView(entry?: { received_at: number; notification: unknown }): { status: 'firing' | 'resolved' | 'none'; text: string; time: string }`. With no entry: `none`, `None yet`, and an empty time. Otherwise the status is the webhook body's `status`, and the text is `<alertname> · <where> · <n> alert(s)`. `alertname` comes from `commonLabels.alertname`, else `groupLabels.alertname`. `where` is `commonLabels.host`, else `rack <commonLabels.rack>`, else left out. The time is `received_at` as `HH:MM:SS`, UTC.
  - `clockLine(now: number, lagMs: number): string`: `14:32:07 UTC · lag 12 ms`.
  - `healthView(report: HealthReport | null): { word: 'Healthy' | 'Not healthy' | 'No answer'; tone: 'ok' | 'err' | 'unknown'; lights: { ok: boolean; title: string }[] }`. Each light's `title` is `<name>: <detail>`. `GET /lab/api/health` answers 200 or 503, both with a report, which give `Healthy` and `Not healthy`. A rejected `fetch`, or a body that is not a report, gives `healthView(null)`, `No answer`, with no light.

**The page,** from the top, as the mockup: the health row; the scenario block; the current step's card; Next; Then; Autoplay and Back to the start; the error line; the last notification; the folded settings. Element ids, for the tests and the code:

| Id | What |
|---|---|
| `health-dot`, `health-word`, `clock`, `lights` | The health row |
| `scenario-title`, `scenario-where` | `GPU failure on g042`, `Step 2 of 8` |
| `step-label`, `step-view` (an `a`), `step-expect` | The card |
| `alert`, `alert-text`, `alert-detail`, `alert-bar` | The alert's line and bar, inside the card |
| `next`, `then` | `Next step ▶`; `3 · Alertmanager fires GPUXidError` |
| `autoplay`, `restart` | `Autoplay, every <duration(autoplay_ms / 1000)>`, so `Autoplay, every 45 s` (`aria-pressed` follows `state.auto`); `◀ Back to the start` |
| `error` | `role="alert"`, the last error |
| `notification-status`, `notification-text`, `notification-time` | The last notification |
| `settings` (a `details`), `scenario-select`, `freeze` (a checkbox), `reset`, `links`, `link-grafana`, `link-prometheus`, `link-alertmanager` | The settings |

The page's states:

| State | Title, where | Card | Next | Then |
|---|---|---|---|---|
| No scenario | `No scenario`, `Choose one in the lab settings` (the settings open at the first drawing and at each move from a scenario to none, not at every poll, so the presenter can close them) | hidden | disabled | hidden |
| Selected, step −1 | the title, `Not started` | label `Not started`, expect `Next runs step 1, <its label>.`, no link, no alert | enabled | `1 · <label>` |
| Step k run, more left | the title, `Step <k+1> of <n>` | the step's label, link, expect, alert | enabled | `<k+2> · <label>` |
| Last step run | the title, `Step <n> of <n>` | the step's | disabled | `Done: the scenario has no step left` |

Autoplay and Back to the start are disabled with no scenario, and Autoplay is disabled at the last step too.

- The link: `href` is the API's `view`, its text `<viewName> ↗`, and it opens in a new tab (`target="_blank"`, `rel="noopener noreferrer"`). A step without a view has no link.
- The alert line is shown only when `step/alert` names the scenario and step of `state` and its `alert` is not null. The bar's fill is set through `style.width` (CSSOM, which the CSP allows), and is hidden when `bar` is null.
- **Writes:** Next posts `scenario/next {}`; Autoplay posts `scenario/autoplay { on: !state.auto }`; Back to the start posts `scenario { id: state.scenario }`; the select posts `scenario { id }`; the checkbox posts `operation/freeze { on }`; Reset posts `reset {}`. Each is sent with `Content-Type: application/json`. A refusal shows `Refused: <error>` in `error`. A write that succeeds clears `error`.
- **A poll that fails** (a rejected `fetch` or a non-200 for `state`; `health` is the health row's own, above) shows `The lab's API does not answer` in `error` and keeps the last drawing. The next poll that succeeds clears that message only.
- **The Director's own refusal:** while `state.error` is set (a step refused on autoplay, from `make lab-scenario` or from this page, which also turns autoplay off), `error` shows `Stopped: <state.error>`. The next step that runs clears it on the server, and the page follows.
- **One message at a time** in `error`, the first that applies: `The lab's API does not answer`, else `Stopped: <state.error>`, else `Refused: <error>` of the last write when its refusal left no `state.error` (a 400, or a 409 such as `Select a scenario first`).
- **Which reads fail how:** a failed `step/alert` read hides the alert line, with no message; a failed `notifications` read keeps the last one shown; a failed `scenarios` or `links` read in the first round shows `The lab's API does not answer`, and the next tick reads them again until they answer. The notification shown is `notifications[0]`, the newest.
- **The settings follow the server:** `scenario-select` shows `state.scenario` and `freeze` shows `state.operation_frozen` at every poll.
- **Every string from the API is set with `textContent`** (Global Constraints).
- The links: each `href` from `links`, opened in a new tab. `links` is hidden when all three are null.

- [ ] **Step 1: Write the failing tests** in `view.test.ts` (node environment), one case per row and example above. Add `alertView` with `left_s: 0` giving `… · about to fire` (Review Focus 5), and `alertView` with an error giving `tone: 'unknown'` (Review Focus 1).
- [ ] **Step 2: Write the failing tests** in `page.test.ts`, which starts with `// @vitest-environment jsdom`. It loads `index.html` into `document` and calls `startPage` with a stand-in `fetch` that answers each API path from a variable and records the writes, and an `every` that keeps `tick` for the test to call. The cases:
  - **the mockup's state:** gpu at step index 1, its alert pending (`for_s` 10, `left_s` 4). The page shows `GPU failure on g042`, `Step 2 of 8`, `Xid 79: the GPU falls off the bus`, a link `g042 ↗` to `/webui/bbui/hosts/g042`, Task 1's text, `DemoGPUXidError pending in Prometheus`, `for 10 s · 4 s left`, the bar at `60%`, `3 · Alertmanager fires GPUXidError`, `Healthy` with eight lights, and the notification's text and time;
  - **each row of the states table,** the last one with Next disabled;
  - **Next refused** (Review Focus 2): the write is `POST /lab/api/scenario/next` with `Content-Type: application/json` and body `{}`. The stand-in answers 409 `{ error: 'g042 is not latched' }`, and its `state` stays at its step with `error: 'g042 is not latched'`, as the real Director keeps it. `error` shows the one message `Stopped: g042 is not latched`, the step shown is the server's, and `state` was read again after the write. Autoplay with no scenario cannot be pressed; a 409 `Select a scenario first` from the select, with no `state.error`, shows `Refused: Select a scenario first`;
  - **a poll brings another step** (Review Focus 2 and 3): `state` moves to step 3 while `step/alert` still answers step 2. The card shows step 3 and no alert line. A `state` with `scenario: null` after a reset shows `No scenario`, and the alert line is gone;
  - **every write** posts its path and body (Autoplay with `on: true` when `state.auto` is false, Back to the start with the current id, the select, the checkbox, Reset), and `autoplay`'s `aria-pressed` follows `state.auto`;
  - **an alert with `error`** (Review Focus 1): the line shows the error, with the `unknown` tone;
  - **rounds out of order** (Review Focus 2): a `state` answer held from a tick before a Next write resolves after the write's re-read. The page keeps the newer step. A tick that comes while the last one is unanswered sends no read;
  - **health at 503** with one failing part: `Not healthy`, the failing light's title, and no API error line. A rejected `health` read gives `No answer`;
  - **`state.error`:** a poll brings `auto: false, error: 'Already in a running job'`. `error` shows `Stopped: Already in a running job`;
  - **markup stays text:** a notification whose `alertname` is `<b>x</b>` shows those characters, and the page holds no `b` element;
  - **the settings follow the server:** a poll that brings `rack` and `operation_frozen: true` sets the select and the checkbox. The settings open at the first drawing with no scenario and on the move to `No scenario`; closed by the presenter, they stay closed at the next poll;
  - **the API does not answer:** `fetch` rejects for `state`. `error` shows `The lab's API does not answer`, and the drawing stays. The next tick that succeeds clears the message. Every request the page sends carries a `signal`;
  - **other failed reads:** a rejected `step/alert` hides the alert line with no message; a rejected `notifications` keeps the last one shown;
  - **links:** all null hides `links`; set, each link has its `href`, `target="_blank"` and `rel="noopener noreferrer"`;
  - **the HTML holds to the CSP:** `index.html` has no `<script>` without `src`, no `<style>`, no `style=` and no `on…=` attribute, and its `<script>` is `type="module" src="main.js"`.
- [ ] **Step 3: Run.** `./devctl run pnpm vitest run lab/site/control`. Expected: FAIL.
- [ ] **Step 4: Implement** the five files. The CSS takes the mockup's palette (`--bg #0f1218` … `--err #e5534b`), spacing and sizes. The column is `max-width: 640px`, and the mockup's inline `style` attributes become classes.
- [ ] **Step 5: Run** the same command, then `flock "$BUILD_LOCK" make check`. Expected: PASS, the new `tsc -p lab/site/control` included. If Vitest 5 ignores the environment comment in the `lab` project, give `lab/site/control/*.test.ts` a fourth project, `lab-page`, in `vite.config.ts`, with `environment: 'jsdom'`, and take them out of `lab`.
- [ ] **Step 6: Commit.** `feat(lab): the control page, a demo remote beside BBUI`

### Task 4: The page, served

**Files:**

- Create: `lab/site/http/page.ts`, `lab/site/http/page.test.ts`
- Modify: `lab/site/http/control.ts`, `lab/site/http/control.test.ts`, `lab/site/main.ts`, `lab/site/Dockerfile`, `lab/tests/control.test.ts`

**Interfaces:**

- Produces, in `lab/site/http/page.ts`:
  - `PAGE_FILES: Readonly<Record<string, string>>`, each file served with its type: `index.html` as `text/html; charset=utf-8`, `control.css` as `text/css; charset=utf-8`, and `main.js`, `page.js` and `view.js` as `text/javascript; charset=utf-8`;
  - `PAGE_CSP`, the Global Constraints' string;
  - `type Page = ReadonlyMap<string, { type: string; body: Buffer }>`;
  - `readPage(dir: string): Page`. It reads every file of `PAGE_FILES` once. A file it cannot read throws `SiteError`: `cannot read <dir>/<file>: <code>`.
- `ControlDeps` gains `page: Page`. A path under `/lab/` outside `/lab/api/` is the page's. `/lab/` and `/lab/index.html` give `index.html`, `/lab/<file>` gives a file of `PAGE_FILES`, and anything else answers 404, as today. The page answers `GET` only, else 405 with `Allow: GET`. Its headers are `Content-Type`, `Content-Security-Policy: <PAGE_CSP>`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and `Cache-Control: no-cache`.
- `main.ts`: `readPage(fileURLToPath(new URL('./control/', import.meta.url)))`, before the listeners. That path is `lab/site/control/` from the sources and `/app/dist-lab/control/` in the image.
- `Dockerfile`, runtime stage: `COPY --chown=root:root lab/site/control/index.html lab/site/control/control.css lab/site/control/main.js lab/site/control/page.js lab/site/control/view.js /app/dist-lab/control/`. That is the files of `PAGE_FILES`, no test and no `tsconfig.json`.

- [ ] **Step 1: Write the failing tests** in `lab/site/http/page.test.ts`:
  - `readPage` on `lab/site/control` reads the five files, each with its type;
  - a directory without `view.js` throws a `SiteError` that names `view.js`;
  - every relative `src` and `href` of `index.html`, and every `from './x.js'` of the three JavaScript files, is a file of `PAGE_FILES`;
  - the Dockerfile's `COPY` into `/app/dist-lab/control/` names exactly the files of `PAGE_FILES`.
- [ ] **Step 2: Write the failing tests** in `lab/site/http/control.test.ts`, with `page` read from `lab/site/control`:
  - `GET /lab/` answers 200, `text/html; charset=utf-8`, with `PAGE_CSP` and `nosniff`, and the body of `index.html`;
  - `GET /lab/view.js` answers `text/javascript; charset=utf-8`;
  - `GET /lab/nope.js`, `/lab/..%2Fsite.ts` and `/lab/control/index.html` answer 404;
  - `POST /lab/` answers 405 with `Allow: GET`;
  - L2's case "answers 404 … one outside /lab/api/" keeps a path outside `/lab/`.
- [ ] **Step 3: Run.** `./devctl run pnpm vitest run lab/site/http/page.test.ts lab/site/http/control.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement** `page.ts`, the routing in `control.ts`, `main.ts` and the Dockerfile.
- [ ] **Step 5: Add to the lab test** `lab/tests/control.test.ts`, `describe('the page, through Apache')`:
  - `GET <HTTP>/lab/` answers 200 with `PAGE_CSP` (imported from `lab/site/http/page.ts`);
  - `GET <HTTP>/lab/main.js` answers 200 as JavaScript;
  - `GET <HTTP>/lab/api/links` answers three nulls: the test profile publishes nothing.
- [ ] **Step 6: Run** `flock "$BUILD_LOCK" make check`, then `flock "$BUILD_LOCK" make lab-test`. Expected: PASS.
- [ ] **Step 7: Commit.** `feat(lab): the site serves the control page under /lab/, with a strict CSP`

### Task 5: `lab-scenario`, `lab-reset` and `lab-logs`

**Files:**

- Create: `lab/site/cli.ts`, `lab/site/cli.test.ts`
- Modify: `lab/site/main.ts`, `lab/lab.sh`, `Makefile`, `tests/make/lab.sh`

**Interfaces:**

- Produces, in `lab/site/cli.ts`, where `base` is the control API's origin (`http://127.0.0.1:8081`):

```ts
type CliDeps = { fetch: typeof fetch; print(line: string): void };
export async function scenarioCommand(base: string, id: string, auto: boolean, deps: CliDeps): Promise<number>;
export async function resetCommand(base: string, deps: CliDeps): Promise<number>;
```

- `scenarioCommand` reads `state` and `scenarios`. Unless `state.scenario` is `id`, it posts `scenario { id }`. Then it posts `scenario/autoplay { on: true }` when `auto`, else `scenario/next {}`. From the state that answer gives, it prints:
  - `Autoplay on: a step every 45 s.`, first and only when `auto`, from `LAB_AUTOPLAY_MS`;
  - `<title>: step <k+1> of <n>, <label>`;
  - `Expect: <the step's expect>`.
  It returns 0. With `auto`, when `state.scenario` is `id` and `state.auto` is already true, it posts nothing, prints `Autoplay is already on: <title>, step <k+1> of <n>.` and returns 0: posting autoplay again would run one more step at once. Autoplay asked at the last step answers 200 with `auto: false` (the Director stops at the end): that prints `lab-scenario: <title> has no step left` and returns 1. A refusal prints `lab-scenario: <the API's error>` and returns 1. A `fetch` that throws prints `lab-scenario: the control API does not answer: <message>` and returns 1.
- `resetCommand` posts `reset {}`. It prints `The world is new, from seed <seed>; Prometheus, Alertmanager and Loki keep their data.` and returns 0. Its errors are as above, with the prefix `lab-reset:`.
- `main.ts`: `node main.js scenario <id> [auto]` and `node main.js reset`, on `http://127.0.0.1:${SITE_PORTS.control}`. A missing id, or a third word other than `auto`, logs `scenario needs a scenario id, then auto or nothing` and returns 2. The unknown-command line lists `serve, healthcheck, wait-healthy, scenario and reset`.
- `lab/lab.sh`:
  - `scenario <id> [auto]`, `reset` and `logs`, on the demo's compose client without the render (`demo_down`);
  - `scenario` first checks its id (below), then each command checks that this worktree's lab runs, as `lab-up` checks whose lab runs: `docker ps --filter label=com.docker.compose.project=bbui-lab --filter label=com.docker.compose.service=site --format '{{.Label "org.bluebanquise-ui.lab.worktree"}}'` holds `$LAB_WORKTREE`. When it is empty, the command prints `lab-<scenario|reset|logs>: no lab is running: make lab-up first` and exits 1. When it names another worktree, it prints `lab-<…>: the lab of <other> is running: run it from there` and exits 1: that lab runs another build of the site, whose commands may differ;
  - `scenario` without an id prints `lab-scenario: name the scenario: make lab-scenario S=gpu (or rack, plan), AUTO=1 for autoplay` and exits 2;
  - they run `exec -T site node /app/dist-lab/main.js scenario <id> [auto]`, `exec -T site node /app/dist-lab/main.js reset`, and `logs --follow --tail 100 site`, and keep the command's exit status;
  - the usage line lists them.
- `Makefile`, with `.PHONY` and `##` help:
  - `lab-scenario`: `lab/lab.sh scenario "$(S)" $(if $(filter 1,$(AUTO)),auto)`, so that only `AUTO=1` turns autoplay on, help `The next step of scenario S (gpu, rack or plan) on the running lab, or AUTO=1 for autoplay`;
  - `lab-reset`: `lab/lab.sh reset`, help `A new world on the running lab; the tools keep their data`;
  - `lab-logs`: `lab/lab.sh logs`, help `Follow the site's log: audit lines and errors`.
  None of them takes the e2e lock.

- [ ] **Step 1: Write the failing tests** in `lab/site/cli.test.ts`, against `createControlHandler` on `127.0.0.1:0` with a lab Director, built as `control.test.ts` builds it after Tasks 2 and 4: `stepAlert` a stub, `links` three nulls, `page` read from `lab/site/control`. The global `fetch`, and `print` into an array:
  - no scenario selected, `scenarioCommand(base, 'gpu', false)` gives 0 and prints `GPU failure on g042: step 1 of 8, GPU 2 of g042 overheats`, then `Expect: ` with Task 1's text;
  - run again, it prints step 2: no new select;
  - with `rack` at its second step, `gpu` starts gpu again at step 1;
  - `auto` prints `Autoplay on: a step every 45 s.` first, and the state's `auto` is true;
  - `auto` at gpu's last step: 1, `lab-scenario: GPU failure on g042 has no step left`, and no `Autoplay on` line;
  - `auto` run twice: the second prints `Autoplay is already on: GPU failure on g042, step 1 of 8.`, and the step does not move;
  - past gpu's last step: 1, `lab-scenario: GPU failure on g042 has no step left`;
  - `nope`: 1, `lab-scenario: Unknown scenario nope: gpu, rack, plan`;
  - a base on a closed port: 1, a line that starts with `lab-scenario: the control API does not answer:`;
  - `resetCommand`: 0, the line with seed `20261211`, a new world (`ref.get()` is not the world from before), and the Director at no scenario.
- [ ] **Step 2: Write the failing checks** in `tests/make/lab.sh`. The stand-in docker answers `logs` with 0.
  - `scenario gpu` with no lab running (`FAKE_PS` empty) exits 1 with its message, and calls no compose;
  - with a lab running, `scenario gpu` and `scenario gpu auto` call exactly `compose -p bbui-lab -f lab/compose.yml -f lab/compose.demo.yml exec -T site node /app/dist-lab/main.js scenario gpu` and the same with ` auto`, and `FAKE_EXEC_STATUS=1` gives exit 1;
  - `scenario` without an id exits 2 with its message, with or without a lab running: the id is checked first;
  - `reset` and `logs` call their command, and refuse with no lab running;
  - with another worktree's lab running (`FAKE_PS=/elsewhere/bbui-ui`), each of the three exits 1, names it, and calls no compose.
- [ ] **Step 3: Run.** `./devctl run pnpm vitest run lab/site/cli.test.ts` and `tests/make/lab.sh`. Expected: FAIL.
- [ ] **Step 4: Implement** `cli.ts`, the commands in `main.ts`, `lab.sh` and the targets.
- [ ] **Step 5: Run** `flock "$BUILD_LOCK" make check`. Expected: PASS. The end-to-end run of the targets comes with the demo profile, in Task 6.
- [ ] **Step 6: Commit.** `feat(lab): make lab-scenario, lab-reset and lab-logs drive and follow the running lab`

### Task 6: The demo profile

**Files:**

- Create: `lab/config/grafana/provisioning/datasources/lab.yml`, `lab/render/grafana.test.ts`
- Modify: `lab/compose.demo.yml`, `lab/compose.yml` (comments), `lab/lab.sh`, `tests/make/lab.sh`

**Interfaces:**

- `lab/lab.sh` gains `LAB_GRAFANA_IMAGE` (the Global Constraints' pin), exported with the others. At its top it also sets and exports the four ports, each kept from the environment or given its default (`LAB_HTTP_PORT=${LAB_HTTP_PORT:-18080}` …), so that `up`, `down`, `clean`, `scenario`, `reset` and `logs` all interpolate `compose.demo.yml`, and `up` prints the same ports compose publishes.
- `lab/compose.demo.yml`, on top of `compose.yml`:
  - `site.environment`: `LAB_LINK_GRAFANA: http://127.0.0.1:${LAB_GRAFANA_PORT:?}/`, and `LAB_LINK_PROMETHEUS` and `LAB_LINK_ALERTMANAGER` likewise;
  - `apache.ports`, `prometheus.ports`, `alertmanager.ports`: `127.0.0.1:${LAB_<…>_PORT:?}:<80|9090|9093>`;
  - `prometheus.volumes: [prometheus:/prometheus]`, `alertmanager.volumes: [alertmanager:/alertmanager]`, and `loki.volumes: [loki:/loki]` in place of L3's anonymous `/loki`;
  - `grafana`, configured as below;
  - `volumes: { prometheus: {}, alertmanager: {}, loki: {}, grafana: {} }`.
  - The header comments of `compose.demo.yml`, `compose.yml` (Prometheus's and Loki's "until L4 names the volumes") and `lab/lab.sh` (`down`'s) drop L3's "until L4" lines and say where the data lives now.
- The `grafana` service:
  - `image: ${LAB_GRAFANA_IMAGE:?}`, `read_only: true`, `tmpfs: [/tmp:mode=1777]`: a compose `tmpfs` is root's 0755, and Grafana runs as uid 472 (`tests/make/lab.sh`, case 13);
  - `mem_limit` from Step 5's first measure;
  - `ports: [127.0.0.1:${LAB_GRAFANA_PORT:?}:3000]`;
  - `volumes`: `grafana:/var/lib/grafana`, and `./config/grafana/provisioning/datasources:/etc/grafana/provisioning/datasources:ro`;
  - `environment`:
    - access: `GF_AUTH_ANONYMOUS_ENABLED: 'true'`, `GF_AUTH_ANONYMOUS_ORG_ROLE: Editor`, `GF_AUTH_DISABLE_LOGIN_FORM: 'true'`, `GF_AUTH_BASIC_ENABLED: 'false'` and `GF_SECURITY_DISABLE_INITIAL_ADMIN_CREATION: 'true'`. No `admin:admin` is left for a local process or a page that rebinds DNS to reach;
    - nothing outside the lab: `GF_PLUGINS_PREINSTALL_DISABLED: 'true'` (Grafana installs suggested plugins from its catalog at start otherwise), `GF_ANALYTICS_REPORTING_ENABLED: 'false'`, `GF_ANALYTICS_CHECK_FOR_UPDATES: 'false'`, `GF_ANALYTICS_CHECK_FOR_PLUGIN_UPDATES: 'false'`, `GF_NEWS_NEWS_FEED_ENABLED: 'false'`;
    - `GF_SERVER_ROOT_URL: http://127.0.0.1:${LAB_GRAFANA_PORT:?}/`, so its own links name the published port, and `GF_LOG_MODE: console`;
  - `depends_on: [prometheus, alertmanager, loki]`;
  - the worktree label;
  - no healthcheck: nothing waits on it, and the lab's health does not cover it (spec, section 10).
- `lab/config/grafana/provisioning/datasources/lab.yml`, with a one-line header comment:

```yaml
apiVersion: 1
datasources:
  - { name: Prometheus, type: prometheus, uid: lab-prometheus, access: proxy, url: http://prometheus:9090, isDefault: true }
  - { name: Loki, type: loki, uid: lab-loki, access: proxy, url: http://loki:3100 }
  - name: Alertmanager
    type: alertmanager
    uid: lab-alertmanager
    access: proxy
    url: http://alertmanager:9093
    jsonData: { implementation: prometheus, handleGrafanaManagedAlerts: false }
```

- `lab/lab.sh up`:
  - refuses 8080 for each port variable: `lab-up: port 8080 is the demo's, set <VARIABLE> to another one`, exit 1, no compose;
  - prints `Control page: http://127.0.0.1:<http>/lab/`, the three pack URLs as today, `Grafana: http://127.0.0.1:<grafana>/`, `Prometheus: …/`, `Alertmanager: …/`, the health URL and `Logins: lab/users/users.yml`.
- `lab/lab.sh down` is `down`, without `--volumes`. `clean` stays `down --volumes --remove-orphans`.

- [ ] **Step 1: Write the failing test** `lab/render/grafana.test.ts`:
  - `lab.yml` holds exactly the three data sources above, by `name`, `type`, `uid`, `access`, `url` and `jsonData`, and only Prometheus is the default;
  - each URL's host is a service of `lab/compose.yml`;
  - its port is the one that service listens on: Prometheus 9090, Loki 3100, Alertmanager 9093, as `compose.yml` and `lab/site`'s `LAB_*_URL` give them.
- [ ] **Step 2: Write the failing checks** in `tests/make/lab.sh`:
  - case 7: the new lines are printed with the defaults;
  - case 8: each of the four variables at 8080 is refused with its name, and `LAB_GRAFANA_PORT=18301` moves the Grafana line;
  - case 9: `down` is `<demo_base> down`, and `clean` is unchanged;
  - case 12: `compose.demo.yml` reads `${LAB_GRAFANA_IMAGE:?}`;
  - case 13: Grafana's `tmpfs` is `/tmp:mode=1777`;
  - a new case: `compose.demo.yml` sets each `GF_` setting of the list above to its value;
  - a new case: every `ports:` entry of `compose.demo.yml` starts with `127.0.0.1:${LAB_` and reads its variable with `:?`, and `compose.yml` and `compose.test.yml` have no `ports:`;
  - a new case: `compose.demo.yml` declares the four volumes, and mounts each on its tool's data path.
- [ ] **Step 3: Run.** `./devctl run pnpm vitest run lab/render/grafana.test.ts` and `tests/make/lab.sh`. Expected: FAIL.
- [ ] **Step 4: Implement** the files.
- [ ] **Step 5: Bring the demo up and check it.** Run `flock "$BUILD_LOCK" make lab-up`, then:
  - `curl -s http://127.0.0.1:18080/lab/api/links` gives the three URLs, and `http://127.0.0.1:18080/lab/` opens the page;
  - `curl -s http://127.0.0.1:18300/api/frontend/settings` lists the three sources under `datasources`. `/api/datasources` answers 403 to an anonymous Editor, who lacks `datasources:read`: never raise the anonymous role to make a check pass;
  - Explore queries `up` on Prometheus and `{job="syslog"}` on Loki. `/api/datasources/uid/lab-prometheus/health` and `lab-loki` answer `"status":"OK"` if an Editor may call them, which I could not check;
  - Grafana's log shows no plugin download, and `docker exec bbui-lab-grafana-1 ls /var/lib/grafana/plugins` is empty;
  - Grafana's Alerting page lists the Alertmanager source with the lab's firing alerts. `/api/alertmanager/lab-alertmanager/api/v2/alerts` answers 200 if that route exists in 13.4;
  - `curl -s http://127.0.0.1:19090/-/ready` and `http://127.0.0.1:19093/-/ready` answer 200;
  - `make lab-scenario S=gpu`, then `make lab-scenario S=gpu`, print steps 1 and 2. `make lab-reset` prints its line, and `make lab-logs` follows the site (Ctrl-C ends it).

  Then the volumes:
  - `docker volume ls --filter label=com.docker.compose.project=bbui-lab` lists exactly `bbui-lab_prometheus`, `_alertmanager`, `_loki` and `_grafana`;
  - write down `docker volume ls -qf dangling=true | wc -l`, then run `make lab-down` and `make lab-up`: Prometheus still has the series from before the restart (`count_over_time(up{job="prometheus_master"}[1h])` above the count since the restart), and the dangling count is unchanged.

  Grafana's first measure: open Explore on Prometheus and on Loki, read `docker exec bbui-lab-grafana-1 cat /sys/fs/cgroup/memory.peak`, and set `mem_limit` to twice that, rounded up to 64 MiB, with the measure in a comment. If Grafana fails on its read-only root, add a `tmpfs` on the path its log names, with a comment. Leave the lab up for Task 7.
- [ ] **Step 6: Run** `flock "$BUILD_LOCK" make check`. Expected: PASS.
- [ ] **Step 7: Commit.** `feat(lab): the demo publishes Grafana, Prometheus and Alertmanager on 127.0.0.1 and keeps their data`

### Task 7: The demo run: the sentences, the screenshots, the memory

**Files:**

- Modify: `src/sim/scenarios.ts` (copy only, if the chain differs), `lab/site/control/control.css` (if the screenshots differ), `lab/compose.yml`, `lab/compose.demo.yml`, `lab/compose.test.yml` (the limits and their comments)

- [ ] **Step 1: Check every sentence on the chain.**
  - Run the GPU scenario step by step with `make lab-scenario S=gpu`, the page open beside.
  - After each step, wait for its alert's state, or 90 s for a step without one. Compare the sentence with Prometheus's `/api/v1/alerts`, Alertmanager's `/api/v2/alerts` (inhibited alerts included), the page's countdown and the notifications.
  - Then run the rack scenario with `make lab-scenario S=rack AUTO=1`, and the plan scenario step by step, the same way.
  - Run gpu once on autoplay too. Step 5 then comes 45 s after step 4, before `BlueBanquiseHostError` (`for: 1m`, plus a scrape and an evaluation) can fire: the page shows it pending, then gone. That is expected, and the README says so (Task 8).
  - Run gpu step 1 again once the demo has run for at least 30 minutes without a reset. `DemoGPUThermalThrottling` needs GPU 2 above 85 °C, which takes g042 at a load of about 0.77 or more (`exporters.ts`: 38 + 30 × load + noise + 24). Right after a reset g042 is full, but its jobs end in time. If the alert does not fire, the sentence becomes `GPU 2 of g042 heats up: DemoGPUThermalThrottling on g042, warning, after 20 s, when g042 is busy.`, and the README says to start a demo from `make lab-reset`.
  - Where the chain differs, correct the sentence and say why in the commit's body. Task 1's tests must stay green, and the alert column changes only if a step fires another alert than the table says.
- [ ] **Step 2: Compare the page with the mockup.**
  - Take two screenshots at a 640 × 1100 viewport with Playwright's `reducedMotion: 'reduce'`:
    - the page at GPU step 2 with its alert pending;
    - `mockup/lab-control-page.html`.
  - Take them from the Playwright image of `docker-compose.yml` (`mcr.microsoft.com/playwright:v1.64.1-noble`) on the lab's network (`--network bbui-lab_default`). The page is at `http://apache/lab/`, and the mockup is the worktree's file, mounted.
  - Layout, palette, sizes and copy must match. Times, counts and lights may differ. Correct `control.css` where they do not, and keep both screenshots for the pull request.
- [ ] **Step 3: Measure the memory,** as `lab/compose.yml`'s header says (`memory.peak`; for Loki, from the host's cgroup namespace). Measure:
  - the demo at rest for at least 2 hours;
  - the two scenarios run through;
  - `make lab-down` then `make lab-up` with those 2 hours of data, to see Prometheus replay its WAL;
  - a `make lab-test-slow` under its own project.

  For Prometheus (341 MiB, limit 512m) and Alertmanager (82 MiB, 128m), whose peaks during L3's final review (2026-12-21) passed the header's 243 and 41 MiB, and for Loki (287 MiB, 576m), Grafana, the site and the runner, set each limit to twice its highest peak, rounded up to 64 MiB. Never set a limit below its current value without a run that shows why. Write the runs, peaks and limits in the header comments (Grafana's in `compose.demo.yml`, the runner's in `compose.test.yml`).
- [ ] **Step 4: Run** `flock "$BUILD_LOCK" make lab-down`, then `flock "$BUILD_LOCK" make check`, `flock "$BUILD_LOCK" make lab-test` and `flock "$BUILD_LOCK" make lab-test-slow`. Expected: PASS.
- [ ] **Step 5: Commit,** one commit per kind of change, those that apply:
  - `fix(sim): the lab's step sentences say what the chain shows`;
  - `style(lab): the control page matches its mockup`;
  - `chore(lab): memory limits measured again, with Grafana and named volumes`.

### Task 8: The README's "The lab", and the targets

**Files:**

- Modify: `README.md`, `CLAUDE.md`

- [ ] **Step 1: Write** the README's `## The lab` section, after `## Development`, with what the spec's "The README" lists:
  - what the lab is, for development, local tests and demos, never for a site;
  - `make lab-up` and its URLs, `make lab-down` (data kept) and `make lab-clean`;
  - the lab's users and their passwords, from the header of `lab/users/users.yml`;
  - driving a scenario from the control page or with `make lab-scenario`, `lab-reset` and `lab-logs`: start a demo from `make lab-reset`, and go step by step to see every alert fire, since autoplay's 45 s can run ahead of a rule's `for` of a minute. A step's link into BBUI answers once BBUI joins the lab;
  - Grafana's anonymous access;
  - the prod rules, copied from the alerts repository at named commits with the maintainer's authorization (`lab/config/rules/prod/SOURCE.md`);
  - the profiles, the memory the lab needs (the sum of Task 7's limits), and that it never uses port 8080;
  - the health page, for when something is not up;
  - the reference configuration in `lab/reference/`, named without a link: its README comes with L5, which adds the link;
  - an upgrade note: a lab left running from before this PR keeps anonymous volumes that the new `make lab-down` leaves behind, so run `make lab-clean` once.
- [ ] **Step 2: Update** `## Development`:
  - the targets' table: `lab-up` (the control page, Grafana, Prometheus, Alertmanager and their variables), `lab-down` (data kept), new rows `lab-scenario`, `lab-reset` and `lab-logs`, and `test-make` (the new checks);
  - the `flock` paragraph: `lab-scenario`, `lab-reset` and `lab-logs` do not take the lock.
- [ ] **Step 3: Update** `CLAUDE.md`:
  - the "Commands" lab line: the control page at `http://127.0.0.1:18080/lab/`, `make lab-scenario S=…`, `lab-reset` and `lab-logs`;
  - the "Layout" `lab/` line: `site/control/`, the page, and `config/grafana/`, Grafana's data sources.
- [ ] **Step 4: Run** `flock "$BUILD_LOCK" make check`. Expected: PASS.
- [ ] **Step 5: Commit.** `docs(lab): the README says how to run, drive and follow the lab`

---

## Before the pull request

- Merge the latest `origin/main` with a merge commit. Then run, under the lock: `make check`, `make test-e2e`, `make test-e2e-image`, `make lab-check`, `make lab-test` and `make lab-test-slow`.
- The final review covers the whole branch.
- The pull request carries `Closes #128`, the checks run, the review's outcome, the two screenshots side by side, and the measured limits.

## Calls this plan makes

1. **The new reads are `GET /lab/api/step/alert` and `GET /lab/api/links`.** The scenarios' answer carries each step's sentence and alert. The live state is a read of its own, so `state`, polled every second, never waits on Prometheus.
2. **The time left comes from `/api/v1/rules?type=alert&rule_name[]=<name>`,** the one API that gives the rule's `for`. A host counts once, firing before pending. An alert without `host` counts for none.
3. **The step sentences and alerts of Task 1's table.** A step that resolves alerts, or whose effect no rule reads, names none. The plan scenario names none: its drain and maintenance fire no lab alert within a step's time.
4. **The page is plain JavaScript modules,** typechecked by `checkJs` under a `tsconfig.json` of its own, tested with Vitest (node, and jsdom for the DOM), with no build step. The site serves a fixed list of files, read once at start, which the Dockerfile copies one by one. A list, not a directory, so that nothing else under `lab/site/control/` is ever served.
5. **The CSP** allows the page's own script, style and API calls, and nothing else: no frame, no form target, no base change.
6. **The links' text names the BBUI view** (`Overview`, `g042`, `Alerts`…), from its path.
7. **The links are the site's environment** (`LAB_LINK_*`), set by `compose.demo.yml` from the same four port variables as the ports, whose defaults `lab/lab.sh` gives: the ports published and the links shown cannot differ.
8. **`make lab-scenario` selects the scenario only when another, or none, is selected,** so that running it again goes on to the next step. At the end it says the scenario has no step left. Back to the start is the page's, or `make lab-reset`.
9. **`lab-scenario`, `lab-reset` and `lab-logs` refuse when no lab runs, or when another worktree's lab runs,** with one line, before calling compose, as `lab-up` does: another worktree's lab runs another build of the site. `AUTO=1` with autoplay already on posts nothing.
10. **`lab-logs` starts from the last 100 lines,** so that a lab up for hours does not print its whole log.
11. **Grafana:** anonymous `Editor`, the login form off, no usage report, no update check, no news feed, logs to the console. It has a read-only root, a `tmpfs` on `/tmp`, a named volume, and no healthcheck. It reaches the tools by their service names, as the site does.
12. **The mockup is committed** as `mockup/lab-control-page.html`, in English, D alone: the maintainer approved it in French, with E and F, in a local file.
13. **The README's section comes after "Development",** which holds the targets. The README has no "Running BBUI on a cluster" section; the spec is corrected.
14. **`describeError` is shared** by the health and the step's alert, so a timeout reads the same in both.
15. **The memory runs** add a restart with two hours of data, which named volumes make possible. A limit is never lowered without a run that shows why.
16. **`state` gains `autoplay_ms`,** so that the page's "Autoplay, every 45 s" follows `LAB_AUTOPLAY_MS`.
17. **The rack's sentences name c145,** the one rack host with a fault of its own at the baseline, so the page never says something the chain contradicts. A test pins that it is the only one.
18. **The page reads all the notifications every five seconds** to show the last one. On `127.0.0.1` that costs little, even after many rack notifications of about 30 KiB each, so the API keeps its one read.
19. **The Task 2 lab test waits on the Xid's alert, not the heat's,** after the old world's GPU alerts have cleared: the Xid's does not depend on g042's load, and the lab tests share one site in an order Vitest chooses.

## What I could not check

- **Whether Grafana 13.4 runs on a read-only root** with only `/tmp` and its data volume writable. Task 6 shows it, and the fix is a `tmpfs` on the path it names.
- **Grafana's route for an external Alertmanager's alerts** (`/api/alertmanager/<uid>/api/v2/alerts`). Task 6 checks it, or the Alerting page if the route differs.
- **Whether Prometheus 3.17 filters `/api/v1/rules` by `rule_name[]`** as the latest documentation says. Task 2's lab test proves it.
- **Whether `docker compose down` leaves an anonymous volume** when every data path has a named one. Task 6 counts the dangling volumes.
- **Whether Vitest 5 honours `// @vitest-environment jsdom`** in a project whose environment is node. Task 3 shows it, and gives the fallback.
- **The sentences against the running chain,** for example how long g042 takes to boot after its power reset. Task 7 checks every one.
- **Whether gpu step 1's alert fires in a demo that has run for a while:** it depends on g042's load. Task 7 runs it after 30 minutes and gives the fallback sentence.
- **The permission Grafana's per-source health check needs** for an anonymous Editor, and whether `GF_AUTH_BASIC_ENABLED` and `GF_SECURITY_DISABLE_INITIAL_ADMIN_CREATION` leave 13.4 starting cleanly. Task 6 shows both.
