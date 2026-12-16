import { act, renderHook } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { DataSourceProvider, useSource } from '../data/source';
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
  it('tells the Director the role, on mount and at each role change', () => {
    const { director } = createSimulatorSource();
    const setIdentity = vi.spyOn(director, 'setIdentity');
    const { result } = mount(director);
    expect(setIdentity).toHaveBeenLastCalledWith({ role: 'operator' });
    act(() => result.current.setRole('viewer'));
    expect(setIdentity).toHaveBeenLastCalledWith({ role: 'viewer' });
  });

  it('sends nothing without a Director', () => {
    const { result } = mount(null);
    expect(() => act(() => result.current.setRole('viewer'))).not.toThrow();
  });
});

describe('useIdentify, against a page below it', () => {
  it('gives the store the role before a child effect of the same commit asks', async () => {
    const source = createSimulatorSource();
    const answers: Promise<unknown>[] = [];
    // A page that queries in its own effect once the role is operator, as the Journal tab will.
    function Page() {
      const { role } = useRole();
      const data = useSource();
      useEffect(() => {
        if (role !== 'operator') return;
        answers.push(
          data.queryJournal({
            text: '',
            chip: null,
            hosts: [],
            by: null,
            since: 0,
            offset: 0,
            limit: 5,
          })
        );
      }, [role, data]);
      return null;
    }
    function Shell() {
      useIdentify();
      return <Page />;
    }
    const { result } = renderHook(() => useRole(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <DataSourceProvider source={source}>
          <DirectorProvider director={source.director}>
            <RoleProvider>
              {children}
              <Shell />
            </RoleProvider>
          </DirectorProvider>
        </DataSourceProvider>
      ),
    });
    act(() => result.current.setRole('viewer'));
    answers.length = 0;
    act(() => result.current.setRole('operator'));
    expect(answers).toHaveLength(1);
    await expect(answers[0]).resolves.toMatchObject({ entries: expect.any(Array) });
  });
});
