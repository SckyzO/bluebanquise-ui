import { describe, expect, it } from 'vitest';
import type { SlurmJob } from '../../../data/model';
import { queueOf } from './queue';

const job = (partition: string, reason = '', submit: number | null = null): SlurmJob => ({
  ...{ id: 1, name: 'train', user: 'jdoe', account: 'ml', nodes: '', cpus: 1, start: null },
  partition,
  reason,
  submit,
});

describe('queueOf', () => {
  it('counts the jobs by reason and by partition, with the oldest of each', () => {
    const running = [job('cpu'), job('cpu'), job('gpu')];
    const pending = [
      job('cpu', 'Resources', 50),
      job('gpu', 'Priority', 30),
      job('cpu', 'Priority', 20),
      job('cpu', 'Priority', 40),
    ];
    expect(queueOf({ running, pending })).toEqual({
      waiting: 4,
      oldest: 20,
      reasons: [
        { name: 'Priority', jobs: 3, oldest: 20 },
        { name: 'Resources', jobs: 1, oldest: 50 },
      ],
      partitions: [
        {
          name: 'cpu',
          running: 2,
          waiting: 3,
          oldest: 20,
          // In the order of all the reasons, so that the colors line up.
          reasons: [
            { name: 'Priority', jobs: 2, oldest: 20 },
            { name: 'Resources', jobs: 1, oldest: 50 },
          ],
        },
        {
          name: 'gpu',
          running: 1,
          waiting: 1,
          oldest: 30,
          reasons: [{ name: 'Priority', jobs: 1, oldest: 30 }],
        },
      ],
    });
  });

  it('puts the partition where the most wait first, then by name, those with no wait too', () => {
    const running = [job('viz'), job('debug')];
    const pending = [job('gpu', 'Priority'), job('cpu', 'Priority'), job('gpu', 'Priority')];
    const { partitions } = queueOf({ running, pending });
    expect(partitions.map(({ name, waiting }) => `${name} ${waiting}`)).toEqual([
      'gpu 2',
      'cpu 1',
      'debug 0',
      'viz 0',
    ]);
  });

  it('keeps the order of the reasons in a partition where another one leads', () => {
    const pending = [
      ...[job('cpu', 'Priority'), job('cpu', 'Priority'), job('cpu', 'Priority')],
      ...[job('gpu', 'Resources'), job('gpu', 'Resources'), job('gpu', 'Priority')],
    ];
    const gpu = queueOf({ running: [], pending }).partitions.find(({ name }) => name === 'gpu')!;
    expect(gpu.reasons.map(({ name }) => name)).toEqual(['Priority', 'Resources']);
  });

  it('counts a job for two partitions in both, and once in all', () => {
    const queue = queueOf({ running: [], pending: [job('cpu,gpu', 'Priority', 5)] });
    expect(queue).toMatchObject({ waiting: 1, oldest: 5, reasons: [{ jobs: 1 }] });
    expect(queue.partitions.map(({ name, waiting }) => [name, waiting])).toEqual([
      ['cpu', 1],
      ['gpu', 1],
    ]);
  });

  it('has no time for jobs with none, and calls a job that nothing holds None', () => {
    const queue = queueOf({ running: [], pending: [job('cpu'), job('cpu', 'Priority', 8)] });
    expect(queue.reasons).toEqual([
      { name: 'None', jobs: 1, oldest: null },
      { name: 'Priority', jobs: 1, oldest: 8 },
    ]);
    expect(queue.oldest).toBe(8);
  });
});
