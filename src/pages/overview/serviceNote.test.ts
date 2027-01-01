import { describe, expect, it } from 'vitest';
import type { Service, ServiceState } from '../../data/services';
import { makeSnapshot, NOW } from '../operations/fixtures/ops';
import { serviceNote } from './serviceNote';

const LOST = 'The node states and the jobs may have changed since.';
const slurm = (state: ServiceState, why: string | null = null): Service => ({
  id: 'slurm',
  name: 'Slurm',
  state,
  since: state === 'waiting' ? null : NOW,
  lost: LOST,
  why,
});
const { reads } = makeSnapshot();

describe('what the window says under a service', () => {
  it('is nothing while it is well', () => {
    expect(serviceNote(slurm('ok'), reads)).toBeNull();
  });

  it('is what old data costs', () => {
    expect(serviceNote(slurm('old'), reads)).toBe(LOST);
  });

  it('is what an outage costs, then its reason, as a sentence', () => {
    expect(serviceNote(slurm('down', 'Slurm not read: timeout'), reads)).toBe(
      `${LOST} Slurm not read: timeout.`
    );
    expect(serviceNote(slurm('down', 'Your account cannot read Slurm.'), reads)).toBe(
      `${LOST} Your account cannot read Slurm.`
    );
  });

  it('is that there is no answer yet', () => {
    const none = { ...reads, slurmSummary: { asOf: null, failure: null } };
    expect(serviceNote(slurm('waiting'), none)).toBe('No answer yet from Slurm.');
  });

  it('is nothing for one that has answered before', () => {
    expect(serviceNote({ ...slurm('waiting'), since: NOW }, reads)).toBeNull();
  });

  it('is nothing when BBUI itself is what failed', () => {
    const failure = {
      kind: 'down' as const,
      message: 'Slurm was not asked: BBUI cannot check logins at the moment.',
      since: NOW,
      count: 9,
      refusedLogin: false,
      toolSince: null,
    };
    const lost = { ...reads, slurmSummary: { asOf: null, failure } };
    expect(serviceNote(slurm('waiting'), lost)).toBeNull();
  });
});
