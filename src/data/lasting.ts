// The alerts that still fire while Alertmanager does not have them. It keeps none on disk: after a
// restart its list is empty, then fills as Prometheus sends each alert again.
import type { Alert, Snapshot } from './model';
import { pairedWith } from './thresholds';

/** How long an alert may be gone when Prometheus cannot say whether it still fires. */
export const GONE_MS = 120_000;

interface Firing {
  /** With the earliest start time it had. */
  alert: Alert;
  /** The last answer of Alertmanager that had it. */
  seenAt: number;
  /** The first one that did not, null while it is there. */
  goneAt: number | null;
  /** Prometheus gave it too. It cannot tell of the others: they come from elsewhere. */
  paired: boolean;
}

/** The part of a snapshot this reads. */
export type AlertReads = Pick<Snapshot, 'alerts'> & {
  /** Left out by a source whose two tools always agree: an alert that is gone has resolved. */
  ruleAlerts?: Snapshot['ruleAlerts'];
  reads: { alerts: { asOf: number | null }; pending?: { asOf: number | null } };
};

/**
 * The `fp` of the alerts of `list` that Prometheus fires, by their labels alone, host or not: of two
 * sensors of a host, the one that still fires must not hold the other.
 */
function firedIn(ruleAlerts: Snapshot['ruleAlerts'], list: Alert[]): Set<string> {
  const byName = new Map<string, Alert[]>();
  for (const a of list) {
    const named = byName.get(a.name);
    if (named === undefined) byName.set(a.name, [a]);
    else named.push(a);
  }
  return new Set(
    ruleAlerts
      .filter((r) => r.state === 'firing' && !r.ignored)
      .flatMap((r) => pairedWith({ ...r, host: null }, byName.get(r.name) ?? []))
      .map((a) => a.fp)
  );
}

/**
 * Follows the firing alerts from one snapshot to the next. `alerts` is the list with those that are
 * gone from Alertmanager and not known to have resolved. `ended` has the others that are gone, by
 * `fp`, with the time of the first answer without them.
 *
 * An alert that Prometheus gave has resolved once an answer of it, later than that time, fires it no
 * more. Any other, or when Prometheus is silent or not read (a tab in the background), has resolved
 * after two minutes. One that comes back meanwhile is the same alert, unless it started after it was
 * last seen: it is then in `alerts` and in `ended`. Its start time can still change, when Prometheus
 * restarted before Alertmanager did: it keeps the earliest.
 */
export function createLasting() {
  let firing = new Map<string, Firing>();
  let last: Alert[] = [];
  /** What `firedIn` said, for the answers of both tools at these times. */
  let said = { at: 0, promAt: null as number | null, fired: new Set<string>() };

  return ({
    alerts: given,
    ruleAlerts,
    reads,
  }: AlertReads): { alerts: Alert[]; ended: Map<string, number> } => {
    const at = reads.alerts.asOf;
    if (at === null) return { alerts: given, ended: new Map() };
    const promAt = reads.pending?.asOf ?? null;
    const before = firing;
    const ended = new Map<string, number>();
    firing = new Map();

    const alerts = given.map((a) => {
      const was = before.get(a.fp);
      if (a.state !== 'firing') return a;
      const isSame = was !== undefined && a.since <= was.seenAt;
      if (was !== undefined && !isSame && was.goneAt !== null) ended.set(a.fp, was.goneAt);
      const alert = isSame && was.alert.since < a.since ? { ...a, since: was.alert.since } : a;
      const paired = ruleAlerts === undefined || was?.paired === true;
      firing.set(a.fp, { alert, seenAt: at, goneAt: null, paired });
      return alert;
    });

    const listed = new Set(given.map((a) => a.fp));
    const gone = [...before.values()].filter(({ alert }) => !listed.has(alert.fp));
    // Looked for only when it is of use: it reads the two lists whole.
    const isUseful = gone.length > 0 || [...firing.values()].some(({ paired }) => !paired);
    if (ruleAlerts !== undefined && isUseful && (said.at !== at || said.promAt !== promAt)) {
      const list = [...given, ...last.filter((a) => !listed.has(a.fp))];
      said = { at, promAt, fired: firedIn(ruleAlerts, list) };
    }
    const { fired } = said;
    for (const [fp, one] of firing) one.paired ||= fired.has(fp);

    for (const one of gone) {
      const { fp } = one.alert;
      const goneAt = one.goneAt ?? at;
      const fires = fired.has(fp);
      const paired = one.paired || fires;
      const isTold = paired && promAt !== null && promAt >= goneAt;
      const heardAt = isTold ? promAt : goneAt;
      if (ruleAlerts === undefined || (isTold && !fires) || at - heardAt >= GONE_MS) {
        ended.set(fp, goneAt);
        continue;
      }
      firing.set(fp, { ...one, goneAt, paired });
      alerts.push(one.alert);
    }
    last = alerts;
    return { alerts, ended };
  };
}
