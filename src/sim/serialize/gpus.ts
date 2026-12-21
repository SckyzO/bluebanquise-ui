// The GPUs of a host as Prometheus answers dcgm-exporter's queries: a matrix for each chart
// (GET /api/v1/query_range) and instant vectors for the table (GET /api/v1/query).
import { stepFor, type GpuMetric, type GpuRangeQuery } from '../../data/range';
import type {
  GpuNowQuery,
  GpuNowWire,
  PromQueryRangeResponse,
  PromQueryResponse,
} from '../../data/wire';
import { GPU_BUS_IDS, GPU_MEMORY_BYTES, GPU_MODEL } from '../gpus';
import { gpuRangeSeries } from '../history';
import { gpuSeries, gpuTotals } from '../metrics';
import { hostRuns } from '../power';
import { host, type World } from '../world';

/** The PromQL of each chart. An expression carries no `__name__` in the answer. */
export const GPU_QUERIES: Record<GpuMetric, string> = {
  gpuTemperature: 'DCGM_FI_DEV_GPU_TEMP_CELSIUS',
  gpuMemoryTemperature: 'DCGM_FI_DEV_MEMORY_TEMP_CELSIUS',
  gpuUtilization: 'DCGM_FI_DEV_GPU_UTIL_RATIO * 100',
  gpuMemoryUsed: 'DCGM_FI_DEV_FB_USED_BYTES',
  gpuPowerW: 'DCGM_FI_DEV_BOARD_POWER_WATTS',
  gpuSmClock: 'DCGM_FI_DEV_SM_CLOCK_HERTZ / 1e6',
};

// The rings keep a ratio and Hz: the queries scale them.
const SCALE: Partial<Record<GpuMetric, number>> = { gpuUtilization: 100, gpuSmClock: 1e-6 };

const GAUGE_WINDOW_MS = 5000;
/** The simulator's sample interval (`SAMPLE_MS` in metrics.ts): the step a gauge is read on. */
const SAMPLE_MS = 5000;

// A sample is a string; a value with no sample is "NaN". Rounded as a scrape would not be.
const text = (v: number): string => (Number.isNaN(v) ? 'NaN' : String(Math.round(v * 1e6) / 1e6));

const labelsOf = (name: string, gpu: number): Record<string, string> => ({
  instance: name,
  gpu: String(gpu),
  modelName: GPU_MODEL,
  pci_bus_id: GPU_BUS_IDS[gpu],
});

/** The GPUs of a host the inventory knows: none for a host with no GPU. Throws for another. */
const gpusOf = (w: World, name: string): number[] =>
  Array.from({ length: host(w, name).group.gpus }, (_, g) => g);

/** A range query on a GPU series, answered as one series per GPU of the host. */
export function gpuRangeMatrix(w: World, q: GpuRangeQuery): PromQueryRangeResponse {
  const scale = SCALE[q.metric] ?? 1;
  const bare = /^\w+$/.test(GPU_QUERIES[q.metric]);
  return {
    status: 'success',
    data: {
      resultType: 'matrix',
      result: gpusOf(w, q.host).map((gpu) => ({
        metric: {
          ...(bare ? { __name__: GPU_QUERIES[q.metric] } : {}),
          ...labelsOf(q.host, gpu),
        },
        values: gpuRangeSeries(w, q, gpu).map(([t, v]): [number, string] => [
          t / 1000,
          text(v * scale),
        ]),
      })),
    },
  };
}

const vector = (
  name: string,
  samples: { gpu: number; at: number; v: number }[]
): PromQueryResponse => ({
  status: 'success',
  data: {
    resultType: 'vector',
    result: samples.map(({ gpu, at, v }) => ({
      metric: labelsOf(name, gpu),
      value: [at / 1000, text(v)],
    })),
  },
});

/**
 * What the GPUs table asks: each gauge is the value at `end`, the counters' increases are over
 * `(start, end]`. The energy is summed on the range's step. The replays are the counter's increase
 * where it is known, and the ring's own samples (each the replays of its 5 s) elsewhere; one
 * sample a step, scaled by the step, would make a week's count jump as the window moves:
 * - a window that starts at or before the world's creation, where the counter starts at 0, counts
 *   the counter at `end`: its total less the ring's samples after `end`, while the ring still holds
 *   every one of them (a pause the ring has moved past falls to the next case);
 * - any other window counts the ring's samples inside it: all of its replays when the ring reaches
 *   back to its start, else those of the part it covers. The replays before the ring count 0, as
 *   the generated past has none.
 * A host that does not run, or that has no GPU, answers empty vectors.
 */
export function gpuNow(w: World, q: { host: string; start: number; end: number }): GpuNowWire {
  const h = host(w, q.host);
  // Whether the host runs, and each GPU's last Xid below, are read at the world's present, not at
  // `end`: the demo keeps no history of either.
  const gpus = hostRuns(w, h) ? gpusOf(w, q.host) : [];
  const stepMs = stepFor(q.end - q.start);
  const gauge = (metric: GpuMetric) =>
    vector(
      q.host,
      gpus.flatMap((gpu) => {
        const last = gpuRangeSeries(
          w,
          { metric, host: q.host, start: q.end - GAUGE_WINDOW_MS, end: q.end, stepMs: SAMPLE_MS },
          gpu
        ).at(-1);
        return last === undefined ? [] : [{ gpu, at: last[0], v: last[1] * (SCALE[metric] ?? 1) }];
      })
    );
  const sum = (metric: GpuMetric, gpu: number) =>
    gpuRangeSeries(w, { metric, host: q.host, start: q.start, end: q.end, stepMs }, gpu).reduce(
      // A boot leaves NaN samples: the counter skips the gap, as Prometheus's increase does.
      (total, [, v]) => (Number.isFinite(v) ? total + v : total),
      0
    );
  const replays = (gpu: number) => {
    const ring = gpuSeries(w, q.host, gpu, 'gpuReplays');
    // Only the live samples, after the world's creation, advance the counter: the backfill's do
    // not. Its value at `end` is known while the ring still holds every sample after `end`.
    const after = Math.max(q.end, w.runStart);
    const fromCounter = q.start <= w.runStart && ring.length > 0 && ring[0][0] <= after;
    const counted = ring.reduce(
      (total, [t, v]) =>
        Number.isFinite(v) && (fromCounter ? t > after : t > q.start && t <= q.end)
          ? total + v
          : total,
      0
    );
    return Math.round(fromCounter ? gpuTotals(w, q.host, gpu).replays - counted : counted);
  };
  const total = (get: (gpu: number) => number) =>
    vector(
      q.host,
      gpus.map((gpu) => ({ gpu, at: q.end, v: get(gpu) }))
    );
  const answers: Record<GpuNowQuery, PromQueryResponse> = {
    temperature: gauge('gpuTemperature'),
    memoryTemperature: gauge('gpuMemoryTemperature'),
    utilization: gauge('gpuUtilization'),
    memoryUsed: gauge('gpuMemoryUsed'),
    memoryCapacity: total(() => GPU_MEMORY_BYTES),
    power: gauge('gpuPowerW'),
    smClock: gauge('gpuSmClock'),
    // At the world's present, as whether the host runs.
    xid: total((gpu) => h.xid[gpu] ?? 0),
    pcieReplays: total(replays),
    energy: total((gpu) => (sum('gpuPowerW', gpu) * stepMs) / 3.6e9),
  };
  return answers;
}
