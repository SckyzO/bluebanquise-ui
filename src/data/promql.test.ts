import { describe, expect, it } from 'vitest';
import { DEFAULT_ALERT_RULES, type HostRules } from './hostOf';
import { gpuNowQuery, gpuQuery, hostQuery, hostSeriesQuery } from './promql';
import type { GpuMetric, HostMetric } from './range';
import type { GpuNowQuery } from './wire';

const hostOnly: HostRules = { labels: ['host'], bmcName: '{host}-bmc' };
// A site where only `instance` names the host.
const noLabel: HostRules = { labels: [], bmcName: '{host}-bmc' };

describe('hostQuery', () => {
  it('asks for the host by each label that can name it, and gives one series', () => {
    expect(hostQuery('cpu', 'c017', DEFAULT_ALERT_RULES)).toBe(
      'max(node_load1{host="c017"} or node_load1{node="c017"} or node_load1{instance=~"c017(-bmc)?(:[0-9]+)?"})'
    );
  });

  it.each([
    ['cpu', 'max(node_load1{instance=~"c017(-bmc)?(:[0-9]+)?"})'],
    ['memory', 'max(instance:node_memory_used:percent{instance=~"c017(-bmc)?(:[0-9]+)?"})'],
    ['temperature', 'max(node_hwmon_temp_celsius{instance=~"c017(-bmc)?(:[0-9]+)?"})'],
    ['powerW', 'max(ipmi_dcmi_power_consumption_watts{instance=~"c017(-bmc)?(:[0-9]+)?"})'],
  ] as [HostMetric, string][])('has one branch for %s with no label but instance', (metric, q) => {
    expect(hostQuery(metric, 'c017', noLabel)).toBe(q);
  });

  it('escapes a dot in the regex, then the backslash in the string, and in the regex only', () => {
    expect(hostQuery('cpu', 'login.a', DEFAULT_ALERT_RULES)).toBe(
      'max(node_load1{host="login.a"} or node_load1{node="login.a"} or node_load1{instance=~"login\\\\.a(-bmc)?(:[0-9]+)?"})'
    );
  });

  it('keeps a quote and a backslash inside the string', () => {
    expect(hostQuery('cpu', String.raw`a"b\c`, hostOnly)).toBe(
      String.raw`max(node_load1{host="a\"b\\c"} or node_load1{instance=~"a\"b\\\\c(-bmc)?(:[0-9]+)?"})`
    );
  });

  it('reads instance once, as a regex, when the site lists it among its labels', () => {
    const rules: HostRules = { labels: ['instance', 'host'], bmcName: '{host}-bmc' };
    expect(hostQuery('cpu', 'c017', rules)).toBe(
      'max(node_load1{instance=~"c017(-bmc)?(:[0-9]+)?"} or node_load1{host="c017"})'
    );
  });
});

describe('gpuQuery', () => {
  it('gives one series per GPU, scaled outside the union', () => {
    expect(gpuQuery('gpuUtilization', 'g042', { labels: ['host'], bmcName: 'bmc-{host}' })).toBe(
      'max by (gpu) (DCGM_FI_DEV_GPU_UTIL_RATIO{host="g042"} or DCGM_FI_DEV_GPU_UTIL_RATIO{instance=~"(g042|bmc-g042)(:[0-9]+)?"}) * 100'
    );
  });

  it.each([
    ['gpuTemperature', 'DCGM_FI_DEV_GPU_TEMP_CELSIUS', ''],
    ['gpuMemoryTemperature', 'DCGM_FI_DEV_MEMORY_TEMP_CELSIUS', ''],
    ['gpuUtilization', 'DCGM_FI_DEV_GPU_UTIL_RATIO', ' * 100'],
    ['gpuMemoryUsed', 'DCGM_FI_DEV_FB_USED_BYTES', ''],
    ['gpuPowerW', 'DCGM_FI_DEV_BOARD_POWER_WATTS', ''],
    ['gpuSmClock', 'DCGM_FI_DEV_SM_CLOCK_HERTZ', ' / 1e6'],
  ] as [GpuMetric, string, string][])('asks %s of %s', (metric, name, scale) => {
    expect(gpuQuery(metric, 'g042', noLabel)).toBe(
      `max by (gpu) (${name}{instance=~"g042(-bmc)?(:[0-9]+)?"})${scale}`
    );
  });
});

describe('gpuNowQuery', () => {
  it('takes the increase of a counter in each branch, over the range', () => {
    expect(gpuNowQuery('energy', 'g042', hostOnly, 1_800_000)).toBe(
      'max by (gpu, modelName, pci_bus_id) (increase(DCGM_FI_DEV_GPU_ENERGY_JOULES_TOTAL{host="g042"}[1800s]) or increase(DCGM_FI_DEV_GPU_ENERGY_JOULES_TOTAL{instance=~"g042(-bmc)?(:[0-9]+)?"}[1800s])) / 3.6e6'
    );
  });

  const g042 = '{instance=~"g042(-bmc)?(:[0-9]+)?"}';
  it.each([
    ['temperature', `(DCGM_FI_DEV_GPU_TEMP_CELSIUS${g042})`],
    ['memoryTemperature', `(DCGM_FI_DEV_MEMORY_TEMP_CELSIUS${g042})`],
    ['utilization', `(DCGM_FI_DEV_GPU_UTIL_RATIO${g042}) * 100`],
    ['memoryUsed', `(DCGM_FI_DEV_FB_USED_BYTES${g042})`],
    ['memoryCapacity', `(DCGM_FI_DEV_FB_CAPACITY_BYTES${g042})`],
    ['power', `(DCGM_FI_DEV_BOARD_POWER_WATTS${g042})`],
    ['smClock', `(DCGM_FI_DEV_SM_CLOCK_HERTZ${g042}) / 1e6`],
    ['xid', `(DCGM_FI_DEV_XID_ERROR${g042})`],
    ['pcieReplays', `(increase(DCGM_FI_DEV_PCIE_REPLAY_TOTAL${g042}[21600s]))`],
    ['energy', `(increase(DCGM_FI_DEV_GPU_ENERGY_JOULES_TOTAL${g042}[21600s])) / 3.6e6`],
  ] as [GpuNowQuery, string][])('asks %s with the labels the table reads', (q, asked) => {
    expect(gpuNowQuery(q, 'g042', noLabel, 6 * 3_600_000)).toBe(
      `max by (gpu, modelName, pci_bus_id) ${asked}`
    );
  });
});

describe('hostSeriesQuery', () => {
  it('is the same union, without the name of a metric', () => {
    expect(hostSeriesQuery('c017', DEFAULT_ALERT_RULES)).toBe(
      '{host="c017"} or {node="c017"} or {instance=~"c017(-bmc)?(:[0-9]+)?"}'
    );
    expect(hostSeriesQuery('login.a', noLabel)).toBe(
      String.raw`{instance=~"login\\.a(-bmc)?(:[0-9]+)?"}`
    );
  });
});
