import { toast } from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useRef } from 'react';
import { useRole } from '../app/role';
import { JobId } from './JobId';

/**
 * Runs an action of the data source through one gate: a role that lost the right to act sends
 * nothing, even from a handler made before the role changed. `send` gives the id of the job it
 * started, said in a toast; an action the source refuses (invalid input, a busy host) says why
 * in a toast instead, and changes nothing.
 */
export function useRunAction(): (title: string, send: () => string) => boolean {
  const { canAct } = useRole();
  // The role as of now, for a handler that outlived the render it was made in.
  const canActNow = useRef(canAct);
  useEffect(() => {
    canActNow.current = canAct;
  }, [canAct]);

  return useCallback((title, send) => {
    if (!canActNow.current) return false;
    try {
      toast.success(title, {
        description: (
          <>
            Job <JobId id={send()} /> started
          </>
        ),
      });
      return true;
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      toast.error(`${title}: refused`, { description: e.message });
      return false;
    }
  }, []);
}
