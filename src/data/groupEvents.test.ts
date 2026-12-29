import { describe, expect, it } from 'vitest';
import type { ClusterEvent } from './model';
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
      audit: { action: 'drain', accepted: true, hosts, message: 'DIMM', jobId: null },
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

  describe('of audit lines', () => {
    const line = (
      id: number,
      host: string,
      message: string,
      over: Partial<ClusterEvent> = {},
      audit: Partial<NonNullable<ClusterEvent['audit']>> = {}
    ): ClusterEvent => ({
      ...event(id, 2000 - id, host, 'AUDIT'),
      text: `probe: ${message}`,
      user: 'jdoe',
      audit: { action: 'probe', accepted: true, hosts: [host], message, jobId: null, ...audit },
      ...over,
    });
    const rowsOf = (...lines: ClusterEvent[]) => groupEvents(lines).map((r) => r.hosts);

    it('merges one action on many hosts, each with a job of its own', () => {
      const probe = (id: number, host: string) => {
        const jobId = `d405bbf2-6230-45c3-a4ec-4645d23761${id}`;
        return line(id, host, `Probe requested, job ${jobId}`, {}, { jobId });
      };
      expect(rowsOf(probe(10, 'c001'), probe(11, 'c002'))).toEqual([['c001', 'c002']]);
    });

    it('merges messages that differ by their host alone', () => {
      expect(rowsOf(line(1, 'c001', 'c001 is back'), line(2, 'c002', 'c002 is back'))).toEqual([
        ['c001', 'c002'],
      ]);
    });

    it.each([
      ['two people', { user: 'bob' }, {}],
      ['two actions', {}, { action: 'note' }],
      ['one refused and one not', {}, { accepted: false }],
    ])('keeps apart those of %s', (_, over, audit) => {
      expect(rowsOf(line(1, 'c001', 'fan'), line(2, 'c002', 'fan', over, audit))).toHaveLength(2);
    });

    it('names the host of a line, and groups by it, while the site has no host list', () => {
      const none = { hosts: [] };
      expect(rowsOf(line(1, 'c001', 'fan', {}, none), line(2, 'c002', 'fan', {}, none))).toEqual([
        ['c001', 'c002'],
      ]);
    });

    it('names none of a line on several hosts that the site does not have', () => {
      const several = { ...line(1, 'x001', 'fan', {}, { hosts: [] }), host: null };
      expect(rowsOf(several)).toEqual([[]]);
    });
  });

  it('keeps apart the same event by two people', () => {
    const ack = (id: number, host: string, user: string): ClusterEvent => ({
      ...event(id, 2000 - id, host, 'Acknowledge'),
      text: 'fan',
      user,
    });
    expect(groupEvents([ack(1, 'c001', 'alice'), ack(2, 'c002', 'bob')])).toHaveLength(2);
  });
});
