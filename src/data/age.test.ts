import { describe, expect, it } from 'vitest';
import { formatDuration } from './age';
import { HOUR } from './validate';

const SECOND = 1000;
const MINUTE = 60 * SECOND;

describe('formatDuration', () => {
  it('formatDuration writes each form', () => {
    expect(formatDuration(0)).toBe('<1 min');
    expect(formatDuration(MINUTE - SECOND)).toBe('<1 min');
    // A clock a little ahead of the signal's source.
    expect(formatDuration(-5 * SECOND)).toBe('<1 min');
    expect(formatDuration(MINUTE)).toBe('1 min');
    expect(formatDuration(41 * MINUTE + 30 * SECOND)).toBe('41 min');
    expect(formatDuration(HOUR - SECOND)).toBe('59 min');
    expect(formatDuration(3 * HOUR)).toBe('3 h');
    expect(formatDuration(2 * HOUR + 6 * MINUTE)).toBe('2 h 06');
    expect(formatDuration(2.2 * HOUR)).toBe('2 h 12');
    expect(formatDuration(24 * HOUR - SECOND)).toBe('23 h 59');
    expect(formatDuration(24 * HOUR)).toBe('1 d');
    expect(formatDuration(27 * HOUR + 40 * MINUTE)).toBe('1 d 3 h');
  });
});
