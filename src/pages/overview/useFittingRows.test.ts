import { describe, expect, it } from 'vitest';
import type { FailureKind, ReadId, ReadState } from '../../data/model';
import { makeSnapshot, NOW } from '../operations/fixtures/ops';
import { fittingRows, hasFirstData } from './useFittingRows';

describe('fittingRows', () => {
  it.each([
    ['the first that fits', [111, 60, 9, -42], 10, 7],
    ['all of them in a high window', [-200], 10, 10],
    ['a page that ends right at the edge', [51, 0], 10, 9],
    ['the least, when even that is past the window', [300, 249, 198, 147, 96, 45], 10, 5],
    ['the most of the least height, beside a map that is higher', [90, 39, 12, 12, 12, 12], 10, 8],
    ['the most, when no number changes anything', [12, 12, 12, 12, 12, 12], 10, 10],
    ['from what a phone shows', [40, -60], 6, 5],
  ])('takes %s', (_what, past, most, rows) => {
    expect(fittingRows(past, most)).toBe(rows);
  });
});

describe('hasFirstData', () => {
  const NONE: ReadState = { asOf: null, failure: null };
  const failed = (kind: FailureKind, count: number): ReadState => ({
    asOf: null,
    failure: { kind, message: '', since: NOW, count, refusedLogin: false },
  });
  const withReads = (reads: Partial<Record<ReadId, ReadState>>) => {
    const s = makeSnapshot({});
    return { ...s, reads: { ...s.reads, ...reads } };
  };

  it('is there once all that sets the heights has answered', () => {
    expect(hasFirstData(withReads({}))).toBe(true);
  });

  it.each([
    'inventory',
    'alerts',
    'board',
    'supervisionSummary',
    'supervisionHosts',
    'operationSummary',
    'slurmSummary',
    'slurmHosts',
  ] as const)('waits for %s', (read) => {
    expect(hasFirstData(withReads({ [read]: NONE }))).toBe(false);
  });

  it.each([
    ['down', 2, true],
    ['down', 1, false],
    ['absent', 1, true],
  ] as const)('with a pack that is %s, asked %i times, says %s', (kind, count, isThere) => {
    // The list of its hosts is then not asked for.
    const s = withReads({ slurmSummary: failed(kind, count), slurmHosts: NONE });
    expect(hasFirstData(s)).toBe(isThere);
  });
});
