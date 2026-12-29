import { useDirector } from '../app/directorContext';
import type { GpuSeries, HostGpu } from './model';
import { stepFor, type GpuMetric } from './range';
import { useSource } from './source';
import { usePolledQuery, type PolledAnswer } from './usePolledQuery';

/**
 * One series of each GPU of a host over the last `rangeMs`, polled by `usePolledQuery`, as
 * `useRangeQuery` polls a host's series.
 */
export function useGpuRange(
  metric: GpuMetric,
  host: string,
  rangeMs: number,
  paused: boolean,
  pausedEnd: number | null = null
): PolledAnswer<GpuSeries[]> {
  const source = useSource();
  const director = useDirector();
  return usePolledQuery(
    `${metric}/${host}`,
    rangeMs,
    paused,
    pausedEnd,
    (window) => source.queryGpuRange({ metric, host, ...window }),
    () => director?.measuredSince(metric, host) ?? null,
    Math.max(source.refreshMs(metric), stepFor(rangeMs))
  );
}

/**
 * The GPUs of a host, polled by `usePolledQuery`: their numbers now are at the answer's `end`, and
 * their increases cover `(end - rangeMs, end]`. It asks again as often as the source has new
 * numbers, whatever the range, as a Metrics value does: the numbers now do not wait for the next
 * point of a long range's step. The increases are still summed on that step. `since` is where
 * measured history of GPU 0's temperature began, and null for an answer with no GPU: such a host has
 * no GPU history, and the Director throws when asked for it.
 */
export function useGpuNow(
  host: string,
  rangeMs: number,
  paused: boolean,
  pausedEnd: number | null = null
): PolledAnswer<HostGpu[]> {
  const source = useSource();
  const director = useDirector();
  return usePolledQuery(
    `gpus/${host}`,
    rangeMs,
    paused,
    pausedEnd,
    ({ start, end, signal }) => source.queryGpus({ host, start, end, signal }),
    (gpus) =>
      gpus !== null && gpus.length > 0
        ? (director?.measuredSince('gpuTemperature', host) ?? null)
        : null,
    source.refreshMs('gpuTemperature')
  );
}
