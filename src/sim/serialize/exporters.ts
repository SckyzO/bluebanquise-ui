// The views of the exporters a BlueBanquise site runs, as Prometheus scrapes them: node_exporter and
// dcgm-exporter on each host, ipmi_exporter once for all the BMCs. Pure functions of the world:
// every value reads the world clock and the hash of `metrics.ts`, and nothing draws.
import { hash, hostSample, loadRatio } from '../metrics';
import { host, type SimHost, type World } from '../world';

/** The text format of client_golang. */
export const TEXT_FORMAT = 'text/plain; version=0.0.4; charset=utf-8';

const GIB = 1024 ** 3;
const MEMORY_TOTAL = 256 * GIB;
const MODEL = 'NVIDIA H100 80GB HBM3';
// GPU 2 is on the bus of the scenario's Xid line.
const PCI_BUS = ['00000000:41:00.0', '00000000:81:00.0', '00000000:C1:00.0', '00000000:E1:00.0'];
const GPUS = 4;
const CPUS = 64;
const CPU_MODES: readonly (readonly [string, number])[] = [
  ['idle', -1],
  ['user', 0.7],
  ['system', 0.25],
  ['iowait', 0.05],
];
const COLLECTORS = ['bmc', 'chassis', 'dcmi', 'ipmi'];

type Labels = Record<string, string>;
type Sample = readonly [Labels, number];

const labelsText = (labels: Labels): string => {
  const pairs = Object.entries(labels).map(([k, v]) => `${k}="${v}"`);
  return pairs.length === 0 ? '' : `{${pairs.join(',')}}`;
};

// A family: HELP, TYPE, then its samples; left out when it has none.
function family(name: string, help: string, type: 'gauge' | 'counter', samples: Sample[]): string {
  if (samples.length === 0) return '';
  const lines = samples.map(([labels, v]) => `${name}${labelsText(labels)} ${String(v)}`);
  return [`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`, ...lines, ''].join('\n');
}

const text = (families: string[]): string => families.join('');

/**
 * Whether the host's exporters answer a scrape: not while it is off, while its BMC is mute and Slurm
 * lost the node too (the condition of the world's `NodeDown`), or while it boots.
 */
export function hostAnswers(w: World, h: SimHost): boolean {
  if (h.power.state === 'off') return false;
  if (h.power.state === 'bmc' && h.slurm?.down === true) return false;
  return w.now >= h.upAt;
}

/** The name of the BMC of a host, as the simulator's console names it. */
export const bmcName = (name: string): string => `${name}-bmc`;

const hostIndex = (w: World, name: string): number => {
  const i = w.metrics.index.get(name);
  if (i === undefined) throw new Error(`${name} is not in the inventory`);
  return i;
};

/** The node_exporter view of a host, or null when it does not answer. */
export function nodeExporterMetrics(w: World, name: string): string | null {
  const h = host(w, name);
  if (!hostAnswers(w, h)) return null;
  const t = w.now;
  const i = hostIndex(w, name);
  const [load, mem, temp] = hostSample(h, i, t, 0);
  const meanLoad = (n: number) => {
    let sum = 0;
    for (let k = 0; k < n; k++) sum += hostSample(h, i, t - k * 60_000, 0)[0];
    return sum / n;
  };
  const one = (v: number): Sample[] => [[{}, v]];
  const perCpu = h.group.id === 'fn_login' || h.group.id === 'fn_service';
  const r = loadRatio(h);
  const busy = (t - h.upAt) / 1000;
  const cpu: Sample[] = [];
  if (perCpu) {
    for (let c = 0; c < CPUS; c++) {
      for (const [mode, share] of CPU_MODES) {
        cpu.push([{ cpu: String(c), mode }, busy * (share < 0 ? 1 - r : share * r)]);
      }
    }
  }
  return text([
    family('node_load1', '1m load average.', 'gauge', one(load)),
    family('node_load5', '5m load average.', 'gauge', one(meanLoad(5))),
    family('node_load15', '15m load average.', 'gauge', one(meanLoad(15))),
    family(
      'node_memory_MemTotal_bytes',
      'Memory information field MemTotal_bytes.',
      'gauge',
      one(MEMORY_TOTAL)
    ),
    family(
      'node_memory_MemAvailable_bytes',
      'Memory information field MemAvailable_bytes.',
      'gauge',
      one(Math.round(MEMORY_TOTAL * (1 - mem / 100)))
    ),
    family('node_hwmon_temp_celsius', 'Hardware monitor for temperature (input)', 'gauge', [
      [{ chip: 'platform_coretemp_0', sensor: 'temp1' }, temp],
      [{ chip: 'platform_coretemp_0', sensor: 'temp2' }, temp - 2],
    ]),
    family(
      'node_boot_time_seconds',
      'Node boot time, in unixtime.',
      'gauge',
      one(Math.floor(h.upAt / 1000))
    ),
    family('node_cpu_seconds_total', 'Seconds the CPUs spent in each mode.', 'counter', cpu),
  ]);
}

/** The dcgm-exporter view of a host with GPUs, or null when it does not answer or has none. */
export function dcgmMetrics(w: World, name: string): string | null {
  const h = host(w, name);
  if (h.group.gpus === 0 || !hostAnswers(w, h)) return null;
  const i = hostIndex(w, name);
  const s = Math.floor(w.now / 1000);
  const r = loadRatio(h);
  const gpus = Array.from({ length: GPUS }, (_, g) => {
    const labels: Labels = {
      gpu: String(g),
      device: `nvidia${g}`,
      modelName: MODEL,
      pci_bus_id: PCI_BUS[g],
      hostname: name,
    };
    const temp = 38 + 30 * r + 2 * (hash(i, 20 + g, s) - 0.5) + (g === 2 ? h.heat : 0);
    return { labels, temp, xid: h.xid[g] ?? 0 };
  });
  return text([
    family(
      'DCGM_FI_DEV_GPU_TEMP_CELSIUS',
      'GPU temperature (in C).',
      'gauge',
      gpus.map((g) => [g.labels, g.temp])
    ),
    family(
      'DCGM_FI_DEV_XID_ERROR',
      'Value of the last XID error encountered.',
      'gauge',
      gpus.map((g) => [g.labels, g.xid])
    ),
  ]);
}

/**
 * The ipmi_exporter view of a BMC. A BMC that does not answer, or that is not in the inventory,
 * gives the four collectors down and nothing else.
 */
export function ipmiMetrics(w: World, target: string): string {
  const name = target.endsWith('-bmc') ? target.slice(0, -'-bmc'.length) : undefined;
  const h = name === undefined ? undefined : w.byName.get(name);
  const answers = h !== undefined && h.power.state !== 'bmc';
  const up = family(
    'ipmi_up',
    "'1' if a scrape of the IPMI device was successful, '0' otherwise.",
    'gauge',
    COLLECTORS.map((collector) => [{ collector }, answers ? 1 : 0])
  );
  if (!answers) return up;
  const on = h.power.state !== 'off';
  const watts = hostSample(h, hostIndex(w, h.inv.name), w.now, 0)[3];
  return text([
    up,
    family('ipmi_chassis_power_state', 'Current power state (1=on, 0=off).', 'gauge', [
      [{}, on ? 1 : 0],
    ]),
    family('ipmi_dcmi_power_consumption_watts', 'Current power consumption in watts.', 'gauge', [
      [{}, on ? watts : 0],
    ]),
  ]);
}
