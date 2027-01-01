import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Hidden } from './hidden';
import { LoginRefused, openSession, SESSION_PERIOD_MS } from './session';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
const TOO_MANY = { status: 429, headers: { 'Retry-After': '600' } };
const akim = () => json({ user: 'akim', role: 'viewer' });
const bad = () => json({ error: 'Bad gateway' }, 502);
const refused = () => json({ error: 'Log in' }, 401);
// A request that never answers: only its signal ends it.
const hang = (signal: AbortSignal) =>
  new Promise<Response>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason as Error));
  });

type Answer = (signal: AbortSignal) => Response | Promise<Response>;

/** A server that gives these answers in turn, then the last one for ever. */
function server(...answers: Answer[]) {
  const fetch = vi.fn((_url: string, init: RequestInit) => {
    const answer = answers.length > 1 ? answers.shift()! : answers[0]!;
    return Promise.resolve(answer(init.signal!));
  });
  return fetch as typeof fetch & typeof globalThis.fetch;
}

const SHOWN: Hidden = { now: () => false, subscribe: () => () => {} };
/** A tab the test hides and shows. */
function tab() {
  let isHidden = false;
  const listeners = new Set<() => void>();
  const hidden: Hidden = {
    now: () => isHidden,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const hide = (next: boolean) => {
    isHidden = next;
    for (const listener of listeners) listener();
  };
  return { hidden, hide, listeners };
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('openSession', () => {
  it('asks again every 5 s until the first answer, saying each failure', async () => {
    const fetch = server(bad, bad, akim);
    const onFailure = vi.fn();
    const opened = vi.fn();
    void openSession({ basePath: '/webui/bbui/', fetch, onFailure, hidden: SHOWN }).then(opened);
    await pass(0);
    expect(fetch.mock.calls[0]![0]).toBe('/webui/bbui/api/v1/me');
    expect(onFailure).toHaveBeenCalledTimes(1);
    // What went wrong goes to the console, not to the page.
    expect(onFailure).toHaveBeenCalledWith();
    expect(warn.mock.calls[0]![0]).toContain('HTTP 502');
    await pass(4_999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(onFailure).toHaveBeenCalledTimes(2);
    expect(opened).not.toHaveBeenCalled();
    await pass(5_000);
    expect(onFailure).toHaveBeenCalledTimes(2);
    expect(opened.mock.calls[0]![0].get()).toEqual({ user: 'akim', role: 'viewer' });
  });

  it('tells its listeners of a role changed on the next minute, and of nothing else', async () => {
    const fetch = server(akim, akim, () => json({ user: 'akim', role: 'operator' }));
    const session = await openSession({ basePath: '/', fetch, onFailure: vi.fn(), hidden: SHOWN });
    const first = session.get();
    const heard = vi.fn();
    const left = vi.fn();
    session.subscribe(heard);
    session.subscribe(left)();
    await pass(SESSION_PERIOD_MS);
    expect(fetch).toHaveBeenCalledTimes(2);
    // The same object: a reader compares it with the one before.
    expect(session.get()).toBe(first);
    expect(heard).not.toHaveBeenCalled();
    await pass(SESSION_PERIOD_MS);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(session.get()).toEqual({ user: 'akim', role: 'operator' });
    expect(left).not.toHaveBeenCalled();
  });

  it('keeps the last answer when a later read fails, and asks again a minute later', async () => {
    const fetch = server(akim, bad, () => json({ user: 'akim', role: 'admin' }));
    const onFailure = vi.fn();
    const session = await openSession({ basePath: '/', fetch, onFailure, hidden: SHOWN });
    await pass(SESSION_PERIOD_MS);
    expect(session.get()).toEqual({ user: 'akim', role: 'viewer' });
    expect(onFailure).not.toHaveBeenCalled();
    await pass(SESSION_PERIOD_MS);
    expect(session.get().role).toBe('admin');
  });

  it.each([
    ['an unknown role', () => json({ user: 'akim', role: 'root' })],
    ['no user', () => json({ role: 'viewer' })],
    ['an empty user', () => json({ user: '', role: 'viewer' })],
    ['a user that is not a text', () => json({ user: 7, role: 'viewer' })],
    ['null', () => json(null)],
    ['a page', () => new Response('<!doctype html>')],
    ['a request that never leaves', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('takes %s for a failure', async (_, answer) => {
    const fetch = server(answer, akim);
    const onFailure = vi.fn();
    const opening = openSession({ basePath: '/', fetch, onFailure, hidden: SHOWN });
    await pass(5_000);
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect((await opening).get().user).toBe('akim');
  });

  it('asks nothing more once the first login is refused', async () => {
    const fetch = server(bad, refused);
    const onFailure = vi.fn();
    const opening = openSession({ basePath: '/', fetch, onFailure, hidden: SHOWN });
    const outcome = expect(opening).rejects.toBeInstanceOf(LoginRefused);
    await pass(5_000);
    await outcome;
    expect(fetch).toHaveBeenCalledTimes(2);
    // The 502 before it is a failure to try again after; the refusal is not one.
    expect(onFailure).toHaveBeenCalledTimes(1);
    await pass(10 * SESSION_PERIOD_MS);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('says that a later login is refused, keeps who it was, and asks nothing more', async () => {
    const fetch = server(akim, bad, refused);
    const session = await openSession({ basePath: '/', fetch, onFailure: vi.fn(), hidden: SHOWN });
    const me = session.get();
    const heard = vi.fn();
    session.subscribe(heard);
    await pass(SESSION_PERIOD_MS);
    // A server that restarts has refused nobody.
    expect(session.refused()).toBe(false);
    expect(heard).not.toHaveBeenCalled();
    await pass(SESSION_PERIOD_MS);
    expect(session.refused()).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(session.get()).toBe(me);
    expect(fetch).toHaveBeenCalledTimes(3);
    await pass(10 * SESSION_PERIOD_MS);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('gives a request up after 10 s, 60 s once logged in, and never has two at once', async () => {
    const fetch = server(hang, akim, hang, () => json({ user: 'akim', role: 'admin' }));
    const onFailure = vi.fn();
    const opening = openSession({ basePath: '/', fetch, onFailure, hidden: SHOWN });
    await pass(9_999);
    expect(onFailure).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(onFailure).toHaveBeenCalledTimes(1);
    await pass(5_000);
    const session = await opening;
    await pass(SESSION_PERIOD_MS + 59_999);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(warn).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[1]![0]).toContain('did not answer in 60 s');
    await pass(SESSION_PERIOD_MS);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(session.get().role).toBe('admin');
  });

  it('warns in the console once per change of what is wrong', async () => {
    const lost = () => Promise.reject(new TypeError('Failed to fetch'));
    const fetch = server(bad, bad, bad, lost, lost, akim, bad, bad);
    void openSession({ basePath: '/', fetch, onFailure: vi.fn(), hidden: SHOWN });
    await pass(10_000);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain('HTTP 502');
    await pass(10_000);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[1]![0]).toContain('Failed to fetch');
    await pass(5_000 + 2 * SESSION_PERIOD_MS);
    // The answer in between ended the first outage: this is a new one.
    expect(warn).toHaveBeenCalledTimes(3);
  });
});

describe('check', () => {
  const opened = (fetch: ReturnType<typeof server>, hidden = SHOWN) =>
    openSession({ basePath: '/', fetch, onFailure: vi.fn(), hidden });

  it("asks /me at once, and its answer is the session's", async () => {
    const fetch = server(akim, () => json({ user: 'akim', role: 'operator' }));
    const session = await opened(fetch);
    const heard = vi.fn();
    session.subscribe(heard);
    expect(await session.check()).toBe('accepted');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(session.get().role).toBe('operator');
    expect(heard).toHaveBeenCalledTimes(1);
    // The next minute counts from this answer.
    await pass(SESSION_PERIOD_MS - 1);
    expect(fetch).toHaveBeenCalledTimes(2);
    await pass(1);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('shares one request with those who ask together and with the minute', async () => {
    let say = (_: Response) => {};
    const fetch = server(akim, () => new Promise((resolve) => (say = resolve)));
    const session = await opened(fetch);
    await pass(SESSION_PERIOD_MS);
    const both = Promise.all([session.check(), session.check()]);
    expect(fetch).toHaveBeenCalledTimes(2);
    say(akim());
    expect(await both).toEqual(['accepted', 'accepted']);
    void session.check();
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it.each<[string, Answer]>([
    ['a 503', () => json({ error: 'BBUI cannot check logins' }, 503)],
    ['no network', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a page', () => new Response('<!doctype html>')],
  ])("says 'unknown' for %s, and keeps the login", async (_, answer) => {
    const session = await opened(server(akim, answer));
    expect(await session.check()).toBe('unknown');
    expect(session.refused()).toBe(false);
    expect(session.get().user).toBe('akim');
  });

  it("says 'refused' at a 401, tells the listeners, and never asks again", async () => {
    const fetch = server(akim, refused);
    const session = await opened(fetch);
    const heard = vi.fn();
    session.subscribe(heard);
    expect(await session.check()).toBe('refused');
    expect(session.refused()).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(await session.check()).toBe('refused');
    await pass(10 * SESSION_PERIOD_MS);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('is asked again in place of one that hangs, and those who wait get the new answer', async () => {
    const fetch = server(akim, hang, () => json({ user: 'akim', role: 'operator' }));
    const session = await opened(fetch);
    session.askAgain();
    // None was under way.
    expect(fetch).toHaveBeenCalledTimes(1);
    const waiting = session.check();
    await pass(1_000);
    session.askAgain();
    expect(await waiting).toBe('accepted');
    expect(session.get().role).toBe('operator');
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch.mock.calls[1]![1].signal!.aborted).toBe(true);
    expect(warn).not.toHaveBeenCalled();
    await pass(SESSION_PERIOD_MS - 1);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('is not asked again once it has said no, nor while BBUI checks none', async () => {
    const out = server(akim, refused);
    const over = await opened(out);
    await over.check();
    over.askAgain();
    const block = () => new Response(JSON.stringify({ error: 'Too many' }), TOO_MANY);
    const held = server(akim, block);
    const blocked = await opened(held);
    await blocked.check();
    blocked.askAgain();
    await pass(1_000);
    for (const fetch of [out, held]) expect(fetch).toHaveBeenCalledTimes(2);
    // One that hangs when another read of BBUI tells of the block.
    const hung = server(akim, hang, akim);
    const told = await opened(hung);
    void told.check();
    told.block('Too many', 600);
    told.askAgain();
    await pass(0);
    expect(hung).toHaveBeenCalledTimes(2);
    // Nor one that hangs when another read was refused.
    const late = server(akim, hang, akim);
    const gone = await opened(late);
    void gone.check();
    gone.refuse();
    gone.askAgain();
    await pass(0);
    expect(late).toHaveBeenCalledTimes(2);
    // Nor one whose refusal is just there.
    let say = (_: Response) => {};
    const near = server(akim, () => new Promise((resolve) => (say = resolve)), akim);
    const just = await opened(near);
    void just.check();
    say(refused());
    just.askAgain();
    await pass(0);
    expect(near).toHaveBeenCalledTimes(2);
    expect(just.refused()).toBe(true);
  });

  it("leaves a request 60 s: the browser's login window may be open", async () => {
    const session = await opened(server(akim, hang));
    const said = vi.fn();
    void session.check().then(said);
    await pass(59_999);
    expect(said).not.toHaveBeenCalled();
    await pass(1);
    expect(said).toHaveBeenCalledWith('unknown');
  });

  it('asks in a hidden tab too', async () => {
    const { hidden, hide } = tab();
    const fetch = server(akim);
    const session = await opened(fetch, hidden);
    hide(true);
    expect(await session.check()).toBe('accepted');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('refuse', () => {
  it('is the last word, said once, even over a request in flight', async () => {
    let say = (_: Response) => {};
    const fetch = server(akim, () => new Promise((resolve) => (say = resolve)));
    const { hidden, listeners } = tab();
    const session = await openSession({ basePath: '/', fetch, onFailure: vi.fn(), hidden });
    const me = session.get();
    const heard = vi.fn();
    session.subscribe(heard);
    const asked = session.check();
    session.refuse();
    session.refuse();
    expect(session.refused()).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);
    say(json({ user: 'akim', role: 'admin' }));
    expect(await asked).toBe('refused');
    expect(session.get()).toBe(me);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    expect(listeners.size).toBe(0);
  });

  it('ends the minutes', async () => {
    const fetch = server(akim);
    const session = await openSession({
      basePath: '/',
      fetch,
      onFailure: vi.fn(),
      hidden: SHOWN,
    });
    session.refuse();
    await pass(10 * SESSION_PERIOD_MS);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('a hidden tab', () => {
  it('asks nothing for ten minutes, and once when it shows', async () => {
    const { hidden, hide } = tab();
    const fetch = server(akim);
    await openSession({ basePath: '/', fetch, onFailure: vi.fn(), hidden });
    hide(true);
    await pass(10 * SESSION_PERIOD_MS);
    expect(fetch).toHaveBeenCalledTimes(1);
    hide(false);
    expect(fetch).toHaveBeenCalledTimes(2);
    await pass(SESSION_PERIOD_MS - 1);
    expect(fetch).toHaveBeenCalledTimes(2);
    await pass(1);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('that slept past its minute asks once when it shows, before its timer', async () => {
    const { hidden, hide } = tab();
    const fetch = server(akim);
    await openSession({ basePath: '/', fetch, onFailure: vi.fn(), hidden });
    hide(true);
    // The time goes on during a sleep, the timers do not.
    vi.setSystemTime(Date.now() + SESSION_PERIOD_MS);
    hide(false);
    expect(fetch).toHaveBeenCalledTimes(2);
    await pass(SESSION_PERIOD_MS - 1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('that shows again within the minute waits for its end', async () => {
    const { hidden, hide } = tab();
    const fetch = server(akim);
    await openSession({ basePath: '/', fetch, onFailure: vi.fn(), hidden });
    hide(true);
    await pass(SESSION_PERIOD_MS / 2);
    hide(false);
    expect(fetch).toHaveBeenCalledTimes(1);
    await pass(SESSION_PERIOD_MS / 2);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('too many failed logins', () => {
  const sentence = (seconds: number) =>
    `Too many failed logins from 192.0.2.10, try again in ${seconds} seconds`;
  const limited = (seconds: number) => () =>
    new Response(JSON.stringify({ error: sentence(seconds) }), {
      status: 429,
      headers: { 'Retry-After': `${seconds}` },
    });
  /** A block told now, to end in `seconds`. */
  const block = (seconds: number) => ({
    reason: 'Too many failed logins from 192.0.2.10',
    until: Date.now() + seconds * 1000,
  });
  const open = (fetch: typeof globalThis.fetch, hidden = SHOWN, onFailure = vi.fn()) =>
    openSession({ basePath: '/', fetch, onFailure, hidden });

  it('are told as BBUI says them before the first answer', async () => {
    const onFailure = vi.fn();
    const [first, second] = [block(8), block(5 + 3)];
    const opening = open(server(limited(8), limited(3), bad, akim), SHOWN, onFailure);
    await pass(15_000);
    expect(onFailure.mock.calls).toEqual([[first], [second], []]);
    // The same one, for the page to say the same time.
    expect(onFailure.mock.calls[1]![0]).toBe(onFailure.mock.calls[0]![0]);
    expect((await opening).blocked()).toBeNull();
  });

  it('keep who is logged in, and end when BBUI accepts the login again', async () => {
    const fetch = server(akim, limited(90), limited(30), akim);
    const session = await open(fetch);
    const heard = vi.fn();
    session.subscribe(heard);
    await pass(SESSION_PERIOD_MS);
    const told = session.blocked();
    expect(told).toEqual(block(90));
    expect(session.refused()).toBe(false);
    expect(session.get()).toEqual({ user: 'akim', role: 'viewer' });
    // A minute at most, in case it ends before. The same end: nobody is told anything.
    await pass(60_000);
    expect(session.blocked()).toBe(told);
    await pass(29_999);
    expect(fetch).toHaveBeenCalledTimes(3);
    await pass(1);
    expect(session.blocked()).toBeNull();
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('move their end when BBUI gives another one, but not for the second it rounds up', async () => {
    const session = await open(server(akim));
    const heard = vi.fn();
    session.block(sentence(40), 40);
    session.subscribe(heard);
    const told = session.blocked();
    await pass(10_500);
    session.block(sentence(30), 30);
    expect(session.blocked()).toBe(told);
    expect(heard).not.toHaveBeenCalled();
    session.block(sentence(300), 300);
    expect(session.blocked()).toEqual(block(300));
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('may come from another read, whose time is waited for', async () => {
    const fetch = server(akim);
    const session = await open(fetch);
    session.block(sentence(20), 20);
    expect(session.blocked()).toEqual(block(20));
    await pass(19_999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(session.blocked()).toBeNull();
    await pass(SESSION_PERIOD_MS);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('end in a hidden tab too, which goes on with its alerts', async () => {
    const { hidden, hide } = tab();
    const session = await open(server(akim), hidden);
    session.block(sentence(20), 20);
    hide(true);
    await pass(20_000);
    expect(session.blocked()).toBeNull();
  });

  it('change nothing once the login is refused', async () => {
    const fetch = server(akim);
    const session = await open(fetch);
    session.refuse();
    session.block(sentence(20), 20);
    await pass(10 * SESSION_PERIOD_MS);
    expect(session.blocked()).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('put off the question that was due, and the one that a hidden tab owed', async () => {
    const { hidden, hide } = tab();
    const fetch = server(akim);
    const session = await open(fetch, hidden);
    await pass(40_000);
    session.block(sentence(50), 50);
    await pass(49_999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    hide(true);
    await pass(SESSION_PERIOD_MS);
    session.block(sentence(50), 50);
    hide(false);
    await pass(49_999);
    expect(fetch).toHaveBeenCalledTimes(2);
    await pass(1);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('leave no question of their own when they come while /me is asked', async () => {
    let answer = (_: Response) => {};
    const fetch = vi.fn(() => Promise.resolve(akim()));
    const session = await open(fetch as unknown as typeof globalThis.fetch);
    fetch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await pass(SESSION_PERIOD_MS);
    session.block(sentence(20), 20);
    await pass(5_000);
    answer(akim());
    await pass(0);
    expect(session.blocked()).toBeNull();
    await pass(SESSION_PERIOD_MS - 1);
    expect(fetch).toHaveBeenCalledTimes(2);
    await pass(1);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
