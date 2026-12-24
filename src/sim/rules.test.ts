import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { renderPrometheus } from '../../lab/render/prometheus';
import { readReference } from '../../lab/render/reference';
import { liveSite } from '../live/fixtures/site';
import { lineOf, type LineMetric } from '../data/thresholds';
import { createSimulatorSource } from './index';
import { GROUPS, INVENTORY } from './inventory';
import { OUT_OF_MEMORY_USED } from './metrics';
import { targetLabels } from './rules';
import { nodeExporterMetrics } from './serialize/exporters';
import { createWorld } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const RANGE = 30 * 60_000;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
});

const site = (world = createWorld(NOW)) => {
  const source = createSimulatorSource(world);
  const rules = source.rules.get().data!;
  const lines = rules.flatMap((rule) => lineOf(rule) ?? []);
  const covered = (host: string, over = lines, end = NOW) =>
    source.queryCovered({ host, lines: over, rangeMs: RANGE, end });
  /** Which charts of the host have a line. */
  const chartsOf = async (host: string): Promise<LineMetric[]> => {
    const selectors = await covered(host);
    return [...new Set(lines.filter((l) => selectors.has(l.selector)).map((l) => l.metric))];
  };
  return { source, rules, lines, covered, chartsOf };
};

describe("the demo's rules", () => {
  it('are 14 names, each with a condition but HostInstanceFlapping', () => {
    const { rules } = site();
    expect(new Set(rules.map((r) => r.name)).size).toBe(14);
    expect(rules.filter((r) => r.condition === null).map((r) => r.name)).toEqual([
      'HostInstanceFlapping',
    ]);
    expect(rules.every((r) => r.error === null)).toBe(true);
  });

  it('have their severities and their delays', () => {
    const { rules } = site();
    expect(rules.map((r) => [r.name, r.severity, r.forMs / 1000, r.keepFiringMs / 1000])).toEqual([
      ['BlueBanquiseHostError', 'critical', 60, 0],
      ['NodeDown', 'critical', 15, 0],
      ['HostOutOfMemory', 'warning', 300, 0],
      ['HostOutOfMemory', 'critical', 300, 0],
      ['LustreOSTSpaceLow', 'warning', 600, 0],
      ['NodeBMCUnreachable', 'warning', 300, 0],
      ['NodeHighLoad', 'warning', 300, 600],
      ['SlurmNodesDrainedLong', 'info', 0, 0],
      ['NodeClockSkew', 'warning', 300, 0],
      ['GPUThermalThrottling', 'warning', 5, 0],
      ['GPUXidError', 'critical', 4, 0],
      ['HostOomKillsDetected', 'critical', 0, 0],
      ['HostPhysicalComponentTooHot', 'warning', 900, 0],
      ['HostPhysicalComponentTooHot', 'critical', 900, 0],
      ['HostInstanceFlapping', 'warning', 300, 0],
      ['HostSwapUsageHigh', 'warning', 300, 0],
      ['HostSwapUsageHigh', 'critical', 300, 0],
    ]);
  });

  it('have the temperature query of the production rules', () => {
    const production = readFileSync('lab/config/rules/prod/hwmon.yml', 'utf8');
    const hot = site().rules.filter((r) => r.name === 'HostPhysicalComponentTooHot');
    expect(hot).toHaveLength(2);
    for (const { query } of hot) expect(production).toContain(`expr: ${query}\n`);
  });

  it('draw two lines on memory and two on temperature', () => {
    expect(site().lines.map((l) => [l.metric, l.severity, l.at])).toEqual([
      ['memory', 'warning', 90],
      ['memory', 'critical', 95],
      ['temperature', 'warning', 75],
      ['temperature', 'critical', 85],
    ]);
  });

  it("have the demo's memory alert past the warning line, whose number it says, and not the critical", () => {
    const { source, rules, lines } = site();
    const [warning, critical] = lines.filter((l) => l.metric === 'memory').map((l) => l.at);
    expect(OUT_OF_MEMORY_USED).toBeGreaterThan(warning);
    expect(OUT_OF_MEMORY_USED).toBeLessThan(critical);
    const { value } = rules.find((r) => r.name === 'HostOutOfMemory')!.condition!;
    const alert = source.getSnapshot().alerts.find((a) => a.name === 'HostOutOfMemory')!;
    expect(alert.summary).toBe(`Memory available below ${value}% on mg1`);
  });

  it('are read as those of a live site', async () => {
    const live = liveSite().source;
    live.rules.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(live.rules.get().data).toEqual(site().rules);
  });

  it('are one object for a minute of the world, then a new one with its time', () => {
    const { source } = site();
    const first = source.rules.get();
    expect(first).toMatchObject({ at: NOW, failure: null });
    const heard = vi.fn();
    const leave = source.rules.subscribe(heard);
    vi.advanceTimersByTime(59_000);
    expect(source.rules.get()).toBe(first);
    vi.advanceTimersByTime(1_000);
    expect(heard).toHaveBeenCalled();
    const second = source.rules.get();
    expect(second).not.toBe(first);
    expect(second.at).toBe(NOW + 60_000);
    expect(source.rules.get()).toBe(second);
    leave();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('are read anew at once on refresh, which tells it', () => {
    const { source } = site();
    const heard = vi.fn();
    const leave = source.rules.subscribe(heard);
    vi.advanceTimersByTime(10_000);
    const first = source.rules.get();
    expect(first.at).toBe(NOW);
    heard.mockClear();
    source.rules.refresh();
    expect(heard).toHaveBeenCalledOnce();
    expect(source.rules.get()).toEqual({ data: first.data, at: NOW + 10_000, failure: null });
    leave();
  });

  it('do not take the snapshot away from a listener of both that leaves one', () => {
    const { source } = site();
    const heard = vi.fn();
    source.subscribe(heard);
    source.rules.subscribe(heard)();
    vi.advanceTimersByTime(1_000);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe('the hosts they cover', () => {
  it('are the 40 that are not compute nor GPU nodes, for the memory', async () => {
    const { chartsOf } = site();
    const withMemory: string[] = [];
    for (const { name } of INVENTORY) {
      if ((await chartsOf(name)).includes('memory')) withMemory.push(name);
    }
    expect(withMemory).toHaveLength(40);
    expect(withMemory).toEqual(expect.arrayContaining(['mg1', 'login1', 'svc1', 'io01']));
    expect(withMemory).not.toContain('c001');
    expect(withMemory).not.toContain('g001');
  }, 30_000);

  it('have the temperature of a compute node too', async () => {
    const { chartsOf } = site();
    expect(await chartsOf('c001')).toEqual(['temperature']);
    expect(await chartsOf('mg1')).toEqual(['memory', 'temperature']);
  });

  it('leave out a line whose chart has no point over the range', async () => {
    const world = createWorld(NOW);
    const { chartsOf, source } = site(world);
    world.metrics.hosts.fill(NaN);
    world.metrics.scales.set('temperature/mg1', null);
    const { points } = await source.queryRange({
      metric: 'temperature',
      host: 'mg1',
      start: NOW - RANGE,
      end: NOW,
      stepMs: 5_000,
    });
    expect(points).toEqual([]);
    expect(await chartsOf('mg1')).toEqual(['memory']);
  });

  it('are none with no line, and an unknown host rejects', async () => {
    const { covered } = site();
    expect(await covered('mg1', [])).toEqual(new Set());
    await expect(covered('zz9')).rejects.toThrow('zz9 is not in the inventory');
    await expect(covered('zz9', [])).rejects.toThrow('zz9 is not in the inventory');
  });
});

describe('targetLabels', () => {
  const w = createWorld(NOW);
  const { targets } = renderPrometheus(readReference('lab/reference/inventory/group_vars/all'), {
    groups: GROUPS,
    hosts: INVENTORY,
  });

  it.each(['mg1', 'login1', 'io01', 'svc1', 'c001', 'g001'])(
    "gives %s the labels of its target in the lab's Prometheus",
    (host) => {
      const { job, instance, ...labels } = targetLabels(
        w,
        host,
        'instance:node_memory_available:percent'
      );
      expect(targets.get(job!)).toContainEqual({ targets: [instance], labels });
    }
  );

  it('adds the labels of a sensor that the exporter gives, to the temperature alone', () => {
    const { chip, sensor } = targetLabels(w, 'c001', 'node_hwmon_temp_celsius');
    expect(nodeExporterMetrics(w, 'c001')).toContain(
      `node_hwmon_temp_celsius{chip="${chip}",sensor="${sensor}"}`
    );
    expect(targetLabels(w, 'c001', 'instance:node_memory_used:percent')).not.toHaveProperty('chip');
  });
});
