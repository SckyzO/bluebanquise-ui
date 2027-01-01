// The space used of the file systems that the site names: a bar each, or its curve over 7 days.
import { LineAreaChart } from '@sckyzo/cosmos-charts';
import { EmptyState, ErrorState } from '@sckyzo/cosmos-react';
import { HardDrive } from 'lucide-react';
import { memo, useMemo } from 'react';
import { NotConfigured } from '../../../app/Needs';
import { formatWhen, useTimeZone } from '../../../app/time';
import { NoDataYet } from '../../../components/NoDataYet';
import { Panel } from '../../../components/Panel';
import { RefreshError } from '../../../components/RefreshError';
import { axisCategories } from '../../../components/timeAxis';
import { WIDGET_INFO } from '../../../components/widgetLines';
import { useConfig } from '../../../config';
import type { Snapshot } from '../../../data/model';
import { useSnapshot } from '../../../data/source';
import {
  fileSystemStates,
  fillLevel,
  fullText,
  isFullSoon,
  notAShare,
  othersText,
  spaceText,
  STORAGE_RANGE_MS,
  STORAGE_STEP_MS,
  type FileSystemState,
  type StorageUse,
} from '../../../data/storage';
import { toneColor } from '../tileStyle';
import { useOverviewChoices } from '../overviewChoices';
import { useTilePreset } from '../useTilePreset';
import { useStorageFree, useStorageUsed } from './useStorage';

const TITLE = WIDGET_INFO.storage.title;
const SHOWN_MAX = 4;
const SOFT = 'text-(--color-text-secondary)';
const RED = 'text-red-600 dark:text-red-400';

const selectNow = (s: Snapshot) => s.now;

/** The color of a bar or of a curve; gray for a file system that says nothing now. */
function useInk() {
  const preset = useTilePreset();
  return ({ percent, silentSince }: FileSystemState): string => {
    if (silentSince !== null) return toneColor(preset, 'quiet');
    const level = fillLevel(percent);
    if (level === null) return 'var(--color-brand-500)';
    return toneColor(preset, level === 'full' ? 'bad' : 'warn');
  };
}

const isFull = (fs: FileSystemState) => fs.silentSince === null && fillLevel(fs.percent) === 'full';

const nameOf = ({ mountpoint }: Pick<FileSystemState, 'mountpoint'>) =>
  mountpoint === '' ? 'no mountpoint' : mountpoint;

const Name = ({ fs }: { fs: FileSystemState }) => (
  <span
    className={fs.mountpoint === '' ? 'pe-0.5 italic' : 'font-mono text-[13px]'}
    title={nameOf(fs)}
  >
    {nameOf(fs)}
  </span>
);

/** "no value since 08:00", in the place of what nobody knows now. */
function Silent({ since }: { since: number }) {
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  return (
    <span
      className={`text-xs ${SOFT}`}
    >{`no value since ${formatWhen(since, now, timeZone)}`}</span>
  );
}

function Bars({ shown }: { shown: readonly FileSystemState[] }) {
  const ink = useInk();
  const { value: free, error } = useStorageFree();
  // Its expression answers, and for none of these: its label is not the same.
  const heard = shown.filter((fs) => fs.silentSince === null);
  const isElsewhere =
    free !== null && heard.length > 0 && heard.every((fs) => !free.has(fs.mountpoint));
  return (
    <>
      <ul aria-label={TITLE} className="flex flex-col gap-3">
        {shown.map((fs) => {
          // What it was before a failure is not what is left now.
          const left =
            fs.silentSince === null && error === null ? free?.get(fs.mountpoint) : undefined;
          return (
            <li key={fs.mountpoint} className="text-sm">
              <p className="flex items-baseline justify-between gap-3">
                {/* The name alone is cut: the rest is what somebody has to read. */}
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className="min-w-0 truncate">
                    <Name fs={fs} />
                  </span>
                  {fs.fullInMs !== null && (
                    <span
                      className={`shrink-0 text-xs ${isFull(fs) || isFullSoon(fs) ? RED : SOFT}`}
                    >
                      {fullText(fs.fullInMs)}
                    </span>
                  )}
                </span>
                <span className="shrink-0 tabular-nums">
                  {fs.silentSince !== null && (
                    <>
                      <Silent since={fs.silentSince} />{' '}
                    </>
                  )}
                  <strong className={fs.silentSince === null ? undefined : SOFT}>
                    {fs.percent} %
                  </strong>
                  {left !== undefined && (
                    <span className={`text-xs ${SOFT}`}> {spaceText(left)} free</span>
                  )}
                </span>
              </p>
              <span
                aria-hidden="true"
                className="mt-1 block h-1.5 overflow-hidden rounded-full bg-gray-200 forced-color-adjust-none dark:bg-gray-800"
              >
                <span
                  className="block h-full rounded-full"
                  style={{ width: `${Math.min(100, fs.percent)}%`, backgroundColor: ink(fs) }}
                />
              </span>
            </li>
          );
        })}
      </ul>
      <RefreshError
        error={error ?? (isElsewhere ? 'kpis.storageFree has no value for these' : null)}
        what="Could not read the space left"
        className="mt-3"
      />
    </>
  );
}

/** Less the first one, whose weekday and hour are those of the last. */
const POINTS = STORAGE_RANGE_MS / STORAGE_STEP_MS;
const POINTS_A_DAY = 24;
/** The days ago that the axis names. */
const TICKS = [7, 5, 3, 1];

const percentText = (v: number) => v.toFixed(0);

/** Drawn again only for another answer: a new render would start the draw over. */
const Curve = memo(function Curve({
  fs,
  end,
  color,
  height,
}: {
  fs: FileSystemState;
  end: number;
  color: string;
  height: number;
}) {
  const timeZone = useTimeZone();
  const { categories, ticks, series } = useMemo(() => {
    const times = Array.from(
      { length: POINTS },
      (_, i) => end - (POINTS - 1 - i) * STORAGE_STEP_MS
    );
    const named = axisCategories(times, STORAGE_RANGE_MS, timeZone);
    // A time without a value is a hole: the curve stops there.
    const data = new Array<number>(POINTS);
    for (const { t, v } of fs.points) {
      const i = POINTS - 1 - Math.round((end - t) / STORAGE_STEP_MS);
      if (i >= 0) data[i] = v * 100;
    }
    return {
      categories: named,
      ticks: new Map(
        TICKS.map((days) => [named[Math.max(0, POINTS - 1 - days * POINTS_A_DAY)]!, `-${days} d`])
      ),
      series: [{ name: `${nameOf(fs)} (%)`, data }],
    };
  }, [fs, end, timeZone]);
  const colors = useMemo(() => [color], [color]);
  const xTicks = useMemo(() => [...ticks.keys()], [ticks]);
  return (
    <LineAreaChart
      variant="area"
      height={height}
      showLegend={false}
      max={Math.max(100, fs.percent)}
      colors={colors}
      categories={categories}
      xTicks={xTicks}
      formatXTick={(category) => ticks.get(String(category)) ?? String(category)}
      formatValue={percentText}
      series={series}
      ariaLabel={`${nameOf(fs)}, space used, the last 7 days, in percent`}
    />
  );
});

function Curves({ shown, end }: { shown: readonly FileSystemState[]; end: number }) {
  const ink = useInk();
  const isAlone = shown.length === 1;
  return (
    <ul
      aria-label={TITLE}
      className={`grid gap-x-5 gap-y-2 ${isAlone ? '' : 'grid-cols-[repeat(2,minmax(0,1fr))]'}`}
    >
      {shown.map((fs) => (
        <li key={fs.mountpoint} className="min-w-0">
          <p className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
            <span className="min-w-0 truncate">
              <Name fs={fs} />
            </span>
            {fs.silentSince === null ? (
              <strong className={`tabular-nums ${isFull(fs) ? RED : ''}`}>{fs.percent} %</strong>
            ) : (
              <Silent since={fs.silentSince} />
            )}
          </p>
          <Curve fs={fs} end={end} color={ink(fs)} height={isAlone ? 170 : 88} />
        </li>
      ))}
    </ul>
  );
}

/** What the answer holds, or why it says nothing of the file systems. */
function Answer({ use, states }: { use: StorageUse; states: FileSystemState[] }) {
  const { storage } = useOverviewChoices().forms;
  const wrong = notAShare(use);
  if (wrong !== null) {
    return (
      <ErrorState
        compact
        title="Not a share from 0 to 1"
        description={`kpis.storageUsed gives ${Number(wrong.value.toPrecision(4))} for ${nameOf(wrong)}.`}
      />
    );
  }
  if (states.length === 0) {
    return (
      <EmptyState
        compact
        icon={HardDrive}
        title="No file system"
        description="Prometheus has no value for kpis.storageUsed over the last 7 days."
      />
    );
  }
  const shown = states.slice(0, SHOWN_MAX);
  return storage === 'bars' ? <Bars shown={shown} /> : <Curves shown={shown} end={use.end} />;
}

export function StorageCard() {
  const isSet = useConfig().kpis.storageUsed !== null;
  const { storage } = useOverviewChoices().forms;
  const { value: use, error, end } = useStorageUsed();
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const states = useMemo(() => (use === null ? [] : fileSystemStates(use)), [use]);
  if (!isSet) {
    return (
      <Panel title={TITLE} fill>
        <NotConfigured why="This card needs an expression of Prometheus that gives the share used of each file system: kpis.storageUsed in config.json." />
      </Panel>
    );
  }
  const others = use !== null && notAShare(use) === null ? states.slice(SHOWN_MAX) : [];
  return (
    <Panel
      title={TITLE}
      sub={storage === 'bars' ? 'Space used, the fullest first' : 'Space used, the last 7 days'}
      fill
      wrap
      action={others.length > 0 && <span className={`text-xs ${SOFT}`}>{othersText(others)}</span>}
    >
      {use !== null ? (
        <>
          <RefreshError
            error={error}
            what={`Could not refresh since ${formatWhen(end!, now, timeZone)}`}
            className="mb-3"
          />
          <Answer use={use} states={states} />
        </>
      ) : error !== null ? (
        <ErrorState compact title="Could not read the storage" description={error} />
      ) : (
        <NoDataYet waiting="Prometheus has not answered yet." />
      )}
    </Panel>
  );
}
