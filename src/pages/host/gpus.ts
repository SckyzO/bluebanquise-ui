import type { GpuMetric } from '../../data/range';
import type { GpuSeries, HostGpu, ProbeConfig } from '../../data/model';

/** The Cosmos chart palette, by GPU index (cosmos-charts 0.18.1 `core/colors.ts`). */
export const GPU_COLORS: readonly string[] = [
  'var(--color-brand-500, #465fff)',
  'var(--color-chart-2, #06b6d4)',
  'var(--color-chart-3, #8b5cf6)',
  'var(--color-chart-4, #ec4899)',
  'var(--color-chart-5, #64748b)',
  'var(--color-chart-6, #f97316)',
  'var(--color-chart-7, #14b8a6)',
  'var(--color-chart-8, #84cc16)',
];

/** A GPU keeps its colour on every screen: it is picked by index, never by position in a list. */
export function gpuColor(index: number): string {
  return GPU_COLORS[index % GPU_COLORS.length];
}

/** GB of 10⁹ bytes, as `nvidia-smi` and the H100's "80GB" say. */
export const GB = 1e9;

/** A number with its unit, or a dash for a number with no sample. */
export const fixed = (v: number | null, digits: number, unit: string) =>
  v === null ? '—' : `${v.toFixed(digits)}${unit}`;

export type GpuChart = {
  key: GpuMetric;
  title: string;
  format: (v: number) => string;
  toUnit: (v: number) => number;
  min?: number;
  max?: number;
  axisStep?: number;
  nowOf: (g: HostGpu) => number | null;
};

const identity = (v: number) => v;

export const GPU_CHARTS: readonly GpuChart[] = [
  {
    key: 'gpuTemperature',
    title: 'GPU temperature',
    format: (v) => `${v.toFixed(0)} °C`,
    toUnit: identity,
    axisStep: 10,
    nowOf: (g) => g.temperature,
  },
  {
    key: 'gpuMemoryTemperature',
    title: 'Memory temperature',
    format: (v) => `${v.toFixed(0)} °C`,
    toUnit: identity,
    axisStep: 10,
    nowOf: (g) => g.memoryTemperature,
  },
  {
    key: 'gpuUtilization',
    title: 'Utilization',
    format: (v) => `${v.toFixed(0)} %`,
    toUnit: identity,
    min: 0,
    max: 100,
    nowOf: (g) => g.utilization,
  },
  {
    // `max` is the GPU's capacity, known only at render.
    key: 'gpuMemoryUsed',
    title: 'Memory used',
    format: (v) => `${v.toFixed(0)} GB`,
    toUnit: (v) => v / GB,
    min: 0,
    nowOf: (g) => g.memoryUsedBytes,
  },
  {
    key: 'gpuPowerW',
    title: 'Power',
    format: (v) => `${v.toFixed(0)} W`,
    toUnit: identity,
    axisStep: 100,
    nowOf: (g) => g.powerW,
  },
  {
    key: 'gpuSmClock',
    title: 'SM clock',
    format: (v) => `${v.toFixed(0)} MHz`,
    toUnit: identity,
    axisStep: 200,
    nowOf: (g) => g.smClockMHz,
  },
];

/** `ssh_check_gpu_nvidia`'s default threshold, in °C (Supervision README). */
export const DEFAULT_GPU_MAX_TEMP = 85;

/**
 * The threshold the host's `ssh_check_gpu_nvidia` probe is run with: `null` when it has none, when
 * it is not a number, or without the host's configuration.
 */
export function gpuTempThreshold(config: ProbeConfig | null): number | null {
  const probe = config?.probes.find((p) => p.id === 'ssh_check_gpu_nvidia');
  if (probe === undefined) return null;
  const token = probe.args.value.trim().split(/\s+/)[0];
  if (token === '') return DEFAULT_GPU_MAX_TEMP;
  const value = Number(token);
  return Number.isFinite(value) ? value : null;
}

/** The whole degree shown is above the threshold, as `levelOf` reads a host's. */
export function overGpuThreshold(v: number | null, threshold: number | null): boolean {
  return v !== null && threshold !== null && Number(v.toFixed(0)) > threshold;
}

/** The GPU's last Xid is set: 0 is none, and null no sample. */
export function hasXid(g: HostGpu): boolean {
  return g.xid !== null && g.xid !== 0;
}

/** The indexes of the GPUs with an Xid set, or hotter than the threshold. */
export function gpusInTrouble(gpus: HostGpu[], threshold: number | null): number[] {
  return gpus
    .filter((g) => hasXid(g) || overGpuThreshold(g.temperature, threshold))
    .map((g) => g.index);
}

/** A host has GPUs when the inventory names one or one answers now. */
export function hostHasGpus(listed: string[] | undefined, now: HostGpu[] | null): boolean {
  return (listed?.length ?? 0) > 0 || (now?.length ?? 0) > 0;
}

/** What the page knows of a host's GPUs: `total` is the count that answered now, or the inventory's before the first answer. */
export type GpuPresence = { inTrouble: number; total: number };

const MEMORY_SIZE = /[\s-]\d+\s?GB\b/i;

/** `NVIDIA H100 80GB HBM3` becomes `H100`. */
export function shortModel(model: string): string {
  const name = model.replace(/^NVIDIA /, '');
  const at = name.search(MEMORY_SIZE);
  return at === -1 ? name : name.slice(0, at);
}

/** `4 × NVIDIA H100 80GB HBM3`, or `2 × A · 2 × B`, in the order of the first GPU of each model. */
export function modelsText(models: readonly string[], short: boolean): string {
  const counts = new Map<string, number>();
  for (const model of models) counts.set(model, (counts.get(model) ?? 0) + 1);
  return [...counts].map(([model, n]) => `${n} × ${short ? shortModel(model) : model}`).join(' · ');
}

/**
 * NVIDIA's words, from the Xid catalog (the Description column):
 * https://docs.nvidia.com/deploy/xid-errors/analyzing-xid-catalog.html
 * Xid 74 is left out: the catalog describes it as "Unused".
 */
export const XID_MEANINGS: Readonly<Record<number, string>> = {
  13: 'graphics engine exception',
  31: 'GPU memory page fault',
  43: 'GPU stopped processing',
  45: 'preemptive cleanup, due to previous errors',
  48: 'double bit ECC error',
  63: 'GPU memory remapping event',
  64: 'GPU memory remapping failure',
  79: 'fallen off the bus',
  92: 'high single-bit ECC error rate',
  94: 'contained memory error',
  95: 'uncontained memory error',
  119: 'GSP RPC timeout',
};

export function xidText(xid: number): string {
  const meaning = XID_MEANINGS[xid];
  return meaning === undefined ? `Xid ${xid}` : `Xid ${xid} · ${meaning}`;
}

/** The sum of the values with a sample: null over no value. */
function sum(values: (number | null)[]): number | null {
  let total: number | null = null;
  for (const v of values) if (v !== null) total = (total ?? 0) + v;
  return total;
}

/**
 * The totals row of the GPU table. Nulls are skipped; a sum, an average or a max over no value is
 * `null`.
 */
export function gpuTotalsRow(
  gpus: HostGpu[],
  bmcW: number | undefined
): {
  count: number;
  maxTemp: number | null;
  avgUtil: number | null;
  usedBytes: number | null;
  capacityBytes: number | null;
  powerW: number | null;
  bmcW: number | undefined;
  pcieReplays: number | null;
  energyKWh: number | null;
} {
  const temps = gpus.flatMap((g) => (g.temperature === null ? [] : [g.temperature]));
  const utils = gpus.flatMap((g) => (g.utilization === null ? [] : [g.utilization]));
  const utilSum = sum(utils);
  return {
    count: gpus.length,
    maxTemp: temps.length === 0 ? null : Math.max(...temps),
    avgUtil: utilSum === null ? null : utilSum / utils.length,
    usedBytes: sum(gpus.map((g) => g.memoryUsedBytes)),
    capacityBytes: sum(gpus.map((g) => g.memoryCapacityBytes)),
    powerW: sum(gpus.map((g) => g.powerW)),
    bmcW,
    pcieReplays: sum(gpus.map((g) => g.pcieReplays)),
    energyKWh: sum(gpus.map((g) => g.energyKWh)),
  };
}

/**
 * The GPUs' series on one shared time axis. A time a GPU lacks is a hole in its `data`, which
 * Cosmos's `toRows` reads as `undefined` and Recharts draws as a gap. A GPU with no point is left out.
 */
export function alignGpuSeries(
  series: GpuSeries[],
  toUnit: (v: number) => number
): { times: number[]; lines: { gpu: number; data: number[] }[] } {
  const times = [...new Set(series.flatMap((s) => s.series.points.map((p) => p.t)))].sort(
    (a, b) => a - b
  );
  const slot = new Map(times.map((t, i) => [t, i]));
  const lines = series
    .filter((s) => s.series.points.length > 0)
    .map((s) => {
      const data: number[] = new Array<number>(times.length);
      for (const p of s.series.points) data[slot.get(p.t) as number] = toUnit(p.v);
      return { gpu: s.gpu, data };
    });
  return { times, lines };
}
