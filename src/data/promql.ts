// The one place that writes PromQL. A site names a host in one of several labels, so a query for one
// host is a union with a branch for each of them.
import { hostBranches, type HostRules } from './hostOf';
import { formatMatchers } from './matchers';
import type { GpuMetric, HostMetric } from './range';
import type { GpuNowQuery } from './wire';

/** The series behind each chart of a host page. */
export const HOST_SERIES: Record<HostMetric, string> = {
  cpu: 'node_load1',
  memory: 'instance:node_memory_used:percent',
  temperature: 'node_hwmon_temp_celsius',
  powerW: 'ipmi_dcmi_power_consumption_watts',
};

/** The series behind each GPU chart, and what brings it to the unit of the chart. */
export const GPU_SERIES: Record<GpuMetric, { name: string; scale: '' | ' * 100' | ' / 1e6' }> = {
  gpuTemperature: { name: 'DCGM_FI_DEV_GPU_TEMP_CELSIUS', scale: '' },
  gpuMemoryTemperature: { name: 'DCGM_FI_DEV_MEMORY_TEMP_CELSIUS', scale: '' },
  gpuUtilization: { name: 'DCGM_FI_DEV_GPU_UTIL_RATIO', scale: ' * 100' },
  gpuMemoryUsed: { name: 'DCGM_FI_DEV_FB_USED_BYTES', scale: '' },
  gpuPowerW: { name: 'DCGM_FI_DEV_BOARD_POWER_WATTS', scale: '' },
  gpuSmClock: { name: 'DCGM_FI_DEV_SM_CLOCK_HERTZ', scale: ' / 1e6' },
};

// The GPUs table: the gauges of the charts and two more, and two counters, read by their increase.
const GPU_NOW_SERIES: Record<GpuNowQuery, { name: string; scale: string; counter?: true }> = {
  temperature: GPU_SERIES.gpuTemperature,
  memoryTemperature: GPU_SERIES.gpuMemoryTemperature,
  utilization: GPU_SERIES.gpuUtilization,
  memoryUsed: GPU_SERIES.gpuMemoryUsed,
  memoryCapacity: { name: 'DCGM_FI_DEV_FB_CAPACITY_BYTES', scale: '' },
  power: GPU_SERIES.gpuPowerW,
  smClock: GPU_SERIES.gpuSmClock,
  xid: { name: 'DCGM_FI_DEV_XID_ERROR', scale: '' },
  pcieReplays: { name: 'DCGM_FI_DEV_PCIE_REPLAY_TOTAL', scale: '', counter: true },
  energy: { name: 'DCGM_FI_DEV_GPU_ENERGY_JOULES_TOTAL', scale: ' / 3.6e6', counter: true },
};

/** A selector for each label that can name the host, each through `wrap`, joined by `or`. */
const union = (
  name: string,
  host: string,
  rules: HostRules,
  wrap: (selector: string) => string = (selector) => selector
) =>
  hostBranches(host, rules)
    .map(({ matchers }) => matchers.map((matcher) => formatMatchers([matcher])).join(','))
    .map((selector) => wrap(`${name}{${selector}}`))
    .join(' or ');

/** One series whatever the labels: the highest, so a host with several sensors shows its hottest. */
export const hostQuery = (metric: HostMetric, host: string, rules: HostRules): string =>
  `max(${union(HOST_SERIES[metric], host, rules)})`;

/** One series per GPU of the host. */
export function gpuQuery(metric: GpuMetric, host: string, rules: HostRules): string {
  const { name, scale } = GPU_SERIES[metric];
  return `max by (gpu) (${union(name, host, rules)})${scale}`;
}

/** One value per GPU, with the labels the table reads. A counter gives its increase over `rangeMs`. */
export function gpuNowQuery(
  q: GpuNowQuery,
  host: string,
  rules: HostRules,
  rangeMs: number
): string {
  const { name, scale, counter } = GPU_NOW_SERIES[q];
  // `increase` takes a range selector, and `or` joins instant vectors only: it goes in each branch.
  const increase = (selector: string) => `increase(${selector}[${rangeMs / 1000}s])`;
  const branches = union(name, host, rules, counter ? increase : undefined);
  return `max by (gpu, modelName, pci_bus_id) (${branches})${scale}`;
}

/** The GPUs seen in 7 days, for every host: one series per GPU, with its labels. */
export const GPU_INVENTORY = `last_over_time(${GPU_SERIES.gpuTemperature.name}[7d])`;

/** Every series of a host, for a link to Prometheus. */
export const hostSeriesQuery = (host: string, rules: HostRules): string => union('', host, rules);
