import { AlertBanner } from '@sckyzo/cosmos-react';
import { useContext } from 'react';
import { LoginRefusedContext } from './role';
import { LOGIN_REFUSED } from './session';

/** On a live site that no longer accepts the login: the page stays, with what it read last. */
export function LoginBanner() {
  if (!useContext(LoginRefusedContext)) return null;
  return (
    <AlertBanner intent="warning" className="mb-4">
      {LOGIN_REFUSED.title} {LOGIN_REFUSED.hint}
    </AlertBanner>
  );
}
