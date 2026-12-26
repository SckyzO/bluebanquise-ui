import { describe, expect, it } from 'vitest';
import { hostFixture } from './fixtures/hosts';
import { hostEvents } from './hostEvents';
import type { ClusterEvent } from './model';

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

  it("leaves out another host's events, and those about no host", () => {
    expect(merged([event('b', 2, 'c002'), event('a', 1, null)], [event('c', 3)])).toEqual(['c']);
  });
});
