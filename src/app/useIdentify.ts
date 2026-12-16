import { useLayoutEffect } from 'react';
import { useDirector } from './directorContext';
import { useRole } from './role';

/**
 * Tells the simulated store the role, on mount and at each role change: the demo's stand-in for
 * the login. A layout effect, so it runs before every passive effect of the same commit: a page
 * that queries in its own effect finds the new role already in the store. Without a Director
 * (phase 2) the server reads the session, so nothing is sent.
 */
export function useIdentify(): void {
  const director = useDirector();
  const { role } = useRole();
  useLayoutEffect(() => {
    director?.setIdentity({ role });
  }, [director, role]);
}
