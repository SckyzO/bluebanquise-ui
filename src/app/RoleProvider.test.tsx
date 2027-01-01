import { act, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { DataSourceProvider, type Can, type DataSource, type StoreRole } from '../data/source';
import { CAN_ALL, CAN_NOTHING } from '../data/fixtures/can';
import { RoleProvider, RequireOperator } from './RoleProvider';
import { roleValue, useRole } from './role';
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
    refuse: () => {},
    blocked: () => null,
    block: () => {},
    check: () => Promise.resolve('accepted'),
    askAgain: () => {},
  };
  const become = (next: Me) => {
    current = next;
    for (const listener of listeners) listener();
  };
  return { session, become };
}

/** A source as the provider reads it: what it can do, all of it by default, as the demo's. */
function Source({ can = CAN_ALL, children }: { can?: Can; children: ReactNode }) {
  return <DataSourceProvider source={{ can } as DataSource}>{children}</DataSourceProvider>;
}

const wrapped = (session?: Session, can?: Can) => ({
  wrapper: ({ children }: { children: ReactNode }) => (
    <Source can={can}>
      <RoleProvider session={session}>{children}</RoleProvider>
    </Source>
  ),
});

const NOTHING = {
  canRead: false,
  canAct: false,
  canSilence: false,
  canWrite: false,
  canRemoveText: false,
};
/** An operator reads and writes in BBUI's store on every source. */
const READING = { ...NOTHING, canRead: true, canWrite: true };
const EVERYTHING = { ...READING, canAct: true, canSilence: true };
const ADMIN = { ...EVERYTHING, canRemoveText: true };

describe('roleValue', () => {
  it.each<[StoreRole, string, Can, typeof EVERYTHING]>([
    ['viewer', 'everything', CAN_ALL, NOTHING],
    ['operator', 'everything', CAN_ALL, EVERYTHING],
    ['admin', 'everything', CAN_ALL, ADMIN],
    ['viewer', 'nothing', CAN_NOTHING, NOTHING],
    ['operator', 'nothing', CAN_NOTHING, READING],
    ['admin', 'nothing', CAN_NOTHING, { ...READING, canRemoveText: true }],
  ])('says what the %s may do on a source that can do %s', (role, _, can, may) => {
    expect(roleValue({ user: 'akim', role }, can, null)).toEqual({
      user: 'akim',
      role,
      setRole: null,
      ...may,
    });
  });

  it.each([
    ['actions', 'canAct'],
    ['silences', 'canSilence'],
  ] as const)('%s alone gives an operator %s', (part, field) => {
    const can = { ...CAN_NOTHING, [part]: true };
    expect(roleValue({ user: 'akim', role: 'operator' }, can, null)).toMatchObject({
      ...READING,
      [field]: true,
    });
  });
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
    expect(result.current).toEqual({ user: 'akim', role: 'viewer', setRole: null, ...NOTHING });
    act(() => become({ user: 'akim', role: 'admin' }));
    expect(result.current).toEqual({ user: 'akim', role: 'admin', setRole: null, ...ADMIN });
  });
});

describe('RoleProvider on a source with no action', () => {
  it('leaves an operator of a live site the reading and the store, and nothing else', () => {
    const { session } = sessionOf({ user: 'akim', role: 'operator' });
    const { result } = renderHook(useRole, wrapped(session, CAN_NOTHING));
    expect(result.current).toEqual({ user: 'akim', role: 'operator', setRole: null, ...READING });
  });

  it('keeps its pages open to an operator', () => {
    const { session } = sessionOf({ user: 'akim', role: 'operator' });
    render(<RequireOperator what="Logs">the page</RequireOperator>, wrapped(session, CAN_NOTHING));
    expect(screen.getByText('the page')).toBeInTheDocument();
  });
});

describe('RequireOperator', () => {
  const page = <RequireOperator what="Logs">the page</RequireOperator>;

  it('sends a viewer of the demo to the user menu', () => {
    const { result } = renderHook(useRole, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <Source>
          <RoleProvider>
            {page}
            {children}
          </RoleProvider>
        </Source>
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
    render(page, wrapped(session));
    expect(screen.getByText('the page')).toBeInTheDocument();
    act(() => become({ user: 'akim', role: 'viewer' }));
    expect(screen.queryByText('the page')).toBeNull();
    expect(screen.getByText('Logs need the operator level')).toBeInTheDocument();
  });

  it('tells a viewer of a live site where the role is set', () => {
    const { session } = sessionOf({ user: 'akim', role: 'viewer' });
    render(page, wrapped(session));
    expect(screen.getByText("Your role is set in the site's users file.")).toBeInTheDocument();
    expect(screen.queryByText(/user menu/)).toBeNull();
  });
});
