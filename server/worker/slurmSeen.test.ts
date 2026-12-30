import { expect, it } from 'vitest';
import type { Reads, Writes } from '../db/repository';
import type { Lease } from './lease';
import { createSlurmSeenStep } from './slurmSeen';

const NOW = 1_766_000_000_000;
const HOUR = 3_600_000;

/** The step, over a store that keeps the time in memory. */
function setup(stored: number | null = null) {
  const site = { answeredAt: null as number | null, stored, written: [] as number[], fails: false };
  const rows = {
    slurmSeen: async () => site.stored,
    async setSlurmSeen(at: number) {
      if (site.fails) throw new Error('no');
      site.stored = at;
      site.written.push(at);
    },
  } as unknown as Reads & Writes;
  const asLeader: Lease['asLeader'] = (work) => work(rows);
  const create = () =>
    createSlurmSeenStep({ lease: { asLeader }, answeredAt: () => site.answeredAt });
  return { site, create, step: create() };
}

it('writes when Slurm answered, once an hour at most', async () => {
  const { site, step } = setup();
  await step(null);
  expect(site.written).toEqual([]);
  for (const at of [NOW, NOW + 30_000, NOW + HOUR - 1, NOW + HOUR, NOW + 2 * HOUR - 1]) {
    site.answeredAt = at;
    await step(null);
  }
  expect(site.written).toEqual([NOW, NOW + HOUR]);
});

it('nor does a server that has just started write within the hour', async () => {
  const { site, create } = setup(NOW);
  for (const at of [NOW + HOUR - 1, NOW + HOUR]) {
    site.answeredAt = at;
    await create()(null);
  }
  expect(site.written).toEqual([NOW + HOUR]);
});

it('writes over a time that a clock an hour ahead has left', async () => {
  const { site, create } = setup(NOW + HOUR - 1);
  site.answeredAt = NOW;
  await create()(null);
  expect(site.written).toEqual([]);
  site.stored = NOW + HOUR;
  await create()(null);
  expect(site.written).toEqual([NOW]);
});

it('a write that failed is made again', async () => {
  const { site, step } = setup();
  site.answeredAt = NOW;
  site.fails = true;
  await expect(step(null)).rejects.toThrow('no');
  site.fails = false;
  await step(null);
  expect(site.written).toEqual([NOW]);
});
