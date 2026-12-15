import { Modal } from '@sckyzo/cosmos-react';
import { useEffect, useRef } from 'react';
import { useBlocker } from 'react-router';
import { focusIsLost } from '../../app/focus';

// Leaving is a change of page, or of the Settings tab away from Configuration. A hash or another
// parameter on the same page (a link to a #section) is not.
const leaves = (current: { pathname: string }, next: { pathname: string; search: string }) =>
  current.pathname !== next.pathname ||
  new URLSearchParams(next.search).get('tab') !== 'configuration';

/**
 * Asks before the admin leaves with unsaved changes: a page or tab change goes through the
 * router's blocker (the palette, the `g` keys and the Director navigate through it), a reload or
 * a closed tab through the browser's own prompt. "Keep editing" stays, "Discard" drops the draft
 * and goes on.
 */
export function LeaveGuard({ dirty, onDiscard }: { dirty: boolean; onDiscard: () => void }) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => dirty && leaves(currentLocation, nextLocation)
  );

  // "Keep editing" gives the focus back to what asked to leave (another tab). When the palette
  // asked, its opener is gone and nothing has the focus: the selected tab takes it, as the page
  // heading would. A passive cleanup runs after the dialog's own return.
  const blocked = blocker.state === 'blocked';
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
      }}
      onConfirm={() => {
        onDiscard();
        blocker.proceed?.();
      }}
    />
  );
}
