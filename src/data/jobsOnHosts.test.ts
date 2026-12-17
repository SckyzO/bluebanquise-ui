import { describe, expect, it } from 'vitest';
import { jobsOnHosts } from './jobsOnHosts';
import type { SlurmJob } from './model';

const job = (id: number, user: string, nodes: string): SlurmJob => ({
  id,
  name: `job${id}`,
  user,
  account: 'proj',
  partition: 'cpu',
  nodes,
  cpus: 32,
  start: 0,
  submit: 0,
  reason: 'None',
});

describe('jobsOnHosts', () => {
  it('gives the running jobs with a node in the set, and their users once each, sorted', () => {
    const running = [
      job(1, 'hroux', 'c[001-004]'),
      job(2, 'alice', 'c010'),
      job(3, 'alice', 'c[003,020]'),
      job(4, 'bob', 'c[030-031]'),
    ];
    const { jobs, users } = jobsOnHosts(running, ['c003', 'c010']);
    expect(jobs.map((j) => j.id)).toEqual([1, 2, 3]);
    expect(users).toEqual(['alice', 'hroux']);
  });

  it('skips a job whose node set does not read', () => {
    const running = [job(1, 'hroux', 'c[001-'), job(2, 'alice', 'c001')];
    expect(jobsOnHosts(running, ['c001'])).toEqual({ jobs: [running[1]], users: ['alice'] });
  });

  it('is empty for no host', () => {
    expect(jobsOnHosts([job(1, 'hroux', 'c001')], [])).toEqual({ jobs: [], users: [] });
  });
});
