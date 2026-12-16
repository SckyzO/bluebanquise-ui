import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { createSimulatorSource } from '../sim';
import { DirectorProvider } from './directorContext';
import { RoleProvider } from './RoleProvider';
import { useRole } from './role';
import { useIdentify } from './useIdentify';

function mount(director: ReturnType<typeof createSimulatorSource>['director'] | null) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <RoleProvider>
      {director === null ? (
        children
      ) : (
        <DirectorProvider director={director}>{children}</DirectorProvider>
      )}
    </RoleProvider>
  );
  return renderHook(
    () => {
      useIdentify();
      return useRole();
    },
    { wrapper }
  );
}

describe('useIdentify', () => {
  it('tells the Director who is logged in, on mount and at each role change', () => {
    const { director } = createSimulatorSource();
    const setIdentity = vi.spyOn(director, 'setIdentity');
    const { result } = mount(director);
    expect(setIdentity).toHaveBeenLastCalledWith({ user: 'jdoe', role: 'operator' });
    act(() => result.current.setRole('viewer'));
    expect(setIdentity).toHaveBeenLastCalledWith({ user: 'jdoe', role: 'viewer' });
  });

  it('sends nothing without a Director', () => {
    const { result } = mount(null);
    expect(() => act(() => result.current.setRole('viewer'))).not.toThrow();
  });
});
