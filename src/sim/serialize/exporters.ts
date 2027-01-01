// The views of the exporters a BlueBanquise site runs, as Prometheus scrapes them: node_exporter and
// dcgm-exporter on each host, ipmi_exporter once for all the BMCs, slurm_exporter and the
// Supervision exporter once for the cluster. Pure functions of the world:
// every value reads the world clock and the hash of `metrics.ts` (the dcgm counters, the store's
// accumulated `gpuCounters` through `gpuTotals`), and nothing draws.
import { GPU_BUS_IDS, GPU_MEMORY_BYTES, GPU_MODEL } from '../gpus';
import { gpuSample, gpuTotals, hostSample, loadRatio } from '../metrics';
import { hostRuns } from '../power';
import { slurmState } from '../slurm';
import { storageAt } from '../storage';
import { supervisionState } from '../supervision';
import { host, type SimHost, type World } from '../world';
import { hostSeen } from './proposed';
import { slurmHosts } from './slurm';

/** The text format of client_golang. */
export const TEXT_FORMAT = 'text/plain; version=0.0.4; charset=utf-8';

const GIB = 1024 ** 3;
const MEMORY_TOTAL = 256 * GIB;
const GPUS = GPU_BUS_IDS.length;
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

// A label value escapes `\\`, `"` and the line feed, whatever the view.
const escapeValue = (v: string): string =>
  v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');

const labelsText = (labels: Labels): string => {
  const pairs = Object.entries(labels).map(([k, v]) => `${k}="${escapeValue(v)}"`);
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
 * Whether the host's exporters answer a scrape: while it runs, not while it is off, without power or
 * booting.
 */
export function hostAnswers(w: World, h: SimHost): boolean {
  return hostRuns(w, h);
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
  // The shared file systems, which a login node mounts, and the disk of the node itself.
  const disks =
    h.group.id !== 'fn_login'
      ? []
      : [...storageAt(w, t), { mountpoint: '/', fstype: 'xfs', size: 480 * GIB, free: 400 * GIB }];
  const ofDisks = (get: (disk: (typeof disks)[number]) => number): Sample[] =>
    disks.map((disk) => [
      {
        device: disk.fstype === 'xfs' ? '/dev/sda2' : `storage:${disk.mountpoint}`,
        fstype: disk.fstype,
        mountpoint: disk.mountpoint,
      },
      Math.round(get(disk)),
    ]);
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
    family(
      'node_filesystem_size_bytes',
      'Filesystem size in bytes.',
      'gauge',
      ofDisks((disk) => disk.size)
    ),
    family(
      'node_filesystem_avail_bytes',
      'Filesystem space available to non-root users in bytes.',
      'gauge',
      ofDisks((disk) => disk.free)
    ),
  ]);
}

/** The dcgm-exporter view of a host with GPUs, or null when it does not answer or has none. */
export function dcgmMetrics(w: World, name: string): string | null {
  const h = host(w, name);
  if (h.group.gpus === 0 || !hostAnswers(w, h)) return null;
  const i = hostIndex(w, name);
  const gpus = Array.from({ length: GPUS }, (_, g) => ({
    labels: {
      gpu: String(g),
      device: `nvidia${g}`,
      modelName: GPU_MODEL,
      pci_bus_id: GPU_BUS_IDS[g],
      hostname: name,
    } satisfies Labels,
    v: gpuSample(h, i, g, w.now),
    totals: gpuTotals(w, name, g),
    xid: h.xid[g] ?? 0,
  }));
  type Gpu = (typeof gpus)[number];
  const per = (get: (g: Gpu) => number): Sample[] => gpus.map((g) => [g.labels, get(g)]);
  return text([
    family(
      'DCGM_FI_DEV_SM_CLOCK_HERTZ',
      'SM clock frequency in hertz.',
      'gauge',
      per((g) => g.v.smClockHz)
    ),
    family(
      'DCGM_FI_DEV_MEMORY_TEMP_CELSIUS',
      'Memory temperature (in C).',
      'gauge',
      per((g) => g.v.memoryTemperature)
    ),
    family(
      'DCGM_FI_DEV_GPU_TEMP_CELSIUS',
      'GPU temperature (in C).',
      'gauge',
      per((g) => g.v.temperature)
    ),
    family(
      'DCGM_FI_DEV_BOARD_POWER_WATTS',
      'Power draw (in W).',
      'gauge',
      per((g) => g.v.powerW)
    ),
    family(
      'DCGM_FI_DEV_GPU_ENERGY_JOULES_TOTAL',
      'GPU energy consumed since the driver was reloaded in joules.',
      'counter',
      per((g) => g.totals.energyJ)
    ),
    family(
      'DCGM_FI_DEV_PCIE_REPLAY_TOTAL',
      'Total number of PCIe retries.',
      'counter',
      per((g) => g.totals.replays)
    ),
    family(
      'DCGM_FI_DEV_GPU_UTIL_RATIO',
      'GPU utilization as a ratio.',
      'gauge',
      per((g) => g.v.utilization)
    ),
    family(
      'DCGM_FI_DEV_XID_ERROR',
      'Value of the last XID error encountered.',
      'gauge',
      per((g) => g.xid)
    ),
    family(
      'DCGM_FI_DEV_FB_CAPACITY_BYTES',
      'Total framebuffer capacity in bytes.',
      'gauge',
      per(() => GPU_MEMORY_BYTES)
    ),
    family(
      'DCGM_FI_DEV_FB_USED_BYTES',
      'Used framebuffer memory in bytes.',
      'gauge',
      per((g) => g.v.memoryUsedBytes)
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

const SLURM_STATES = ['alloc', 'idle', 'mix', 'down', 'drain'] as const;

/**
 * The slurm_exporter view of the cluster, with `--no-collector.nodes.feature-set`. It serves no
 * `slurm_scheduler_jobs_*`: the simulator keeps no scheduler statistics.
 */
export function slurmExporterMetrics(w: World): string {
  const nodes = w.hosts.filter((h) => h.slurm !== null);
  const sum = (hs: SimHost[], f: (h: SimHost) => number) => hs.reduce((n, h) => n + f(h), 0);
  const inService = nodes.filter((h) => !h.slurm!.down && !h.slurm!.drain);
  const status = new Map(slurmHosts(w).hosts.map((n) => [n.host, n.slurm_state]));
  const one = (v: number): Sample[] => [[{}, v]];

  const partitions = new Map<string, Record<(typeof SLURM_STATES)[number], number>>();
  const cpuTotal: Sample[] = [];
  const drainReason: Sample[] = [];
  const drainSince: Sample[] = [];
  for (const h of nodes) {
    const node = h.slurm!;
    const name = h.inv.name;
    for (const partition of w.site.partitionsOf(name, h.group)) {
      let counts = partitions.get(partition);
      if (counts === undefined) {
        counts = { alloc: 0, idle: 0, mix: 0, down: 0, drain: 0 };
        partitions.set(partition, counts);
      }
      counts[slurmState(node)]++;
      cpuTotal.push([{ node: name, status: status.get(name)!, partition }, node.cpus]);
    }
    if (node.reason !== '') drainReason.push([{ node: name, reason: node.reason }, 1]);
    if (node.reasonAt !== null) {
      drainSince.push([{ node: name }, Math.floor(node.reasonAt / 1000)]);
    }
  }
  const perState = SLURM_STATES.map((state) =>
    family(
      `slurm_nodes_${state}`,
      `Number of nodes in the ${state} state, by partition.`,
      'gauge',
      [...partitions].map(([partition, counts]) => [{ partition }, counts[state]])
    )
  );
  return text([
    family('slurm_cpus_alloc', 'Allocated CPUs.', 'gauge', one(sum(nodes, (h) => h.slurm!.alloc))),
    family(
      'slurm_cpus_idle',
      'Idle CPUs.',
      'gauge',
      one(sum(inService, (h) => h.slurm!.cpus - h.slurm!.alloc))
    ),
    family('slurm_cpus_total', 'Total CPUs.', 'gauge', one(sum(nodes, (h) => h.slurm!.cpus))),
    family(
      'slurm_gpus_alloc',
      'Allocated GPUs.',
      'gauge',
      one(sum(nodes, (h) => h.slurm!.gpuAlloc))
    ),
    family(
      'slurm_gpus_idle',
      'Idle GPUs.',
      'gauge',
      one(sum(inService, (h) => h.slurm!.gpus - h.slurm!.gpuAlloc))
    ),
    family('slurm_gpus_total', 'Total GPUs.', 'gauge', one(sum(nodes, (h) => h.slurm!.gpus))),
    ...perState,
    family('slurm_node_cpu_total', 'Total CPUs of a node, by partition.', 'gauge', cpuTotal),
    family(
      'slurm_node_drain_reason_info',
      'Reason a node is drained or down.',
      'gauge',
      drainReason
    ),
    family(
      'slurm_node_drain_since_timestamp_seconds',
      'When the reason of a node was set, in unixtime.',
      'gauge',
      drainSince
    ),
    family('slurm_jobs_pending', 'Pending jobs.', 'gauge', one(w.pending.length)),
    family('slurm_jobs_running', 'Running jobs.', 'gauge', one(w.running.size)),
  ]);
}

const SUPERVISION_STATES = ['ok', 'error', 'maintenance', 'unknown'] as const;

/**
 * The view of bluebanquise-supervision-exporter: the five metrics of the Supervision README, and the
 * one proposed for a probe that could not check, which has no result (`proposed` as `hostSeen` says).
 */
export function supervisionExporterMetrics(w: World, proposed: boolean): string {
  const state: Sample[] = [];
  const latched: Sample[] = [];
  const maintenance: Sample[] = [];
  const last: Sample[] = [];
  const probes: Sample[] = [];
  const notChecked: Sample[] = [];
  for (const all of w.hosts) {
    const h = hostSeen(all, proposed);
    const id = { host: h.inv.name, group: h.inv.group };
    const now = supervisionState(h);
    for (const s of SUPERVISION_STATES) state.push([{ ...id, state: s }, s === now ? 1 : 0]);
    latched.push([id, h.sup.latched ? 1 : 0]);
    maintenance.push([id, h.sup.maintenance !== null ? 1 : 0]);
    if (h.sup.probed) last.push([id, Math.floor(h.sup.last / 1000)]);
    for (const p of h.checks.probes) {
      const labels = { ...id, probe: p.id };
      if (p.id in h.sup.notChecked) notChecked.push([labels, 1]);
      else probes.push([labels, p.id in h.sup.failed ? 0 : 1]);
    }
  }
  return text([
    family(
      'bluebanquise_supervision_host_state',
      'State of a host, 1 for the current one.',
      'gauge',
      state
    ),
    family(
      'bluebanquise_supervision_host_latched',
      'An error not acknowledged yet.',
      'gauge',
      latched
    ),
    family(
      'bluebanquise_supervision_host_maintenance',
      'The host is in maintenance.',
      'gauge',
      maintenance
    ),
    family(
      'bluebanquise_supervision_host_last_probe_timestamp_seconds',
      'End of the last probe pass, in unixtime.',
      'gauge',
      last
    ),
    family(
      'bluebanquise_supervision_probe_ok',
      'A probe passed in the last pass.',
      'gauge',
      probes
    ),
    family(
      'bluebanquise_supervision_probe_not_checked',
      'A probe could not check in the last pass.',
      'gauge',
      notChecked
    ),
  ]);
}
