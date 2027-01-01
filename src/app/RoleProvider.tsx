import { EmptyState } from '@sckyzo/cosmos-react';
import { Lock } from 'lucide-react';
import {
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useSource } from '../data/source';
import { useDirector } from './directorContext';
import { LogOutContext } from './logOutContext';
import {
  LoginBlockedContext,
  LoginRefusedContext,
  RoleContext,
  RoleGuardContext,
  roleValue,
  useRole,
  type Role,
} from './role';
import type { Me, Session } from './session';

// The demo's user: who the pack audit trails name for what is done in it.
const DEMO_USER = 'jdoe';

/**
 * Who is logged in and their role: from the session on a live site, `account` in a demo with its login
 * page, and the demo's own user without either. Then what the role and the source allow together.
 */
export function RoleProvider({
  session = null,
  account = null,
  children,
}: {
  session?: Session | null;
  account?: Me | null;
  children: ReactNode;
}) {
  if (session !== null) return <SessionRole session={session}>{children}</SessionRole>;
  if (account !== null) return <AccountRole account={account}>{children}</AccountRole>;
  return <DemoRole>{children}</DemoRole>;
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

/** What waits for the page guard to agree while it holds unsaved changes, and the guard's context. */
function useHeld() {
  const [held, setHeld] = useState<{ go: () => void } | null>(null);
  // Whether the page guard holds unsaved changes. A ref: it only matters when a change is asked.
  const dirty = useRef(false);
  // A guard that is clean or gone holds nothing: what it was holding is dropped, so that a later
  // guard never opens a dialog for it.
  const setDirty = useCallback((next: boolean) => {
    dirty.current = next;
    if (!next) setHeld(null);
  }, []);
  const whenFree = useCallback((go: () => void) => {
    if (dirty.current) setHeld({ go });
    else go();
  }, []);
  const proceed = useCallback(() => {
    setHeld(null);
    held?.go();
  }, [held]);
  const cancel = useCallback(() => setHeld(null), []);
  const pending = held !== null;
  const guard = useMemo(
    () => ({ setDirty, pending, proceed, cancel }),
    [setDirty, pending, proceed, cancel]
  );
  return { guard, whenFree };
}

// The role is demo state: it lives in memory only and starts as operator on every load.
function DemoRole({ children }: { children: ReactNode }) {
  const { can } = useSource();
  const [role, setRoleNow] = useState<Role>('operator');
  const { guard, whenFree } = useHeld();
  const setRole = useCallback(
    (next: Role) => {
      if (next !== role) whenFree(() => setRoleNow(next));
    },
    [role, whenFree]
  );
  // `setRole` is set here, not passed: it reads a ref, which the hooks' lint lets no render hand over.
  const value = useMemo(
    () => ({ ...roleValue({ user: DEMO_USER, role }, can, null), setRole }),
    [role, can, setRole]
  );
  return (
    <RoleContext value={value}>
      <RoleGuardContext value={guard}>{children}</RoleGuardContext>
    </RoleContext>
  );
}

// Who logged in to the demo. A Log out waits for the page guard, as a switch of role does.
function AccountRole({ account, children }: { account: Me; children: ReactNode }) {
  const { can } = useSource();
  const logOutNow = useContext(LogOutContext);
  const { guard, whenFree } = useHeld();
  const value = useMemo(() => roleValue(account, can, null), [account, can]);
  const logOut = useCallback(async () => whenFree(() => void logOutNow?.()), [whenFree, logOutNow]);
  return (
    <RoleContext value={value}>
      <LogOutContext value={logOut}>
        <RoleGuardContext value={guard}>{children}</RoleGuardContext>
      </LogOutContext>
    </RoleContext>
  );
}

// It locks a whole page. A block inside a page is left out for a viewer by the page itself.
export function RequireOperator({ children, what }: { children: ReactNode; what: string }) {
  const { canRead, setRole } = useRole();
  const isDemo = useDirector() !== null;
  if (canRead) return children;
  const account = isDemo
    ? 'Log out, then log in as an operator.'
    : "Your role is set in the site's users file.";
  return (
    <EmptyState
      icon={Lock}
      intent="warning"
      title={`${what} need the operator level`}
      description={setRole === null ? account : 'Switch to the operator role from the user menu.'}
    />
  );
}
