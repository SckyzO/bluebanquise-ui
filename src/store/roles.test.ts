import { describe, expect, it } from 'vitest';
import { JOURNAL_FOR_OPERATORS, THREAD_FOR_OPERATORS, readsText } from './roles';

describe('the role filter', () => {
  it('a viewer reads no free text, an operator and an admin do', () => {
    expect(readsText('viewer')).toBe(false);
    expect(readsText('operator')).toBe(true);
    expect(readsText('admin')).toBe(true);
  });

  it('keeps the texts of the two refusals', () => {
    expect(JOURNAL_FOR_OPERATORS).toBe('The journal holds notes and reasons: operators only.');
    expect(THREAD_FOR_OPERATORS).toBe('The thread holds notes and reasons: operators only.');
  });
});
