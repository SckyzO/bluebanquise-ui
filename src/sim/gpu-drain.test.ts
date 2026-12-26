import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSimulatorSource } from './index';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

it('the training job of g042 runs on while the node drains, until the power reset ends it', () => {
  const source = createSimulatorSource();
  const unsubscribe = source.subscribe(() => {});
  source.director.select('gpu');
  const step = (n: number) => {
    for (let i = 0; i < n; i++) {
      source.director.next();
      vi.advanceTimersByTime(20_000);
    }
  };
  const g042 = () => source.getSnapshot().hosts.find((h) => h.name === 'g042')!;
  const job = () => {
    const { running, pending } = source.getSnapshot().jobs;
    return {
      running: running.find((j) => j.id === 48107)?.nodes,
      pending: pending.some((j) => j.id === 48107),
    };
  };

  step(4);
  expect(g042().slurm).toBe('drain');
  expect(job()).toEqual({ running: 'g042', pending: false });
  step(1);
  expect(job()).toEqual({ running: 'g042', pending: false });
  step(1);
  expect(g042().slurm).toBe('drain');
  expect(job()).toEqual({ running: undefined, pending: false });
  unsubscribe();
}, 20_000);
