import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../../data/model';
import { createSimulatorSource } from '../../sim';
import { outShare, partitionRows } from './partitions';
import { slurmGroups } from './stats';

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

describe('outShare', () => {
  const [host] = snapshot.hosts;
  const shareOf = (states: (typeof host)['slurm'][], pack: 'ok' | 'unknown' = 'ok') => {
    const hosts = states.map((slurm, i) => ({
      ...host!,
      name: `n${i}`,
      slurm,
      partitions: ['x'],
      packs: { ...host!.packs, slurm: pack },
    }));
    return outShare(partitionRows({ ...snapshot, hosts })[0]!);
  };

  it('is the drained and the down nodes over all of them', () => {
    expect(shareOf(['drain', 'down', 'idle', 'resuming', 'alloc', 'mix', 'idle', 'idle'])).toBe(
      0.25
    );
    expect(shareOf(['idle'])).toBe(0);
    expect(shareOf(['down'])).toBe(1);
  });

  it('says none out from old data', () => {
    expect(shareOf(['drain', 'down'], 'unknown')).toBe(0);
  });
});

it('counts a node in a partition without a Slurm state as unknown', () => {
  const [host] = snapshot.hosts;
  const lone: Snapshot = {
    ...snapshot,
    hosts: [{ ...host, slurm: null, partitions: ['x'] }],
  };
  const [row] = partitionRows(lone);
  expect(row.name).toBe('x');
  expect(row.nodes).toBe(1);
  expect(row.states.find((s) => s.key === 'unknown')?.count).toBe(1);
  expect(row.states.reduce((sum, s) => sum + s.count, 0)).toBe(1);
});

describe('slurmGroups', () => {
  it('is the groups that hold a Slurm node, whatever they are called', () => {
    const [host] = snapshot.hosts;
    const hosts = [
      { ...host, name: 'a1', group: 'nodes_a', slurm: 'idle' as const, partitions: ['p'] },
      { ...host, name: 'i1', group: 'infra', slurm: null, partitions: [] },
      { ...host, name: 'a2', group: 'nodes_a', slurm: null, partitions: ['p'] },
    ];
    expect(slurmGroups({ ...snapshot, hosts })).toEqual(['nodes_a']);
  });

  it('names the groups of the simulated cluster', () => {
    expect(slurmGroups(snapshot)).toEqual(['fn_compute', 'fn_gpu']);
  });
});
