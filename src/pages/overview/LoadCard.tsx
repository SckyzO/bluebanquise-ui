import { LineAreaChart } from '@sckyzo/cosmos-charts';
import { ErrorState } from '@sckyzo/cosmos-react';
import { memo, useMemo, useState, type ReactNode } from 'react';
import { useRun } from '../../app/directorContext';
import { useTimeZone } from '../../app/time';
import { rangePhrase } from '../../app/timeRange';
import { useTimeRange } from '../../app/timeRangeContext';
import { ExpressionNote } from '../../components/ExpressionNote';
import { Panel } from '../../components/Panel';
import { RefreshError } from '../../components/RefreshError';
import { useTimeAxis } from '../../components/timeAxis';
import { TimeRangeControls } from '../../components/TimeRangeControls';
import { alignSeries } from '../../data/alignSeries';
import { hasSlurm } from '../../data/packs';
import { useSnapshot, useSource } from '../../data/source';
import { useTile, type Pause, type Tile } from './useTile';

// The first two colours of Cosmos's charts, given to them: a line drawn alone keeps the colour of
// its key.
const CPU_COLOR = 'var(--color-brand-500, #465fff)';
const GPU_COLOR = 'var(--color-chart-2, #06b6d4)';

type Lines = {
  times: number[];
  /** Named with their unit: the axis and the tooltip write bare numbers. */
  series: { name: string; data: number[] }[];
  colors?: string[];
};

const whole = (v: number) => v.toFixed(0);
const valueOf = (tile: Tile, unit: string) =>
  tile.last === undefined ? '—' : `${tile.last.toFixed(1)} ${unit}`;

/**
 * The lines on one time axis. Drawn again only when its own inputs change: the card renders at each
 * answer of a value, and a new render of the chart would start Recharts' draw over.
 */
const Plot = memo(function Plot({
  lines,
  max,
  loading,
  label,
  unit,
}: {
  lines: Lines;
  max?: number;
  loading: boolean;
  label: string;
  unit: string;
}) {
  const { range, rangeMs } = useTimeRange();
  const timeZone = useTimeZone();
  const axis = useTimeAxis(lines.times, rangeMs);
  return (
    <LineAreaChart
      series={lines.series}
      {...axis}
      colors={lines.colors}
      variant="line"
      height={186}
      showLegend={false}
      max={max}
      formatValue={whole}
      xTitle={timeZone === 'UTC' ? 'Time (UTC)' : undefined}
      loading={loading}
      ariaLabel={`${label}, ${rangePhrase(range)}, in ${unit}`}
    />
  );
});

/**
 * What did not come of one query, in the sentence of the tool: its curve, its value, or a refresh.
 * `alone`: there is no chart, and the message has its place.
 */
function Failures({ tile, what, alone }: { tile: Tile; what: string; alone: boolean }) {
  const { curveError, valueError, refreshError } = tile;
  return (
    <>
      {curveError !== null && alone ? (
        <ErrorState compact title={`Could not read ${what}`} description={curveError} />
      ) : (
        <RefreshError error={curveError} what={`Could not read ${what}`} className="mb-2" />
      )}
      <RefreshError
        error={curveError === null ? valueError : null}
        what={`Could not read ${what} now`}
        className="mb-2"
      />
      <RefreshError error={refreshError} what={`Could not refresh ${what}`} className="mb-2" />
    </>
  );
}

/** A chart of the card: its title, with what is at the end of its line, then the rest. */
function Part({
  title,
  note,
  end,
  children,
}: {
  title: string;
  note?: ReactNode;
  end: ReactNode;
  children: ReactNode;
}) {
  return (
    <div data-chart={title} className="min-w-0">
      <div className="mb-2 flex min-h-6 flex-wrap items-center justify-between gap-x-3.5 gap-y-1">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-medium">{title}</h3>
          {note}
        </div>
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs tabular-nums">
          {end}
        </div>
      </div>
      {children}
    </div>
  );
}

/** The key of a line, with its value now and the expression behind it. */
function Key({ color, text, children }: { color: string; text: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-(--color-text-secondary)">
      <span
        aria-hidden="true"
        className="h-[3px] w-2.5 rounded-xs"
        style={{ backgroundColor: color }}
      />
      <span>{text}</span>
      {children}
    </span>
  );
}

function AllocatedChart({ pause }: { pause: Pause }) {
  const { rangeMs } = useTimeRange();
  const cpu = useTile('cpuAllocated', 100, pause);
  const gpu = useTile('gpuAllocated', 100, pause);
  const hasCpu = cpu.curveError === null;
  const hasGpu = gpu.curveError === null && !gpu.absent;
  const lines = useMemo(() => {
    const drawn = [
      ...(hasCpu ? [{ name: 'CPU (%)', color: CPU_COLOR, points: cpu.points }] : []),
      ...(hasGpu ? [{ name: 'GPU (%)', color: GPU_COLOR, points: gpu.points }] : []),
    ];
    // The older of two answers has times that the range has left: the axis would put them right
    // beside the newer ones, with no gap.
    const newest = Math.max(...drawn.map((l) => l.points.at(-1)?.t ?? -Infinity));
    const { times, data } = alignSeries(
      drawn.map((l) => l.points.filter((p) => p.t > newest - rangeMs))
    );
    return {
      times,
      series: drawn.map(({ name }, i) => ({ name, data: data[i]! })),
      colors: drawn.map((l) => l.color),
    };
  }, [hasCpu, hasGpu, cpu.points, gpu.points, rangeMs]);
  const alone = !hasCpu && !hasGpu;
  return (
    <Part
      title="Allocated by Slurm"
      end={
        <>
          <Key color={CPU_COLOR} text={`CPU ${valueOf(cpu, '%')}`}>
            <ExpressionNote kpi="cpuAllocated" start={cpu.start} since={cpu.since} />
          </Key>
          {!gpu.absent && (
            <Key color={GPU_COLOR} text={`GPU ${valueOf(gpu, '%')}`}>
              <ExpressionNote kpi="gpuAllocated" start={gpu.start} since={gpu.since} />
            </Key>
          )}
        </>
      }
    >
      <Failures tile={cpu} what="the CPUs allocated" alone={alone} />
      <Failures tile={gpu} what="the GPUs allocated" alone={alone} />
      {!alone && (
        <Plot
          lines={lines}
          max={100}
          // The first line to come is drawn without the other.
          loading={(!hasCpu || cpu.drawing) && (!hasGpu || gpu.drawing)}
          label="Allocated by Slurm"
          unit="percent"
        />
      )}
    </Part>
  );
}

function PowerChart({ pause }: { pause: Pause }) {
  const power = useTile('clusterPower', 1 / 1000, pause);
  const { points, curveError } = power;
  const lines = useMemo(
    () => ({
      times: points.map((p) => p.t),
      series: [{ name: 'Power (kW)', data: points.map((p) => p.v) }],
    }),
    [points]
  );
  return (
    <Part
      title="Power"
      note={<ExpressionNote kpi="clusterPower" start={power.start} since={power.since} />}
      end={<strong className="font-semibold">{valueOf(power, 'kW')}</strong>}
    >
      <Failures tile={power} what="the power" alone />
      {curveError === null && (
        <Plot lines={lines} loading={power.drawing} label="Power" unit="kilowatts" />
      )}
    </Part>
  );
}

/**
 * The CPUs and the GPUs that Slurm has given to jobs, and the power of the cluster, over the range
 * picked in its header. The pause is the card's: the range is the only thing that carries to another.
 */
export function LoadCard() {
  const source = useSource();
  const run = useRun();
  const slurm = useSnapshot(hasSlurm);
  // The queries do not end together: a pause stops them all at the time it was asked.
  const [stop, setStop] = useState<{ run: number; end: number } | null>(null);
  const pause: Pause = {
    paused: stop !== null,
    // A reset of the demo is another world, whose clock this time is not on.
    end: stop?.run === run ? stop.end : null,
  };
  const onPaused = (paused: boolean) =>
    setStop(paused ? { run, end: source.getSnapshot().now } : null);
  return (
    <Panel
      title="Load and power"
      sub="From Prometheus"
      action={<TimeRangeControls paused={pause.paused} onPaused={onPaused} />}
      wrap
      fill
    >
      <div className={`grid grid-cols-1 gap-6 ${slurm ? 'sm:grid-cols-2' : ''}`}>
        {/* A component of its own: its questions go with it. */}
        {slurm && <AllocatedChart pause={pause} />}
        <PowerChart pause={pause} />
      </div>
    </Panel>
  );
}
