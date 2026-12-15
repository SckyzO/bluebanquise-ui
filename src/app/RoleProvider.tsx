import { EmptyState } from '@sckyzo/cosmos-react';
import { Lock } from 'lucide-react';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { RoleContext, RoleGuardContext, useRole, type Role } from './role';

// The role is demo state: it lives in memory only and starts as operator on every load.
export function RoleProvider({ children }: { children: ReactNode }) {
  const [role, setRoleNow] = useState<Role>('operator');
  const [pending, setPending] = useState<Role | null>(null);
  // Whether the page guard holds unsaved changes. A ref: it only matters when a switch is asked.
  const dirty = useRef(false);
  // A guard that is clean or gone holds nothing: a switch it was holding is dropped, so that a
  // later guard never opens a dialog for it.
  const setDirty = useCallback((next: boolean) => {
    dirty.current = next;
    if (!next) setPending(null);
  }, []);
  const setRole = useCallback(
    (next: Role) => {
      if (dirty.current && next !== role) setPending(next);
      else setRoleNow(next);
    },
    [role]
  );
  const proceed = useCallback(() => {
    if (pending !== null) setRoleNow(pending);
    setPending(null);
  }, [pending]);
  const cancel = useCallback(() => setPending(null), []);
  const value = useMemo(() => ({ role, setRole, canAct: role !== 'viewer' }), [role, setRole]);
  const guard = useMemo(
    () => ({ setDirty, pending, proceed, cancel }),
    [setDirty, pending, proceed, cancel]
  );
  return (
    <RoleContext value={value}>
      <RoleGuardContext value={guard}>{children}</RoleGuardContext>
    </RoleContext>
  );
}

// It locks a whole page. A block inside a page is left out for a viewer by the page itself.
export function RequireOperator({ children, what }: { children: ReactNode; what: string }) {
  const { canAct } = useRole();
  if (canAct) return children;
  return (
    <EmptyState
      icon={Lock}
      intent="warning"
      title={`${what} need the operator level`}
      description="Switch to the operator role from the user menu."
    />
  );
}
