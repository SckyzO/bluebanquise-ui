import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettled } from './useSettled';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useSettled', () => {
  it('gives the first value at once', () => {
    const { result } = renderHook(() => useSettled('a', 300));
    expect(result.current).toBe('a');
  });

  it('gives the last value of a burst once it has held for the delay', () => {
    const { result, rerender } = renderHook(({ v }) => useSettled(v, 300), {
      initialProps: { v: 'a' },
    });
    rerender({ v: 'ab' });
    act(() => vi.advanceTimersByTime(200));
    rerender({ v: 'abc' });
    act(() => vi.advanceTimersByTime(200));
    expect(result.current).toBe('a');
    act(() => vi.advanceTimersByTime(100));
    expect(result.current).toBe('abc');
  });

  it('keeps the settled value when the value comes back to it', () => {
    const { result, rerender } = renderHook(({ v }) => useSettled(v, 300), {
      initialProps: { v: 'a' },
    });
    rerender({ v: 'ab' });
    rerender({ v: 'a' });
    act(() => vi.advanceTimersByTime(300));
    expect(result.current).toBe('a');
  });
});
