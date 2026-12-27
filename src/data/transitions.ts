// What changed between two reads of the alerts. Phase 2 computes it from polled Alertmanager and
// Prometheus data the same way: neither tells a transition, only the state now.
import type { Alert } from './model';

/**
 * The identity of an alert from one read to the next: its name and its host, or its `instance` when
 * it has no host. `fp` alone does not do: a pending alert's is its label set, and it becomes the
 * Alertmanager fingerprint when it fires. Several alerts can share a key, one per mountpoint, or one
 * of the host's exporter and one of its BMC's: only `fp` tells the alerts of one read apart.
 */
export const alertKey = (a: Alert) =>
  a.host === null ? `${a.name}|instance=${a.labels.instance ?? ''}` : `${a.name}|${a.host}`;

/** Tells whether an alert is one of `alerts`: by its key, or by its `fp` when its host changed. */
export function identified(alerts: Alert[]): (a: Alert) => boolean {
  const keys = new Set(alerts.map(alertKey));
  const fps = new Set(alerts.map((a) => a.fp));
  return (a) => keys.has(alertKey(a)) || fps.has(a.fp);
}

/**
 * The alerts that fired (not firing before, firing now: new, out of pending, or out of a silence
 * or an inhibition) and those that resolved (firing before, gone now). Alerts with the same key
 * (same name and host, e.g. one per mountpoint) are one logical alert: it is firing when one of
 * them is, and gone when all are. The same `fp` is the same alert too, whatever its host: a host
 * can change when the inventory answers. An alert that a silence or an inhibition hides has not
 * resolved, and one that was never firing cannot resolve.
 */
export function alertTransitions(
  prev: Alert[],
  next: Alert[]
): { fired: Alert[]; resolved: Alert[] } {
  const isFiring = (a: Alert) => a.state === 'firing';
  const firingBefore = identified(prev.filter(isFiring));
  const present = identified(next);
  const once = (list: Alert[]) => {
    const seen = new Set<string>();
    return list.filter((a) => !seen.has(alertKey(a)) && seen.add(alertKey(a)));
  };
  return {
    fired: once(next.filter((a) => isFiring(a) && !firingBefore(a))),
    resolved: once(prev.filter((a) => isFiring(a) && !present(a))),
  };
}
