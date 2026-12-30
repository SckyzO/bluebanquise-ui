import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AlertsHour, Snapshot } from './model';
import { DataSourceProvider, type DataSource } from './source';
import { useAlertsDay } from './useAlertsDay';

const NOW = 10_000_000;
const HOURS: AlertsHour[] = [{ end: NOW, counts: { critical: 1, warning: 0, info: 0 } }];

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function mount(answer: () => Promise<AlertsHour[]>) {
  const queryAlertsDay = vi.fn(answer);
  const source = {
    subscribe: () => () => {},
    getSnapshot: () => ({ now: NOW }) as Snapshot,
    queryAlertsDay,
  } as unknown as DataSource;
  const hook = renderHook(() => useAlertsDay(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <DataSourceProvider source={source}>{children}</DataSourceProvider>
    ),
  });
  return { ...hook, queryAlertsDay };
}
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

it('is asked once a minute', async () => {
  const { result, queryAlertsDay } = mount(() => Promise.resolve(HOURS));
  expect(result.current).toEqual({ hours: null, error: null });
  await pass(0);
  expect(result.current).toEqual({ hours: HOURS, error: null });
  expect(queryAlertsDay).toHaveBeenCalledWith({
    end: NOW,
    signal: expect.any(AbortSignal) as AbortSignal,
  });
  await pass(59_000);
  expect(queryAlertsDay).toHaveBeenCalledTimes(1);
  await pass(1_000);
  expect(queryAlertsDay).toHaveBeenCalledTimes(2);
});

it('has no hours when Prometheus refuses, and asks again', async () => {
  const { result, queryAlertsDay } = mount(() => Promise.reject(new Error('parse error')));
  await pass(0);
  expect(result.current).toEqual({ hours: null, error: 'parse error' });
  await pass(30_000);
  expect(queryAlertsDay).toHaveBeenCalledTimes(2);
});

it('keeps the last hours when Prometheus stops answering, and says why', async () => {
  let up = true;
  const { result } = mount(() => (up ? Promise.resolve(HOURS) : Promise.reject(new Error('down'))));
  await pass(0);
  up = false;
  await pass(60_000);
  expect(result.current).toEqual({ hours: HOURS, error: 'down' });
  up = true;
  await pass(30_000);
  expect(result.current).toEqual({ hours: HOURS, error: null });
});
