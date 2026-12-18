import { toast } from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useRef } from 'react';
import { USER, useRole } from '../app/role';
import { runAction, runEnvOf, type ActionRequest } from '../data/runAction';
import { useSource } from '../data/source';
import { JobId } from './JobId';

/** The action went through, but its journal entry did not: the screen says so after its own toast. */
export const warnNotJournaled = (description: string) =>
  toast.warning('Not written to the journal', { description });

/**
 * Runs an action of the data source through one gate: a role that lost the right to act sends
 * nothing, even from a handler made before the role changed. `request.send` starts the job, and
 * the action is written in the journal once the pack took it; the toast says the job's id and the
 * id is given back. An action the source refuses (invalid input, a busy host) changes nothing, not
 * even the journal, and its message goes to `onRefused`, for the screen to say where it asked; with
 * no `onRefused`, a toast says it. A journal that refuses after the pack accepted keeps the action
 * and warns. null when no job started.
 */
export function useRunAction(): (
  title: string,
  request: ActionRequest,
  onRefused?: (message: string) => void
) => string | null {
  const { canAct } = useRole();
  const source = useSource();
  // The role as of now, for a handler that outlived the render it was made in.
  const canActNow = useRef(canAct);
  useEffect(() => {
    canActNow.current = canAct;
  }, [canAct]);

  return useCallback(
    (title, request, onRefused) => {
      if (!canActNow.current) return null;
      let result: ReturnType<typeof runAction>;
      try {
        result = runAction(runEnvOf(source), request, USER);
      } catch (e) {
        if (!(e instanceof Error)) throw e;
        if (onRefused === undefined) toast.error(`${title}: refused`, { description: e.message });
        else onRefused(e.message);
        return null;
      }
      toast.success(title, {
        description: (
          <>
            Job <JobId id={result.id} /> started
          </>
        ),
      });
      if (result.journalError !== null) warnNotJournaled(result.journalError);
      return result.id;
    },
    [source]
  );
}
