import type { Role } from './role';

/** Who is logged in on a live site, and their level. */
export type Me = { user: string; role: Role };

export type Session = {
  /** The last answer of the server: the same object until it changes. */
  get(): Me;
  /** Whether the server has refused the login since: nothing is asked any more, until a reload. */
  refused(): boolean;
  /** Calls `listener` after each change; gives back the unsubscribe function. */
  subscribe(listener: () => void): () => void;
};

export const SESSION_PERIOD_MS = 60_000;
const RETRY_MS = 5_000;
// How long one request may take. Once logged in, a 401 opens the browser's login window and the
// request stays pending while it is open: to abort it may close the window under the reader's hands.
const FIRST_TIMEOUT_MS = 10_000;
const TIMEOUT_MS = 60_000;

/** What the page says once the server refuses the login. */
export const LOGIN_REFUSED = {
  title: 'Your login is no longer accepted.',
  hint: 'Reload the page to sign in again.',
};

/** The server refused the login: to ask again would only open the browser's login window again. */
export class LoginRefused extends Error {
  override name = 'LoginRefused';
}

const ROLES: readonly Role[] = ['viewer', 'operator', 'admin'];

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function readMe(body: unknown): Me {
  const { user, role: given } = (body ?? {}) as { user?: unknown; role?: unknown };
  const role = ROLES.find((known) => known === given);
  if (typeof user !== 'string' || user === '' || role === undefined) {
    throw new Error('api/v1/me answered something BBUI cannot read');
  }
  return { user, role };
}

async function ask(url: string, fetch: typeof globalThis.fetch, timeoutMs: number): Promise<Me> {
  // A request that hangs would stop the loop for ever. The signal ends the read of the body too.
  const timeout = new AbortController();
  const timer = setTimeout(
    () => timeout.abort(new Error(`api/v1/me did not answer in ${timeoutMs / 1000} s`)),
    timeoutMs
  );
  try {
    const response = await fetch(url, { signal: timeout.signal });
    if (response.status === 401) throw new LoginRefused('api/v1/me refused the login');
    if (!response.ok) throw new Error(`api/v1/me answered HTTP ${response.status}`);
    return readMe(await response.json());
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Asks `/api/v1/me`, then again every minute. Resolves with the first answer, and rejects with
 * `LoginRefused` when that is a refusal. A refusal, first or later, is the last request.
 */
export async function openSession({
  basePath,
  fetch,
  onFailure,
}: {
  basePath: string;
  fetch: typeof globalThis.fetch;
  /** Called at each try that fails before the first answer. */
  onFailure(): void;
}): Promise<Session> {
  const url = `${basePath}api/v1/me`;
  // What the console was last told: an outage is one line there, not one per try.
  let said: string | null = null;
  /** null for a failure, which the console tells. */
  const read = async (timeoutMs: number): Promise<Me | LoginRefused | null> => {
    try {
      const answer = await ask(url, fetch, timeoutMs);
      said = null;
      return answer;
    } catch (error) {
      if (error instanceof LoginRefused) return error;
      const failure = error instanceof Error ? error.message : String(error);
      if (failure !== said) console.warn(`The login could not be read: ${failure}`);
      said = failure;
      return null;
    }
  };

  let answer = await read(FIRST_TIMEOUT_MS);
  while (answer === null || answer instanceof LoginRefused) {
    if (answer !== null) throw answer;
    onFailure();
    await sleep(RETRY_MS);
    answer = await read(FIRST_TIMEOUT_MS);
  }

  let me = answer;
  let refused = false;
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of listeners) listener();
  };
  const follow = async () => {
    for (;;) {
      await sleep(SESSION_PERIOD_MS);
      const next = await read(TIMEOUT_MS);
      if (next instanceof LoginRefused) {
        refused = true;
        tell();
        return;
      }
      // The last answer stays: a server that restarts logs nobody out.
      if (next === null || (next.user === me.user && next.role === me.role)) continue;
      me = next;
      tell();
    }
  };
  void follow();
  return {
    get: () => me,
    refused: () => refused,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
