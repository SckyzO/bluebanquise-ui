import { describe, expect, it } from 'vitest';
import type { FailureKind, ReadId, ReadState } from '../../data/model';
import { makeSnapshot, NOW } from '../operations/fixtures/ops';
import { firstDataOf, fittingRows } from './useFittingRows';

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

describe('firstDataOf', () => {
  const NONE: ReadState = { asOf: null, failure: null };
  const failed = (kind: FailureKind, count: number): ReadState => ({
    asOf: null,
    failure: { kind, message: '', since: NOW, count, refusedLogin: false },
  });
  const withReads = (reads: Partial<Record<ReadId, ReadState>>) => {
    const s = makeSnapshot({});
    return { ...s, reads: { ...s.reads, ...reads } };
  };

  it('is all there once all that sets the heights has answered', () => {
    expect(firstDataOf(withReads({}), true)).toBe('all');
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
    expect(firstDataOf(withReads({ [read]: NONE }), true)).toBe('none');
  });

  it('does not wait for the lists of the packs, which a viewer does not read', () => {
    const s = withReads({ supervisionHosts: NONE, slurmHosts: NONE });
    expect(firstDataOf(s, false)).toBe('all');
  });

  it.each([
    ['down', 2, 'some'],
    ['down', 1, 'none'],
    // Not a pack of this site: nothing of it will come.
    ['absent', 1, 'all'],
  ] as const)('with a pack that is %s, asked %i times, says %s', (kind, count, said) => {
    // The list of its hosts is then not asked for.
    const s = withReads({ slurmSummary: failed(kind, count), slurmHosts: NONE });
    expect(firstDataOf(s, true)).toBe(said);
  });

  it('waits for a source that may answer, though another does not', () => {
    const s = withReads({ alerts: failed('down', 2), inventory: NONE });
    expect(firstDataOf(s, true)).toBe('none');
  });
});
