import { describe, expect, it } from 'vitest';
import { LEVEL_NAMES, LOG_LEVELS, logLevelOf } from './logLevels';

describe('logLevelOf', () => {
  it.each([
    [
      'error',
      ['emergency', 'emerg', 'panic', 'fatal', 'alert', 'critical', 'crit', 'error', 'err'],
    ],
    ['warning', ['warning', 'warn']],
    ['info', ['notice', 'informational', 'info', 'debug', 'trace']],
  ] as const)('reads every name of %s, in any case', (level, names) => {
    expect(LEVEL_NAMES[level]).toEqual(names);
    for (const name of names) {
      expect(logLevelOf(name)).toBe(level);
      expect(logLevelOf(name.toUpperCase())).toBe(level);
    }
  });

  it('knows no other name', () => {
    for (const name of ['', 'unknown', 'errors', 'constructor'])
      expect(logLevelOf(name)).toBeNull();
  });

  it('gives the levels from the worst', () => {
    expect(LOG_LEVELS).toEqual(['error', 'warning', 'info']);
  });
});
