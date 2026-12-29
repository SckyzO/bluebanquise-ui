import type { Alert } from '../../data/model';

const SEVERITY_RANK: Record<Alert['severity'], number> = { critical: 0, warning: 1, info: 2 };

/** The firing alerts, the most severe first and, within a severity, the newest first. */
export const firingAlerts = (alerts: Alert[]): Alert[] =>
  alerts
    .filter((a) => a.state === 'firing')
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.since - a.since);
