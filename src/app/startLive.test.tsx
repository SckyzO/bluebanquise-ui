import { act, fireEvent, screen, within } from '@testing-library/react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIVE_DEFAULTS, type Config } from '../config';
import { NOT_READ } from '../pages/fixtures/livePage';
import type { Blockage } from './blockage';
import { start } from './start';
import { startLive } from './startLive';
import type { Started } from './started';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

let root: Root;
/** What the server answers for each path; a test changes it as it goes. */
let answers: Record<string, () => Response>;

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
  vi.stubGlobal('XMLHttpRequest', LogOutRequest);
  vi.stubGlobal(
    'fetch',
    // The tools of the site do not answer, unless a test says so.
    vi.fn((path: string) =>
      Promise.resolve((answers[path.split('?')[0]!] ?? (() => json({ error: 'No answer' }, 502)))())
    )
  );
});
afterEach(() => {
  reactEnv.IS_REACT_ACT_ENVIRONMENT = true;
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
      expect(started.director).toBeNull();
      expect(started.missing).toEqual(NOT_READ);
      expect(started.session?.get()).toEqual({ user: 'akim', role: 'viewer' });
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
