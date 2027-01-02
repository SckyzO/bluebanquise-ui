import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, LIVE_DEFAULTS } from '../config';
import { DataSourceProvider } from '../data/source';
import { createSimulatorSource } from '../sim';
import { App } from './App';
import { DirectorProvider } from './directorContext';
import { routes } from './routes';

// The full icon set is about 2,500 modules (linkIcons.test.tsx loads it): one is enough here.
vi.mock('./lucideIcons.a-l', async () => {
  const { AArrowDown } = await import('lucide-react');
  return { default: { '/node_modules/lucide-react/dist/esm/icons/a-arrow-down.mjs': AArrowDown } };
});
vi.mock('./lucideIcons.m-z', () => ({ default: {} }));

// The demo's roles with no Director; `demo` renders with one. Shell.test.tsx renders a live site.
const renderAt = (path: string, config = DEFAULT_CONFIG, { demo = false } = {}) => {
  const source = createSimulatorSource();
  const app = (
    <App
      router={createMemoryRouter(routes, { initialEntries: [path] })}
      loaded={{ config, warning: null }}
    />
  );
  return render(
    <DataSourceProvider source={source}>
      {demo ? <DirectorProvider director={source.director}>{app}</DirectorProvider> : app}
    </DataSourceProvider>
  );
};

describe('App', () => {
  afterEach(() => {
    // The blocked-storage test replaces Storage.prototype.getItem, and Vitest does not restore it.
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('renders the product name', () => {
    renderAt('/');
    // The logo is decorative: the link is named by its text alone.
    expect(screen.getByRole('link', { name: /^BlueBanquise UI/ })).toHaveAttribute('href', '/');
  });

  it('starts with a skip link that moves the focus to the content', () => {
    const { container } = renderAt('/hosts/c017');
    const skip = screen.getByRole('link', { name: 'Skip to content' });
    // The first tab stop of the page.
    expect(container.querySelector('a[href], button, input, [tabindex]')).toBe(skip);
    fireEvent.click(skip);
    expect(screen.getByRole('main')).toHaveFocus();
    // The link is not a navigation: the page stays where it was.
    expect(screen.getByRole('heading', { level: 1, name: 'c017' })).toBeInTheDocument();
  });

  it('describes the roles in the user menu as wiki/use/roles.md does', () => {
    renderAt('/');
    fireEvent.click(screen.getByRole('button', { name: /jdoe/ }));
    expect(screen.getByRole('menuitem', { name: /Viewer/ })).toHaveTextContent(
      'Read only, no Slurm or Logs'
    );
    expect(screen.getByRole('menuitem', { name: /Admin/ })).toHaveTextContent(
      'Operator, plus Settings'
    );
  });

  it("changes the user menu's role badge when the Profile page switches the role", async () => {
    renderAt('/profile?tab=account');
    // The badge next to the name, in the menu's header.
    const badge = async () => {
      fireEvent.click(screen.getByRole('button', { name: /jdoe/ }));
      const menu = screen.getByRole('menu');
      const said = ['viewer', 'operator', 'admin'].filter(
        (role) => within(menu).queryByText(role, { exact: true }) !== null
      );
      fireEvent.keyDown(menu, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
      return said;
    };
    expect(await badge()).toEqual(['operator']);
    fireEvent.click(screen.getByRole('radio', { name: 'Viewer' }));
    expect(await badge()).toEqual(['viewer']);
  });

  it('opens the new host page for an operator at /hosts/c017, titled "c017"', () => {
    renderAt('/hosts/c017');
    expect(screen.getByRole('heading', { level: 1, name: 'c017' })).toBeInTheDocument();
    const sections = within(screen.getByRole('navigation', { name: 'Host sections' }));
    expect(sections.getByRole('link', { name: 'Overview' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(within(screen.getByRole('banner')).getByText('c017', { exact: true })).toBeVisible();
  });

  it('titles a section of the host page "c017 · Logs"', () => {
    renderAt('/hosts/c017/logs');
    expect(within(screen.getByRole('banner')).getByText('c017 · Logs')).toBeVisible();
  });

  it('opens the Hosts page from the sidebar, for a viewer too', () => {
    renderAt('/');
    fireEvent.click(screen.getByRole('button', { name: /jdoe/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Viewer/ }));
    fireEvent.click(screen.getByRole('link', { name: 'Hosts' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Hosts' })).toBeInTheDocument();
  });

  it('locks the Slurm page once the role drops to viewer', () => {
    renderAt('/slurm');
    expect(screen.getByRole('heading', { level: 1, name: 'Slurm' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /jdoe/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Viewer/ }));
    expect(screen.getByText('Slurm pages need the operator level')).toBeInTheDocument();
  });

  it('shows Settings at the bottom of the sidebar for an admin only, and no Settings item in the user menu', () => {
    renderAt('/');
    const sidebar = () => within(screen.getByRole('navigation', { name: 'Main navigation' }));
    expect(sidebar().queryByRole('link', { name: 'Settings' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /jdoe/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Admin/ }));
    const link = sidebar().getByRole('link', { name: 'Settings' });
    fireEvent.click(screen.getByRole('button', { name: /jdoe/ }));
    expect(screen.getByRole('menuitem', { name: /Admin/ })).toBeVisible();
    expect(screen.queryByRole('menuitem', { name: /^Settings/ })).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.click(link);
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
  });

  it('opens Profile from the user menu', () => {
    renderAt('/');
    fireEvent.click(screen.getByRole('button', { name: /jdoe/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Profile/ }));
    expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeInTheDocument();
  });

  it('shows the saved photo on the user menu trigger', () => {
    localStorage.setItem('bbui.avatar', 'data:image/png;base64,AAAA');
    renderAt('/');
    const trigger = screen.getByRole('button', { name: /jdoe/ });
    expect(trigger.querySelector('img')).toHaveAttribute('src', 'data:image/png;base64,AAAA');
  });

  // No portraits here, as on a live site: the head has the photo or the initials.
  it('shows the saved photo in the open user menu too', () => {
    localStorage.setItem('bbui.avatar', 'data:image/png;base64,AAAA');
    renderAt('/');
    fireEvent.click(screen.getByRole('button', { name: /jdoe/ }));
    const photos = document.querySelectorAll('img[src="data:image/png;base64,AAAA"]');
    expect(photos).toHaveLength(2);
  });

  it('the Shell renders when localStorage.getItem throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    renderAt('/');
    expect(screen.getByRole('button', { name: /jdoe/ })).toBeInTheDocument();
  });

  it('reads the storage again once a test that blocked it is over', () => {
    localStorage.setItem('bbui.avatar', 'data:image/png;base64,BBBB');
    renderAt('/');
    const trigger = screen.getByRole('button', { name: /jdoe/ });
    expect(trigger.querySelector('img')).toHaveAttribute('src', 'data:image/png;base64,BBBB');
  });

  it('orders the topbar: search, simulated cluster, customize, notifications, profile', () => {
    renderAt('/', DEFAULT_CONFIG, { demo: true });
    const controls = [
      screen.getByRole('button', { name: /Search pages and hosts/ }),
      screen.getByText('Simulated cluster'),
      screen.getByRole('button', { name: 'Customize' }),
      screen.getByRole('button', { name: /^Notifications/ }),
      screen.getByRole('button', { name: /jdoe/ }),
    ];
    for (const [before, after] of controls.slice(0, -1).map((c, i) => [c, controls[i + 1]!])) {
      expect(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('drops the Loki tool from the sidebar for a viewer, as the Logs page is locked', () => {
    renderAt('/');
    const sidebar = () => within(screen.getByRole('navigation', { name: 'Main navigation' }));
    expect(sidebar().getByRole('button', { name: 'Loki' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /jdoe/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Viewer/ }));
    expect(sidebar().queryByRole('button', { name: 'Loki' })).toBeNull();
    for (const tool of ['Grafana', 'Alertmanager', 'Prometheus', 'Thanos']) {
      expect(sidebar().getByRole('button', { name: tool })).toBeInTheDocument();
    }
  });

  it('lists only the pages a viewer may open in the sidebar', () => {
    renderAt('/');
    const sidebar = () => within(screen.getByRole('navigation', { name: 'Main navigation' }));
    const switchTo = (role: RegExp) => {
      fireEvent.click(screen.getByRole('button', { name: /jdoe/ }));
      fireEvent.click(screen.getByRole('menuitem', { name: role }));
    };
    switchTo(/Viewer/);
    for (const page of ['Overview', 'Hosts', 'Alerts']) {
      expect(sidebar().getByRole('link', { name: page })).toBeInTheDocument();
    }
    expect(sidebar().queryByRole('link', { name: 'Slurm' })).toBeNull();
    expect(sidebar().queryByRole('link', { name: 'Logs' })).toBeNull();
    switchTo(/^Operator/);
    expect(sidebar().getByRole('link', { name: 'Slurm' })).toBeInTheDocument();
    expect(sidebar().getByRole('link', { name: 'Logs' })).toBeInTheDocument();
  });

  it('/operations opens for a viewer', () => {
    renderAt('/operations');
    fireEvent.click(screen.getByRole('button', { name: /jdoe/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Viewer/ }));
    expect(screen.getByRole('heading', { level: 1, name: 'Operations' })).toBeInTheDocument();
    expect(within(screen.getByRole('banner')).getByText('Operations')).toBeVisible();
  });

  it('the sidebar lists Operations after Overview', () => {
    renderAt('/');
    const links = within(screen.getByRole('navigation', { name: 'Main navigation' })).getAllByRole(
      'link'
    );
    const names = links.map((l) => l.textContent);
    expect(names.indexOf('Operations')).toBe(names.indexOf('Overview') + 1);
  });

  describe('the tools', () => {
    const TOOLS = ['Grafana', 'Alertmanager', 'Prometheus', 'Thanos', 'Loki'];
    const sidebar = () => within(screen.getByRole('navigation', { name: 'Main navigation' }));
    const shown = () => TOOLS.filter((name) => sidebar().queryByRole('button', { name }) !== null);

    it('leaves out a tool whose link is not set', () => {
      renderAt('/', { ...DEFAULT_CONFIG, links: { ...DEFAULT_CONFIG.links, grafana: null } });
      expect(shown()).toEqual(['Alertmanager', 'Prometheus', 'Thanos', 'Loki']);
    });

    it('has no Tools section when no link is set', () => {
      renderAt('/', LIVE_DEFAULTS);
      expect(shown()).toEqual([]);
      expect(sidebar().queryByText('Tools')).toBeNull();
      expect(sidebar().getByText('Monitoring')).toBeInTheDocument();
    });

    it('opens a tool and a custom link in a new tab without a Director', () => {
      const open = vi.spyOn(window, 'open').mockReturnValue(null);
      renderAt('/', {
        ...DEFAULT_CONFIG,
        customLinks: [{ name: 'Wiki', url: 'https://wiki.example.org' }],
      });
      fireEvent.click(sidebar().getByRole('button', { name: 'Prometheus' }));
      fireEvent.click(sidebar().getByRole('button', { name: 'Wiki' }));
      expect(open.mock.calls).toEqual([
        ['http://mg1:9090', '_blank', 'noopener,noreferrer'],
        ['https://wiki.example.org', '_blank', 'noopener,noreferrer'],
      ]);
      expect(screen.queryByText(/Would open/)).toBeNull();
    });

    it('says where a tool would open in the demo, and opens nothing', async () => {
      const open = vi.spyOn(window, 'open').mockReturnValue(null);
      renderAt('/', DEFAULT_CONFIG, { demo: true });
      fireEvent.click(sidebar().getByRole('button', { name: 'Prometheus' }));
      expect(await screen.findByText('Would open http://mg1:9090')).toBeInTheDocument();
      expect(open).not.toHaveBeenCalled();
    });
  });

  describe('custom links', () => {
    const withLinks = {
      ...DEFAULT_CONFIG,
      customLinks: [
        { name: 'Wiki', url: 'https://wiki.example.org' },
        { name: 'Tickets', url: 'https://tickets.example.org', operatorsOnly: true },
        { name: 'Status', url: 'https://status.example.org' },
      ],
    };
    const sidebar = () => within(screen.getByRole('navigation', { name: 'Main navigation' }));

    it('lists the custom links under Tools, after the five services, in their order', () => {
      renderAt('/', withLinks);
      const names = sidebar()
        .getAllByRole('button')
        .map((b) => b.textContent);
      const tools = ['Grafana', 'Alertmanager', 'Prometheus', 'Thanos', 'Loki'];
      const start = names.indexOf('Grafana');
      expect(start).toBeGreaterThanOrEqual(0);
      expect(names.slice(start, start + 8)).toEqual([...tools, 'Wiki', 'Tickets', 'Status']);
    });

    it('a click shows Would open {url} and does not navigate', async () => {
      renderAt('/', withLinks, { demo: true });
      fireEvent.click(sidebar().getByRole('button', { name: 'Wiki' }));
      expect(await screen.findByText('Would open https://wiki.example.org')).toBeInTheDocument();
      expect(sidebar().queryByRole('link', { name: 'Wiki' })).toBeNull();
      expect(sidebar().getByRole('link', { name: 'Overview' })).toHaveAttribute(
        'aria-current',
        'page'
      );
    });

    it('an operatorsOnly link is hidden from a viewer', () => {
      renderAt('/', withLinks);
      expect(sidebar().getByRole('button', { name: 'Tickets' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /jdoe/ }));
      fireEvent.click(screen.getByRole('menuitem', { name: /Viewer/ }));
      expect(sidebar().queryByRole('button', { name: 'Tickets' })).toBeNull();
      expect(sidebar().getByRole('button', { name: 'Wiki' })).toBeInTheDocument();
      expect(sidebar().getByRole('button', { name: 'Status' })).toBeInTheDocument();
    });

    it('an operatorsOnly link shows to an operator', () => {
      renderAt('/', withLinks);
      fireEvent.click(screen.getByRole('button', { name: /jdoe/ }));
      fireEvent.click(screen.getByRole('menuitem', { name: /^Operator/ }));
      expect(sidebar().getByRole('button', { name: 'Tickets' })).toBeInTheDocument();
      expect(sidebar().getByRole('button', { name: 'Wiki' })).toBeInTheDocument();
    });

    it('the sidebar draws each link with its icon, and Link for an unknown name', async () => {
      renderAt('/', {
        ...DEFAULT_CONFIG,
        customLinks: [
          { name: 'Wiki', url: 'https://wiki.example.org', icon: 'book-open' },
          { name: 'Fonts', url: 'https://fonts.example.org', icon: 'a-arrow-down' },
          { name: 'Odd', url: 'https://odd.example.org', icon: 'no-such-icon' },
          { name: 'Plain', url: 'https://plain.example.org' },
        ],
      });
      const icon = (name: string) =>
        sidebar().getByRole('button', { name }).querySelector('svg')?.getAttribute('class');
      expect(icon('Wiki')).toContain('lucide-book-open');
      expect(icon('Plain')).toContain('lucide-link');
      // A full-set name draws Link until the full set arrives.
      expect(icon('Fonts')).toContain('lucide-link');
      await waitFor(() => expect(icon('Fonts')).toContain('lucide-a-arrow-down'));
      expect(icon('Odd')).toContain('lucide-link');
    });
  });
});

// A device whose color scheme the test changes: `matchMedia` answers the dark query from it and
// tells that query's listeners when it changes. Every other query matches nothing.
const DARK_QUERY = '(prefers-color-scheme: dark)';
function fakeDevice({ dark }: { dark: boolean }) {
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    get matches() {
      return query === DARK_QUERY && dark;
    },
    onchange: null,
    addEventListener: (_: string, listener: (event: MediaQueryListEvent) => void) => {
      if (query === DARK_QUERY) listeners.add(listener);
    },
    removeEventListener: (_: string, listener: (event: MediaQueryListEvent) => void) => {
      listeners.delete(listener);
    },
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
  return {
    setDark(next: boolean) {
      dark = next;
      for (const listener of [...listeners]) listener({ matches: next } as MediaQueryListEvent);
    },
  };
}

describe('App appearance', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    // The Shell keeps the appearance in localStorage: start the next test from the defaults.
    localStorage.clear();
  });

  const openCustomizer = () => {
    renderAt('/');
    fireEvent.click(screen.getByRole('button', { name: 'Customize' }));
    return within(screen.getByRole('dialog'));
  };

  it('explains every section of the Customizer, and sets the steps with sliders', () => {
    const drawer = openCustomizer();
    const sections = ['Theme', 'Accent color', 'Text size', 'Density', 'Sidebar', 'Container'];
    for (const section of sections) {
      expect(drawer.getByText(section)).toBeInTheDocument();
    }
    expect(drawer.getAllByRole('button', { name: 'Help' }).length).toBeGreaterThanOrEqual(
      sections.length
    );
    expect(drawer.getAllByRole('slider').length).toBeGreaterThan(0);
  });

  it('follows the device once System is on, in the deep-blue theme when it turns dark', () => {
    const device = fakeDevice({ dark: false });
    const drawer = openCustomizer();
    const html = document.documentElement;
    expect(html).toHaveClass('deep-blue');
    fireEvent.click(drawer.getByRole('switch', { name: 'System' }));
    expect(html).not.toHaveClass('deep-blue');
    act(() => device.setDark(true));
    expect(html).toHaveClass('deep-blue');
    act(() => device.setDark(false));
    expect(html).not.toHaveClass('deep-blue');
  });
});
