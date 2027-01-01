import { describe, expect, it } from 'vitest';
import type { FailureKind, ReadState } from './model';
import { noDataText, reasonOf } from './noData';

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

  it('waits for it too while BBUI, which failed, has not asked it again', () => {
    for (const kind of ['down', 'unreadable'] as const) {
      const { asOf, failure } = read(kind, 2);
      const unsure = { asOf, failure: { ...failure!, unsure: true as const } };
      expect(text(unsure)).toBe('No answer yet from the list.');
    }
  });

  it('says at once what a source that answers has said', () => {
    for (const kind of ['absent', 'unreadable', 'rejected'] as const) {
      expect(text(read(kind, 1))).toBe('The list does not answer.');
    }
    expect(text(read('refused', 1))).toBe('Your account cannot read the list.');
  });
});

describe('reasonOf', () => {
  const silent = { asOf: null, failure: null };
  const answered = { asOf: 1, failure: null };

  it('gives the summary while the list has no failure that counts', () => {
    const refused = read('refused', 1);
    expect(reasonOf(refused, silent)).toBe(refused);
    expect(reasonOf(refused, read('down', 1))).toBe(refused);
  });

  it('gives the list once its failure counts, or once the summary has answered', () => {
    const [down, first] = [read('down', 2), read('down', 1)];
    expect(reasonOf(read('refused', 1), down)).toBe(down);
    expect(reasonOf(answered, first)).toBe(first);
    expect(reasonOf(answered, silent)).toBe(silent);
  });
});
