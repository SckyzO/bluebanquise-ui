import { EmptyState } from '@sckyzo/cosmos-react';
import { Lock } from 'lucide-react';
import {
  useCallback,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useSource } from '../data/source';
import {
  LoginBlockedContext,
  LoginRefusedContext,
  RoleContext,
  RoleGuardContext,
  roleValue,
  useRole,
  type Role,
} from './role';
import type { Session } from './session';

// The demo's user: who the pack audit trails name for what is done in it.
const DEMO_USER = 'jdoe';

/**
 * Who is logged in and their role: from the session on a live site, the demo's own without one. Then
 * what the role and the source allow together.
 */
export function RoleProvider({
  session = null,
  children,
}: {
  session?: Session | null;
  children: ReactNode;
}) {
  if (session === null) return <DemoRole>{children}</DemoRole>;
  return <SessionRole session={session}>{children}</SessionRole>;
}

function SessionRole({ session, children }: { session: Session; children: ReactNode }) {
  const { can } = useSource();
  const me = useSyncExternalStore(session.subscribe, session.get);
  const refused = useSyncExternalStore(session.subscribe, session.refused);
  const blocked = useSyncExternalStore(session.subscribe, session.blocked);
  const value = useMemo(() => roleValue(me, can, null), [me, can]);
  return (
    <RoleContext value={value}>
      <LoginRefusedContext value={refused}>
        <LoginBlockedContext value={blocked}>{children}</LoginBlockedContext>
      </LoginRefusedContext>
    </RoleContext>
  );
}

// The role is demo state: it lives in memory only and starts as operator on every load.
function DemoRole({ children }: { children: ReactNode }) {
  const { can } = useSource();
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
  // `setRole` is set here, not passed: it reads a ref, which the hooks' lint lets no render hand over.
  const value = useMemo(
    () => ({ ...roleValue({ user: DEMO_USER, role }, can, null), setRole }),
    [role, can, setRole]
  );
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
  const { canRead, setRole } = useRole();
  if (canRead) return children;
  return (
    <EmptyState
      icon={Lock}
      intent="warning"
      title={`${what} need the operator level`}
      description={
        setRole === null
          ? "Your role is set in the site's users file."
          : 'Switch to the operator role from the user menu.'
      }
    />
  );
}
