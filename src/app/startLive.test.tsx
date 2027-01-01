import { act, fireEvent, renderHook, screen, within } from '@testing-library/react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStoreQueue } from '../components/useStoreWrite';
import { LIVE_DEFAULTS, type Config } from '../config';
import { CAN_ALL } from '../data/fixtures/can';
import type { DataSource } from '../data/source';
import { createLiveSource } from '../live';
import { LOG_OUT_WAIT_MS } from '../live/writes';
import type { Blockage } from './blockage';
import { RoleContext, roleValue } from './role';
import { start } from './start';
import { startLive } from './startLive';
import type { Started } from './started';

vi.mock('../live', { spy: true });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

let root: Root;
/** What the server answers for each path; a test changes it as it goes. */
let answers: Record<string, (init?: RequestInit) => Response | Promise<Response>>;
/** The end of the requests that a test holds, and the start of those of Log out, in turn. */
let log: string[];

/** What the browser gives the request of Log out: a status and a body, or 0 for no answer. */
let loggedOut: { status: number; response: unknown };
/** The requests of Log out, each with what it was sent with; `end` answers it. */
let logOuts: { sent: unknown[]; end: () => void }[];
class LogOutRequest {
  status = 0;
  response: unknown = null;
  responseType = '';
  timeout = 0;
  onloadend = () => {};
  sent: unknown[] = [];
  open(...args: unknown[]) {
    this.sent.push(...args);
  }
  setRequestHeader(...header: string[]) {
    this.sent.push(header);
  }
  send() {
    const end = () => {
      Object.assign(this, loggedOut);
      this.onloadend();
    };
    log.push('log out');
    logOuts.push({ sent: [...this.sent, this.responseType, this.timeout], end });
  }
}

const never = () => Promise.reject(new Error('the demo has no place on a live site'));
type Load = (
  config: () => Promise<Config>,
  onFailure: (blocked?: Blockage) => void
) => Promise<Started>;
const config = () => Promise.resolve(LIVE_DEFAULTS);
const live = (load: Load = (config, onFailure) => startLive('/', config, onFailure)) =>
  void start(root, '/', 'live', { demo: never, live: load });
// The page draws itself when an answer comes, as in the browser: no act() around it.
const reactEnv = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };

beforeEach(() => {
  reactEnv.IS_REACT_ACT_ENVIRONMENT = false;
  vi.useFakeTimers({ shouldAdvanceTime: true, now: Date.parse('2026-12-23T10:00:00Z') });
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  answers = {
    '/config.json': () => json({ clusterName: 'zephyr' }),
    '/api/v1/me': () => json({ user: 'akim', role: 'viewer' }),
  };
  loggedOut = { status: 200, response: { message: 'Logged out' } };
  logOuts = [];
  log = [];
  vi.stubGlobal('XMLHttpRequest', LogOutRequest);
  vi.stubGlobal(
    'fetch',
    // The tools of the site do not answer, unless a test says so.
    vi.fn((path: string, init?: RequestInit) =>
      Promise.resolve(
        (answers[path.split('?')[0]!] ?? (() => json({ error: 'No answer' }, 502)))(init)
      )
    )
  );
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  document.title = '';
  window.history.replaceState(null, '', '/');
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const sidebar = () => screen.findByRole('navigation', { name: 'Main navigation' });

describe('a live site that starts', () => {
  it.each([
    ['local', /^BBUI tries again by itself at \d\d:\d\d\.$/],
    ['utc', /^BBUI tries again by itself at \d\d:\d\d UTC\.$/],
  ])(
    'says that too many logins failed, with the time in the zone kept (%s), then starts by itself',
    async (times, hint) => {
      localStorage.setItem('bbui.preferences', JSON.stringify({ times }));
      const SENTENCE = 'Too many failed logins from 192.0.2.10, try again in 7 seconds';
      const { '/api/v1/me': accepted } = answers;
      answers['/api/v1/me'] = () =>
        new Response(JSON.stringify({ error: SENTENCE }), {
          status: 429,
          headers: { 'Retry-After': '7' },
        });
      live();
      expect(
        await screen.findByRole('heading', { name: 'Too many failed logins from 192.0.2.10.' })
      ).toBeInTheDocument();
      expect(screen.getByText(hint)).toBeInTheDocument();
      expect(screen.queryByText('BBUI does not answer')).not.toBeInTheDocument();
      answers['/api/v1/me'] = accepted!;
      await vi.advanceTimersByTimeAsync(5_000);
      expect(await sidebar()).toBeInTheDocument();
    }
  );

  it("asks Prometheus for the server's time from the first question, whatever the browser's clock", async () => {
    // The browser is 10 minutes late.
    const AHEAD_MS = 600_000;
    const dated = (body: unknown, status = 200) => {
      const response = json(body, status);
      response.headers.set('Date', new Date(Date.now() + AHEAD_MS).toUTCString());
      return response;
    };
    answers['/api/v1/me'] = () => dated({ user: 'akim', role: 'operator' });
    live();
    await sidebar();
    const ends = () =>
      vi
        .mocked(fetch)
        .mock.calls.map(([url]) => new URL(String(url), 'http://bbui'))
        .filter(({ pathname }) => pathname.startsWith('/relay/prometheus/api/v1/query'))
        .flatMap(({ searchParams: q }) => q.get('end') ?? q.get('time') ?? [])
        .map(Number);
    await vi.waitFor(() => expect(ends()).not.toHaveLength(0));
    // A chart ends on its last step: a few minutes before now, never 10.
    const now = (Date.now() + AHEAD_MS) / 1000;
    expect(Math.max(...ends().map((end) => Math.abs(now - end)))).toBeLessThan(AHEAD_MS / 2000);
  });

  it('shows the shell once the server has said who is logged in', async () => {
    live();
    expect(within(await sidebar()).getByText('zephyr')).toBeInTheDocument();
    expect(screen.queryByText('BBUI does not answer')).toBeNull();
    // Who is logged in, and that no source has answered yet.
    expect(screen.getByRole('button', { name: /akim/ })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent('No answer yet from the host list.');
  });

  it('reads from the page which optional tools the site has', async () => {
    const meta = document.createElement('meta');
    meta.name = 'bbui-tools';
    meta.content = 'loki';
    document.head.append(meta);
    try {
      const started = await startLive('/', config, vi.fn());
      expect([...started.tools]).toEqual(['loki']);
      expect(createLiveSource).toHaveBeenLastCalledWith(
        expect.objectContaining({ tools: started.tools })
      );
      expect(started.director).toBeNull();
      expect(started.session?.get()).toEqual({ user: 'akim', role: 'viewer' });
    } finally {
      meta.remove();
    }
  });

  it.each([
    ['yes', true],
    ['no', false],
  ])('reads from the page whether the site runs plans: %s', async (content, plans) => {
    const meta = document.createElement('meta');
    meta.name = 'bbui-plans';
    meta.content = content;
    document.head.append(meta);
    try {
      const { source } = await startLive('/', config, vi.fn());
      expect(source.can.plans).toBe(plans);
    } finally {
      meta.remove();
    }
  });

  it('says that BBUI does not answer, tries again, then shows the shell with no reload', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bad = () => json({ error: 'Bad gateway' }, 502);
    const { '/config.json': config, '/api/v1/me': me } = answers;
    answers = { '/config.json': bad, '/api/v1/me': bad };
    live();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'BBUI does not answer' })
    ).toBeVisible();
    const main = screen.getByRole('main');
    expect(main).toHaveTextContent(/^BBUI does not answerTrying again every 5 seconds\.$/);

    answers = { '/config.json': config!, '/api/v1/me': me! };
    await vi.advanceTimersByTimeAsync(5_000);
    // The configuration is asked again too: its first answer was the outage's.
    expect(within(await sidebar()).getByText('zephyr')).toBeInTheDocument();
    expect(screen.queryByText(/config\.json/)).toBeNull();
    expect(screen.queryByText('BBUI does not answer')).toBeNull();
  });

  it('reads the site by the configuration of the page, the second one after an outage', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { '/api/v1/me': me } = answers;
    const bad = () => json({ error: 'Bad gateway' }, 502);
    answers = { '/config.json': bad, '/api/v1/me': bad };
    let started: Started | undefined;
    live(async (config, onFailure) => (started = await startLive('/', config, onFailure)));
    await screen.findByRole('heading', { level: 1, name: 'BBUI does not answer' });
    answers = {
      '/config.json': () => json({ kpis: { clusterPower: 'site_power' } }),
      '/api/v1/me': me!,
    };
    await vi.advanceTimersByTimeAsync(5_000);
    await sidebar();
    vi.mocked(fetch).mockClear();
    const range = { metric: 'clusterPowerW', start: 0, end: 60_000, stepMs: 5_000 } as const;
    await expect(started!.source.queryRange(range)).rejects.toThrow('No answer');
    expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toContain(
      '/relay/prometheus/api/v1/query_range?query=site_power&start=5&end=60&step=5'
    );
  });

  it('says that the login is refused, and asks nothing more', async () => {
    answers['/api/v1/me'] = () => json({ error: 'Log in' }, 401);
    live();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Your login is no longer accepted.' })
    ).toBeVisible();
    expect(screen.getByRole('main')).toHaveTextContent(
      /^Your login is no longer accepted\.Reload the page to sign in again\.$/
    );
    const asked = vi.mocked(fetch).mock.calls.length;
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fetch).toHaveBeenCalledTimes(asked);
  });

  it('asks who is logged in again only while the tab shows', async () => {
    let visibility = 'hidden';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });
    try {
      await startLive('/', config, vi.fn());
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(fetch).toHaveBeenCalledTimes(1);
      visibility = 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      Reflect.deleteProperty(document, 'visibilityState');
    }
  });

  it('suggests a reload when its module cannot be loaded, and never shows the demo', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const gone = new TypeError('Failed to fetch dynamically imported module');
    live(() => Promise.reject(gone));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'BBUI does not answer' })
    ).toBeVisible();
    expect(screen.getByRole('main')).toHaveTextContent(/Reload the page to try again\.$/);
    expect(error).toHaveBeenCalledWith(gone);
    expect(screen.queryByRole('navigation')).toBeNull();
  });
});

describe('Log out', () => {
  const click = async () => {
    fireEvent.click(await screen.findByRole('button', { name: /akim/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Log out' }));
  };

  it('asks as the packs do, once, with nothing else on its way', async () => {
    live();
    await sidebar();
    vi.mocked(fetch).mockClear();
    await click();
    await click();
    await vi.advanceTimersByTimeAsync(9_000);
    expect(logOuts.map(({ sent }) => sent)).toEqual([
      ['GET', '/', true, 'logout', 'logout', ['X-BlueBanquise-Logout', '1'], 'json', 10_000],
    ]);
    expect(fetch).not.toHaveBeenCalled();
    // Until the browser has forgotten the login, the app stays.
    expect(await sidebar()).toBeInTheDocument();
    expect(screen.queryByText(/does not answer/)).toBeNull();
  });

  it('says that it is under way from the click until the page that takes its place', async () => {
    live();
    await sidebar();
    const regions = screen.getAllByRole('status');
    expect(screen.queryByText('Logging out…')).toBeNull();
    await click();
    const line = await screen.findByText('Logging out…');
    // There before the text: a screen reader hears what changes in a region it knows.
    expect(regions).toContain(line.closest('[role="status"]'));
    await click();
    await vi.advanceTimersByTimeAsync(9_000);
    expect(screen.getByText('Logging out…')).toBe(line);
    expect(logOuts).toHaveLength(1);
    logOuts[0]!.end();
    await screen.findByRole('heading', { name: 'You are logged out' });
    expect(screen.queryByText('Logging out…')).toBeNull();
  });

  it('then shows a page of its own, where nothing is asked any more', async () => {
    window.history.replaceState(null, '', '/hosts?state=error');
    live();
    await sidebar();
    await click();
    vi.mocked(fetch).mockClear();
    const said: (string | null)[] = [];
    const watch = new MutationObserver(() => said.push(document.body.textContent));
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    logOuts[0]!.end();
    const title = await screen.findByRole('heading', { level: 1, name: 'You are logged out' });
    watch.disconnect();
    expect(title).toHaveFocus();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(document.body).not.toHaveTextContent('zephyr');
    expect(screen.getByRole('button', { name: 'Log in' })).toBeInTheDocument();
    expect(document.title).toBe('Logged out');
    expect(said.join()).not.toContain('no longer accepted');
    // "Log in" loads the page where the reader was.
    expect(window.location.pathname + window.location.search).toBe('/hosts?state=error');
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fetch).not.toHaveBeenCalled();
    // Neither the session nor the source goes on behind the page.
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['no answer comes', { status: 0, response: null }],
    ['the server fails', { status: 502, response: { error: 'Bad gateway' } }],
    ['the page came back, so for the login of the reader', { status: 200, response: null }],
    ['an error says the words', { status: 502, response: { message: 'Logged out' } }],
  ])('does not claim it when %s, and asks nothing more', async (_, given) => {
    loggedOut = given;
    live();
    await sidebar();
    await click();
    vi.mocked(fetch).mockClear();
    logOuts[0]!.end();
    const title = await screen.findByRole('heading', { name: 'Log out was not confirmed' });
    expect(title).toHaveFocus();
    expect(screen.getByRole('main')).toHaveTextContent('this browser may still have your login');
    expect(screen.getByRole('button', { name: 'Back to BBUI' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(document.title).toBe('Log out not confirmed');
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('Log out, with the store', () => {
  const LINE = 'Your last change may not have been saved. Check it after you log in again.';
  const USER = 'akim';

  /** Holds the requests to a path of the API. The function it gives answers the last one. */
  function hold(path: string) {
    let answer!: (response: Response) => void;
    answers[`/api/v1/${path}`] = (init) =>
      new Promise((resolve, reject) => {
        let isOver = false;
        const end = (how: string) => {
          if (!isOver) log.push(`${path} ${how}`);
          isOver = true;
        };
        init!.signal!.addEventListener('abort', () => {
          end('cut');
          reject(init!.signal!.reason as Error);
        });
        answer = (response) => {
          end('answered');
          resolve(response);
        };
      });
    return async (response: Response) => {
      answer(response);
      await vi.advanceTimersByTimeAsync(0);
    };
  }
  const asked = (path: string) =>
    vi.mocked(fetch).mock.calls.filter(([url]) => (url as string).startsWith(`/api/v1/${path}`));

  /** The page of an operator, its source, and Log out, one click away. */
  async function opened() {
    answers['/api/v1/me'] = () => json({ user: USER, role: 'operator' });
    live();
    await sidebar();
    const source = vi.mocked(createLiveSource).mock.results.at(-1)!.value as DataSource;
    fireEvent.click(await screen.findByRole('button', { name: /akim/ }));
    const item = await screen.findByRole('menuitem', { name: 'Log out' });
    return { source, logOut: () => fireEvent.click(item) };
  }
  /** Ends the request of Log out, and gives the text of the page that comes. */
  async function pageAfter() {
    logOuts[0]!.end();
    await screen.findByRole('heading', { level: 1, name: 'You are logged out' });
    return screen.getByRole('main').textContent;
  }
  const addNote = ({ store }: DataSource) => {
    const settled = vi.fn();
    store.addNote(['c001'], 'Fan', USER).then(settled, settled);
    return settled;
  };

  it('lets a write under way end first, and cuts the reads at once', async () => {
    const answer = hold('notes');
    hold('board');
    const { source, logOut } = await opened();
    addNote(source);
    logOut();
    expect(log).toEqual(['board cut']);
    expect(await screen.findByText('Logging out…')).toBeInTheDocument();
    await vi.advanceTimersByTimeAsync(LOG_OUT_WAIT_MS - 1_000);
    expect(log).toEqual(['board cut']);
    await answer(json({ id: 'n-1' }, 201));
    // The board that follows the write is not waited for, nor sent.
    expect(log).toEqual(['board cut', 'notes answered', 'log out']);
    expect(asked('board')).toHaveLength(1);
    expect(await pageAfter()).not.toContain(LINE);
  });

  it('says that a write refused meanwhile may not be saved', async () => {
    const answer = hold('notes');
    const { source, logOut } = await opened();
    addNote(source);
    logOut();
    await answer(json({ error: 'No such node' }, 404));
    expect(log).toEqual(['notes answered', 'log out']);
    expect(await pageAfter()).toContain(LINE);
  });

  it('waits for each of the writes under way, and says when one was not saved', async () => {
    const [refuse, save] = [hold('claims'), hold('notes')];
    const { source, logOut } = await opened();
    const settled = vi.fn();
    source.store.claim(['c001'], USER, false).then(settled, settled);
    addNote(source);
    logOut();
    await refuse(json({ error: 'Taken' }, 409));
    expect(logOuts).toEqual([]);
    await save(json({ id: 'n-1' }, 201));
    expect(logOuts).toHaveLength(1);
    expect(await pageAfter()).toContain(LINE);
    // The last page says it, and no other.
    expect(settled).not.toHaveBeenCalled();
  });

  it('cuts a write after 5 s, before the login is forgotten, and only the last page says so', async () => {
    hold('notes');
    const { source, logOut } = await opened();
    const settled = addNote(source);
    logOut();
    logOut();
    await vi.advanceTimersByTimeAsync(LOG_OUT_WAIT_MS - 1_000);
    expect(log).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(log).toEqual(['notes cut', 'log out']);
    // Past the time limit of the write.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(settled).not.toHaveBeenCalled();
    expect(await pageAfter()).toContain(LINE);
    expect(log).toEqual(['notes cut', 'log out']);
  });

  it('cuts a write whose answer never ends', async () => {
    answers['/api/v1/notes'] = (init) => {
      const body = new ReadableStream({
        start(out) {
          init!.signal!.addEventListener('abort', () => {
            log.push('notes cut');
            out.error(init!.signal!.reason);
          });
        },
      });
      return new Response(body, { status: 201 });
    };
    const { source, logOut } = await opened();
    const settled = addNote(source);
    logOut();
    await vi.advanceTimersByTimeAsync(LOG_OUT_WAIT_MS - 1_000);
    expect(log).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(log).toEqual(['notes cut', 'log out']);
    expect(settled).not.toHaveBeenCalled();
    expect(await pageAfter()).toContain(LINE);
  });

  it('cuts two writes together, then sends one request', async () => {
    hold('claims');
    hold('notes');
    const { source, logOut } = await opened();
    void source.store.claim(['c001'], USER, false);
    addNote(source);
    logOut();
    await vi.advanceTimersByTimeAsync(LOG_OUT_WAIT_MS);
    expect(log).toEqual(['claims cut', 'notes cut', 'log out']);
    expect(await pageAfter()).toContain(LINE);
  });

  it.each([
    ['with no clear answer', 502],
    ['in conflict', 409],
  ])('says it of a write %s that the reader has not heard of yet', async (_, status) => {
    const answer = hold('notes');
    const { source, logOut } = await opened();
    hold('board');
    const settled = addNote(source);
    await answer(json({ error: 'No' }, status));
    // The page waits for the board to say it.
    expect(settled).not.toHaveBeenCalled();
    logOut();
    expect(logOuts).toHaveLength(1);
    // Nor does the page that is about to go, once it has waited for the board.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(settled).not.toHaveBeenCalled();
    expect(await pageAfter()).toContain(LINE);
  });

  /** Two notes through the queue of the pages: the second waits for the first. */
  function queueTwo({ store }: DataSource) {
    const role = roleValue({ user: USER, role: 'operator' }, CAN_ALL, () => {});
    const { result } = renderHook(() => useStoreQueue(), {
      wrapper: ({ children }) => <RoleContext value={role}>{children}</RoleContext>,
    });
    for (const text of ['Fan', 'Disk']) {
      void result.current(
        text,
        () => null,
        () => store.addNote(['c001'], text, USER)
      );
    }
  }

  it.each([
    ['is answered after the click', false],
    ['waits for the board at the click', true],
  ])('says it of a write queued behind one that %s, and never sends it', async (_, isAnswered) => {
    const answer = hold('notes');
    hold('board');
    const { source, logOut } = await opened();
    queueTwo(source);
    await vi.advanceTimersByTimeAsync(0);
    const save = () => answer(json({ id: 'n-1' }, 201));
    if (isAnswered) await save();
    logOut();
    if (!isAnswered) await save();
    await vi.advanceTimersByTimeAsync(0);
    expect(logOuts).toHaveLength(1);
    expect(await pageAfter()).toContain(LINE);
    expect(asked('notes')).toHaveLength(1);
  });

  it('waits for nothing when no write is under way', async () => {
    const answer = hold('notes');
    const { source, logOut } = await opened();
    addNote(source);
    await answer(json({ error: 'No such node' }, 404));
    logOut();
    // In the turn of the click.
    expect(logOuts).toHaveLength(1);
    // The reader was told of this one.
    expect(await pageAfter()).not.toContain(LINE);
  });

  it('takes a first-seen report and a search for no write', async () => {
    hold('first-seen');
    hold('journal/search');
    const { source, logOut } = await opened();
    void source.store.reportFirstSeen(Date.now(), ['c001|k']);
    const query = { text: 'fan', chip: null, hosts: [], by: null, plan: null };
    const page = { since: 0, offset: 0, limit: 25 };
    source.queryJournal({ ...query, ...page }).catch(() => {});
    await vi.advanceTimersByTimeAsync(0);
    logOut();
    expect(log).toEqual(['first-seen cut', 'journal/search cut', 'log out']);
    expect(await pageAfter()).not.toContain(LINE);
  });

  it('sends no write asked after the click, and says that it may not be saved', async () => {
    const { source, logOut } = await opened();
    logOut();
    const settled = addNote(source);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked('notes')).toEqual([]);
    expect(settled).not.toHaveBeenCalled();
    expect(await pageAfter()).toContain(LINE);
  });
});
