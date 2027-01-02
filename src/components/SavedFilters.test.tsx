import { Button, LinkProvider } from '@sckyzo/cosmos-react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppLink } from '../app/AppLink';
import { PreferencesProvider } from '../app/PreferencesProvider';
import { RoleContext, roleValue, type Role } from '../app/role';
import { CAN_ALL } from '../data/fixtures/can';
import type { SavedFilter } from '../app/savedFilters';
import { DataSourceProvider } from '../data/source';
import { createSimulatorSource } from '../sim';
import { Alerts } from '../pages/Alerts';
import { Hosts } from '../pages/Hosts';
import { Logs } from '../pages/Logs';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  applyAppearance: vi.fn(),
}));

// jsdom has no scrollIntoView: Cosmos Tabs keeps the selected tab in view with it.
Element.prototype.scrollIntoView = () => {};

const KEY = 'bbui.preferences';
const stored = (): SavedFilter[] =>
  (JSON.parse(localStorage.getItem(KEY) ?? '{}') as { savedFilters?: SavedFilter[] })
    .savedFilters ?? [];
const seed = (...filters: Partial<SavedFilter>[]) =>
  localStorage.setItem(
    KEY,
    JSON.stringify({
      version: 1,
      savedFilters: filters.map((f, i) => ({
        id: `${i + 1}`,
        page: 'alerts',
        name: `f${i + 1}`,
        search: '',
        createdAt: i,
        ...f,
      })),
    })
  );

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{pathname + search}</output>;
}

function show(url: string, role: Role = 'operator') {
  const source = createSimulatorSource();
  return render(
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, () => {})}>
        <PreferencesProvider>
          <MemoryRouter initialEntries={[url]}>
            <LinkProvider component={AppLink}>
              <Routes>
                <Route path="/alerts" element={<Alerts />} />
                <Route path="/hosts" element={<Hosts />} />
                <Route path="/logs" element={<Logs />} />
              </Routes>
              <Where />
            </LinkProvider>
          </MemoryRouter>
        </PreferencesProvider>
      </RoleContext>
    </DataSourceProvider>
  );
}

const where = () => screen.getByTestId('where').textContent;
const openSaved = () => fireEvent.click(screen.getByRole('button', { name: /^Saved/ }));

beforeEach(() => localStorage.clear());

describe('saving filters', () => {
  it('saves the current filters under a name', () => {
    show('/alerts?state=firing&q=disk');
    fireEvent.click(screen.getByRole('button', { name: 'Save filter' }));
    const dialog = screen.getByRole('dialog');
    const name = within(dialog).getByLabelText('Name');
    expect(name).toHaveValue('Firing, "disk"');
    fireEvent.change(name, { target: { value: 'Disk problems' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(stored()).toMatchObject([
      { page: 'alerts', name: 'Disk problems', search: 'state=firing&q=disk' },
    ]);
  });

  it('refuses a name already used on the page, and leaves the existing filter alone', () => {
    seed({ name: 'Disk problems', search: 'q=old' });
    show('/alerts?q=disk');
    fireEvent.click(screen.getByRole('button', { name: 'Save filter' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Disk problems' } });
    expect(within(dialog).getByText('This name is already used')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(stored()).toMatchObject([{ name: 'Disk problems', search: 'q=old' }]);
  });

  it('refuses an empty name', () => {
    show('/alerts');
    fireEvent.click(screen.getByRole('button', { name: 'Save filter' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: '  ' } });
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('says to delete one when the page has 50', () => {
    seed(...Array.from({ length: 50 }, (_, i) => ({ name: `n${i}` })));
    show('/alerts');
    fireEvent.click(screen.getByRole('button', { name: 'Save filter' }));
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText('You have 50 saved filters on this page: delete one first')
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('saves the Hosts and Logs filters through their own parameters', () => {
    const hosts = show('/hosts?state=error&q=cn&foo=1');
    fireEvent.click(screen.getByRole('button', { name: 'Save filter' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
    hosts.unmount();
    show('/logs?host=cn01&range=1h&level=error');
    fireEvent.click(screen.getByRole('button', { name: 'Save filter' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
    expect(stored().map((f) => [f.page, f.search])).toEqual([
      ['hosts', 'state=error&q=cn'],
      ['logs', 'host=cn01&level=error&range=1h'],
    ]);
  });
});

describe('saving a Logs filter keeps the range in effect', () => {
  const saveLogs = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save filter' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
  };
  const withDefault = (defaultRange: string) =>
    localStorage.setItem(KEY, JSON.stringify({ version: 1, charts: { defaultRange } }));

  it('the Charts default, when the URL has none', () => {
    withDefault('6h');
    show('/logs');
    saveLogs();
    expect(stored().map((f) => f.search)).toEqual(['range=6h']);
  });

  it('an explicit 30m, under a 6h default', () => {
    withDefault('6h');
    show('/logs?range=30m');
    saveLogs();
    expect(stored().map((f) => f.search)).toEqual(['range=30m']);
  });

  it('the range picked in the session, on a Logs page opened without one', () => {
    show('/logs');
    fireEvent.change(screen.getByRole('combobox', { name: 'Time range' }), {
      target: { value: '6h' },
    });
    saveLogs();
    expect(stored().map((f) => f.search)).toEqual(['range=6h']);
  });
});

describe('opening saved filters', () => {
  it('the Saved menu opens one, and the page shows its filters', () => {
    seed({ name: 'Disk', search: 'state=firing&q=disk' }, { name: 'Other', page: 'hosts' });
    show('/alerts');
    openSaved();
    expect(screen.getByRole('menuitem', { name: 'Disk' })).toBeInTheDocument();
    // Another page's filters are not in this page's menu.
    expect(screen.queryByRole('menuitem', { name: 'Other' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Disk' }));
    expect(where()).toBe('/alerts?state=firing&q=disk');
    expect(screen.getByLabelText('Filter alerts')).toHaveValue('disk');
  });

  it('the items are links, so a new tab or a middle click opens the filter', () => {
    seed({ name: 'Disk', search: 'state=firing&q=disk' });
    show('/alerts');
    openSaved();
    expect(screen.getByRole('menuitem', { name: 'Disk' })).toHaveAttribute(
      'href',
      '/alerts?state=firing&q=disk'
    );
  });

  it('the Saved trigger is a secondary button with a chevron', () => {
    show('/alerts');
    const trigger = screen.getByRole('button', { name: /^Saved/ });
    // The size of the Save filter button beside it.
    const { getByRole } = render(<Button variant="secondary">Look</Button>);
    expect(trigger).toHaveClass(getByRole('button', { name: 'Look' }).className, { exact: true });
    // The chevron, after the label, is not read out.
    expect(trigger.lastElementChild?.tagName).toBe('svg');
    expect(trigger.lastElementChild).toHaveAttribute('aria-hidden', 'true');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    openSaved();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });

  it('says so when nothing is saved', () => {
    show('/alerts');
    openSaved();
    expect(screen.getByRole('menuitem', { name: 'Nothing saved yet' })).toBeDisabled();
  });

  it('a Logs filter sets the range when opened', () => {
    seed({ page: 'logs', name: 'Hour', search: 'host=cn01&range=1h' });
    show('/logs');
    openSaved();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Hour' }));
    expect(where()).toBe('/logs?host=cn01&range=1h');
    expect(screen.getByLabelText('Hosts')).toHaveValue('cn01');
    expect(screen.getByRole('combobox', { name: 'Time range' })).toHaveValue('1h');
  });

  it('a Hosts filter sets the states and the search', () => {
    seed({ page: 'hosts', name: 'Down', search: 'state=error&q=cn' });
    show('/hosts');
    openSaved();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Down' }));
    expect(where()).toBe('/hosts?state=error&q=cn');
    expect(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ })).toHaveValue('cn');
  });
});

describe('the Save dialog and the focus', () => {
  const openDialog = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save filter' }));
    return screen.getByRole('dialog');
  };

  it('opens on the Name field', () => {
    show('/alerts?q=disk');
    expect(within(openDialog()).getByLabelText('Name')).toHaveFocus();
  });

  it('saves on Enter, and the focus goes back to Save filter', () => {
    show('/alerts?q=disk');
    const name = within(openDialog()).getByLabelText('Name');
    fireEvent.change(name, { target: { value: 'Disk' } });
    fireEvent.keyDown(name, { key: 'Enter' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(stored()).toMatchObject([{ name: 'Disk' }]);
    expect(screen.getByRole('button', { name: 'Save filter' })).toHaveFocus();
  });

  it('leaves Enter alone while an input method is composing', () => {
    show('/alerts?q=disk');
    const name = within(openDialog()).getByLabelText('Name');
    fireEvent.keyDown(name, { key: 'Enter', isComposing: true });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(stored()).toEqual([]);
  });

  it('returns the focus to Save filter on Cancel and on Escape', () => {
    show('/alerts?q=disk');
    fireEvent.click(within(openDialog()).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Save filter' })).toHaveFocus();
    openDialog();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save filter' })).toHaveFocus();
  });

  it('ties the refusal to the field', () => {
    seed({ name: 'Disk', search: 'q=old' });
    show('/alerts?q=disk');
    const name = within(openDialog()).getByLabelText('Name');
    fireEvent.change(name, { target: { value: 'Disk' } });
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveAccessibleDescription('This name is already used');
  });

  it('saves the group of the Hosts page, but not for a viewer, whose page ignores it', () => {
    const first = show('/hosts?group=fn_gpu&state=ok');
    expect(within(openDialog()).getByLabelText('Name')).toHaveValue('Ok, group fn_gpu');
    first.unmount();
    show('/hosts?group=fn_gpu&state=ok', 'viewer');
    const dialog = within(openDialog());
    expect(dialog.getByLabelText('Name')).toHaveValue('Ok');
    expect(dialog.getByText(/^Keeps the states, the node set and the search now/)).toBeVisible();
  });

  it('opens a filter saved with a group from the menu', async () => {
    seed({ page: 'hosts', name: 'Rack g03', search: 'state=ok&group=rack_g03' });
    show('/hosts');
    openSaved();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rack g03' }));
    expect(where()).toBe('/hosts?state=ok&group=rack_g03');
    expect(await screen.findByText('16 of 488 hosts')).toBeInTheDocument();
  });

  it('saves the filters of the rules, and opens them on Rules again', () => {
    show('/alerts?tab=rules&rule=critical&q=memory');
    const dialog = within(openDialog());
    expect(
      dialog.getByText(/^Keeps the chip and the search of the rules now set on this page/)
    ).toBeVisible();
    expect(dialog.getByLabelText('Name')).toHaveValue('Rules: critical, "memory"');
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    fireEvent.click(screen.getByRole('tab', { name: /^Alerts/ }));
    expect(where()).toBe('/alerts');
    openSaved();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rules: critical, "memory"' }));
    expect(where()).toBe('/alerts?tab=rules&rule=critical&q=memory');
    expect(screen.getByRole('table', { name: 'Rules' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ })).toHaveValue(
      'memory'
    );
    expect(screen.getByRole('button', { name: /^Critical/, pressed: true })).toBeInTheDocument();
  });

  it('describes what each page saves', () => {
    show('/hosts');
    expect(
      within(openDialog()).getByText(/the states, the group, the node set and the search/)
    ).toBeInTheDocument();
  });
});
