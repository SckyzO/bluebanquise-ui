# Alert Thresholds Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** draw the thresholds of the Prometheus alert rules on a host's Memory and Temperature charts and tiles, and list every rule in a Rules tab of the Alerts page.

**Architecture:** `GET /api/v1/rules` goes through the relay, then `fromRules`, to `AlertRule`. Pure functions in `src/data/thresholds.ts` turn a rule into a line and say what to write beside a chart. A coverage query asks Prometheus whether a rule applies to the host. The simulator serves the same wire format from a short list of rules.

**Tech Stack:** TypeScript, React, Cosmos 0.18.1, Vitest, Playwright, the Prometheus HTTP API.

**Spec:** `docs/superpowers/specs/2026-12-23-alert-thresholds-design.md`, with `mockup/alert-thresholds.html` (screens "Rules A", "Alerts tab", "mg1 …", "Compute node", "No rules read", "Tiles · two lines").

Two pull requests, both "Part of #122": **A** (tasks A1 to A6, `feat/alert-thresholds`), then **B** (tasks B1 and B2, `feat/alert-rules-tab`).

**Before task A1:** #260 (PR 2a) and #261 (PR 2b) of #131 are merged. This plan was written before them, from their plan, `2026-12-22-real-sources-read.md`. Check on `main` that these names exist as written there: `Part`, `parseMatchers`, `matches`, `HostRules`, `hostQuery`, `formatMatchers`, `createPoller`, `config.alerts.ignore`. If one differs, follow `main`.

## Global Constraints

- Every rule of `CLAUDE.md` holds: a deterministic simulator, wire then `normalize/` then model, no simulator import outside `src/app/startDemo.ts`, no dead code.
- No new dependency.
- No PromQL engine in BBUI: one simple form is recognised, Prometheus answers the rest.
- No default threshold in the code. A line exists only when a rule covers the host.
- Without fresh alerts from Prometheus, "Quiet" is never written, and "fires after …" always ends with "alert state unknown".
- `make check` is green before every commit: each task leaves the branch green by itself. The Vitest commands below are the quick loop.
- **Base BBUI** owns `src/sim`, `server/` and `lab/`: ask it, through the Tech Lead, before task A1.
- The production rules in `lab/config/rules/prod/*.yml` do not change.
- The GPU temperature line stays the argument of `ssh_check_gpu_nvidia`.
- Severities: `warning` is amber, `critical` is red. `info` draws nothing.
- Texts are the spec's, sections 3 to 5, word for word.

## Review Focus

- **The rules answer, the alerts do not:** no text says that all is well (A5, B1).
- **A host name or a matcher with a quote, a backslash or a dot:** the coverage query is escaped, not broken (A3).
- **The user moves from one host to another before the coverage answers:** the first host's lines never show on the second (A5).
- **A rule file reloaded with other numbers while the page is open:** the lines move at the next read, with no reload of the page (A5).
- **Two rules of one name and one severity**, for two groups of hosts: the chart takes the one that covers the host, and the tab shows both conditions (A2, B1).

---

## Pull request A

**What it changes in `src/sim/`** (to check against #272's pull request 1b): `rules.ts` (new), `index.ts`, `baseline.ts`, `metrics.ts`, a comment of `world.ts`, `serialize/alerts.ts`; the tests `rules` (new), `alerts`, `metrics`, `history`, `scenarios`, `serialize/exporters`, `serialize/alerts` (new). In `src/data/wire.ts`, it adds `PromRulesResponse`, `PromAlertingRule` and `keepFiringSince`.

| File | Responsibility |
|---|---|
| `src/data/normalize/rules.ts` (new) | The answer of `/api/v1/rules` to `AlertRule[]`, and the simple form |
| `src/data/thresholds.ts` (new) | Rule to line, the lines of a host, the level of a value, the text beside a chart |
| `src/data/useRules.ts` (new) | The hook over `DataSource.rules` |
| `src/pages/host/useThresholds.ts` (new) | The lines of one host's chart: rules and coverage together |
| `src/sim/rules.ts` (new) | The demo's rules, and which target they cover |

### Task A1: Read the rules

**Files:**
- Create: `src/data/normalize/rules.ts`
- Modify: `src/data/{wire,model}.ts`, `src/data/normalize/{alerts,index}.ts`, `server/relay/paths.ts`, the relay's path tables in `README.md` and `docs/monitoring-requirements.md`
- Test: `src/data/normalize/{rules,alerts}.test.ts`, `server/relay/paths.test.ts`, `lab/tests/relay.test.ts`

**Interfaces, produces:**

```ts
// wire.ts: GET /api/v1/rules?type=alert&exclude_alerts=true
export interface PromRulesResponse {
  status: 'success';
  data: { groups: { name: string; file: string; rules: PromAlertingRule[] }[] };
}
export interface PromAlertingRule {
  type: 'alerting'; name: string; query: string;
  duration: number; keepFiringFor?: number; // seconds
  labels: Record<string, string>; annotations: Record<string, string>;
  health: 'ok' | 'err' | 'unknown'; lastError?: string;
}

// model.ts: AlertRule, as in section 1 of the spec
export type RuleCondition = NonNullable<AlertRule['condition']>;
/** An alert as Prometheus holds it, pending or firing. `PromAlertsResponse` gains `keepFiringSince?`. */
export interface RuleAlert {
  name: string; severity: Alert['severity']; host: string | null;
  state: 'pending' | 'firing';
  activeAt: number;
  /** When the condition ended, for an alert `keep_firing_for` holds; else null. */
  keepFiringSince: number | null;
}
// Snapshot gains `ruleAlerts: RuleAlert[]`. `alerts` does not change.

// normalize/alerts.ts: same arguments as fromPromAlerts on main, same ignored alerts
export function fromRuleAlerts(r: PromAlertsResponse, /* … */): RuleAlert[];

// normalize/rules.ts
export function conditionOf(query: string): RuleCondition | null;
export function fromRules(r: PromRulesResponse): AlertRule[];
```

`conditionOf` scans the query once, skipping quoted strings and tracking `(`, `[` and `{`. It gives null unless there is exactly one comparison at depth 0, a plain number on its right, and no `and`, `or`, `unless` or `bool` at depth 0, as whole words.

- [ ] **Step 1: Write the failing tests**

```ts
it.each([
  ['up == 0', { measure: 'up', op: '==', value: 0 }],
  ['a{b="x > 1"} >= 1e2', { measure: 'a{b="x > 1"}', op: '>=', value: 100 }],
  ['a{b="}\\" and"} < 5', { measure: 'a{b="}\\" and"}', op: '<', value: 5 }],
  ['rate(a[1m]) > 0.05', { measure: 'rate(a[1m])', op: '>', value: 0.05 }],
  ['count(time() - a > 86400) > 0', { measure: 'count(time() - a > 86400)', op: '>', value: 0 }],
  ['a > -5', { measure: 'a', op: '>', value: -5 }],
  ['a > bool 5', null],
  ['a > 5 and b > 1', null],
  ['a > b', null],
  ['5 < a', null],
  ['a > 5 * 2', null],
  ['absent(up)', null],
  ['node_edac_uncorrectable_errors_total > 0', { measure: 'node_edac_uncorrectable_errors_total', op: '>', value: 0 }],
])('%s', (query, condition) => expect(conditionOf(query)).toEqual(condition));
```

  And for `fromRules`: a `duration` of 300 gives `forMs: 300_000`; no `keepFiringFor` gives `keepFiringMs: 0`; no `severity` label gives `warning`; `health: 'err'` gives `error: lastError`, and `'unknown'` gives `error: null`; a rule whose `type` is not `alerting` is left out. In `paths.test.ts`: `prometheus/api/v1/rules` is `viewer`, and `prometheus/api/v1/rules/x`, `prometheus/api/v1/targets` and `prometheus/api/v1/status/config` stay null.

  For `fromRuleAlerts`: pending and firing are kept, `inactive` is not; `keepFiringSince` absent gives null; an ignored alert is left out; times with nine fraction digits are read. `fromPromAlerts` still gives the pending ones alone. In `relay.test.ts`, the 404 test moves to `api/v1/targets`, and akim (viewer) reads `api/v1/rules`.

- [ ] **Step 2: Run them.** `./devctl run pnpm vitest run src/data/normalize server/relay`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `ROUTES`, `rules` joins the Prometheus alternation. The hand-made snapshots of the tests gain `ruleAlerts: []`.
- [ ] **Step 4: Run them again**, then `make lab-test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(data): read the alert rules of Prometheus`.

### Task A2: From a rule to a line and a text

**Files:**
- Create: `src/data/thresholds.ts`
- Test: `src/data/thresholds.test.ts`, `lab/render/prod-rules.test.ts`

**Interfaces, consumes:** `AlertRule`, `parseMatchers` and `AlertMatcher`. **Produces:**

```ts
export type LineMetric = 'memory' | 'temperature';
export interface RuleLine {
  metric: LineMetric;
  severity: 'warning' | 'critical';
  /** In the chart's unit: 90 for "< 10 available", 92.5 for "< 7.5". Written with its own decimals. */
  at: number;
  /** `>=` or `<=` in the rule: the threshold itself counts as over. */
  inclusive: boolean;
  series: string;
  /** `[]` for a series with no braces, or empty ones: `parseMatchers('')` is null and is not asked. */
  matchers: AlertMatcher[];
  /** The left side as written: one coverage query for each. */
  selector: string;
  rule: AlertRule;
}
export function lineOf(rule: AlertRule): RuleLine | null;

export type Thresholds = {
  /** The lowest line of each severity, among those whose selector covers the host. */
  warning: RuleLine | null; critical: RuleLine | null;
  /** Every line that covers the host: an alert of any of them is said. */
  covering: RuleLine[];
};
export function thresholdsOf(lines: RuleLine[], metric: LineMetric, covered: ReadonlySet<string>): Thresholds;
/** Compares the whole unit shown, as the page writes it. */
export function levelOf(t: Thresholds, value: number | undefined): 'warning' | 'critical' | null;

export type RuleNote = {
  badge: 'Pending' | 'Firing' | 'Silenced' | 'Inhibited' | null;
  /** The rule the text names, null when it names none. */
  rule: string | null;
  text: string;
};
export function ruleNote(input: {
  thresholds: Thresholds;
  /** Prometheus's alerts of this host. */
  ruleAlerts: RuleAlert[];
  /** Alertmanager's, for "Silenced" and "Inhibited". */
  alerts: Alert[];
  alertsKnown: boolean;
  now: number;
}): RuleNote;
/** Prometheus's tile answered, less than three of its periods ago (`isStale`). Not the tile's `state`. */
export function ruleAlertsKnown(s: Pick<Snapshot, 'now' | 'sources'>): boolean;
/** A rule's own setting, exact: "15 s", "5 min", "1 h 30 min". */
export function settingText(ms: number): string;
```

- `text` follows the rule's name: the page writes `<badge> <rule><text>`.
- An alert belongs to a line when its name and severity are the rule's. A firing one is `Silenced` or `Inhibited` when Alertmanager's alert of that name, severity and host is. The worst severity that fires wins, then a silenced or inhibited one, then the worst pending. Of several alerts of one rule on one host, the oldest counts.
- With no alert, the text is about the warning line, or the critical one when it is alone.
- "for 3 min" counts from `activeAt` plus `for`, through `durationText`, which rounds down. The time left ("fires in", "ends in") rounds up to the minute, so 95 s reads "2 min".

- [ ] **Step 1: Write the failing tests**
  - `lineOf`: the three series of the spec's table; `instance:node_memory_available:percent > 10` null; `node_hwmon_temp_celsius < 5` null; `==` null; `info` null; `max(node_hwmon_temp_celsius) > 75` null; a selector `parseMatchers` refuses, null.
  - In `lab/render/prod-rules.test.ts`, over every production alert rule: the lines are exactly memory 90 warning, memory 95 critical, temperature 75 warning, temperature 85 critical.
  - `thresholdsOf`: nothing covered gives two nulls; two warnings at 85 and 90 that both cover give 85; only the second covers gives 90.
  - `levelOf` with 90 and 95: 90.4 null, 90.6 warning, 95.4 warning, 95.6 critical, undefined null; with `inclusive` at 75, 75.2 is warning.
  - `ruleNote`, for `HostOutOfMemory` with `for` 5 min:

| Case | badge | rule | text |
|---|---|---|---|
| Nothing wrong | null | `HostOutOfMemory` | ` fires after 5 min above` |
| The same, `for` 0 | null | `HostOutOfMemory` | ` fires at once above` |
| Nothing wrong, alerts not known | null | `HostOutOfMemory` | ` fires after 5 min above, alert state unknown` |
| Pending for 205 s | Pending | `HostOutOfMemory` | `, warning, fires in 2 min` |
| Pending for 6 min | Pending | `HostOutOfMemory` | `, warning, fires at the next evaluation` |
| Active for 8 min, firing | Firing | `HostOutOfMemory` | `, warning, for 3 min` |
| Firing in Prometheus, not in Alertmanager yet | Firing | `HostOutOfMemory` | `, warning, for 0 min` |
| Firing, `keepFiringSince` 2 min ago, hold 10 min | Firing | `HostOutOfMemory` | `, warning: back under the threshold, ends in 8 min` |
| The same, 11 min ago | Firing | `HostOutOfMemory` | `, warning: back under the threshold, ends at the next evaluation` |
| Firing, alerts now stale | Firing | `HostOutOfMemory` | `, warning, for 3 min` |
| Warning inhibited, critical firing | Firing | `HostOutOfMemory` | `, critical, for 3 min` |
| Silenced | Silenced | `HostOutOfMemory` | `, warning, for 3 min` |
| A second warning rule covers and fires, with a higher line | Firing | that rule | `, warning, for 3 min` |
| No line at all | null | null | `No alert threshold to draw for this host` |

  - `ruleAlertsKnown`: `asOf` 0 is false; three periods and 1 s is false; one failed read with a recent `asOf` is true; Alertmanager silent is still true.
  - `settingText`: 15 000 gives "15 s", 300 000 "5 min", 5 400 000 "1 h 30 min".

- [ ] **Step 2: Run them.** `./devctl run pnpm vitest run src/data/thresholds.test.ts lab/render/prod-rules.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** " fires after" uses `settingText`.
- [ ] **Step 4: Run them again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(data): turn an alert rule into a chart's threshold`.

### Task A3: The two sources

**Files:**
- Create: `src/sim/rules.ts`, `src/data/useRules.ts`
- Modify: `src/data/source.ts`, `src/data/promql.ts`, `src/live/{index,reads,queries}.ts`, `src/sim/index.ts`, and the complete `DataSource` literals of `src/data/{source,useRangeQuery,useGpuQuery}.test.tsx`
- Test: `src/sim/rules.test.ts`, `src/data/promql.test.ts`, `src/live/{index,queries}.test.ts`

**Interfaces, produces:**

```ts
// source.ts: DataSource gains
/** The alert rules. They are read while someone subscribes, and the last answer is kept. */
rules: { subscribe(listener: () => void): () => void; get(): Part<AlertRule[]> }; // the same object until the next read
/** The selectors, among those of `lines`, that have a sample of the host over `(end - rangeMs, end]`. */
queryCovered(q: { host: string; lines: RuleLine[]; rangeMs: number; end: number }): Promise<ReadonlySet<string>>;

// useRules.ts
export function useRules(): Part<AlertRule[]>;

// promql.ts
export function coverageQuery(line: RuleLine, host: string, rules: HostRules, rangeMs: number): string;

// sim/rules.ts
export const RULES: PromAlertingRule[];
export function rulesAnswer(): PromRulesResponse;
/** The labels Prometheus gives the target of a host, for the series of a line. */
export function targetLabels(w: World, host: string, series: string): Record<string, string>;
```

The demo's rules, `<name>`, severity, query, `for`:

| Rule | Severity | Query | `for` |
|---|---|---|---|
| `BlueBanquiseHostError` | critical | `bluebanquise_supervision_host_state{state="error"} == 1` | 1 min |
| `NodeDown` | critical | `up{job=~".+_node_exporter"} == 0` | 15 s |
| `HostOutOfMemory` | warning | `instance:node_memory_available:percent{job!~"fn_(compute\|gpu)_node_exporter"} < 10` | 5 min |
| `HostOutOfMemory` | critical | the same, `< 5` | 5 min |
| `LustreOSTSpaceLow` | warning | `lustre_ost_used:percent > 90` | 10 min |
| `NodeBMCUnreachable` | warning | `ipmi_up == 0` | 5 min |
| `NodeHighLoad` | warning | `instance:node_load1_per_thread:ratio{job!~"fn_(compute\|gpu)_node_exporter"} > 1.25` | 5 min, `keepFiringFor` 10 min |
| `SlurmNodesDrainedLong` | info | `count(time() - slurm_node_drain_since_timestamp_seconds > 86400) > 0` | 0 |
| `NodeClockSkew` | warning | `abs(node_timex_offset_seconds) > 1` | 5 min |
| `GPUThermalThrottling` | warning | `DCGM_FI_DEV_GPU_TEMP_CELSIUS > 85` | 5 s, as the scenario plays it |
| `GPUXidError` | critical | `DCGM_FI_DEV_XID_ERROR > 0` | 4 s, as the scenario plays it |
| `HostOomKillsDetected` | critical | `increase(node_vmstat_oom_kill[1h]) > 0` | 0 |
| `HostPhysicalComponentTooHot` | warning, critical | the production query, `> 75` and `> 85` | 15 min |
| `HostInstanceFlapping` | warning | `changes(up[30m]) > 4 and (time() - node_boot_time_seconds > 600)` | 5 min |
| `HostSwapUsageHigh` | warning, critical | `instance:node_memory_swap_usage:percent > 90` and `> 98` | 5 min |

- [ ] **Step 1: Write the failing tests**

```ts
expect(coverageQuery(memoryWarning, 'login.a', DEFAULT_ALERT_RULES, 1_800_000)).toBe(
  'count(present_over_time(instance:node_memory_available:percent{job!~"fn_(compute|gpu)_node_exporter",host="login.a"}[1800s])' +
  ' or present_over_time(instance:node_memory_available:percent{job!~"fn_(compute|gpu)_node_exporter",node="login.a"}[1800s])' +
  ' or present_over_time(instance:node_memory_available:percent{job!~"fn_(compute|gpu)_node_exporter",instance=~"login\\\\.a(-bmc)?(:[0-9]+)?"}[1800s]))'
);
```

  - The production `HostOutOfMemory`, with no matcher: `{host="mg1"}`, with no leading comma.
  - A matcher value with a quote and a backslash is escaped again in the query.
  - Live, on the fake clock and `fetch` of PR 2b: no request to `rules` until a subscription; then one every 60 s with `type=alert&exclude_alerts=true`; none after the last unsubscribe, and the last answer is kept; none while hidden; a failure keeps the data and sets `failure`.
  - Live, `queryCovered`: one request for two lines with one selector; an empty vector means not covered; one failed request rejects.
  - Simulator: `rules.get()` is one object for 60 s of world time, then a new one with a new `at`.
  - Simulator: `rules.get().data` holds 14 names; every rule but `HostInstanceFlapping` has a condition; memory covers `mg1`, `login1`, `svc1` and `io01`, and neither `c001` nor `g001`: 40 hosts in all; temperature covers `c001`; the demo's `rules` and the live source's pass through the same `fromRules`.
- [ ] **Step 2: Run them.** `./devctl run pnpm vitest run src/sim/rules.test.ts src/data/promql.test.ts src/live`. Expected: FAIL.
- [ ] **Step 3: Implement.** `coverageQuery` writes matchers with `formatMatchers`, which escapes them. The live read is a `createPoller` started by the first subscriber and stopped by the last.
- [ ] **Step 4: Run them again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(data): give the alert rules to the screens`.

### Task A4: The demo's memory alert, and a GPU's own heat

**Files:**
- Modify: `src/sim/{baseline,metrics}.ts`, `src/sim/serialize/alerts.ts`, the comment on `heat` in `src/sim/world.ts`, `src/data/fixtures/{prom-alerts.json,hosts.ts}`, `docs/monitoring-requirements.md`, `docs/superpowers/specs/2026-12-16-lab-design.md`, `lab/config/rules/prod/SOURCE.md`, `lab/reference/README.md`
- Test: `src/sim/serialize/alerts.test.ts` (new), `src/sim/{alerts,metrics,history,rules,scenarios}.test.ts`, `src/sim/serialize/exporters.test.ts`, `src/data/{transitions,systemStates}.test.ts`, `src/data/normalize/alerts.test.ts`, `src/pages/Host.test.tsx`, `src/pages/host/SystemTiles.test.tsx`, `lab/tests/rules.test.ts`, `lab/tests/slow/memory.test.ts`

- `OUT_OF_MEMORY_USED` becomes 93. The baseline puts it on `mg1`, from `now - 205e3`. The alert is `HostOutOfMemory`, warning, pending since then, and fires at its rule's `for`: `now + 95e3`. Its summary is "Memory available below 10% on mg1".
- In `hostSample`, the temperature loses `boost`. The GPU samples keep it.
- `promAlerts` gives a firing alert's `activeAt` as its `since` minus its rule's `for`, and a pending one's as its `since`. It comes here and not in A3: until `NodeMemoryPressure` goes, one alert has no rule.
- The comments of `metrics.ts` on `OUT_OF_MEMORY_USED` ("under both HostOutOfMemory thresholds") and on `c288` in `hostSample` change with it.
- Tests that use `c288` for its memory move to `mg1`. Those that use it as any host stay.

- [ ] **Step 1: Write the failing tests**
  - The demo opens with `HostOutOfMemory/mg1/pending`, which fires 95 s later. No alert is on `c288`, whose memory stays under 75 %. The demo keeps 11 alerts in 8 groups.
  - Every alert raised along every scenario, to its end, has a rule of its name and severity in `RULES`.
  - The `activeAt` of a firing alert and of a pending one, as above.
  - A pending alert fires its rule's `for` after it started: memory and the two GPU alerts. For those, let 5 s and 4 s pass before the Director's next step, which fires them early.
  - Through the GPU scenario, `g042`'s temperature stays under 75 °C and GPU 2 passes 91 °C.
  - `exporters.test.ts`, over its long quiet run: the conditions met are `HostOutOfMemory mg1` alone, under 10 % and never under 5 %. `HostMemoryWillExhaustIn4Hours` still holds nowhere. Keep the assertion that the host's available memory takes one value: `mg1` stays under 20 %, so a falling trend would fire that rule.
  - Lab: `HostOutOfMemory` is `['mg1 warning']` in both files.
- Three existing tests assert what this task removes:
  - `scenarios.test.ts`, "heats the host, logs the Xid, and fires GPUXidError", and `metrics.test.ts`, "run hotter on a GPU node with a failing GPU probe": both read the GPU's temperature instead of the host's.
  - `metrics.test.ts`, "are the same to the bit": the digests `hosts` and `scales` change. `gpus`, `clusterPowerW`, `cpuAllocRatio` and `gpuAllocRatio` must not.
- [ ] **Step 2: Run them.** `./devctl run pnpm vitest run src/sim src/data src/pages/Host.test.tsx src/pages/host`. Expected: FAIL.
- [ ] **Step 3: Implement**, and correct the four documents:
  - `monitoring-requirements.md`: the `NodeMemoryPressure` row becomes `HostOutOfMemory`; "defines no expressions" and the sentence on `c288` go.
  - `SOURCE.md`: the GPU scenario no longer moves `node_hwmon_temp_celsius`, and the `memory.yml` row names `mg1`, warning.
  - `2026-12-16-lab-design.md`: every sentence that puts `HostOutOfMemory` on `c288`, on both severities, with 3 % available.
  - `lab/reference/README.md`: "Memory and the dead man switch at rest" names `mg1` at 93 %, warning only. The example under "The role's default" needs a critical alert on one host: write it as a case ("when one host is under 5 %"), not as what the lab shows.
- [ ] **Step 4: Run them again.** Expected: PASS.
- [ ] **Step 5: Commit** in two: `feat(sim): raise the memory alert on a management node`, `fix(sim): keep a GPU's heat off its host's sensors`.

### Task A5: The host's charts and tiles

**Files:**
- Create: `src/pages/host/useThresholds.ts`
- Modify: `src/pages/host/{metrics.ts,Metrics.tsx,MetricTiles.tsx,AboveThreshold.tsx,GpuChartCard.tsx}` and the other users of `AboveThreshold`
- Modify, end to end: `tests/e2e/host-page.spec.ts`
- Test: `src/pages/host/{metrics.test.ts,Metrics.test.tsx,MetricTiles.test.tsx,OverviewLeft.test.tsx,Gpus.test.tsx}`

**Interfaces, consumes:** A2 and A3. **Produces:**

```ts
// useThresholds.ts: null while the rules or the coverage have not answered yet
export type HostThresholds =
  | { state: 'known'; thresholds: Thresholds }
  | { state: 'unknown' }; // never answered, or the coverage failed
export function useThresholds(host: string, metric: HostMetric, chart: RangeAnswer, rangeMs: number, paused: boolean): HostThresholds | null;

// metrics.ts: `warnAbove` leaves `Metric`, and `overThreshold` goes
export function axisFloor(metric: Pick<Metric, 'min' | 'axisStep'>, values: number[], lines: number[]): number;
export function bands(metric: Pick<Metric, 'max' | 'warnTop'>, values: number[], at: { warning: number | null; critical: number | null }):
  { from: number; to: number; intent: 'warning' | 'danger' }[];

// AboveThreshold.tsx
export function AboveThreshold({ level }: { level: 'warning' | 'critical' }): ReactElement;
```

- The coverage uses the chart's `end`, paused or not.
- `cpu` and `powerW` give `null`, ask nothing and show no text.
- The coverage is asked again when the host, the range or the selectors change, at the next read of the rules after a failure, and when the chart goes from no point to some. An answer for a host or a range the page has left is dropped.
- The chart's right-hand text is `ruleNote`. Live, it follows the snapshot, whatever the chart's own refresh. On pause, it keeps the last one. While the card says "No sample", there is none. `state: 'unknown'` writes "Thresholds unknown: Prometheus did not give its rules".
- The lines carry no label: the legend names them, and 90 and 95 are too close for two.
- The amber band goes from the warning to the critical, the red one from the critical to the top. With no `max`, the top is `warnTop` while it is above the highest line, or else that line plus `axisStep`; or the highest value when it is higher. There is no amber band unless the warning is below the critical.
- A tile's tooltip is `formatValue={(v) => …}`: "93 % (warning 90 %, critical 95 %)". Its scale is widened to hold its highest line.
- `KpiCard`'s intent is `danger` for a critical level. The value's red is `text-red-700 dark:text-red-400`, as elsewhere in the app.
- GPU charts pass their probe's threshold as the warning, and look as today.

- [ ] **Step 1: Write the failing tests**
  - `mg1`: the Memory card has "warning 90 %" and "critical 95 %", "93 %" in amber with "above the warning threshold", and "Pending HostOutOfMemory, warning, fires in 2 min"; 95 s later, "Firing".
  - `c001`: Memory has no line and says "No alert threshold to draw for this host"; Temperature has 75 and 85.
  - A source whose rules never answered: no line, no amber at 97 %, the "Thresholds unknown" text on both cards. Its tiles have no text.
  - Rules that answer after the charts: no text before, and no "No alert threshold …" for an instant.
  - A coverage that answers for `mg1` after the page moved to `c001` draws nothing on `c001`.
  - New numbers at the next read of the rules move the lines.
  - The rules answered, then failed: the lines stay. A failed coverage: "Thresholds unknown", then the lines after the next read of the rules.
  - Prometheus's alerts stale: "…, alert state unknown".
  - A host with no sample: "No sample" and no text about rules; when it comes back, its lines.
  - Over 24 hours, whose chart refreshes every 4 minutes, "fires in" still counts down.
  - Bands for 75 and 95 with values around 60: amber 75 to 95, red 95 to 105.
  - Paused, an alert that starts leaves the text as it was; on resume, it shows.
  - 97 %: red, "above the critical threshold", and the tile's `danger`.
  - One severity: one line, one band, one legend.
  - Tiles: "warning 90 %, critical 95 %" on `mg1`; on hover, "93 % (warning 90 %, critical 95 %)".
  - `Gpus.test.tsx` passes with no change to what it expects.
- [ ] **Step 2: Run them.** `./devctl run pnpm vitest run src/pages/host src/pages/Host.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** The rule's name is plain text here; B makes it a link.
- [ ] **Step 4: Correct `host-page.spec.ts`**, where `c004`, a compute node, has one line on Memory and one on Temperature: it now has none and two. Add `mg1`, with two on Memory, on the tile and on the chart.
- [ ] **Step 5: Run them again**, then `make test-e2e`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(host): draw the thresholds of the alert rules`.

### Task A6: The lab and the README

**Files:** modify `README.md`; create `lab/tests/thresholds.test.ts`, `tests/e2e/thresholds.spec.ts`; modify `tests/e2e/axe.spec.ts`.

- [ ] **Step 1: Write the tests**
  - `lab/tests/thresholds.test.ts`, on the real Prometheus, through the relay: `fromRules` reads every rule, `HostOutOfMemory` gives 90 and 95; the coverage query holds for `mg1` and for `c017` (the production rule covers every host); with the added matcher `job!~"fn_compute_node_exporter"`, it is empty for `c017`. The lab's Prometheus starts empty: wait for the series with `expect.poll`, as `lab/tests/rules.test.ts` does, and check the empty answer only once the query without that matcher has answered for `c017`. Its cost over 7 days on a loaded Prometheus stays unverified: the lab's starts empty.
  - `thresholds.spec.ts`: `/hosts/mg1/metrics` goes from Pending to Firing, with `page.clock.install()` and `fastForward` as in `phone.spec.ts`: it takes 95 s of the demo's clock, and a test has 30. The axe scan gains that page, dark and light.
- [ ] **Step 2: Run** `make lab-test`, `make test-e2e`. Expected: PASS.
- [ ] **Step 3: Update the README:** where the lines come from, the three series BBUI knows, a rule written another way has no line, the hottest sensor.
- [ ] **Step 4: Commit** `test(lab): read the thresholds of the lab's rules`.

**Before pull request A:** merge the latest `origin/main`; `make check`, `make test-e2e`, `make test-e2e-image`, `make lab-check`, `make lab-test`, `make lab-test-slow`. Then `make test-screens`, which **fails, as it should**: it pictures the host pages of `c017`, whose lines change. The pull request lists every picture that differs and explains each one, and says which numbers of the demo move. A difference with no explanation is a fault. Compare `mg1` pending and firing, `c101`, and both tiles with the mockup at 2560 × 1440. Base BBUI reads `src/sim` and `lab/`. A final review reads the whole branch.

---

## Pull request B

### Task B1: The rows of the tab

**Files:**
- Create: `src/pages/alerts/ruleRows.ts`
- Modify: `src/data/model.ts`, `src/data/normalize/rules.ts` (`labels`)
- Test: `src/pages/alerts/ruleRows.test.ts`, `src/data/normalize/rules.test.ts`

**Interfaces, produces:**

```ts
export type RuleNow =
  | { kind: 'error'; message: string }
  | { kind: 'firing' | 'pending' | 'silenced' | 'inhibited'; count: number; hosts: string[] } // [] for the whole cluster
  | { kind: 'ignored' | 'quiet' | 'unknown' };
export interface RuleRow {
  name: string;
  /** Worst first in rank, written warning before critical. */
  conditions: { severity: AlertRule['severity']; text: string | null; forMs: number; keepFiringMs: number }[];
  /** The left sides, or whole expressions, each once. */
  measures: string[];
  /** "Memory used" or "Temperature", when the rule can draw a line. */
  chart: string | null;
  now: RuleNow;
}
export function ruleRows(rules: AlertRule[], ruleAlerts: RuleAlert[], alerts: Alert[], known: boolean, ignore: AlertMatcher[] | null): RuleRow[];
/** "5 min", "At once", or "5 min, critical 10 min". */
export function delayText(row: RuleRow, delay: 'forMs' | 'keepFiringMs'): string;
export type RuleChip = 'all' | 'firing' | AlertRule['severity'];
export function filterRows(rows: RuleRow[], chip: RuleChip, search: string): RuleRow[];
```

`ruleAlerts`, `alerts` and `known` are read as in A2 (`ruleAlertsKnown`), and delays are written with `settingText`. A host counts once, whatever its number of alerts. `now` takes the first that applies: error, firing, pending, silenced, inhibited, ignored, unknown when `known` is false, quiet. "Ignored" is when the site's `ignore` matchers hold on the rule's own labels and name. `AlertRule` gains `labels` for it, in this task.

- [ ] **Step 1: Write the failing tests**
  - Both `HostOutOfMemory` rules make one row: `< 10` warning, `< 5` critical, one measure, chart "Memory used".
  - Two warnings of one name with different matchers: one row, two conditions, two measures.
  - `for` 5 min warning and 10 min critical: "5 min, critical 10 min". `forMs` 0: "At once". `keepFiringMs` 0: "No".
  - `HostInstanceFlapping`: condition text null, the whole expression as its measure.
  - `now` for each kind. A firing alert with `known` false stays firing. An always-firing rule that `ignore` matches is `ignored`, not `quiet`.
  - The order: a critical firing, a warning firing, then the rest by name.
  - An alert that Prometheus fires and Alertmanager does not have reads "1 firing". Two sensors of one host are one host.
  - The demo gives 14 rows: 7 critical, 9 warning, 1 info; 6 firing now when it opens, 7 after 95 s.
- [ ] **Step 2: Run them.** `./devctl run pnpm vitest run src/pages/alerts/ruleRows.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(alerts): group the alert rules by name`.

### Task B2: The tab

**Files:**
- Create: `src/pages/alerts/RulesTab.tsx`, `tests/e2e/rules.spec.ts`
- Modify: `src/pages/Alerts.tsx`, `src/pages/host/Metrics.tsx`, `src/app/links.ts` (a link to Prometheus with no host), `src/pages/filterSearch.ts`, `src/components/SavedFilters.tsx` (`KEEPS`), `src/app/savedFilters.ts` (`defaultFilterName`), `src/data/source.ts`, `src/live/index.ts`, `src/sim/index.ts`, `README.md`, `tests/e2e/{axe,phone}.spec.ts`
- Test: `src/pages/filterSearch.test.ts`, `src/app/savedFilters.test.ts`, `src/pages/alerts/RulesTab.test.tsx`, `src/pages/Alerts.test.tsx`, `src/pages/host/Metrics.test.tsx`

- `DataSource.rules` gains `refresh(): void`, which Retry calls.
- **Save filter on Rules** keeps `tab=rules`, `rule` and `q`. Its default name is "Rules: critical", or "All rules". A saved Alerts filter does not change.
- Tabs as on Hosts (`defineTabs(['alerts', 'rules'])`), but for every role. "Alerts" has no parameter. Badges: the number of alerts, and of rule names once known. On the Alerts tab, that number comes from `rules.get()` with no subscription, so that the tab does not start the read.
- On Rules, the page's actions are the saved filters, "Save filter" and a link to Prometheus, as in the mockup.
- The address holds `tab`, `q` (search) and `rule` (chip). `rule` and not `severity`, which the Alerts tab uses. Leaving the tab drops `q` and `rule`; the alert filters do not follow into Rules.
- A row's Now links to `/alerts?q=<name>`; the name beside a chart links to `/alerts?tab=rules&q=<name>`.
- Table, chips, note and empty states follow `GroupsTab`. Texts:

| Case | Text |
|---|---|
| Note | The alert rules Prometheus runs, read only. A rule fires once its condition has held for the time under "Fires after". "Then held" is how long it stays firing after the condition ends, so that an alert does not come and go. |
| Age | Read from Prometheus 20 seconds ago |
| Never answered | Could not read the alert rules, with the failure's message and Retry |
| No rule | Prometheus runs no alert rule. |
| No match | No rule matches. |
| Now | 4 firing, 1 pending, 1 silenced, 1 inhibited, Ignored by BBUI, Unknown, Quiet, Error |

- [ ] **Step 1: Write the failing tests:** each text above in its case; the Alerts tab alone starts no read of the rules; a filter saved on Rules opens Rules again; Retry asks again; a viewer sees the tab; the chips' counts, and no count on "Firing now" when the alerts are not known; a reload keeps chip and search; Now leads to the alert; `/alerts?severity=critical` still opens the Alerts tab as today; the error's message can be read with the keyboard; every existing test of `Alerts.test.tsx` passes unchanged.
- [ ] **Step 2: Run them.** `./devctl run pnpm vitest run src/pages/alerts src/pages/Alerts.test.tsx src/pages/host`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Write** `rules.spec.ts`: from `mg1`'s Memory chart to the rule's row, then to its alert. Add the tab to the axe scan, desktop and phone, and to the pages of `phone.spec.ts` that must not scroll sideways: a long expression wraps.
- [ ] **Step 5: Run** `make check`, `make test-e2e`. Expected: PASS.
- [ ] **Step 6: Update the README**, then **commit** `feat(alerts): list the Prometheus alert rules`.

**Before pull request B:** merge the latest `origin/main`; `make check`, `make test-e2e`, `make test-e2e-image`, `make lab-test`. Compare the Rules tab and the Alerts tab with "Rules A" and "Alerts tab" at 2560 × 1440. A final review reads the whole branch.

## After both

- The thresholds in the tooltip of the large charts, once SckyzO/cosmos#793 is released: its own pull request.
- #122 stays open for lot 3, the probes added by hand.
