// The GPU answers of Prometheus (dcgm-exporter) → the GPUs of a host.
import type { GpuSeries, HostGpu } from '../model';
import type { GpuNowQuery, GpuNowWire, PromQueryRangeResponse, PromQueryResponse } from '../wire';

const indexOf = (labels: Record<string, string>): number | null => {
  const gpu = labels.gpu;
  return gpu !== undefined && /^\d+$/.test(gpu) ? Number(gpu) : null;
};

/**
 * One series per GPU, sorted by its `gpu` label, which stays its index. A result with no numeric
 * `gpu` label is dropped. The points are those of `fromPromRange`: times in ms, no `NaN`.
 */
export function fromGpuRange(r: PromQueryRangeResponse): GpuSeries[] {
  const gpus: GpuSeries[] = [];
  for (const { metric, values } of r.data.result) {
    const gpu = indexOf(metric);
    if (gpu === null) continue;
    const points = values
      .map(([seconds, v]) => ({ t: Math.round(seconds * 1000), v: Number(v) }))
      .filter((p) => Number.isFinite(p.v))
      .sort((a, b) => a.t - b.t);
    gpus.push({ gpu, series: { name: metric.__name__ ?? '', points } });
  }
  return gpus.sort((a, b) => a.gpu - b.gpu);
}

// The value of each GPU of an instant answer, by index, and the labels of its result.
function byGpu(r: PromQueryResponse) {
  const out = new Map<number, { value: number | null; labels: Record<string, string> }>();
  for (const { metric, value } of r.data.result) {
    const gpu = indexOf(metric);
    if (gpu === null) continue;
    const v = Number(value[1]);
    out.set(gpu, { value: Number.isFinite(v) ? v : null, labels: metric });
  }
  return out;
}

/**
 * The GPUs of a host, the answers joined on `gpu`. A GPU missing from an answer, or with a sample
 * that is not a number, has `null` for it. Its model and bus id come from the labels of the
 * answers, the first that carries them.
 */
export function fromGpuNow(w: GpuNowWire): HostGpu[] {
  const answers = Object.fromEntries(
    (Object.keys(w) as GpuNowQuery[]).map((q) => [q, byGpu(w[q])])
  ) as Record<GpuNowQuery, ReturnType<typeof byGpu>>;
  const indexes = new Set<number>();
  for (const answer of Object.values(answers)) for (const gpu of answer.keys()) indexes.add(gpu);
  const label = (gpu: number, name: 'modelName' | 'pci_bus_id') => {
    for (const answer of Object.values(answers)) {
      const found = answer.get(gpu)?.labels[name];
      if (found !== undefined) return found;
    }
    return '';
  };
  const value = (q: GpuNowQuery, gpu: number) => answers[q].get(gpu)?.value ?? null;
  return [...indexes]
    .sort((a, b) => a - b)
    .map((index) => ({
      index,
      model: label(index, 'modelName'),
      busId: label(index, 'pci_bus_id'),
      temperature: value('temperature', index),
      memoryTemperature: value('memoryTemperature', index),
      utilization: value('utilization', index),
      memoryUsedBytes: value('memoryUsed', index),
      memoryCapacityBytes: value('memoryCapacity', index),
      powerW: value('power', index),
      smClockMHz: value('smClock', index),
      xid: value('xid', index),
      pcieReplays: value('pcieReplays', index),
      energyKWh: value('energy', index),
    }));
}
