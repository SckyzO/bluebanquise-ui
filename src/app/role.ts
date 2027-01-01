import { createContext, useContext, useEffect } from 'react';
import type { Blockage } from './blockage';
import type { Can, Need, StoreRole } from '../data/source';
import type { Me } from './session';

export type Role = StoreRole;

export type RoleValue = {
  /** Who is logged in: the demo's own user, the login on a live site. */
  user: string;
  role: Role;
  /** null where the role goes with the login: on a live site, and in a demo with its login page. */
  setRole: ((role: Role) => void) | null;
  /** The operator level: the hosts' details, the logs, the jobs, the free text. */
  canRead: boolean;
  /** The operator level, on a source that acts on the packs. */
  canAct: boolean;
  /** The operator level, on a source that silences in Alertmanager. */
  canSilence: boolean;
  /** The operator level: the writes to BBUI's store. */
  canWrite: boolean;
  /** The admin level. */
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
    canWrite: canRead,
    canRemoveText: role === 'admin',
  };
}

const FIELDS = { actions: 'canAct', silences: 'canSilence' } as const;

/** Whether the role and the source allow what `needs` names; null is a write to BBUI's store. */
export const allows = (role: RoleValue, needs: Need | null): boolean =>
  needs === null ? role.canWrite : role[FIELDS[needs]];

export const RoleContext = createContext<RoleValue | null>(null);

export function useRole(): RoleValue {
  const value = useContext(RoleContext);
  if (!value) throw new Error('useRole must be used inside a RoleProvider');
  return value;
}

/** Whether a live site no longer accepts the login; never in the demo, whose server checks none. */
export const LoginRefusedContext = createContext(false);

/** Set while BBUI checks no login from this address (`Session.blocked`). */
export const LoginBlockedContext = createContext<Blockage | null>(null);

type RoleGuardValue = {
  setDirty: (dirty: boolean) => void;
  /** Whether a switch of role, or a Log out of the demo, waits for an answer. */
  pending: boolean;
  proceed: () => void;
  cancel: () => void;
};

export const RoleGuardContext = createContext<RoleGuardValue | null>(null);

const NO_GUARD = { pending: false, proceed: () => {}, cancel: () => {} };

/**
 * Registers the one page guard (the Settings page's) with the role provider: while `dirty`,
 * a switch to another role and a Log out of the demo are held instead of applied: `pending` says
 * so. `proceed` applies what is held, `cancel` drops it. Without a provider (a test that supplies a
 * bare RoleContext) nothing is held.
 */
export function useRoleSwitchGuard(dirty: boolean): {
  pending: boolean;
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
