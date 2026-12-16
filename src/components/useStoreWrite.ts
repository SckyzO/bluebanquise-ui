import { toast } from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useRef } from 'react';
import { useRole } from '../app/role';

/**
 * A write to the store through the gate: `done` is what the toast says, as is or computed from what
 * the write gave (the nodes a claim took). True once the write went through.
 */
export type StoreWrite = <T>(done: string | ((result: T) => string), write: () => T) => boolean;

/**
 * Runs a write to BBUI's store through one gate, as `useRunAction` does for the packs: a role that
 * lost the right to write sends nothing, even from a handler made before the role changed. On
 * success it says `done` in a toast; a write the store refuses (a text it does not take, an
 * unknown host) says why in a toast instead, and changes nothing.
 */
export function useStoreWrite(): StoreWrite {
  const { canAct } = useRole();
  // The role as of now, for a handler that outlived the render it was made in.
  const canActNow = useRef(canAct);
  useEffect(() => {
    canActNow.current = canAct;
  }, [canAct]);

  return useCallback<StoreWrite>((done, write) => {
    if (!canActNow.current) return false;
    let result;
    try {
      result = write();
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      toast.error('Not saved', { description: e.message });
      return false;
    }
    toast.success(typeof done === 'string' ? done : done(result));
    return true;
  }, []);
}
