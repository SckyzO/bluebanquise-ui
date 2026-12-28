import type { ClusterEvent, HostDetail } from './model';
import { byNewest } from './normalize/supervision';

/** Whether Supervision has given the host's events, and still has some of it. */
export const hasOwnEvents = ({ reads }: Pick<HostDetail, 'reads'>): boolean =>
  reads.events.asOf !== null && reads.events.failure?.kind !== 'absent';

/** The actions that Supervision writes in the host's events too. */
const TOLD_TWICE = new Set(['acknowledge', 'maintenance.start', 'maintenance.stop', 'note']);

const isToldTwice = ({ src, audit }: ClusterEvent): boolean =>
  src === 'supervision' && audit?.accepted === true && TOLD_TWICE.has(audit.action);

/**
 * The events of a host, newest first: those of the snapshot, whatever hosts it has, and those of
 * the host's own routes. Each once, by its id, wherever the source gives it twice. An action on
 * several hosts is on the page of each. What Supervision's own events tell, its audit does not
 * repeat.
 */
export function hostEvents(events: readonly ClusterEvent[], detail: HostDetail): ClusterEvent[] {
  const { name } = detail.host;
  const mine = events.filter((e) => e.host === name || e.audit?.hosts.includes(name));
  // Supervision's last answer cannot have what is newer. With clocks a little apart an action can
  // show twice for a while, which is better than not at all.
  const toldUntil = (hasOwnEvents(detail) ? detail.reads.events.asOf : null) ?? -Infinity;
  const isTold = (e: ClusterEvent) => e.ts <= toldUntil && isToldTwice(e);
  const seen = new Set<string>();
  const once = [...mine, ...detail.events].filter((e) => {
    const first = !seen.has(e.id);
    seen.add(e.id);
    return first && !isTold(e);
  });
  return once.sort(byNewest);
}
