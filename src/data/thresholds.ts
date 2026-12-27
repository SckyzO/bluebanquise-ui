// From an alert rule of Prometheus to a line on a host's chart, and to the text beside the chart.
import { durationText } from './age';
import { parseMatchers, type AlertMatcher } from './matchers';
import type { Alert, AlertRule, RuleAlert, Snapshot } from './model';
import { isStale } from './rules';

export type LineMetric = 'memory' | 'temperature';

export interface RuleLine {
  metric: LineMetric;
  severity: 'warning' | 'critical';
  /** In the chart's unit: 90 for "< 10 available", 92.5 for "< 7.5". Written with its own decimals. */
  at: number;
  /** `>=` or `<=` in the rule: the threshold itself counts as over. */
  inclusive: boolean;
  series: string;
  /** `[]` for a series with no braces, or empty ones. */
  matchers: AlertMatcher[];
  /** The left side as written: one coverage query for each. */
  selector: string;
  rule: AlertRule;
}

// The series the charts can draw a threshold of, and the side of it that alerts.
const SERIES = new Map<string, { metric: LineMetric; alertsWhen: '<' | '>' }>([
  ['instance:node_memory_used:percent', { metric: 'memory', alertsWhen: '>' }],
  // The chart draws the memory used: its threshold is 100 minus the rule's.
  ['instance:node_memory_available:percent', { metric: 'memory', alertsWhen: '<' }],
  ['node_hwmon_temp_celsius', { metric: 'temperature', alertsWhen: '>' }],
]);

// A series alone. `parseMatchers` refuses what is not matchers between the first and last brace.
const SELECTOR = /^([\w:]+)\s*(?:\{(.*)\})?$/s;

// Without the tail of a floating point subtraction: 100 - 92.3 is 7.700000000000003.
const usedFrom = (available: number) => Number((100 - available).toPrecision(12));

/** The line a rule draws on a chart, or null: BBUI draws only what it is sure to read. */
export function lineOf(rule: AlertRule): RuleLine | null {
  const { condition, severity } = rule;
  if (condition === null || severity === 'info') return null;
  const { measure, op, value } = condition;
  const [, series = '', braces = ''] = SELECTOR.exec(measure) ?? [];
  const drawn = SERIES.get(series);
  if (drawn === undefined) return null;
  const inclusive = op === `${drawn.alertsWhen}=`;
  if (!inclusive && op !== drawn.alertsWhen) return null;
  // `parseMatchers` gives null for no matcher too.
  const matchers = braces.trim() === '' ? [] : parseMatchers(braces);
  if (matchers === null) return null;
  return {
    metric: drawn.metric,
    severity,
    at: drawn.alertsWhen === '<' ? usedFrom(value) : value,
    inclusive,
    series,
    matchers,
    selector: measure,
    rule,
  };
}

export type Thresholds = {
  /** The lowest line of each severity, among those whose selector covers the host. */
  warning: RuleLine | null;
  critical: RuleLine | null;
  /** Every line that covers the host: an alert of any of them is said. */
  covering: RuleLine[];
};

/** The thresholds of a host's chart. `covered` holds the selectors that have a sample of the host. */
export function thresholdsOf(
  lines: RuleLine[],
  metric: LineMetric,
  covered: ReadonlySet<string>
): Thresholds {
  const covering = lines.filter((l) => l.metric === metric && covered.has(l.selector));
  // At the same number, the one that counts it as over is reached first.
  const lowest = (severity: RuleLine['severity']) =>
    covering
      .filter((l) => l.severity === severity)
      .sort((a, b) => a.at - b.at || Number(b.inclusive) - Number(a.inclusive))[0] ?? null;
  return { warning: lowest('warning'), critical: lowest('critical'), covering };
}

/**
 * Compares the whole unit shown, as the page writes it: under a rule with `>`, "90 %" is not over
 * "warning 90 %". Under an inclusive one, it is.
 */
export function levelOf(t: Thresholds, value: number | undefined): 'warning' | 'critical' | null {
  if (value === undefined) return null;
  const shown = Number(value.toFixed(0));
  const isOver = (line: RuleLine | null) =>
    line !== null && (line.inclusive ? shown >= line.at : shown > line.at);
  if (isOver(t.critical)) return 'critical';
  return isOver(t.warning) ? 'warning' : null;
}

export type RuleNote = {
  badge: 'Pending' | 'Firing' | 'Silenced' | 'Inhibited' | 'Ignored by BBUI' | null;
  /** The rule the text names, null when it names none. */
  rule: string | null;
  /** Follows the badge and the rule's name. */
  text: string;
};

type Badge = NonNullable<RuleNote['badge']>;

// What is said first, when a host has several alerts.
const BADGE_ORDER: Record<Badge, number> = {
  Firing: 0,
  Silenced: 1,
  Inhibited: 1,
  Pending: 2,
  'Ignored by BBUI': 3,
};
const SEVERITY_ORDER: Record<RuleLine['severity'], number> = { critical: 0, warning: 1 };

/**
 * The alerts of Alertmanager for one of Prometheus, of its severity. On a host, all those of its
 * name. With no host, the labels alone tell two apart: Alertmanager's has all of them, and the
 * external ones that Prometheus adds. A twin with more labels has them too, so the fewest win.
 * Two cases escape it. An alert that Alertmanager does not have yet is taken for a twin with more
 * labels. One with a label that `alert_relabel_configs` rewrites finds none: silenced, it still
 * reads as firing.
 */
export function pairedWith(alert: RuleAlert, alerts: Alert[]): Alert[] {
  // The pending ones of the list come from Prometheus.
  const there = alerts.filter((a) => a.state !== 'pending' && a.severity === alert.severity);
  if (alert.host !== null) {
    return there.filter((a) => a.name === alert.name && a.host === alert.host);
  }
  const labels = Object.entries(alert.labels);
  const size = (a: Alert) => Object.keys(a.labels).length;
  return there
    .filter((a) => labels.every(([name, value]) => a.labels[name] === value))
    .sort((a, b) => size(a) - size(b))
    .slice(0, 1);
}

/**
 * The state is Prometheus's. Alertmanager only says whether a firing alert is held back. `alerts`
 * never has one the site ignores.
 */
export function badgeOf(alert: RuleAlert, alerts: Alert[]): Badge {
  if (alert.ignored) return 'Ignored by BBUI';
  if (alert.state === 'pending') return 'Pending';
  const states = pairedWith(alert, alerts).map((a) => a.state);
  // A rule can give one alert per sensor: one that still notifies is enough.
  if (states.includes('firing')) return 'Firing';
  if (states.includes('silenced')) return 'Silenced';
  return states.includes('inhibited') ? 'Inhibited' : 'Firing';
}

type Said = { alert: RuleAlert; rule: AlertRule };

const heldUntil = ({ alert, rule }: Said) =>
  alert.keepFiringSince === null ? null : alert.keepFiringSince + rule.keepFiringMs;

/**
 * Which of two alerts in the same state is said: a rule can give one per sensor. One that is still
 * over before one that is held, then the oldest. Of the held ones, the last to end: until then the
 * rule still fires on the host.
 */
function bySensor(a: Said, b: Said): number {
  const [endA, endB] = [heldUntil(a), heldUntil(b)];
  if (endA !== null && endB !== null) return endB - endA;
  if (endA !== null) return 1;
  if (endB !== null) return -1;
  return a.alert.activeAt - b.alert.activeAt;
}

const MINUTE_MS = 60_000;

/**
 * When a delay that started at `since` ends: "in 2 min", rounded up, or "at the next evaluation"
 * once it is over. Never more than the delay: the browser's clock can be behind Prometheus's, and a
 * delay of 30 s has no whole minute.
 */
function dueText(since: number, delayMs: number, now: number): string {
  const left = Math.min(since + delayMs - now, delayMs);
  if (left <= 0) return 'at the next evaluation';
  return `in ${settingText(Math.min(Math.ceil(left / MINUTE_MS) * MINUTE_MS, delayMs))}`;
}

function alertText({ alert, rule }: Said, now: number): string {
  const { severity, state, activeAt, keepFiringSince } = alert;
  if (state === 'pending') return `, ${severity}, fires ${dueText(activeAt, rule.forMs, now)}`;
  if (keepFiringSince !== null) {
    const ends = dueText(keepFiringSince, rule.keepFiringMs, now);
    return `, ${severity}: back under the threshold, ends ${ends}`;
  }
  return `, ${severity}, for ${durationText(activeAt + rule.forMs, now)}`;
}

/** What the page writes beside a chart: `<badge> <rule><text>`. */
export function ruleNote({
  thresholds,
  ruleAlerts,
  alerts,
  alertsKnown,
  now,
}: {
  thresholds: Thresholds;
  /** Prometheus's alerts of this host. */
  ruleAlerts: RuleAlert[];
  /** Alertmanager's, for "Silenced" and "Inhibited". */
  alerts: Alert[];
  alertsKnown: boolean;
  now: number;
}): RuleNote {
  const line = thresholds.warning ?? thresholds.critical;
  if (line === null) {
    return { badge: null, rule: null, text: 'No alert threshold to draw for this host' };
  }

  // Paired by name and severity. When two rules that share both cover the host, their alerts cannot
  // be told apart: the text can then use the delays of the other one.
  const [first] = thresholds.covering
    .flatMap(({ rule, severity }) =>
      ruleAlerts
        .filter((a) => a.name === rule.name && a.severity === severity)
        .map((alert) => ({ alert, rule, severity, badge: badgeOf(alert, alerts) }))
    )
    .sort(
      (a, b) =>
        BADGE_ORDER[a.badge] - BADGE_ORDER[b.badge] ||
        SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
        bySensor(a, b)
    );
  if (first !== undefined) {
    return { badge: first.badge, rule: first.rule.name, text: alertText(first, now) };
  }

  const { name, forMs } = line.rule;
  const fires = forMs === 0 ? 'at once' : `after ${settingText(forMs)}`;
  // No alert proves nothing when BBUI cannot read them, or Prometheus did not evaluate a rule.
  const proven =
    alertsKnown && thresholds.covering.every(({ rule }) => rule.evaluated && rule.error === null);
  const unknown = proven ? '' : ', alert state unknown';
  return { badge: null, rule: name, text: ` fires ${fires} above${unknown}` };
}

/**
 * Whether Prometheus's alerts can be trusted: they answered, less than three periods ago. Not the
 * tile's `state`, which a failed read can change while the last answer is still fresh.
 */
export function ruleAlertsKnown({ now, sources }: Pick<Snapshot, 'now' | 'sources'>): boolean {
  const { asOf, refresh } = sources.prometheus;
  return asOf > 0 && refresh !== null && !isStale(asOf, refresh, now);
}

/**
 * A rule's own setting, exact: "15 s", "5 min", "1 h 30 min". Empty for 0, which each caller says in
 * its own words ("at once", "No").
 */
export function settingText(ms: number): string {
  const seconds = ms / 1000;
  const parts: [number, string][] = [
    [Math.floor(seconds / 3600), 'h'],
    [Math.floor((seconds % 3600) / 60), 'min'],
    [seconds % 60, 's'],
  ];
  return parts
    .filter(([count]) => count > 0)
    .map(([count, unit]) => `${count} ${unit}`)
    .join(' ');
}
