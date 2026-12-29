import type { ClusterEvent } from './model';

/** One row of a list: an event, or those of one kind, source and person on many hosts. */
export interface GroupedEvent extends ClusterEvent {
  /**
   * The hosts of the row, in the order of the events; for an action on several hosts, those of the
   * site. Empty for an event that names none, or several that the site does not have.
   */
  hosts: string[];
}

/** What the events of one row share: all but the host, and the job that a pack starts for each. */
function keyOf({ kind, src, user, text, audit }: ClusterEvent, host: string): string {
  const said = audit?.message.replace(audit.jobId ?? '', '') ?? text;
  const action = audit === undefined ? [] : [audit.action, audit.accepted];
  return JSON.stringify([kind, src, user, ...action, said.replaceAll(host, '\0')]);
}

/**
 * Merges the events of the same `kind`, `src` and `user` on different hosts, with the same text
 * once the host is replaced, that come within `windowMs` of the first of them (the newest, as the
 * list is newest first), even when other kinds are interleaved: a reboot of 31 hosts is two rows,
 * not sixty. So are the lines of one action, one per host, as a pack writes them. An event without
 * a host stays a row of its own, and so do an action on several hosts and a second event on a host
 * the row already holds. The row keeps the id, time and text of its first event.
 */
export function groupEvents(evs: readonly ClusterEvent[], windowMs = 10_000): GroupedEvent[] {
  const rows: GroupedEvent[] = [];
  const open = new Map<string, GroupedEvent>();
  for (const ev of evs) {
    // The hosts of an audit line are those of the site: none before the host list has answered, nor
    // for a host taken out of it. A line on one host still names it.
    const known = ev.audit?.hosts ?? [];
    const hosts = known.length > 0 || ev.host === null ? known : [ev.host];
    const row: GroupedEvent = { ...ev, hosts: [...hosts] };
    const [host] = hosts;
    if (host === undefined || hosts.length > 1) {
      rows.push(row);
      continue;
    }
    const key = keyOf(ev, host);
    const group = open.get(key);
    if (group && !group.hosts.includes(host) && Math.abs(group.ts - ev.ts) < windowMs) {
      group.hosts.push(host);
      continue;
    }
    open.set(key, row);
    rows.push(row);
  }
  return rows;
}
