// The toast of a power change whose batches are not all sent. It stays, with the button that stops
// them, whatever page is open, in a stack of its own: the notices of the alerts and of the jobs that
// fail would cover it in the other one.
import { Button, toast } from '@sckyzo/cosmos-react';
import type { MouseEvent, ReactNode } from 'react';
import { focusIfLost } from '../../app/focus';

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
 * The toast goes with its button: it gives the focus back first to what had it, as any toast does
 * when its button loses it.
 */
const leaving = (act: () => void) => (event: MouseEvent<HTMLButtonElement>) => {
  event.currentTarget.blur();
  act();
  focusIfLost();
};

/** "Power reset: 150 of 488 nodes sent", with "Stop the rest". */
export function toastSending(action: string, title: string, onStop: () => void): void {
  toast(title, {
    ...STAYS,
    id: idOf(action),
    description: undefined,
    action: (
      <Button size="sm" variant="secondary" onClick={leaving(onStop)}>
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
    description,
    action: (
      <span className="flex shrink-0 gap-2">
        <Button size="sm" onClick={leaving(onSend)}>
          Send them
        </Button>
        <Button size="sm" variant="secondary" onClick={leaving(onLeave)}>
          Leave them
        </Button>
      </span>
    ),
  });
}

export function dismissBatchToast(action: string): void {
  toast.dismiss(idOf(action));
}
