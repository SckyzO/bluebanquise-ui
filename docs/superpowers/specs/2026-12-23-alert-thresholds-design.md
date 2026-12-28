# Alert thresholds: read from the Prometheus rules

Part 2 of #122, lot 2 of 3. The host page draws the thresholds of the alert rules Prometheus runs, instead of two numbers written in BBUI's code, and the Alerts page gets a Rules tab that lists every rule. Read only. Lot 1 (where a host's probes come from) is merged; lot 3 (probes added by hand) gets its own spec.

The mockup is `mockup/alert-thresholds.html`, drawn at 2560 × 1440. Its bar switches between screens. On 2026-12-23 I approved: **Rules A** (one row per alert), the **host charts** as drawn, and **two lines** on the Overview's small tiles, with both values on hover. "Rules B" and "Tiles, one line" are the variants I did not keep.

"(my call)" marks what was settled while writing, to check while reading.

## Why

- **The lines on the charts are not the site's.** BBUI warns above 85 % of memory and 80 °C. The production rules alert under 10 % of memory available and above 75 °C. A value can turn amber with no alert, or an alert can fire with nothing amber.
- **Some lines make no sense on an HPC node.** A compute node that uses its memory and its CPUs is doing its job. Whether it should alert is the site's decision, and the site has already written it in its rules.
- **Nothing in BBUI says what is watched.** To learn the threshold behind an alert, how long it must hold, or why it still fires, you open Prometheus and read PromQL.

## Goals

1. On a host's Memory and Temperature charts and tiles: the warning and critical thresholds of the rules that cover this host.
2. Beside the chart: which rule, whether it is pending, firing or held, and since when.
3. On Alerts: a Rules tab with every alert rule, its thresholds, its two delays and the hosts it fires on.
4. The same reading on the demo and on a real Prometheus.

## Non-goals

- Changing a rule or a threshold (#138).
- A line on Load or on Power. The production rules watch the 15-minute load per core and the BMC's power state. Neither is what these charts draw.
- The GPU temperature line: it stays the argument of the host's `ssh_check_gpu_nvidia` probe, which is what fails the host.
- Recording rules, and the thresholds of Operations.
- Thresholds in the tooltip of the large charts, Metrics and GPUs. I want them wherever a threshold is drawn, but Cosmos's tooltip could not list reference lines then (SckyzO/cosmos#793), and those charts already write the values in their legend. Done in a step of their own, on 2026-12-28 (#387).

**Left open, not part of this lot:** whether Settings should have a say in which thresholds show.

## Anti-goals

- **A second PromQL engine.** BBUI recognises one simple form of rule and asks Prometheus for the rest.
- **A line that no rule stands behind**, or a default number when the rules cannot be read.
- **"No rule" when BBUI does not know.** A failed read says so.

## Approaches

**Where the thresholds come from:**

- **The rules Prometheus runs, `GET /api/v1/rules` (picked).** The numbers are the ones that alert, with the delays, and a change in the rules shows without touching BBUI.
- **Numbers in BBUI's configuration.** Simple, but a second copy that drifts from the rules, which is today's fault moved to another file.
- **The rule files.** They need access to the server's disk, and they are not proof of what Prometheus loaded.

**How a rule finds its chart:**

- **BBUI recognises the measure in the expression (picked).** Nothing to configure. A rule written another way has no line, and still shows in the Rules tab.
- **A label or an annotation on the rule**, such as `bbui_chart: memory`. Exact, but every site would have to edit its rules.
- **A table in BBUI's configuration.** Same drift as above.

**Whether a rule covers a host:**

- **Ask Prometheus for the rule's own selector, on that host (picked).** Right for any matcher and any label.
- **Compare the matchers with the labels BBUI knows.** BBUI does not know a target's labels (`job`, `chip`), so it would guess.

**The Rules tab:** **one row per alert name, both severities on it (picked)**, or one row per Prometheus rule, longer and with repeated names.

## What exists today

- `src/pages/host/metrics.ts` holds `warnAbove: 85` for memory and `80` for temperature. `Metrics.tsx` and `MetricTiles.tsx` draw them. `GpuChartCard.tsx` passes its probe threshold through the same helpers (`axisFloor`, `warnBand`).
- The demo raises its alerts from faults (`src/sim/alerts.ts`), with no rule behind them. Its memory alert is `NodeMemoryPressure` on `c288`, a compute node.
- The relay refuses `api/v1/rules` with a 404 (`server/relay/paths.ts`, asserted in `lab/tests/relay.test.ts`).
- The production rules copied in `lab/config/rules/prod/` are 77 alert rules under 60 names. The ones these charts can use:

| Chart | Rule | Condition | `for` |
|---|---|---|---|
| Memory used | `HostOutOfMemory` | `instance:node_memory_available:percent < 10` warning, `< 5` critical | 5 min |
| Temperature | `HostPhysicalComponentTooHot` | `node_hwmon_temp_celsius{chip!~"…"} > 75` warning, `> 85` critical | 15 min |

- Prometheus gives each alert rule its `name`, `query`, `duration` and `keepFiringFor` in seconds, `labels`, `annotations`, `health` and `lastError`. Its documentation says this route does not have the stability guarantees of the rest of API v1, as for `api/v1/alerts`, which BBUI already reads.

## Design

### 1. Reading the rules

`GET /api/v1/rules?type=alert&exclude_alerts=true`, through the relay.

- **Level: viewer** (my call), as for `api/v1/alerts`, whose alerts already carry most of the same facts. The rules' expressions and names become readable by a viewer. This pull request adds the path to `server/relay/paths.ts` and turns the 404 test into one that checks the answer.
- **When** (my call): every 60 s, and only while a host page or the Rules tab is open. The last answer is kept for the next page. A hidden tab stops the read, as for the other Prometheus reads.
- **Not in the snapshot** (my call). The rules are a read of their own, `DataSource.rules`, so the other pages do not pay for them.
- **An older Prometheus** that does not know `exclude_alerts` ignores it and sends the alerts too. BBUI does not read them: what fires comes from the alerts it already has.
- **`keepFiringFor` missing** reads as 0.

The wire type goes in `src/data/wire.ts`, `fromRules` in `src/data/normalize/`, and the model is:

```ts
export interface AlertRule {
  name: string;
  severity: 'critical' | 'warning' | 'info'; // read as an alert's: missing or unknown is warning
  query: string;
  forMs: number;
  keepFiringMs: number;
  /** null for a rule Prometheus evaluates, else its error. */
  error: string | null;
  /** The query split in two when it has the simple form of section 2, else null. */
  condition: { measure: string; op: '<' | '<=' | '>' | '>=' | '==' | '!='; value: number } | null;
}
```

### 2. From a rule to a line

**The simple form** is `<left side> <comparison> <number>`, with a single comparison at the top level and no `and`, `or`, `unless` or `bool` there. The Rules tab splits such a rule into a measure and a threshold. Any other rule shows its whole expression and no threshold.

**A line** needs more: the left side is one known series, with or without matchers, and nothing around it.

| Series | Chart | Reading |
|---|---|---|
| `instance:node_memory_used:percent` | Memory used | as is, `>` or `>=` |
| `instance:node_memory_available:percent` | Memory used | 100 minus the number, `<` or `<=` |
| `node_hwmon_temp_celsius` | Temperature | as is, `>` or `>=` |

- A comparison the other way round (a memory use that alerts when low) draws nothing.
- `== `, `!=` and an `info` rule draw nothing.
- The matchers are read by `parseMatchers`, which comes with PR 2a of #131. A selector it cannot read draws nothing.

**Coverage.** For each rule that could draw a line, BBUI asks Prometheus whether the rule's selector has a sample for this host over the chart's range. For the host `login.a` over 30 minutes:

```
count(
  present_over_time(instance:node_memory_available:percent{job!~"fn_(compute|gpu)_node_exporter",host="login.a"}[1800s])
  or present_over_time(instance:node_memory_available:percent{job!~"fn_(compute|gpu)_node_exporter",host="",node="login.a"}[1800s])
  or present_over_time(instance:node_memory_available:percent{job!~"fn_(compute|gpu)_node_exporter",host="",node="",instance=~"login\\.a(-bmc)?(:[0-9]+)?"}[1800s])
)
```

- The three branches are those of the host's other queries (`src/data/promql.ts`, PR 2b of #131), with the site's own label settings. Each one leaves out the series that a label before it names.
- Over the range, not at this instant: a host that has just gone down keeps the lines its curve was drawn with.
- Rules with the same selector share one query. It runs when the host, the range or the rules change, not at every refresh.
- When two rules of one severity cover the host, the line is the one reached first. The text beside the chart still speaks of any of them that fires.
- A failed query is asked again at the next read of the rules. A host that had no sample and comes back is asked again too.
- While a selector has no sample for this host, it is asked again at each read of the rules, alone: a node that comes back can have its first memory point before Prometheus has recorded the series of the rule. A selector that covers the host is not asked again until the host, the range or the rules change, and a failure takes no line away.

**Known limit** (my call): the Temperature chart draws the hottest sensor. A rule may leave a sensor out, as the production one does with two chips. If that sensor is the hottest, the value can turn amber with no alert. The rule beside the chart then shows no state.

### 3. The host's charts

On Memory used and Temperature, as in the mockup:

- **Two dashed lines**, amber at the warning, red at the critical, with their zones. The legend beside the title says "warning 90 %" and "critical 95 %". With one severity, one line.
- **The value** turns amber above the warning, red above the critical. It compares the whole unit shown, as today, so that "90 %" is never amber under "warning 90 %". A screen reader hears "above the warning threshold" or "above the critical threshold" (`AboveThreshold.tsx`).
- **The axis** reaches the highest line.
- **At the right of the min, average and max**, one short text, whose rule name links to its row in the Rules tab:

| Case | Text |
|---|---|
| Covered, nothing wrong | `HostPhysicalComponentTooHot` fires after 15 min above |
| Pending | **Pending** `HostOutOfMemory`, warning, fires in 2 min |
| Firing | **Firing** `HostOutOfMemory`, warning, for 3 min |
| Held by `keep_firing_for` | **Firing** `HostOutOfMemory`, warning: back under the threshold, ends in 8 min |
| Silenced or inhibited | The same as firing, with the alert's own state as the badge |
| No line to draw on this host | No alert threshold to draw for this host |
| The rules never answered | Thresholds unknown: Prometheus did not give its rules |
| The rules answered, the alerts did not | `HostOutOfMemory` fires after 5 min above, alert state unknown |
| Nothing wrong, but Prometheus cannot evaluate one of the rules of the chart (my call) | `HostOutOfMemory` fires after 5 min above, alert state unknown |

- **The state is Prometheus's own**, from `GET /api/v1/alerts`, which gives the pending and the firing alerts with the time each became active. BBUI already reads this route, and keeps only the pending ones today. Alertmanager says whether the alert is silenced or inhibited. Reading "firing" from Alertmanager alone would leave a hole: for some seconds, or for good when Prometheus cannot reach it, an alert is no longer pending and not there yet, and the text would say that all is well.
- BBUI never decides by itself that an alert should fire. With several, the worst severity that fires is shown, then the worst that is silenced or inhibited, then the worst pending. When a rule gives one alert per sensor, one still above the threshold comes before a held one, then the oldest counts. When all are held, the last one to end counts: until then, the rule still fires on the host. I decided this on 2026-12-24.
- **"For 3 min"** counts from the end of the rule's `for`.
- **"Fires in"** is the pending alert's start plus `for`. Past that time, the text says "fires at the next evaluation" (my call).
- **"Held"** is when Prometheus gives the alert a `keepFiringSince`, the time its condition ended. "Ends in" is that time plus `keep_firing_for`. Past it, the text says "ends at the next evaluation" (my call).
- **Without `for`**, "fires at once above" replaces "fires after …".
- **"Alert state unknown"** (my call) shows when Prometheus's alerts never answered, or their last answer is stale by the rule of #131 (three periods). A silent Alertmanager does not hide a state, only whether it is silenced. An alert already read as firing or pending keeps its text; only "nothing wrong" is not said without proof. The lines stay, here and for a rule that Prometheus cannot evaluate.
- **While the card says "No sample"**, there is no text.
- **On pause** (my call), the text freezes with the chart and the value. An alert that starts after the pause would otherwise sit beside an older value, and read as held.
- **With no answer yet**, the text is empty rather than wrong.
- **An answer that has gone old** keeps its lines. The banner of a silent Prometheus already says so.

Load and Power lose nothing and gain nothing: no line, no text.

### 4. The Overview's tiles

The Memory and Temperature tiles draw both lines and write "warning 90 %, critical 95 %". The tile turns amber, then red, like the value.

- **On hover**, the small curve's tooltip gives the value, then a row for each threshold, `Warning` and `Critical`, as on the large charts (since 2026-12-28; it was one line of text before). A threshold keeps its own decimals.
- The scale of a tile holds its highest line, as `tileScale` does today for temperature.
- No rule covers the host, or the rules are unknown: the curve alone, no colour, no text.

### 5. The Rules tab

*Since #176, `2026-12-27-tables-design.md` (sections 2, 3, 4 and 6) sets the order of the columns, the Nodes column from 1600 px, the dash of Then held, what sorts and what a rule says on a phone.*

`/alerts?tab=rules`, for every role. The Alerts page keeps its content under a first tab, "Alerts", which has no parameter, as on Hosts.

**One row per alert name.** Rules of the same name join their thresholds:

| Column | Content |
|---|---|
| Rule | The name. Under it, "On the host's Memory used chart" when it can draw a line there |
| Thresholds | A badge per severity and its condition: "Warning < 10", "Critical < 5". The badge alone when the rule is not in the simple form |
| Measure | The left side, or the whole expression. One line per expression when the severities differ in more than the number |
| Fires after | `for`, "At once" for 0. "5 min, critical 10 min" when the severities differ |
| Then held | `keep_firing_for`, "No" for 0. Same rule when they differ |
| Now | "4 firing" and the folded node list, "whole cluster" without a host, "1 pending", "1 silenced", or "Quiet" |

- **Order** (my call): firing first, the worst severity first, then in error, pending, silenced and inhibited, then the rest. By name inside each group. Rule and Now sort.
- **Chips:** All, Firing now, Critical, Warning, Info, each with its count of rows. **Search** on the name and the expression, kept in the address (`q`), as the link from a chart uses it.
- **Now** links to the Alerts tab filtered on that name.
- **Without fresh alerts from Prometheus**, by the same rule as on a chart, a row with no known alert reads "Unknown", not "Quiet", and the "Firing now" chip has no count (my call).
- **An alert the site ignores** (`alerts.ignore`, PR 2b of #131) reads "Ignored by BBUI" (my call). Its dead man's switch always fires, so "Quiet" would be false.
- **A rule Prometheus cannot evaluate** shows "Error" in Now, with Prometheus's message (my call): a broken rule that reads "Quiet" would be a false all-clear.
- **Above the table:** "Read from Prometheus 20 seconds ago" and a note that explains the two delays.
- **Never answered:** an error state with a retry. **No rule at all:** "Prometheus runs no alert rule." The two must not look alike.

### 6. The demo

The simulator serves the same `/api/v1/rules` answer, and it goes through `fromRules` like the real one.

- **A short list of rules in `src/sim/rules.ts`:** one for each alert the demo and its scenarios raise, plus `HostPhysicalComponentTooHot`, `HostOomKillsDetected`, `HostSwapUsageHigh` and `HostInstanceFlapping`. The mockup shows the 14 names.
- **No PromQL engine.** The demo still raises its alerts from faults. The memory alert takes its number and its `for` from the rule, and a test checks that no alert is raised without a rule of its name and severity.
- **Coverage** applies the rule's matchers to the labels the simulated target would have, with `matches` from `src/data/matchers.ts`.
- **`NodeHighLoad` has `keep_firing_for: 10m`**, the demo's example of a hold.

**The memory alert moves from `c288` to `mg1`.**

- `HostOutOfMemory` in the demo covers management, login, storage and service nodes, 40 hosts, not compute nor GPU nodes: `{job!~"fn_(compute|gpu)_node_exporter"}`. Those labels exist on every BlueBanquise site.
- `mg1` uses 93 % of its memory: above the warning, under the critical. One warning, as today, so the demo keeps its 11 alerts in 8 groups.
- The alert is pending when the demo opens and fires about 95 s later, as today. With the real `for` of 5 min, the memory ran out 205 s before opening.
- `c288` goes back to a normal compute node.
- `NodeMemoryPressure` disappears.

**A hot GPU no longer heats its host.** On a real node, the node, the CPUs and the GPUs each have their own sensors. Today the simulator adds the heat of the GPU scenario, and 22 °C for a failed GPU, to the host's own temperature. On `g042` that gives about 85 °C, over both lines of `HostPhysicalComponentTooHot`, with no such alert. The host's temperature now follows its load alone, and GPU 2 still climbs to 92 °C on the GPU charts.

### 7. The lab

- The copied production rules do not change. There, `HostOutOfMemory` covers every host, so a compute node has lines. That is what this site's rules say.
- The lab's site follows the simulator: `HostOutOfMemory` fires on `mg1`, warning only, instead of `c288` on both severities.

### 8. Delivery

Two pull requests after this spec and its plan, both "Part of #122", one after the other, and both after **PR 2b of #131 (#261)** (my call).

| | Contents |
|---|---|
| A | The relay's path, the wire, `fromRules`, the live read and the coverage query, the simulator's rules, the memory alert on `mg1`, the host's charts and tiles |
| B | The Rules tab, and the links to it from the charts |

I first meant to start A after PR 2a. PR 2b edits the same three files of the host page (`Metrics.tsx`, `MetricTiles.tsx`, `GpuChartCard.tsx`) and creates `src/data/promql.ts`, which the coverage query needs. Before it, A would be for the demo only, and 2b would have to redo part of it. In A, the rule's name beside a chart is plain text; B makes it a link.

## When something fails

| What | What shows |
|---|---|
| The rules never answered | No line, no colour, "Thresholds unknown: …"; an error state in the Rules tab |
| They answered, then stopped | The last rules, with their age in the Rules tab |
| Prometheus's alerts did not answer | The lines stay; "alert state unknown" on the charts, "Unknown" in the Rules tab |
| The coverage query failed | As when the rules never answered, for that chart alone |
| A rule in a form BBUI does not read | No line; the whole expression in the Rules tab |
| The host has no sample in the range | The chart's own empty state, no text about rules |

## Unverified

- That `present_over_time` on a recording rule's series costs little on a large Prometheus: one host at a time, but up to 7 days. The lab cannot say: its Prometheus starts empty.
- The recording rule `instance:node_memory_available:percent` exists on sites that use the role's memory rules. Another site may have written the ratio in full in its alert: no line there.

## Tests

- **Unit, `fromRules` and the simple form:** the production files, read from `lab/config/rules/prod/`. `HostOutOfMemory` gives 90 and 95 on Memory, `HostPhysicalComponentTooHot` 75 and 85 on Temperature, and no other rule draws a line. Then a brace or an operator inside a quoted matcher, `and`, `bool`, `1e2`, a reversed comparison, a missing `keepFiringFor`.
- **Unit, coverage:** the query's whole text, with matchers that need escaping; one query for two severities.
- **Unit, the host page:** each row of section 3's table; 90.4 % shows "90 %" without amber; the hold, from `keepFiringSince`; two severities at once; the alerts silent while the rules answer; an alert that Prometheus fires and Alertmanager does not have yet; an alert that starts during a pause; a compute node of the demo has no line on Memory and two on Temperature.
- **Unit, tiles:** both lines, the tooltip's rows, no text without a rule.
- **Unit, Rules tab:** one row for two severities, different `for`, a complex expression, an error, an ignored alert, silent alerts, no rule against no answer, the filters in the address, a viewer.
- **Simulator:** `g042` stays under the warning line through the GPU scenario; every alert it raises has a rule, along every scenario; the memory alert on `mg1` alone, pending then firing; the demo's counts.
- **End to end:** the host page of `mg1` from pending to firing, the Rules tab, and the axe scan on both.
- **Lab:** the relay's path for a viewer and its 404 neighbours; the memory rule on `mg1`; on the real Prometheus, the coverage query on a host that is covered and with a matcher that leaves it out.

## Files

- **A:** `server/relay/paths.ts`; `src/data/{wire,model,source,promql}.ts`, `src/live/`, `src/data/normalize/rules.ts` (new), `src/data/thresholds.ts` (new); `src/sim/rules.ts` (new), `src/sim/{baseline,metrics,index}.ts`, `src/sim/serialize/`; `src/pages/host/{metrics.ts,Metrics.tsx,MetricTiles.tsx,AboveThreshold.tsx,GpuChartCard.tsx}`; `docs/monitoring-requirements.md`, `README.md`, `lab/reference/README.md`, `lab/config/rules/prod/SOURCE.md`; the lab tests `rules`, `relay` and `slow/memory`.
- **B:** `src/pages/Alerts.tsx`, `src/pages/alerts/RulesTab.tsx` (new), `README.md`.
- Tests and fixtures that name `c288` for its memory change with A. Those that use it as any host keep it.

## Left to the builder

- How the rules read is shared between the pages, within section 1.
- The names of the helpers, and whether `warnBand` takes a list or is called twice.
- The widths of the table's columns.
