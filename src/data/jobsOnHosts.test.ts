import { describe, expect, it } from 'vitest';
import { jobsByHost, jobsOnHosts } from './jobsOnHosts';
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

describe('jobsByHost', () => {
  const ids = (jobs: SlurmJob[] | undefined) => jobs?.map((j) => j.id);
  const at = (id: number, nodes: string, start: number | null): SlurmJob => ({
    ...job(id, 'alice', nodes),
    start,
  });

  it('gives each host its jobs, the newest start first', () => {
    const byHost = jobsByHost([
      at(1, 'c[001-002]', 10),
      at(2, 'c001', 30),
      at(3, 'c[001,003]', null),
      at(4, 'c001', 20),
    ]);
    expect(ids(byHost.get('c001'))).toEqual([2, 4, 1, 3]);
    expect(ids(byHost.get('c002'))).toEqual([1]);
    expect(ids(byHost.get('c003'))).toEqual([3]);
    expect(byHost.get('c004')).toBeUndefined();
  });

  it('skips a job whose node set does not read', () => {
    const byHost = jobsByHost([at(1, 'c[001', 10), at(2, 'c001', 5)]);
    expect([...byHost.keys()]).toEqual(['c001']);
    expect(ids(byHost.get('c001'))).toEqual([2]);
  });
});
