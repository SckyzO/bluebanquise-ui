// The notices of an action and its open window, together as in the Shell: the bar with the bell comes
// before the page, so its effects run first.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { toast } from '@sckyzo/cosmos-react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DirectorProvider } from '../../app/directorContext';
import { Notifications } from '../../app/Notifications';
import { PreferencesProvider } from '../../app/PreferencesProvider';
import { RoleContext, roleValue } from '../../app/role';
import { CAN_ALL } from '../../data/fixtures/can';
import { expand } from '../../data/nodeset';
import { DataSourceProvider } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { ActionDialog } from './ActionDialog';
import type { DialogKey } from './actionText';
import { BatchRunner } from './BatchRunner';

vi.mock('@sckyzo/cosmos-react', async (original) => {
  const real = await original<typeof import('@sckyzo/cosmos-react')>();
  return {
    ...real,
    toast: Object.assign(vi.fn(), {
      success: vi.fn(),
      error: vi.fn(),
      warning: vi.fn(),
      dismiss: vi.fn(),
    }),
  };
});

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

/**
 * The dialog of `key` on `hosts`, confirmed. `close` takes it away, and leaves the rest. Without its
 * bell, what is said is said by another page.
 */
function confirm(
  key: DialogKey,
  hosts: string[],
  title: RegExp,
  { source = createSimulatorSource(), hasBell = true } = {}
) {
  const ui = (open: boolean) => (
    <DirectorProvider director={source.director}>
      <DataSourceProvider source={source}>
        <PreferencesProvider>
          <RoleContext value={roleValue({ user: 'jdoe', role: 'admin' }, CAN_ALL, null)}>
            <MemoryRouter>
              <BatchRunner>
                {hasBell && <Notifications />}
                {open && (
                  <ActionDialog
                    item={{ key, hosts, leftOut: [] }}
                    context={null}
                    prefill="fan swap"
                    onClose={() => {}}
                  />
                )}
              </BatchRunner>
            </MemoryRouter>
          </RoleContext>
        </PreferencesProvider>
      </DataSourceProvider>
    </DirectorProvider>
  );
  const view = render(ui(true));
  const typed = screen.queryByRole('textbox', { name: /^Type \d+ to confirm/ });
  if (typed !== null) fireEvent.change(typed, { target: { value: String(hosts.length) } });
  fireEvent.click(screen.getByRole('button', { name: title }));
  return { close: () => view.rerender(ui(false)), leave: () => view.unmount() };
}
const play = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const said = () =>
  [toast.success, toast.error].flatMap((fn) => vi.mocked(fn).mock.calls.map(([title]) => title));

it('an action that ends as it is sent is said by its window alone', () => {
  confirm('maintStart', ['c001'], /^Start maintenance on c001$/);
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Start maintenance: c001 done');
  play(5_000);
  expect(said()).toEqual([]);
});

it('so are both steps of a take-out', () => {
  confirm('takeOut', ['c001', 'c002'], /^Take .*out/);
  play(30_000);
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Take out of production: 2 of 2 done');
  expect(said()).toEqual([]);
});

it('closed before the end, a notice says how it ended', () => {
  const { close } = confirm('drain', ['c001', 'c002'], /^Drain 2 nodes$/);
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Drain: running on 2 nodes');
  close();
  play(30_000);
  expect(said()).toEqual([expect.stringMatching(/Drain/)]);
});

/** The page of somebody else on the same cluster, with its bell. */
function otherPage(source: ReturnType<typeof createSimulatorSource>) {
  render(
    <DirectorProvider director={source.director}>
      <DataSourceProvider source={source}>
        <PreferencesProvider>
          <RoleContext value={roleValue({ user: 'akim', role: 'operator' }, CAN_ALL, null)}>
            <MemoryRouter>
              <BatchRunner>
                <Notifications />
              </BatchRunner>
            </MemoryRouter>
          </RoleContext>
        </PreferencesProvider>
      </DataSourceProvider>
    </DirectorProvider>
  );
}

it('an action that another page sends in batches has one line, whose open window says it alone', async () => {
  const source = createSimulatorSource();
  const { close } = confirm('powerReset', expand('c[213-322]'), /^Power reset/, {
    source,
    hasBell: false,
  });
  close();
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  otherPage(source);
  await wait(1_000);
  fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
  const line = screen.getByRole('button', { name: /^Operation: Power reset/ });
  expect(line).toHaveTextContent('by jdoe · 50 of 110 nodes sent');
  fireEvent.click(line);
  const window = screen.getByRole('dialog', { name: 'Power reset: running, 50 of 110 nodes sent' });
  await wait(10_000);
  expect(window).toHaveAccessibleName('Power reset: running, 100 of 110 nodes sent');
  expect(window).toHaveTextContent('jdoe sends it in batches.');
  const states = () => within(window).getByRole('list', { name: 'Nodes by state' });
  expect(states()).toHaveTextContent(/Not sent yet 10$/);
  await wait(40_000);
  expect(window).toHaveAccessibleName(/^Power reset: \d+ of 110 (done|failed)$/);
  // The bell's notices: the page that sends has its own on its last batch.
  expect(said().filter((title) => String(title).startsWith('Operation: '))).toEqual([]);
});

it('a reset of the demo leaves no action of the cluster from before', async () => {
  const source = createSimulatorSource();
  confirm('powerReset', expand('c[213-322]'), /^Power reset/, { source, hasBell: false });
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  otherPage(source);
  await wait(11_000);
  const bell = () => screen.getByRole('button', { name: /^Notifications/, hidden: true });
  expect(bell()).toHaveAccessibleDescription('1 action running');
  act(() => source.director.reset());
  expect(bell()).not.toHaveAccessibleDescription();
  await wait(11_000);
  expect(bell()).not.toHaveAccessibleDescription();
});

it('the page that sends the batches goes away: the window says what was never sent', async () => {
  const source = createSimulatorSource();
  const sender = confirm('powerReset', expand('c[213-322]'), /^Power reset/, {
    source,
    hasBell: false,
  });
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  otherPage(source);
  await wait(1_000);
  sender.leave();
  fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Operation: Power reset/ }));
  const window = screen.getByRole('dialog', { name: 'Power reset: running, 50 of 110 nodes sent' });
  await wait(150_000);
  expect(window).toHaveAccessibleName(/^Power reset: stopped, \d+ of 110 (done|failed)$/);
  expect(within(window).getByRole('list', { name: 'Nodes by state' })).toHaveTextContent(
    /Not sent 60$/
  );
});
