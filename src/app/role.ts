import { createContext, useContext, useEffect } from 'react';
import type { Blockage } from './blockage';
import type { Can, Need, StoreRole } from '../data/source';
import type { Me } from './session';

export type Role = StoreRole;

export type RoleValue = {
  /** Who is logged in: the demo's own user, the login on a live site. */
  user: string;
  role: Role;
  /** null on a live site, where the role is not the reader's to switch. */
  setRole: ((role: Role) => void) | null;
  /** The operator level: the hosts' details, the logs, the jobs, the free text. */
  canRead: boolean;
  /** The operator level, on a source that acts on the packs. */
  canAct: boolean;
  /** The operator level, on a source that silences in Alertmanager. */
  canSilence: boolean;
  /** The operator level, on a source that has BBUI's store. */
  canWrite: boolean;
  /** The admin level, on a source that has BBUI's store. */
  canRemoveText: boolean;
};

/** What `who` may do on a source that can do `can`. */
export function roleValue(who: Me, can: Can, setRole: RoleValue['setRole']): RoleValue {
  const { user, role } = who;
  const canRead = role !== 'viewer';
  return {
    user,
    role,
    setRole,
    canRead,
    canAct: canRead && can.actions,
    canSilence: canRead && can.silences,
    canWrite: canRead && can.store,
    canRemoveText: role === 'admin' && can.store,
  };
}

const FIELDS = { actions: 'canAct', silences: 'canSilence', store: 'canWrite' } as const;

/** Whether the role and the source allow what `needs` names. */
export const allows = (role: RoleValue, needs: Need): boolean => role[FIELDS[needs]];

export const RoleContext = createContext<RoleValue | null>(null);

export function useRole(): RoleValue {
  const value = useContext(RoleContext);
  if (!value) throw new Error('useRole must be used inside a RoleProvider');
  return value;
}

/** Whether a live site no longer accepts the login; never in the demo, which has none. */
export const LoginRefusedContext = createContext(false);

/** Set while BBUI checks no login from this address (`Session.blocked`). */
export const LoginBlockedContext = createContext<Blockage | null>(null);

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
