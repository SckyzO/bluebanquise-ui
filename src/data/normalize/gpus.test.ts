import { describe, expect, it } from 'vitest';
import type { GpuNowQuery, GpuNowWire, PromQueryRangeResponse, PromQueryResponse } from '../wire';
import { DEFAULT_ALERT_RULES } from '../hostOf';
import { fromGpuInventory, fromGpuNow, fromGpuRange } from './gpus';

const range = (
  results: { gpu?: string; values: [number, string][] }[]
): PromQueryRangeResponse => ({
  status: 'success',
  data: {
    resultType: 'matrix',
    result: results.map(({ gpu, values }) => ({
      metric: { instance: 'g042', ...(gpu === undefined ? {} : { gpu }) },
      values,
    })),
  },
});

const vector = (
  results: { gpu: string; value: string; modelName?: string; pci_bus_id?: string }[]
): PromQueryResponse => ({
  status: 'success',
  data: {
    resultType: 'vector',
    result: results.map(({ value, ...metric }) => ({ metric, value: [1000, value] })),
  },
});

const QUERIES: GpuNowQuery[] = [
  'temperature',
  'memoryTemperature',
  'utilization',
  'memoryUsed',
  'memoryCapacity',
  'power',
  'smClock',
  'xid',
  'pcieReplays',
  'energy',
];
const wire = (given: Partial<Record<GpuNowQuery, PromQueryResponse>>): GpuNowWire =>
  Object.fromEntries(QUERIES.map((q) => [q, given[q] ?? vector([])])) as GpuNowWire;

describe('fromGpuRange', () => {
  it('reads one series per GPU, by its gpu label', () => {
    const got = fromGpuRange(
      range([
        { gpu: '2', values: [[10, '2']] },
        { gpu: '0', values: [[10, '0']] },
        { gpu: '1', values: [[10, '1']] },
      ])
    );
    expect(got.map((g) => g.gpu)).toEqual([0, 1, 2]);
    expect(got.map((g) => g.series.points)).toEqual([
      [{ t: 10_000, v: 0 }],
      [{ t: 10_000, v: 1 }],
      [{ t: 10_000, v: 2 }],
    ]);
  });

  it('keeps the gpu label as the index', () => {
    const got = fromGpuRange(
      range([
        { gpu: '3', values: [] },
        { gpu: '0', values: [] },
        { gpu: '2', values: [] },
      ])
    );
    expect(got.map((g) => g.gpu)).toEqual([0, 2, 3]);
  });

  it('drops a result with no gpu label', () => {
    const got = fromGpuRange(
      range([
        { values: [[10, '1']] },
        { gpu: 'x', values: [[10, '1']] },
        { gpu: '1', values: [[10, '1']] },
      ])
    );
    expect(got.map((g) => g.gpu)).toEqual([1]);
  });
});

describe('fromGpuNow', () => {
  it('joins the now answers on gpu, model and bus id from the labels', () => {
    const labels = { modelName: 'NVIDIA H100 80GB HBM3' };
    const got = fromGpuNow(
      wire({
        temperature: vector([
          { gpu: '1', value: '61', ...labels, pci_bus_id: '00000000:81:00.0' },
          { gpu: '0', value: '58', ...labels, pci_bus_id: '00000000:41:00.0' },
        ]),
        utilization: vector([
          { gpu: '0', value: '95.5' },
          { gpu: '1', value: '0' },
        ]),
        memoryUsed: vector([{ gpu: '0', value: '65000000000' }]),
        memoryCapacity: vector([{ gpu: '0', value: '80000000000' }]),
        power: vector([{ gpu: '0', value: '640' }]),
        smClock: vector([{ gpu: '0', value: '1980' }]),
        xid: vector([{ gpu: '0', value: '79' }]),
        pcieReplays: vector([{ gpu: '0', value: '3' }]),
        energy: vector([{ gpu: '0', value: '0.25' }]),
      })
    );
    expect(got.map((g) => g.index)).toEqual([0, 1]);
    expect(got[0]).toEqual({
      index: 0,
      model: 'NVIDIA H100 80GB HBM3',
      busId: '00000000:41:00.0',
      temperature: 58,
      memoryTemperature: null,
      utilization: 95.5,
      memoryUsedBytes: 65e9,
      memoryCapacityBytes: 80e9,
      powerW: 640,
      smClockMHz: 1980,
      xid: 79,
      pcieReplays: 3,
      energyKWh: 0.25,
    });
    expect(got[1].busId).toBe('00000000:81:00.0');
    expect(got[1].utilization).toBe(0);
  });

  it('gives null for a GPU missing from one answer', () => {
    const got = fromGpuNow(
      wire({
        temperature: vector([
          { gpu: '0', value: '58' },
          { gpu: '3', value: 'NaN' },
        ]),
        power: vector([{ gpu: '0', value: '640' }]),
      })
    );
    const gpu3 = got.find((g) => g.index === 3)!;
    expect(gpu3.powerW).toBeNull();
    expect(gpu3.temperature).toBeNull();
  });

  it('gives no GPU for empty answers', () => {
    expect(fromGpuNow(wire({}))).toEqual([]);
  });

  // The increases of a table's range still hold the card that was there before.
  it.each([
    ['before', [0, 1]],
    ['after', [1, 0]],
  ])('keeps to the card that is there now when the old one comes %s it', (_, order) => {
    const now = { gpu: '0', modelName: 'NVIDIA H200', pci_bus_id: '00000000:41:00.0' };
    const old = { ...now, modelName: 'NVIDIA H100' };
    const both = (value: string, oldValue: string) => {
      const rows = [
        { ...old, value: oldValue },
        { ...now, value },
      ];
      return vector(order.map((i) => rows[i]!));
    };
    const got = fromGpuNow(
      wire({
        temperature: vector([{ ...now, value: '50' }]),
        pcieReplays: both('0', '7'),
        energy: both('0.1', '3'),
      })
    );
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({
      model: 'NVIDIA H200',
      temperature: 50,
      pcieReplays: 0,
      energyKWh: 0.1,
    });
  });

  it('gives no number of a card to another one', () => {
    const now = { gpu: '0', modelName: 'NVIDIA H200', pci_bus_id: '00000000:41:00.0' };
    const got = fromGpuNow(
      wire({
        temperature: vector([{ ...now, value: '50' }]),
        energy: vector([{ ...now, modelName: 'NVIDIA H100', value: '3' }]),
      })
    );
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ model: 'NVIDIA H200', energyKWh: null });
  });
});

describe('fromGpuInventory', () => {
  const answer = (...series: Record<string, string>[]): PromQueryResponse => ({
    status: 'success',
    data: {
      resultType: 'vector',
      result: series.map((metric) => ({ metric, value: [1000, '50'] })),
    },
  });
  const gpusOf = (known: string[] | null, ...series: Record<string, string>[]) =>
    Object.fromEntries(
      fromGpuInventory(answer(...series), DEFAULT_ALERT_RULES, known && new Set(known))
    );

  it('gives the models of each host in the order of its gpu labels', () => {
    expect(
      gpusOf(
        ['g001', 'g042'],
        { host: 'g042', gpu: '10', modelName: 'C' },
        { host: 'g042', gpu: '2', modelName: 'B' },
        { instance: 'g001:9400', gpu: '0', modelName: 'A' },
        { host: 'g042', gpu: '0', modelName: 'A' },
        { host: 'g042', modelName: 'no index' },
        { host: 'gone', gpu: '0', modelName: 'A' }
      )
    ).toEqual({ g042: ['A', 'B', 'C'], g001: ['A'] });
  });

  it('counts a GPU once, whatever its series: one per Slurm job of the week', () => {
    const gpu = { host: 'g042', gpu: '0', modelName: 'A' };
    expect(
      gpusOf(
        ['g042'],
        { ...gpu, hpc_job: '4711' },
        { ...gpu, hpc_job: '4712' },
        { ...gpu, gpu: '1' }
      )
    ).toEqual({ g042: ['A', 'A'] });
  });

  it('trusts the labels while the inventory has not answered', () => {
    expect(gpusOf(null, { instance: 'g042:9400', gpu: '0', modelName: 'A' })).toEqual({
      g042: ['A'],
    });
  });
});
