// The toast of a power change whose batches are not all sent. It stays, with the button that stops
// them, whatever page is open, in a stack of its own: the notices of the alerts and of the jobs that
// fail would cover it in the other one.
import { Button, toast } from '@sckyzo/cosmos-react';
import type { ReactNode } from 'react';
import { focusIfLost } from '../../app/focus';
import { ACTION_ICONS } from '../actionIcons';

/** The stack of these toasts, which `BatchRunner` holds. */
export const BATCH_TOASTS = 'batches';

/** Until the page takes it away: no time, no close button, no swipe. */
const idOf = (action: string) => `${BATCH_TOASTS}-${action}`;
const STAYS = {
  toasterId: BATCH_TOASTS,
  duration: Infinity,
  dismissible: false,
  closeButton: false,
};

/**
 * Takes the focus out of the toast before it goes, or its buttons change. It gives it back to what
 * had it, as any toast does; but reached with Tab, that is the toast itself: the page's heading then.
 */
function leaveToast(action: string): void {
  const inToast = () => {
    const active = document.activeElement;
    const toast = active?.closest('[data-sonner-toast]');
    return active instanceof HTMLElement && toast?.classList.contains(idOf(action)) ? active : null;
  };
  if (inToast() === null) return;
  inToast()?.blur();
  inToast()?.blur();
  focusIfLost();
}

const leaving = (action: string, act: () => void) => () => {
  leaveToast(action);
  act();
};

/** "Power reset: 150 of 488 nodes sent", with "Stop the rest". */
export function toastSending(action: string, title: string, onStop: () => void): void {
  toast(title, {
    ...STAYS,
    id: idOf(action),
    // For `leaveToast` to know it by.
    className: idOf(action),
    description: undefined,
    action: (
      <Button
        size="sm"
        variant="secondary"
        icon={ACTION_ICONS.stopSending}
        onClick={leaving(action, onStop)}
      >
        Stop the rest
      </Button>
    ),
  });
}

/** After a long sleep: "338 nodes were not sent.", with "Send them" and "Leave them". */
export function toastAsking(
  action: string,
  title: string,
  description: ReactNode,
  { onSend, onLeave }: { onSend(): void; onLeave(): void }
): void {
  toast.warning(title, {
    ...STAYS,
    id: idOf(action),
    className: idOf(action),
    description,
    action: (
      <span className="flex shrink-0 gap-2">
        <Button size="sm" icon={ACTION_ICONS.sendRest} onClick={leaving(action, onSend)}>
          Send them
        </Button>
        <Button
          size="sm"
          variant="secondary"
          icon={ACTION_ICONS.leaveRest}
          onClick={leaving(action, onLeave)}
        >
          Leave them
        </Button>
      </span>
    ),
  });
}

export function dismissBatchToast(action: string): void {
  leaveToast(action);
  toast.dismiss(idOf(action));
}
