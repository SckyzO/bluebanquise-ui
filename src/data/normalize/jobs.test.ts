import { describe, expect, it } from 'vitest';
import type { PackJobs } from '../wire';
import { fromPackJobs } from './jobs';

describe('fromPackJobs', () => {
  const packJobs: PackJobs = {
    supervision: [
      {
        job: 'a1',
        action: 'probe',
        host: 'c001',
        by: 'jdoe',
        state: 'failed',
        message: 'c001: failed: check_bmc',
        started: 1_794_746_697,
        ended: 1_794_746_763,
      },
      {
        job: 'a2',
        action: 'probe',
        host: 'c002',
        by: 'jdoe',
        state: 'running',
        message: 'Probe running',
        started: 1_794_746_900,
        ended: null,
      },
    ],
    operation: [
      {
        job: 'b2',
        action: 'power',
        parameter: 'off',
        hosts: 'c[001-002]',
        by: 'jdoe',
        state: 'running',
        message: 'Running bluebanquise-power',
        started: 1_794_746_800,
        ended: null,
        results: { c001: { ok: true, detail: 'off' } },
      },
    ],
    slurm: [
      {
        job: 'c3',
        action: 'drain',
        hosts: 'c003',
        by: 'jdoe',
        state: 'success',
        message: 'ok',
        started: 1_794_746_000,
        ended: 1_794_746_001,
        reason: 'DIMM swap',
        results: { c003: { ok: true, detail: 'drained' } },
      },
    ],
  };

  it('gives the jobs of every pack, newest first, times in ms', () => {
    const jobs = fromPackJobs(packJobs);
    expect(jobs.map((j) => j.id)).toEqual(['a2', 'b2', 'a1', 'c3']);
    expect(jobs[2]).toEqual({
      id: 'a1',
      pack: 'supervision',
      action: 'probe',
      hosts: ['c001'],
      by: 'jdoe',
      reason: '',
      state: 'failed',
      started: 1_794_746_697_000,
      ended: 1_794_746_763_000,
      done: 1,
      results: { c001: { ok: false, detail: 'c001: failed: check_bmc' } },
    });
  });

  it('reads a Supervision probe job, which has no results, from its state and message', () => {
    const [running, , finished] = fromPackJobs(packJobs);
    expect(finished).toMatchObject({ state: 'failed', done: 1 });
    expect(running).toMatchObject({ hosts: ['c002'], state: 'running', done: 0, results: {} });
  });

  it('expands a node set, counts the hosts done, and keeps a running job open', () => {
    const running = fromPackJobs(packJobs)[1];
    expect(running).toMatchObject({ hosts: ['c001', 'c002'], done: 1, ended: null });
    expect(running.state).toBe('running');
  });

  it('names an Operation job by its action and its parameter, as the screens do', () => {
    expect(fromPackJobs(packJobs)[1]).toMatchObject({ pack: 'operation', action: 'power off' });
  });

  it('reads the reason of an action', () => {
    expect(fromPackJobs(packJobs)[3].reason).toBe('DIMM swap');
  });
});
