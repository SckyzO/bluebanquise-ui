import { describe, expect, it } from 'vitest';
import { createOverlap } from './overlap';

const AT = Date.parse('2026-12-28T10:00:00Z');
/** A line written `ms` after AT. */
const line = (id: string, ms: number) => ({ id, ts: AT + ms });
const ids = (lines: { id: string }[]) => lines.map((l) => l.id);
/** `ms` after AT, as Loki takes a time. */
const nanoseconds = (ms: number) => String(BigInt(AT + ms) * 1_000_000n);

describe('the overlap of two questions', () => {
  it('has nowhere to start before the first line', () => {
    const overlap = createOverlap();
    expect(overlap.start()).toBeNull();
    expect(overlap.fresh([])).toEqual([]);
    expect(overlap.start()).toBeNull();
  });

  it('starts 10 s before the newest line, to the nanosecond', () => {
    const overlap = createOverlap();
    overlap.fresh([line('a', 0), line('b', 20_001)]);
    expect(overlap.start()).toBe('1798452010001000000');
    expect(overlap.start()).toBe(nanoseconds(10_001));
    overlap.fresh([]);
    expect(overlap.start()).toBe(nanoseconds(10_001));
  });

  it('gives a line once, and one that comes late', () => {
    const overlap = createOverlap();
    expect(ids(overlap.fresh([line('a', 0), line('c', 9_000)]))).toEqual(['a', 'c']);
    const next = [line('a', 0), line('b', 1_000), line('c', 9_000), line('d', 9_500)];
    expect(ids(overlap.fresh(next))).toEqual(['b', 'd']);
    expect(overlap.fresh(next)).toEqual([]);
  });

  it('keeps the ids of the last 10 s alone', () => {
    const overlap = createOverlap();
    overlap.fresh([line('a', 0), line('b', 5_000)]);
    overlap.fresh([line('c', 10_001)]);
    // Loki, asked from `start`, no longer gives the first one.
    expect(ids(overlap.fresh([line('a', 0), line('b', 5_000), line('c', 10_001)]))).toEqual(['a']);
  });

  it('goes back further when the answers read together were far apart, and never before', () => {
    const overlap = createOverlap();
    overlap.fresh([line('a', 0), line('b', 60_000)], 35_000);
    expect(overlap.start()).toBe(nanoseconds(15_000));
    overlap.fresh([line('c', 61_000)]);
    expect(overlap.start()).toBe(nanoseconds(51_000));
    // The ids from before 51 s are gone: from there, their lines would come twice.
    overlap.fresh([line('c', 61_000)], 35_000);
    expect(overlap.start()).toBe(nanoseconds(51_000));
  });
});
