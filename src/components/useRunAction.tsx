import { toast } from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useRef } from 'react';
import { useRole } from '../app/role';
import { JobId } from './JobId';

/**
 * Runs an action of the data source through one gate: a role that lost the right to act sends
 * nothing, even from a handler made before the role changed. `send` gives the id of the job it
 * started, said in a toast and given back; an action the source refuses (invalid input, a busy
 * host) says why in a toast instead, gives that message to `onRefused`, and changes nothing.
 * null when no job started.
 */
export function useRunAction(): (
  title: string,
  send: () => string,
  onRefused?: (message: string) => void
) => string | null {
  const { canAct } = useRole();
  // The role as of now, for a handler that outlived the render it was made in.
  const canActNow = useRef(canAct);
  useEffect(() => {
    canActNow.current = canAct;
  }, [canAct]);

  return useCallback((title, send, onRefused) => {
    if (!canActNow.current) return null;
    let job: string;
    try {
      job = send();
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      toast.error(`${title}: refused`, { description: e.message });
      onRefused?.(e.message);
      return null;
    }
    toast.success(title, {
      description: (
        <>
          Job <JobId id={job} /> started
        </>
      ),
    });
    return job;
  }, []);
}
