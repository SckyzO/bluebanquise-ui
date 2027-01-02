import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { useLogUnits } from './useLogUnits';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('useLogUnits', () => {
  it('asks again 30 s after each failure, until the source answers', async () => {
    const queryLogUnits = vi
      .fn<DataSource['queryLogUnits']>()
      .mockResolvedValue(['kernel', 'sshd'])
      .mockRejectedValueOnce(new Error('Loki does not answer.'))
      .mockRejectedValueOnce(new Error('Loki does not answer.'));
    const source = {
      queryLogUnits,
      subscribe: () => () => {},
      getSnapshot: () => ({ now: Date.now() }) as Snapshot,
    } as unknown as DataSource;
    const wrapper = ({ children }: { children?: ReactNode }) => (
      <DataSourceProvider source={source}>{children}</DataSourceProvider>
    );
    const { result } = renderHook(() => useLogUnits(''), { wrapper });
    await wait(29_000);
    expect(queryLogUnits).toHaveBeenCalledTimes(1);
    expect(result.current).toEqual([]);
    await wait(1000);
    expect(queryLogUnits).toHaveBeenCalledTimes(2);
    expect(result.current).toEqual([]);
    await wait(30_000);
    expect(queryLogUnits).toHaveBeenCalledTimes(3);
    expect(result.current).toEqual(['kernel', 'sshd']);
  });
});
