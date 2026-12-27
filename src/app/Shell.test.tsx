import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, LIVE_DEFAULTS } from '../config';
import { CAN_NOTHING } from '../data/fixtures/can';
import { DataSourceProvider } from '../data/source';
import { createLiveSource } from '../live';
import { browserClock } from '../live/clock';
import type { Http } from '../live/http';
import { createWrites } from '../live/writes';
import { createSimulatorSource } from '../sim';
import { App } from './App';
import { saveOverrides } from './configOverrides';
import { DirectorProvider } from './directorContext';
import type { OptionalTool } from './mode';
import { DEFAULT_PREFERENCES } from './preferences';
import { routes } from './routes';
import type { Me, Session } from './session';
import { MissingContext, ToolsContext, type SitePart } from './site';

// jsdom has no scrollIntoView, which the tab list calls: give it one, and take it away after.
const realScrollIntoView = Element.prototype.scrollIntoView;
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  Element.prototype.scrollIntoView = realScrollIntoView;
  localStorage.clear();
});

const router = (path: string) => createMemoryRouter(routes, { initialEntries: [path] });

const AKIM: Me = { user: 'akim', role: 'viewer' };
const JDOE: Me = { user: 'jdoe', role: 'operator' };
const ALICE: Me = { user: 'alice', role: 'admin' };
const PARTS: SitePart[] = ['loki', 'slurmrestd'];

/**
 * The app as a live site starts it: nothing connected yet. `login` changes who is logged in, and
 * `refuse` has the site refuse the login.
 */
function live(
  me: Me,
  path = '/',
  tools: OptionalTool[] = ['loki', 'slurmrestd'],
  warning: string | null = null
) {
  let current = me;
  let refused = false;
  const listeners = new Set<() => void>();
  const session: Session = {
    get: () => current,
    refused: () => refused,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    refuse: () => {},
    blocked: () => null,
    block: () => {},
    check: () => Promise.resolve('accepted'),
  };
  const opened = router(path);
  // No source has answered yet.
  const json = () => new Promise<never>(() => {});
  const send = vi.fn<Http['send']>(json);
  const source = createLiveSource({
    basePath: '/',
    config: LIVE_DEFAULTS,
    session,
    http: { json, send, writes: createWrites({ send, clock: browserClock }) },
    clock: browserClock,
    now: browserClock.now,
    hidden: { now: () => false, subscribe: () => () => {} },
  });
  render(
    <DataSourceProvider source={source}>
      <DirectorProvider director={null}>
        <MissingContext value={PARTS}>
          <ToolsContext value={new Set(tools)}>
            <App router={opened} loaded={{ config: LIVE_DEFAULTS, warning }} session={session} />
          </ToolsContext>
        </MissingContext>
      </DirectorProvider>
    </DataSourceProvider>
  );
  return {
    path: () => opened.state.location.pathname,
    /** What was sent to BBUI's store, but for its reads. */
    written: () => send.mock.calls.filter(([, { method }]) => method !== 'GET').map(([to]) => to),
    login: (next: Me) =>
      act(() => {
        current = next;
        for (const listener of listeners) listener();
      }),
    refuse: () =>
      act(() => {
        refused = true;
        for (const listener of listeners) listener();
      }),
  };
}

const sidebar = () => within(screen.getByRole('navigation', { name: 'Main navigation' }));
// The brand and the watch list's "No host data yet" (nothing has answered here) are links too.
const pages = () =>
  sidebar()
    .getAllByRole('link')
    .map((link) => link.textContent)
    .filter((name) => !name.includes('BlueBanquise') && name !== 'No host data yet');
const main = () => screen.getByRole('main');
const openMenu = (user: string) => {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(user) }));
  return screen.getByRole('menu');
};
const openPalette = () => {
  fireEvent.click(screen.getByRole('button', { name: /Search pages and hosts/ }));
  return screen.getAllByRole('option').map((option) => option.textContent);
};
const press = (key: string) => fireEvent.keyDown(document.body, { key });

describe('the Shell and the store', () => {
  it('reports the first-seen times to the simulated store', () => {
    const source = createSimulatorSource();
    const report = vi.spyOn(source.store, 'reportFirstSeen');
    render(
      <DataSourceProvider source={source}>
        <DirectorProvider director={source.director}>
          <App router={router('/profile')} loaded={{ config: DEFAULT_CONFIG, warning: null }} />
        </DirectorProvider>
      </DataSourceProvider>
    );
    expect(report).toHaveBeenCalled();
  });

  it.each([
    ['reports them with no Director, for an operator on a source with a store', false, true, true],
    ['reports nothing on a source without a store, with a Director', true, false, false],
    ['reports nothing on a source without a store, with none', false, false, false],
  ])('%s', (_, withDirector, store, reported) => {
    const real = createSimulatorSource();
    const reportFirstSeen = vi.fn(() => Promise.resolve());
    const source = {
      ...real,
      can: { ...CAN_NOTHING, store },
      store: { ...real.store, reportFirstSeen },
    };
    const session: Session = {
      get: () => JDOE,
      refused: () => false,
      subscribe: () => () => {},
      refuse: () => {},
      blocked: () => null,
      block: () => {},
      check: () => Promise.resolve('accepted'),
    };
    render(
      <DataSourceProvider source={source}>
        <DirectorProvider director={withDirector ? real.director : null}>
          <App
            router={router('/profile')}
            loaded={{ config: DEFAULT_CONFIG, warning: null }}
            session={session}
          />
        </DirectorProvider>
      </DataSourceProvider>
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeInTheDocument();
    expect(reportFirstSeen.mock.calls.length > 0).toBe(reported);
  });

  // What Profile sets stays in the browser.
  it.each(['account', 'appearance', 'preferences', 'node-map', 'saved-filters', 'browser-data'])(
    'writes nothing on its own on a live site, on the %s tab of Profile',
    (tab) => {
      const { written } = live(JDOE, `/profile?tab=${tab}`);
      expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeInTheDocument();
      expect(screen.getByRole('tabpanel')).not.toBeEmptyDOMElement();
      // The report of what a page shows alone, which every page of an operator sends.
      expect(new Set(written())).toEqual(new Set(['first-seen']));
    }
  );
});

describe('the Shell of a live site', () => {
  it('says who is logged in and what Log out does, with no role to switch', () => {
    live(AKIM);
    const menu = openMenu('akim');
    expect(menu).toHaveTextContent(
      /akimviewerSigned in as akim \(viewer\)Log out also logs you out of the packs\.Profile$/
    );
    expect(within(menu).getByText('viewer')).toBeInTheDocument();
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(1);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Profile' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeInTheDocument();
  });

  it('has nothing of the demo', () => {
    live(JDOE, '/?director=1');
    expect(screen.queryByText('Simulated cluster')).toBeNull();
    fireEvent.keyDown(document.body, { key: 'D', shiftKey: true });
    expect(screen.queryByText(/Director/)).toBeNull();
    expect(screen.getByText('Cluster')).toBeInTheDocument();
  });

  it('shows akim the pages of a viewer', () => {
    live(AKIM);
    expect(pages()).toEqual(['Overview', 'Operations', 'Hosts', 'Alerts']);
  });

  it('follows a role that the site changes', () => {
    const { login } = live(AKIM, '/slurm');
    expect(main()).toHaveTextContent('Slurm pages need the operator level');
    login({ user: 'akim', role: 'operator' });
    expect(pages()).toEqual(['Overview', 'Operations', 'Hosts', 'Slurm', 'Alerts', 'Logs']);
    expect(within(main()).getByRole('heading', { level: 1, name: 'Slurm' })).toBeVisible();
    expect(within(openMenu('akim')).getByText('operator')).toBeInTheDocument();
  });

  it('locks the page of an operator whom the site makes a viewer', () => {
    const { login } = live(JDOE, '/slurm');
    expect(pages()).toEqual(['Overview', 'Operations', 'Hosts', 'Slurm', 'Alerts', 'Logs']);
    expect(within(main()).getByRole('heading', { level: 1, name: 'Slurm' })).toBeVisible();
    login({ user: 'jdoe', role: 'viewer' });
    expect(pages()).toEqual(['Overview', 'Operations', 'Hosts', 'Alerts']);
    expect(main()).toHaveTextContent('Slurm pages need the operator level');
    expect(main()).not.toHaveTextContent('This page needs the Slurm pack.');
  });

  it('says in a banner that the login is refused, and leaves the rest as it was', () => {
    const { refuse } = live(JDOE, '/slurm');
    expect(screen.queryByRole('alert')).toBeNull();
    const before = { pages: pages(), main: main().textContent };
    refuse();
    const banner = within(main()).getByRole('alert');
    expect(banner).toHaveTextContent(
      /^Your login is no longer accepted\. Reload the page to sign in again\.$/
    );
    expect(pages()).toEqual(before.pages);
    expect(main()).toHaveTextContent(`${banner.textContent}${before.main}`);
    expect(screen.getByRole('button', { name: /jdoe/ })).toBeInTheDocument();
  });

  it('puts the banner of the sources under the one of the configuration', () => {
    const { refuse } = live(JDOE, '/', undefined, 'config.json could not be read');
    refuse();
    expect(
      within(main())
        .getAllByRole('alert')
        .map((banner) => banner.textContent)
    ).toEqual([
      'config.json could not be read',
      'Your login is no longer accepted. Reload the page to sign in again.',
    ]);
  });

  it('does not say that all is well in the bell before Alertmanager has answered', () => {
    live(JDOE);
    fireEvent.click(screen.getByRole('button', { name: /notifications/i }));
    const panel = screen.getByRole('dialog', { name: 'Notifications' });
    expect(panel).toHaveTextContent('No data yetNo answer yet from Alertmanager.');
    expect(panel).not.toHaveTextContent('No notification');
  });

  it('ignores what a demo saved in the browser over the configuration', () => {
    saveOverrides({ clusterName: 'atlas', links: { grafana: 'http://mg1:3000/d/bb-node/node' } });
    live(JDOE);
    expect(sidebar().getByText('Cluster')).toBeInTheDocument();
    expect(sidebar().queryByText('atlas')).toBeNull();
    expect(sidebar().queryByText('Tools')).toBeNull();
  });
});

describe('a page whose source is not connected yet', () => {
  it('/logs says what it waits for, under its heading', () => {
    live(JDOE, '/logs');
    expect(within(main()).getByRole('heading')).toHaveTextContent('Logs');
    expect(within(main()).getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(main()).toHaveTextContent(
      'Not connected yetThis page needs Loki. It comes with a next version.'
    );
  });

  it.each([
    ['/slurm', 'Slurm pages need the operator level'],
    ['/logs', 'Logs need the operator level'],
    ['/hosts/c017', 'Host pages need the operator level'],
  ])('%s tells a viewer that the level is missing', (path, title) => {
    live(AKIM, path);
    expect(main()).toHaveTextContent(title);
    expect(main()).toHaveTextContent("Your role is set in the site's users file.");
    expect(main()).not.toHaveTextContent('Not connected yet');
  });
});

describe('a site with no Loki', () => {
  const noLoki = (me: Me, path?: string) => live(me, path, ['slurmrestd']);
  const save = () =>
    localStorage.setItem(
      'bbui.preferences',
      JSON.stringify({
        ...DEFAULT_PREFERENCES,
        savedFilters: [
          { id: '1', page: 'alerts', name: 'Disk problems', search: 'q=disk', createdAt: 1 },
          { id: '2', page: 'logs', name: 'Boot errors', search: 'level=error', createdAt: 2 },
        ],
      })
    );

  it('has no Logs in the sidebar', () => {
    noLoki(JDOE);
    expect(pages()).toEqual(['Overview', 'Operations', 'Hosts', 'Slurm', 'Alerts']);
  });

  it('has neither Logs nor its saved filters in the palette', () => {
    save();
    noLoki(JDOE);
    const options = openPalette();
    expect(options.some((o) => o?.includes('Slurm'))).toBe(true);
    expect(options.some((o) => o?.includes('Disk problems'))).toBe(true);
    expect(options.filter((o) => /Logs|Boot errors/.test(o ?? ''))).toEqual([]);
  });

  it.each([JDOE, AKIM])('answers /logs with the Not found page ($role)', (me) => {
    noLoki(me, '/logs');
    expect(main()).toHaveTextContent('Page not found');
    expect(within(screen.getByRole('banner')).getByText('Not found')).toBeVisible();
  });

  it('g then l goes nowhere, and the help does not list it', async () => {
    const { path } = noLoki(JDOE);
    press('g');
    press('l');
    expect(path()).toBe('/');
    press('g');
    press('a');
    await waitFor(() => expect(path()).toBe('/alerts'));
    press('?');
    const help = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(help).toHaveTextContent('Go to Slurm');
    expect(help).not.toHaveTextContent('Go to Logs');
  });

  it('keeps a saved filter of Logs in Profile, to delete it, and does not open it', () => {
    save();
    noLoki(JDOE, '/profile?tab=saved-filters');
    expect(screen.getByRole('button', { name: 'Open Disk problems' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Open Boot errors' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete Boot errors' })).toBeEnabled();
    expect(screen.getByText('Not on this site')).toBeInTheDocument();
  });
});

describe('Settings on a live site', () => {
  it('is in the sidebar and in the palette of an admin, and opens from both', () => {
    const { path } = live(ALICE);
    fireEvent.click(sidebar().getByRole('link', { name: 'Settings' }));
    expect(path()).toBe('/settings');
    expect(within(main()).getByRole('heading', { level: 1 })).toHaveTextContent('Settings');
    expect(main()).toHaveTextContent("These settings come from the site's config.json.");
    fireEvent.click(sidebar().getByRole('link', { name: 'Overview' }));
    expect(path()).toBe('/');
    openPalette();
    fireEvent.click(screen.getByRole('option', { name: /Settings/ }));
    expect(path()).toBe('/settings');
  });

  it.each([JDOE, AKIM])('is in neither for the $role, whom its route sends to Profile', (me) => {
    const { path } = live(me, '/settings');
    expect(path()).toBe('/profile');
    expect(pages()).not.toContain('Settings');
    expect(openPalette().filter((o) => o?.includes('Settings'))).toEqual([]);
  });

  it('leaves the page of an admin whom the site makes an operator', () => {
    const { path, login } = live(ALICE, '/settings');
    login({ user: 'alice', role: 'operator' });
    expect(path()).toBe('/profile');
  });
});
