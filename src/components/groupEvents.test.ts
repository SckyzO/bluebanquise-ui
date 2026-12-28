import { describe, expect, it } from 'vitest';
import type { ClusterEvent } from '../data/model';
import { groupEvents } from './groupEvents';

const event = (
  id: number,
  ts: number,
  host: string | null,
  kind: ClusterEvent['kind'],
  src: ClusterEvent['src'] = 'supervision'
): ClusterEvent => ({
  id: `e${id}`,
  ts,
  host,
  src,
  kind,
  text: `${kind} on ${host}`,
  user: 'supervision',
});

describe('groupEvents', () => {
  it('interleaved Error/Action events of 31 hosts give 2 rows', () => {
    // Newest first, an Error then an Action for each host, 100 ms apart.
    const events = Array.from({ length: 31 }, (_, i) => [
      event(2 * i, 100_000 - 200 * i, `c${100 + i}`, 'Error'),
      event(2 * i + 1, 100_000 - 200 * i - 100, `c${100 + i}`, 'Action', 'operation'),
    ]).flat();
    const rows = groupEvents(events);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => [r.kind, r.hosts.length])).toEqual([
      ['Error', 31],
      ['Action', 31],
    ]);
    expect(rows[0]?.hosts[0]).toBe('c100');
    expect(rows[0]?.id).toBe('e0');
  });

  it('events 11 s apart stay separate', () => {
    const rows = groupEvents([
      event(1, 30_000, 'c001', 'Error'),
      event(2, 19_000, 'c002', 'Error'),
    ]);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.hosts)).toEqual([['c001'], ['c002']]);
  });

  it('keeps an event without a host as its own row', () => {
    const rows = groupEvents([
      event(1, 1000, null, 'Acknowledge'),
      event(2, 900, null, 'Acknowledge'),
    ]);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.hosts.length === 0)).toBe(true);
  });

  it('keeps an action on several hosts as its own row, with its hosts', () => {
    const drain = (id: number, host: string | null, hosts: string[]): ClusterEvent => ({
      ...event(id, 2000 - id, host, 'AUDIT', 'slurm'),
      text: 'drain: DIMM',
      audit: { action: 'drain', accepted: true, hosts },
    });
    const events = [
      drain(1, 'c001', ['c001']),
      drain(2, null, ['c002', 'c003']),
      drain(3, null, ['c004', 'c005']),
      drain(4, 'c006', ['c006']),
    ];
    expect(groupEvents(events).map((r) => r.hosts)).toEqual([
      ['c001', 'c006'],
      ['c002', 'c003'],
      ['c004', 'c005'],
    ]);
    expect(groupEvents(events)[1]!.hosts).not.toBe(events[1]!.audit!.hosts);
  });

  it('does not merge the same kind from two sources', () => {
    const rows = groupEvents([
      event(1, 1000, 'c001', 'Action', 'operation'),
      event(2, 900, 'c002', 'Action', 'slurm'),
    ]);
    expect(rows).toHaveLength(2);
  });

  it('takes the window as a parameter', () => {
    const events = [event(1, 30_000, 'c001', 'Error'), event(2, 19_000, 'c002', 'Error')];
    expect(groupEvents(events, 12_000)).toHaveLength(1);
  });

  it('does not merge two events of one kind and source on the same host', () => {
    const rows = groupEvents([
      event(1, 2000, 'g042', 'Resolved', 'alertmanager'),
      event(2, 1000, 'g042', 'Resolved', 'alertmanager'),
    ]);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.hosts)).toEqual([['g042'], ['g042']]);
  });

  it('does not merge events of one kind and source whose texts differ', () => {
    const rows = groupEvents([
      { ...event(1, 2000, 'x', 'Resolved', 'alertmanager'), text: 'Resolved: A on x' },
      { ...event(2, 1000, 'y', 'Resolved', 'alertmanager'), text: 'Resolved: B on y' },
    ]);
    expect(rows).toHaveLength(2);
  });

  it('merges events whose texts are equal once the host is replaced', () => {
    const rows = groupEvents([
      { ...event(1, 2000, 'x', 'Resolved', 'alertmanager'), text: 'Resolved: A on x' },
      { ...event(2, 1000, 'y', 'Resolved', 'alertmanager'), text: 'Resolved: A on y' },
    ]);
    expect(rows.map((r) => r.hosts)).toEqual([['x', 'y']]);
  });
});
