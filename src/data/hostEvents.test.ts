import { describe, expect, it } from 'vitest';
import { hostFixture } from './fixtures/hosts';
import { hostEvents } from './hostEvents';
import type { ClusterEvent, ReadFailure, ReadState, SourceId } from './model';

const event = (id: string, ts: number, host: string | null = 'c001'): ClusterEvent => ({
  id,
  ts,
  host,
  src: 'supervision',
  kind: 'Error',
  text: id,
  user: 'supervision',
});
const { detail: c001 } = hostFixture('c001');
const merged = (events: ClusterEvent[], own: ClusterEvent[]) =>
  hostEvents(events, { ...c001, events: own }).map((e) => e.id);

describe('hostEvents', () => {
  it('merges the two lists, newest first', () => {
    expect(merged([event('d', 4), event('b', 2)], [event('c', 3), event('a', 1)])).toEqual([
      'd',
      'c',
      'b',
      'a',
    ]);
  });

  it('gives an event found on both sides once', () => {
    expect(merged([event('b', 2), event('a', 1)], [event('b', 2)])).toEqual(['b', 'a']);
  });

  it('gives an event found twice on one side once', () => {
    const twice = [event('b', 2), event('b', 2)];
    expect(merged(twice, [event('a', 1), event('a', 1)])).toEqual(['b', 'a']);
  });

  it('gives an action on several hosts to each of them', () => {
    const drain: ClusterEvent = {
      ...event('drain', 2, null),
      src: 'slurm',
      kind: 'AUDIT',
      audit: {
        action: 'drain',
        accepted: true,
        hosts: ['c001', 'c002'],
        message: '',
        jobId: null,
      },
    };
    const other = { ...drain, id: 'other', audit: { ...drain.audit!, hosts: ['c002', 'c003'] } };
    expect(merged([drain, other], [])).toEqual(['drain']);
  });

  describe("an action of Supervision, beside Supervision's own events", () => {
    const line = (
      action: string,
      accepted = true,
      src: SourceId = 'supervision'
    ): ClusterEvent => ({
      ...event(action, 1),
      src,
      kind: 'AUDIT',
      audit: { action, accepted, hosts: ['c001'], message: '', jobId: null },
    });
    const shows = (e: ClusterEvent, read: Partial<ReadState> = {}) => {
      const events = { asOf: 5, failure: null, ...read };
      const detail = { ...c001, events: [], reads: { ...c001.reads, events } };
      return hostEvents([e], detail).length === 1;
    };
    const TOLD = ['acknowledge', 'maintenance.start', 'maintenance.stop', 'note'];

    it.each(TOLD)('leaves out %s, which they tell', (action) => {
      expect(shows(line(action))).toBe(false);
    });

    it('keeps what they do not tell', () => {
      expect(shows(line('maintenance.stop', false))).toBe(true);
      expect(shows(line('probe'))).toBe(true);
      expect(shows(line('note', true, 'slurm'))).toBe(true);
    });

    it.each(TOLD)('keeps %s while they have not answered, or are gone', (action) => {
      const failure: ReadFailure = {
        kind: 'absent',
        message: 'no',
        since: 5,
        count: 2,
        refusedLogin: false,
      };
      expect(shows(line(action), { asOf: null })).toBe(true);
      expect(shows(line(action), { failure })).toBe(true);
      // Its last events still tell what they told.
      expect(shows(line(action), { failure: { ...failure, kind: 'down' } })).toBe(false);
    });

    it.each(TOLD)('keeps %s when it is newer than their last answer', (action) => {
      const failure: ReadFailure = {
        kind: 'down',
        message: 'no',
        since: 2,
        count: 2,
        refusedLogin: false,
      };
      expect(shows(line(action), { asOf: 0 })).toBe(true);
      expect(shows(line(action), { asOf: 0, failure })).toBe(true);
      expect(shows(line(action), { asOf: 1 })).toBe(false);
    });
  });

  it("leaves out another host's events, and those about no host", () => {
    expect(merged([event('b', 2, 'c002'), event('a', 1, null)], [event('c', 3)])).toEqual(['c']);
  });
});
