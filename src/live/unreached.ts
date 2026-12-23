// The alerts that fire in Prometheus and never reached Alertmanager, which then tells nobody.
import type { AlertRules } from '../data/hostOf';
import type { Alert, ReadFailure, Snapshot } from '../data/model';
import { fromPromFiring } from '../data/normalize';
import { holds, type Part } from '../data/normalize/parts';
import { alertKey } from '../data/transitions';
import type { PromAlertsResponse } from '../data/wire';
import { PROMETHEUS_PERIOD_MS } from './reads';

/** How long Alertmanager has to show an alert of Prometheus. */
const LATE_MS = 120_000;
/** Past that age an answer of Prometheus says nothing: an alert in it may have resolved since. */
const STALE_MS = 3 * PROMETHEUS_PERIOD_MS;

/**
 * Remembers since when each alert is missing from Alertmanager. The time starts over when the alert
 * gets there, and for all of them when Prometheus has not answered for three periods, or while
 * Alertmanager answers something else than its alerts: what reached it is then not known. One that
 * is down has them reach nobody, so the alerts still count.
 */
export function createUnreached(rules: AlertRules) {
  /** By the label set of the alert: its host can change when the inventory answers. */
  let since = new Map<string, number>();
  let lastAnswer = 0;

  return (
    prometheus: Part<PromAlertsResponse>,
    alertmanager: { alerts: Alert[]; failure: ReadFailure | null },
    known: ReadonlySet<string> | null,
    now: number
  ): Snapshot['unreached'] => {
    const { data, at } = prometheus;
    const { alerts, failure } = alertmanager;
    const unknown = holds(failure) && failure.kind !== 'down';
    if (data === null || now - at >= STALE_MS || unknown) {
      since.clear();
      return [];
    }
    if (at - lastAnswer >= STALE_MS) since.clear();
    lastAnswer = at;

    const reached = new Set(alerts.map(alertKey));
    const missing = fromPromFiring(data, rules, known).filter((a) => !reached.has(alertKey(a)));
    since = new Map(missing.map((a) => [a.fp, since.get(a.fp) ?? at]));

    const late = missing.filter((a) => now - since.get(a.fp)! >= LATE_MS);
    const once = new Map(late.map((a) => [alertKey(a), { name: a.name, host: a.host }]));
    return [...once.values()];
  };
}
