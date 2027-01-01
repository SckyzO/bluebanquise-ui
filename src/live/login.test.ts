// The reads and the session together: who asks what when a login is refused.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SECURITY_HEADERS } from '../../server/http/headers';
import { openSession } from '../app/session';
import { browserClock } from './clock';
import { createHttp, HUNG_WAIT_MS, READ_TIMEOUT_MS } from './http';
import { createPoller } from './poller';

const ME = '/webui/bbui/api/v1/me';
const ALERTS = '/webui/bbui/relay/prometheus/api/v1/alerts';
const SILENCES = '/webui/bbui/relay/alertmanager/api/v2/silences';
const HOSTS = '/webui/cluster/api/hosts';
const SLURM = '/webui/slurm/api/v1/summary';
const LONG = 600_000;
const RELAY_PERIOD = 15_000;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const refused = () => json({ error: 'Log in' }, 401);
const unchecked = () => json({ error: 'BBUI cannot check logins at the moment.' }, 503);
const isList = (body: unknown): body is unknown[] => Array.isArray(body);
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

type Answer = (signal: AbortSignal) => Response | Promise<Response>;
/** A request that never answers: only its signal ends it. */
const hang: Answer = (signal) =>
  new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason as Error));
  });

/** A site whose session has just opened. `asked` is what was asked since, in order. */
async function site() {
  const answers: Record<string, Answer> = {
    [ME]: () => json({ user: 'akim', role: 'viewer' }),
    [ALERTS]: () => json([]),
    [SILENCES]: () => json([]),
    [HOSTS]: () => json([]),
    [SLURM]: () => json([]),
  };
  const asked: string[] = [];
  const fetch = ((url: string, init: RequestInit) => {
    asked.push(url);
    return Promise.resolve(answers[url]!(init.signal!));
  }) as typeof globalThis.fetch;
  const session = await openSession({
    basePath: '/webui/bbui/',
    fetch,
    onFailure: vi.fn(),
    hidden: { now: () => false, subscribe: () => () => {} },
  });
  asked.length = 0;
  const http = createHttp({
    fetch,
    clock: browserClock,
    basePath: '/webui/bbui/',
    heard: vi.fn(),
    bbui: { answered: vi.fn(), failed: vi.fn(), onReturn: vi.fn() },
    login: session,
  });
  const poll = (url: string, periodMs: number) => {
    const read = (signal: AbortSignal) => http.json("The cluster's host list", url, isList, signal);
    const poller = createPoller({
      read,
      periodMs,
      clock: browserClock,
      now: Date.now,
      changed: vi.fn(),
    });
    poller.start();
    return poller;
  };
  return { answers, asked, session, poll };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the reads of a login', () => {
  it('stop everywhere at a 401 of the relay, with no request to /me', async () => {
    const { answers, asked, session, poll } = await site();
    const hosts = poll(HOSTS, LONG);
    await pass(0);
    asked.length = 0;
    answers[ALERTS] = refused;
    const alerts = poll(ALERTS, RELAY_PERIOD);
    await pass(0);
    expect(asked).toEqual([ALERTS]);
    expect(session.refused()).toBe(true);
    await pass(2 * LONG);
    hosts.refresh();
    alerts.refresh();
    await pass(LONG);
    expect(asked).toEqual([ALERTS]);
    expect(hosts.part()).toMatchObject({ data: [], failure: null });
    expect(alerts.part().failure).toBeNull();
  });

  it('ask the federator only once /me accepts the login', async () => {
    const { answers, asked, poll } = await site();
    const { [ME]: accepted } = answers;
    answers[ME] = unchecked;
    const hosts = poll(HOSTS, LONG);
    await pass(0);
    expect(asked).toEqual([ME]);
    expect(hosts.part().failure).toMatchObject({ kind: 'down', count: 1 });
    answers[ME] = accepted!;
    await pass(30_000);
    expect(asked).toEqual([ME, ME, HOSTS]);
    expect(hosts.part()).toMatchObject({ data: [], failure: null });
  });

  it('stop everywhere when /me refuses the login, and the federator gets nothing', async () => {
    const { answers, asked, session, poll } = await site();
    answers[ME] = refused;
    const hosts = poll(HOSTS, LONG);
    await pass(0);
    expect(session.refused()).toBe(true);
    expect(hosts.part().failure).toBeNull();
    await pass(2 * LONG);
    expect(asked).toEqual([ME]);
  });

  it('share one /me when two packs are asked together', async () => {
    const { asked, poll } = await site();
    poll(HOSTS, LONG);
    poll(SLURM, LONG);
    await pass(0);
    expect(asked).toEqual([ME, HOSTS, SLURM]);
  });

  // In flight, it is a read of the relay: only the refusal that the session remembers stops it,
  // while /me stops a read of the federator too.
  it.each<[string, string, string]>([
    ['waits on /me', HOSTS, ME],
    ['is in flight', SILENCES, SILENCES],
  ])('stop while another read %s, and nothing goes out after', async (_, url, held) => {
    const { answers, asked, session, poll } = await site();
    const answer = answers[held]!;
    let release = () => {};
    answers[held] = (signal) => new Promise((resolve) => (release = () => resolve(answer(signal))));
    const other = poll(url, RELAY_PERIOD);
    await pass(0);
    answers[ALERTS] = refused;
    poll(ALERTS, RELAY_PERIOD);
    await pass(0);
    expect(session.refused()).toBe(true);
    const before = [...asked];
    expect(before.at(-1)).toBe(ALERTS);
    release();
    await pass(LONG);
    other.refresh();
    await pass(LONG);
    expect(asked).toEqual(before);
    expect(other.part().failure).toBeNull();
  });

  it('leave a federator that hangs alone for 2 minutes, as its login window may be open', async () => {
    const { answers, asked, poll } = await site();
    answers[HOSTS] = hang;
    // BBUI answers meanwhile.
    answers[ALERTS] = () => new Response('[]', { headers: SECURITY_HEADERS });
    poll(ALERTS, RELAY_PERIOD);
    const hosts = poll(HOSTS, RELAY_PERIOD);
    const times = () => asked.filter((url) => url === HOSTS).length;
    await pass(READ_TIMEOUT_MS);
    expect(hosts.part().failure).toMatchObject({ kind: 'down', count: 2 });
    hosts.refresh();
    await pass(HUNG_WAIT_MS - 1);
    hosts.refresh();
    await pass(0);
    expect(times()).toBe(1);
    await pass(1);
    expect(times()).toBe(2);
  });

  it('leave a federator that refuses an accepted login alone for 10 minutes', async () => {
    const { answers, asked, session, poll } = await site();
    answers[HOSTS] = refused;
    const hosts = poll(HOSTS, RELAY_PERIOD);
    await pass(0);
    expect(hosts.part().failure).toMatchObject({
      kind: 'down',
      message: "The cluster's host list refused a login that BBUI accepts.",
    });
    expect(session.refused()).toBe(false);
    await pass(LONG - 1);
    hosts.refresh();
    await pass(0);
    expect(asked.filter((url) => url === HOSTS)).toHaveLength(1);
    await pass(1);
    expect(asked.filter((url) => url === HOSTS)).toHaveLength(2);
  });
});
