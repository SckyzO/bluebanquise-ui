import { describe, expect, it } from 'vitest';
import type { InventoryHost } from '../model';
import type { PromQueryRangeResponse, SummaryV1, WireBundle } from '../wire';
import { fromWire } from './index';

describe('fromWire', () => {
  const T = 1_794_746_790;
  const inventoryHost = (name: string): InventoryHost => ({
    name,
    group: 'fn_compute',
    hw: 'hw_x',
    os: 'os_y',
    rack: 'r01',
    ip: '10.10.0.1',
    ibIp: null,
    bmcIp: '10.30.0.1',
    probes: [],
  });
  const contractHost = (state: SummaryV1['cluster']['state'], text: string) => ({
    state,
    text,
    url: 'hosts/x',
    as_of: T,
  });
  const pack = (name: string, hosts: SummaryV1['hosts']): SummaryV1 => ({
    contract: 1,
    pack: name,
    version: '1.0.0',
    as_of: T,
    refresh: 30,
    cluster: { state: 'ok', text: `${name} text` },
    hosts,
  });
  const matrix = (name: string, values: [number, string][]): PromQueryRangeResponse => ({
    status: 'success',
    data: { resultType: 'matrix', result: [{ metric: { __name__: name }, values }] },
  });
  const wire: WireBundle = {
    slurmHosts: {
      hosts: [
        {
          host: 'a',
          group: 'fn_compute',
          slurm_state: 'mixed',
          reason: '',
          reason_time: '',
          partitions: ['cpu', 'debug'],
          state: 'ok',
          text: 'mixed',
          drained: false,
          as_of: T,
        },
      ],
      counts: { ok: 0, error: 0, maintenance: 0, unknown: 0 },
      cpus: { allocated: 0, idle: 0, other: 0, total: 0 },
      jobs: { running: 0, pending: 0 },
      as_of: T,
      error: null,
      refresh: 30,
    },
    summaries: [
      pack('supervision', {
        a: contractHost('ok', 'ok'),
        b: contractHost('ok', 'ok'),
        c: contractHost('maintenance', 'maintenance'),
      }),
      pack('operation', {
        a: contractHost('ok', 'on'),
        b: contractHost('ok', 'off'),
        c: contractHost('error', 'BMC error: Redfish timeout after 10 s'),
      }),
      pack('slurm', {
        a: contractHost('ok', 'mixed'),
        b: contractHost('error', 'down* (not responding): Not responding'),
        c: contractHost('maintenance', 'draining: [jdoe] DIMM swap'),
      }),
    ],
    supervisionHosts: {
      hosts: [
        {
          host: 'a',
          group: 'fn_compute',
          state: 'error',
          latched: false,
          maintenance: false,
          last_probe: '2026-11-15T09:26:00Z',
          failed: ['ssh', 'ssh_check_dmesg_errors'],
        },
        {
          host: 'c',
          group: 'fn_compute',
          state: 'maintenance',
          latched: true,
          maintenance: true,
          last_probe: null,
          failed: [],
        },
      ],
      counts: { ok: 2, error: 0, maintenance: 1, unknown: 0 },
    },
    alerts: [],
    silences: [],
    pending: { status: 'success', data: { alerts: [] } },
    logs: { status: 'success', data: { resultType: 'streams', result: [] } },
    metrics: {
      cpuAllocRatio: matrix('cluster:slurm_cpus_alloc:ratio', [[T, '0.5']]),
      gpuAllocRatio: matrix('cluster:slurm_gpus_alloc:ratio', []),
    },
    jobs: { jobs: [] },
    audit: { status: 'success', data: { resultType: 'streams', result: [] } },
    supervisionEvents: {},
    packJobs: { supervision: [], operation: [], slurm: [] },
  };
  const inventory = ['a', 'b', 'c', 'd'].map(inventoryHost);
  const snapshot = fromWire(wire, inventory, T * 1000, 1);
  const at = (name: string) => snapshot.hosts.find((h) => h.name === name)!;

  it('keeps the failed checks of a host', () => {
    // In the pack's order, as the wire gives them; none for a host Supervision does not list.
    expect(at('a').failed).toEqual(['ssh', 'ssh_check_dmesg_errors']);
    expect(at('c').failed).toEqual([]);
    expect(at('d').failed).toEqual([]);
  });

  it('reads the power state from the Operation text', () => {
    expect(at('a').power).toBe('on');
    expect(at('b').power).toBe('off');
    expect(at('c').power).toBe('bmc');
  });

  it('reads the Slurm state from the Slurm text', () => {
    expect(at('a').slurm).toBe('mix');
    expect(at('b').slurm).toBe('down');
    expect(at('c').slurm).toBe('drain');
  });

  it('gives a Slurm node its partitions and any other host none', () => {
    expect(at('a').partitions).toEqual(['cpu', 'debug']);
    expect(at('b').partitions).toEqual([]);
    expect(at('d').partitions).toEqual([]);
  });

  it('carries the hardware and OS groups of the inventory', () => {
    expect(at('a')).toMatchObject({ hw: 'hw_x', os: 'os_y' });
  });

  it('flags a latched error under maintenance', () => {
    expect(at('c')).toMatchObject({ latched: true, fed: 'maintenance', hiddenError: true });
  });

  it('keeps a host no pack lists, as unknown and not a Slurm node', () => {
    expect(at('d')).toMatchObject({
      packs: {},
      fed: 'unknown',
      power: 'unknown',
      slurm: null,
      latched: false,
      group: 'fn_compute',
      rack: 'r01',
    });
  });

  it('gives one tile per source', () => {
    expect(snapshot.sources.slurm).toEqual({
      state: 'ok',
      text: 'slurm text',
      version: '1.0.0',
      asOf: T * 1000,
      refresh: 30,
    });
    expect(snapshot.sources.alertmanager).toEqual({
      state: 'ok',
      text: '0 firing',
      version: null,
      asOf: T * 1000,
      refresh: 1,
    });
  });

  it('gives unknown tiles for a pack that did not answer', () => {
    const empty = fromWire({ ...wire, summaries: [] }, inventory, T * 1000, 1);
    expect(empty.sources.operation).toMatchObject({ state: 'unknown', version: null });
  });

  it('reads the cluster metrics, an empty series for a query that found nothing', () => {
    const { metrics } = fromWire(wire, inventory, T * 1000, 1);
    expect(metrics.cpuAllocRatio).toEqual({
      name: 'cluster:slurm_cpus_alloc:ratio',
      points: [{ t: T * 1000, v: 0.5 }],
    });
    expect(metrics.gpuAllocRatio).toEqual({ name: 'cluster:slurm_gpus_alloc:ratio', points: [] });
  });

  it('drops the NaN samples of a GPU ratio on a cluster with no GPU, as an empty series', () => {
    // slurm_gpus_total is 0: the ratio is 0 / 0, and Prometheus answers "NaN" samples.
    const nan = matrix('', [
      [T, 'NaN'],
      [T + 5, 'NaN'],
    ]);
    const { metrics } = fromWire(
      { ...wire, metrics: { ...wire.metrics, gpuAllocRatio: nan } },
      inventory,
      T * 1000,
      1
    );
    expect(metrics.gpuAllocRatio.points).toEqual([]);
  });

  it('reads a series whose result carries no __name__, as an expression answers', () => {
    const bare: PromQueryRangeResponse = {
      status: 'success',
      data: { resultType: 'matrix', result: [{ metric: {}, values: [[T, '0.5']] }] },
    };
    const { metrics } = fromWire(
      { ...wire, metrics: { ...wire.metrics, gpuAllocRatio: bare } },
      inventory,
      T * 1000,
      1
    );
    expect(metrics.gpuAllocRatio).toEqual({ name: '', points: [{ t: T * 1000, v: 0.5 }] });
  });
});
