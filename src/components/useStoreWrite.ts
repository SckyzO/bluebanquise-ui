import { toast } from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { focusIsLost } from '../app/focus';
import { useRole } from '../app/role';
import { shortSets } from '../data/nodeset';
import { Unconfirmed } from '../store/errors';

/**
 * A write to the store through the gate: `done` is what the toast says, as is or computed from what
 * the write gave (the nodes a claim took). A computed `done` may give `{ warning }` instead of a
 * string: the write went through but did nothing the user wanted (a claim that took no node), and
 * the toast warns rather than succeeds; or null, and no toast: the screen that wrote says it itself
 * (the result of an action that claimed its nodes). A failure is said whatever `done` is. True once
 * the write went through, if the component is still there to act on it; false otherwise.
 */
export type StoreWriteDone = string | { warning: string } | null;
export type StoreWrite = <T>(
  done: string | ((result: T) => StoreWriteDone),
  write: () => Promise<T>
) => Promise<boolean>;

/**
 * Says that a write failed. One that got no clear answer may be saved: "Not saved" would have the
 * user write it twice, so it is a warning, whatever `title` is.
 */
export function sayFailure(error: Error, title = 'Not saved'): void {
  const description = shortSets(error.message);
  if (error instanceof Unconfirmed) toast.warning('Not confirmed', { description });
  else toast.error(title, { description });
}

/** The role's right to write as of now, for a handler that outlived the render it was made in. */
function useCanWriteNow(): RefObject<boolean> {
  const { canWrite } = useRole();
  const canWriteRef = useRef(canWrite);
  useEffect(() => {
    canWriteRef.current = canWrite;
  }, [canWrite]);
  return canWriteRef;
}

/**
 * Runs a write to BBUI's store through one gate, as `useRunAction` does for the packs: a role that
 * lost the right to write sends nothing, even from a handler made before the role changed. Nor does
 * a second call while the first is under way. On success it says `done` in a toast; a write that
 * fails says why in a toast instead (`sayFailure`): one the store refuses (a text it does not take,
 * an unknown host) changes nothing. Once the component has gone, only a failure is said, unless the
 * write is a form's (`useFormWrite`).
 */
export function useStoreWrite(): StoreWrite {
  return useGate(false);
}

/** The gate of `useStoreWrite`. `saysWhenGone`: `done` is said after the component has gone too. */
function useGate(saysWhenGone: boolean): StoreWrite {
  const canWriteRef = useCanWriteNow();
  const underWay = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    // Set here too: StrictMode runs the cleanup once, then the effect again.
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  return useCallback<StoreWrite>(
    async (done, write) => {
      if (!canWriteRef.current || underWay.current) return false;
      underWay.current = true;
      let result;
      try {
        result = await write();
      } catch (e) {
        if (!(e instanceof Error)) throw e;
        sayFailure(e);
        return false;
      } finally {
        underWay.current = false;
      }
      if (!mounted.current && !saysWhenGone) return false;
      const said = typeof done === 'string' ? done : done(result);
      if (typeof said === 'string') toast.success(said);
      else if (said !== null) toast.warning(said.warning);
      // Said or not, a component that has gone has nothing left to close or to fill.
      return mounted.current;
    },
    [canWriteRef, saysWhenGone]
  );
}

/** Queues a write as `StoreWrite` runs it. `key` names it: two writes with one key do the same thing. */
export type StoreQueue = <T>(
  key: string,
  done: string | ((result: T) => StoreWriteDone),
  write: () => Promise<T>
) => Promise<boolean | null>;

/**
 * `useStoreWrite` for a screen whose buttons stay enabled while the store answers: a write asked
 * while another is under way goes once that one has answered, refused or not, even if the component
 * has gone by then. It goes through the same gate, so the role is checked when it goes: a write
 * whose right to write was lost while it waited is not sent, and says so. The first goes in the
 * call. Gives what `useStoreWrite` gives, or null, having queued nothing, for a write under way or
 * waiting already: a second click.
 */
export function useStoreQueue(): StoreQueue {
  const storeWrite = useStoreWrite();
  const canWriteRef = useCanWriteNow();
  const keys = useRef(new Set<string>());
  const last = useRef<Promise<unknown>>(Promise.resolve());
  return useCallback<StoreQueue>(
    async (key, done, write) => {
      if (keys.current.has(key)) return null;
      const before = keys.current.size === 0 ? null : last.current;
      keys.current.add(key);
      const couldWrite = canWriteRef.current;
      const send = async () => {
        if (before !== null) await before;
        try {
          // The gate would drop it without a word, and the user saw their click taken.
          if (couldWrite && !canWriteRef.current) {
            sayFailure(new Error('Your account can no longer write in BBUI.'));
            return false;
          }
          return await storeWrite(done, write);
        } finally {
          keys.current.delete(key);
        }
      };
      const answer = send();
      // What is no Error rejects for its caller only: the next write goes all the same.
      last.current = answer.catch(() => {});
      return answer;
    },
    [storeWrite, canWriteRef]
  );
}

/**
 * `useStoreWrite` for a form, whose button is disabled while `sending`: from the write to the store's
 * answer. A disabled button loses the focus: after the answer, when nothing else took it, `back`
 * gets it. A form closed while it sends still says that its write went through: its user asked and
 * saw no answer. It gives false then, as the form is no longer there.
 */
export function useFormWrite(back: RefObject<HTMLElement | null>): {
  sending: boolean;
  storeWrite: StoreWrite;
} {
  const write = useGate(true);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (!sending) return;
    const element = back.current;
    return () => {
      if (focusIsLost()) element?.focus();
    };
  }, [sending, back]);
  const storeWrite = useCallback<StoreWrite>(
    (done, send) =>
      write(done, async () => {
        setSending(true);
        try {
          return await send();
        } finally {
          setSending(false);
        }
      }),
    [write]
  );
  return { sending, storeWrite };
}
