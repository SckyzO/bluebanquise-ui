import { toast } from '@sckyzo/cosmos-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { DataSource } from '../data/source';
import { countText } from '../data/clusterSize';
import type { Director } from '../sim/director';
import { DemoLogin } from './DemoLogin';
import { focusIfLost } from './focus';
import type { Portraits } from './portraits';
import type { Me } from './session';

// Of the tab alone: another tab is another cluster, and may be someone else.
const STORAGE_KEY = 'bbui.demo.user';

function keptUser(): string | null {
  try {
    return sessionStorage.getItem(STORAGE_KEY);
  } catch {
    // Private mode: a reload asks again.
    return null;
  }
}

function keepUser(user: string | null): void {
  try {
    if (user === null) sessionStorage.removeItem(STORAGE_KEY);
    else sessionStorage.setItem(STORAGE_KEY, user);
  } catch {
    // As above.
  }
}

/**
 * The app behind the login page of the demo. A Log out takes the app away and leaves the cluster as
 * it is: the next one to log in finds what the one before did.
 */
export function DemoGate({
  source,
  director,
  accounts,
  portraits,
  password,
  children,
}: {
  source: DataSource;
  director: Director;
  accounts: readonly Me[];
  portraits: Portraits;
  password: string;
  /** The app, for who is logged in. */
  children: (account: Me, logOut: () => Promise<void>) => ReactNode;
}) {
  const [account, setAccount] = useState<Me | null>(() => {
    const kept = keptUser();
    const found = accounts.find(({ user }) => user === kept) ?? null;
    if (found !== null) director.setIdentity(found);
    return found;
  });
  // The cluster lives on while nobody is logged in: it stops when nothing listens to it.
  useEffect(() => source.subscribe(() => {}), [source]);

  if (account !== null) {
    const logOut = () => {
      keepUser(null);
      setAccount(null);
      return Promise.resolve();
    };
    return children(account, logOut);
  }
  return (
    <DemoLogin
      hosts={countText(source.getSnapshot().hosts.length)}
      accounts={accounts}
      portraits={portraits}
      password={password}
      onLogIn={(next) => {
        keepUser(next.user);
        // Those of the one before, which would show again: they are kept outside the app.
        toast.dismiss();
        // Before the app is drawn: its first pages already read as the new one.
        director.setIdentity(next);
        setAccount(next);
        // The button that had the focus is gone.
        requestAnimationFrame(focusIfLost);
      }}
    />
  );
}
