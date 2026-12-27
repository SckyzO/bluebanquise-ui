import type { ClusterEvent, HostDetail } from './model';
import { byNewest } from './normalize/supervision';

/**
 * The events of a host, newest first: those of the snapshot, whatever hosts it has, and those of
 * the host's own routes. Each once, by its id, wherever the source gives it twice.
 */
export function hostEvents(events: readonly ClusterEvent[], detail: HostDetail): ClusterEvent[] {
  const { name } = detail.host;
  const mine = events.filter((e) => e.host === name);
  const seen = new Set<string>();
  const once = [...mine, ...detail.events].filter(({ id }) => {
    const first = !seen.has(id);
    seen.add(id);
    return first;
  });
  return once.sort(byNewest);
}
