import type { Alert } from '../../data/model';
import { fold } from '../../data/nodeset';

export type StateFilter = 'all' | Alert['state'];

export const SEVERITIES: readonly Alert['severity'][] = ['critical', 'warning', 'info'];

export interface AlertFilter {
  severities: ReadonlySet<Alert['severity']>;
  state: StateFilter;
  /** Matched, case-insensitively, in the alert name, the host and the summary. */
  query: string;
}

export function filterAlerts(alerts: Alert[], { severities, state, query }: AlertFilter): Alert[] {
  const q = query.trim().toLowerCase();
  return alerts.filter(
    (a) =>
      severities.has(a.severity) &&
      (state === 'all' || a.state === state) &&
      (q === '' || `${a.name} ${a.host ?? ''} ${a.summary}`.toLowerCase().includes(q))
  );
}

/** The alerts of one alertname. */
export interface AlertGroup {
  name: string;
  /** The worst severity of its alerts. */
  severity: Alert['severity'];
  alerts: Alert[];
  firing: number;
  /** The racks of its alerts, sorted. */
  racks: string[];
  /** The hosts of its alerts as a node set, '' when none has a host. */
  hosts: string;
}

const RANK = new Map(SEVERITIES.map((s, i) => [s, i]));

/** Alerts by alertname, the worst severity first, then the most firing, then by name. */
export function groupAlerts(alerts: Alert[]): AlertGroup[] {
  const byName = new Map<string, Alert[]>();
  for (const a of alerts) byName.set(a.name, [...(byName.get(a.name) ?? []), a]);
  const groups = [...byName].map(([name, list]): AlertGroup => {
    const severity = list.reduce<Alert['severity']>(
      (worst, a) => (RANK.get(a.severity)! < RANK.get(worst)! ? a.severity : worst),
      list[0]!.severity
    );
    return {
      name,
      severity,
      alerts: list,
      firing: list.filter((a) => a.state === 'firing').length,
      racks: [...new Set(list.flatMap((a) => (a.rack === undefined ? [] : [a.rack])))].sort(),
      hosts: fold(list.flatMap((a) => (a.host === null ? [] : [a.host]))),
    };
  });
  return groups.sort(
    (a, b) =>
      RANK.get(a.severity)! - RANK.get(b.severity)! ||
      b.firing - a.firing ||
      (a.name < b.name ? -1 : 1)
  );
}

/**
 * A key for an alert that survives pending turning to firing, which changes its `fp`: the sources
 * make one alert per alertname and host.
 */
export const alertKey = (a: Alert) => `${a.name}|${a.host ?? ''}`;
