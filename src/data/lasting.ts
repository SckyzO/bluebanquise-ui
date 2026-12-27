// The alerts that still fire while Alertmanager does not have them. It keeps none on disk: after a
// restart its list is empty, then fills as Prometheus sends each alert again, one group of rules
// after the other.
import type { Alert, Snapshot } from './model';
import { pairedWith } from './thresholds';

/** How long an alert may be gone when Prometheus cannot say whether it still fires. */
export const GONE_MS = 120_000;
/** How long an inhibited alert is held when nothing yet says Alertmanager restarted: two reads of Prometheus. */
const UNSURE_MS = 30_000;

/** An alert that Alertmanager gave, firing or held back. */
interface Followed {
  /** As it was last given out, with the earliest start time it had. */
  alert: Alert;
  /** The last answer of Alertmanager that had it. */
  seenAt: number;
  /** The first one that did not, null while it is there. */
  goneAt: number | null;
  /** Prometheus gave it too. It cannot tell of the others: they come from elsewhere. */
  paired: boolean;
  /** The answer of Prometheus it was last looked for in, while it is not paired. */
  lookedAt?: number | null;
  /** The `fp` of the alerts that inhibited it when Alertmanager last held it back, until released. */
  inhibitedBy: string[];
  /** The first answer that had it firing while it still counts as inhibited, else null. */
  heldSince: number | null;
  /** It was gone, and came back firing: Alertmanager restarted. */
  isBack: boolean;
  /** It fires since before the first answer, which did not have it. */
  isOld: boolean;
}

/** Alertmanager last gave it firing, though it can still count as inhibited. */
const isGivenFiring = ({ alert, heldSince }: Followed) =>
  alert.state === 'firing' || heldSince !== null;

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
 * Follows the alerts from one snapshot to the next. `alerts` is the list with the firing ones that
 * are gone from Alertmanager and not known to have resolved. `ended` has the others that are gone,
 * by `fp`, with the time of the first answer without them.
 *
 * An alert that Prometheus gave has resolved once an answer of it, later than that time, fires it no
 * more. Any other, or when Prometheus is silent or not read (a tab in the background), has resolved
 * after two minutes. One that comes back meanwhile is the same alert, unless it started after it was
 * last seen: it is then in `alerts` and in `ended`. Its start time can still change, when Prometheus
 * restarted before Alertmanager did: it keeps the earliest.
 *
 * An inhibited alert can come back from a restart before the one that inhibits it. It stays inhibited
 * in `alerts` while that one is gone and not known to have resolved. An inhibition that ends looks the
 * same until Prometheus answers. So it lasts two minutes at most when Prometheus still fires the
 * inhibitor, or when the alert itself was gone too, and 30 s when neither says it is a restart.
 *
 * `old` has the `fp` of the alerts that fire since before the first answer, though Alertmanager had
 * not given them yet, as when it restarts. Only Prometheus can tell, by its own first answer: until it
 * has answered, none is old.
 */
export function createLasting() {
  let followed = new Map<string, Followed>();
  let last: Alert[] = [];
  let firstAt: number | null = null;
  /** The `fp` of those that started before the first answer and that Alertmanager has given. */
  const givenOnce = new Set<string>();
  /** The first answer of Prometheus, null before it. */
  let firstFired: Snapshot['ruleAlerts'] | null = null;

  return ({
    alerts: given,
    ruleAlerts,
    reads,
  }: AlertReads): { alerts: Alert[]; ended: Map<string, number>; old: Set<string> } => {
    const at = reads.alerts.asOf;
    if (at === null) return { alerts: given, ended: new Map(), old: new Set() };
    const promAt = reads.pending?.asOf ?? null;
    const before = followed;
    const ended = new Map<string, number>();
    followed = new Map();

    firstAt ??= at;
    if (promAt !== null) firstFired ??= ruleAlerts ?? null;
    // The first answer itself has none that is late: they all fired before it.
    const isLate = (a: Alert) =>
      a.state === 'firing' && at !== firstAt && a.since < firstAt! && !givenOnce.has(a.fp);
    const firedFirst =
      firstFired !== null && given.some(isLate) ? firedIn(firstFired, given) : new Set<string>();

    for (const a of given) {
      if (a.state === 'pending') continue;
      const was = before.get(a.fp);
      const fires = a.state === 'firing';
      const isSame = was !== undefined && a.since <= was.seenAt;
      if (fires && was !== undefined && isGivenFiring(was) && !isSame && was.goneAt !== null) {
        ended.set(a.fp, was.goneAt);
      }
      followed.set(a.fp, {
        alert: isSame && was.alert.since < a.since ? { ...a, since: was.alert.since } : a,
        seenAt: at,
        goneAt: null,
        paired: ruleAlerts === undefined || was?.paired === true,
        lookedAt: was?.lookedAt,
        inhibitedBy: (fires ? was?.inhibitedBy : a.inhibitedBy) ?? [],
        heldSince: fires && was?.goneAt === null ? was.heldSince : null,
        isBack: fires && was !== undefined && (was.isBack || was.goneAt !== null),
        isOld: (isLate(a) && firedFirst.has(a.fp)) || (fires && isSame && was.isOld),
      });
    }

    for (const a of given) if (a.state !== 'pending' && a.since < firstAt) givenOnce.add(a.fp);

    const listed = new Set(given.map((a) => a.fp));
    const gone = [...before.values()].filter(({ alert }) => !listed.has(alert.fp));
    // Looked for only when it is of use: it reads the two lists whole.
    const isUseful =
      gone.length > 0 ||
      [...followed.values()].some(({ paired, lookedAt }) => !paired && lookedAt !== promAt);
    const fired =
      ruleAlerts !== undefined && isUseful
        ? firedIn(ruleAlerts, [...given, ...last.filter((a) => !listed.has(a.fp))])
        : new Set<string>();
    for (const [fp, one] of followed) {
      one.paired ||= fired.has(fp);
      one.lookedAt = promAt;
    }

    const awaited: Followed[] = [];
    /** Those that Prometheus still fires, by an answer later than the one without them. */
    const stillFired = new Set<string>();
    for (const one of gone) {
      const { fp } = one.alert;
      const goneAt = one.goneAt ?? at;
      const fires = fired.has(fp);
      const paired = one.paired || fires;
      const isTold = paired && promAt !== null && promAt >= goneAt;
      const heardAt = isTold ? promAt : goneAt;
      if (ruleAlerts === undefined || (isTold && !fires) || at - heardAt >= GONE_MS) {
        if (isGivenFiring(one)) ended.set(fp, goneAt);
        continue;
      }
      const waiting = { ...one, goneAt, paired };
      followed.set(fp, waiting);
      awaited.push(waiting);
      if (isTold) stillFired.add(fp);
    }

    const isAwaited = (fp: string) => (followed.get(fp)?.goneAt ?? null) !== null;
    const present = given.map((a) => {
      const one = followed.get(a.fp);
      if (a.state !== 'firing' || one === undefined) return a;
      const heldSince = one.heldSince ?? at;
      const isRestart = one.isBack || one.inhibitedBy.some((fp) => stillFired.has(fp));
      const isInTime = at - heldSince < (isRestart ? GONE_MS : UNSURE_MS);
      if (isInTime && one.inhibitedBy.some(isAwaited)) {
        one.heldSince = heldSince;
        one.alert = { ...one.alert, state: 'inhibited' };
      } else {
        one.heldSince = null;
        one.inhibitedBy = [];
      }
      return one.alert;
    });
    last = [...present, ...awaited.map(({ alert }) => alert)];
    return {
      alerts: [...present, ...awaited.filter(isGivenFiring).map(({ alert }) => alert)],
      ended,
      old: new Set([...followed].filter(([, { isOld }]) => isOld).map(([fp]) => fp)),
    };
  };
}
