import { toast } from '@sckyzo/cosmos-react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import {
  MemoryRouter,
  RouterProvider,
  createMemoryRouter,
  useBlocker,
  useLocation,
  useNavigate,
} from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { BatchRunner } from '../components/actions/BatchRunner';
import { names } from '../components/actions/fixtures/dialog';
import { ADMIN_ONLY, jobWaitMs } from '../components/actions/guards';
import { NO_SLURM_NODE } from '../data/plans';
import { DataSourceProvider, type DataSource } from '../data/source';
import { createSimulatorSource } from '../sim';
import { handTicked } from '../test-ticks';
import { DEFAULT_APPEARANCE } from './appearance';
import { Palette } from './Palette';
import { useRouteFocus } from './routeFocus';
import { DEFAULT_PREFERENCES } from './preferences';
import { PreferencesContext } from './preferencesContext';
import type { SavedFilter } from './savedFilters';
import { RoleContext, roleValue, type Role } from './role';
import { CAN_NOTHING } from '../data/fixtures/can';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    dismiss: vi.fn(),
  }),
}));

// cmdk scrolls the selected item into view; jsdom has no layout.
beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

// A leave guard, as Settings has when it holds unsaved changes, and a button that navigates as the
// Director does: it marks itself `data-keep-focus`.
function Gate() {
  const [on, setOn] = useState(true);
  const blocker = useBlocker(on);
  const navigate = useNavigate();
  return (
    <>
      {blocker.state === 'blocked' && (
        <div role="alertdialog" aria-label="Discard?">
          <button onClick={() => blocker.reset?.()}>Stay</button>
        </div>
      )}
      <button onClick={() => setOn(false)}>Lift the guard</button>
      <button data-keep-focus onClick={() => void navigate('/hosts')}>
        Director step
      </button>
    </>
  );
}

function Host({
  onShortcuts,
  startOpen,
  guarded = false,
}: {
  onShortcuts: () => void;
  startOpen: boolean;
  guarded?: boolean;
}) {
  useRouteFocus();
  const [open, setOpen] = useState(startOpen);
  // The Shell's batches, which a power change of several batches goes to.
  return (
    <BatchRunner>
      <button onClick={() => setOpen(true)}>Open the palette</button>
      <Palette open={open} onOpenChange={setOpen} onShowShortcuts={onShortcuts} />
      <main>
        {useLocation().pathname === '/hosts' ? <h1 key="hosts">Hosts</h1> : <h1>Overview</h1>}
      </main>
      {guarded && <Gate />}
      <p data-testid="path">{useLocation().pathname}</p>
      <p data-testid="search">{useLocation().search}</p>
    </BatchRunner>
  );
}

function open(
  role: Role = 'operator',
  savedFilters: SavedFilter[] = [],
  startOpen = true,
  guarded = false,
  source: DataSource = createSimulatorSource()
) {
  const acts = {
    ...source.act,
    probe: vi.fn(source.act.probe),
    drain: vi.fn(source.act.drain),
    maintStart: vi.fn(source.act.maintStart),
    power: vi.fn(source.act.power),
  };
  const recordAction = vi.fn(source.store.recordAction);
  const onShortcuts = vi.fn();
  const spied: DataSource = { ...source, act: acts, store: { ...source.store, recordAction } };
  render(
    <DataSourceProvider source={spied}>
      <PreferencesContext
        value={{
          preferences: { ...DEFAULT_PREFERENCES, savedFilters },
          setPreference: () => {},
          appearance: DEFAULT_APPEARANCE,
          setAppearance: () => {},
        }}
      >
        <RoleContext value={roleValue({ user: 'jdoe', role }, spied.can, () => {})}>
          {guarded ? (
            // `useBlocker` needs a data router.
            <RouterProvider
              router={createMemoryRouter([
                {
                  path: '*',
                  element: <Host onShortcuts={onShortcuts} startOpen={startOpen} guarded />,
                },
              ])}
              useTransitions={false}
            />
          ) : (
            <MemoryRouter>
              <Host onShortcuts={onShortcuts} startOpen={startOpen} />
            </MemoryRouter>
          )}
        </RoleContext>
      </PreferencesContext>
    </DataSourceProvider>
  );
  return { acts, onShortcuts, recordAction };
}

const type = (text: string) =>
  fireEvent.change(screen.getByRole('combobox'), { target: { value: text } });
const item = (name: string | RegExp) => screen.getByRole('option', { name });
const textbox = (dialog: HTMLElement, name: RegExp) =>
  within(dialog).getByRole('textbox', { name });

const SAVED: SavedFilter[] = [
  { id: '1', page: 'alerts', name: 'Disk problems', search: 'state=firing&q=disk', createdAt: 1 },
  { id: '2', page: 'logs', name: 'Boot errors', search: 'level=error&range=1h', createdAt: 2 },
];

describe('the command palette', () => {
  it('gives the focus back to what had it, on Escape and on a probe', () => {
    open('operator', [], false);
    const opener = screen.getByRole('button', { name: 'Open the palette' });
    act(() => opener.focus());
    fireEvent.click(opener);
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(opener).toHaveFocus();

    act(() => opener.focus());
    fireEvent.click(opener);
    type('c001');
    fireEvent.click(item('Probe now'));
    expect(opener).toHaveFocus();
  });

  it('says the rack and the state of a host, and the state alone for one with no rack', () => {
    const base = createSimulatorSource();
    const from = base.getSnapshot();
    const hosts = from.hosts.map((h) => (h.name === 'c002' ? { ...h, rack: null } : h));
    const snapshot = { ...from, hosts };
    open('operator', [], true, false, { ...base, getSnapshot: () => snapshot });
    type('c001');
    expect(item(/^c001/)).toHaveTextContent('r01, ok');
    type('c002');
    expect(item(/^c002/)).toHaveTextContent(/^c002\s*ok$/);
  });

  it('lists the saved filters, and opens one on its page', () => {
    open('operator', SAVED);
    type('saved');
    const group = item(/Disk problems/).closest('[cmdk-group]')!;
    expect(group).toHaveTextContent('Saved filters');
    expect(item(/Boot errors/)).toBeInTheDocument();
    fireEvent.click(item(/Boot errors/));
    expect(screen.getByTestId('path')).toHaveTextContent('/logs');
    expect(screen.getByTestId('search')).toHaveTextContent('?level=error&range=1h');
  });

  it('finds a saved filter by its name', () => {
    open('operator', SAVED);
    type('disk prob');
    expect(item(/Disk problems/)).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Boot errors/ })).toBeNull();
  });

  it('leaves out the saved filters of a page the viewer cannot open', () => {
    open('viewer', SAVED);
    type('saved');
    expect(item(/Disk problems/)).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Boot errors/ })).toBeNull();
  });

  it.each<Role>(['viewer', 'operator', 'admin'])(
    'lists Profile for every role, and opens /profile (%s)',
    (role) => {
      open(role);
      type('profile');
      fireEvent.click(item(/Profile/));
      expect(screen.getByTestId('path')).toHaveTextContent('/profile');
    }
  );

  it('lists Settings for an admin only, and opens /settings with it', () => {
    open('operator');
    type('settings');
    expect(screen.queryByRole('option', { name: /Settings/ })).toBeNull();
    cleanup();
    open('admin');
    type('settings');
    fireEvent.click(item(/Settings/));
    expect(screen.getByTestId('path')).toHaveTextContent('/settings');
  });

  it('lists Keyboard shortcuts, and opens the help with it', () => {
    const { onShortcuts } = open('viewer');
    type('shortcuts');
    fireEvent.click(item(/Keyboard shortcuts/));
    expect(onShortcuts).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it.each(['help', '?', 'keys'])('finds Keyboard shortcuts when %s is typed', (text) => {
    open('viewer');
    type(text);
    expect(item(/Keyboard shortcuts/)).toBeInTheDocument();
  });

  it('files Keyboard shortcuts under Help, not under Pages', () => {
    open('viewer');
    type('shortcuts');
    const group = item(/Keyboard shortcuts/).closest('[cmdk-group]')!;
    expect(group).toHaveTextContent('Help');
    expect(group).not.toHaveTextContent('Pages');
  });

  it('lists the pages, and the hosts that match what is typed', () => {
    open();
    expect(item(/Overview/)).toBeInTheDocument();
    expect(item(/Logs/)).toBeInTheDocument();
    type('g04');
    expect(item(/g042/)).toBeInTheDocument();
  });

  it('opens the host on Enter when its exact name is typed, and probes nothing', () => {
    const { acts } = open();
    type('c017');
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent('c017');
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    expect(screen.getByTestId('path')).toHaveTextContent('/hosts/c017');
    expect(acts.probe).not.toHaveBeenCalled();
  });

  describe('the racks', () => {
    const racks = () => within(screen.getByRole('group', { name: 'Racks' })).getAllByRole('option');
    const enter = () => fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    /** The simulator with other racks: `rackOf` gives the one of a host. */
    const withRacks = (rackOf: (name: string) => string | null): DataSource => {
      const source = createSimulatorSource();
      const from = source.getSnapshot();
      const hosts = from.hosts.map((h) => ({ ...h, rack: rackOf(h.name) }));
      const snapshot = { ...from, hosts };
      return { ...source, getSnapshot: () => snapshot };
    };

    it('are listed by what is typed, 5 at most, after the hosts, with their number of hosts', () => {
      open();
      type('g0');
      expect(racks().map((r) => r.textContent)).toEqual([
        'g0116 hosts',
        'g0216 hosts',
        'g0316 hosts',
        'g0416 hosts',
      ]);
      const groups = screen.getAllByRole('group').map((g) => g.getAttribute('aria-labelledby'));
      expect(
        groups.indexOf(screen.getByRole('group', { name: 'Hosts' }).getAttribute('aria-labelledby'))
      ).toBeLessThan(
        groups.indexOf(screen.getByRole('group', { name: 'Racks' }).getAttribute('aria-labelledby'))
      );
      type('rack r');
      expect(racks()).toHaveLength(5);
    });

    it('open their hosts on Enter when no host has that name', () => {
      open();
      type('r05');
      expect(racks()[0]).toHaveAttribute('aria-selected', 'true');
      enter();
      expect(screen.getByTestId('path')).toHaveTextContent('/hosts');
      expect(screen.getByTestId('search')).toHaveTextContent('?nodes=c%5B129-160%5D');
    });

    it('leave Enter to a host that the text begins', () => {
      open();
      type('g03');
      expect(racks().map((r) => r.textContent)).toContain('g0316 hosts');
      expect(item(/^g030/)).toHaveAttribute('aria-selected', 'true');
      enter();
      expect(screen.getByTestId('path')).toHaveTextContent('/hosts/g030');
    });

    it('leave Enter to a host that has the text inside its name', () => {
      const source = withRacks(() => 'r05');
      const from = source.getSnapshot();
      const hosts = from.hosts.slice(0, 4).map((h, i) => ({ ...h, name: `gpu-r05-n${i + 1}` }));
      const snapshot = { ...from, hosts };
      open('operator', [], true, false, { ...source, getSnapshot: () => snapshot });
      type('r05');
      expect(racks()).toHaveLength(1);
      expect(item(/^gpu-r05-n1/)).toHaveAttribute('aria-selected', 'true');
      enter();
      expect(screen.getByTestId('path')).toHaveTextContent('/hosts/gpu-r05-n1');
    });

    it('are not listed for the letters of the word "rack"', () => {
      open();
      type('a');
      expect(screen.queryByRole('group', { name: 'Racks' })).toBeNull();
      type('rac');
      expect(racks()).toHaveLength(5);
    });

    it('put those that the text begins first', () => {
      open(
        'operator',
        [],
        true,
        false,
        withRacks((name) => `${name < 'c010' ? 'ar1' : 'r1'}`)
      );
      type('r1');
      expect(racks().map((r) => r.textContent![0])).toEqual(['r', 'a']);
    });

    it('lead to the list of the racks where their hosts are too many for an address', () => {
      const source = withRacks(() => 'r1');
      const [first] = source.getSnapshot().hosts;
      const hosts = Array.from({ length: 700 }, (_, i) => ({
        ...first!,
        name: `x${i * 2 + 1000}`,
      }));
      const snapshot = { ...source.getSnapshot(), hosts };
      open('operator', [], true, false, { ...source, getSnapshot: () => snapshot });
      type('r1');
      enter();
      expect(screen.getByTestId('search')).toHaveTextContent('?tab=racks');
    });

    it('are not there for a viewer, nor before anything is typed', () => {
      open('viewer');
      type('r05');
      expect(screen.queryByRole('group', { name: 'Racks' })).toBeNull();
      cleanup();
      open();
      expect(screen.queryByRole('group', { name: 'Racks' })).toBeNull();
    });
  });

  it('opens /hosts?nodes=c%5B001-004%5D on Enter on a node set, and runs nothing', () => {
    const { acts } = open();
    type('c[001-004]');
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Show these hosts');
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    expect(screen.getByTestId('path')).toHaveTextContent('/hosts');
    expect(screen.getByTestId('search')).toHaveTextContent('?nodes=c%5B001-004%5D');
    for (const spy of [acts.probe, acts.drain, acts.power]) expect(spy).not.toHaveBeenCalled();
  });

  it('probes the set on ArrowDown then Enter', () => {
    const { acts } = open();
    type('c[001-004]');
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Probe now');
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    expect(acts.probe).toHaveBeenCalledWith(['c001', 'c002', 'c003', 'c004'], 'jdoe');
  });

  it('keeps Show these hosts one arrow key away from the host typed, the actions two', () => {
    open();
    type('c017');
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Show these hosts');
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Probe now');
  });

  it('offers Probe now, Drain…, Start maintenance… and Power reset… on a node set', () => {
    const { acts } = open();
    type('c[001-004]');
    for (const name of ['Probe now', 'Drain…', 'Start maintenance…', 'Power reset…']) {
      // Power reset… is there for an operator too, disabled with why.
      expect(item(name)).toBeInTheDocument();
    }
    fireEvent.click(item('Probe now'));
    expect(acts.probe).toHaveBeenCalledWith(['c001', 'c002', 'c003', 'c004'], 'jdoe');
    expect(toast.success).toHaveBeenCalledWith('Probe now on 4 nodes', expect.anything());
  });

  it('keeps a disabled set action in its place, after the enabled ones', async () => {
    open();
    type('c[001-017]');
    // cmdk sorts what is typed after a frame: let it.
    await act(async () => {
      await new Promise((done) => requestAnimationFrame(done));
    });
    // In the set's own group, so that a screen reader hears which nodes it is for.
    const group = screen.getByRole('group', { name: '17 nodes: c[001-017]' });
    // The options in the order drawn, each by the start of its text: its name.
    const texts = within(group)
      .getAllByRole('option')
      .map((el) => el.textContent ?? '');
    const at = (name: string) => texts.findIndex((text) => text.startsWith(name));
    const order = ['Show these hosts', 'Probe now', 'Drain…', 'Start maintenance…', 'Power reset…'];
    expect(order.map(at)).toEqual(order.map((_, i) => i));
    expect(item('Power reset…')).toHaveAttribute('aria-disabled', 'true');
  });

  it('counts a set of more than 999 nodes as the other pages do', () => {
    const { source, tick } = handTicked(createSimulatorSource());
    tick((s) => ({
      ...s,
      hosts: Array.from({ length: 1200 }, (_, i) => ({
        ...s.hosts[0]!,
        name: `n${String(i + 1).padStart(4, '0')}`,
      })),
    }));
    open('operator', [], true, false, source);
    type('n[0001-1200]');
    // The query of the test would read the no-break space as a plain one.
    expect(screen.getByText('n[0001-1200]').parentElement!.textContent).toBe(
      '1\u00a0200 nodes: n[0001-1200]'
    );
  });

  it("captions the node set in its own case: '17 nodes', then c[001-017]", () => {
    open();
    type('c[001-017]');
    const set = screen.getByText('c[001-017]');
    // The caption is drawn in capitals: the set keeps its own case, in the mono font.
    expect(set).toHaveClass('normal-case', 'font-mono');
    expect(set.parentElement).toHaveTextContent(/^17 nodes: c\[001-017\]$/);
  });

  it('asks a reason before it drains, then shows the result', () => {
    const { acts } = open();
    type('c[001-002]');
    fireEvent.click(item('Drain…'));
    const dialog = screen.getByRole('dialog', { name: 'Drain 2 nodes' });
    // Opened from the palette, the reason starts empty.
    expect(textbox(dialog, /^Reason/)).toHaveValue('');
    expect(within(dialog).getByRole('button', { name: 'Drain 2 nodes' })).toBeDisabled();
    expect(acts.drain).not.toHaveBeenCalled();
    fireEvent.change(textbox(dialog, /^Reason/), { target: { value: 'disk swap' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Drain 2 nodes' }));
    expect(acts.drain).toHaveBeenCalledWith(['c001', 'c002'], 'disk swap', 'jdoe');
    expect(within(dialog).getByRole('heading', { name: /^Drain: / })).toBeInTheDocument();
  });

  it('Drain… on c[001-004] writes "Drain" and its reason in the journal', () => {
    const { recordAction } = open();
    type('c[001-004]');
    fireEvent.click(item('Drain…'));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(textbox(dialog, /^Reason/), { target: { value: 'disk swap' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Drain 4 nodes' }));
    expect(recordAction).toHaveBeenCalledWith(
      { hosts: ['c001', 'c002', 'c003', 'c004'], action: 'Drain', text: 'disk swap' },
      'jdoe'
    );
  });

  it('Drain… on c[001-017] leaves out c017, drained already, and asks no count for the 16 left', () => {
    open();
    type('c[001-017]');
    fireEvent.click(item('Drain…'));
    const dialog = screen.getByRole('dialog', { name: 'Drain 16 nodes' });
    expect(within(dialog).getByText('Left out: c017 (already drained)')).toBeInTheDocument();
    expect(within(dialog).queryByRole('textbox', { name: /^Type \d+ to confirm/ })).toBeNull();
  });

  it('Start maintenance… on c[001-017] asks "Type 17 to confirm"', () => {
    const { acts } = open();
    type('c[001-017]');
    fireEvent.click(item('Start maintenance…'));
    const dialog = screen.getByRole('dialog', { name: 'Start maintenance on 17 nodes' });
    fireEvent.change(textbox(dialog, /^Reason/), { target: { value: 'firmware' } });
    const confirm = within(dialog).getByRole('button', { name: 'Start maintenance on 17 nodes' });
    expect(confirm).toBeDisabled();
    fireEvent.change(textbox(dialog, /^Type 17 to confirm/), { target: { value: '17' } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    expect(acts.maintStart).toHaveBeenCalledExactlyOnceWith(names(17), 'firmware', 'jdoe');
  });

  it(`Power reset… on two nodes is disabled for an operator with "${ADMIN_ONLY}"`, () => {
    const { acts } = open();
    type('c[001-002]');
    const reset = item('Power reset…');
    expect(reset).toHaveAttribute('aria-disabled', 'true');
    expect(reset).toHaveAccessibleDescription(ADMIN_ONLY);
    // Picking it does nothing: the palette stays open, and no action dialog comes.
    fireEvent.click(reset);
    expect(screen.getByRole('combobox')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: /^Power reset/ })).toBeNull();
    expect(acts.power).not.toHaveBeenCalled();
  });

  it("Power reset… on one node is the operator's: it asks a reason, then resets", () => {
    const { acts } = open();
    type('c001');
    fireEvent.click(item('Power reset…'));
    const dialog = screen.getByRole('dialog', { name: 'Power reset c001' });
    fireEvent.change(textbox(dialog, /^Reason/), { target: { value: 'hung' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Power reset c001' }));
    expect(acts.power).toHaveBeenCalledExactlyOnceWith(['c001'], 'reset', 'jdoe');
  });

  it('Power reset… on c[001-051] for the admin goes in 2 batches', () => {
    const { acts } = open('admin');
    type('c[001-051]');
    fireEvent.click(item('Power reset…'));
    const dialog = screen.getByRole('dialog', { name: 'Power reset 51 nodes' });
    expect(within(dialog).getByText(/^51 nodes in 2 batches of 50/)).toBeInTheDocument();
    fireEvent.change(textbox(dialog, /^Reason/), { target: { value: 'firmware' } });
    fireEvent.change(textbox(dialog, /^Type 51 to confirm/), { target: { value: '51' } });
    // The batches go on the Shell's timers.
    vi.useFakeTimers();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Power reset 51 nodes' }));
    expect(acts.power).toHaveBeenCalledTimes(1);
    const [first] = vi.mocked(acts.power).mock.lastCall!;
    expect(first).toHaveLength(50);
    expect(
      within(dialog).getByRole('group', { name: /^Not sent yet: batch 2 at / })
    ).toBeInTheDocument();
    // The job of these packs never ends: the next batch goes after the longest wait.
    act(() => vi.advanceTimersByTime(jobWaitMs(50)));
    const last = names(51).filter((name) => !first.includes(name));
    expect(acts.power).toHaveBeenLastCalledWith(last, 'reset', 'jdoe');
    expect(acts.power).toHaveBeenCalledTimes(2);
  });

  it.each(['Power reset…', 'Drain…'])(
    'gives the focus back to the opener when %s is cancelled',
    (name) => {
      open('admin', [], false);
      const opener = screen.getByRole('button', { name: 'Open the palette' });
      act(() => opener.focus());
      fireEvent.click(opener);
      type('c[001-002]');
      fireEvent.click(item(name));
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(opener).toHaveFocus();
    }
  );

  it.each(['Power reset…', 'Drain…'])(
    'gives the focus to the page heading when %s is cancelled and nothing had the focus',
    (name) => {
      // Opened at once, with the focus on <body>: Cosmos has nothing to give it back to.
      open('admin');
      type('c[001-002]');
      fireEvent.click(item(name));
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByRole('heading', { name: 'Overview' })).toHaveFocus();
    }
  );

  it('gives the focus back to the opener when a jump stays on the same page', () => {
    open('operator', [], false);
    const opener = screen.getByRole('button', { name: 'Open the palette' });
    act(() => opener.focus());
    fireEvent.click(opener);
    // The tests start on "/": Overview is the page we are on.
    fireEvent.click(item(/Overview/));
    expect(screen.getByTestId('path')).toHaveTextContent('/');
    expect(opener).toHaveFocus();
  });

  it("puts the focus on the new page's h1 on a jump to another page, once the palette has closed", () => {
    open('operator', [], false);
    const opener = screen.getByRole('button', { name: 'Open the palette' });
    act(() => opener.focus());
    fireEvent.click(opener);
    fireEvent.click(item(/Hosts/));
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByTestId('path')).toHaveTextContent('/hosts');
    // As the jump commits, not a frame later: nothing is left to race the palette's own close.
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('takes no focus from the Director when a later page change reaches a jump the guard stopped', () => {
    open('operator', [], false, true);
    const opener = screen.getByRole('button', { name: 'Open the palette' });
    act(() => opener.focus());
    fireEvent.click(opener);
    fireEvent.click(item(/Hosts/));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent('/');
    fireEvent.click(screen.getByRole('button', { name: 'Stay' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lift the guard' }));
    const step = screen.getByRole('button', { name: 'Director step' });
    act(() => step.focus());
    fireEvent.click(step);
    expect(screen.getByTestId('path')).toHaveTextContent('/hosts');
    expect(step).toHaveFocus();
  });

  it.each(['Power reset…', 'Drain…'])('keeps the focus in the dialog %s opens', (name) => {
    open('admin', [], false);
    const opener = screen.getByRole('button', { name: 'Open the palette' });
    act(() => opener.focus());
    fireEvent.click(opener);
    type('c[001-002]');
    fireEvent.click(item(name));
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
  });

  it(`shows Drain… on a set with no Slurm node, disabled with "${NO_SLURM_NODE}"`, () => {
    open();
    type('io[01-02]');
    expect(item('Probe now')).toBeInTheDocument();
    const drain = item('Drain…');
    expect(drain).toHaveAttribute('aria-disabled', 'true');
    expect(drain).toHaveAccessibleDescription(NO_SLURM_NODE);
  });

  it('gives a viewer the pages that open for them, and no action', () => {
    open('viewer');
    expect(item(/Overview/)).toBeInTheDocument();
    expect(item(/Alerts/)).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Slurm/ })).toBeNull();
    type('c[001-004]');
    expect(screen.queryByRole('option', { name: 'Probe now' })).toBeNull();
    expect(screen.queryByRole('option', { name: /c001/ })).toBeNull();
  });

  it('lists the hosts and the node sets for an operator, and no action, on a source with no action', () => {
    open('operator', [], true, false, { ...createSimulatorSource(), can: CAN_NOTHING });
    type('c[001-004]');
    expect(item(/^Show these hosts/)).toBeInTheDocument();
    for (const name of [/^Probe now/, /^Drain/, /^Start maintenance/, /^Power reset/]) {
      expect(screen.queryByRole('option', { name })).toBeNull();
    }
    type('c001');
    expect(screen.queryByRole('option', { name: /^Probe now/ })).toBeNull();
    fireEvent.click(item(/^c001/));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
