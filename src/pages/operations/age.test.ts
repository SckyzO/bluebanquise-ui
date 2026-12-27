import { describe, expect, it } from 'vitest';
import { DEFAULT_OPERATIONS } from '../../config';
import { ageTone, noUpdateFor, noUpdateText } from './age';
import { HOUR, MINUTE, NOW, makeItem } from './fixtures/ops';

const SECOND = 1000;

describe('ageTone', () => {
  it('29:59 is green, 30:00 amber, 1:59:59 amber, 2:00:00 red, and other thresholds move them', () => {
    const tone = (ms: number) => ageTone(ms, DEFAULT_OPERATIONS);
    expect(tone(0)).toBe('success');
    expect(tone(30 * MINUTE - SECOND)).toBe('success');
    expect(tone(30 * MINUTE)).toBe('warning');
    expect(tone(2 * HOUR - SECOND)).toBe('warning');
    expect(tone(2 * HOUR)).toBe('danger');
    const config = { ...DEFAULT_OPERATIONS, ageAmberMin: 10, ageRedMin: 45 };
    expect(ageTone(10 * MINUTE - SECOND, config)).toBe('success');
    expect(ageTone(10 * MINUTE, config)).toBe('warning');
    expect(ageTone(45 * MINUTE, config)).toBe('danger');
  });
});

describe('noUpdateFor', () => {
  const config = DEFAULT_OPERATIONS;
  it('noUpdateFor counts from the last update, else from the start', () => {
    const item = makeItem({ start: NOW - 3 * HOUR });
    expect(noUpdateFor(item, NOW - 2 * HOUR - 10 * MINUTE, NOW, config)).toBe(
      2 * HOUR + 10 * MINUTE
    );
    expect(noUpdateFor(item, NOW - HOUR, NOW, config)).toBeNull();
    expect(noUpdateFor(item, null, NOW, config)).toBe(3 * HOUR);
    // From noUpdateMin on, which is a setting.
    expect(noUpdateFor(item, NOW - 2 * HOUR, NOW, config)).toBe(2 * HOUR);
    expect(noUpdateFor(item, NOW - 2 * HOUR + SECOND, NOW, config)).toBeNull();
    expect(noUpdateFor(item, NOW - HOUR, NOW, { ...config, noUpdateMin: 60 })).toBe(HOUR);
    expect(noUpdateFor(makeItem({ start: NOW - HOUR }), null, NOW, config)).toBeNull();
  });

  it('reads "No update for 2 h 10"', () => {
    expect(noUpdateText(2 * HOUR + 10 * MINUTE)).toBe('No update for 2 h 10');
  });
});
