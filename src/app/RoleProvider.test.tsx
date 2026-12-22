import { act, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { RoleProvider, RequireOperator } from './RoleProvider';
import { useRole } from './role';
import type { Me, Session } from './session';

function sessionOf(me: Me) {
  let current = me;
  const listeners = new Set<() => void>();
  const session: Session = {
    get: () => current,
    refused: () => false,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const become = (next: Me) => {
    current = next;
    for (const listener of listeners) listener();
  };
  return { session, become };
}

const wrapped = (session?: Session) => ({
  wrapper: ({ children }: { children: ReactNode }) => (
    <RoleProvider session={session}>{children}</RoleProvider>
  ),
});

describe('RoleProvider', () => {
  it('is jdoe in the demo, an operator who can switch', () => {
    const { result } = renderHook(useRole, wrapped());
    expect(result.current).toMatchObject({ user: 'jdoe', role: 'operator', canAct: true });
    act(() => result.current.setRole!('viewer'));
    expect(result.current).toMatchObject({ role: 'viewer', canAct: false });
  });

  it('is who the session says on a live site, with no role to switch', () => {
    const { session, become } = sessionOf({ user: 'akim', role: 'viewer' });
    const { result } = renderHook(useRole, wrapped(session));
    expect(result.current).toEqual({ user: 'akim', role: 'viewer', setRole: null, canAct: false });
    act(() => become({ user: 'akim', role: 'admin' }));
    expect(result.current).toEqual({ user: 'akim', role: 'admin', setRole: null, canAct: true });
  });
});

describe('RequireOperator', () => {
  const page = <RequireOperator what="Logs">the page</RequireOperator>;

  it('sends a viewer of the demo to the user menu', () => {
    const { result } = renderHook(useRole, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <RoleProvider>
          {page}
          {children}
        </RoleProvider>
      ),
    });
    expect(screen.getByText('the page')).toBeInTheDocument();
    act(() => result.current.setRole!('viewer'));
    expect(screen.queryByText('the page')).toBeNull();
    expect(screen.getByText('Logs need the operator level')).toBeInTheDocument();
    expect(screen.getByText('Switch to the operator role from the user menu.')).toBeInTheDocument();
  });

  it('locks the page of an operator whom a live site makes a viewer', () => {
    const { session, become } = sessionOf({ user: 'akim', role: 'operator' });
    render(<RoleProvider session={session}>{page}</RoleProvider>);
    expect(screen.getByText('the page')).toBeInTheDocument();
    act(() => become({ user: 'akim', role: 'viewer' }));
    expect(screen.queryByText('the page')).toBeNull();
    expect(screen.getByText('Logs need the operator level')).toBeInTheDocument();
  });

  it('tells a viewer of a live site where the role is set', () => {
    const { session } = sessionOf({ user: 'akim', role: 'viewer' });
    render(<RoleProvider session={session}>{page}</RoleProvider>);
    expect(screen.getByText("Your role is set in the site's users file.")).toBeInTheDocument();
    expect(screen.queryByText(/user menu/)).toBeNull();
  });
});
