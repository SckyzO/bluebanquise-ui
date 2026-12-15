import { describe, expect, it, vi } from 'vitest';
import type { SlurmJob } from '../../data/model';
import * as nodeset from '../../data/nodeset';
import { createJobsOn } from './jobsOn';

vi.mock('../../data/nodeset', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../data/nodeset')>();
  return { ...actual, expand: vi.fn(actual.expand) };
});

const job = (id: number, nodes: string, start: number): SlurmJob => ({
  id,
  name: `j${id}`,
  user: 'u',
  account: 'a',
  partition: 'p',
  nodes,
  cpus: 1,
  start,
  submit: start,
  reason: '',
});

describe('createJobsOn', () => {
  it('finds a job of c[016-018] on c017, newest start first', () => {
    const jobsOn = createJobsOn();
    const running = [job(1, 'c[016-018]', 100), job(2, 'c020', 300), job(3, 'c017', 200)];
    expect(jobsOn(running, 'c017').map((j) => j.id)).toEqual([3, 1]);
    expect(jobsOn(running, 'c019')).toEqual([]);
  });

  it('expands each job once across calls', () => {
    const spy = vi.mocked(nodeset.expand);
    spy.mockClear();
    const jobsOn = createJobsOn();
    const running = [job(1, 'c[016-018]', 100), job(2, 'c020', 300)];
    jobsOn(running, 'c017');
    jobsOn(running, 'c020');
    jobsOn(running, 'c001');
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('forgets a job once it is no longer running: what it keeps is bounded by the list', () => {
    const spy = vi.mocked(nodeset.expand);
    spy.mockClear();
    const jobsOn = createJobsOn();
    const a = job(1, 'c[016-018]', 100);
    const b = job(2, 'c020', 300);
    jobsOn([a, b], 'c017');
    jobsOn([b], 'c017');
    // Job 1 left the list: seen again, it is expanded again.
    expect(jobsOn([a, b], 'c017').map((j) => j.id)).toEqual([1]);
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it('skips a job whose node set is malformed, and does not throw', () => {
    const jobsOn = createJobsOn();
    const running = [job(1, 'c[016-', 100), job(2, 'c017', 200)];
    expect(jobsOn(running, 'c017').map((j) => j.id)).toEqual([2]);
    expect(jobsOn(running, 'c017').map((j) => j.id)).toEqual([2]);
  });
});
