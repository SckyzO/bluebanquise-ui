import { toast } from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useRef } from 'react';
import { useRole } from '../app/role';

/**
 * Runs a write to BBUI's store through one gate, as `useRunAction` does for the packs: a role that
 * lost the right to write sends nothing, even from a handler made before the role changed. On
 * success it says `done` in a toast; a write the store refuses (a text it does not take, an
 * unknown host) says why in a toast instead, and changes nothing.
 */
export function useStoreWrite(): (done: string, write: () => unknown) => boolean {
  const { canAct } = useRole();
  // The role as of now, for a handler that outlived the render it was made in.
  const canActNow = useRef(canAct);
  useEffect(() => {
    canActNow.current = canAct;
  }, [canAct]);

  return useCallback((done, write) => {
    if (!canActNow.current) return false;
    try {
      write();
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      toast.error('Not saved', { description: e.message });
      return false;
    }
    toast.success(done);
    return true;
  }, []);
}
