import { Modal } from '@sckyzo/cosmos-react';
import { useEffect, useRef } from 'react';
import { useBlocker } from 'react-router';
import { focusIsLost } from '../../app/focus';
import { useRoleSwitchGuard } from '../../app/role';
import type { TabSet } from '../tabParam';

// Leaving is a change of page, or of the ?tab= to one outside the tabs the draft lives on. A hash
// or another parameter on the same page (a link to a #section) is not.
const leaves = (
  tabs: TabSet<string>,
  within: readonly string[],
  current: { pathname: string },
  next: { pathname: string; search: string }
) =>
  current.pathname !== next.pathname ||
  !within.includes(tabs.of(new URLSearchParams(next.search).get('tab')));

/**
 * Asks before the admin leaves with unsaved changes: a page or tab change goes through the
 * router's blocker (the palette, the `g` keys and the Director navigate through it), a reload or
 * a closed tab through the browser's own prompt, and a role switch or a
 * Log out of the demo through the role provider.
 * "Keep editing" stays, "Discard" drops the draft and goes on.
 */
export function LeaveGuard({
  dirty,
  onDiscard,
  tabs,
  within = tabs.keys,
}: {
  dirty: boolean;
  onDiscard: () => void;
  tabs: TabSet<string>;
  /** The tabs the draft lives on; default: all of `tabs.keys`. */
  within?: readonly string[];
}) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && leaves(tabs, within, currentLocation, nextLocation)
  );

  const roleSwitch = useRoleSwitchGuard(dirty);

  // "Keep editing" gives the focus back to what had it (the field the palette was opened from,
  // another tab). When nothing has it, the selected tab takes it, as the page heading would. A
  // passive cleanup runs after the dialog's own return.
  const blocked = blocker.state === 'blocked' || roleSwitch.pending;
  const keep = useRef(false);
  useEffect(() => {
    if (!blocked) return;
    return () => {
      if (!keep.current) return;
      keep.current = false;
      if (focusIsLost()) {
        document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
      }
    };
  }, [blocked]);

  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Older browsers read the prompt from the return value.
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [dirty]);

  return (
    <Modal.Alert
      open={blocked}
      intent="danger"
      title="Discard unsaved changes?"
      cancelLabel="Keep editing"
      labels={{ confirm: 'Discard' }}
      onClose={() => {
        keep.current = true;
        blocker.reset?.();
        roleSwitch.cancel();
      }}
      onConfirm={() => {
        onDiscard();
        blocker.proceed?.();
        roleSwitch.proceed();
      }}
    />
  );
}
