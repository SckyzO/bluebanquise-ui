import type { HostGpu } from '../../data/model';
import { AboveThreshold } from './AboveThreshold';
import { GpuSquare } from './GpuParts';
import { overGpuThreshold, type GpuChart } from './gpus';

/**
 * The legend of a GPU chart: one entry per GPU that answers now or has a line on the chart, by
 * index: its colour, `GPU <n>` and its value now, amber above `threshold`. A GPU with no line on the
 * chart (not in `gpus`), or with no value now, says `no sample`. Cosmos's legend writes the names
 * only: this one carries the values, and the chart's own is off.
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
  const byIndex = new Map(now.map((g) => [g.index, g]));
  const indexes = [...new Set([...byIndex.keys(), ...gpus])].sort((a, b) => a - b);
  return (
    <ul
      data-gpu-legend=""
      className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-(--color-text-secondary)"
    >
      {indexes.map((index) => {
        const g = byIndex.get(index);
        const raw = g !== undefined && gpus.includes(index) ? chart.nowOf(g) : null;
        const value = raw === null ? null : chart.toUnit(raw);
        const warn = overGpuThreshold(value, threshold);
        return (
          <li key={index} className="inline-flex items-center gap-1.5">
            <GpuSquare index={index} />
            <span>{`GPU ${index}`}</span>
            <b
              data-intent={warn ? 'warning' : undefined}
              className={`font-mono font-medium tabular-nums ${
                warn ? 'text-amber-700 dark:text-amber-400' : 'text-gray-700 dark:text-gray-300'
              }`}
            >
              {value === null ? 'no sample' : chart.format(value)}
              {warn && <AboveThreshold level="warning" />}
            </b>
          </li>
        );
      })}
    </ul>
  );
}
