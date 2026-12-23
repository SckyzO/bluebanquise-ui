import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginRefused, openSession, SESSION_PERIOD_MS } from './session';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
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
    void openSession({ basePath: '/webui/bbui/', fetch, onFailure }).then(opened);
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
    const session = await openSession({ basePath: '/', fetch, onFailure: vi.fn() });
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
    const session = await openSession({ basePath: '/', fetch, onFailure });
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
    const opening = openSession({ basePath: '/', fetch, onFailure });
    await pass(5_000);
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect((await opening).get().user).toBe('akim');
  });

  it('asks nothing more once the first login is refused', async () => {
    const fetch = server(bad, refused);
    const onFailure = vi.fn();
    const opening = openSession({ basePath: '/', fetch, onFailure });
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
    const session = await openSession({ basePath: '/', fetch, onFailure: vi.fn() });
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
    const opening = openSession({ basePath: '/', fetch, onFailure });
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
    void openSession({ basePath: '/', fetch, onFailure: vi.fn() });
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
