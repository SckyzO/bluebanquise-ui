---
icon: lucide/bell-ring
---

# Alert rules and thresholds

BBUI has no threshold of its own for a host's memory and temperature. It draws those of the alert rules that your Prometheus runs. To move a line, change the rule in Prometheus.

This rule draws an amber line at 90 % on the Memory used chart of every host it covers:

```yaml
groups:
  - name: memory
    rules:
      - alert: HostOutOfMemory
        expr: instance:node_memory_available:percent < 10
        for: 5m
        labels:
          severity: warning
```

This one means the same, and draws no line, because it works out the percentage itself:

```yaml
expr: node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes * 100 < 10
```

The two `instance:node_memory_...` series come from recording rules that [your Prometheus must have](../install/requirements.md). Without them, the first rule never fires, and without `instance:node_memory_used:percent` the chart is empty.

## Which rule draws a line

A rule draws a line when it has one of these series alone on the left, with or without label matchers, and a plain number on the right:

| Series                                   | Chart       | Comparison  | Line at              |
| ---------------------------------------- | ----------- | ----------- | -------------------- |
| `instance:node_memory_used:percent`      | Memory used | `>` or `>=` | the number           |
| `instance:node_memory_available:percent` | Memory used | `<` or `<=` | 100 minus the number |
| `node_hwmon_temp_celsius`                | Temperature | `>` or `>=` | the number           |

- `severity: critical` gives a red line, and `warning` an amber one. No `severity`, or an unknown one, counts as a warning. `info` draws nothing.
- Two conditions joined with `and`, `or` or `unless` draw nothing.
- A rule covers a host when its matchers keep one of the host's series, found by [the labels that name a host](names.md#hosts). When two rules of the same severity cover it, the line is the lowest.

The lines are on the charts of the host's Metrics tab, and of the Metrics card of its Overview. BBUI reads the rules every minute while one of these charts is open.

The Temperature chart draws the hottest sensor of the host. If a rule leaves that sensor out, the value can turn amber or red with no alert.

The GPU temperature chart is apart: its line is the threshold of the host's `gpu_nvidia` probe, when BBUI can read the probe's settings.

## The text beside the chart

In the Metrics section, a text names the rule and says where its alert stands on this host, for example "Pending HostOutOfMemory, warning, fires in 2 min". It can also say:

- "No alert threshold to draw for this host": no rule that BBUI can draw covers it.
- "Thresholds unknown: Prometheus did not give its rules": BBUI has no rules, or does not know which ones cover the host.
- "alert state unknown", after the rule: BBUI has no recent answer about the alerts, or Prometheus has not evaluated one of the rules, or cannot. The lines stay.

An alert that [`alerts.ignore`](names.md#alerts) leaves out keeps its text here, with the badge "Ignored by BBUI".

## The Rules tab

The Rules tab of the Alerts page lists every alert rule that Prometheus runs, those that draw no line too. It is read only. Rules of the same name share a row.

- **Now**: how many hosts the rule fires on, and which ones. When it fires on none, the count is of the pending alerts, then the silenced, then the inhibited. An alert about no host counts as one. A click opens those alerts.
- **Fires after** and **Then held**: the `for` and the `keep_firing_for` of the rule.
- **Thresholds** and **Measure**: the two sides of the comparison. An expression that is not one thing compared to a number is whole under Measure.

Under Now, a word can take the place of the count:

- "Quiet": Prometheus evaluated the rule, and it has no alert.
- "Unknown": BBUI has no recent answer about the alerts, or Prometheus has not evaluated the rule yet.
- "Ignored by BBUI": `alerts.ignore` leaves its alerts out.
- "Error": Prometheus cannot evaluate the rule. Hover over the word for the reason.

"Firing now", above the table, has no count while BBUI cannot be sure of it. If Prometheus stops answering, the last rules stay, with their age.
