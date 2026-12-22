import { createContext, useContext, useEffect } from 'react';
import type { StoreRole } from '../data/source';

// The demo user: who the pack audit trails name for every action.
export const USER = 'jdoe';

export type Role = StoreRole;

type RoleContextValue = {
  /** Who is logged in: `USER` in the demo, the login on a live site. */
  user: string;
  role: Role;
  /** null on a live site, where the role is not the reader's to switch. */
  setRole: ((role: Role) => void) | null;
  canAct: boolean;
};

export const RoleContext = createContext<RoleContextValue | null>(null);

export function useRole(): RoleContextValue {
  const value = useContext(RoleContext);
  if (!value) throw new Error('useRole must be used inside a RoleProvider');
  return value;
}

/** Whether a live site no longer accepts the login; never in the demo, which has none. */
export const LoginRefusedContext = createContext(false);

type RoleGuardValue = {
  setDirty: (dirty: boolean) => void;
  pending: Role | null;
  proceed: () => void;
  cancel: () => void;
};

export const RoleGuardContext = createContext<RoleGuardValue | null>(null);

const NO_GUARD = { pending: null, proceed: () => {}, cancel: () => {} };

/**
 * Registers the one page guard (the Settings page's) with the role provider: while `dirty`,
 * a switch to another role is held in `pending` instead of applied. `proceed` applies it,
 * `cancel` drops it. Without a provider (a test that supplies a bare RoleContext) nothing is held.
 */
export function useRoleSwitchGuard(dirty: boolean): {
  pending: Role | null;
  proceed: () => void;
  cancel: () => void;
} {
  const guard = useContext(RoleGuardContext);
  const setDirty = guard?.setDirty;
  useEffect(() => {
    if (!setDirty) return;
    setDirty(dirty);
    return () => setDirty(false);
  }, [dirty, setDirty]);
  return guard ?? NO_GUARD;
}
