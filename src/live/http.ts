// One request of the live source: the login, the time limit, the kinds of failure, the JSON.
import { LoginRefused } from '../app/session';
import type { FailureKind } from '../data/model';
import type { Clock } from './clock';

/** A read that failed. The message is a whole sentence, for people. */
export class ReadError extends Error {
  override name = 'ReadError';
  constructor(
    readonly kind: FailureKind,
    message: string,
    /** The least time before the read may be tried again, when trying costs the reader something. */
    readonly waitMs?: number
  ) {
    super(message);
  }
}

/**
 * How long a pack that may have refused a good login is left alone: each try opens the browser's
 * login window.
 */
export const REFUSED_WAIT_MS = 600_000;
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
  login: { refuse(): void; check(): Promise<LoginState> };
}): Http {
  // Not the base path alone: served at the root, BBUI has the packs' /webui/ under its own.
  const own = [`${basePath}api/`, `${basePath}relay/`];
  let refused = false;
  const refusal = () => {
    refused = true;
    return new LoginRefused('BBUI refused the login');
  };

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
        throw new ReadError('down', `${name} took more than ${seconds} seconds.`, lateWaitMs);
      });
    try {
      // While the browser's login window is open for a pack's 401, the request stays pending, so a
      // pack that gives no headers in time may have refused the login that /me has just accepted:
      // the next try would open the window again. A 401 of BBUI says that the login is over.
      const response = await answered(
        fetch(url, { signal: request.signal }),
        ofBbui ? undefined : REFUSED_WAIT_MS
      );
      if (ofBbui) heard(response.headers.get('date'));
      const { ok, status } = response;
      // A 401 says all by itself: a body that breaks off must not hide it.
      return { ok, status, text: status === 401 ? '' : await answered(response.text()) };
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
      if (refused) throw refusal();
      const ofBbui = own.some((path) => url.startsWith(path));
      if (!ofBbui) {
        // Before the request, not after its 401: a reader who closes the login window makes the
        // browser forget the login for BBUI too, and /me could no longer tell a good one.
        const state = await login.check();
        signal.throwIfAborted();
        if (state === 'refused') throw refusal();
        if (state === 'unknown') {
          throw new ReadError(
            'down',
            `${name} was not asked: BBUI cannot check logins at the moment.`
          );
        }
      }

      const { ok, status, text } = await ask(name, url, ofBbui, signal);
      if (status === 401) {
        if (!ofBbui) {
          const message = `${name} refused a login that BBUI accepts.`;
          throw new ReadError('down', message, REFUSED_WAIT_MS);
        }
        login.refuse();
        throw refusal();
      }
      const body = parse(text);
      if (!ok) {
        const message = errorOf(body) ?? `${name} answered HTTP ${status}.`;
        throw new ReadError(KINDS[status] ?? 'down', message);
      }
      if (body === undefined || !check(body)) {
        throw new ReadError('unreadable', `${name} answered something BBUI cannot read.`);
      }
      return body;
    },
  };
}
