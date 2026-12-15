import { Modal } from '@sckyzo/cosmos-react';
import { useEffect, useRef } from 'react';
import { useBlocker } from 'react-router';
import { focusIsLost } from '../../app/focus';
import { useRoleSwitchGuard } from '../../app/role';

// Leaving is a change of page, or of the Settings tab away from the one the guard sits on
// (anything but `configuration` is Preferences, as the page reads it). A hash or another
// parameter on the same page (a link to a #section) is not.
type Tab = 'preferences' | 'configuration';
const tabOf = (search: string): Tab =>
  new URLSearchParams(search).get('tab') === 'configuration' ? 'configuration' : 'preferences';
const leaves = (
  tab: Tab,
  current: { pathname: string },
  next: { pathname: string; search: string }
) => current.pathname !== next.pathname || tabOf(next.search) !== tab;

/**
 * Asks before the admin leaves with unsaved changes: a page or tab change goes through the
 * router's blocker (the palette, the `g` keys and the Director navigate through it), a reload or
 * a closed tab through the browser's own prompt, and a role switch through the role provider.
 * "Keep editing" stays, "Discard" drops the draft and goes on.
 */
export function LeaveGuard({
  dirty,
  onDiscard,
  tab = 'configuration',
}: {
  dirty: boolean;
  onDiscard: () => void;
  /** The Settings tab the guarded draft lives on. */
  tab?: Tab;
}) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => dirty && leaves(tab, currentLocation, nextLocation)
  );

  const roleSwitch = useRoleSwitchGuard(dirty);

  // "Keep editing" gives the focus back to what had it (the field the palette was opened from,
  // another tab). When nothing has it, the selected tab takes it, as the page heading would. A
  // passive cleanup runs after the dialog's own return.
  const blocked = blocker.state === 'blocked' || roleSwitch.pending !== null;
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
