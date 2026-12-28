import { describe, expect, it } from 'vitest';
import slurmrestdJobs from '../fixtures/slurmrestd-jobs.json';
import type { SlurmrestdJobs } from '../wire';
import { fromSlurmrestd, jobListOf } from './slurmrestd';

const jobs = slurmrestdJobs as SlurmrestdJobs;

describe('jobListOf', () => {
  it.each([
    [['RUNNING'], 'running'],
    [['PENDING'], 'pending'],
    [['PENDING', 'REQUEUED'], 'pending'],
    [['COMPLETED'], null],
    [['COMPLETED', 'COMPLETING'], null],
  ])('%j is in the list %s', (states, list) => {
    expect(jobListOf(states)).toBe(list);
  });
});

describe('fromSlurmrestd', () => {
  it('splits running and pending jobs, keeps their order and drops the others', () => {
    const { running, pending } = fromSlurmrestd(jobs);
    expect(running.map((j) => j.id)).toEqual([48107]);
    expect(pending.map((j) => j.id)).toEqual([48121, 48055]);
  });

  it('reads the fields of a running job, times in ms', () => {
    const [train] = fromSlurmrestd(jobs).running;
    expect(train).toEqual({
      id: 48107,
      name: 'train_llm',
      user: 'cnguyen',
      account: 'ai-lab',
      partition: 'gpu',
      nodes: 'g042',
      cpus: 96,
      start: 1_794_727_590_000,
      submit: 1_794_727_500_000,
      reason: 'None',
    });
  });

  it('a start time that is unset or 0 is null', () => {
    const [resources, requeued] = fromSlurmrestd(jobs).pending;
    expect(resources.start).toBeNull();
    expect(requeued.start).toBeNull();
    expect(requeued.reason).toBe('Requeued');
    expect(requeued.submit).toBe(1_794_746_600_000);
  });
});
