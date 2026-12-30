// The alerts by what caused them: each one under the issue that its host is in on Operations.
import type { Alert } from '../../data/model';
import { byLargeOrder } from '../operations/rows';
import type { Row } from '../operations/stages';
import { byName, rankOf } from './groups';

export interface Cause {
  /** What the reader reads of it, and so safe in the page for them. One per cause. */
  title: string;
  /**
   * The issue, with the hosts of all those of that title; null for the alerts about no host, and
   * those of a host that is in no issue.
   */
  row: Row | null;
  /** The worst of its alerts. */
  severity: Alert['severity'];
  alerts: Alert[];
}

const NO_CAUSE = 'No cause known';

/**
 * The causes that have an alert, whole racks first in each stage, then the alerts that no issue
 * explains. Operations cuts an issue by the time its hosts fell: here those of one title are one
 * cause, or a large cluster would have hundreds. A return to production explains none: an alert
 * there is about something else.
 */
export function causesOf(
  alerts: Alert[],
  rows: readonly Row[],
  titleOf: (row: Row) => string
): Cause[] {
  const found = new Map<string, { row: Row; alerts: Alert[] }>();
  const causeOf = new Map<string, { alerts: Alert[] }>();
  for (const row of rows) {
    if (row.stage === 'back') continue;
    const title = titleOf(row);
    let cause = found.get(title);
    if (cause === undefined) found.set(title, (cause = { row, alerts: [] }));
    else cause.row = { ...cause.row, hosts: [...cause.row.hosts, ...row.hosts] };
    for (const host of row.hosts) if (!causeOf.has(host)) causeOf.set(host, cause);
  }
  const unknown: Alert[] = [];
  for (const alert of alerts) {
    const cause = alert.host === null ? undefined : causeOf.get(alert.host);
    (cause?.alerts ?? unknown).push(alert);
  }
  const known = [...found]
    .map(([title, cause]) => ({ title, ...cause }))
    .sort((a, b) => byLargeOrder(a.row, b.row));
  return [...known, { title: NO_CAUSE, row: null, alerts: unknown }]
    .filter((c) => c.alerts.length > 0)
    .map((c) => ({
      ...c,
      severity: c.alerts.reduce(
        (worst, a) => (rankOf(a.severity) < rankOf(worst) ? a.severity : worst),
        c.alerts[0]!.severity
      ),
    }));
}

/** The names of these alerts, the most first, then in the order of the alphabet. */
const byCount = (alerts: Alert[]) =>
  [...byName(alerts)]
    .map(([name, { length }]) => ({ name, count: length }))
    .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1));

/** "NodeDown (32), NodeBMCUnreachable". */
export const namesText = (alerts: Alert[]): string =>
  byCount(alerts)
    .map(({ name, count }) => (count > 1 ? `${name} (${count})` : name))
    .join(', ');

/** The name that most of these alerts have. */
export const mainName = (alerts: Alert[]): string => byCount(alerts)[0]!.name;
