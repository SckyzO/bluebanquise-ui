import type { Alert, Host } from '../../data/model';
import { fold } from '../../data/nodeset';
import { carriesLabel, type HostLabel } from './related';

export type StateFilter = 'all' | Alert['state'];

export const SEVERITIES: readonly Alert['severity'][] = ['critical', 'warning', 'info'];

/** The labels the URL can filter on, in the order the filter bar shows them. */
export const FILTER_LABELS: readonly HostLabel[] = ['rack', 'group', 'hw', 'partition'];

export interface AlertFilter {
  severities: ReadonlySet<Alert['severity']>;
  state: StateFilter;
  /**
   * Matched, case-insensitively, in the alert name, the host and the summary, and in the label
   * values of an alert with no host: they alone say what it is about.
   */
  query: string;
  /** Only the alerts of this rack, function group, hardware group or Slurm partition; absent is no filter. */
  rack?: string;
  group?: string;
  hw?: string;
  partition?: string;
}

const textOf = ({ name, host, summary, labels }: Alert) =>
  [name, ...(host === null ? Object.values(labels) : [host]), summary].join(' ').toLowerCase();

export function filterAlerts(
  alerts: Alert[],
  filter: AlertFilter,
  hosts: ReadonlyMap<string, Host>
): Alert[] {
  const { severities, state, query } = filter;
  const q = query.trim().toLowerCase();
  return alerts.filter(
    (a) =>
      severities.has(a.severity) &&
      (state === 'all' || a.state === state) &&
      FILTER_LABELS.every((l) => {
        const value = filter[l];
        return value === undefined || carriesLabel(a, l, value, hosts);
      }) &&
      (q === '' || textOf(a).includes(q))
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

/** 0 for the worst. */
export const rankOf = (severity: Alert['severity']) => SEVERITIES.indexOf(severity);

/** The items of each name, in the order the names first appear. */
export function byName<T extends { name: string }>(list: T[]): Map<string, T[]> {
  const named = new Map<string, T[]>();
  for (const one of list) {
    const same = named.get(one.name);
    if (same === undefined) named.set(one.name, [one]);
    else same.push(one);
  }
  return named;
}

/** Alerts by alertname, the worst severity first, then the most firing, then by name. */
export function groupAlerts(alerts: Alert[]): AlertGroup[] {
  const groups = [...byName(alerts)].map(([name, list]): AlertGroup => {
    const severity = list.reduce<Alert['severity']>(
      (worst, a) => (rankOf(a.severity) < rankOf(worst) ? a.severity : worst),
      list[0]!.severity
    );
    return {
      name,
      severity,
      alerts: list,
      firing: list.filter((a) => a.state === 'firing').length,
      racks: [...new Set(list.flatMap((a) => (a.rack === undefined ? [] : [a.rack])))].sort(
        (a, b) => a.localeCompare(b, undefined, { numeric: true })
      ),
      hosts: fold(list.flatMap((a) => (a.host === null ? [] : [a.host]))),
    };
  });
  return groups.sort(
    (a, b) =>
      rankOf(a.severity) - rankOf(b.severity) || b.firing - a.firing || (a.name < b.name ? -1 : 1)
  );
}
