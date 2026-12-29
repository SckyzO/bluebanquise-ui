import { describe, expect, it } from 'vitest';
import { makeHost } from '../pages/operations/fixtures/ops';
import { hostNow } from './hostNow';
import type { Host, SlurmJob } from './model';

const job = (id: number, name: string): SlurmJob => ({
  id,
  name,
  user: 'alice',
  account: 'proj',
  partition: 'cpu',
  nodes: 'c01',
  cpus: 32,
  start: 0,
  submit: 0,
  reason: 'None',
});
const llm = [job(1, 'train_llm')];
const three = [job(1, 'a'), job(2, 'b'), job(3, 'c')];
const KERNEL = 'ssh_check_dmesg_errors';

const now = (over: Partial<Host>, jobs: SlurmJob[] | null = []) =>
  hostNow(makeHost('c01', over), jobs);

describe('hostNow', () => {
  it('says the reason of a drain, without who wrote it, over its jobs', () => {
    expect(now({ slurm: 'drain', slurmReason: '[jdoe] DIMM B2 swap' }, llm)).toBe('DIMM B2 swap');
  });

  it('says that a node down with no reason does not respond, when Slurm hears nothing', () => {
    expect(now({ slurm: 'down', notResponding: true })).toBe('Not responding');
    expect(now({ slurm: 'down' }, llm)).toBe('');
  });

  it('names the first failed check of a host in error', () => {
    expect(now({ fed: 'error', failed: [KERNEL, 'ssh'] }, llm)).toBe('Kernel errors (dmesg)');
  });

  it('names the failed check of a node down with no reason', () => {
    expect(now({ slurm: 'down', failed: [KERNEL] })).toBe('Kernel errors (dmesg)');
  });

  it('says that an error waits for an acknowledge, once no check fails', () => {
    expect(now({ fed: 'error', latched: true }, llm)).toBe('Error not acknowledged');
    expect(now({ fed: 'error', latched: true, failed: [KERNEL] })).toBe('Kernel errors (dmesg)');
  });

  it('says that the BMC is in error of a host that Operation alone calls in error', () => {
    const bmc = { fed: 'error', packs: { supervision: 'ok', operation: 'error' } } as const;
    expect(now(bmc, llm)).toBe('BMC error');
    expect(now(bmc, [])).toBe('BMC error');
    expect(now({ ...bmc, latched: true }, llm)).toBe('Error not acknowledged');
  });

  it('names the first check of a drain by Supervision for two', () => {
    const drained = { slurm: 'drain', slurmReason: `supervision: ${KERNEL}, ssh` } as const;
    expect(now(drained)).toBe('Kernel errors (dmesg)');
  });

  it('says the same words of a drain by Supervision', () => {
    const drained = { slurm: 'drain', slurmReason: `supervision: ${KERNEL}` } as const;
    expect(now(drained)).toBe('Kernel errors (dmesg)');
  });

  it('says why Slurm holds a host in maintenance', () => {
    const maintained = {
      packs: { supervision: 'maintenance', slurm: 'maintenance' },
      slurm: 'drain',
      slurmReason: '[jdoe] GPU firmware update',
    } as const;
    expect(now(maintained, llm)).toBe('GPU firmware update');
  });

  it('says what a host in production runs', () => {
    expect(now({ slurm: 'alloc' }, llm)).toBe('train_llm');
    expect(now({ slurm: 'mix' }, three)).toBe('3 jobs');
    expect(now({})).toBe('no job');
  });

  it('says nothing while the jobs are not known, and of a fine host out of Slurm', () => {
    expect(now({}, null)).toBe('');
    expect(now({ slurm: null })).toBe('');
  });
});
