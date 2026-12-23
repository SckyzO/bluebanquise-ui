import { act, screen, within } from '@testing-library/react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { start } from './start';
import { startLive } from './startLive';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

let root: Root;
/** What the server answers for each path; a test changes it as it goes. */
let answers: Record<string, () => Response>;

const never = () => Promise.reject(new Error('the demo has no place on a live site'));
const live = (load = (onFailure: () => void) => startLive('/', onFailure)) =>
  void start(root, '/', 'live', { demo: never, live: load });
// The page draws itself when an answer comes, as in the browser: no act() around it.
const reactEnv = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };

beforeEach(() => {
  reactEnv.IS_REACT_ACT_ENVIRONMENT = false;
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  answers = {
    '/config.json': () => json({ clusterName: 'zephyr' }),
    '/api/v1/me': () => json({ user: 'akim', role: 'viewer' }),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn((path: string) => Promise.resolve(answers[path]!()))
  );
});
afterEach(() => {
  reactEnv.IS_REACT_ACT_ENVIRONMENT = true;
  act(() => root.unmount());
  document.body.replaceChildren();
  window.history.replaceState(null, '', '/');
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const sidebar = () => screen.findByRole('navigation', { name: 'Main navigation' });

describe('a live site that starts', () => {
  it('shows the shell once the server has said who is logged in', async () => {
    live();
    expect(within(await sidebar()).getByText('zephyr')).toBeInTheDocument();
    expect(screen.queryByText('BBUI does not answer')).toBeNull();
    // Who is logged in, and that no source is connected yet.
    expect(screen.getByRole('button', { name: /akim/ })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent('This page needs the Supervision pack.');
  });

  it('reads from the page which optional tools the site has', async () => {
    const meta = document.createElement('meta');
    meta.name = 'bbui-tools';
    meta.content = 'loki';
    document.head.append(meta);
    try {
      const started = await startLive('/', vi.fn());
      expect([...started.tools]).toEqual(['loki']);
      expect(started.director).toBeNull();
      expect(started.missing).toHaveLength(8);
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
      await startLive('/', vi.fn());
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
