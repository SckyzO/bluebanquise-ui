// One request of the live source: the login, the time limit, the kinds of failure, the JSON.
import { LoginRefused, retryAfter } from '../app/session';
import type { FailureKind } from '../data/model';
import { ReadError } from '../data/readError';
import type { Clock } from './clock';

/**
 * How long a pack that refuses a good login is left alone: each try opens the browser's login
 * window.
 */
export const REFUSED_WAIT_MS = 600_000;
/**
 * How long a pack or the federator that gives no headers in time is left alone, or one route of it
 * (packs.ts). It may have opened that window too, but most often it only hangs, and its data is
 * wanted back sooner.
 */
export const HUNG_WAIT_MS = 120_000;
/**
 * How long an answer of `/me` that accepts the login holds for the reads of the packs. They come by
 * several at once, and each would ask it again.
 */
export const LOGIN_FRESH_MS = 5_000;
/**
 * How long an answer of `/me` that is neither a login nor a 401 holds: enough for the reads that
 * follow one another. No longer, since a read it fails is tried again 30 s later.
 */
export const LOGIN_UNKNOWN_MS = 1_000;
/** How long one request may take, body included. The relay gives its own answer at 30 s. */
export const READ_TIMEOUT_MS = 35_000;

/** What `/me` says of the login: 'unknown' when it gives neither a login nor a 401. */
export type LoginState = 'accepted' | 'refused' | 'unknown';

export type Http = {
  /**
   * The body of `url`, once `check` has passed it. `name` is what is read, as a failure's sentence
   * starts with it: "Prometheus", "The cluster's host list". Rejects with a `ReadError`, with
   * `LoginRefused` when the login is no longer accepted, or with the reason of `signal` when the
   * caller stops it.
   */
  json<T>(
    name: string,
    url: string,
    check: (body: unknown) => body is T,
    signal: AbortSignal
  ): Promise<T>;
};

const KINDS: Partial<Record<number, FailureKind>> = {
  400: 'rejected',
  403: 'refused',
  404: 'absent',
  422: 'rejected',
  // Something answered. A proxy says 502, 503 and 504 of a tool that does not: those are `down`.
  500: 'unreadable',
};

/** undefined for a text that is not JSON. */
function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The relay, Prometheus and the packs say what is wrong in `error`. */
function errorOf(body: unknown): string | null {
  const { error } = (body ?? {}) as { error?: unknown };
  return typeof error === 'string' && error !== '' ? error : null;
}

export function createHttp({
  fetch,
  clock,
  basePath,
  heard,
  login,
}: {
  fetch: typeof globalThis.fetch;
  clock: Clock;
  basePath: string;
  /** Takes the `Date` header of each answer of BBUI. */
  heard(date: string | null): void;
  login: {
    refused(): boolean;
    refuse(): void;
    /** What is known of the block, or null when there is none. */
    blocked(): object | null;
    block(sentence: string, seconds: number): void;
    check(): Promise<LoginState>;
  };
}): Http {
  // Not the base path alone: served at the root, BBUI has the packs' /webui/ under its own.
  const own = [`${basePath}api/`, `${basePath}relay/`];
  const refusal = () => new LoginRefused('BBUI refused the login');
  // The banner says until when.
  const blockage = () => new ReadError('unreadable', 'Too many failed logins.');
  /** The last answer of `/me`, and when it came; null before the first. */
  let checked: { state: LoginState; at: number } | null = null;

  /** Asks `/me`, unless it has just answered. */
  async function loginState(): Promise<LoginState> {
    if (checked !== null) {
      const holdsMs = checked.state === 'accepted' ? LOGIN_FRESH_MS : LOGIN_UNKNOWN_MS;
      // Either way: the browser's clock can be set back.
      if (Math.abs(clock.now() - checked.at) <= holdsMs) return checked.state;
    }
    const state = await login.check();
    checked = { state, at: clock.now() };
    return state;
  }

  /** One request, from its start to the end of its body. */
  async function ask(name: string, url: string, ofBbui: boolean, signal: AbortSignal) {
    const request = new AbortController();
    const leave = () => request.abort();
    signal.addEventListener('abort', leave);
    let late = false;
    const cancel = clock.after(READ_TIMEOUT_MS, () => {
      late = true;
      request.abort();
    });
    /** What `work` gives. `lateWaitMs` is the wait of the failure when its time is up. */
    const answered = <T>(work: Promise<T>, lateWaitMs?: number) =>
      work.catch((): never => {
        signal.throwIfAborted();
        if (!late) throw new ReadError('down', `${name} does not answer.`);
        const seconds = READ_TIMEOUT_MS / 1000;
        throw new ReadError('down', `${name} took more than ${seconds} seconds.`, {
          waitMs: lateWaitMs,
        });
      });
    try {
      // While the browser's login window is open for a pack's 401, the request stays pending, so a
      // pack that gives no headers in time may have refused the login that /me has just accepted:
      // the next try would open the window again. A 401 of BBUI says that the login is over.
      const response = await answered(
        fetch(url, { signal: request.signal }),
        ofBbui ? undefined : HUNG_WAIT_MS
      );
      if (ofBbui) heard(response.headers.get('date'));
      const { ok, status } = response;
      // A 401 says all by itself: a body that breaks off must not hide it.
      const retry = retryAfter(response.headers);
      return { ok, status, retry, text: status === 401 ? '' : await answered(response.text()) };
    } finally {
      cancel();
      signal.removeEventListener('abort', leave);
      // Ends a body left unread, and does nothing to one that is whole.
      request.abort();
    }
  }

  return {
    async json(name, url, check, signal) {
      signal.throwIfAborted();
      // Asked again, BBUI would answer 401 again, and the browser open its login window.
      if (login.refused()) throw refusal();
      // Not a try that BBUI would count, but it would be answered the same.
      if (login.blocked() !== null) throw blockage();
      const ofBbui = own.some((path) => url.startsWith(path));
      if (!ofBbui) {
        // Before the request, not after its 401: a reader who closes the login window makes the
        // browser forget the login for BBUI too, and /me could no longer tell a good one.
        const state = await loginState();
        signal.throwIfAborted();
        if (state === 'refused') throw refusal();
        if (state === 'unknown') {
          throw new ReadError(
            'down',
            `${name} was not asked: BBUI cannot check logins at the moment.`
          );
        }
      }

      const { ok, status, retry, text } = await ask(name, url, ofBbui, signal);
      if (status === 401) {
        if (!ofBbui) {
          const message = `${name} refused a login that BBUI accepts.`;
          throw new ReadError('down', message, { waitMs: REFUSED_WAIT_MS, refusedLogin: true });
        }
        login.refuse();
        throw refusal();
      }
      const body = parse(text);
      if (!ok) {
        // The relay passes on a 429 of a tool without its headers: with a time, it is BBUI's.
        const said = errorOf(body);
        if (ofBbui && status === 429 && said !== null && retry !== null) {
          login.block(said, retry);
          throw blockage();
        }
        const message = said ?? `${name} answered HTTP ${status}.`;
        throw new ReadError(KINDS[status] ?? 'down', message);
      }
      if (body === undefined || !check(body)) {
        throw new ReadError('unreadable', `${name} answered something BBUI cannot read.`);
      }
      return body;
    },
  };
}
