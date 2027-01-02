import { Avatar, Badge, Button, Card, Input } from '@sckyzo/cosmos-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ACTION_ICONS } from '../components/actionIcons';
import { Logo } from './Logo';
import type { Portraits } from './portraits';
import type { Me } from './session';

const WRONG = 'Wrong user name or password.';
const WRONG_ID = 'login-error';

/**
 * The login page of the demo. It shows its accounts and their password: they choose who the visitor
 * is, and protect nothing.
 */
export function DemoLogin({
  hosts,
  accounts,
  portraits,
  password: expected,
  onLogIn,
}: {
  /** How many hosts the cluster has, as text. */
  hosts: string;
  accounts: readonly Me[];
  portraits: Portraits;
  password: string;
  onLogIn: (account: Me) => void;
}) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  // Counted, so that a screen reader hears each refusal and not the first alone.
  const [refusals, setRefusals] = useState(0);
  const nameField = useRef<HTMLInputElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);
  const submit = useRef<HTMLButtonElement>(null);
  useEffect(() => nameField.current?.focus(), []);

  const logIn = (event: FormEvent) => {
    event.preventDefault();
    const account = accounts.find(({ user }) => user === name.trim());
    if (account !== undefined && password === expected) {
      onLogIn(account);
      return;
    }
    setRefusals(refusals + 1);
    setPassword('');
    passwordField.current?.focus();
  };
  const fillIn = (user: string) => {
    setName(user);
    setPassword(expected);
    setRefusals(0);
    submit.current?.focus();
  };
  const isRefused = refusals > 0;

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-(--color-bg-base) p-6">
      <div className="flex w-full max-w-100 flex-col">
        <div className="mb-6 flex flex-col items-center text-center">
          <Logo className="size-14" />
          <h1 className="mt-4 text-2xl font-semibold text-(--color-text-primary)">
            BlueBanquise UI
          </h1>
          <p className="mt-1.5 text-sm text-(--color-text-secondary)">
            A demo on a simulated cluster of {hosts} hosts.
          </p>
        </div>
        <Card padding="lg">
          <form onSubmit={logIn} className="flex flex-col gap-4">
            <Input
              ref={nameField}
              size="lg"
              label="User name"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-invalid={isRefused}
              aria-describedby={isRefused ? WRONG_ID : undefined}
            />
            <Input
              ref={passwordField}
              size="lg"
              label="Password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-invalid={isRefused}
              aria-describedby={isRefused ? WRONG_ID : undefined}
            />
            <Button
              ref={submit}
              size="lg"
              icon={ACTION_ICONS.logIn}
              type="submit"
              className="w-full"
            >
              Log in
            </Button>
            {isRefused && (
              <p
                key={refusals}
                id={WRONG_ID}
                role="alert"
                className="text-sm text-red-600 dark:text-red-400"
              >
                {WRONG}
              </p>
            )}
          </form>
        </Card>
        <Card padding="none" className="mt-3 px-4.5 py-4">
          <p className="text-[13px] text-(--color-text-secondary)">
            The password of everyone is{' '}
            <code className="font-mono text-(--color-text-primary)">{expected}</code>. Click a name
            to fill it in.
          </p>
          <ul className="mt-2">
            {accounts.map(({ user, role }) => (
              <li key={user}>
                <button
                  type="button"
                  onClick={() => fillIn(user)}
                  className="focus-visible:focus-indicator flex h-7 w-full cursor-pointer items-center justify-between rounded-sm text-[13px]"
                >
                  <span className="flex items-center gap-2">
                    {/* The name says who: the portrait is for the eye. */}
                    <span aria-hidden="true" className="inline-flex">
                      <Avatar name={user} src={portraits.get(user)} size="2xs" />
                    </span>
                    <span className="text-brand-600 dark:text-brand-400 font-mono">{user}</span>
                  </span>{' '}
                  <Badge>{role}</Badge>
                </button>
              </li>
            ))}
          </ul>
        </Card>
        <p className="mt-5 text-center text-xs text-(--color-text-secondary)">
          Everything runs in your browser: nothing you do leaves it, and nobody else sees it.
        </p>
      </div>
    </main>
  );
}
