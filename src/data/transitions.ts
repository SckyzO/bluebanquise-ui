// What changed between two reads of the alerts. Phase 2 computes it from polled Alertmanager and
// Prometheus data the same way: neither tells a transition, only the state now.
import type { Alert } from './model';

/**
 * The identity of an alert from one read to the next: its name and its host. `fp` does not do: a
 * pending alert's is its label set, and it becomes the Alertmanager fingerprint when it fires.
 */
export const alertKey = (a: Alert) => `${a.name}|${a.host ?? ''}`;

/**
 * The alerts that fired (not firing before, firing now: new, out of pending, or out of a silence
 * or an inhibition) and those that resolved (firing before, gone now). An alert that a silence or
 * an inhibition hides has not resolved, and one that was never firing cannot resolve.
 */
export function alertTransitions(
  prev: Alert[],
  next: Alert[]
): { fired: Alert[]; resolved: Alert[] } {
  const before = new Map(prev.map((a) => [alertKey(a), a]));
  const after = new Set(next.map(alertKey));
  return {
    fired: next.filter((a) => a.state === 'firing' && before.get(alertKey(a))?.state !== 'firing'),
    resolved: prev.filter((a) => a.state === 'firing' && !after.has(alertKey(a))),
  };
}
