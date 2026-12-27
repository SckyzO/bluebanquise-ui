import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { blockageOf, blockageText, steady } from './blockage';

const at = (time: string) => Date.parse(`2026-12-23T${time}Z`);
const SENTENCE = 'Too many failed logins from 192.0.2.10, try again in 240 seconds';

beforeEach(() => void vi.useFakeTimers({ now: at('09:17:00') }));
afterEach(() => void vi.useRealTimers());

describe('a block', () => {
  it('ends when Retry-After says, and leaves the seconds of the sentence out', () => {
    expect(blockageOf(SENTENCE, 240)).toEqual({
      reason: 'Too many failed logins from 192.0.2.10',
      until: at('09:21:00'),
    });
  });

  it('keeps another sentence whole', () => {
    expect(blockageOf('Wait a little', 5).reason).toBe('Wait a little');
  });
});

describe('a block told again', () => {
  const before = { reason: 'Why', until: at('09:21:00') };

  it('is the same object as long as it is the same, to the second that BBUI rounds up', () => {
    expect(steady(before, { reason: 'Why', until: at('09:21:01') })).toBe(before);
    expect(steady(before, { reason: 'Why', until: at('09:20:59') })).toBe(before);
  });

  it('is another one with another end, or for another reason', () => {
    for (const next of [
      { reason: 'Why', until: at('09:22:00') },
      { reason: 'Why', until: at('09:20:00') },
      { reason: 'Other', until: before.until },
    ]) {
      expect(steady(before, next)).toBe(next);
      expect(steady(null, next)).toBe(next);
    }
  });
});

describe('what the page says of it', () => {
  const hint = (until: number, zone = 'UTC') => blockageText({ reason: 'Why', until }, zone).hint;

  it('gives the reason, and the time it ends in the zone asked for', () => {
    expect(blockageText(blockageOf(SENTENCE, 240), 'UTC')).toEqual({
      title: 'Too many failed logins from 192.0.2.10.',
      hint: 'BBUI tries again by itself at 09:21 UTC.',
    });
    expect(hint(at('09:21:00'), 'Europe/Paris')).toBe('BBUI tries again by itself at 10:21.');
  });

  it('promises no minute that has begun before the end', () => {
    expect(hint(at('09:21:01'))).toBe('BBUI tries again by itself at 09:22 UTC.');
  });

  it('gives the day of an end that is not today', () => {
    expect(hint(at('23:59:30'))).toBe('BBUI tries again by itself at 24 Dec 00:00 UTC.');
  });
});
