import { useLayoutEffect } from 'react';
import { useSource } from '../data/source';
import { useDirector } from './directorContext';
import { useRole } from './role';
import { useTimeZone } from './time';

/**
 * Tells the simulated store who is logged in, on mount and at each role change: the demo's
 * stand-in for the login. Without a Director (phase 2) the server reads the session, so nothing is
 * sent. Tells the data source the zone of the Times preference too, where the board's day starts.
 * Layout effects, so they run before every passive effect of the same commit: a page that queries
 * in its own effect finds the new role already in the store.
 */
export function useIdentify(): void {
  const director = useDirector();
  const source = useSource();
  const { user, role } = useRole();
  const timeZone = useTimeZone();
  useLayoutEffect(() => {
    director?.setIdentity({ user, role });
  }, [director, user, role]);
  useLayoutEffect(() => {
    source.setTimeZone(timeZone);
  }, [source, timeZone]);
}
