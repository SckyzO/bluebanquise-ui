import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DirectorProvider } from '../app/directorContext';
import type { Director } from '../sim/director';
import { CAN_ALL } from './fixtures/can';
import type { GpuSeries, HostGpu, Snapshot } from './model';
import { NO_PART } from './normalize/parts';
import type { GpuRangeQuery } from './range';
import { DataSourceProvider, type DataSource } from './source';
import { useGpuNow, useGpuRange } from './useGpuQuery';

const HOUR = 3_600_000;
/** What ends a question given up: usePolledQuery's own. */
const signal = expect.any(AbortSignal) as AbortSignal;
const unused = (): never => {
  throw new Error('No action in this test');
};

const GPU0: HostGpu = {
  index: 0,
  model: 'NVIDIA H100 80GB HBM3',
  busId: '00000000:18:00.0',
  temperature: 61,
  memoryTemperature: 70,
  utilization: 95,
  memoryUsedBytes: 40e9,
  memoryCapacityBytes: 80e9,
  powerW: 600,
  smClockMHz: 1980,
  xid: 0,
  pcieReplays: 0,
  energyKWh: 0.3,
};

type NowQuery = { host: string; start: number; end: number };

const oneGpu = (q: GpuRangeQuery): Promise<GpuSeries[]> =>
  Promise.resolve([{ gpu: 0, series: { name: q.metric, points: [{ t: q.end, v: 1 }] } }]);

// useRangeQuery.test.tsx's source: a world clock the test moves by hand, and the two GPU queries
// recorded.
function fakeSource(
  answers: {
    range?: (q: GpuRangeQuery) => Promise<GpuSeries[]>;
    now?: (q: NowQuery) => Promise<HostGpu[]>;
  } = {},
  refreshMs = 5000
) {
  let now = 10_000_000;
  const queryGpuRange = vi.fn(answers.range ?? oneGpu);
  const queryGpus = vi.fn(answers.now ?? (() => Promise.resolve([GPU0])));
  const source: DataSource = {
    can: CAN_ALL,
    subscribe: () => () => {},
    getSnapshot: () => ({ now }) as unknown as Snapshot,
    hostDetail: () => null,
    watchHosts: () => () => {},
    tailConsole: () => () => {},
    queryLogs: () => Promise.resolve([]),
    countLogs: () => Promise.resolve({ error: 0, warning: 0, info: 0 }),
    tailLogs: () => () => {},
    queryLogUnits: () => Promise.resolve([]),
    refreshMs: () => refreshMs,
    queryRange: unused,
    queryGpuRange,
    queryGpus,
    rules: { subscribe: () => () => {}, get: () => NO_PART, refresh: () => {} },
    queryCovered: () => Promise.resolve(new Set()),
    queryTrial: () => Promise.resolve({ label: null, values: new Map() }),
    queryTrialPast: () => Promise.resolve({ points: [], failed: new Map() }),
    queryAlertsDay: () => Promise.resolve([]),
    queryServicesDay: () => Promise.resolve({ end: 0, up: new Map() }),
    queryStorageUsed: () => Promise.reject(new Error('unused')),
    queryStorageFree: () => Promise.reject(new Error('unused')),
    act: {
      ack: unused,
      maintStart: unused,
      maintStop: unused,
      probe: unused,
      drain: unused,
      resume: unused,
      power: unused,
      silence: unused,
      expireSilence: () => {},
    },
    queryJournal: () => Promise.resolve({ entries: [], total: 0, authors: [] }),
    queryThread: () => Promise.resolve({ entries: [], more: false }),
    queryPlanRunner: () => Promise.resolve({ running: true, fault: null }),
    queryProbeGroups: () => Promise.resolve([]),
    queryProbeScripts: () => Promise.resolve({ test: false, scripts: [] }),
    testProbe: () => Promise.reject(new Error('Not tested here')),
    setTimeZone: () => {},
    store: {
      addNote: unused,
      recordAction: unused,
      claim: unused,
      release: unused,
      markRead: unused,
      reportFirstSeen: unused,
      addLogbookEntry: unused,
      removeText: unused,
      plan: unused,
      cancelPlan: unused,
      endPlan: unused,
      startPlan: unused,
      linkSilence: unused,
    },
  };
  return {
    source,
    queryGpuRange,
    queryGpus,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

type FakeDirector = Pick<Director, 'runStart' | 'subscribe' | 'measuredSince'>;

function wrapperOf(source: DataSource, director: FakeDirector | null = null) {
  return ({ children }: { children?: ReactNode }) => (
    <DataSourceProvider source={source}>
      {director === null ? (
        children
      ) : (
        <DirectorProvider director={director as Director}>{children}</DirectorProvider>
      )}
    </DataSourceProvider>
  );
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useGpuRange and useGpuNow', () => {
  it('asks the GPU range of a metric with the step of its range', async () => {
    const { source, queryGpuRange } = fakeSource();
    const { result } = renderHook(() => useGpuRange('gpuPowerW', 'g042', 1_800_000, false), {
      wrapper: wrapperOf(source),
    });
    await act(async () => {});
    expect(queryGpuRange).toHaveBeenCalledTimes(1);
    expect(queryGpuRange).toHaveBeenCalledWith({
      metric: 'gpuPowerW',
      host: 'g042',
      start: 10_000_000 - 1_800_000,
      end: 10_000_000,
      stepMs: 5000,
      signal,
    });
    const q = queryGpuRange.mock.calls[0]![0];
    expect(q.end - q.start).toBe(1_800_000);
    expect(result.current.value).toEqual([
      { gpu: 0, series: { name: 'gpuPowerW', points: [{ t: 10_000_000, v: 1 }] } },
    ]);
    expect(result.current.error).toBeNull();
    expect(result.current.start).toBe(10_000_000 - 1_800_000);
    expect(result.current.end).toBe(10_000_000);
  });

  it('asks again every 5 s while live, and once when paused', async () => {
    const live = fakeSource();
    const wrapper = wrapperOf(live.source);
    const range = renderHook(() => useGpuRange('gpuTemperature', 'g042', 1_800_000, false), {
      wrapper,
    });
    const now = renderHook(() => useGpuNow('g042', 30_000, false), { wrapper });
    await act(async () => {});
    for (let i = 0; i < 2; i++) {
      live.advance(5000);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
    }
    expect(live.queryGpuRange).toHaveBeenCalledTimes(3);
    expect(live.queryGpuRange.mock.calls[2]![0].end).toBe(10_010_000);
    expect(live.queryGpus).toHaveBeenCalledTimes(3);
    expect(live.queryGpus.mock.calls[2]![0]).toEqual({
      host: 'g042',
      start: 10_010_000 - 30_000,
      end: 10_010_000,
      signal,
    });
    range.unmount();
    now.unmount();

    const paused = fakeSource();
    renderHook(() => useGpuRange('gpuTemperature', 'g042', 1_800_000, true), {
      wrapper: wrapperOf(paused.source),
    });
    renderHook(() => useGpuNow('g042', 30_000, true), { wrapper: wrapperOf(paused.source) });
    await act(async () => {});
    paused.advance(60_000);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(paused.queryGpuRange).toHaveBeenCalledTimes(1);
    expect(paused.queryGpus).toHaveBeenCalledTimes(1);
  });

  it('asks the now query again after 5 s on a 7-day range', async () => {
    const WEEK = 7 * 24 * HOUR;
    const live = fakeSource();
    const wrapper = wrapperOf(live.source);
    renderHook(() => useGpuNow('g042', WEEK, false), { wrapper });
    // A chart of the same range keeps its step: a point takes 28 minutes to appear.
    renderHook(() => useGpuRange('gpuTemperature', 'g042', WEEK, false), { wrapper });
    await act(async () => {});
    live.advance(5000);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(live.queryGpus).toHaveBeenCalledTimes(2);
    // The numbers now at the new end; the increases still over the whole week.
    expect(live.queryGpus.mock.calls[1]![0]).toEqual({
      host: 'g042',
      start: 10_005_000 - WEEK,
      end: 10_005_000,
      signal,
    });
    expect(live.queryGpuRange).toHaveBeenCalledTimes(1);
  });

  it('asks at the pace of the source', async () => {
    const { source, queryGpuRange, queryGpus } = fakeSource({}, 15_000);
    const pace = vi.spyOn(source, 'refreshMs');
    const wrapper = wrapperOf(source);
    renderHook(() => useGpuRange('gpuPowerW', 'g042', 1_800_000, false), { wrapper });
    renderHook(() => useGpuNow('g042', 30_000, false), { wrapper });
    await act(async () => {});
    expect(new Set(pace.mock.calls.flat())).toEqual(new Set(['gpuPowerW', 'gpuTemperature']));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(14_999);
    });
    expect(queryGpuRange).toHaveBeenCalledTimes(1);
    expect(queryGpus).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(queryGpuRange).toHaveBeenCalledTimes(2);
    expect(queryGpus).toHaveBeenCalledTimes(2);
  });

  it('asks the now query at the paused end it is given', async () => {
    const { source, queryGpus } = fakeSource();
    const { result } = renderHook(() => useGpuNow('g042', 1_800_000, true, 9_000_000), {
      wrapper: wrapperOf(source),
    });
    await act(async () => {});
    expect(queryGpus).toHaveBeenCalledTimes(1);
    expect(queryGpus).toHaveBeenCalledWith({
      host: 'g042',
      start: 7_200_000,
      end: 9_000_000,
      signal,
    });
    expect(result.current.value).toEqual([GPU0]);
    expect(result.current.end).toBe(9_000_000);
  });

  it('drops an answer of another range', async () => {
    const pending = new Map<number, (answer: GpuSeries[]) => void>();
    const { source } = fakeSource({
      range: (q) => new Promise((resolve) => pending.set(q.end - q.start, resolve)),
    });
    const { result, rerender } = renderHook(
      ({ rangeMs }: { rangeMs: number }) => useGpuRange('gpuUtilization', 'g042', rangeMs, false),
      { wrapper: wrapperOf(source), initialProps: { rangeMs: 1_800_000 } }
    );
    await act(async () => {});
    // The range changes before the first answer comes.
    rerender({ rangeMs: 6 * HOUR });
    await act(async () => {});
    const series = (name: string): GpuSeries[] => [
      { gpu: 0, series: { name, points: [{ t: 1, v: 1 }] } },
    ];
    await act(async () => pending.get(1_800_000)!(series('30 minutes')));
    expect(result.current.value).toBeNull();
    await act(async () => pending.get(6 * HOUR)!(series('6 hours')));
    expect(result.current.value).toEqual(series('6 hours'));
    // The answer on screen is of the old range as soon as the range changes.
    rerender({ rangeMs: 24 * HOUR });
    expect(result.current.value).toBeNull();
    expect(result.current.end).toBeNull();
  });

  it('answers a host with no GPU without asking the Director', async () => {
    const { source } = fakeSource({ now: () => Promise.resolve([]) });
    // As the simulator's Director does for a host with no GPU.
    const measuredSince = vi.fn((_metric: string, host?: string): number => {
      throw new Error(`${host} has no GPU`);
    });
    const director = { measuredSince, runStart: () => 1, subscribe: () => () => {} };
    const { result } = renderHook(() => useGpuNow('c017', 30_000, false), {
      wrapper: wrapperOf(source, director),
    });
    await act(async () => {});
    expect(result.current.value).toEqual([]);
    expect(result.current.error).toBeNull();
    expect(result.current.since).toBeNull();
    expect(measuredSince).not.toHaveBeenCalled();
  });

  it('takes where measured history starts from the Director, with each answer', async () => {
    const { source } = fakeSource();
    const measuredSince = vi.fn((): number => 5000);
    const director = { measuredSince, runStart: () => 1, subscribe: () => () => {} };
    const wrapper = wrapperOf(source, director);
    const range = renderHook(() => useGpuRange('gpuSmClock', 'g042', 1_800_000, true), {
      wrapper,
    });
    await act(async () => {});
    expect(range.result.current.since).toBe(5000);
    expect(measuredSince).toHaveBeenLastCalledWith('gpuSmClock', 'g042');
    // The now table's history is the one of GPU 0's temperature.
    const now = renderHook(() => useGpuNow('g042', 30_000, true), { wrapper });
    await act(async () => {});
    expect(now.result.current.since).toBe(5000);
    expect(measuredSince).toHaveBeenLastCalledWith('gpuTemperature', 'g042');
  });

  it('asks nothing new when it renders again with the same question', async () => {
    const { source, queryGpuRange, queryGpus } = fakeSource();
    const wrapper = wrapperOf(source);
    const range = renderHook(() => useGpuRange('gpuMemoryUsed', 'g042', 1_800_000, false), {
      wrapper,
    });
    const now = renderHook(() => useGpuNow('g042', 30_000, false), { wrapper });
    await act(async () => {});
    // Each render passes the core new closures: they are not a new question.
    range.rerender();
    now.rerender();
    await act(async () => {});
    expect(queryGpuRange).toHaveBeenCalledTimes(1);
    expect(queryGpus).toHaveBeenCalledTimes(1);
  });

  it('asks for the new host as soon as the host changes', async () => {
    const { source, queryGpus } = fakeSource({
      now: (q) => Promise.resolve([{ ...GPU0, busId: q.host }]),
    });
    const { result, rerender } = renderHook(
      ({ host }: { host: string }) => useGpuNow(host, 30_000, false),
      { wrapper: wrapperOf(source), initialProps: { host: 'g042' } }
    );
    await act(async () => {});
    rerender({ host: 'g043' });
    await act(async () => {});
    expect(queryGpus).toHaveBeenCalledTimes(2);
    expect(queryGpus.mock.calls[1]![0].host).toBe('g043');
    expect(result.current.value?.[0]?.busId).toBe('g043');
  });
});
