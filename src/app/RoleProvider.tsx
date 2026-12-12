import { EmptyState } from '@sckyzo/cosmos-react';
import { Lock } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { RoleContext, useRole, type Role } from './role';

// The role is demo state: it lives in memory only and starts as operator on every load.
export function RoleProvider({ children }: { children: ReactNode }) {
  const [role, setRole] = useState<Role>('operator');
  const value = useMemo(() => ({ role, setRole, canAct: role !== 'viewer' }), [role]);
  return <RoleContext value={value}>{children}</RoleContext>;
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
