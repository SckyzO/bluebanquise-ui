import { LinkProvider } from '@sckyzo/cosmos-react';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useRoutes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppLink } from '../app/AppLink';
import { DEFAULT_APPEARANCE } from '../app/appearance';
import { hostRoute } from '../app/hostRoute';
import { DEFAULT_PREFERENCES } from '../app/preferences';
import { PreferencesContext } from '../app/preferencesContext';
import { RoleContext } from '../app/role';
import { useRouteFocus } from '../app/routeFocus';
import { BatchRunner } from '../components/actions/BatchRunner';
import { ConfigContext, DEFAULT_CONFIG } from '../config';
import type { HostGpu } from '../data/model';
import { DataSourceProvider, type DataSource } from '../data/source';
import { createSimulatorSource } from '../sim';
import { createWorld, host } from '../sim/world';

/** Where the router is. */
function Location() {
  const location = useLocation();
  return <output data-testid="at">{location.pathname + location.search}</output>;
}

function HostRoutes() {
  return useRoutes([hostRoute]);
}

/** The app's route focus, inside a `<main>` as the Shell has it. */
function RouteFocus() {
  useRouteFocus();
  return (
    <main>
      <HostRoutes />
    </main>
  );
}

/** The host page at `url`, as the app routes it, for an operator. */
function mount(url: string, source: DataSource, { routeFocus = false } = {}) {
  render(
    <ConfigContext value={{ config: DEFAULT_CONFIG, warning: null }}>
      <DataSourceProvider source={source}>
        <PreferencesContext
          value={{
            preferences: DEFAULT_PREFERENCES,
            setPreference: () => {},
            appearance: DEFAULT_APPEARANCE,
            setAppearance: () => {},
          }}
        >
          <RoleContext value={{ role: 'operator', setRole: () => {}, canAct: true }}>
            <BatchRunner>
              <MemoryRouter initialEntries={[url]}>
                <LinkProvider component={AppLink}>
                  <Location />
                  {routeFocus ? <RouteFocus /> : <HostRoutes />}
                </LinkProvider>
              </MemoryRouter>
            </BatchRunner>
          </RoleContext>
        </PreferencesContext>
      </DataSourceProvider>
    </ConfigContext>
  );
}

const at = () => screen.getByTestId('at').textContent;
const sections = () => within(screen.getByRole('navigation', { name: 'Host sections' }));

/** The simulator, with the GPU answers recorded, so a test can wait for them. */
function spied(source: DataSource = createSimulatorSource()) {
  const queryGpus = vi.fn(source.queryGpus);
  return { source: { ...source, queryGpus } as DataSource, queryGpus };
}

/** Waits until every GPU answer asked so far has come, and the page has drawn it. */
async function answered(queryGpus: ReturnType<typeof spied>['queryGpus']) {
  await waitFor(() => expect(queryGpus).toHaveBeenCalled());
  await act(async () => {
    await Promise.all(queryGpus.mock.results.map((r) => r.value as Promise<HostGpu[]>));
  });
}

describe('the GPUs section of the host page', () => {
  it("renders g042's GPUs at once", () => {
    // The GPU answer never comes: the inventory alone says g042 has GPUs.
    const source = createSimulatorSource();
    const silent = { ...source, queryGpus: () => new Promise<HostGpu[]>(() => {}) };
    mount('/hosts/g042/gpus', silent as DataSource);
    expect(screen.getByRole('region', { name: 'GPUs' })).toBeInTheDocument();
    expect(sections().getByRole('link', { current: 'page' })).toHaveAccessibleName('GPUs');
    expect(at()).toBe('/hosts/g042/gpus');
  });

  it("sends c017's GPUs to its Overview with its range", async () => {
    const { source } = spied();
    mount('/hosts/c017/gpus?range=6h', source);
    await waitFor(() => expect(at()).toBe('/hosts/c017?range=6h'));
    expect(sections().getByRole('link', { current: 'page' })).toHaveAccessibleName('Overview');
    expect(screen.queryByRole('region', { name: 'GPUs' })).toBeNull();
  });

  it("focuses c017's heading once its GPUs address went to the Overview, as for an unknown section", async () => {
    const frame = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
    // The page the app shows for a section it does not know.
    mount('/hosts/c017/nope', createSimulatorSource(), { routeFocus: true });
    await waitFor(() => expect(at()).toBe('/hosts/c017'));
    await frame();
    await frame();
    expect(screen.getByRole('heading', { name: 'c017', level: 1 })).toHaveFocus();
    cleanup();

    mount('/hosts/c017/gpus', createSimulatorSource(), { routeFocus: true });
    await waitFor(() => expect(at()).toBe('/hosts/c017'));
    await frame();
    await frame();
    expect(screen.getByRole('heading', { name: 'c017', level: 1 })).toHaveFocus();
  });

  it('shows no GPUs link on c017', async () => {
    const { source, queryGpus } = spied();
    mount('/hosts/c017', source);
    await answered(queryGpus);
    expect(queryGpus).toHaveBeenCalledWith(expect.objectContaining({ host: 'c017' }));
    expect(sections().queryByRole('link', { name: /^GPUs/ })).toBeNull();
  });

  it('shows the GPUs link on g042, after Metrics', async () => {
    const { source, queryGpus } = spied();
    mount('/hosts/g042', source);
    await answered(queryGpus);
    const names = sections()
      .getAllByRole('link')
      .map((l) => l.textContent?.replace(/\d.*$/, ''));
    expect(names.slice(2, 4)).toEqual(['Metrics', 'GPUs']);
    expect(sections().getByRole('link', { name: 'GPUs' })).toHaveAttribute(
      'href',
      '/hosts/g042/gpus'
    );
  });

  it('counts the GPUs in trouble on the link: an Xid, or over the gpu_nvidia threshold', async () => {
    const world = createWorld(Date.now());
    host(world, 'g042').xid[2] = 79;
    const hot = createSimulatorSource(world);
    // GPU 0 runs at 86 °C, over g042's 85.
    const { source, queryGpus } = spied({
      ...hot,
      queryGpus: async (q) =>
        (await hot.queryGpus(q)).map((g) => (g.index === 0 ? { ...g, temperature: 86 } : g)),
    });
    mount('/hosts/g042', source);
    await answered(queryGpus);
    expect(sections().getByRole('link', { name: 'GPUs: 2 of 4 in trouble' })).toBeInTheDocument();
  });
});
