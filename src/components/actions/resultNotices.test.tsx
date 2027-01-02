// The notices of an action and its open window, together as in the Shell: the bar with the bell comes
// before the page, so its effects run first.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { toast } from '@sckyzo/cosmos-react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Notifications } from '../../app/Notifications';
import { PreferencesProvider } from '../../app/PreferencesProvider';
import { RoleContext, roleValue } from '../../app/role';
import { CAN_ALL } from '../../data/fixtures/can';
import { DataSourceProvider } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { ActionDialog } from './ActionDialog';
import type { DialogKey } from './actionText';
import { BatchRunner } from './BatchRunner';

vi.mock('@sckyzo/cosmos-react', async (original) => {
  const real = await original<typeof import('@sckyzo/cosmos-react')>();
  return {
    ...real,
    toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }),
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

/** The dialog of `key` on `hosts`, confirmed. `close` takes it away, and leaves the rest. */
function confirm(key: DialogKey, hosts: string[], title: RegExp) {
  const source = createSimulatorSource();
  const ui = (open: boolean) => (
    <DataSourceProvider source={source}>
      <PreferencesProvider>
        <RoleContext value={roleValue({ user: 'jdoe', role: 'admin' }, CAN_ALL, null)}>
          <MemoryRouter>
            <BatchRunner>
              <Notifications />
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
  );
  const view = render(ui(true));
  fireEvent.click(screen.getByRole('button', { name: title }));
  return { close: () => view.rerender(ui(false)) };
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
