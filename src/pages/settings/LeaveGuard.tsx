import { Modal } from '@sckyzo/cosmos-react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useBlocker } from 'react-router';
import { useRoleSwitchGuard } from '../../app/role';

// Leaving is a change of page, or of the Settings tab away from Configuration. A hash or another
// parameter on the same page (the section list scrolls with a hash) is not.
const leaves = (current: { pathname: string }, next: { pathname: string; search: string }) =>
  current.pathname !== next.pathname ||
  new URLSearchParams(next.search).get('tab') !== 'configuration';

/**
 * Asks before the admin leaves with unsaved changes: a page or tab change goes through the
 * router's blocker (the palette, the `g` keys and the Director navigate through it), a reload or
 * a closed tab through the browser's own prompt, and a role switch through the role provider.
 * "Keep editing" stays, "Discard" drops the draft and goes on.
 */
export function LeaveGuard({ dirty, onDiscard }: { dirty: boolean; onDiscard: () => void }) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => dirty && leaves(currentLocation, nextLocation)
  );

  const roleSwitch = useRoleSwitchGuard(dirty);

  // "Keep editing" closes the dialog, which gives the focus back to what had it when it opened.
  // From the palette that is gone, and the focus would fall to the page: it goes to the
  // Configuration tab instead. A layout effect reads it before the dialog moves the focus.
  const before = useRef<Element | null>(null);
  const wasBlocked = useRef(false);
  const blocked = blocker.state === 'blocked' || roleSwitch.pending !== null;
  useLayoutEffect(() => {
    if (blocked) before.current = document.activeElement;
  }, [blocked]);
  useEffect(() => {
    const was = before.current;
    if (
      wasBlocked.current &&
      !blocked &&
      (was === null || was === document.body || !was.isConnected)
    ) {
      document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
    }
    wasBlocked.current = blocked;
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
