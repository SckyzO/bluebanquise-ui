import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DirectorProvider } from '../app/directorContext';
import type { Director } from '../sim/director';
import type { Series, Snapshot } from './model';
import type { RangeQuery } from './range';
import { DataSourceProvider, type DataSource } from './source';
import { useRangeQuery } from './useRangeQuery';

const HOUR = 3_600_000;
const unused = (): string => {
  throw new Error('No action in this test');
};

// A source whose world clock the test moves by hand, and that records each range query.
function fakeSource(answer: (q: RangeQuery) => Promise<Series>) {
  let now = 10_000_000;
  const queryRange = vi.fn(answer);
  const source: DataSource = {
    subscribe: () => () => {},
    getSnapshot: () => ({ now }) as unknown as Snapshot,
    hostDetail: () => null,
    queryLogs: () => Promise.resolve([]),
    tailLogs: () => () => {},
    queryRange,
    act: {
      ack: unused,
      maintStart: unused,
      maintStop: unused,
      note: unused,
      probe: unused,
      drain: unused,
      resume: unused,
      power: unused,
      silence: unused,
      expireSilence: () => {},
    },
  };
  return {
    source,
    queryRange,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

const ok = (q: RangeQuery) => Promise.resolve({ name: q.metric, points: [{ t: q.end, v: 1 }] });

function render(
  source: DataSource,
  initial: { rangeMs: number; paused: boolean },
  host: string | undefined = undefined,
  director: Pick<Director, 'runStart' | 'subscribe'> | null = null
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
    (p: { rangeMs: number; paused: boolean }) =>
      useRangeQuery(host === undefined ? 'clusterPowerW' : 'cpu', host, p.rangeMs, p.paused),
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
});
