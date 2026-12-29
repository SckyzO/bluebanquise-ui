// The alert rules the demo's Prometheus runs: one for each alert of the demo and its scenarios, and
// four that stay quiet. No query is evaluated: the world raises its alerts from faults.
import { required } from '../data/inventoryFacts';
import { matches } from '../data/matchers';
import { stepFor } from '../data/range';
import type { DataSource } from '../data/source';
import type { PromAlertingRule, PromRulesResponse } from '../data/wire';
import { rangeSeries } from './history';
import { host as simHost, type SimAlert, type World } from './world';

const MINUTE = 60;

/** `duration` and `keepFiringFor` are in seconds, as Prometheus gives them. */
const rule = (
  name: string,
  severity: 'critical' | 'warning' | 'info',
  query: string,
  duration: number,
  keepFiringFor = 0
): PromAlertingRule => ({
  type: 'alerting',
  name,
  query,
  duration,
  keepFiringFor,
  labels: { severity },
  annotations: {},
  health: 'ok',
});

// Using its memory and its CPUs is the job of a compute, a large-memory or a GPU node.
const NOT_BATCH = '{job!~"fn_(compute|bigmem|gpu)_node_exporter"}';
const AVAILABLE = `instance:node_memory_available:percent${NOT_BATCH}`;
const SWAP = 'instance:node_memory_swap_usage:percent';
// The production rule (lab/config/rules/prod/hwmon.yml).
const HWMON = 'node_hwmon_temp_celsius{chip!~"pci0000:00_0000:00:19_3|pci0000:00_0000:00:18_3"}';

export const RULES: PromAlertingRule[] = [
  rule(
    'BlueBanquiseHostError',
    'critical',
    'bluebanquise_supervision_host_state{state="error"} == 1',
    MINUTE
  ),
  rule('NodeDown', 'critical', 'up{job=~".+_node_exporter"} == 0', 15),
  rule('HostOutOfMemory', 'warning', `${AVAILABLE} < 10`, 5 * MINUTE),
  rule('HostOutOfMemory', 'critical', `${AVAILABLE} < 5`, 5 * MINUTE),
  rule('LustreOSTSpaceLow', 'warning', 'lustre_ost_used:percent > 90', 10 * MINUTE),
  rule('NodeBMCUnreachable', 'warning', 'ipmi_up == 0', 5 * MINUTE),
  rule(
    'NodeHighLoad',
    'warning',
    `instance:node_load1_per_thread:ratio${NOT_BATCH} > 1.25`,
    5 * MINUTE,
    10 * MINUTE
  ),
  rule(
    'SlurmNodesDrainedLong',
    'info',
    'count(time() - slurm_node_drain_since_timestamp_seconds > 86400) > 0',
    0
  ),
  rule('NodeClockSkew', 'warning', 'abs(node_timex_offset_seconds) > 1', 5 * MINUTE),
  // The GPU scenario plays these two: they fire within a step.
  rule('GPUThermalThrottling', 'warning', 'DCGM_FI_DEV_GPU_TEMP_CELSIUS > 85', 5),
  rule('GPUXidError', 'critical', 'DCGM_FI_DEV_XID_ERROR > 0', 4),
  rule('HostOomKillsDetected', 'critical', 'increase(node_vmstat_oom_kill[1h]) > 0', 0),
  rule('HostPhysicalComponentTooHot', 'warning', `${HWMON} > 75`, 15 * MINUTE),
  rule('HostPhysicalComponentTooHot', 'critical', `${HWMON} > 85`, 15 * MINUTE),
  rule(
    'HostInstanceFlapping',
    'warning',
    'changes(up[30m]) > 4 and (time() - node_boot_time_seconds > 600)',
    5 * MINUTE
  ),
  rule('HostSwapUsageHigh', 'warning', `${SWAP} > 90`, 5 * MINUTE),
  rule('HostSwapUsageHigh', 'critical', `${SWAP} > 98`, 5 * MINUTE),
];

/**
 * How long the condition of an alert holds before it fires: its rule's `for`, in ms. Throws
 * for an alert no rule raises: Prometheus could not hold it.
 */
export function forMs({ name, severity }: Pick<SimAlert, 'name' | 'severity'>): number {
  const raises = RULES.find((r) => r.name === name && r.labels.severity === severity);
  if (raises === undefined) throw new Error(`No rule raises ${name}, ${severity}`);
  return raises.duration * 1000;
}

/** `GET /api/v1/rules?type=alert&exclude_alerts=true`. */
export const rulesAnswer = (): PromRulesResponse => ({
  status: 'success',
  data: { groups: [{ name: 'demo', file: '/etc/prometheus/rules/demo.yml', rules: RULES }] },
});

/**
 * The labels Prometheus gives the target of a host, for the series of a line. They all come from
 * node_exporter, or from a recording rule that keeps its labels: the target is the one of the lab
 * (lab/render/prometheus.ts). The temperature has a sensor's labels too, those of the hottest.
 */
export function targetLabels(w: World, host: string, series: string): Record<string, string> {
  const { inv } = simHost(w, host);
  return {
    job: `${inv.group}_node_exporter`,
    instance: `${host}:9100`,
    host,
    fn: inv.group,
    rack: required(inv.rack, `the rack of ${host}`),
    cluster: 'atlas',
    ...(series === 'node_hwmon_temp_celsius' && { chip: 'platform_coretemp_0', sensor: 'temp1' }),
  };
}

/**
 * What the coverage queries answer: the selectors that hold on the host's target, when a chart of
 * their metric has a point over the range. Throws for an unknown host.
 */
export function coveredSelectors(
  w: World,
  { host, lines, rangeMs, end }: Parameters<DataSource['queryCovered']>[0]
): Set<string> {
  simHost(w, host);
  const held = lines.filter((l) => matches(l.matchers, targetLabels(w, host, l.series)));
  const stepMs = stepFor(rangeMs);
  const sampled = new Set(
    [...new Set(held.map((l) => l.metric))].filter((metric) =>
      rangeSeries(w, { metric, host, start: end - rangeMs, end, stepMs }).some(
        ([, value]) => !Number.isNaN(value)
      )
    )
  );
  return new Set(held.filter((l) => sampled.has(l.metric)).map((l) => l.selector));
}
