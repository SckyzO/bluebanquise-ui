import { describe, expect, it } from 'vitest';
import { historyLine } from './historyLine';

describe('historyLine', () => {
  const since = Date.UTC(2026, 11, 14, 14, 30);
  const start = since - 3_600_000;

  it('the generated-history line ends its time with UTC in UTC', () => {
    expect(historyLine(start, since, 'UTC')).toBe('Before 14:30 UTC: generated history (demo)');
  });

  it('writes the time bare in the local zone', () => {
    expect(historyLine(start, since, undefined)).toMatch(/^Before \d\d:\d\d: generated/);
  });
});
