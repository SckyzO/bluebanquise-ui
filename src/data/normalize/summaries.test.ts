import { describe, expect, it } from 'vitest';
import slurmSummary from '../fixtures/summary-slurm.json';
import supervisionSummary from '../fixtures/summary-supervision.json';
import type { SummaryV1 } from '../wire';
import { NO_PART, type Part } from './parts';
import {
  failuresOf,
  fromSummaries,
  isDraining,
  isDrainSilent,
  isOnlySilent,
  jobCountsOf,
  slurmOf,
} from './summaries';

const supervision = supervisionSummary as SummaryV1;
const slurm = slurmSummary as SummaryV1;

// Slurm data is 90 s old here: exactly 3 × its refresh, not stale yet.
const NOW = 1_794_746_790_000;

const part = (data: SummaryV1): Part<SummaryV1> => ({ data, at: NOW, failure: null });
const PARTS = { supervision: part(supervision), operation: NO_PART, slurm: part(slurm) };

describe('fromSummaries', () => {
  it('keys the state of every host by pack', () => {
    const states = fromSummaries(PARTS, NOW);
    expect(states.get('c001')).toEqual({ supervision: 'ok', slurm: 'ok' });
    expect(states.get('c003')).toEqual({ supervision: 'maintenance', slurm: 'maintenance' });
  });

  it('a host a pack does not know has no key for that pack', () => {
    const states = fromSummaries(PARTS, NOW);
    expect(states.get('io01')).toEqual({ supervision: 'ok' });
    expect(states.has('c999')).toBe(false);
  });

  it('a host whose data is older than 3 × refresh is unknown, whatever it said', () => {
    // c002 was last probed 6120 s ago, Supervision refreshes every 1800 s.
    const states = fromSummaries(PARTS, NOW);
    expect(states.get('c002')).toEqual({ supervision: 'unknown', slurm: 'error' });
  });

  it('one second later, the whole Slurm summary is old', () => {
    const states = fromSummaries(PARTS, NOW + 1000);
    expect(states.get('c001')?.slurm).toBe('unknown');
    expect(states.get('c002')?.slurm).toBe('unknown');
    expect(states.get('c003')?.slurm).toBe('unknown');
    expect(states.get('c001')?.supervision).toBe('ok');
  });

  it('judges the data of a pack at the time given for it, and the others at now', () => {
    const states = fromSummaries(PARTS, NOW + 1000, new Map([['slurm', NOW]]));
    expect(states.get('c001')).toEqual({ supervision: 'ok', slurm: 'ok' });
    // Supervision refreshes every 1800 s.
    const later = fromSummaries(PARTS, NOW + 5_400_000, new Map([['slurm', NOW]]));
    expect(later.get('c001')).toEqual({ supervision: 'unknown', slurm: 'ok' });
  });

  it('files a summary under the pack it was asked from, whatever pack it names', () => {
    const operation = part({
      ...slurm,
      hosts: { c001: { ...slurm.hosts.c001, state: 'maintenance' } },
    });
    const lying = part({ ...slurm, pack: 'operation' });
    const states = fromSummaries({ ...PARTS, operation, slurm: lying }, NOW);
    expect(states.get('c001')).toEqual({
      supervision: 'ok',
      operation: 'maintenance',
      slurm: 'ok',
    });
    expect(states.get('c002')).not.toHaveProperty('operation');
  });
});

describe('failuresOf', () => {
  it('gives the checks that fail, by their id', () => {
    expect(failuresOf('failed: check_ping, ssh_check_gpu_nvidia')).toEqual({
      failed: ['check_ping', 'ssh_check_gpu_nvidia'],
      latched: false,
    });
  });

  it('gives an error to acknowledge, whose check no longer fails', () => {
    expect(failuresOf('error not acknowledged')).toEqual({ failed: [], latched: true });
  });

  it.each(['ok', 'maintenance', 'never probed', ''])('gives nothing for %j', (text) => {
    expect(failuresOf(text)).toEqual({ failed: [], latched: false });
  });
});

describe('jobCountsOf', () => {
  it.each([
    ['3 ok, 0/352 CPUs allocated, 0 running, 0 pending jobs', { running: 0, pending: 0 }],
    ['1 ok, 160/384 CPUs allocated, 1160 running, 1 pending jobs', { running: 1160, pending: 1 }],
    ['Slurm not read: timeout', null],
    ['', null],
  ])('reads %j', (text, counts) => {
    expect(jobCountsOf(text)).toEqual(counts);
  });
});

describe('isDraining', () => {
  // The texts of the Slurm pack: the state sinfo gives, its flags, then the reason.
  it.each([
    ['draining: [jdoe] DIMM swap', 'drain', true],
    ['draining', 'drain', true],
    ['drained: [jdoe] still draining the loop', 'drain', false],
    ['drain: [jdoe] DIMM swap', 'drain', false],
    // Someone drained it: it stays drained though it does not answer.
    ['draining* (not responding): [jdoe] DIMM swap', 'drain', true],
    ['drained* (not responding): [jdoe] DIMM swap : Not responding', 'drain', false],
    ['mixed', 'mix', false],
  ])('%s', (text, state, draining) => {
    expect(slurmOf(text)).toBe(state);
    expect(isDraining(text)).toBe(draining);
  });
});

describe('a node that does not answer', () => {
  it.each([
    ['drained* (not responding): [jdoe] DIMM swap : Not responding', true, false],
    ['draining* (not responding): [jdoe] DIMM swap', true, false],
    ['drained: [jdoe] DIMM swap : Not responding', false, false],
    ['drained: [jdoe] why*', false, false],
    ['idle* (not responding): [jdoe] DIMM swap', false, true],
    ['mixed* (not responding)', false, true],
    ['down* (not responding): Not responding', false, false],
    ['down: [jdoe] PSU', false, false],
    ['idle', false, false],
  ])('%s', (text, drainSilent, onlySilent) => {
    expect(isDrainSilent(text)).toBe(drainSilent);
    expect(isOnlySilent(text)).toBe(onlySilent);
  });
});
