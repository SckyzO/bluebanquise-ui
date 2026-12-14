import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigOverridesProvider } from '../app/ConfigOverridesProvider';
import { DirectorProvider } from '../app/directorContext';
import { PreferencesProvider } from '../app/PreferencesProvider';
import { usePreferences } from '../app/preferencesContext';
import { RoleContext, type Role } from '../app/role';
import { DEFAULT_CONFIG, useConfig } from '../config';
import { createSimulatorSource } from '../sim';
import { Settings } from './Settings';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  applyAppearance: vi.fn(),
}));

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

// What the rest of the UI sees of the config and of the preferences, next to the page.
function Probe() {
  const { clusterName, links } = useConfig();
  const { preferences, appearance } = usePreferences();
  return (
    <>
      <p data-testid="cluster">{clusterName}</p>
      <p data-testid="grafana">{links.grafana}</p>
      <p data-testid="times">{preferences.times}</p>
      <p data-testid="accent">{appearance.accent}</p>
    </>
  );
}

function Harness({
  initial,
  path,
  withDirector,
}: {
  initial: Role;
  path: string;
  withDirector: boolean;
}) {
  const [role, setRole] = useState<Role>(initial);
  const source = useState(() => createSimulatorSource())[0];
  const page = (
    <>
      <button type="button" onClick={() => setRole('viewer')}>
        become viewer
      </button>
      <Settings />
      <Probe />
    </>
  );
  return (
    <RoleContext value={{ role, setRole, canAct: role !== 'viewer' }}>
      <PreferencesProvider>
        <ConfigOverridesProvider loaded={{ config: DEFAULT_CONFIG, warning: null }}>
          <MemoryRouter initialEntries={[path]}>
            {withDirector ? (
              <DirectorProvider director={source.director}>{page}</DirectorProvider>
            ) : (
              page
            )}
          </MemoryRouter>
        </ConfigOverridesProvider>
      </PreferencesProvider>
    </RoleContext>
  );
}

function show(role: Role = 'admin', path = '/settings?tab=configuration', withDirector = true) {
  return render(<Harness initial={role} path={path} withDirector={withDirector} />);
}

const LOCK = 'Configuration needs the admin level';
const selected = (name: string) =>
  screen.getByRole('tab', { name }).getAttribute('aria-selected') === 'true';

describe('the Settings page', () => {
  it('opens on Preferences, and on Configuration with ?tab=configuration', () => {
    const first = show('admin', '/settings');
    expect(selected('Preferences')).toBe(true);
    expect(screen.getByRole('heading', { name: 'Appearance' })).toBeInTheDocument();
    first.unmount();
    show('admin', '/settings?tab=configuration');
    expect(selected('Configuration')).toBe(true);
    expect(screen.getByRole('heading', { name: 'Cluster' })).toBeInTheDocument();
  });

  it('falls back to Preferences for ?tab=nope', () => {
    show('admin', '/settings?tab=nope');
    expect(selected('Preferences')).toBe(true);
  });

  it('Appearance edits the same value as the Customizer', () => {
    show('admin', '/settings');
    expect(screen.getByTestId('accent')).toHaveTextContent('blue');
    fireEvent.click(screen.getByRole('radio', { name: /Teal/ }));
    expect(screen.getByTestId('accent')).toHaveTextContent('teal');
    expect(JSON.parse(localStorage.getItem('bbui.appearance') ?? '{}')).toMatchObject({
      accent: 'teal',
    });
  });

  it('Times switches the zone', () => {
    show('admin', '/settings');
    expect(screen.getByTestId('times')).toHaveTextContent('local');
    fireEvent.click(screen.getByRole('radio', { name: 'UTC' }));
    expect(screen.getByTestId('times')).toHaveTextContent('utc');
    fireEvent.click(screen.getByRole('radio', { name: 'Local' }));
    expect(screen.getByTestId('times')).toHaveTextContent('local');
  });

  it.each<Role>(['viewer', 'operator'])('a %s sees the admin lock on Configuration', (role) => {
    show(role);
    expect(screen.getByText(LOCK)).toBeInTheDocument();
    expect(screen.getByText('Switch to the admin role from the user menu.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Cluster name' })).not.toBeInTheDocument();
  });

  it('switching from admin to viewer on Configuration shows the lock', () => {
    show('admin');
    expect(screen.queryByText(LOCK)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'become viewer' }));
    expect(screen.getByText(LOCK)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Cluster name' })).not.toBeInTheDocument();
  });

  it('shows the demo banner to an admin', () => {
    show('admin');
    expect(screen.getByText(/Demo · Saved in this browser only/)).toBeInTheDocument();
  });

  it('an admin edit of the cluster name reaches a useConfig consumer', () => {
    show('admin');
    fireEvent.change(screen.getByRole('textbox', { name: 'Cluster name' }), {
      target: { value: 'orion' },
    });
    expect(screen.getByTestId('cluster')).toHaveTextContent('orion');
    expect(JSON.parse(localStorage.getItem('bbui.config') ?? '{}')).toMatchObject({
      clusterName: 'orion',
    });
  });

  it('an invalid link shows an error and is not applied', () => {
    show('admin');
    fireEvent.change(screen.getByRole('textbox', { name: 'Grafana' }), {
      target: { value: 'ftp://nope' },
    });
    expect(screen.getByText('Enter an http or https URL')).toBeInTheDocument();
    expect(screen.getByTestId('grafana')).toHaveTextContent(DEFAULT_CONFIG.links.grafana);
  });

  it('trims a URL before it is applied', () => {
    show('admin');
    fireEvent.change(screen.getByRole('textbox', { name: 'Alertmanager' }), {
      target: { value: ' http://am:9093 ' },
    });
    expect(JSON.parse(localStorage.getItem('bbui.config') ?? '{}')).toMatchObject({
      links: { alertmanager: 'http://am:9093' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Prometheus API' }), {
      target: { value: '  http://p:9090  ' },
    });
    expect(JSON.parse(localStorage.getItem('bbui.sources') ?? '{}')).toMatchObject({
      prometheus: 'http://p:9090',
    });
  });

  it('refuses a Cards limit above 999 and applies one of 999', () => {
    show('admin');
    const field = screen.getByRole('textbox', { name: 'Cards limit' });
    fireEvent.change(field, { target: { value: '1000' } });
    expect(screen.getByText('Enter a whole number from 1 to 999')).toBeInTheDocument();
    expect(localStorage.getItem('bbui.config')).toBeNull();
    fireEvent.change(field, { target: { value: '999' } });
    expect(JSON.parse(localStorage.getItem('bbui.config') ?? '{}')).toMatchObject({
      slurm: { partitionsCardsMax: 999 },
    });
  });

  it('Back to the deployed config drops an invalid draft still typed in a field', () => {
    show('admin');
    const field = screen.getByRole('textbox', { name: 'Grafana' });
    fireEvent.change(field, { target: { value: 'ftp://nope' } });
    expect(screen.getByText('Enter an http or https URL')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to the deployed config' }));
    expect(screen.queryByText('Enter an http or https URL')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Grafana' })).toHaveValue(
      DEFAULT_CONFIG.links.grafana
    );
  });

  it('announces a source latency in a status that is there before the test runs', () => {
    show('admin');
    const row = screen.getByRole('button', { name: 'Test Prometheus API' }).parentElement!;
    const status = within(row).getByRole('status');
    expect(status).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole('button', { name: 'Test Prometheus API' }));
    expect(status).toHaveTextContent(/\d+ ms · simulated/);
  });

  it('Back to the deployed config clears the overrides', () => {
    show('admin');
    fireEvent.change(screen.getByRole('textbox', { name: 'Cluster name' }), {
      target: { value: 'orion' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Back to the deployed config' }));
    expect(screen.getByTestId('cluster')).toHaveTextContent(DEFAULT_CONFIG.clusterName);
    expect(screen.getByRole('textbox', { name: 'Cluster name' })).toHaveValue(
      DEFAULT_CONFIG.clusterName
    );
    expect(localStorage.getItem('bbui.config')).toBeNull();
  });

  it('Download config.json produces the merged config', async () => {
    const create = vi.fn(() => 'blob:config');
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    show('admin');
    fireEvent.change(screen.getByRole('textbox', { name: 'Cluster name' }), {
      target: { value: 'orion' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Download config.json' }));
    expect(click).toHaveBeenCalledOnce();
    const calls = create.mock.calls as unknown as [Blob][];
    const file = JSON.parse(await calls[0][0].text()) as { clusterName: string };
    expect(file.clusterName).toBe('orion');
  });

  it('a source Test shows the simulated latency', () => {
    show('admin');
    fireEvent.click(screen.getByRole('button', { name: 'Test Prometheus API' }));
    expect(screen.getByText(/\d+ ms · simulated/)).toBeInTheDocument();
  });

  it('has no Test button when the data does not come from the simulator', () => {
    show('admin', '/settings?tab=configuration', false);
    expect(screen.queryByRole('button', { name: /^Test / })).not.toBeInTheDocument();
  });

  it('the data sources card says phase 2 and simulated', () => {
    show('admin');
    expect(screen.getByRole('heading', { name: 'Data sources' })).toBeInTheDocument();
    expect(screen.getByText('Phase 2')).toBeInTheDocument();
    expect(screen.getByText(/Simulated/)).toBeInTheDocument();
    expect(screen.getByText(/stay when you go back to the deployed config/)).toBeInTheDocument();
  });
});
