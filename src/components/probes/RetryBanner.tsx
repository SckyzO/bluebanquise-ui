import { AlertBanner, Button } from '@sckyzo/cosmos-react';
import { useRef } from 'react';
import { ACTION_ICONS } from '../actionIcons';
import { focusHeading } from '../../app/focus';

/** Why a step could not read what it needs, and a button to ask again. */
export type Failed = { message: string; retry(): void };

/** `failed`, in a step of the panel: its title takes the focus once the button is gone. */
export function RetryBanner({ failed }: { failed: Failed }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <div ref={root}>
      <AlertBanner
        intent="warning"
        action={
          <Button
            variant="secondary"
            size="sm"
            icon={ACTION_ICONS.readAgain}
            onClick={() => {
              // The banner goes with the question: the focus would be lost with its button.
              focusHeading(root.current?.parentElement?.querySelector('h3'));
              failed.retry();
            }}
          >
            Try again
          </Button>
        }
      >
        {failed.message}
      </AlertBanner>
    </div>
  );
}
