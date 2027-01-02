// Several hosts of the Hosts page at once: the boxes, the bar over the table and its actions.
import { LinkProvider } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppLink } from '../../app/AppLink';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { BatchRunner } from '../../components/actions/BatchRunner';
import { dialogSource, names } from '../../components/actions/fixtures/dialog';
import { CAN_ALL, CAN_NOTHING } from '../../data/fixtures/can';
import type { Host, Snapshot } from '../../data/model';
import { DataSourceProvider, type Can, type DataSource } from '../../data/source';
import { setWindowWidth } from '../../test-window';
import { Hosts } from '../Hosts';

// jsdom has no scrollIntoView: Cosmos Tabs keeps the selected tab in view with it.
Element.prototype.scrollIntoView = () => {};

function PickGroup() {
  const navigate = useNavigate();
  return <button onClick={() => void navigate('/hosts?group=rack_g03')}>Pick a group</button>;
}

/** The page on the seeded cluster, whose clock is still: a new snapshot comes when the test says. */
async function open({
  path = '/hosts',
  role = 'operator',
  can = CAN_ALL,
  groups,
}: {
  path?: string;
  role?: Role;
  can?: Can;
  groups?: DataSource['queryProbeGroups'];
} = {}) {
  const harness = dialogSource(undefined, can);
  let shape = (s: Snapshot): Snapshot => s;
  let last: { from: Snapshot; shape: typeof shape; to: Snapshot } | null = null;
  const source: DataSource = {
    ...harness.source,
    ...(groups && { queryProbeGroups: groups }),
    getSnapshot() {
      const from = harness.source.getSnapshot();
      if (last?.from !== from || last.shape !== shape) last = { from, shape, to: shape(from) };
      return last.to;
    },
  };
  const claim = vi.spyOn(source.store, 'claim');
  const page = (as: Role) => (
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role: as }, can, () => {})}>
        <MemoryRouter initialEntries={[path]}>
          <LinkProvider component={AppLink}>
            <BatchRunner>
              <Hosts />
              <PickGroup />
            </BatchRunner>
          </LinkProvider>
        </MemoryRouter>
      </RoleContext>
    </DataSourceProvider>
  );
  const { rerender } = await act(async () => render(page(role)));
  return {
    packs: harness.packs,
    claim,
    become: (as: Role) => rerender(page(as)),
    /** A new snapshot, which `next` changes. */
    snapshot(next: (s: Snapshot) => Snapshot = (s) => s) {
      // Every host is another object, as after each read.
      shape = (s) => next({ ...s, hosts: s.hosts.map((h) => ({ ...h })) });
      act(() => harness.publish([]));
    },
  };
}

const bodyRows = () =>
  screen.getAllByRole('row').filter((row) => within(row).queryAllByRole('cell').length > 0);
const box = (host: string) => screen.getByRole('checkbox', { name: `Select row ${host}` });
const everyBox = () => screen.getByRole('checkbox', { name: 'Select all rows' });
const tick = (...hosts: string[]) => hosts.forEach((host) => fireEvent.click(box(host)));
const setNodes = (text: string) => {
  const field = screen.getByRole('textbox', { name: 'Nodes' });
  fireEvent.change(field, { target: { value: text } });
  fireEvent.blur(field);
};
const search = (text: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ }), {
    target: { value: text },
  });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
/** "4 selected", or null when there is no bar. */
const count = () => inBar(/^\d+ selected$/);
const barBox = () => document.querySelector<HTMLElement>('[data-selection-bar]');
const bar = () => within(barBox()!);
const inBar = (text: RegExp) => {
  const el = barBox();
  return el && (within(el).queryByText(text)?.textContent ?? null);
};
const hidden = () => inBar(/not in this list$/);
/** What a screen reader is told of the selection, or null with no place to say it. */
const said = () => screen.queryByRole('status', { name: 'Selected hosts' })?.textContent ?? null;
/** Picks a value in the filter of a column, and closes it. */
const filter = (column: string, value: string) => {
  fireEvent.click(button(`Filter ${column}`));
  fireEvent.click(screen.getByRole('checkbox', { name: value }));
  // Its name now says how many values are picked.
  fireEvent.click(button(new RegExp(`^Filter ${column}`)));
};
const pick = (item: RegExp) => {
  fireEvent.click(button(/^Actions/));
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
};
const tab = (name: RegExp) => fireEvent.click(screen.getByRole('tab', { name }));
const list = () => screen.getByRole('group', { name: 'Host list' });
const FOUR = ['c145', 'c330', 'c017', 'c098'];

describe('the boxes of the hosts', () => {
  it.each(['operator', 'admin'] as const)('are there for an %s', async (role) => {
    await open({ role });
    expect(everyBox()).toBeInTheDocument();
    expect(screen.getAllByRole('checkbox', { name: /^Select row / })).toHaveLength(50);
    expect(count()).toBeNull();
  });

  it('are there on a source with no action, for a note', async () => {
    await open({ can: CAN_NOTHING });
    tick('c145');
    expect(bar().queryByRole('button', { name: 'Power' })).toBeNull();
    expect(bar().queryByRole('button', { name: 'Probe now' })).toBeNull();
    fireEvent.click(button('Actions'));
    expect(screen.getAllByRole('menuitem')).toHaveLength(1);
    expect(screen.getByRole('menuitem', { name: /^Add note…/ })).toBeEnabled();
  });

  it('are not for a viewer', async () => {
    await open({ role: 'viewer' });
    expect(bodyRows()).toHaveLength(50);
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('the one of the header takes the hosts of every page, and gives them back', async () => {
    await open({ path: '/hosts?nodes=c[001-060]' });
    expect(bodyRows()).toHaveLength(50);
    fireEvent.click(everyBox());
    expect(count()).toBe('60 selected');
    expect(screen.getByTitle('c[001-060]')).toBeInTheDocument();
    fireEvent.click(everyBox());
    expect(count()).toBeNull();
  });

  it('the one of the header takes the hosts of a link that are still there, not the cluster', async () => {
    await open({ path: '/hosts?nodes=c[001-004],c[998-999]' });
    fireEvent.click(everyBox());
    expect(count()).toBe('4 selected');
    expect(screen.getByTitle('c[001-004]')).toBeInTheDocument();
  });

  it('are on the cards of a phone, beside their link', async () => {
    setWindowWidth(390);
    await open();
    const cards = within(screen.getByRole('list', { name: 'Hosts' }));
    fireEvent.click(cards.getByRole('checkbox', { name: 'Select row c145' }));
    expect(count()).toBe('1 selected');
    expect(bar().getByText('c145')).toHaveAttribute('title', 'c145');
  });
});

describe('the bar of the selected hosts', () => {
  it('has the count, Clear, the node set, then the three controls and the search', async () => {
    await open();
    tick(...FOUR);
    const set = bar().getByText('c[017,098,145,330]');
    expect(set).toHaveAttribute('title', 'c[017,098,145,330]');
    expect(hidden()).toBeNull();
    const inOrder = [
      bar().getByText('4 selected'),
      bar().getByRole('button', { name: 'Clear' }),
      set,
      bar().getByRole('button', { name: 'Probe now' }),
      bar().getByRole('button', { name: 'Power' }),
      bar().getByRole('button', { name: 'Actions, 2 to handle' }),
    ];
    for (const [i, el] of inOrder.slice(1).entries()) {
      expect(inOrder[i]!.compareDocumentPosition(el)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    }
  });

  it.each([
    ['the node set', () => setNodes('c[001-004]')],
    ['a state', () => fireEvent.click(button(/^Error/)), 32],
    ['the search', () => search('c00'), 28],
  ])('says how many hosts %s hides', async (_, narrow, away = 28) => {
    await open({ path: '/hosts?nodes=c[001-004,101-128]' });
    fireEvent.click(everyBox());
    expect(hidden()).toBeNull();
    narrow();
    expect(count()).toBe('32 selected');
    expect(hidden()).toBe(`${away} not in this list`);
    expect(screen.getByTitle('c[001-004,101-128]')).toBeInTheDocument();
  });

  // The count is the app's and the rows are Cosmos's: the rules of the two must stay the same.
  it.each([
    ['a search', () => search(' C01 '), 2],
    ['a search in a column', () => search('r11'), 1],
    ['the filter of a column', () => filter('Slurm', 'Drained'), 5],
    [
      'the filters of two columns',
      () => {
        filter('Slurm', 'Drained');
        filter('Supervision', 'Maintenance');
      },
      3,
    ],
    [
      'a search and the filter of a column',
      () => {
        search('c0');
        filter('Slurm', 'Drained');
      },
      2,
    ],
  ])('counts as hidden the selected hosts that %s leaves no row to', async (_, narrow, left) => {
    await open();
    const selected = [...FOUR, 'io07', 'c211', 'c212', 'g013', 'c001', 'c012'];
    tick(...selected);
    narrow();
    const ticked = screen
      .getAllByRole('checkbox', { name: /^Select row / })
      .filter((el) => (el as HTMLInputElement).checked);
    expect(ticked).toHaveLength(left);
    expect(count()).toBe(`${selected.length} selected`);
    expect(hidden()).toBe(`${selected.length - ticked.length} not in this list`);
  });

  it('says of no host that it is hidden while the group is read', async () => {
    await open({ groups: () => new Promise(() => {}) });
    tick(...FOUR);
    fireEvent.click(button('Pick a group'));
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true');
    expect(count()).toBe('4 selected');
    expect(hidden()).toBeNull();
  });
});

describe('what a screen reader is told of the selection', () => {
  it('is how many hosts are selected, and how many of them the list hides', async () => {
    await open();
    const status = screen.getByRole('status', { name: 'Selected hosts' });
    expect(said()).toBe('');
    // It outlives the bar and the table.
    expect(barBox()).toBeNull();
    expect(screen.getByRole('table').parentElement).not.toContainElement(status);
    tick(...FOUR);
    expect(said()).toBe('4 selected');
    search('c0');
    expect(said()).toBe('4 selected, 2 not in this list');
    search('');
    expect(said()).toBe('4 selected');
    fireEvent.click(button('Clear'));
    expect(said()).toBe('');
    expect(screen.getByRole('status', { name: 'Selected hosts' })).toBe(status);
  });
});

describe('the selection', () => {
  it('stays through a filter, a sort, a page and the Groups tab', async () => {
    await open();
    tick(...FOUR);
    search('zzz');
    expect(count()).toBe('4 selected');
    search('');
    fireEvent.click(within(screen.getByRole('table')).getByRole('button', { name: 'Host' }));
    expect(count()).toBe('4 selected');
    fireEvent.click(button(/^(Page )?2$/));
    expect(count()).toBe('4 selected');
    tab(/^Groups/);
    expect(count()).toBeNull();
    tab(/^Hosts/);
    expect(count()).toBe('4 selected');
    expect(screen.getByTitle('c[017,098,145,330]')).toBeInTheDocument();
  });

  it('loses a host that leaves the inventory, for good', async () => {
    const { snapshot } = await open();
    tick(...FOUR);
    snapshot((s) => ({ ...s, hosts: s.hosts.filter((h) => h.name !== 'c145') }));
    expect(count()).toBe('3 selected');
    expect(screen.getByTitle('c[017,098,330]')).toBeInTheDocument();
    snapshot();
    expect(count()).toBe('3 selected');
    expect(box('c145')).not.toBeChecked();
  });

  it('stays while the inventory is not read', async () => {
    const { snapshot } = await open();
    tick(...FOUR);
    snapshot((s) => ({
      ...s,
      hosts: [],
      reads: { ...s.reads, inventory: { asOf: null, failure: null } },
    }));
    expect(screen.queryByRole('table')).toBeNull();
    snapshot();
    expect(count()).toBe('4 selected');
  });

  it('is dropped when the role becomes viewer, and does not come back', async () => {
    const { become } = await open();
    tick(...FOUR);
    become('admin');
    expect(count()).toBe('4 selected');
    become('viewer');
    expect(count()).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    become('operator');
    expect(count()).toBeNull();
    expect(box('c145')).not.toBeChecked();
  });
});

describe('an action on the selected hosts', () => {
  const thirtyTwo = [...names(4), ...names(28, 101)];

  it('names every one of them, those a filter hides included, and asks for their count', async () => {
    const { packs, claim } = await open({ path: '/hosts?nodes=c[001-004,101-128]' });
    fireEvent.click(everyBox());
    setNodes('c[001-004]');
    expect(hidden()).toBe('28 not in this list');
    pick(/^Drain/);
    const dialog = within(screen.getByRole('dialog', { name: 'Drain 32 nodes' }));
    expect(dialog.getByText('c[001-004,101-128]')).toBeInTheDocument();
    const reason = dialog.getByRole('textbox', { name: /^Reason/ });
    expect(reason).toHaveValue('');
    fireEvent.change(reason, { target: { value: 'cooling' } });
    const confirm = dialog.getByRole('button', { name: 'Drain 32 nodes' });
    expect(confirm).toBeDisabled();
    fireEvent.change(dialog.getByRole('textbox', { name: 'Type 32 to confirm' }), {
      target: { value: '32' },
    });
    await act(async () => fireEvent.click(confirm));
    expect(packs.drain).toHaveBeenCalledExactlyOnceWith(thirtyTwo, 'cooling', 'jdoe');
    fireEvent.click(dialog.getAllByRole('button', { name: /^Close/ })[0]!);
    expect(screen.queryByRole('dialog')).toBeNull();
    // For the next action on the same hosts; and nobody took them.
    expect(count()).toBe('32 selected');
    expect(claim).not.toHaveBeenCalled();
  });

  it('keeps the hosts it opened on when one of them leaves the inventory meanwhile', async () => {
    const { packs, snapshot } = await open();
    tick('c001', 'c002');
    pick(/^Drain/);
    const dialog = within(screen.getByRole('dialog', { name: 'Drain 2 nodes' }));
    snapshot((s) => ({ ...s, hosts: s.hosts.filter((h) => h.name !== 'c002') }));
    expect(count()).toBe('1 selected');
    expect(screen.getByRole('dialog', { name: 'Drain 2 nodes' })).toBeInTheDocument();
    expect(dialog.getByText('c002')).toBeInTheDocument();
    fireEvent.change(dialog.getByRole('textbox', { name: /^Reason/ }), {
      target: { value: 'cooling' },
    });
    await act(async () => fireEvent.click(dialog.getByRole('button', { name: 'Drain 2 nodes' })));
    expect(packs.drain).toHaveBeenCalledExactlyOnceWith(['c001', 'c002'], 'cooling', 'jdoe');
  });

  it('Probe now probes them all', async () => {
    const { packs } = await open();
    tick(...FOUR);
    search('c145');
    fireEvent.click(button('Probe now'));
    expect(packs.probe).toHaveBeenCalledExactlyOnceWith([...FOUR].sort(), 'jdoe');
  });

  it('its menu stays open as snapshots come, and says the new state', async () => {
    const { snapshot } = await open();
    tick('c001', 'c002');
    fireEvent.click(button(/^Actions/));
    const menu = screen.getByRole('menu', { name: 'Host actions' });
    snapshot();
    snapshot((s) => ({
      ...s,
      hosts: s.hosts.map((h): Host => (h.name === 'c001' ? { ...h, slurm: 'drain' } : h)),
    }));
    expect(screen.getByRole('menu', { name: 'Host actions' })).toBe(menu);
    expect(within(menu).getByRole('menuitem', { name: /^Drain/ })).toHaveAccessibleDescription(
      /On 1 of the 2\.$/
    );
  });

  it('keeps its dialog when an error takes the place of the table, then focuses the list', async () => {
    let refuse = (_: Error) => {};
    await open({ groups: () => new Promise((_, no) => (refuse = no)) });
    tick('c001');
    pick(/^Drain/);
    fireEvent.click(screen.getByText('Pick a group'));
    await act(async () => refuse(new Error('The groups are away.')));
    expect(screen.getByText('The groups are away.')).toBeInTheDocument();
    expect(count()).toBeNull();
    const dialog = screen.getByRole('dialog', { name: 'Drain c001' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(list()).toHaveFocus();
  });
});

describe('the focus', () => {
  it("goes back to the menu's button when the dialog closes", async () => {
    await open();
    tick(...FOUR);
    pick(/^Drain/);
    const dialog = screen.getByRole('dialog', { name: /^Drain/ });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button(/^Actions/)).toHaveFocus();
  });

  it('goes to the list when Clear takes the bar away', async () => {
    await open();
    tick(...FOUR);
    const clear = button('Clear');
    clear.focus();
    fireEvent.click(clear);
    expect(count()).toBeNull();
    expect(box('c145')).not.toBeChecked();
    expect(list()).toHaveFocus();
  });

  it('stays on the last box unticked by hand', async () => {
    await open();
    tick('c145');
    box('c145').focus();
    tick('c145');
    expect(count()).toBeNull();
    expect(box('c145')).toHaveFocus();
  });

  it('is not taken when the page opens, nor when the reader comes back to its tab', async () => {
    await open();
    expect(document.body).toHaveFocus();
    tab(/^Groups/);
    tab(/^Hosts/);
    expect(list()).not.toHaveFocus();
  });
});
