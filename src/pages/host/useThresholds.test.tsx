import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { DirectorProvider } from '../../app/directorContext';
import type { Director } from '../../sim/director';
import { useAtPause } from './useThresholds';

describe('useAtPause', () => {
  it('holds what it read at the start of the pause, and reads again for a new run of the demo', () => {
    let run = 1;
    let value = 'first';
    const listeners = new Set<() => void>();
    const director = {
      runStart: () => run,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    } as unknown as Director;
    const wrapper = ({ children }: { children: ReactNode }) => (
      <DirectorProvider director={director}>{children}</DirectorProvider>
    );
    const { result, rerender } = renderHook(() => useAtPause(() => value, true), { wrapper });
    value = 'later';
    rerender();
    expect(result.current).toBe('first');
    value = 'of the new run';
    run = 2;
    act(() => listeners.forEach((listener) => listener()));
    expect(result.current).toBe('of the new run');
  });
});
