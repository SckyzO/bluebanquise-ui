// Supervision events of a host.
import type { ClusterEvent } from '../model';
import type { SupervisionEvents } from '../wire';

export const byNewest = (a: { ts: number }, b: { ts: number }) => b.ts - a.ts;

/**
 * The events of every host, newest first. The id is the host and the number of the event, unique
 * in Supervision. A user event has `by`; the probe daemon's Error and Action events have none.
 */
export function fromSupervisionEvents(byHost: Record<string, SupervisionEvents>): ClusterEvent[] {
  const list: ClusterEvent[] = [];
  for (const [host, { events }] of Object.entries(byHost)) {
    for (const e of events) {
      list.push({
        id: `supervision/${host}/${e.number}`,
        ts: Date.parse(e.time),
        host,
        src: 'supervision',
        kind: e.kind,
        text: e.message,
        user: e.by ?? 'supervision',
      });
    }
  }
  return list.sort(byNewest);
}
