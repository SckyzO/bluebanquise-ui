import { act, renderHook } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataSourceProvider, useSource } from '../data/source';
import { createSimulatorSource } from '../sim';
import { DirectorProvider } from './directorContext';
import { PreferencesProvider } from './PreferencesProvider';
import { usePreferences } from './preferencesContext';
import { RoleProvider } from './RoleProvider';
import { useRole } from './role';
import { useIdentify } from './useIdentify';

// The Times preference is kept in localStorage: a case that changes it leaves the next its default.
afterEach(() => localStorage.clear());

function mount(source: ReturnType<typeof createSimulatorSource>, director: boolean) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DataSourceProvider source={source}>
      <PreferencesProvider>
        <RoleProvider>
          {director ? (
            <DirectorProvider director={source.director}>{children}</DirectorProvider>
          ) : (
            children
          )}
        </RoleProvider>
      </PreferencesProvider>
    </DataSourceProvider>
  );
  return renderHook(
    () => {
      useIdentify();
      return { ...useRole(), ...usePreferences() };
    },
    { wrapper }
  );
}

describe('useIdentify', () => {
  it('tells the Director the user and the role, on mount and at each role change', () => {
    const source = createSimulatorSource();
    const setIdentity = vi.spyOn(source.director, 'setIdentity');
    const { result } = mount(source, true);
    expect(setIdentity).toHaveBeenLastCalledWith({ user: 'jdoe', role: 'operator' });
    act(() => result.current.setRole!('viewer'));
    expect(setIdentity).toHaveBeenLastCalledWith({ user: 'jdoe', role: 'viewer' });
  });

  it('sends nothing without a Director', () => {
    const source = createSimulatorSource();
    const setIdentity = vi.spyOn(source.director, 'setIdentity');
    const { result } = mount(source, false);
    expect(() => act(() => result.current.setRole!('viewer'))).not.toThrow();
    expect(setIdentity).not.toHaveBeenCalled();
  });

  it('tells the source the zone of the Times preference, on mount and when it changes', () => {
    const source = createSimulatorSource();
    const setTimeZone = vi.spyOn(source, 'setTimeZone');
    const { result } = mount(source, false);
    // The browser's own zone by default.
    expect(setTimeZone).toHaveBeenLastCalledWith(undefined);
    act(() => result.current.setPreference('times', 'utc'));
    expect(setTimeZone).toHaveBeenLastCalledWith('UTC');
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
            plan: null,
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
    act(() => result.current.setRole!('viewer'));
    answers.length = 0;
    act(() => result.current.setRole!('operator'));
    expect(answers).toHaveLength(1);
    await expect(answers[0]).resolves.toMatchObject({ entries: expect.any(Array) });
  });
});
