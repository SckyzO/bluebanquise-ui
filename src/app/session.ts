import type { LoginState } from '../live/http';
import { blockageOf, steady, type Blockage } from './blockage';
import type { Hidden } from './hidden';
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
  /** A read of BBUI's own got a 401: that is the last word. */
  refuse(): void;
  /**
   * Set while BBUI checks no login from this address, and null most of the time: the same object as
   * long as its end stays the same. Nothing is worth asking until then: `/me` says when it is over.
   */
  blocked(): Blockage | null;
  /** A read of BBUI's own was told so, in BBUI's sentence, and to come back in `seconds`. */
  block(sentence: string, seconds: number): void;
  /**
   * Asks `/me` now, once for all who ask together, and takes its answer as the minute's. 'unknown'
   * when it gives neither a login nor a 401.
   */
  check(): Promise<LoginState>;
  /**
   * BBUI has just answered something else, after it did not for a while: a `/me` still under way
   * left before, on a connection that may be lost, and is asked anew. Nothing when there is none,
   * when the login is refused and while it is blocked.
   */
  askAgain(): void;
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

/** Too many logins failed from this address: this one was not checked, and may well be a good one. */
class LoginBlocked extends Error {
  constructor(
    sentence: string,
    readonly seconds: number
  ) {
    super(sentence);
  }
}

/** Why a request ends that `askAgain` replaces: the console says nothing of it. */
const GIVEN_UP = new Error('asked again');

const ROLES: readonly Role[] = ['viewer', 'operator', 'admin'];

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The seconds of a `Retry-After` header, or null for a header that is not there or not a number. */
export function retryAfter(headers: Headers): number | null {
  const seconds = Number(headers.get('retry-after') ?? NaN);
  return seconds > 0 ? seconds : null;
}

function readMe(body: unknown): Me {
  const { user, role: given } = (body ?? {}) as { user?: unknown; role?: unknown };
  const role = ROLES.find((known) => known === given);
  if (typeof user !== 'string' || user === '' || role === undefined) {
    throw new Error('api/v1/me answered something BBUI cannot read');
  }
  return { user, role };
}

async function ask(
  url: string,
  fetch: typeof globalThis.fetch,
  timeoutMs: number,
  // A request that hangs would stop the loop for ever. The signal ends the read of the body too.
  timeout: AbortController
): Promise<Me> {
  const timer = setTimeout(
    () => timeout.abort(new Error(`api/v1/me did not answer in ${timeoutMs / 1000} s`)),
    timeoutMs
  );
  try {
    const response = await fetch(url, { signal: timeout.signal });
    if (response.status === 401) throw new LoginRefused('api/v1/me refused the login');
    if (response.status === 429) {
      const { error } = ((await response.json()) ?? {}) as { error?: unknown };
      const seconds = retryAfter(response.headers);
      if (typeof error === 'string' && seconds !== null) throw new LoginBlocked(error, seconds);
    }
    if (!response.ok) throw new Error(`api/v1/me answered HTTP ${response.status}`);
    return readMe(await response.json());
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Asks `/api/v1/me`, then again a minute after each answer, or sooner when BBUI says so while it
 * checks no login. Resolves with the first one, and rejects with `LoginRefused` when that is a
 * refusal. A refusal, first or later, is the last request. Once open, a hidden tab waits, unless it
 * is blocked: it asks when it shows again, if its minute has passed.
 */
export async function openSession({
  basePath,
  fetch,
  onFailure,
  hidden,
}: {
  basePath: string;
  fetch: typeof globalThis.fetch;
  /** Called at each try that fails before the first answer, with the block when it is one. */
  onFailure(blocked?: Blockage): void;
  hidden: Hidden;
}): Promise<Session> {
  const url = `${basePath}api/v1/me`;
  // What the console was last told: an outage is one line there, not one per try.
  let said: string | null = null;
  /** null for a failure, which the console tells. */
  const read = async (
    timeoutMs: number,
    request = new AbortController()
  ): Promise<Me | LoginRefused | LoginBlocked | null> => {
    try {
      const answer = await ask(url, fetch, timeoutMs, request);
      said = null;
      return answer;
    } catch (error) {
      if (error instanceof LoginRefused || error instanceof LoginBlocked) return error;
      if (request.signal.reason === GIVEN_UP) return null;
      const failure = error instanceof Error ? error.message : String(error);
      if (failure !== said) console.warn(`The login could not be read: ${failure}`);
      said = failure;
      return null;
    }
  };

  let blocked: Blockage | null = null;
  let answer = await read(FIRST_TIMEOUT_MS);
  while (answer === null || answer instanceof Error) {
    if (answer instanceof LoginRefused) throw answer;
    blocked = answer && steady(blocked, blockageOf(answer.message, answer.seconds));
    if (blocked === null) onFailure();
    else onFailure(blocked);
    await sleep(RETRY_MS);
    answer = await read(FIRST_TIMEOUT_MS);
  }

  let me = answer;
  let refused = false;
  blocked = null;
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of listeners) listener();
  };
  let minute: ReturnType<typeof setTimeout>;
  let since = 0;
  // Whether a minute has passed that the hidden tab did not ask after.
  let due = false;
  const wait = (ms = SESSION_PERIOD_MS) => {
    since = Date.now();
    minute = setTimeout(() => {
      // While blocked, a hidden tab reads no alert until this answers.
      if (hidden.now() && blocked === null) due = true;
      else void askNow();
    }, ms);
  };
  const setBlocked = (next: Blockage | null) => {
    if (next === blocked) return;
    blocked = next;
    tell();
  };
  const block = (sentence: string, seconds: number) => {
    if (refused) return;
    setBlocked(steady(blocked, blockageOf(sentence, seconds)));
    // A request under way waits by itself once it is answered.
    if (asking !== null) return;
    clearTimeout(minute);
    due = false;
    wait(Math.min(seconds * 1000, SESSION_PERIOD_MS));
  };
  const unwatch = hidden.subscribe(() => {
    // The time too: the timers of a hidden tab run late, and those of a machine that sleeps stop.
    const passed = due || Date.now() - since >= SESSION_PERIOD_MS;
    if (passed && !hidden.now()) void askNow();
  });
  const refuse = () => {
    if (refused) return;
    refused = true;
    blocked = null;
    clearTimeout(minute);
    unwatch();
    tell();
  };

  let asking: Promise<LoginState> | null = null;
  /** The request of `asking`. */
  let request = new AbortController();
  const settle = (next: Me | LoginRefused | LoginBlocked | null): LoginState => {
    asking = null;
    if (next instanceof LoginRefused) refuse();
    // A read may have been refused while this one was on its way: its answer comes too late.
    if (refused || next instanceof LoginRefused) return 'refused';
    if (next instanceof LoginBlocked) {
      block(next.message, next.seconds);
      return 'unknown';
    }
    setBlocked(null);
    wait();
    // The last answer stays: a server that restarts logs nobody out.
    if (next === null) return 'unknown';
    if (next.user !== me.user || next.role !== me.role) {
      me = next;
      tell();
    }
    return 'accepted';
  };
  const askNow = (): Promise<LoginState> => {
    if (asking === null) {
      clearTimeout(minute);
      due = false;
      asking = askOnce();
    }
    return asking;
  };
  async function askOnce(): Promise<LoginState> {
    for (;;) {
      request = new AbortController();
      const answer = await read(TIMEOUT_MS, request);
      // Those who wait get the answer of the one that replaces it.
      if (answer !== null || request.signal.reason !== GIVEN_UP) return settle(answer);
    }
  }

  wait();
  return {
    get: () => me,
    refused: () => refused,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    refuse,
    blocked: () => blocked,
    block,
    askAgain() {
      if (asking !== null && !refused && blocked === null) request.abort(GIVEN_UP);
    },
    check: () => (refused ? Promise.resolve('refused') : askNow()),
  };
}
