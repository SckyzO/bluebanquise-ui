import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { focusHeading } from '../../app/focus';
import { useRole } from '../../app/role';
import { DIRECT_ASKS, requestOf } from '../../components/actionAsks';
import { useRunAction } from '../../components/useRunAction';

/** The start of the accessible name of every Resume button of a list, before its node. */
export const RESUME = 'Resume ';

/** The Resume buttons of the table, or of its cards on a phone, in the order they are drawn. */
const resumesIn = (list: Element) =>
  [...list.querySelectorAll('button')].filter((b) =>
    b.getAttribute('aria-label')?.startsWith(RESUME)
  );

/**
 * Resumes the node of a row, from the button pressed. When the row goes with its button, the focus
 * moves to the Resume of the first row after it that is still there, in the order the reader has put
 * them in, else to the last one, or to `heading` if there is none. A button that stays keeps it.
 */
export function useResume(rows: unknown, heading: RefObject<HTMLHeadingElement | null>) {
  const run = useRunAction();
  const { user } = useRole();
  const resumed = useRef<{ after: string[]; button: HTMLButtonElement; list: Element } | null>(
    null
  );
  useEffect(() => {
    const pending = resumed.current;
    if (pending === null) return;
    if (pending.button.isConnected) {
      // Its row is still there: wait for it to go, unless the focus has moved on.
      if (document.activeElement !== pending.button) resumed.current = null;
      return;
    }
    resumed.current = null;
    if (document.activeElement !== document.body) return;
    const left = pending.list.isConnected ? resumesIn(pending.list) : [];
    const byName = new Map(left.map((b) => [b.getAttribute('aria-label'), b]));
    const next = pending.after.find((name) => byName.has(name));
    const button = next === undefined ? left.at(-1) : byName.get(next);
    if (button) button.focus();
    else focusHeading(heading.current);
  }, [rows, heading]);
  return useCallback(
    (name: string, button: HTMLButtonElement) => {
      if (!run(`Resume ${name}`, requestOf(DIRECT_ASKS.resume, [name], user))) return;
      const list = button.closest('table, ul');
      if (!list) return;
      const drawn = resumesIn(list);
      const after = drawn
        .slice(drawn.indexOf(button) + 1)
        .map((b) => b.getAttribute('aria-label')!);
      resumed.current = { after, button, list };
    },
    [run, user]
  );
}
