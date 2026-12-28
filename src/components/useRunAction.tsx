import { toast } from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { allows, useRole } from '../app/role';
import { runAction, runEnvOf, type ActionRequest } from '../data/runAction';
import { useSource, type Need } from '../data/source';
import { JobId } from './JobId';
import { noticeText } from './noticeText';

/**
 * Warns when the journal refused an entry, once it answers: `journal` gives why, or null when it took
 * the entry. What the entry says was done stays done.
 */
export function warnNotJournaled(journal: Promise<string | null>): void {
  void journal.then((refusal) => {
    if (refusal !== null) toast.warning('Not written to the journal', { description: refusal });
  });
}

/** "Job 3f2a… started": what the toast of an action on a pack says. */
const jobStarted = (id: string) => (
  <>
    Job <JobId id={id} /> started
  </>
);

/**
 * Runs an action of the data source through one gate: a role that lost the right to act sends
 * nothing, even from a handler made before the role changed. `needs` is what the source must do:
 * the actions on the packs, or Alertmanager's silences. `request.send` starts the job, and the
 * action is written in the journal once the pack took it; the toast says `said` of the id that
 * `send` gave, by default that the job started, under the set when there are several nodes, and the
 * id is given back. A `said` that gives null
 * toasts nothing: the screen that sent shows the result itself, as the silence dialogs do. An
 * action the source refuses (invalid input, a busy host) changes nothing, not even the journal, and
 * its message goes to `onRefused`, for the screen to say where it asked; with no `onRefused`, a
 * toast says it. A journal that refuses after the pack accepted keeps the action and warns, when
 * its answer comes, even if the component has gone by then. null when nothing went.
 */
export function useRunAction(
  needs: Need = 'actions'
): (
  title: string,
  request: ActionRequest,
  onRefused?: (message: string) => void,
  said?: (id: string) => ReactNode | null
) => string | null {
  const role = useRole();
  const { user } = role;
  const allowed = allows(role, needs);
  const source = useSource();
  // The role as of now, for a handler that outlived the render it was made in.
  const allowedNow = useRef(allowed);
  useEffect(() => {
    allowedNow.current = allowed;
  }, [allowed]);

  return useCallback(
    (title, request, onRefused, said = jobStarted) => {
      if (!allowedNow.current) return null;
      let result: ReturnType<typeof runAction>;
      try {
        result = runAction(runEnvOf(source), request, user);
      } catch (e) {
        if (!(e instanceof Error)) throw e;
        if (onRefused === undefined) {
          toast.error(`${title}: refused`, { description: noticeText(request.hosts, e.message) });
        } else onRefused(e.message);
        return null;
      }
      const description = said(result.id);
      if (description !== null) {
        toast.success(title, { description: noticeText(request.hosts, description) });
      }
      warnNotJournaled(result.journal);
      return result.id;
    },
    [source, user]
  );
}
