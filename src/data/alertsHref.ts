import type { Alert } from './model';

/**
 * Where a notification of these alerts leads: one alert opens its detail, several the list with
 * `filter`, the parameters of the Alerts page that say what they share.
 */
export function alertsHref(alerts: Alert[], filter: Record<string, string>): string {
  const params = new URLSearchParams(alerts.length === 1 ? { alert: alerts[0]!.fp } : filter);
  return params.size === 0 ? '/alerts' : `/alerts?${params.toString()}`;
}
