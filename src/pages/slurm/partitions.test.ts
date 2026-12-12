import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../../data/model';
import { createSimulatorSource } from '../../sim';
import { partitionRows } from './partitions';
import { SLURM_GROUPS } from './stats';

const snapshot = createSimulatorSource().getSnapshot();

// Slurm's data older than 3 refresh periods: normalize marks every host's Slurm pack unknown.
const stale: Snapshot = {
  ...snapshot,
  hosts: snapshot.hosts.map((h) => ({ ...h, packs: { ...h.packs, slurm: 'unknown' } })),
};

describe('partitionRows', () => {
  it('has one row per partition, in name order', () => {
    expect(partitionRows(snapshot).map((r) => r.name)).toEqual([
      'bigmem',
      'cpu',
      'debug',
      'gpu',
      'interactive',
      'preempt',
    ]);
  });

  it('counts a node in every partition it is in', () => {
    const rows = Object.fromEntries(partitionRows(snapshot).map((r) => [r.name, r.nodes]));
    expect(rows).toMatchObject({ preempt: 448, cpu: 384, gpu: 64, debug: 8 });
  });

  it('counts every node of a row under one state', () => {
    for (const row of partitionRows(snapshot)) {
      expect(row.states.some((s) => s.key === 'none')).toBe(false);
      expect(row.states.reduce((sum, s) => sum + s.count, 0)).toBe(row.nodes);
    }
  });

  it('never counts stale data as a state', () => {
    for (const row of partitionRows(stale)) {
      const counts = Object.fromEntries(row.states.map((s) => [s.key, s.count]));
      expect(counts.unknown).toBe(row.nodes);
      expect(row.states.filter((s) => s.key !== 'unknown').every((s) => s.count === 0)).toBe(true);
    }
  });
});

describe('SLURM_GROUPS', () => {
  it('is the groups that hold a Slurm node', () => {
    const expected = new Set(snapshot.hosts.filter((h) => h.slurm !== null).map((h) => h.group));
    expect(new Set(SLURM_GROUPS)).toEqual(expected);
    expect(SLURM_GROUPS.length).toBe(expected.size);
  });
});
