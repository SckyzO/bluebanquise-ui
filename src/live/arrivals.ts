// The alerts of Prometheus until Alertmanager has them: the pending ones, those on their way, and
// those that never reached it, which then tells nobody.
import type { AlertRules } from '../data/hostOf';
import type { Alert, Snapshot } from '../data/model';
import { fromAmAlerts, fromPromAlerts, fromPromFiring } from '../data/normalize';
import type { Known } from '../data/normalize/alerts';
import { holds, type Part } from '../data/normalize/parts';
import { alertKey } from '../data/transitions';
import type { AmAlertV2, PromAlertsResponse } from '../data/wire';
import { PROMETHEUS_PERIOD_MS } from './reads';

/** How long Alertmanager has to show an alert of Prometheus. */
const LATE_MS = 120_000;
/** Past that age an answer of Prometheus says nothing: an alert in it may have resolved since. */
const STALE_MS = 3 * PROMETHEUS_PERIOD_MS;

type Labels = Alert['labels'];
const pairsOf = (labels: Labels) => Object.entries(labels).map(([name, v]) => `${name}=${v}`);

/**
 * Finds the alert of Prometheus that Alertmanager has under these labels: it has every label of it,
 * and the external ones that Prometheus adds. The most labels win, so a twin that has a part of
 * them is not taken for it. Each alert is filed under its rarest label, so a look among a thousand
 * of one name meets one or two.
 */
function finderIn(alerts: Alert[]): (labels: Labels) => Alert | null {
  const uses = new Map<string, number>();
  for (const { labels } of alerts) {
    for (const pair of pairsOf(labels)) uses.set(pair, (uses.get(pair) ?? 0) + 1);
  }
  const byRarest = new Map<string, Alert[]>();
  for (const alert of alerts) {
    const [rarest = ''] = pairsOf(alert.labels).sort((a, b) => uses.get(a)! - uses.get(b)!);
    const filed = byRarest.get(rarest);
    if (filed === undefined) byRarest.set(rarest, [alert]);
    else filed.push(alert);
  }
  return (labels) => {
    let best: Alert | null = null;
    let most = 0;
    for (const alert of pairsOf(labels).flatMap((pair) => byRarest.get(pair) ?? [])) {
      const own = Object.entries(alert.labels);
      if (own.length <= most || own.some(([name, value]) => labels[name] !== value)) continue;
      best = alert;
      most = own.length;
    }
    return best;
  };
}

/**
 * The `fp` of the alerts of Prometheus that Alertmanager holds, whatever their state there.
 * `matched` has the `fp` of the alerts of Alertmanager found by their labels so far, and takes the
 * new ones.
 */
function heldOf(
  pending: Alert[],
  firing: Alert[],
  reached: Alert[],
  matched: Set<string>
): string[] {
  const find = finderIn([...pending, ...firing]);
  const held: string[] = [];
  // A site can change a label on the way: what is found by no label is by its name and host. Not a
  // pending alert: an old answer of Alertmanager would hide it behind its twin. Nor for one found by
  // its labels before: nothing changes them, so it has resolved, and its twin is another alert.
  const others = new Set<string>();
  for (const alert of reached) {
    const found = find(alert.labels);
    if (found !== null) {
      held.push(found.fp);
      matched.add(alert.fp);
    } else if (!matched.has(alert.fp)) others.add(alertKey(alert));
  }
  return [...held, ...firing.filter((a) => others.has(alertKey(a))).map((a) => a.fp)];
}

/**
 * Follows each alert of Prometheus until Alertmanager holds it, from one snapshot to the next. The
 * two are read apart: an alert that fires would else be missing until the second answers, or be
 * there twice.
 *
 * `pending` is the answer of Prometheus with what the list shows of it. An alert seen pending stays
 * there as such when it fires, until Alertmanager has it: Prometheus knows no silence, and shown as
 * firing a silenced alert would be notified. It leaves after two minutes. One that fired before
 * anyone looked is not shown.
 *
 * `unreached` has those that Alertmanager still lacks after two minutes. The time starts over when
 * the alert gets there, and for all of them when Prometheus has not answered for three periods, or
 * while Alertmanager answers something else than its alerts: what reached it is then not known. One
 * that is down has them reach nobody, so the alerts still count.
 */
export function createArrivals(rules: AlertRules) {
  // All by the label set of the alert: its host can change when the inventory answers.
  /** Since when each firing alert is missing from Alertmanager. */
  let since = new Map<string, number>();
  /** The alerts shown as pending, with the time Prometheus first said that they fire, or null. */
  let shown = new Map<string, number | null>();
  /**
   * What Alertmanager held since the last answer of Prometheus. That answer is older than one of
   * Alertmanager that has it no more: the alert has resolved.
   */
  const held = new Set<string>();
  /** The alerts that Alertmanager lists and that Prometheus had under the same labels. */
  const matched = new Set<string>();
  let lastAnswer = 0;
  // Alertmanager holds an ignored alert too, and an external label can be what makes it one.
  const everything: AlertRules = { ...rules, ignore: null };

  return (
    prometheus: Part<PromAlertsResponse>,
    alertmanager: Part<AmAlertV2[]>,
    known: Known,
    now: number
  ): { pending: Part<PromAlertsResponse>; unreached: Snapshot['unreached'] } => {
    const { data, at } = prometheus;
    if (data === null) return { pending: prometheus, unreached: [] };
    if (at !== lastAnswer) held.clear();
    if (at - lastAnswer >= STALE_MS) {
      since.clear();
      for (const fp of shown.keys()) shown.set(fp, null);
    }
    lastAnswer = at;

    const pending = fromPromAlerts(data, rules, known);
    const firing = fromPromFiring(data, rules, known);
    const reached = fromAmAlerts(alertmanager.data ?? [], everything, known);
    const listedThere = new Set(reached.map((a) => a.fp));
    for (const fp of matched) if (!listedThere.has(fp)) matched.delete(fp);
    for (const fp of heldOf(pending, firing, reached, matched)) held.add(fp);

    const { failure } = alertmanager;
    const unknown = holds(failure) && failure.kind !== 'down';
    const missing = firing.filter((a) => !held.has(a.fp));
    since =
      now - at >= STALE_MS || unknown
        ? new Map()
        : new Map(missing.map((a) => [a.fp, since.get(a.fp) ?? at]));
    const late = missing.filter((a) => now - (since.get(a.fp) ?? now) >= LATE_MS);
    const lateFps = new Set(late.map((a) => a.fp));

    const waiting = new Map<string, number | null>();
    // By the labels, which are the objects of the answer.
    const listed = new Set<Labels>();
    for (const a of pending) {
      if (held.has(a.fp)) continue;
      waiting.set(a.fp, null);
      listed.add(a.labels);
    }
    for (const a of missing) {
      // Two rules can give the same labels: the pending one is there already.
      if (!shown.has(a.fp) || waiting.has(a.fp) || lateFps.has(a.fp)) continue;
      const firedAt = shown.get(a.fp) ?? at;
      // Not `since`, which starts over: the alert would stay pending for hours.
      if (at - firedAt >= LATE_MS) continue;
      waiting.set(a.fp, firedAt);
      listed.add(a.labels);
    }
    shown = waiting;

    const list = data.data.alerts
      .filter((alert) => listed.has(alert.labels))
      .map((alert) => ({ ...alert, state: 'pending' as const }));
    const once = new Map(late.map((a) => [alertKey(a), { name: a.name, host: a.host }]));
    return {
      pending: { ...prometheus, data: { ...data, data: { ...data.data, alerts: list } } },
      unreached: [...once.values()],
    };
  };
}
