import type { ClusterEvent, HostDetail } from './model';
import { byNewest } from './normalize/supervision';

/**
 * The events of a host, newest first: those of the snapshot, whatever hosts it has, and those of
 * the host's own routes. Each once, by its id: a source may give one on both sides.
 */
export function hostEvents(events: readonly ClusterEvent[], detail: HostDetail): ClusterEvent[] {
  const { name } = detail.host;
  const mine = events.filter((e) => e.host === name);
  const seen = new Set(mine.map((e) => e.id));
  return [...mine, ...detail.events.filter((e) => !seen.has(e.id))].sort(byNewest);
}
