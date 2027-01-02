import { LineAreaChart } from '@sckyzo/cosmos-charts';
import { ErrorState } from '@sckyzo/cosmos-react';
import { memo, useMemo, type ReactNode } from 'react';
import { useTimeZone } from '../../app/time';
import { rangePhrase } from '../../app/timeRange';
import { useTimeRange } from '../../app/timeRangeContext';
import { ExpressionNote } from '../../components/ExpressionNote';
import { Panel } from '../../components/Panel';
import { RefreshError } from '../../components/RefreshError';
import { useWindow } from '../../components/table/widths';
import { useTimeAxis } from '../../components/timeAxis';
import { WIDGET_INFO } from '../../components/widgetLines';
import { alignSeries } from '../../data/alignSeries';
import { hasSlurm } from '../../data/packs';
import { useSnapshot } from '../../data/source';
import { useAllocated } from './allocated';
import { PauseButton, RangeMenu } from './RangeMenu';
import { TONE_COLOR } from './tileParts';
import type { Tile } from './useTile';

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
      variant="area"
      // The page is whole in a window of 2560x1440, to the pixel.
      height={158}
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

/**
 * A chart of a card: its title, with what is at the end of its line, then the rest. `isAlone`: the
 * card has no other, and its own title is enough.
 */
function Part({
  title,
  note,
  end,
  isAlone,
  children,
}: {
  title: string;
  note?: ReactNode;
  end: ReactNode;
  isAlone: boolean;
  children: ReactNode;
}) {
  const values = (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs tabular-nums">{end}</div>
  );
  return (
    <div data-chart={title} className="min-w-0">
      <div className="mb-2 flex min-h-6 flex-wrap items-center justify-between gap-x-3.5 gap-y-1">
        <div className="flex items-center gap-2">
          {isAlone ? values : <h3 className="text-sm font-medium">{title}</h3>}
          {note}
        </div>
        {!isAlone && values}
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

function AllocatedChart({ isAlone = false }: { isAlone?: boolean }) {
  const { rangeMs } = useTimeRange();
  const allocated = useAllocated();
  const cpu = allocated.cpu.card;
  const gpu = allocated.gpu.card;
  const hasCpu = cpu.curveError === null;
  const hasGpu = gpu.curveError === null && !gpu.absent;
  const lines = useMemo(() => {
    const drawn = [
      ...(hasCpu ? [{ name: 'CPU (%)', color: TONE_COLOR.cpu, points: cpu.points }] : []),
      ...(hasGpu ? [{ name: 'GPU (%)', color: TONE_COLOR.gpu, points: gpu.points }] : []),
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
      isAlone={isAlone}
      title="Allocated by Slurm"
      end={
        <>
          <Key color={TONE_COLOR.cpu} text={`CPU ${valueOf(cpu, '%')}`}>
            <ExpressionNote kpi="cpuAllocated" start={cpu.start} since={cpu.since} />
          </Key>
          {!gpu.absent && (
            <Key color={TONE_COLOR.gpu} text={`GPU ${valueOf(gpu, '%')}`}>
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

function PowerChart({ isAlone = false }: { isAlone?: boolean }) {
  const { power } = useAllocated();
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
      isAlone={isAlone}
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
 * What changes the charts of these cards, in the head of each one: one range, which Host and Logs
 * share, and one pause. The tile above stays live.
 */
function Controls({ small = false }: { small?: boolean }) {
  const { pause, onPaused } = useAllocated();
  return (
    <div className="flex items-center gap-2">
      <RangeMenu />
      <PauseButton paused={pause.paused} onPaused={onPaused} small={small} />
    </div>
  );
}

/** One of these cards. On a phone, another range has longer words, and the card would move. */
function RangeCard({
  id,
  sub,
  small,
  children,
}: {
  id: 'allocated' | 'power' | 'load';
  sub: string;
  small?: boolean;
  children: ReactNode;
}) {
  const { phone } = useWindow();
  return (
    <Panel
      title={WIDGET_INFO[id].title}
      sub={sub}
      action={<Controls small={small} />}
      wrap={phone ? 'always' : true}
      fill
    >
      {children}
    </Panel>
  );
}

/** The CPUs and the GPUs that Slurm has given to jobs. */
export const AllocatedCard = () => (
  <RangeCard id="allocated" sub="Allocated by Slurm" small>
    <AllocatedChart isAlone />
  </RangeCard>
);

export const PowerCard = () => (
  <RangeCard id="power" sub="The whole cluster" small>
    <PowerChart isAlone />
  </RangeCard>
);

/** The two in one. */
export function LoadCard() {
  const slurm = useSnapshot(hasSlurm);
  return (
    <RangeCard id="load" sub="From Prometheus">
      <div className={`grid grid-cols-1 gap-6 ${slurm ? 'sm:grid-cols-2' : ''}`}>
        {slurm && <AllocatedChart />}
        <PowerChart />
      </div>
    </RangeCard>
  );
}
