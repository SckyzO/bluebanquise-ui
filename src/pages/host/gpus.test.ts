import { describe, expect, it } from 'vitest';
import type { GpuSeries, HostGpu, ProbeConfig } from '../../data/model';
import {
  alignGpuSeries,
  gpuColor,
  gpuTempThreshold,
  gpuTotalsRow,
  gpusInTrouble,
  hostHasGpus,
  modelsText,
  shortModel,
  xidText,
} from './gpus';

function gpu(index: number, over: Partial<HostGpu> = {}): HostGpu {
  return {
    index,
    model: 'NVIDIA H100 80GB HBM3',
    busId: `0000:0${index}:00.0`,
    temperature: 40,
    memoryTemperature: 50,
    utilization: 10,
    memoryUsedBytes: 1e9,
    memoryCapacityBytes: 80e9,
    powerW: 100,
    smClockMHz: 1500,
    xid: 0,
    pcieReplays: 0,
    energyKWh: 1,
    ...over,
  };
}

const setting = <T>(value: T) => ({ value, group: 'fn_gpu', overrides: [] });

/** A configuration with these probes and nothing else. */
const config = (probes: ProbeConfig['probes']): ProbeConfig => ({
  groups: [],
  probes,
  gate: true,
  driftCheck: setting(false),
  onFail: null,
  sshUser: setting('root'),
});

const probe = (args: string): ProbeConfig =>
  config([{ id: 'ssh_check_gpu_nvidia', args: setting(args) }]);

describe('gpuTempThreshold', () => {
  it('reads the first token of the probe args', () => {
    expect(gpuTempThreshold(probe('85'))).toBe(85);
    expect(gpuTempThreshold(probe('90 extra'))).toBe(90);
  });
  it('falls back to the check default on empty args', () => {
    expect(gpuTempThreshold(probe(''))).toBe(85);
  });
  it('is null for a token that is not a number, or no probe', () => {
    expect(gpuTempThreshold(probe('hot'))).toBeNull();
    expect(gpuTempThreshold(config([]))).toBeNull();
  });
  it('gives the merged value when a later group overrides 85 with 80', () => {
    const merged = config([
      {
        id: 'ssh_check_gpu_nvidia',
        args: {
          value: '80',
          group: 'rack_g03',
          overrides: [
            { group: 'fn_gpu', value: '85' },
            { group: 'hw_x', value: '90' },
          ],
        },
      },
    ]);
    expect(gpuTempThreshold(merged)).toBe(80);
  });
});

describe('gpusInTrouble', () => {
  const gpus = (over: Partial<HostGpu>) => [gpu(0), gpu(1), gpu(2, over)];
  it('counts a set Xid', () => {
    expect(gpusInTrouble(gpus({ xid: 79 }), 85)).toEqual([2]);
  });
  it('counts a whole degree over the threshold', () => {
    expect(gpusInTrouble(gpus({ temperature: 86 }), 85)).toEqual([2]);
    expect(gpusInTrouble(gpus({ temperature: 85.4 }), 85)).toEqual([]);
  });
  it('looks only at Xids with no threshold', () => {
    expect(gpusInTrouble(gpus({ temperature: 99 }), null)).toEqual([]);
    expect(gpusInTrouble(gpus({ xid: 79 }), null)).toEqual([2]);
  });
});

describe('shortModel', () => {
  it('drops the vendor and the memory size', () => {
    expect(shortModel('NVIDIA H100 80GB HBM3')).toBe('H100');
    expect(shortModel('NVIDIA A100-SXM4-80GB')).toBe('A100-SXM4');
    expect(shortModel('NVIDIA L40S')).toBe('L40S');
  });
});

describe('modelsText', () => {
  it('counts one model', () => {
    const four = Array<string>(4).fill('NVIDIA H100 80GB HBM3');
    expect(modelsText(four, false)).toBe('4 × NVIDIA H100 80GB HBM3');
    expect(modelsText(four, true)).toBe('4 × H100');
  });
  it('lists the models in the order of their first GPU', () => {
    expect(modelsText(['A', 'A', 'B', 'B'], false)).toBe('2 × A · 2 × B');
    expect(modelsText(['B', 'A', 'B'], false)).toBe('2 × B · 1 × A');
    expect(modelsText([], false)).toBe('');
  });
});

describe('xidText', () => {
  it('says the meaning of a known Xid', () => {
    expect(xidText(79)).toBe('Xid 79 · fallen off the bus');
  });
  it('says only the number of an unknown one', () => {
    expect(xidText(7)).toBe('Xid 7');
  });
});

describe('gpuTotalsRow', () => {
  it('skips nulls in every sum and average', () => {
    const row = gpuTotalsRow(
      [
        gpu(0, { powerW: null, temperature: null, utilization: 20 }),
        gpu(1, { powerW: 300, temperature: 70, utilization: 40 }),
      ],
      undefined
    );
    expect(row).toEqual({
      count: 2,
      maxTemp: 70,
      avgUtil: 30,
      usedBytes: 2e9,
      capacityBytes: 160e9,
      powerW: 300,
      pcieReplays: 0,
      energyKWh: 2,
    });
    // toEqual takes a key set to undefined for a missing one: say it apart.
    expect(row.bmcW).toBeUndefined();
  });
  it('has a null max and average over no value, and keeps the BMC power', () => {
    const row = gpuTotalsRow([gpu(0, { temperature: null, utilization: null })], 1200);
    expect(row.maxTemp).toBeNull();
    expect(row.avgUtil).toBeNull();
    expect(row.bmcW).toBe(1200);
  });
  it('has a null sum over no value, not 0', () => {
    const none = {
      memoryUsedBytes: null,
      memoryCapacityBytes: null,
      powerW: null,
      pcieReplays: null,
      energyKWh: null,
    };
    const sums = {
      usedBytes: null,
      capacityBytes: null,
      powerW: null,
      pcieReplays: null,
      energyKWh: null,
    };
    expect(gpuTotalsRow([gpu(0, none), gpu(1, none)], 1200)).toMatchObject({ count: 2, ...sums });
    expect(gpuTotalsRow([], undefined)).toMatchObject({ count: 0, ...sums });
    // One GPU with a sample is enough for a sum.
    expect(gpuTotalsRow([gpu(0, none), gpu(1, { powerW: 300 })], undefined).powerW).toBe(300);
  });
});

describe('alignGpuSeries', () => {
  const s = (gpuIndex: number, points: [number, number][]): GpuSeries => ({
    gpu: gpuIndex,
    series: { name: '', points: points.map(([t, v]) => ({ t, v })) },
  });
  it('leaves a hole for a time a GPU lacks', () => {
    const out = alignGpuSeries(
      [
        s(0, [
          [1, 10],
          [2, 20],
        ]),
        s(1, [[1, 5]]),
      ],
      (v) => v
    );
    expect(out.times).toEqual([1, 2]);
    expect(out.lines[0]).toEqual({ gpu: 0, data: [10, 20] });
    expect(out.lines[1].data[1]).toBeUndefined();
    expect(1 in out.lines[1].data).toBe(false);
  });
  it('converts the unit and leaves out a GPU with no point', () => {
    const out = alignGpuSeries([s(0, [[1, 2e9]]), s(1, [])], (v) => v / 1e9);
    expect(out.lines).toEqual([{ gpu: 0, data: [2] }]);
  });
});

describe('gpuColor', () => {
  it('picks the Cosmos chart colour by GPU index', () => {
    expect(gpuColor(0)).toBe('var(--color-brand-500, #465fff)');
    expect(gpuColor(2)).toBe('var(--color-chart-3, #8b5cf6)');
  });
});

describe('hostHasGpus', () => {
  it('is true when the inventory lists one or a GPU answers', () => {
    expect(hostHasGpus(['H100'], null)).toBe(true);
    expect(hostHasGpus([], [gpu(0)])).toBe(true);
    expect(hostHasGpus(undefined, [gpu(0)])).toBe(true);
  });
  it('is false with neither', () => {
    expect(hostHasGpus([], [])).toBe(false);
    expect(hostHasGpus(undefined, null)).toBe(false);
  });
});
