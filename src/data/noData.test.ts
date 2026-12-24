import { describe, expect, it } from 'vitest';
import type { FailureKind, ReadState } from './model';
import { noDataText } from './noData';

const read = (kind: FailureKind, count: number): ReadState => ({
  asOf: null,
  failure: { kind, message: 'The list does not answer.', since: 0, count, refusedLogin: false },
});
const text = (state: ReadState) => noDataText({ read: state, source: 'the list' });

describe('noDataText', () => {
  it('waits for the answer of a read that has not failed, or once only', () => {
    expect(text({ asOf: null, failure: null })).toBe('No answer yet from the list.');
    expect(text(read('down', 1))).toBe('No answer yet from the list.');
  });

  it('says why once the failure counts', () => {
    expect(text(read('down', 2))).toBe('The list does not answer.');
  });

  it('says at once what a source that answers has said', () => {
    for (const kind of ['absent', 'unreadable', 'rejected'] as const) {
      expect(text(read(kind, 1))).toBe('The list does not answer.');
    }
    expect(text(read('refused', 1))).toBe('Your account cannot read the list.');
  });
});
