// The one place that writes PromQL. A site names a host in one of several labels, so a query for one
// host is a union with a branch for each of them.
import { hostBranches, type HostRules } from './hostOf';
import { escapeRegex } from './logQuery';
import { nameRegex } from './nameRegex';
import { formatMatchers, type AlertMatcher } from './matchers';
import type { GpuMetric, HostMetric } from './range';
import type { RuleLine } from './thresholds';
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

/** A selector for each label that can name the host, all with the matchers `own` first. */
const selectors = (name: string, host: string, rules: HostRules, own: AlertMatcher[] = []) =>
  hostBranches(host, rules)
    .map(({ matchers }) => [...own, ...matchers].map((m) => formatMatchers([m])).join(','))
    .map((selector) => `${name}{${selector}}`);

const union = (name: string, host: string, rules: HostRules) =>
  selectors(name, host, rules).join(' or ');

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
  const now = `max by (gpu, modelName, pci_bus_id) (${union(name, host, rules)})`;
  if (!counter) return `${now}${scale}`;
  // A GPU has a series for each job with dcgm-exporter's `hpc_job` label, and a new one when a label
  // is added: the increase of each would give the largest job, so they are joined first. The
  // subquery has no step, so it takes the site's evaluation interval: 1 min by default, 5 samples
  // in the shortest range of the pages (5 min), where `increase` needs two.
  return `increase((${now})[${rangeMs / 1000}s:])${scale}`;
}

/**
 * The GPUs seen in 7 days, for every host, with their labels. A GPU has several series when a label
 * changed, or with an `hpc_job` for each job: the reader keeps one for each host and `gpu`.
 */
export const GPU_INVENTORY = `last_over_time(${GPU_SERIES.gpuTemperature.name}[7d])`;

/**
 * How many series of the host the selector of a rule had over `rangeMs`: no result for none. Over
 * the range and not now, so a host that has just gone down keeps the lines of its curve.
 */
export function coverageQuery(
  { series, matchers }: RuleLine,
  host: string,
  rules: HostRules,
  rangeMs: number
): string {
  const seen = selectors(series, host, rules, matchers).map(
    (selector) => `present_over_time(${selector}[${rangeMs / 1000}s])`
  );
  return `count(${seen.join(' or ')})`;
}

/** Every series of a host, for a link to Prometheus. */
export const hostSeriesQuery = (host: string, rules: HostRules): string => union('', host, rules);

/**
 * The hottest sensor of each node, less the two chips that the production rules leave out
 * (lab/config/rules/prod/hwmon.yml): what the demo's probe on a query compares.
 */
export const NODE_TEMPERATURE = `max by (host) (${HOST_SERIES.temperature}{chip!~"pci0000:00_0000:00:19_3|pci0000:00_0000:00:18_3"})`;

/**
 * How many alerts fired in the hour before each point, by severity, less those that the site leaves
 * out (`ignore`). The series without labels counts those with no severity. It is at 0 for each other
 * hour in which Prometheus ran, which it says by scraping itself: an hour with no point at all is one
 * that nothing is known of.
 */
export function alertsDayQuery(ignore: readonly AlertMatcher[] | null): string {
  const seen = (series: string) => `present_over_time(${series}[1h])`;
  const left = ignore === null ? '' : ` unless ${seen(`ALERTS{${formatMatchers(ignore)}}`)}`;
  return `count by (severity) (${seen('ALERTS{alertstate="firing"}')}${left}) or 0 * count(${seen('prometheus_build_info')})`;
}

/**
 * Whether each of these scrape jobs was up all along the half hour before each point: 0 for a part of
 * it down, no point with no sample. A job with several targets has the worst of them.
 */
export function servicesDayQuery(jobs: readonly string[]): string {
  const any = jobs.map(escapeRegex).join('|');
  const up = `up{${formatMatchers([{ name: 'job', op: '=~', value: any }])}}`;
  return `min by (job) (min_over_time(${up}[30m]))`;
}

/** The side of its threshold on which a probe on a query fails. */
export type Side = 'above' | 'below';

// In parentheses, whose end is on a line of its own: a query may end in a comment.
const inside = (query: string) => `(${query}\n)`;

const quoted = (text: string) => `"${text.replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n')}"`;

/** These hosts as a regex on `label`, which PromQL anchors at both ends. */
const anyOf = (names: readonly string[], label: string) =>
  nameRegex(names) + (label === 'instance' ? '(:[0-9]+)?' : '');

/** The highest value of these hosts, or the lowest: what a range query draws over the past. */
export function trialPastQuery(query: string, side: Side, label: string, names: string[]): string {
  const marked = `label_replace(${inside(query)}, "bbui_in", "1", "${label}", ${quoted(anyOf(names, label))})`;
  const kept = 'label_replace(vector(1), "bbui_in", "1", "", "")';
  return `${side === 'above' ? 'max' : 'min'}(${marked} and on (bbui_in) ${kept})`;
}

/** How many of the passes of 7 days would have failed, by series. */
export function trialFailedQuery(query: string, side: Side, threshold: number): string {
  const failing = `${inside(query)} ${side === 'above' ? '>' : '<'} ${threshold}`;
  // The count drops the name of a series. One that was renamed in these days, `new or old`, would be
  // twice the same, which Prometheus refuses: another label keeps the name.
  return `count_over_time(label_replace(${failing}, "bbui_name", "$1", "__name__", "(.*)")[7d:30m])`;
}

/** How many characters a text takes in an address. */
export const encodedLength = (text: string) =>
  new URLSearchParams([['', text]]).toString().length - 1;

/** How much of an address the names of a lot take: Apache refuses a request line over 8190 bytes. */
const LOT_LENGTH = 4000;

/**
 * The names in lots whose regex, encoded for an address, is 4000 characters at most. Prometheus reads
 * the whole query again for each lot, so there are few of them: names that start alike go
 * together, and those of a large cluster most often hold in one.
 */
export function nameLots(names: string[], label: string): string[][] {
  const cut = (lot: string[]): string[][] => {
    if (lot.length <= 1 || encodedLength(quoted(anyOf(lot, label))) <= LOT_LENGTH) return [lot];
    const half = Math.ceil(lot.length / 2);
    return [...cut(lot.slice(0, half)), ...cut(lot.slice(half))];
  };
  return names.length === 0 ? [] : cut([...names].sort());
}
