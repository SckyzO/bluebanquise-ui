// One request of the live source: the login, the time limit, the kinds of failure, the JSON; and
// what BBUI's own API is sent.
import { LoginRefused, retryAfter } from '../app/session';
import type { FailureKind } from '../data/model';
import { ReadError } from '../data/readError';
import type { Send } from '../data/storeHttp';
import type { BbuiWatch } from './bbui';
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

const TOO_MANY = 'Too many failed logins.';

/** What `/me` says of the login: 'unknown' when it gives neither a login nor a 401. */
export type LoginState = 'accepted' | 'refused' | 'unknown';

export type Http = {
  /**
   * The body of `url`, once `check` has passed it. `name` is what is read, as a failure's sentence
   * starts with it: "Prometheus", "The cluster's host list". Rejects with a `ReadError`, with
   * `LoginRefused` when the login is no longer accepted, or with the reason of `signal` when the
   * caller stops it. `plainErrors`: the source says in plain text why it refuses a question.
   */
  json<T>(
    name: string,
    url: string,
    check: (body: unknown) => body is T,
    signal: AbortSignal,
    options?: { plainErrors?: boolean }
  ): Promise<T>;
  /**
   * A request to BBUI's own API, `path` being under `api/v1/`: every status but a 401 is an answer,
   * body included, which `limitMs` covers too. Rejects with `LoginRefused`, with the reason of
   * `init.signal`, or with a plain error when no answer comes. While BBUI checks no login, nothing
   * is sent, and the answer is a 429: a write that never left is not one that may have been saved.
   * `ofBbui` is there when BBUI gave no good answer: `said` is its own error, and null when something
   * else answered in its place.
   */
  send(
    path: string,
    init: Parameters<Send>[1],
    limitMs: number
  ): Promise<Awaited<ReturnType<Send>> & { ofBbui?: { said: string | null } }>;
};

/** For those that only read. */
export type HttpReader = Pick<Http, 'json'>;

/** An answer, its body read. */
type Answered = { ok: boolean; status: number; headers: Headers; text: string };

const KINDS: Partial<Record<number, FailureKind>> = {
  400: 'rejected',
  403: 'refused',
  404: 'absent',
  422: 'rejected',
  // Something answered. A proxy says 502, 503 and 504 of a tool that does not: those are `down`.
  500: 'unreadable',
};

/** What an answer of this status, which is no success, says of the read. */
export const kindOf = (status: number): FailureKind => KINDS[status] ?? 'down';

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

/** A question that is wrong, or too long for an address or a header. */
const REFUSALS = [400, 414, 422, 431];
/**
 * The types of Prometheus' errors that are about the query. It gives a 503 to one that takes too
 * long, as to any while it starts: the type tells them apart.
 */
const QUERY_ERRORS: unknown[] = ['bad_data', 'execution', 'timeout'];

/** Whether a failure is the tool's no to the question, which would get another answer if changed. */
const saidNo = (status: number, body: unknown): boolean =>
  REFUSALS.includes(status) ||
  QUERY_ERRORS.includes(((body ?? {}) as { errorType?: unknown }).errorType);

/**
 * What BBUI refuses with a 5xx, and it answers: a write whose list of hosts comes from a tool that
 * fails, and a plan on a site that runs none.
 */
const OWN_REFUSALS = ['BBUI cannot read ', 'BBUI runs no plan here'];

/**
 * Whether BBUI itself gives no good answer, not the tool behind its relay. Every answer of BBUI has
 * this header, the relay's too: without it, the proxy answers in the place of a BBUI that is
 * stopped. The errors of the relay start with the name of the tool. A 304 can only come from BBUI,
 * whose tag it answers, and a proxy drops most of its headers.
 */
function faultOf(headers: Headers, status: number, said: string) {
  if (status === 304) return undefined;
  if (!headers.has('content-security-policy')) return { said: null };
  const isOwn = said.startsWith('BBUI ') && !OWN_REFUSALS.some((one) => said.startsWith(one));
  return status >= 500 && isOwn ? { said: said.trim() } : undefined;
}

/** Without an answer of BBUI for that long, two of its questions in a row have got nothing. */
const QUIET_MS = 20_000;
/** How late a timer may come while the tab is shown. */
const LATE_MS = 5_000;

/** How much of a tool's plain text a message holds. */
const PLAIN_MAX = 300;

/** The first line of a refusal in plain text; null for a page. */
function plainErrorOf(text: string, headers: Headers): string | null {
  const said = text.trim();
  const isPage = said.startsWith('<') || headers.get('content-type')?.includes('html');
  const [first = ''] = said.split(/[\r\n]/, 1);
  return isPage || first === '' ? null : first.slice(0, PLAIN_MAX);
}

export function createHttp({
  fetch,
  clock,
  basePath,
  heard,
  bbui,
  login,
}: {
  fetch: typeof globalThis.fetch;
  clock: Clock;
  basePath: string;
  /** Takes the `Date` header of each answer of BBUI. */
  heard(date: string | null): void;
  /** Is told whether BBUI itself answers. */
  bbui: Pick<BbuiWatch, 'answered' | 'failed' | 'onReturn'>;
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
  const blockage = () => new ReadError('unreadable', TOO_MANY, { ofBbui: true });
  /** How many answers BBUI has given, and when the last one came, on the browser's clock. */
  let answers = 0;
  let answeredAt = 0;
  /** The last answer of `/me`, and when it came; null before the first. */
  let checked: { state: LoginState; at: number } | null = null;
  bbui.onReturn(() => {
    // It could not check the login then. It can now.
    if (checked?.state === 'unknown') checked = null;
  });

  /** Asks `/me`, unless it has just answered. */
  async function loginState(): Promise<LoginState> {
    if (checked !== null) {
      const holdsMs = checked.state === 'accepted' ? LOGIN_FRESH_MS : LOGIN_UNKNOWN_MS;
      // Either way: the browser's clock can be set back.
      if (Math.abs(clock.now() - checked.at) <= holdsMs) return checked.state;
    }
    const leftAt = clock.now();
    const state = await login.check();
    if (state !== 'unknown') bbui.answered();
    else if (login.blocked() === null) bbui.failed(leftAt, null);
    checked = { state, at: clock.now() };
    return state;
  }

  /**
   * One request, from its start to the end of its body, in `limitMs` at most. `failure` says what to
   * reject with when no answer comes: `late` when the time is up, `unheard` before the headers.
   */
  async function exchange(
    url: string,
    init: RequestInit,
    ofBbui: boolean,
    signal: AbortSignal | undefined,
    limitMs: number,
    failure: (late: boolean, unheard: boolean) => Error
  ): Promise<Answered> {
    const request = new AbortController();
    const leave = () => request.abort();
    signal?.addEventListener('abort', leave);
    let late = false;
    const cancel = clock.after(limitMs, () => {
      late = true;
      request.abort();
    });
    const answered = <T>(work: Promise<T>, unheard: boolean) =>
      work.catch((): never => {
        signal?.throwIfAborted();
        throw failure(late, unheard);
      });
    try {
      const response = await answered(fetch(url, { ...init, signal: request.signal }), true);
      const { ok, status, headers } = response;
      if (ofBbui) {
        heard(headers.get('date'));
        if (headers.has('content-security-policy')) {
          answers += 1;
          answeredAt = clock.now();
        }
      }
      // A 401 says all by itself: a body that breaks off must not hide it.
      const text = status === 401 ? '' : await answered(response.text(), false);
      return { ok, status, headers, text };
    } finally {
      cancel();
      signal?.removeEventListener('abort', leave);
      // Ends a body left unread, and does nothing to one that is whole.
      request.abort();
    }
  }

  /** What BBUI itself gives for a question that left at `leftAt`, which the watch is told. */
  function judge(leftAt: number, { status, headers, text }: Answered) {
    // A page or a long list is no sentence.
    const said = status >= 500 ? (errorOf(parse(text)) ?? text) : '';
    const fault = faultOf(headers, status, said);
    if (fault === undefined) bbui.answered();
    else bbui.failed(leftAt, fault.said !== null);
    return fault;
  }

  /** The 401 of BBUI: the login is over, for good. */
  function loginOver() {
    login.refuse();
    return refusal();
  }

  /** Tells the session of a block. Only of BBUI's own: it gives a sentence and a time. */
  function toldBlock(status: number, body: unknown, headers: Headers): boolean {
    // The relay passes on a 429 of a tool without its headers: with a time, it is BBUI's.
    const said = errorOf(body);
    const retry = retryAfter(headers);
    if (status !== 429 || said === null || retry === null) return false;
    login.block(said, retry);
    return true;
  }

  return {
    async json(name, url, check, signal, { plainErrors = false } = {}) {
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
            `${name} was not asked: BBUI cannot check logins at the moment.`,
            { ofBbui: true }
          );
        }
      }

      const before = answers;
      const leftAt = clock.now();
      const silence = (late: boolean, unheard: boolean) => {
        // Apache answers for a pack that is stopped, and the relay for a tool that hangs, before the
        // time is up. A pack that hangs is silent alone: BBUI is asked every ten seconds or so, and
        // has answered lately. Not when the time limit itself comes late: the machine slept, or the
        // tab is hidden, and nobody asked BBUI either.
        const at = clock.now();
        const isOnTime = at - leftAt <= READ_TIMEOUT_MS + LATE_MS;
        const isQuiet = answers === before || (isOnTime && at - answeredAt > QUIET_MS);
        const isLost = unheard && (!late || ofBbui || isQuiet);
        if (isLost) bbui.failed(leftAt, false);
        // Nobody knows of the tool then: the sentence does not name it.
        const who = isLost ? 'BBUI' : name;
        if (!late) return new ReadError('down', `${who} does not answer.`, { ofBbui: isLost });
        // While the browser's login window is open for a pack's 401, the request stays pending, so a
        // pack that gives no headers in time may have refused the login that /me has just accepted:
        // the next try would open the window again. A 401 of BBUI says that the login is over.
        // When BBUI gave nothing either, the network took them all.
        const waitMs = unheard && !ofBbui && !isLost ? HUNG_WAIT_MS : undefined;
        const seconds = READ_TIMEOUT_MS / 1000;
        return new ReadError('down', `${who} took more than ${seconds} seconds.`, {
          waitMs,
          late,
          ofBbui: isLost,
        });
      };
      const answer = await exchange(url, {}, ofBbui, signal, READ_TIMEOUT_MS, silence);
      const { ok, status, headers, text } = answer;
      const fault = ofBbui ? judge(leftAt, answer) : undefined;
      if (status === 401) {
        if (!ofBbui) {
          const message = `${name} refused a login that BBUI accepts.`;
          throw new ReadError('down', message, { waitMs: REFUSED_WAIT_MS, refusedLogin: true });
        }
        throw loginOver();
      }
      const body = parse(text);
      if (!ok) {
        if (ofBbui && toldBlock(status, body, headers)) throw blockage();
        const isPlain = plainErrors && status === 400 && body === undefined;
        const plain = isPlain ? plainErrorOf(text, headers) : null;
        // The proxy's page, in place of a BBUI that is stopped.
        const isStopped = fault?.said === null && kindOf(status) === 'down';
        const bare = isStopped ? 'BBUI does not answer.' : `${name} answered HTTP ${status}.`;
        const message = errorOf(body) ?? plain ?? bare;
        throw new ReadError(kindOf(status), message, {
          answered: saidNo(status, body),
          // The relay's, which waits less than the page.
          late: status === 504,
          ofBbui: fault !== undefined,
          bbuiError: fault !== undefined && fault.said !== null,
        });
      }
      if (body === undefined || !check(body)) {
        throw new ReadError('unreadable', `${name} answered something BBUI cannot read.`, {
          ofBbui: fault !== undefined,
        });
      }
      return body;
    },

    async send(path, init, limitMs) {
      init.signal?.throwIfAborted();
      if (login.refused()) throw refusal();
      const given = (status: number, etag: string | null, text: string) => ({
        status,
        etag,
        text: () => Promise.resolve(text),
      });
      if (login.blocked() !== null) return given(429, null, JSON.stringify({ error: TOO_MANY }));
      const leftAt = clock.now();
      const silence = (late: boolean, unheard: boolean) => {
        if (unheard) bbui.failed(leftAt, false);
        return new Error(
          late ? `BBUI took more than ${limitMs / 1000} seconds.` : 'BBUI does not answer.'
        );
      };
      const url = `${basePath}api/v1/${path}`;
      const answer = await exchange(url, init, true, init.signal, limitMs, silence);
      const { status, headers, text } = answer;
      const ofBbui = judge(leftAt, answer);
      if (status === 401) throw loginOver();
      // Not every body: a board is a long one.
      if (status === 429) toldBlock(status, parse(text), headers);
      return { ...given(status, headers.get('etag'), text), ...(ofBbui && { ofBbui }) };
    },
  };
}
