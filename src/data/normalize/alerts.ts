// Alertmanager and Prometheus alerts.
import type { Alert } from '../model';
import type { AmAlertV2, PromAlertsResponse } from '../wire';

const SEVERITIES: readonly Alert['severity'][] = ['critical', 'warning', 'info'];

// The fields read from labels and annotations, the same in Alertmanager and Prometheus. A missing
// or unknown `severity` label reads as warning, so such an alert is never shown as info.
function alertFields(labels: Record<string, string>, annotations: Record<string, string>) {
  return {
    name: labels.alertname,
    severity: SEVERITIES.find((s) => s === labels.severity) ?? 'warning',
    host: labels.host ?? null,
    ...(labels.rack !== undefined && { rack: labels.rack }),
    summary: annotations.summary ?? '',
  };
}

// Alertmanager never holds a pending alert: `unprocessed` is a firing alert not through the
// pipeline yet. `suppressed` is a silence, an inhibition, or a mute time interval (read as a
// silence: both are set by people, an inhibition by a rule).
function amState({ state, silencedBy, inhibitedBy }: AmAlertV2['status']): Alert['state'] {
  if (state !== 'suppressed') return 'firing';
  if (silencedBy.length > 0) return 'silenced';
  if (inhibitedBy.length > 0) return 'inhibited';
  return 'silenced';
}

/** Alerts of `GET /api/v2/alerts`: firing, silenced or inhibited. */
export function fromAmAlerts(a: AmAlertV2[]): Alert[] {
  return a.map((alert) => ({
    fp: alert.fingerprint,
    ...alertFields(alert.labels, alert.annotations),
    since: Date.parse(alert.startsAt),
    state: amState(alert.status),
  }));
}

/**
 * The pending alerts of `GET /api/v1/alerts`; firing ones come from Alertmanager. A pending alert
 * has no Alertmanager fingerprint yet: its id is its sorted label set.
 */
export function fromPromAlerts(r: PromAlertsResponse): Alert[] {
  return r.data.alerts
    .filter((alert) => alert.state === 'pending')
    .map((alert) => ({
      fp: Object.keys(alert.labels)
        .sort()
        .map((label) => `${label}=${alert.labels[label]}`)
        .join(','),
      ...alertFields(alert.labels, alert.annotations),
      since: Date.parse(alert.activeAt),
      state: 'pending',
    }));
}
