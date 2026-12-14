import type { Alert, Host, Snapshot } from '../../data/model';
import type { PackState } from '../../data/wire';

export const countStates = (hosts: Host[]): Record<PackState, number> => {
  const counts: Record<PackState, number> = { ok: 0, error: 0, maintenance: 0, unknown: 0 };
  for (const h of hosts) counts[h.fed]++;
  return counts;
};

const SEVERITY_RANK: Record<Alert['severity'], number> = { critical: 0, warning: 1, info: 2 };

/** The firing alerts, the most severe first and, within a severity, the newest first. */
export const firingAlerts = (alerts: Alert[]): Alert[] =>
  alerts
    .filter((a) => a.state === 'firing')
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.since - a.since);

export const countAlerts = (alerts: Alert[], state: Alert['state']): number =>
  alerts.filter((a) => a.state === state).length;

/** The last `n` values of a series, as the sparklines and the chart read them. */
export const tail = (series: Snapshot['metrics']['cpuAllocRatio'], n: number): number[] =>
  series.points.slice(-n).map((p) => p.v);
