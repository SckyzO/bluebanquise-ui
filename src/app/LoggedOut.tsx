import { Button } from '@sckyzo/cosmos-react';
import { useEffect, useRef } from 'react';
import { ACTION_ICONS } from '../components/actionIcons';
import { focusHeading } from './focus';

const CONFIRMED = {
  tab: 'Logged out',
  title: 'You are logged out',
  hint: 'This browser has forgotten your login, for BBUI and for the packs. Close the browser to be sure that none is kept.',
  button: 'Log in',
};
const UNCONFIRMED = {
  tab: 'Log out not confirmed',
  title: 'Log out was not confirmed',
  hint: 'BBUI did not answer, so this browser may still have your login. Close the browser to be sure that none is kept.',
  button: 'Back to BBUI',
};

const NOT_SAVED = 'Your last change may not have been saved. Check it after you log in again.';

/**
 * What takes the place of the app after a Log out: nothing of the cluster stays on the screen.
 * `saved` is false when a write of the reader was under way and did not end as saved.
 */
export function LoggedOut({
  confirmed,
  saved,
  onLeave,
}: {
  confirmed: boolean;
  saved: boolean;
  onLeave: () => void;
}) {
  const { tab, title, hint, button } = confirmed ? CONFIRMED : UNCONFIRMED;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = tab;
    // The menu that had the focus is gone.
    focusHeading(heading.current);
  }, [tab]);
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-(--color-bg-base) p-6 text-center">
      <h1
        ref={heading}
        tabIndex={-1}
        className="text-xl font-semibold text-(--color-text-primary) outline-none"
      >
        {title}
      </h1>
      <p className="mt-2 max-w-104 text-sm text-(--color-text-secondary)">{hint}</p>
      {!saved && (
        <p className="mt-2 max-w-104 text-sm text-(--color-text-secondary)">{NOT_SAVED}</p>
      )}
      <Button className="mt-5" icon={ACTION_ICONS.logIn} onClick={onLeave}>
        {button}
      </Button>
    </main>
  );
}
