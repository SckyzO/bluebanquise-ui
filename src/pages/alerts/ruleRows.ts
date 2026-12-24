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
  // The alerts left are ignored ones. Before "unknown": the rules say it with no alert at all.
  if (said.length > 0 || rules.every((r) => r.ignored)) return { kind: 'ignored' };
  return { kind: known && rules.every((r) => r.evaluated) ? 'quiet' : 'unknown' };
}

/**
 * One row for each rule name: those that fire first, by the worst severity that fires, then by name.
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
    .map(([name, named]) => {
      const sorted = named.sort((a, b) => rankOf(b.severity) - rankOf(a.severity));
      const said = (ruleAlertsOf.get(name) ?? []).map((alert) => ({
        alert,
        badge: badgeOf(alert, alertsOf.get(name) ?? []),
      }));
      const now = nowOf(sorted, said, known);
      const firing = now.kind === 'firing' ? said.filter((s) => s.badge === 'Firing') : [];
      const [metric] = sorted.flatMap((r) => lineOf(r)?.metric ?? []);
      const row: RuleRow = {
        name,
        conditions: sorted.map(({ severity, condition, forMs, keepFiringMs }) => ({
          severity,
          text: condition && `${condition.op} ${condition.value}`,
          forMs,
          keepFiringMs,
        })),
        measures: [...new Set(sorted.map((r) => r.condition?.measure ?? r.query))],
        chart: METRICS.find((m) => m.key === metric)?.title ?? null,
        now,
      };
      const rank = Math.min(SEVERITIES.length, ...firing.map((s) => rankOf(s.alert.severity)));
      return { row, rank };
    })
    .sort((a, b) => a.rank - b.rank || (a.row.name < b.row.name ? -1 : 1))
    .map(({ row }) => row);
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
  if (chip === 'firing') return rows.filter((row) => row.now.kind === 'firing');
  return rows.filter((row) => row.conditions.some((c) => c.severity === chip));
}
