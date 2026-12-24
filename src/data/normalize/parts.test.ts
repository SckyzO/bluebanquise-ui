import { describe, expect, it } from 'vitest';
import { INVENTORY } from '../../sim/inventory';
import { serialize } from '../../sim/serialize';
import { createWorld } from '../../sim/world';
import type { FailureKind, ReadFailure } from '../model';
import { holds, NO_PART, partsOf } from './parts';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const wire = serialize(createWorld(NOW), NOW);

describe('partsOf', () => {
  it('gives each answer as it is, read now and with no failure', () => {
    const { summaries, metrics, inventory, packJobs, ...lists } = partsOf(
      wire,
      INVENTORY,
      NOW + 500
    );
    const read = (data: unknown) => ({ data, at: NOW + 500, failure: null });
    const { summaries: packs, metrics: series, packJobs: jobs, ...rest } = wire;
    expect(lists).toEqual(
      Object.fromEntries(Object.entries(rest).map(([key, data]) => [key, read(data)]))
    );
    expect(inventory.data).toBe(INVENTORY);
    expect(inventory).toEqual(read(INVENTORY));
    // The series are kept by answer: the answer itself, not a copy.
    expect(metrics.cpuAllocRatio.data).toBe(series.cpuAllocRatio);
    expect(metrics).toEqual({
      cpuAllocRatio: read(series.cpuAllocRatio),
      gpuAllocRatio: read(series.gpuAllocRatio),
    });
    expect(summaries).toEqual({
      supervision: read(packs[0]),
      operation: read(packs[1]),
      slurm: read(packs[2]),
    });
    expect(packJobs).toEqual({
      supervision: read(jobs.supervision),
      operation: read(jobs.operation),
      slurm: read(jobs.slurm),
    });
  });

  it('a pack with no summary in the bundle never answered', () => {
    const summaries = wire.summaries.filter((s) => s.pack !== 'slurm');
    const parts = partsOf({ ...wire, summaries }, INVENTORY, NOW);
    expect(parts.summaries.slurm).toEqual(NO_PART);
    expect(parts.summaries.operation.data?.pack).toBe('operation');
  });
});

describe('holds', () => {
  const failed = (kind: FailureKind, count: number): ReadFailure => ({
    kind,
    message: '',
    since: NOW,
    count,
    refusedLogin: false,
  });

  it('counts a tool that is down, or that cannot be read, from the second failure in a row', () => {
    for (const kind of ['down', 'unreadable'] as const) {
      expect(holds(failed(kind, 1))).toBe(false);
      expect(holds(failed(kind, 2))).toBe(true);
    }
  });

  it('counts a refusal, a wrong question and an absent route at once', () => {
    for (const kind of ['refused', 'rejected', 'absent'] as const) {
      expect(holds(failed(kind, 1))).toBe(true);
    }
  });

  it('is false with no failure', () => {
    expect(holds(null)).toBe(false);
  });
});
