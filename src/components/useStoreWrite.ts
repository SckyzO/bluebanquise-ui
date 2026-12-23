import { toast } from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useRef } from 'react';
import { useRole } from '../app/role';

/**
 * A write to the store through the gate: `done` is what the toast says, as is or computed from what
 * the write gave (the nodes a claim took). A computed `done` may give `{ warning }` instead of a
 * string: the write went through but did nothing the user wanted (a claim that took no node), and
 * the toast warns rather than succeeds; or null, and no toast: the screen that wrote says it itself
 * (the result of an action that claimed its nodes). A refusal is said whatever `done` is. True once
 * the write went through.
 */
export type StoreWriteDone = string | { warning: string } | null;
export type StoreWrite = <T>(
  done: string | ((result: T) => StoreWriteDone),
  write: () => T
) => boolean;

/**
 * Runs a write to BBUI's store through one gate, as `useRunAction` does for the packs: a role that
 * lost the right to write, or a source without a store, sends nothing, even from a handler made
 * before the role changed. On success it says `done` in a toast; a write the store refuses (a text it
 * does not take, an unknown host) says why in a toast instead, and changes nothing.
 */
export function useStoreWrite(): StoreWrite {
  const { canWrite } = useRole();
  // The role as of now, for a handler that outlived the render it was made in.
  const canWriteNow = useRef(canWrite);
  useEffect(() => {
    canWriteNow.current = canWrite;
  }, [canWrite]);

  return useCallback<StoreWrite>((done, write) => {
    if (!canWriteNow.current) return false;
    let result;
    try {
      result = write();
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      toast.error('Not saved', { description: e.message });
      return false;
    }
    const said = typeof done === 'string' ? done : done(result);
    if (typeof said === 'string') toast.success(said);
    else if (said !== null) toast.warning(said.warning);
    return true;
  }, []);
}
