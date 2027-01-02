// The CPUs and the GPUs that Slurm has given to jobs, and the power of the cluster, asked once for
// the Overview: its tile and its cards "Load", "Power" and "Load and power" share them.
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useRun } from '../../app/directorContext';
import { LoginRefusedContext } from '../../app/role';
import { useWindow } from '../../components/table/widths';
import type { WidgetId } from '../../components/widgetLines';
import type { KpiKey } from '../../config';
import { KPI_METRIC } from '../../data/kpiMetric';
import { hasSlurm } from '../../data/packs';
import { useSnapshot, useSource } from '../../data/source';
import { CURRENT_RANGE_MS, useRangeQuery, type RangeAnswer } from '../../data/useRangeQuery';
import { hasCpuGpuTile, useOverviewChoices } from './overviewChoices';
import { LIVE, tileOf, useCurve, useTile, type Pause, type Tile } from './useTile';

/** One metric: `card` follows the range and the pause of the cards, `now` neither. */
export interface Allocated {
  card: Tile;
  now: Tile;
}

interface AllocatedData {
  cpu: Allocated;
  gpu: Allocated;
  power: Tile;
  /** Whether a card that follows the range is on the page. */
  followsRange: boolean;
  /** One pause for these cards, which are often side by side: they show the same instant. */
  pause: Pause;
  onPaused: (paused: boolean) => void;
}

/** A pause: when, in which run of the demo, and the values on screen then. */
interface Stop {
  run: number;
  end: number;
  cpu: RangeAnswer;
  gpu: RangeAnswer;
}

const PERCENT = 100;
const UNREAD: RangeAnswer = { series: null, error: null, start: null, end: null, since: null };

/** The value of now, asked whatever the pause: the number of a tile never stops. */
const useLive = (kpi: KpiKey, asked: boolean) =>
  useRangeQuery(asked ? KPI_METRIC[kpi] : null, undefined, CURRENT_RANGE_MS, false);

/** `atPause`: the live value when the cards were paused, null for one of another run of the demo. */
function useAllocatedOf(
  kpi: KpiKey,
  asked: boolean,
  pause: Pause,
  live: RangeAnswer,
  atPause: RangeAnswer | null
): Allocated {
  const refused = useContext(LoginRefusedContext);
  const curve = useCurve(kpi, PERCENT, pause, asked);
  // The value where the curve stops: the live one is up to a refresh older.
  const stopped = useRangeQuery(
    asked && pause.paused ? KPI_METRIC[kpi] : null,
    undefined,
    CURRENT_RANGE_MS,
    true,
    pause.end ?? curve.answer.end
  );
  const held = atPause ?? UNREAD;
  const value = !pause.paused
    ? live
    : stopped.series !== null
      ? stopped
      : { ...held, error: stopped.error ?? held.error };
  return {
    card: tileOf(curve, value, { drawsCurve: true, refused }),
    now: tileOf(curve, live, { drawsCurve: false, refused }),
  };
}

const AllocatedContext = createContext<AllocatedData | null>(null);

/** It asks for what the page shows: without Slurm, the power alone. */
export function AllocatedProvider({ children }: { children?: ReactNode }) {
  const source = useSource();
  const run = useRun();
  const { phone } = useWindow();
  const choices = useOverviewChoices();
  const hasTile = hasCpuGpuTile(choices, phone);
  const has = (id: WidgetId) => choices.widgets.some((line) => line.includes(id));
  const slurm = useSnapshot(hasSlurm);
  const hasCard = slurm && (has('load') || has('allocated'));
  const hasPower = has('load') || has('power');
  const asked = hasCard || (slurm && hasTile);
  const [stop, setStop] = useState<Stop | null>(null);
  const liveCpu = useLive('cpuAllocated', asked);
  const liveGpu = useLive('gpuAllocated', asked);
  const followsRange = hasCard || hasPower;
  // A card added later starts live, and not at a pause that nobody sees any more.
  if (stop !== null && !followsRange) setStop(null);
  // A reset of the demo is another world, whose clock and values these are not of.
  const own = stop?.run === run ? stop : null;
  const paused = stop !== null;
  // The queries do not end together: a pause stops them all at the time it was asked.
  const end = own?.end ?? null;
  const pause = useMemo(() => (paused ? { paused, end } : LIVE), [paused, end]);
  const cpu = useAllocatedOf('cpuAllocated', asked, pause, liveCpu, own?.cpu ?? null);
  const gpu = useAllocatedOf('gpuAllocated', asked, pause, liveGpu, own?.gpu ?? null);
  const power = useTile('clusterPower', 1 / 1000, pause, hasPower);
  const onPaused = useCallback(
    (next: boolean) =>
      setStop(next ? { run, end: source.getSnapshot().now, cpu: liveCpu, gpu: liveGpu } : null),
    [source, run, liveCpu, liveGpu]
  );
  const value = { cpu, gpu, power, followsRange, pause, onPaused };
  return createElement(AllocatedContext, { value }, children);
}

export function useAllocated(): AllocatedData {
  const allocated = useContext(AllocatedContext);
  if (allocated === null) throw new Error('useAllocated needs an AllocatedProvider');
  return allocated;
}
