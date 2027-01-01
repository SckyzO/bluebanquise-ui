import { describe, expect, it } from 'vitest';
import type { FailureKind, ReadState } from './model';
import { heldError, readRefreshError } from './refreshError';

const read = (kind: FailureKind, count = 2, asOf: number | null = 1): ReadState => ({
  asOf,
  failure: { kind, message: 'The tool does not answer.', since: 2, count, refusedLogin: false },
});

describe('the reason a read that stays on screen is old', () => {
  it('is what the source answered, once the failure counts', () => {
    for (const of of [heldError, readRefreshError]) {
      expect(of(read('rejected'), 'Supervision')).toBe('The tool does not answer.');
      expect(of(read('refused'), 'Supervision')).toBe('Your account cannot read Supervision.');
      expect(of(read('down', 1), 'Supervision')).toBeNull();
      expect(of(read('refused', 2, null), 'Supervision')).toBeNull();
      expect(of({ asOf: 1, failure: null }, 'Supervision')).toBeNull();
    }
  });

  it('is a silence too for a read that no banner speaks of', () => {
    expect(heldError(read('down'), 'Supervision')).toBe('The tool does not answer.');
    expect(readRefreshError(read('down'), 'Supervision')).toBeNull();
  });

  it('is not known while BBUI, which failed, has not asked the source again', () => {
    const { asOf, failure } = read('down');
    const unsure = { asOf, failure: { ...failure!, unsure: true as const } };
    for (const of of [heldError, readRefreshError]) expect(of(unsure, 'Supervision')).toBeNull();
  });
});
