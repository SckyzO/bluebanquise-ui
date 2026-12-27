import { LineAreaChart } from '@sckyzo/cosmos-charts';
import { ErrorState } from '@sckyzo/cosmos-react';
import { memo, useCallback, useMemo } from 'react';
import { useTimeRange } from '../../app/timeRangeContext';
import { useTimeZone } from '../../app/time';
import { RefreshError } from '../../components/RefreshError';
import type { GpuSeries, HostGpu } from '../../data/model';
import type { PolledAnswer } from '../../data/usePolledQuery';
import { GpuLegend } from './GpuLegend';
import { alignGpuSeries, gpuColor, type GpuChart } from './gpus';
import {
  axisCategories,
  axisFloor,
  bands,
  formatTick,
  formatWithLimits,
  rangeStats,
  timeTicks,
} from './metrics';

/**
 * The chart of a GPU card: one line per GPU over the range, in its colour, with the threshold as a
 * dashed line over the band it starts. It draws again only when its own inputs change: the page
 * renders at each tick of the clock and at each answer of the GPUs now, and a new render of the
 * chart would start Recharts' draw over.
 */
const GpuPlot = memo(function GpuPlot({
  chart,
  times,
  lines,
  values,
  threshold,
  capacityGB,
  phrase,
}: {
  chart: GpuChart;
  /** The times of the shared axis, and one line per GPU on it, as `alignGpuSeries` gives them. */
  times: number[];
  lines: { gpu: number; data: number[] }[];
  /** Every point of every line. */
  values: number[];
  threshold: number | null;
  capacityGB: number | null;
  phrase: string;
}) {
  const { rangeMs } = useTimeRange();
  const timeZone = useTimeZone();
  const categories = useMemo(
    () => axisCategories(times, rangeMs, timeZone),
    [times, rangeMs, timeZone]
  );
  // The axis labels round times, as Metrics does; the tooltip writes the full category.
  const ticks = useMemo(() => {
    const category = new Map(times.map((t, i) => [t, categories[i]!]));
    return new Map(
      timeTicks(times, rangeMs, timeZone).map((t) => [
        category.get(t)!,
        formatTick(t, rangeMs, timeZone),
      ])
    );
  }, [times, categories, rangeMs, timeZone]);
  const xTicks = useMemo(() => [...ticks.keys()], [ticks]);
  const formatXTick = useCallback(
    (category: string | number) => ticks.get(String(category)) ?? String(category),
    [ticks]
  );
  return (
    <LineAreaChart
      series={lines.map((l) => ({ name: `GPU ${l.gpu}`, data: l.data }))}
      categories={categories}
      xTicks={xTicks}
      formatXTick={formatXTick}
      colors={lines.map((l) => gpuColor(l.gpu))}
      variant="line"
      height={168}
      showLegend={false}
      min={axisFloor(chart, values, threshold === null ? [] : [threshold])}
      max={chart.max ?? capacityGB ?? undefined}
      // The threshold is a temperature, the only one a GPU chart has.
      formatValue={
        threshold === null ? chart.format : formatWithLimits(chart.format, '°C', [threshold])
      }
      xTitle={timeZone === 'UTC' ? 'Time (UTC)' : undefined}
      referenceLines={
        threshold === null
          ? undefined
          : [
              {
                value: threshold,
                label: `gpu_nvidia probe fails above ${threshold} °C`,
                name: 'Warning',
                intent: 'warning',
                dashed: true,
              },
            ]
      }
      referenceLinesInTooltip
      // The band tints a step of the axis above the threshold at least: with no top, it would have
      // no height while the GPUs run under it.
      referenceBands={
        threshold === null
          ? undefined
          : bands(chart, values, { warning: threshold, critical: null })
      }
      ariaLabel={`${chart.title}, ${phrase}`}
    />
  );
});

/**
 * One metric of the GPUs over the range, one line per GPU in its colour: the title, the threshold's
 * key when it has one, the min and the max over every line, then the legend with each GPU now and
 * the chart.
 */
export function GpuChartCard({
  chart,
  answer,
  now,
  threshold,
  capacityGB,
  phrase,
}: {
  chart: GpuChart;
  answer: PolledAnswer<GpuSeries[]>;
  /** The GPUs now, for the legend. */
  now: HostGpu[];
  /**
   * The `ssh_check_gpu_nvidia` probe's threshold, in °C, on the chart it applies to: null for none.
   */
  threshold: number | null;
  /** The top of the axis of a chart with no `max` of its own, in GB: null for none. */
  capacityGB: number | null;
  phrase: string;
}) {
  const { times, lines } = useMemo(
    () => alignGpuSeries(answer.value ?? [], chart.toUnit),
    [answer.value, chart.toUnit]
  );
  // Every point of every line: the holes of a GPU that lacks a time are left out.
  const values = useMemo(() => lines.flatMap((l) => l.data.filter(Number.isFinite)), [lines]);
  const stats = rangeStats(values);
  const f = chart.format;
  return (
    <div
      data-gpu-metric={chart.key}
      className="min-w-0 rounded-xl border border-(--color-border) bg-white p-4 dark:bg-gray-900"
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-base font-semibold text-(--color-text-primary)">{chart.title}</h3>
        {threshold !== null && (
          <span className="inline-flex items-center gap-1.5 text-xs text-(--color-text-secondary)">
            <span aria-hidden="true" className="w-4 border-t-2 border-dashed border-amber-500" />
            {`warn above ${threshold} °C`}
          </span>
        )}
        {stats !== null && (
          <span className="ms-auto text-sm text-(--color-text-secondary)">
            min{' '}
            <b className="font-mono font-medium text-gray-700 tabular-nums dark:text-gray-300">
              {f(stats.min)}
            </b>{' '}
            · max{' '}
            <b className="font-mono font-medium text-gray-700 tabular-nums dark:text-gray-300">
              {f(stats.max)}
            </b>
          </span>
        )}
      </div>
      {answer.value === null ? (
        // No answer yet: say nothing, rather than that the GPUs have no sample.
        answer.error !== null && (
          <ErrorState compact title="Could not read this series" description={answer.error} />
        )
      ) : (
        <>
          <RefreshError error={answer.error} className="mt-1" />
          <GpuLegend chart={chart} gpus={lines.map((l) => l.gpu)} now={now} threshold={threshold} />
          <div className="mt-3">
            <GpuPlot
              chart={chart}
              times={times}
              lines={lines}
              values={values}
              threshold={threshold}
              capacityGB={capacityGB}
              phrase={phrase}
            />
          </div>
        </>
      )}
    </div>
  );
}
