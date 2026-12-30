import { describe, expect, it } from 'vitest';
import type { SlurmJob } from '../../data/model';
import { waitingBy, waitingIn } from './waiting';

const job = (over: Partial<SlurmJob>, id = 1): SlurmJob => ({
  id,
  name: 'train',
  user: 'jdoe',
  account: 'ml',
  partition: 'cpu',
  nodes: '',
  cpus: 1,
  start: null,
  submit: null,
  reason: 'Priority',
  ...over,
});
/** `count` jobs of each user. */
const jobsOf = (users: Record<string, number>) =>
  Object.entries(users).flatMap(([user, count]) =>
    Array.from({ length: count }, () => job({ user }))
  );

describe('waitingBy', () => {
  it('gives the six with the most jobs, then says how many more there are', () => {
    const pending = jobsOf({ a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, g: 7, h: 8 });
    expect(waitingBy(pending, 'user')).toEqual({
      first: [
        { name: 'h', jobs: 8 },
        { name: 'g', jobs: 7 },
        { name: 'f', jobs: 6 },
        { name: 'e', jobs: 5 },
        { name: 'd', jobs: 4 },
        { name: 'c', jobs: 3 },
      ],
      more: 2,
    });
  });

  it('goes by name for as many jobs, and has no more up to six', () => {
    const { first, more } = waitingBy(jobsOf({ f: 1, b: 1, d: 1, a: 1, e: 1, c: 2 }), 'user');
    expect(first.map((e) => e.name)).toEqual(['c', 'a', 'b', 'd', 'e', 'f']);
    expect(more).toBe(0);
  });

  it('counts a job of two partitions in both, once in each', () => {
    const pending = [job({ partition: 'cpu,gpu' }), job({ partition: 'gpu, gpu' })];
    expect(waitingBy(pending, 'partition').first).toEqual([
      { name: 'gpu', jobs: 2 },
      { name: 'cpu', jobs: 1 },
    ]);
    expect(waitingIn(pending)).toEqual(
      new Map([
        ['cpu', 1],
        ['gpu', 2],
      ])
    );
  });

  it('counts a job with no reason under None, as one whose reason Slurm calls so', () => {
    expect(waitingBy([job({ reason: '' }), job({ reason: 'None' })], 'reason').first).toEqual([
      { name: 'None', jobs: 2 },
    ]);
  });

  it('keeps a long reason whole', () => {
    const reason = 'x'.repeat(200);
    expect(waitingBy([job({ reason })], 'reason').first).toEqual([{ name: reason, jobs: 1 }]);
  });

  it('is empty when no job waits', () => {
    expect(waitingBy([], 'reason')).toEqual({ first: [], more: 0 });
  });
});
