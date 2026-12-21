import type { HostGpu } from '../../data/model';
import { gpuColor, overGpuThreshold, type GpuChart } from './gpus';

/**
 * The legend of a GPU chart: one entry per GPU of `now`, its colour, `GPU <n>` and its value now,
 * amber above `threshold`. A GPU with no line on the chart (not in `gpus`) says `no sample`. Cosmos's
 * legend writes the names only: this one carries the values, and the chart's own is off.
 */
export function GpuLegend({
  chart,
  gpus,
  now,
  threshold,
}: {
  chart: GpuChart;
  /** The GPUs that have a line on the chart, by index. */
  gpus: readonly number[];
  now: HostGpu[];
  /** The chart's threshold, in its unit: null for none. */
  threshold: number | null;
}) {
  return (
    <ul
      data-gpu-legend=""
      className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-(--color-text-secondary)"
    >
      {now.map((g) => {
        const raw = gpus.includes(g.index) ? chart.nowOf(g) : null;
        const value = raw === null ? null : chart.toUnit(raw);
        const warn = overGpuThreshold(value, threshold);
        return (
          <li key={g.index} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="size-2.5 shrink-0 rounded-[3px]"
              style={{ backgroundColor: gpuColor(g.index) }}
            />
            <span>{`GPU ${g.index}`}</span>
            <b
              data-intent={warn ? 'warning' : undefined}
              className={`font-mono font-medium tabular-nums ${
                warn ? 'text-amber-700 dark:text-amber-400' : 'text-gray-700 dark:text-gray-300'
              }`}
            >
              {value === null ? 'no sample' : chart.format(value)}
            </b>
          </li>
        );
      })}
    </ul>
  );
}
