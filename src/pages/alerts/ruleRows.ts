// The rows of the Rules tab: the alert rules of one name make one.
import type { Alert, AlertRule, RuleAlert } from '../../data/model';
import { badgeOf, lineOf, settingText } from '../../data/thresholds';
import { METRICS } from '../host/metrics';
import { byName, rankOf, SEVERITIES } from './groups';

/**
 * What Prometheus says of a rule's alerts. `count` is the hosts and the alerts that have none:
 * `hosts` is `[]` when no alert has a host, and is shorter than `count` when only some do.
 */
export type RuleNow =
  | { kind: 'error'; message: string }
  | { kind: 'firing' | 'pending' | 'silenced' | 'inhibited'; count: number; hosts: string[] }
  | { kind: 'ignored' | 'quiet' | 'unknown' };

export interface RuleRow {
  name: string;
  /** One for each rule, the least severe first: the warning is written before the critical. */
  conditions: {
    severity: AlertRule['severity'];
    /** "< 10", or null when the rule does not have the simple form. */
    text: string | null;
    forMs: number;
    keepFiringMs: number;
  }[];
  /** The left sides, or whole expressions, each once. */
  measures: string[];
  /** The title of the host's chart the rule can draw a line on, null when it draws none. */
  chart: string | null;
  now: RuleNow;
  /**
   * The worst severity that fires, null when none is known to. Apart from `now`: Prometheus keeps
   * the alerts of a rule it can no longer evaluate, and `now` then has the error.
   */
  firing: AlertRule['severity'] | null;
}

type Said = { alert: RuleAlert; badge: ReturnType<typeof badgeOf> };

// The first one that an alert is in is what the row says.
const STATES = [
  ['Firing', 'firing'],
  ['Pending', 'pending'],
  ['Silenced', 'silenced'],
  ['Inhibited', 'inhibited'],
] as const;

function nowOf(rules: AlertRule[], said: Said[], known: boolean): RuleNow {
  const [message] = rules.flatMap((r) => r.error ?? []);
  if (message !== undefined) return { kind: 'error', message };
  for (const [badge, kind] of STATES) {
    const on = said.filter((s) => s.badge === badge).map((s) => s.alert.host);
    if (on.length === 0) continue;
    // A host counts once: a rule can give it one alert per sensor.
    const hosts = [...new Set(on.filter((host) => host !== null))].sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true })
    );
    return { kind, count: hosts.length + on.filter((host) => host === null).length, hosts };
  }
  // Before "unknown": the rules say it with no alert at all.
  if (rules.every((r) => r.ignored)) return { kind: 'ignored' };
  if (!known) return { kind: 'unknown' };
  // The alerts left are ignored ones.
  if (said.length > 0) return { kind: 'ignored' };
  return { kind: rules.every((r) => r.evaluated) ? 'quiet' : 'unknown' };
}

/** The alerts of each host, so that thousands of one name are not gone through for each other. */
function byHost(alerts: Alert[]): Map<string, Alert[]> {
  const on = new Map<string, Alert[]>();
  for (const alert of alerts) {
    if (alert.host === null) continue;
    const same = on.get(alert.host);
    if (same === undefined) on.set(alert.host, [alert]);
    else same.push(alert);
  }
  return on;
}

/** What needs a look first. */
const NOW_ORDER: RuleNow['kind'][] = [
  'firing',
  'error',
  'pending',
  'silenced',
  'inhibited',
  'ignored',
  'unknown',
  'quiet',
];

/** The place of a row by its state now. In error, with an alert that fires, it is with the firing ones. */
export const nowRank = ({ now, firing }: RuleRow) =>
  NOW_ORDER.indexOf(firing === null ? now.kind : 'firing');

/** The same, with nothing to look at from "ignored" on: these rows go by name together. */
const groupRank = (row: RuleRow) => Math.min(nowRank(row), NOW_ORDER.indexOf('ignored'));

/** 0 for the worst severity that fires, and the last for a row that does not fire. */
const firingRank = ({ firing }: RuleRow) => (firing === null ? SEVERITIES.length : rankOf(firing));

/**
 * One row for each rule name: those that fire first, by the worst severity that fires, then those in
 * error, pending, silenced and inhibited, then the rest. By name inside each group.
 * `alerts` is Alertmanager's list, for "silenced" and "inhibited"; `known` says whether
 * `ruleAlerts` can be trusted to hold every alert (`ruleAlertsKnown`).
 */
export function ruleRows(
  rules: AlertRule[],
  ruleAlerts: RuleAlert[],
  alerts: Alert[],
  known: boolean
): RuleRow[] {
  const alertsOf = byName(alerts);
  const ruleAlertsOf = byName(ruleAlerts);
  return [...byName(rules)]
    .map(([name, named]): RuleRow => {
      const sorted = named.sort((a, b) => rankOf(b.severity) - rankOf(a.severity));
      const there = alertsOf.get(name) ?? [];
      const onHost = byHost(there);
      const said = (ruleAlertsOf.get(name) ?? []).map((alert) => ({
        alert,
        // One with no host is told apart by its labels, among all those of its name.
        badge: badgeOf(alert, alert.host === null ? there : (onHost.get(alert.host) ?? [])),
      }));
      const fires = new Set(said.filter((s) => s.badge === 'Firing').map((s) => s.alert.severity));
      const [metric] = sorted.flatMap((r) => lineOf(r)?.metric ?? []);
      return {
        name,
        conditions: sorted.map(({ severity, condition, forMs, keepFiringMs }) => ({
          severity,
          text: condition && `${condition.op} ${condition.value}`,
          forMs,
          keepFiringMs,
        })),
        measures: [...new Set(sorted.map((r) => r.condition?.measure ?? r.query))],
        chart: METRICS.find((m) => m.key === metric)?.title ?? null,
        now: nowOf(sorted, said, known),
        firing: SEVERITIES.find((severity) => fires.has(severity)) ?? null,
      };
    })
    .sort(
      (a, b) =>
        groupRank(a) - groupRank(b) || firingRank(a) - firingRank(b) || (a.name < b.name ? -1 : 1)
    );
}

/**
 * "5 min", "At once" or "No" for 0, or "5 min, critical 10 min" when the severities differ. The first
 * delay is that of each severity not named: one that is named has all of its delays written.
 */
export function delayText({ conditions }: RuleRow, delay: 'forMs' | 'keepFiringMs'): string {
  const none = delay === 'forMs' ? 'At once' : 'No';
  const textOf = (ms: number) => (ms === 0 ? none : settingText(ms));
  const [first, ...others] = conditions;
  const differs = (c: RuleRow['conditions'][number]) => c[delay] !== first[delay];
  const named = new Set(others.filter(differs).map((c) => c.severity));
  // The first delay is written already for its own severity.
  named.delete(first.severity);
  const different = others
    .filter((c) => differs(c) || named.has(c.severity))
    .map((c) => `${c.severity} ${textOf(c[delay]).toLowerCase()}`);
  return [textOf(first[delay]), ...new Set(different)].join(', ');
}

export type RuleChip = 'all' | 'firing' | AlertRule['severity'];

export const RULE_CHIPS: readonly RuleChip[] = ['all', 'firing', ...SEVERITIES];

/** The chip of `?rule=`: none, or an unknown one, is All. */
export const ruleChipOf = (param: string | null): RuleChip =>
  RULE_CHIPS.find((chip) => chip === param) ?? 'all';

/** The rows of a chip: a rule of both severities is under Critical and under Warning. */
export function filterRows(rows: RuleRow[], chip: RuleChip): RuleRow[] {
  if (chip === 'all') return rows;
  if (chip === 'firing') return rows.filter((row) => row.firing !== null);
  return rows.filter((row) => row.conditions.some((c) => c.severity === chip));
}
