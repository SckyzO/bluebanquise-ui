import { Modal } from '@sckyzo/cosmos-react';
import { useEffect } from 'react';
import { useBlocker } from 'react-router';

// Leaving is a change of page, or of the Settings tab away from Configuration. A hash or another
// parameter on the same page (the section list scrolls with a hash) is not.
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
      open={blocker.state === 'blocked'}
      intent="warning"
      title="Discard unsaved changes?"
      cancelLabel="Keep editing"
      labels={{ confirm: 'Discard' }}
      onClose={() => blocker.reset?.()}
      onConfirm={() => {
        onDiscard();
        blocker.proceed?.();
      }}
    />
  );
}
