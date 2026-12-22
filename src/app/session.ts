import type { Role } from './role';

/** Who is logged in on a live site, and their level. */
export type Me = { user: string; role: Role };

export type Session = {
  /** The last answer of the server: the same object until it changes. */
  get(): Me;
  /** Calls `listener` after each change; gives back the unsubscribe function. */
  subscribe(listener: () => void): () => void;
};

export const SESSION_PERIOD_MS = 60_000;
const RETRY_MS = 5_000;
const TIMEOUT_MS = 10_000;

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

async function ask(url: string, fetch: typeof globalThis.fetch): Promise<Me> {
  // A request that hangs would stop the loop for ever. The signal ends the read of the body too.
  const timeout = new AbortController();
  const timer = setTimeout(
    () => timeout.abort(new Error(`api/v1/me did not answer in ${TIMEOUT_MS / 1000} s`)),
    TIMEOUT_MS
  );
  try {
    const response = await fetch(url, { signal: timeout.signal });
    if (!response.ok) throw new Error(`api/v1/me answered HTTP ${response.status}`);
    return readMe(await response.json());
  } finally {
    clearTimeout(timer);
  }
}

/** Asks `/api/v1/me`, then again every minute. Resolves with the first answer. */
export async function openSession({
  basePath,
  fetch,
  onFailure,
}: {
  basePath: string;
  fetch: typeof globalThis.fetch;
  /** Called while there is no first answer, with what went wrong. */
  onFailure(message: string): void;
}): Promise<Session> {
  const url = `${basePath}api/v1/me`;
  // What the console was last told: an outage is one line there, not one per try.
  let said: string | null = null;
  const read = async (): Promise<Me | { failure: string }> => {
    try {
      const answer = await ask(url, fetch);
      said = null;
      return answer;
    } catch (error) {
      const failure = error instanceof Error ? error.message : String(error);
      if (failure !== said) console.warn(`The login could not be read: ${failure}`);
      said = failure;
      return { failure };
    }
  };

  let answer = await read();
  while ('failure' in answer) {
    onFailure(answer.failure);
    await sleep(RETRY_MS);
    answer = await read();
  }

  let me = answer;
  const listeners = new Set<() => void>();
  const follow = async () => {
    for (;;) {
      await sleep(SESSION_PERIOD_MS);
      const next = await read();
      // The last answer stays: a server that restarts logs nobody out.
      if ('failure' in next || (next.user === me.user && next.role === me.role)) continue;
      me = next;
      for (const listener of listeners) listener();
    }
  };
  void follow();
  return {
    get: () => me,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
