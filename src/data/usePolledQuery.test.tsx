import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Snapshot } from './model';
import { DataSourceProvider, type DataSource } from './source';
import { usePolledQuery } from './usePolledQuery';

const NOTHING = { value: null, error: null, start: null, end: null, since: null };
const PACE = 15_000;

let now = 0;
const source = {
  subscribe: () => () => {},
  getSnapshot: () => ({ now }) as Snapshot,
} as unknown as DataSource;
const wrapper = ({ children }: { children: ReactNode }) => (
  <DataSourceProvider source={source}>{children}</DataSourceProvider>
);
const pass = (ms: number) =>
  act(async () => {
    now += ms;
    await vi.advanceTimersByTimeAsync(ms);
  });

type Ask = Parameters<typeof usePolledQuery<number>>[4];
/** One question, `key`, frozen or not: null asks nothing. */
const poll = (ask: Ask, initial: { key: string | null; paused?: boolean }) =>
  renderHook(
    ({ key, paused = false }: { key: string | null; paused?: boolean }) =>
      usePolledQuery(key, 30_000, paused, null, ask, () => null, PACE),
    { wrapper, initialProps: initial }
  );

beforeEach(() => {
  now = 1_000_000;
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('usePolledQuery with no question', () => {
  it('asks nothing, then at once when it has one', async () => {
    const ask = vi.fn<Ask>(({ end }) => Promise.resolve(end));
    const { result, rerender } = poll(ask, { key: null });
    await pass(4 * PACE);
    expect(ask).not.toHaveBeenCalled();
    expect(result.current).toEqual(NOTHING);
    rerender({ key: 'a' });
    expect(ask).toHaveBeenCalledTimes(1);
    await pass(0);
    expect(result.current.value).toBe(now);
  });

  it('gives up the one in flight', async () => {
    const signals: AbortSignal[] = [];
    const ask: Ask = ({ signal }) => {
      signals.push(signal);
      return new Promise(() => {});
    };
    const { rerender } = poll(ask, { key: 'a' });
    expect(signals.map((s) => s.aborted)).toEqual([false]);
    rerender({ key: null });
    expect(signals.map((s) => s.aborted)).toEqual([true]);
  });

  it('forgets the answer it had, and the instant it was frozen at', async () => {
    const ask = vi.fn<Ask>(({ end }) => Promise.resolve(end));
    const { result, rerender } = poll(ask, { key: 'a', paused: true });
    await pass(0);
    const first = now;
    expect(result.current.value).toBe(first);
    rerender({ key: null, paused: true });
    expect(result.current).toEqual(NOTHING);
    await pass(3_600_000);
    rerender({ key: 'a', paused: true });
    // The same question: not the old answer while the new one is out.
    expect(result.current).toEqual(NOTHING);
    await pass(0);
    expect(result.current.value).toBe(first + 3_600_000);
  });
});
