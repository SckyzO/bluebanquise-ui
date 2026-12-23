import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it } from 'vitest';
import type { AlertRule } from './model';
import { NO_PART, type Part } from './normalize/parts';
import { DataSourceProvider, type DataSource } from './source';
import { useRules } from './useRules';

it('useRules gives the last answer, a new one when it comes, and leaves with its page', () => {
  const listeners = new Set<() => void>();
  let part: Part<AlertRule[]> = NO_PART;
  const source = {
    rules: {
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      get: () => part,
    },
  } as unknown as DataSource;
  const wrapper = ({ children }: { children?: ReactNode }) => (
    <DataSourceProvider source={source}>{children}</DataSourceProvider>
  );
  const { result, unmount } = renderHook(useRules, { wrapper });
  expect(result.current).toBe(NO_PART);
  part = { data: [], at: 1_000, failure: null };
  act(() => listeners.forEach((listener) => listener()));
  expect(result.current).toBe(part);
  unmount();
  expect(listeners.size).toBe(0);
});
