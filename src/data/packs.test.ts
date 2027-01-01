import { describe, expect, it } from 'vitest';
import { makeSnapshot, NOW } from '../pages/operations/fixtures/ops';
import type { ReadFailure, ReadState, Snapshot } from './model';
import { isSlurmKnown, leftOutText } from './packs';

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

describe('leftOutText', () => {
  const failure: ReadFailure = {
    kind: 'down',
    message: 'It does not answer.',
    since: NOW - 300_000,
    count: 9,
    refusedLogin: false,
  };
  const { reads } = makeSnapshot();
  const silent = { asOf: NOW - 300_000, failure };
  const left = (bbui: Snapshot['bbui']) =>
    leftOutText(
      makeSnapshot({ reads: { ...reads, operationSummary: silent, slurmSummary: silent }, bbui })
    );

  it('names the packs that the states do without', () => {
    expect(leftOutText(makeSnapshot())).toBeNull();
    expect(left(null)).toBe('Operation and Slurm (unavailable).');
  });

  it('says that BBUI is what fails', () => {
    const bbui = { since: NOW - 300_000, failedAt: NOW, onlyErrors: false };
    expect(left(bbui)).toBe('Operation and Slurm (BBUI does not answer).');
    expect(left({ ...bbui, onlyErrors: true })).toBe(
      'Operation and Slurm (BBUI gives only errors).'
    );
  });

  it('gives no reason while BBUI answers again and has not asked each of them', () => {
    const unsure = { ...silent, failure: { ...failure, unsure: true as const } };
    const text = (operationSummary: ReadState, slurmSummary: ReadState) =>
      leftOutText(makeSnapshot({ reads: { ...reads, operationSummary, slurmSummary } }));
    expect(text(unsure, unsure)).toBe('Operation and Slurm.');
    expect(text(silent, unsure)).toBe('Operation and Slurm.');
    expect(text(silent, silent)).toBe('Operation and Slurm (unavailable).');
  });
});
