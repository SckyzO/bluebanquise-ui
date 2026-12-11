import type { ClusterEvent } from '../data/model';

/** One feed row: an event, or the events of one kind and source on many hosts. */
export interface GroupedEvent extends ClusterEvent {
  /** The hosts of the row, in the order of the events; empty for an event without a host. */
  hosts: string[];
}

/**
 * Merges the events of the same `kind` and `src` on different hosts that come within `windowMs`
 * of the first of them (the newest, as the list is newest first), even when other kinds are
 * interleaved: a reboot of 31 hosts is two rows, not sixty. An event without a host stays a row
 * of its own. The row keeps the id, time and text of its first event.
 */
export function groupEvents(evs: ClusterEvent[], windowMs = 10_000): GroupedEvent[] {
  const rows: GroupedEvent[] = [];
  const open = new Map<string, GroupedEvent>();
  for (const ev of evs) {
    const key = `${ev.kind}|${ev.src}`;
    const group = ev.host === null ? undefined : open.get(key);
    if (group && ev.host !== null && Math.abs(group.ts - ev.ts) < windowMs) {
      group.hosts.push(ev.host);
      continue;
    }
    const row: GroupedEvent = { ...ev, hosts: ev.host === null ? [] : [ev.host] };
    if (ev.host !== null) open.set(key, row);
    rows.push(row);
  }
  return rows;
}
