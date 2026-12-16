import { useEffect } from 'react';
import { useDirector } from './directorContext';
import { USER, useRole } from './role';

/**
 * Tells the simulated store who is logged in, on mount and at each role change: the demo's
 * stand-in for the login. Without a Director (phase 2) the server reads the session, so nothing is sent.
 */
export function useIdentify(): void {
  const director = useDirector();
  const { role } = useRole();
  useEffect(() => {
    director?.setIdentity({ user: USER, role });
  }, [director, role]);
}
