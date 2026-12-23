import { describe, expect, it } from 'vitest';
import { stepFor } from '../../data/range';
import { createWorld } from '../world';
import { clusterMetrics, rangeMatrix } from './metrics';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

describe('the metrics answers', () => {
  it('name no cluster expression: the answers of an expression carry no labels', () => {
    const w = createWorld(NOW);
    const wire = clusterMetrics(w);
    // The snapshot holds the two ratios only: the power and the count are asked as ranges.
    expect(Object.keys(wire).sort()).toEqual(['cpuAllocRatio', 'gpuAllocRatio']);
    for (const key of ['cpuAllocRatio', 'gpuAllocRatio'] as const) {
      expect(wire[key].data.result[0].metric).toEqual({});
      expect(wire[key].data.result[0].values.length).toBe(360);
    }
  });

  it('answers a range query on a cluster metric with no labels', () => {
    const w = createWorld(NOW);
    for (const metric of ['clusterPowerW', 'cpuAllocRatio', 'gpuAllocRatio'] as const) {
      const answer = rangeMatrix(w, {
        metric,
        start: NOW - 3_600_000,
        end: NOW,
        stepMs: stepFor(3_600_000),
      });
      expect(answer.data.result).toHaveLength(1);
      expect(answer.data.result[0].metric).toEqual({});
    }
  });

  it('names the series of a host metric, and the host in instance', () => {
    const w = createWorld(NOW);
    const names = {
      cpu: 'node_load1',
      memory: 'instance:node_memory_used:percent',
      temperature: 'node_hwmon_temp_celsius',
      powerW: 'ipmi_dcmi_power_consumption_watts',
    } as const;
    for (const metric of ['cpu', 'memory', 'temperature', 'powerW'] as const) {
      const q = { metric, host: 'c001', start: NOW - 1_800_000, end: NOW, stepMs: 5000 };
      const { result } = rangeMatrix(w, q).data;
      expect(result.map((r) => r.metric)).toEqual([{ __name__: names[metric], instance: 'c001' }]);
    }
  });
});
