import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DirectorProvider } from '../app/directorContext';
import type { Director } from '../sim/director';
import { CAN_ALL } from './fixtures/can';
import type { Series, Snapshot } from './model';
import { NO_PART } from './normalize/parts';
import type { RangeQuery } from './range';
import { DataSourceProvider, type Abandonable, type DataSource } from './source';
import { useRangeQuery } from './useRangeQuery';

const HOUR = 3_600_000;
const unused = (): never => {
  throw new Error('No action in this test');
};

// A source whose world clock the test moves by hand, and that records each range query. It has new
// data every `refreshMs`, and says that its snapshot changed when the test calls `publish`.
function fakeSource(answer: (q: RangeQuery & Abandonable) => Promise<Series>, refreshMs = 5000) {
  let now = 10_000_000;
  const queryRange = vi.fn(answer);
  const listeners = new Set<() => void>();
  const source: DataSource = {
    can: CAN_ALL,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => ({ now }) as unknown as Snapshot,
    hostDetail: () => null,
    watchHosts: () => () => {},
    tailConsole: () => () => {},
    queryLogs: () => Promise.resolve([]),
    countLogs: () => Promise.resolve({ error: 0, warning: 0, info: 0 }),
    tailLogs: () => () => {},
    queryLogUnits: () => Promise.resolve([]),
    refreshMs: () => refreshMs,
    queryRange,
    queryGpuRange: () => Promise.resolve([]),
    queryGpus: () => Promise.resolve([]),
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
    queryRange,
    advance: (ms: number) => {
      now += ms;
    },
    publish: () =>
      act(async () => {
        for (const listener of [...listeners]) listener();
      }),
  };
}

const ok = (q: RangeQuery) => Promise.resolve({ name: q.metric, points: [{ t: q.end, v: 1 }] });

/** `host` is another host than the one `render` was given. */
type Props = { rangeMs: number; paused: boolean; pausedEnd?: number | null; host?: string };

function render(
  source: DataSource,
  initial: Props,
  host: string | undefined = undefined,
  director: Pick<Director, 'runStart' | 'subscribe' | 'measuredSince'> | null = null
) {
  const wrapper = ({ children }: { children?: ReactNode }) => (
    <DataSourceProvider source={source}>
      {director === null ? (
        children
      ) : (
        <DirectorProvider director={director as Director}>{children}</DirectorProvider>
      )}
    </DataSourceProvider>
  );
  return renderHook(
    (p: Props) =>
      useRangeQuery(
        host === undefined ? 'clusterPowerW' : 'cpu',
        p.host ?? host,
        p.rangeMs,
        p.paused,
        p.pausedEnd
      ),
    { wrapper, initialProps: initial }
  );
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useRangeQuery', () => {
  it('asks with the step of the range', async () => {
    const { source, queryRange } = fakeSource(ok);
    const { result } = render(source, { rangeMs: 6 * HOUR, paused: false });
    await act(async () => {});
    expect(queryRange).toHaveBeenCalledTimes(1);
    expect(queryRange).toHaveBeenCalledWith({
      metric: 'clusterPowerW',
      host: undefined,
      start: 10_000_000 - 6 * HOUR,
      end: 10_000_000,
      stepMs: 60_000,
      signal: expect.any(AbortSignal) as AbortSignal,
    });
    expect(result.current.series?.points).toEqual([{ t: 10_000_000, v: 1 }]);
    expect(result.current.error).toBeNull();
  });

  it('asks again every max(5 s, step) while live', async () => {
    const { source, queryRange, advance } = fakeSource(ok);
    // 30 minutes: step 5 s.
    const short = render(source, { rangeMs: 30 * 60_000, paused: false });
    await act(async () => {});
    for (let i = 0; i < 2; i++) {
      advance(5000);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
    }
    expect(queryRange).toHaveBeenCalledTimes(3);
    expect(queryRange.mock.calls[2][0].end).toBe(10_010_000);
    short.unmount();
    queryRange.mockClear();
    // 24 hours: step 240 s.
    render(source, { rangeMs: 24 * HOUR, paused: false });
    await act(async () => {});
    await act(async () => {
      await vi.advanceTimersByTimeAsync(239_000);
    });
    expect(queryRange).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(queryRange).toHaveBeenCalledTimes(2);
  });

  it('asks at the pace of the source when it is slower than the step', async () => {
    const { source, queryRange } = fakeSource(ok, 15_000);
    const pace = vi.spyOn(source, 'refreshMs');
    render(source, { rangeMs: 30 * 60_000, paused: false }, 'c017');
    await act(async () => {});
    expect(pace).toHaveBeenCalledWith('cpu');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(14_999);
    });
    expect(queryRange).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(queryRange).toHaveBeenCalledTimes(2);
    // The points stay 5 s apart: only the questions are fewer.
    expect(queryRange.mock.calls[1]![0].stepMs).toBe(5000);
  });

  it('stops asking while paused, and keeps the end it had', async () => {
    const { source, queryRange, advance } = fakeSource(ok);
    const { rerender } = render(source, { rangeMs: 30 * 60_000, paused: false });
    await act(async () => {});
    rerender({ rangeMs: 30 * 60_000, paused: true });
    await act(async () => {});
    queryRange.mockClear();
    advance(60_000);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(queryRange).not.toHaveBeenCalled();
    // A range picked while paused is drawn up to the same end.
    rerender({ rangeMs: 6 * HOUR, paused: true });
    await act(async () => {});
    expect(queryRange).toHaveBeenCalledTimes(1);
    expect(queryRange.mock.calls[0][0].end).toBe(10_000_000);
  });

  it('freezes at the end of the answer on screen, not at the time of the click', async () => {
    const { source, queryRange, advance } = fakeSource(ok);
    const { rerender, result } = render(source, { rangeMs: 6 * HOUR, paused: false });
    await act(async () => {});
    // The clock moves on, but the next live question is minutes away: the chart still ends at
    // 10_000_000.
    advance(60_000);
    queryRange.mockClear();
    rerender({ rangeMs: 6 * HOUR, paused: true });
    await act(async () => {});
    expect(queryRange.mock.calls[0][0].end).toBe(10_000_000);
    expect(result.current.end).toBe(10_000_000);
  });

  it('asks again when the Director starts a new run', async () => {
    const { source, queryRange } = fakeSource(ok);
    let run = 1;
    const listeners = new Set<() => void>();
    const director = {
      measuredSince: () => 0,
      runStart: () => run,
      subscribe: (l: () => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    };
    render(source, { rangeMs: HOUR, paused: false }, undefined, director);
    await act(async () => {});
    expect(queryRange).toHaveBeenCalledTimes(1);
    run = 2;
    await act(async () => listeners.forEach((l) => l()));
    expect(queryRange).toHaveBeenCalledTimes(2);
  });

  it('reports a failed query and no series', async () => {
    const { source } = fakeSource(() => Promise.reject(new Error('unknown host zz9')));
    const { result } = render(source, { rangeMs: HOUR, paused: false }, 'zz9');
    await act(async () => {});
    expect(result.current.error).toBe('unknown host zz9');
    expect(result.current.series).toBeNull();
  });

  it('does not show the answer to an older range once the range has changed', async () => {
    let resolveOld!: (s: Series) => void;
    const { source } = fakeSource((q) =>
      q.end - q.start === HOUR
        ? new Promise<Series>((r) => (resolveOld = r))
        : Promise.resolve({ name: 'new', points: [{ t: q.end, v: 2 }] })
    );
    const { rerender, result } = render(source, { rangeMs: HOUR, paused: false });
    await act(async () => {});
    rerender({ rangeMs: 6 * HOUR, paused: false });
    await act(async () => {});
    expect(result.current.series?.name).toBe('new');
    // The first answer arrives late: it is not this chart's data.
    await act(async () => resolveOld({ name: 'old', points: [{ t: 1, v: 1 }] }));
    expect(result.current.series?.name).toBe('new');
  });

  it('while paused, ends where it is told to rather than at its own last answer', async () => {
    const { source, queryRange } = fakeSource(ok);
    const { rerender } = render(source, { rangeMs: 30_000, paused: false });
    await act(async () => {});
    queryRange.mockClear();
    // The chart behind it froze 20 minutes earlier: so does this query.
    rerender({ rangeMs: 30_000, paused: true, pausedEnd: 8_800_000 });
    await act(async () => {});
    expect(queryRange.mock.calls.at(-1)![0].end).toBe(8_800_000);
    // Live again, the end is the clock's, whatever it was told.
    queryRange.mockClear();
    rerender({ rangeMs: 30_000, paused: false, pausedEnd: 8_800_000 });
    await act(async () => {});
    expect(queryRange.mock.calls.at(-1)![0].end).toBe(10_000_000);
  });

  it('a Director reset lifts the frozen end: the new world is asked at its own time', async () => {
    const { source, queryRange, advance } = fakeSource(ok);
    let run = 1;
    const listeners = new Set<() => void>();
    const director = {
      measuredSince: () => 0,
      runStart: () => run,
      subscribe: (l: () => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    };
    const { rerender } = render(source, { rangeMs: HOUR, paused: false }, undefined, director);
    await act(async () => {});
    rerender({ rangeMs: HOUR, paused: true });
    await act(async () => {});
    expect(queryRange.mock.calls.at(-1)![0].end).toBe(10_000_000);
    // The reset makes a new world, at a later time.
    advance(3_600_000);
    run = 2;
    await act(async () => listeners.forEach((l) => l()));
    expect(queryRange.mock.calls.at(-1)![0].end).toBe(13_600_000);
  });

  it('takes where measured history starts with each answer, so a paused chart keeps its own', async () => {
    const { source } = fakeSource(ok);
    let since = 5000;
    const director = {
      measuredSince: () => since,
      runStart: () => 1,
      subscribe: () => () => {},
    };
    const { result, rerender } = render(
      source,
      { rangeMs: HOUR, paused: true },
      undefined,
      director
    );
    await act(async () => {});
    expect(result.current.since).toBe(5000);
    // The ring moves on; the frozen chart does not.
    since = 9000;
    rerender({ rangeMs: HOUR, paused: true });
    await act(async () => {});
    expect(result.current.since).toBe(5000);
  });
});

describe('useRangeQuery with no metric', () => {
  it('asks once it has one, and gives it up when it has none again', async () => {
    const { source, queryRange } = fakeSource(() => new Promise(() => {}));
    const { result, rerender } = renderHook(
      ({ metric }: { metric: 'clusterPowerW' | null }) =>
        useRangeQuery(metric, undefined, 30_000, false),
      {
        initialProps: { metric: null } as { metric: 'clusterPowerW' | null },
        wrapper: ({ children }: { children?: ReactNode }) => (
          <DataSourceProvider source={source}>{children}</DataSourceProvider>
        ),
      }
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(queryRange).not.toHaveBeenCalled();
    expect(result.current).toEqual({
      series: null,
      error: null,
      start: null,
      end: null,
      since: null,
    });
    rerender({ metric: 'clusterPowerW' });
    expect(queryRange).toHaveBeenCalledTimes(1);
    rerender({ metric: null });
    expect(queryRange.mock.calls[0]![0].signal!.aborted).toBe(true);
  });
});

describe('useRangeQuery, after a failure', () => {
  const HALF_HOUR = 30 * 60_000;
  const WEEK = 7 * 24 * HOUR;
  const pass = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  /** A source with new data every minute, whose first question fails at once. */
  function failsOnce(refreshMs = 60_000) {
    let failed = false;
    return fakeSource((q) => {
      if (failed) return ok(q);
      failed = true;
      return Promise.reject(new Error('Prometheus does not answer.'));
    }, refreshMs);
  }

  it('asks again after 30 s when the data comes every minute, then at the usual pace', async () => {
    const { source, queryRange } = failsOnce();
    const { result } = render(source, { rangeMs: HALF_HOUR, paused: false });
    await pass(29_999);
    expect(queryRange).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(queryRange).toHaveBeenCalledTimes(2);
    expect(result.current).toMatchObject({ error: null });
    await pass(29_999);
    expect(queryRange).toHaveBeenCalledTimes(2);
    await pass(1);
    expect(queryRange).toHaveBeenCalledTimes(3);
    // Nothing is left of the failure.
    await pass(59_999);
    expect(queryRange).toHaveBeenCalledTimes(3);
  });

  it('asks a long range again soon after Prometheus is back', async () => {
    let down = true;
    const { source, queryRange } = fakeSource((q) =>
      down ? Promise.reject(new Error('Prometheus does not answer.')) : ok(q)
    );
    const { result } = render(source, { rangeMs: WEEK, paused: false });
    await pass(60_000);
    expect(result.current.error).toBe('Prometheus does not answer.');
    down = false;
    await pass(30_000);
    expect(result.current).toMatchObject({ error: null, series: { name: 'clusterPowerW' } });
    // Then at its usual pace, its step.
    queryRange.mockClear();
    await pass(26.5 * 60_000 - 1);
    expect(queryRange).not.toHaveBeenCalled();
    await pass(1);
    expect(queryRange).toHaveBeenCalledTimes(1);
  });

  it('waits twice as long after each failure, up to the usual pace: a long range is heavy', async () => {
    const asked: number[] = [];
    const from = Date.now();
    const { source } = fakeSource(() => {
      asked.push((Date.now() - from) / 1000);
      return Promise.reject(new Error('Prometheus does not answer.'));
    });
    render(source, { rangeMs: WEEK, paused: false });
    await pass(3 * HOUR);
    // 28 minutes are 1680 s.
    expect(asked).toEqual([0, 30, 90, 210, 450, 930, 1680, 3360, 5040, 6720, 8400, 10_080]);
  });

  it('keeps its usual pace through a long outage: the wait never passes what a timer holds', async () => {
    const { source, queryRange } = fakeSource(
      () => Promise.reject(new Error('Prometheus does not answer.')),
      15_000
    );
    render(source, { rangeMs: HALF_HOUR, paused: false });
    await pass(20 * 60_000);
    expect(queryRange).toHaveBeenCalledTimes(81);
  });

  it('starts from 30 s again once a question was answered', async () => {
    const asked: number[] = [];
    const from = Date.now();
    const { source } = fakeSource((q) => {
      asked.push((Date.now() - from) / 1000);
      return asked.length === 3 ? ok(q) : Promise.reject(new Error('down'));
    });
    render(source, { rangeMs: WEEK, paused: false });
    await pass(1_710_000);
    expect(asked).toEqual([0, 30, 90, 1680, 1710]);
  });

  it('counts from the end of the failure, and asks once when the next question comes first', async () => {
    let first = true;
    const { source, queryRange } = fakeSource((q) => {
      if (!first) return ok(q);
      first = false;
      return new Promise((_, reject) => setTimeout(() => reject(new Error('timed out')), 35_000));
    }, 60_000);
    render(source, { rangeMs: HALF_HOUR, paused: false });
    await pass(59_999);
    expect(queryRange).toHaveBeenCalledTimes(1);
    // The question of the minute, 5 s before 30 s have passed since the failure.
    await pass(1);
    expect(queryRange).toHaveBeenCalledTimes(2);
    await pass(59_999);
    expect(queryRange).toHaveBeenCalledTimes(2);
  });

  it('never has two questions out', async () => {
    let first = true;
    const { source, queryRange } = fakeSource(() => {
      if (!first) return new Promise(() => {});
      first = false;
      return Promise.reject(new Error('down'));
    }, 60_000);
    render(source, { rangeMs: HALF_HOUR, paused: false });
    await pass(10 * 60_000);
    expect(queryRange).toHaveBeenCalledTimes(2);
  });

  it('asks nothing more once paused', async () => {
    const { source, queryRange } = fakeSource(
      () => Promise.reject(new Error('Prometheus does not answer.')),
      60_000
    );
    render(source, { rangeMs: HALF_HOUR, paused: true });
    await pass(10 * 60_000);
    expect(queryRange).toHaveBeenCalledTimes(1);
  });
});

/** A Director whose run and whose start of measured history the test moves. */
function fakeDirector() {
  const at = { run: 1, since: 5000 };
  const listeners = new Set<() => void>();
  return {
    at,
    director: {
      measuredSince: () => at.since,
      runStart: () => at.run,
      subscribe: (l: () => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    },
    newRun: () =>
      act(async () => {
        at.run += 1;
        for (const l of listeners) l();
      }),
  };
}

describe('useRangeQuery, when a refresh fails', () => {
  const down = () => Promise.reject(new Error('Prometheus does not answer.'));
  const LIVE = { rangeMs: 30 * 60_000, paused: false };

  /** One answer at 10 000 000, then a failed refresh 5 s later. */
  async function failedRefresh(initial: Props = LIVE, host = 'c017') {
    let answer: (q: RangeQuery) => Promise<Series> = ok;
    const site = fakeSource((q) => answer(q));
    const demo = fakeDirector();
    const view = render(site.source, initial, host, demo.director);
    await act(async () => {});
    const tick = async () => {
      site.advance(5000);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
    };
    answer = down;
    demo.at.since = 9000;
    const { series } = view.result.current;
    await tick();
    return {
      ...site,
      ...view,
      demo,
      series,
      tick,
      answers: (next: typeof answer) => (answer = next),
    };
  }

  it('keeps the series and its window beside the error, until an answer comes', async () => {
    const { result, series, tick, answers } = await failedRefresh();
    const kept = { start: 10_000_000 - 30 * 60_000, end: 10_000_000, since: 5000 };
    expect(result.current).toEqual({ ...kept, series, error: 'Prometheus does not answer.' });
    // The same object: a chart has nothing to draw again.
    expect(result.current.series).toBe(series);
    await tick();
    expect(result.current).toEqual({ ...kept, series, error: 'Prometheus does not answer.' });
    answers(ok);
    await tick();
    expect(result.current).toMatchObject({ error: null, end: 10_015_000, since: 9000 });
    expect(result.current.series!.points).toEqual([{ t: 10_015_000, v: 1 }]);
  });

  it.each<[string, Props]>([
    ['host', { ...LIVE, host: 'c018' }],
    ['range', { ...LIVE, rangeMs: HOUR }],
  ])('keeps nothing for another %s', async (_, props) => {
    const { result, rerender } = await failedRefresh();
    rerender(props);
    expect(result.current).toMatchObject({ series: null, error: null, end: null });
    await act(async () => {});
    expect(result.current).toMatchObject({ series: null, error: 'Prometheus does not answer.' });
  });

  it('keeps nothing of the run before', async () => {
    const { result, demo } = await failedRefresh();
    await demo.newRun();
    expect(result.current).toMatchObject({ series: null, error: 'Prometheus does not answer.' });
  });

  it('freezes on the series on screen, whether the question of the pause is answered or not', async () => {
    const { result, rerender, queryRange, series, answers } = await failedRefresh();
    queryRange.mockClear();
    rerender({ ...LIVE, paused: true });
    await act(async () => {});
    expect(queryRange.mock.calls.map(([q]) => q.end)).toEqual([10_000_000]);
    expect(result.current).toMatchObject({ end: 10_000_000, error: 'Prometheus does not answer.' });
    expect(result.current.series).toBe(series);
    rerender(LIVE);
    answers(ok);
    rerender({ ...LIVE, paused: true });
    await act(async () => {});
    expect(result.current).toMatchObject({ end: 10_000_000, error: null });
  });
});

describe('useRangeQuery, when an answer is slow', () => {
  /** A source that answers a question when the test says so. */
  function slowSource() {
    const waiting: { q: RangeQuery; answer: () => void }[] = [];
    const site = fakeSource(
      (q) => new Promise((resolve) => waiting.push({ q, answer: () => void ok(q).then(resolve) }))
    );
    return { ...site, waiting };
  }
  const pass = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });

  it('asks nothing more while a question waits, then goes on at the next tick', async () => {
    const { source, queryRange, waiting } = slowSource();
    render(source, { rangeMs: 30 * 60_000, paused: false });
    await pass(20_000);
    expect(queryRange).toHaveBeenCalledTimes(1);
    waiting[0]!.answer();
    await pass(5000);
    expect(queryRange).toHaveBeenCalledTimes(2);
  });

  it('goes on after a failure too', async () => {
    const { source, queryRange } = fakeSource(() => Promise.reject(new Error('down')));
    render(source, { rangeMs: 30 * 60_000, paused: false });
    await pass(10_000);
    expect(queryRange).toHaveBeenCalledTimes(3);
  });

  it('asks a new question at once, without waiting for the old one', async () => {
    const { source, queryRange, waiting } = slowSource();
    const { rerender, result } = render(source, { rangeMs: 30 * 60_000, paused: false }, 'c017');
    await pass(0);
    rerender({ rangeMs: 30 * 60_000, paused: false, host: 'c018' });
    await pass(0);
    expect(queryRange.mock.calls.map(([q]) => q.host)).toEqual(['c017', 'c018']);
    // The old one's answer is nothing to the new one, which still waits.
    waiting[0]!.answer();
    await pass(5000);
    expect(queryRange).toHaveBeenCalledTimes(2);
    expect(result.current.series).toBeNull();
    waiting[1]!.answer();
    await pass(0);
    expect(result.current.series).not.toBeNull();
  });

  it('gives up the question that nobody waits for any more', async () => {
    const { source, queryRange, waiting } = slowSource();
    const live = { rangeMs: 30 * 60_000, paused: false };
    const { rerender, unmount } = render(source, live, 'c017');
    const given = () => queryRange.mock.calls.map(([q]) => q.signal!.aborted);
    await pass(0);
    expect(given()).toEqual([false]);
    rerender({ ...live, host: 'c018' });
    await pass(0);
    expect(given()).toEqual([true, false]);
    waiting[1]!.answer();
    await pass(5000);
    unmount();
    // The second had its answer; the third was still asked.
    expect(given()).toEqual([true, false, true]);
  });

  it('says nothing of a question it gave up', async () => {
    const { source } = fakeSource(
      ({ signal }) =>
        new Promise((_, reject) => {
          signal!.addEventListener('abort', () => reject(signal!.reason as Error));
        })
    );
    const live = { rangeMs: 30 * 60_000, paused: false };
    const { rerender, result } = render(source, live, 'c017');
    await pass(0);
    rerender({ ...live, host: 'c018' });
    await pass(0);
    expect(result.current).toMatchObject({ series: null, error: null });
  });
});

/** `ms` later without a timer that ran, for the browser and for the world. */
const sleep = (ms: number, advance: (ms: number) => void) => {
  vi.setSystemTime(Date.now() + ms);
  advance(ms);
};

describe('useRangeQuery, when the machine slept with the tab shown', () => {
  const WEEK = 7 * 24 * HOUR;
  const pass = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });

  it('asks at once, up to the new time, then at its usual pace', async () => {
    const { source, queryRange, advance, publish } = fakeSource(ok);
    const { result } = render(source, { rangeMs: WEEK, paused: false });
    await pass(20 * 60_000);
    await publish();
    queryRange.mockClear();
    sleep(2 * HOUR, advance);
    await publish();
    expect(queryRange.mock.calls.map(([q]) => q.end)).toEqual([10_000_000 + 2 * HOUR]);
    expect(result.current.end).toBe(10_000_000 + 2 * HOUR);
    await publish();
    await pass(28 * 60_000 - 1);
    expect(queryRange).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(queryRange).toHaveBeenCalledTimes(2);
  });

  it('asks at once too when the clock was set back', async () => {
    const { source, queryRange, advance, publish } = fakeSource(ok);
    render(source, { rangeMs: WEEK, paused: false });
    await pass(1_000);
    sleep(-HOUR, advance);
    await publish();
    expect(queryRange.mock.calls.map(([q]) => q.end)).toEqual([10_000_000, 10_000_000 - HOUR]);
  });

  it('gives up the question that the sleep cut', async () => {
    const { source, queryRange, advance, publish } = fakeSource(() => new Promise(() => {}));
    render(source, { rangeMs: WEEK, paused: false });
    await pass(1_000);
    sleep(2 * HOUR, advance);
    await publish();
    expect(queryRange).toHaveBeenCalledTimes(2);
    expect(queryRange.mock.calls[0]![0].signal!.aborted).toBe(true);
  });

  it('asks nothing more for the snapshots of a page that runs', async () => {
    const { source, queryRange, advance, publish } = fakeSource(ok);
    render(source, { rangeMs: WEEK, paused: false });
    for (let n = 0; n < 20; n++) {
      advance(30_000);
      await pass(30_000);
      await publish();
    }
    expect(queryRange).toHaveBeenCalledTimes(1);
  });

  it('keeps a paused chart as it is', async () => {
    const { source, queryRange, advance, publish } = fakeSource(ok);
    render(source, { rangeMs: WEEK, paused: true });
    await pass(0);
    sleep(2 * HOUR, advance);
    await publish();
    expect(queryRange).toHaveBeenCalledTimes(1);
  });
});

describe('useRangeQuery in a hidden tab', () => {
  let state: DocumentVisibilityState;
  const show = (next: DocumentVisibilityState) =>
    act(async () => {
      state = next;
      document.dispatchEvent(new Event('visibilitychange'));
    });
  const pass = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  const LIVE = { rangeMs: 30 * 60_000, paused: false };

  beforeEach(() => {
    state = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state);
  });
  afterEach(() => vi.restoreAllMocks());

  it('asks nothing, then once at once when it shows, up to that time', async () => {
    const { source, queryRange, advance } = fakeSource(ok);
    const { result } = render(source, LIVE);
    await pass(0);
    await show('hidden');
    queryRange.mockClear();
    advance(600_000);
    await pass(600_000);
    expect(queryRange).not.toHaveBeenCalled();
    // The last answer stays.
    expect(result.current).toMatchObject({ end: 10_000_000, error: null });
    await show('visible');
    expect(queryRange.mock.calls.map(([q]) => q.end)).toEqual([10_600_000]);
    expect(result.current.end).toBe(10_600_000);
    await pass(4_999);
    expect(queryRange).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(queryRange).toHaveBeenCalledTimes(2);
  });

  it('forgets the question due after a failure, and asks once when it shows', async () => {
    let first = true;
    const { source, queryRange } = fakeSource((q) => {
      if (!first) return ok(q);
      first = false;
      return Promise.reject(new Error('down'));
    }, 60_000);
    render(source, LIVE);
    await pass(10_000);
    await show('hidden');
    await pass(60_000);
    expect(queryRange).toHaveBeenCalledTimes(1);
    await show('visible');
    expect(queryRange).toHaveBeenCalledTimes(2);
    await pass(59_999);
    expect(queryRange).toHaveBeenCalledTimes(2);
  });

  it('gives up the question in flight, and asks it again when it shows', async () => {
    const { source, queryRange } = fakeSource(() => new Promise(() => {}));
    const { result } = render(source, LIVE);
    await pass(0);
    await show('hidden');
    expect(queryRange.mock.calls[0]![0].signal!.aborted).toBe(true);
    await show('visible');
    expect(queryRange).toHaveBeenCalledTimes(2);
    expect(result.current.error).toBeNull();
  });

  it('asks once when it shows after a sleep, when the source hears of it first', async () => {
    const { source, queryRange, advance, publish } = fakeSource(ok);
    render(source, LIVE);
    await pass(0);
    await show('hidden');
    queryRange.mockClear();
    sleep(HOUR, advance);
    await publish();
    expect(queryRange).not.toHaveBeenCalled();
    sleep(HOUR, advance);
    state = 'visible';
    await publish();
    await show('visible');
    await publish();
    expect(queryRange.mock.calls.map(([q]) => q.end)).toEqual([10_000_000 + 2 * HOUR]);
  });

  it('asks up to the new time when it hears of it before the source', async () => {
    let answers = 0;
    const { source, queryRange, advance, publish } = fakeSource((q) =>
      // The one of the old time stays out: the chart must not wait for it.
      ++answers === 2 ? new Promise(() => {}) : ok(q)
    );
    const { result } = render(source, LIVE);
    await pass(0);
    await show('hidden');
    vi.setSystemTime(Date.now() + 2 * HOUR);
    await show('visible');
    // The source publishes after the chart has asked.
    advance(2 * HOUR);
    await publish();
    expect(queryRange).toHaveBeenCalledTimes(3);
    expect(queryRange.mock.calls[1]![0].signal!.aborted).toBe(true);
    expect(result.current.end).toBe(10_000_000 + 2 * HOUR);
  });

  it('that opens hidden asks when it shows, and nothing once it is left', async () => {
    const { source, queryRange } = fakeSource(ok);
    state = 'hidden';
    const { unmount } = render(source, LIVE);
    await pass(60_000);
    expect(queryRange).not.toHaveBeenCalled();
    await show('visible');
    expect(queryRange).toHaveBeenCalledTimes(1);
    unmount();
    await show('hidden');
    await show('visible');
    await pass(60_000);
    expect(queryRange).toHaveBeenCalledTimes(1);
  });

  it('keeps a paused chart as it is', async () => {
    const { source, queryRange } = fakeSource(ok);
    render(source, { ...LIVE, paused: true });
    await pass(0);
    await show('hidden');
    await show('visible');
    await pass(60_000);
    expect(queryRange).toHaveBeenCalledTimes(1);
  });
});
