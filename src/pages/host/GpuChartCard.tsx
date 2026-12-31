import { LineAreaChart } from '@sckyzo/cosmos-charts';
import { ErrorState } from '@sckyzo/cosmos-react';
import { memo, useCallback, useMemo, useState } from 'react';
import { useTimeRange } from '../../app/timeRangeContext';
import { useTimeZone } from '../../app/time';
import { RefreshError } from '../../components/RefreshError';
import { useTimeAxis } from '../../components/timeAxis';
import type { GpuSeries, HostGpu } from '../../data/model';
import type { PolledAnswer } from '../../data/usePolledQuery';
import { alignGpuSeries, gpuColor, overGpuThreshold, type GpuChart } from './gpus';
import { axisFloor, bands, formatWithLimits, rangeStats } from './metrics';

/** What a chart keeps for its curves and its axis, whatever its legend takes over them. */
const CURVES_PX = 168;

/**
 * The height of the legend that Cosmos draws inside the chart, one line at first. Four GPUs take one
 * line or two with the width of the card, the font and the values. The legend comes after the chart,
 * once Recharts has measured it: hence the first observer. To remove once a chart of Cosmos can keep
 * the height of its curves (https://github.com/SckyzO/cosmos/issues/889).
 */
function useLegendHeight() {
  const [height, setHeight] = useState(38);
  const box = useCallback((el: HTMLDivElement) => {
    let legend: Element | null = null;
    const size = new ResizeObserver(() => {
      if (legend?.isConnected) setHeight(Math.ceil(legend.getBoundingClientRect().height));
    });
    const follow = () => {
      const next = el.querySelector('.recharts-legend-wrapper');
      if (next === legend) return;
      size.disconnect();
      legend = next;
      if (legend !== null) size.observe(legend);
    };
    const content = new MutationObserver(follow);
    content.observe(el, { childList: true, subtree: true });
    follow();
    return () => {
      content.disconnect();
      size.disconnect();
    };
  }, []);
  return [box, height] as const;
}

/** What the legend writes after the name of a GPU. */
type LegendText = { text: string; intent?: 'warning' };

/**
 * The chart of a GPU card: one line per GPU over the range, in its colour, with the threshold as a
 * dashed line over the band it starts, under a legend with each GPU now. A click on a GPU there hides
 * its curve. It draws again only when its own inputs change: the page renders at each tick of the
 * clock, and a new render of the chart would start Recharts' draw over.
 */
const GpuPlot = memo(function GpuPlot({
  chart,
  times,
  lines,
  values,
  legend,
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
  /** The `LegendText` of each line, in JSON: the same texts draw nothing again. */
  legend: string;
  threshold: number | null;
  capacityGB: number | null;
  phrase: string;
}) {
  const { rangeMs } = useTimeRange();
  const timeZone = useTimeZone();
  const { categories, xTicks, formatXTick } = useTimeAxis(times, rangeMs);
  const [box, legendHeight] = useLegendHeight();
  const texts = JSON.parse(legend) as LegendText[];
  return (
    <div ref={box}>
      <LineAreaChart
        // Cosmos knows a hidden curve by its place: when a GPU comes or goes, the chart starts over
        // with every curve shown, rather than hide another one.
        key={lines.map((l) => l.gpu).join()}
        series={lines.map((l) => ({ name: `GPU ${l.gpu}`, data: l.data }))}
        categories={categories}
        xTicks={xTicks}
        formatXTick={formatXTick}
        colors={lines.map((l) => gpuColor(l.gpu))}
        variant="line"
        height={CURVES_PX + legendHeight}
        showLegend
        legendValue={(_, i) => texts[i]}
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
    </div>
  );
});

/**
 * One metric of the GPUs over the range, one line per GPU in its colour: the title, the threshold's
 * key when it has one, the min and the max over every line, then the chart under its
 * legend, with each GPU now.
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
  const indexes = now.map((g) => g.index).join(' ');
  const { times, lines } = useMemo(() => {
    const { times, lines } = alignGpuSeries(answer.value ?? [], chart.toUnit);
    // A GPU that answers now and has no point in the range has an empty line, to be in the legend.
    const missing = indexes
      .split(' ')
      .filter((i) => i !== '' && !lines.some((l) => l.gpu === Number(i)))
      .map((i) => ({ gpu: Number(i), data: [] }));
    return { times, lines: [...lines, ...missing].sort((a, b) => a.gpu - b.gpu) };
  }, [answer.value, chart.toUnit, indexes]);
  // Every point of every line: the holes of a GPU that lacks a time are left out.
  const values = useMemo(() => lines.flatMap((l) => l.data.filter(Number.isFinite)), [lines]);
  const stats = rangeStats(values);
  const f = chart.format;
  const legend = lines.map(({ gpu, data }): LegendText => {
    const g = now.find((g) => g.index === gpu);
    const raw = g !== undefined && data.length > 0 ? chart.nowOf(g) : null;
    if (raw === null) return { text: 'no sample' };
    const value = chart.toUnit(raw);
    return overGpuThreshold(value, threshold)
      ? { text: `${f(value)}, above ${threshold} °C`, intent: 'warning' }
      : { text: f(value) };
  });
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
          <div className="mt-1.5">
            <GpuPlot
              chart={chart}
              times={times}
              lines={lines}
              values={values}
              legend={JSON.stringify(legend)}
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
