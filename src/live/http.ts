// One request of the live source: the login, the time limit, the kinds of failure, the JSON.
import { LoginRefused } from '../app/session';
import type { FailureKind } from '../data/model';
import type { Clock } from './clock';

/** A read that failed. The message is for people, and follows the name of what was read. */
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

/** How long a pack that refuses a good login is left alone: each try opens the login window. */
export const REFUSED_WAIT_MS = 600_000;
/** How long one request may take, body included. The relay gives its own answer at 30 s. */
export const READ_TIMEOUT_MS = 35_000;
export const UNREADABLE = 'answered something BBUI cannot read';

/** What `/me` says of the login: 'unknown' when it gives neither a login nor a 401. */
export type LoginState = 'accepted' | 'refused' | 'unknown';

export type Http = {
  /**
   * The body of `url`, once `check` has passed it. Rejects with a `ReadError`, with `LoginRefused`
   * when the login is no longer accepted, or with the reason of `signal` when the caller stops it.
   */
  json<T>(url: string, check: (body: unknown) => body is T, signal: AbortSignal): Promise<T>;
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
  async function ask(url: string, ofBbui: boolean, signal: AbortSignal) {
    const request = new AbortController();
    const leave = () => request.abort();
    signal.addEventListener('abort', leave);
    let late = false;
    const cancel = clock.after(READ_TIMEOUT_MS, () => {
      late = true;
      request.abort();
    });
    try {
      const response = await fetch(url, { signal: request.signal });
      if (ofBbui) heard(response.headers.get('date'));
      const { ok, status } = response;
      // A 401 says all by itself: a body that breaks off must not hide it.
      return { ok, status, text: status === 401 ? '' : await response.text() };
    } catch {
      signal.throwIfAborted();
      const seconds = READ_TIMEOUT_MS / 1000;
      throw new ReadError('down', late ? `took more than ${seconds} seconds` : 'does not answer');
    } finally {
      cancel();
      signal.removeEventListener('abort', leave);
      // Ends a body left unread, and does nothing to one that is whole.
      request.abort();
    }
  }

  return {
    async json(url, check, signal) {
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
          throw new ReadError('down', 'was not asked: BBUI cannot check logins at the moment');
        }
      }

      const { ok, status, text } = await ask(url, ofBbui, signal);
      if (status === 401) {
        if (!ofBbui) {
          throw new ReadError('down', 'refused a login that BBUI accepts', REFUSED_WAIT_MS);
        }
        login.refuse();
        throw refusal();
      }
      const body = parse(text);
      if (!ok) {
        throw new ReadError(KINDS[status] ?? 'down', errorOf(body) ?? `answered HTTP ${status}`);
      }
      if (body === undefined || !check(body)) throw new ReadError('unreadable', UNREADABLE);
      return body;
    },
  };
}
