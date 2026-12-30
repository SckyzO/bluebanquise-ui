import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DirectorProvider } from '../../app/directorContext';
import { LoginRefused } from '../../app/session';
import type { LogQuery } from '../../data/logQuery';
import type { LogLine } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import type { Director } from '../../sim/director';
import { MAX_LINES } from './lines';
import { useLogs } from './useLogs';

const line = (n: number): LogLine => ({
  id: `l${n}`,
  ts: 1000 + n,
  host: 'c001',
  unit: 'sshd',
  level: 'info',
  text: `line ${n}`,
});

const query: LogQuery = {
  host: '',
  group: '',
  rack: '',
  unit: '',
  levels: [],
  contains: '',
  windowMs: 900_000,
  limit: 1000,
};

// A DataSource whose queries the test answers and whose tails the test feeds.
function fake() {
  const queries: {
    q: LogQuery;
    signal: AbortSignal;
    resolve: (l: LogLine[]) => void;
    reject: (e: Error) => void;
  }[] = [];
  const tails: {
    q: LogQuery;
    on: Parameters<DataSource['tailLogs']>[1];
    stop: ReturnType<typeof vi.fn>;
  }[] = [];
  const source = {
    queryLogs: vi.fn(
      (q: LogQuery, signal: AbortSignal) =>
        new Promise<LogLine[]>((resolve, reject) => {
          queries.push({ q, signal, resolve, reject });
        })
    ),
    tailLogs: vi.fn((q: LogQuery, on: Parameters<DataSource['tailLogs']>[1]) => {
      const stop = vi.fn();
      tails.push({ q, on, stop });
      return stop;
    }),
  } as unknown as DataSource;
  const wrapper = ({ children }: { children?: ReactNode }) => (
    <DataSourceProvider source={source}>{children}</DataSourceProvider>
  );
  const answer = async (i: number, lines: LogLine[]) => {
    await act(async () => queries[i]?.resolve(lines));
  };
  const fail = async (i: number, e: Error) => {
    await act(async () => queries[i]?.reject(e));
  };
  const push = (i: number, lines: LogLine[], more = false) =>
    act(() => tails[i]?.on.onLines(lines, more));
  return { source, queries, tails, wrapper, answer, fail, push };
}

type Props = { q: LogQuery | null; paused: boolean };
const setup = (f: ReturnType<typeof fake>, props: Props = { q: query, paused: false }) =>
  renderHook(({ q, paused }: Props) => useLogs(q, paused), {
    wrapper: f.wrapper,
    initialProps: props,
  });

describe('useLogs', () => {
  it('runs the query on mount, loading until its answer, and gives the oldest time', async () => {
    const f = fake();
    const { result } = setup(f);
    expect(f.queries).toHaveLength(1);
    expect(result.current).toMatchObject({ lines: [], loading: true, oldest: null, fresh: 0 });
    await f.answer(0, [line(1), line(2)]);
    expect(result.current.lines.map((l) => l.id)).toEqual(['l1', 'l2']);
    expect(result.current).toMatchObject({ loading: false, oldest: line(1).ts, fresh: 0 });
  });

  it('counts the runs: a new query and a resume are new runs, a same-valued query is not', async () => {
    const f = fake();
    const { result, rerender } = setup(f);
    const first = result.current.run;
    rerender({ q: { ...query }, paused: false });
    expect(result.current.run).toBe(first);
    rerender({ q: { ...query, contains: 'x' }, paused: false });
    const second = result.current.run;
    expect(second).not.toBe(first);
    rerender({ q: { ...query, contains: 'x' }, paused: true });
    expect(result.current.run).toBe(second);
    rerender({ q: { ...query, contains: 'x' }, paused: false });
    expect(result.current.run).not.toBe(second);
  });

  it('appends the lines the tail delivers and keeps the oldest time', async () => {
    const f = fake();
    const { result } = setup(f);
    await f.answer(0, [line(1)]);
    f.push(0, [line(2), line(3)]);
    expect(result.current.lines.map((l) => l.id)).toEqual(['l1', 'l2', 'l3']);
    expect(result.current.oldest).toBe(line(1).ts);
  });

  it('keeps the newest MAX_LINES', async () => {
    const f = fake();
    const { result } = setup(f);
    const first = Array.from({ length: MAX_LINES }, (_, i) => line(i));
    await f.answer(0, first);
    f.push(0, [line(MAX_LINES)]);
    expect(result.current.lines).toHaveLength(MAX_LINES);
    expect(result.current.lines[0]?.id).toBe('l1');
    expect(result.current.lines.at(-1)?.id).toBe(`l${MAX_LINES}`);
  });

  it('puts a line that comes late at its time, after those of the same time', async () => {
    const f = fake();
    const { result } = setup(f);
    f.push(0, [line(7)]);
    f.push(0, [line(4)]);
    await f.answer(0, [line(1), line(5)]);
    f.push(0, [{ ...line(5), id: 'same time' }, line(8)]);
    f.push(0, [line(3), line(6)]);
    expect(result.current.lines.map((l) => l.id)).toEqual(
      'l1,l3,l4,l5,same time,l6,l7,l8'.split(',')
    );
  });

  it('keeps the newest MAX_LINES by their time, before the answer too', async () => {
    const f = fake();
    const { result } = setup(f);
    const full = Array.from({ length: MAX_LINES }, (_, i) => line(i + 10));
    f.push(0, full);
    f.push(0, [line(1)]);
    await f.answer(0, []);
    expect(result.current.lines).toEqual(full);
    f.push(0, [line(2)]);
    expect(result.current.lines).toEqual(full);
  });

  it('counts while paused a line that comes late', async () => {
    const f = fake();
    const { result, rerender } = setup(f);
    await f.answer(0, [line(1), line(5)]);
    rerender({ q: query, paused: true });
    f.push(0, [line(3)]);
    expect(result.current.fresh).toBe(1);
  });

  it('starts the tail before the query and keeps a line that arrives before the answer, once', async () => {
    const f = fake();
    const { result } = setup(f);
    expect(f.tails).toHaveLength(1);
    f.push(0, [line(2), line(3)]);
    // The answer holds l2 as well: it is in the view once.
    await f.answer(0, [line(1), line(2)]);
    expect(result.current.lines.map((l) => l.id)).toEqual(['l1', 'l2', 'l3']);
  });

  it('does not repeat a line the tail delivers twice', async () => {
    const f = fake();
    const { result } = setup(f);
    await f.answer(0, [line(1)]);
    f.push(0, [line(2)]);
    f.push(0, [line(2)]);
    expect(result.current.lines.map((l) => l.id)).toEqual(['l1', 'l2']);
  });

  it('does not run again for a new query object with the same values', async () => {
    const f = fake();
    const { rerender } = setup(f);
    rerender({ q: { ...query, levels: [] }, paused: false });
    expect(f.queries).toHaveLength(1);
    expect(f.tails).toHaveLength(1);
  });

  it('runs again when a filter changes, and stops the old tail', async () => {
    const f = fake();
    const { result, rerender } = setup(f);
    await f.answer(0, [line(1)]);
    rerender({ q: { ...query, contains: 'x' }, paused: false });
    expect(f.queries).toHaveLength(2);
    expect(f.tails[0]?.stop).toHaveBeenCalled();
    expect(result.current.loading).toBe(true);
    await f.answer(1, [line(5)]);
    expect(result.current.lines.map((l) => l.id)).toEqual(['l5']);
  });

  it('ignores an answer that comes after the query changed', async () => {
    const f = fake();
    const { result, rerender } = setup(f);
    rerender({ q: { ...query, contains: 'x' }, paused: false });
    await f.answer(1, [line(5)]);
    await f.answer(0, [line(1)]);
    expect(result.current.lines.map((l) => l.id)).toEqual(['l5']);
    expect(result.current.loading).toBe(false);
  });

  it('stops the tail on unmount', () => {
    const f = fake();
    const { unmount } = setup(f);
    unmount();
    expect(f.tails[0]?.stop).toHaveBeenCalledTimes(1);
  });

  it('does not run again when only the order of the levels changes', () => {
    const f = fake();
    const { rerender } = setup(f, { q: { ...query, levels: ['warning', 'error'] }, paused: false });
    rerender({ q: { ...query, levels: ['error', 'warning'] }, paused: false });
    expect(f.queries).toHaveLength(1);
  });

  it('asks nothing with no query, and starts when there is one', () => {
    const f = fake();
    const { result, rerender } = setup(f, { q: null, paused: false });
    expect(f.queries).toHaveLength(0);
    expect(f.tails).toHaveLength(0);
    expect(result.current).toMatchObject({ lines: [], loading: false, error: null });
    rerender({ q: query, paused: false });
    expect(f.queries).toHaveLength(1);
    expect(result.current.loading).toBe(true);
    rerender({ q: null, paused: false });
    expect(f.tails[0]?.stop).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ lines: [], loading: false });
  });

  it('gives the error of a failed query and stops the tail', async () => {
    const f = fake();
    const { result, rerender } = setup(f);
    f.push(0, [line(9)]);
    await f.fail(0, new Error('boom'));
    expect(result.current).toMatchObject({ error: 'boom', loading: false, lines: [], fresh: 0 });
    expect(f.tails[0]?.stop).toHaveBeenCalledTimes(1);
    f.push(0, [line(10)]);
    expect(result.current.lines).toEqual([]);
    // A change of filter asks at once.
    rerender({ q: { ...query, contains: 'x' }, paused: false });
    expect(result.current.error).toBeNull();
    await f.answer(1, [line(1)]);
    expect(result.current.lines.map((l) => l.id)).toEqual(['l1']);
  });

  it('stays correct after far more than MAX_LINES lines', async () => {
    const f = fake();
    const { result } = setup(f);
    await f.answer(0, [line(0)]);
    for (let i = 0; i < 5; i++) {
      f.push(
        0,
        Array.from({ length: 300 }, (_, j) => line(1 + i * 300 + j))
      );
    }
    expect(result.current.lines).toHaveLength(MAX_LINES);
    expect(result.current.lines[0]?.id).toBe('l1101');
    expect(result.current.lines.at(-1)?.id).toBe('l1500');
    f.push(0, [line(1500), line(1501)]);
    expect(result.current.lines.map((l) => l.id).slice(-2)).toEqual(['l1500', 'l1501']);
  });

  it('gives the oldest time of the lines in the view, not of the answer', async () => {
    const f = fake();
    const { result } = setup(f);
    await f.answer(
      0,
      Array.from({ length: MAX_LINES + 100 }, (_, i) => line(i))
    );
    expect(result.current.lines).toHaveLength(MAX_LINES);
    expect(result.current.oldest).toBe(line(100).ts);
    f.push(0, [line(MAX_LINES + 100), line(MAX_LINES + 101)]);
    expect(result.current.oldest).toBe(line(102).ts);
  });

  it('freezes the view while paused and counts the lines that arrive', async () => {
    const f = fake();
    const { result, rerender } = setup(f);
    await f.answer(0, [line(1)]);
    rerender({ q: query, paused: true });
    expect(f.queries).toHaveLength(1);
    f.push(0, [line(2), line(3)]);
    expect(result.current.lines.map((l) => l.id)).toEqual(['l1']);
    expect(result.current.fresh).toBe(2);
  });

  it('does not count while paused a line that the query gave, cut from the view or not', async () => {
    const f = fake();
    const { result, rerender } = setup(f);
    const answer = Array.from({ length: MAX_LINES + 50 }, (_, i) => line(i));
    await f.answer(0, answer);
    rerender({ q: query, paused: true });
    f.push(0, [line(0), line(MAX_LINES)]);
    expect(result.current.fresh).toBe(0);
    f.push(0, [line(MAX_LINES + 49), line(MAX_LINES + 50)]);
    expect(result.current.fresh).toBe(1);
  });

  it('does not put back a line that the query gave and the view cut', async () => {
    const f = fake();
    const { result } = setup(f);
    await f.answer(
      0,
      Array.from({ length: MAX_LINES + 50 }, (_, i) => line(i))
    );
    f.push(0, [line(0), line(MAX_LINES + 50)]);
    expect(result.current.lines.at(-1)?.id).toBe(`l${MAX_LINES + 50}`);
    expect(result.current.lines.map((l) => l.id)).not.toContain('l0');
  });

  it('joins the times when lines may be missing, one told before the answer too', async () => {
    const f = fake();
    const { result } = setup(f);
    act(() => f.tails[0]!.on.onMissing!({ from: 20, to: 30 }));
    await f.answer(0, [line(1)]);
    act(() => f.tails[0]!.on.onMissing!({ from: 10, to: 25 }));
    expect(result.current.missing).toEqual({ from: 10, to: 30 });
    expect(result.current.over).toBe(false);
  });

  it('keeps those times while it asks again, until an answer, with no line too', async () => {
    const f = fake();
    const { result } = setup(f);
    const missing = { from: 10, to: 30 };
    await f.answer(0, [line(1)]);
    act(() => f.tails[0]!.on.onMissing!(missing));
    act(() => result.current.again());
    expect(result.current).toMatchObject({ missing, loading: true });
    expect(f.tails[0]!.stop).toHaveBeenCalled();
    // Loki is down again.
    await f.fail(1, new Error('Loki does not answer.'));
    expect(result.current).toMatchObject({ missing, error: 'Loki does not answer.' });
    act(() => result.current.again());
    await f.answer(2, []);
    expect(result.current).toMatchObject({ missing: null, error: null, lines: [] });
    act(() => f.tails[0]!.on.onMissing!(missing));
    expect(result.current.missing).toBeNull();
    // Its own following may still say that some are.
    act(() => f.tails[2]!.on.onMissing!(missing));
    expect(result.current.missing).toEqual(missing);
  });

  it('drops those times for another query', async () => {
    const f = fake();
    const { result, rerender } = setup(f);
    await f.answer(0, [line(1)]);
    act(() => f.tails[0]!.on.onMissing!({ from: 10, to: 30 }));
    rerender({ q: { ...query, unit: 'sshd' }, paused: false });
    expect(result.current.missing).toBeNull();
  });

  it('is not sure of its count when lines may be missing while paused', async () => {
    const f = fake();
    const { result, rerender } = setup(f);
    await f.answer(0, [line(1)]);
    rerender({ q: query, paused: true });
    act(() => f.tails[0]!.on.onMissing!({ from: 10, to: 25 }));
    expect(result.current.over).toBe(true);
  });

  it('says that lines were left out while paused, until it follows again', async () => {
    const f = fake();
    const { result, rerender } = setup(f);
    await f.answer(0, [line(1)]);
    // Followed, the view keeps the newest lines anyway.
    f.push(0, [line(2)], true);
    expect(result.current.over).toBe(false);
    rerender({ q: query, paused: true });
    f.push(0, [line(3)], true);
    f.push(0, [line(4)]);
    expect(result.current).toMatchObject({ over: true, fresh: 2 });
    rerender({ q: query, paused: false });
    expect(result.current.over).toBe(false);
  });

  it('says that lines were left out while paused by a delivery that has none', async () => {
    const f = fake();
    const { result, rerender } = setup(f);
    await f.answer(0, [line(1)]);
    f.push(0, [], true);
    expect(result.current).toMatchObject({ over: false, fresh: 0, lines: [line(1)] });
    rerender({ q: query, paused: true });
    f.push(0, [], true);
    expect(result.current).toMatchObject({ over: true, fresh: 0, lines: [line(1)] });
  });

  it('keeps the lines while the tail fails, says why, and no more once it goes again', async () => {
    const f = fake();
    const { result } = setup(f);
    await f.answer(0, [line(1)]);
    act(() => f.tails[0]?.on.onError('Loki does not answer.'));
    expect(result.current).toMatchObject({ stale: 'Loki does not answer.', error: null });
    expect(result.current.lines).toHaveLength(1);
    act(() => f.tails[0]?.on.onError(null));
    expect(result.current.stale).toBeNull();
    f.push(0, [line(2)]);
    expect(result.current.lines).toHaveLength(2);
  });

  it('gives up the query before it when a filter changes, and on unmount', () => {
    const f = fake();
    const { rerender, unmount } = setup(f);
    expect(f.queries[0]?.signal.aborted).toBe(false);
    rerender({ q: { ...query, contains: 'x' }, paused: false });
    expect(f.queries[0]?.signal.aborted).toBe(true);
    expect(f.queries[1]?.signal.aborted).toBe(false);
    unmount();
    expect(f.queries[1]?.signal.aborted).toBe(true);
  });

  describe('after a failure', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    });
    const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

    it('asks again every 30 s, keeps the error until the answer, then follows', async () => {
      const f = fake();
      const { result } = setup(f);
      await f.fail(0, new Error('boom'));
      await wait(29_999);
      expect(f.queries).toHaveLength(1);
      await wait(1);
      expect(f.queries).toHaveLength(2);
      expect(f.tails).toHaveLength(2);
      expect(result.current).toMatchObject({ error: 'boom', loading: false });
      await f.fail(1, new Error('still'));
      expect(result.current.error).toBe('still');
      expect(f.tails[1]?.stop).toHaveBeenCalledTimes(1);
      await wait(30_000);
      await f.answer(2, [line(1)]);
      expect(result.current).toMatchObject({ error: null, loading: false });
      f.push(2, [line(2)]);
      expect(result.current.lines.map((l) => l.id)).toEqual(['l1', 'l2']);
      await wait(120_000);
      expect(f.queries).toHaveLength(3);
    });

    it('asks nothing more once the page is gone', async () => {
      const f = fake();
      const { unmount } = setup(f);
      await f.fail(0, new Error('boom'));
      unmount();
      await wait(60_000);
      expect(f.queries).toHaveLength(1);
    });

    it('waits for a hidden tab to show again', async () => {
      const f = fake();
      setup(f);
      await f.fail(0, new Error('boom'));
      const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      await wait(120_000);
      expect(f.queries).toHaveLength(1);
      state.mockReturnValue('visible');
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
      expect(f.queries).toHaveLength(2);
      await f.answer(1, [line(1)]);
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
      await wait(60_000);
      expect(f.queries).toHaveLength(2);
    });

    it('says nothing of a refused login, which the banner tells: it is still loading', async () => {
      const f = fake();
      const { result } = setup(f);
      await f.fail(0, new LoginRefused('refused'));
      expect(result.current).toMatchObject({ error: null, loading: true });
    });
  });

  it('runs the query again on resume, with no new lines counted', async () => {
    const f = fake();
    const { result, rerender } = setup(f);
    await f.answer(0, [line(1)]);
    rerender({ q: query, paused: true });
    f.push(0, [line(2)]);
    rerender({ q: query, paused: false });
    expect(f.queries).toHaveLength(2);
    expect(result.current.fresh).toBe(0);
    await f.answer(1, [line(1), line(2), line(3)]);
    expect(result.current.lines.map((l) => l.id)).toEqual(['l1', 'l2', 'l3']);
    f.push(1, [line(4)]);
    expect(result.current.lines.at(-1)?.id).toBe('l4');
    expect(result.current.fresh).toBe(0);
  });

  it('runs the query again on a filter change while paused, stays paused and resets fresh', async () => {
    const f = fake();
    const { result, rerender } = setup(f);
    await f.answer(0, [line(1)]);
    rerender({ q: query, paused: true });
    f.push(0, [line(2)]);
    expect(result.current.fresh).toBe(1);
    rerender({ q: { ...query, windowMs: 300_000 }, paused: true });
    expect(f.queries).toHaveLength(2);
    expect(result.current.fresh).toBe(0);
    await f.answer(1, [line(1), line(2)]);
    expect(result.current.lines.map((l) => l.id)).toEqual(['l1', 'l2']);
    // Still paused: a new line is counted, not drawn.
    f.push(1, [line(3)]);
    expect(result.current.lines.map((l) => l.id)).toEqual(['l1', 'l2']);
    expect(result.current.fresh).toBe(1);
  });

  it('runs the query again on a new run of the demo, whose lines replace those of the older one', async () => {
    const f = fake();
    const listeners = new Set<() => void>();
    let start = 1;
    const director = {
      runStart: () => start,
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    } as unknown as Director;
    const { result } = renderHook(() => useLogs(query, false), {
      wrapper: ({ children }: { children?: ReactNode }) => (
        <DirectorProvider director={director}>{f.wrapper({ children })}</DirectorProvider>
      ),
    });
    await f.answer(0, [line(1), line(2)]);
    act(() => {
      start = 2;
      listeners.forEach((l) => l());
    });
    expect(f.tails[0]?.stop).toHaveBeenCalled();
    expect(result.current).toMatchObject({ lines: [], loading: true });
    await f.answer(1, [line(3)]);
    expect(result.current.lines.map((l) => l.id)).toEqual(['l3']);
  });
});
