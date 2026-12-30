import { describe, expect, it } from 'vitest';
import { makeSnapshot, NOW } from '../pages/operations/fixtures/ops';
import type { ReadFailure } from './model';
import { isSlurmKnown } from './packs';

describe('isSlurmKnown', () => {
  /** A Slurm that has never answered, for `failure`. */
  const silent = (failure: ReadFailure | null) => {
    const { sources, reads } = makeSnapshot({ now: NOW });
    return {
      sources: { ...sources, slurm: { ...sources.slurm, asOf: 0, failure } },
      reads: { ...reads, slurmSummary: { asOf: null, failure } },
    };
  };

  it('waits for the first answer of a Slurm that is there', () => {
    expect(isSlurmKnown(silent(null))).toBe(false);
    expect(isSlurmKnown(makeSnapshot({ now: NOW }))).toBe(true);
  });

  it('waits for nothing on a site without Slurm: none of its hosts is a node of it', () => {
    const absent: ReadFailure = {
      kind: 'absent',
      message: 'Slurm is not installed.',
      since: NOW,
      count: 1,
      refusedLogin: false,
    };
    expect(isSlurmKnown(silent(absent))).toBe(true);
  });
});
