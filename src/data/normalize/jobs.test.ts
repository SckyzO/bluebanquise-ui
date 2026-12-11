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
        results: { c001: { ok: false, detail: 'failed: check_bmc' } },
      },
    ],
    operation: [
      {
        job: 'b2',
        action: 'power off',
        hosts: 'c[001-002]',
        by: 'jdoe',
        state: 'running',
        message: 'Waiting for the worker',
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
    expect(jobs.map((j) => j.id)).toEqual(['b2', 'a1', 'c3']);
    expect(jobs[1]).toEqual({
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
      results: { c001: { ok: false, detail: 'failed: check_bmc' } },
    });
  });

  it('expands a node set, counts the hosts done, and keeps a running job open', () => {
    const running = fromPackJobs(packJobs)[0];
    expect(running).toMatchObject({ hosts: ['c001', 'c002'], done: 1, ended: null });
    expect(running.state).toBe('running');
  });

  it('reads the reason of an action', () => {
    expect(fromPackJobs(packJobs)[2].reason).toBe('DIMM swap');
  });
});
