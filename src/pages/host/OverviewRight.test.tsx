import { cleanup, fireEvent, render as rtlRender, screen, within } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { DirectorProvider } from '../../app/directorContext';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { PreferencesContext } from '../../app/preferencesContext';
import { MissingContext, ToolsContext } from '../../app/site';
import type {
  ClusterEvent,
  HostDetail,
  InventoryHost,
  ProbeResult,
  ReadState,
} from '../../data/model';
import type { InventoryFact } from '../../data/inventoryFacts';
import { RoleContext, roleValue } from '../../app/role';
import { CAN_ALL } from '../../data/fixtures/can';
import { createSimulatorSource } from '../../sim';
import { DataSourceProvider, type DataSource } from '../../data/source';
import {
  hostFixture,
  storeUnread,
  withoutSupervision,
  type FixtureName,
  type WholeInput,
} from '../../data/fixtures/hosts';
import { IdentityCard } from './IdentityCard';
import { JournalCard } from './JournalCard';

/** Identity and the Journal link to a section with the page's parameters: they render under the host's route. */
const render = (ui: ReactElement) =>
  rtlRender(ui, {
    wrapper: ({ children }) => (
      <MemoryRouter initialEntries={['/hosts/c017']}>{children}</MemoryRouter>
    ),
  });

// One simulated cluster for the file: the store the Journal's add field writes to.
const simulator = createSimulatorSource();

// The zone is UTC, so "since HH:MM UTC" does not depend on the machine.
function InUtc({ now, children }: { now: number; children: ReactNode }) {
  // That source, at a fixed time.
  const source = {
    ...simulator,
    subscribe: () => () => {},
    getSnapshot: () => ({ now }),
  } as unknown as DataSource;
  return (
    <PreferencesContext
      value={{
        preferences: { ...DEFAULT_PREFERENCES, times: 'utc' },
        setPreference: () => {},
        appearance: DEFAULT_APPEARANCE,
        setAppearance: () => {},
      }}
    >
      <DataSourceProvider source={source}>
        <DirectorProvider director={simulator.director}>
          <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, () => {})}>
            {children}
          </RoleContext>
        </DirectorProvider>
      </DataSourceProvider>
    </PreferencesContext>
  );
}

const detailOf = (name: FixtureName) => hostFixture(name).detail;

function supervisionWith(probes: ProbeResult[]): HostDetail['supervision'] {
  return { ...detailOf('c098').supervision, probes };
}

const DRIFT = { id: 'drift', label: 'Inventory drift', args: '', ok: true, output: '' } as const;

/** A read that answered. */
const READ: ReadState = { asOf: 1, failure: null };
const HOST = hostFixture('c017').detail.host;

const PARTITIONS = ['gpu', 'debug'];
const ALL_FACTS: ReadonlySet<InventoryFact> = new Set(['rack', 'hw', 'os']);
const identity = (
  inventory: InventoryHost,
  supervision: HostDetail['supervision'],
  partitions: string[] = PARTITIONS,
  known: ReadonlySet<InventoryFact> = ALL_FACTS
) => (
  <IdentityCard
    host={HOST}
    inventory={inventory}
    known={known}
    supervision={supervision}
    read={READ}
    partitions={partitions}
  />
);
const open = () =>
  fireEvent.click(
    within(screen.getByRole('region', { name: 'Identity' })).getByRole('button', { name: /Toggle/ })
  );

describe('IdentityCard', () => {
  it('is folded to start with, and has no term until it is opened', () => {
    const { inventory, supervision } = detailOf('c017');
    render(identity(inventory, supervision));
    const toggle = within(screen.getByRole('region', { name: 'Identity' })).getByRole('button', {
      name: /Toggle/,
    });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryAllByRole('term')).toHaveLength(0);
    open();
    expect(screen.getAllByRole('term').length).toBeGreaterThan(0);
  });

  it('lists the groups in mono one per line, the address, the BMC and the rack', () => {
    const { inventory, supervision } = detailOf('c017');
    render(identity(inventory, supervision));
    open();
    const groups = screen.getByRole('list', { name: 'Groups' });
    expect(
      within(groups)
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    ).toEqual([inventory.group, inventory.hw, inventory.os]);
    expect(groups).toHaveClass('font-mono');
    expect(screen.getByText(inventory.ip!)).toBeInTheDocument();
    expect(screen.getByText(`c017-bmc, ${inventory.bmcIp}`)).toBeInTheDocument();
    expect(screen.getByText(inventory.rack!)).toBeInTheDocument();
  });

  it('pairs each label with its value, partitions joined by ", "', () => {
    const { inventory, supervision } = detailOf('c017');
    render(identity({ ...inventory, ibIp: '10.20.0.17' }, supervision));
    open();
    const terms = screen.getAllByRole('term');
    expect(terms.map((t) => t.textContent)).toEqual([
      'Groups',
      'Address',
      'InfiniBand',
      'BMC',
      'Rack',
      'Partitions',
      'Drift',
    ]);
    const value = (label: string) => {
      const dd = terms.find((t) => t.textContent === label)!.nextElementSibling;
      expect(dd?.tagName, label).toBe('DD');
      return dd as HTMLElement;
    };
    expect(value('Address')).toHaveTextContent(inventory.ip!);
    expect(value('InfiniBand')).toHaveTextContent('10.20.0.17');
    expect(value('BMC')).toHaveTextContent(`c017-bmc, ${inventory.bmcIp}`);
    expect(value('Rack')).toHaveTextContent(inventory.rack!);
    expect(value('Partitions')).toHaveTextContent(PARTITIONS.join(', '));
  });

  describe('on a host the inventory says little of', () => {
    const nothing = { rack: null, hw: null, os: null, ip: null, ibIp: null, bmcIp: null };
    const card = (over: Partial<InventoryHost>, known: ReadonlySet<InventoryFact>) => {
      const { inventory, supervision } = detailOf('c017');
      render(identity({ ...inventory, ...over }, supervision, [], known));
      open();
      const region = screen.getByRole('region', { name: 'Identity' });
      expect(region).not.toHaveTextContent(/null/);
      return within(region);
    };
    const terms = () => screen.getAllByRole('term').map((t) => t.textContent);
    const groups = () => screen.getAllByRole('listitem').map((li) => li.textContent);

    it('has the function group and the drift only, and says so, when no host has more', () => {
      const region = card(nothing, new Set());
      expect(region.getByText('groups, drift')).toBeInTheDocument();
      expect(terms()).toEqual(['Groups', 'Drift']);
      expect(groups()).toEqual(['fn_compute']);
    });

    it('says "Unknown" for what other hosts have, and drops the addresses it lacks', () => {
      const region = card(nothing, ALL_FACTS);
      expect(region.getByText('groups, rack, drift')).toBeInTheDocument();
      expect(terms()).toEqual(['Groups', 'Rack', 'Drift']);
      expect(region.getByText('Unknown')).toBeInTheDocument();
      expect(groups()).toEqual(['fn_compute', 'Unknown hardware', 'Unknown OS']);
    });

    it('names the addresses and the BMC apart', () => {
      const region = card({ bmcIp: null }, ALL_FACTS);
      expect(region.getByText('groups, addresses, rack, drift')).toBeInTheDocument();
      expect(terms()).not.toContain('BMC');
    });
  });

  it('says why there is no drift to say, and leaves the row out without Supervision', () => {
    const { inventory } = detailOf('c017');
    const card = (read: ReadState | null) => (
      <IdentityCard
        host={HOST}
        inventory={inventory}
        known={ALL_FACTS}
        supervision={null}
        read={read}
        partitions={[]}
      />
    );
    const { rerender } = render(card({ asOf: null, failure: null }));
    open();
    const drift = screen.getByText('Drift');
    expect(drift.nextElementSibling).toHaveTextContent('No data yet from Supervision');
    rerender(card(null));
    expect(screen.queryByText('Drift')).toBeNull();
    expect(screen.getByText('groups, addresses, BMC, rack')).toBeInTheDocument();
  });

  it('drops the Partitions row when the node has none', () => {
    const { inventory, supervision } = detailOf('c017');
    render(identity(inventory, supervision, []));
    open();
    expect(screen.queryByText('Partitions')).not.toBeInTheDocument();
  });

  it('shows InfiniBand only when the host has ib0', () => {
    const withIb = { ...detailOf('c017').inventory, ibIp: '10.20.0.17' };
    const { rerender } = render(identity(withIb, supervisionWith([])));
    open();
    expect(screen.getByText('InfiniBand')).toBeInTheDocument();
    expect(screen.getByText('10.20.0.17')).toBeInTheDocument();
    rerender(identity({ ...withIb, ibIp: null }, supervisionWith([])));
    expect(screen.queryByText('InfiniBand')).not.toBeInTheDocument();
  });

  it('says the drift in its six ways, and "Differs: 2 findings" links to the Inventory section', () => {
    const { inventory } = detailOf('c017');
    const show = (probes: ProbeResult[]) => identity(inventory, supervisionWith(probes));
    const { rerender } = render(show([DRIFT]));
    open();
    expect(screen.getByText('Matches the inventory').closest('span')!.className).toMatch(/green/);
    rerender(show([]));
    expect(screen.getByText('No drift check')).toBeInTheDocument();
    rerender(show([{ ...DRIFT, ok: null }]));
    expect(screen.getByText('Not run yet')).toBeInTheDocument();
    rerender(show([{ ...DRIFT, ok: false, output: 'ip differs\nrack differs\n' }]));
    const link = screen.getByRole('link', { name: 'Differs: 2 findings' });
    expect(link.className).toMatch(/text-red/);
    expect(link).toHaveAttribute('href', '/hosts/c017/inventory');
    const nothing = { ...DRIFT, ok: false, notCompared: true as const };
    rerender(show([{ ...nothing, output: 'Skipped: SSH connection to the host failed' }]));
    expect(screen.getByText('Did not run: SSH connection to the host failed')).toBeInTheDocument();
    rerender(show([{ ...nothing, output: 'Could not parse gathered data: incomplete' }]));
    expect(
      screen.getByText('Could not compare: Could not parse gathered data: incomplete')
    ).toBeInTheDocument();
    expect(screen.queryByText(/Differs/)).toBeNull();
  });
});

describe('JournalCard', () => {
  const NOW = 100 * 3_600_000;
  const AGO = (h: number) => NOW - h * 3_600_000;
  const lines = (n: number): ClusterEvent[] =>
    Array.from({ length: n }, (_, i) => ({
      id: `e${i + 1}`,
      ts: AGO(1) - i * 60_000,
      host: 'c017',
      src: 'supervision',
      kind: 'Error',
      user: 'supervision',
      text: `event number ${i + 1}`,
    }));
  const card = (
    events: ClusterEvent[],
    over: (i: WholeInput) => WholeInput = (i) => i,
    site: (ui: ReactElement) => ReactElement = (ui) => ui
  ) => {
    const input = over({ ...hostFixture('c017'), events, now: NOW });
    render(<InUtc now={NOW}>{site(<JournalCard input={input} onLogbook={() => {}} />)}</InUtc>);
    return { region: within(screen.getByRole('region', { name: 'Journal' })) };
  };
  const noStore = (i: WholeInput): WholeInput => ({
    ...i,
    detail: { ...i.detail, store: { ...i.detail.store, notes: [], logbook: [] } },
  });

  it('says what it holds, with the Demo badge', () => {
    const { region } = card(lines(1), noStore);
    expect(region.getByRole('heading', { level: 2, name: 'Journal' })).toBeInTheDocument();
    expect(region.getByText('notes, logbook, events · 24 h')).toBeInTheDocument();
    expect(region.getByText('Demo')).toBeInTheDocument();
    expect(region.getByRole('textbox', { name: 'Add a note for the team' })).toBeInTheDocument();
  });

  it('writes an event as its source in capitals, then its words', () => {
    const { region } = card(lines(1), noStore);
    const item = region.getByRole('listitem');
    expect(within(item).getByText('SUPERVISION')).toBeInTheDocument();
    expect(within(item).getByText('Error: event number 1')).toBeInTheDocument();
  });

  it('lists the newest 8 of 10 lines of the last 24 h, newest first', () => {
    // Oldest first: the card puts them in order itself.
    const { region } = card(lines(10).reverse(), noStore);
    const items = region.getAllByRole('listitem');
    expect(items.map((item) => within(item).getByText(/^Error: /).textContent)).toEqual(
      Array.from({ length: 8 }, (_, i) => `Error: event number ${i + 1}`)
    );
  });

  it('writes a logbook entry with its fields and its author', () => {
    const { region } = card([], (i) => ({
      ...i,
      detail: {
        ...i.detail,
        store: {
          ...i.detail.store,
          notes: [],
          logbook: [
            {
              id: 'l1',
              at: AGO(2),
              text: 'PSU swapped',
              removed: null,
              part: 'PSU 800 W',
              serial: 'S1',
              ticket: 'RMA-1',
              by: 'jdoe',
            },
          ],
        },
      },
    }));
    const item = region.getByRole('listitem');
    expect(item).toHaveTextContent('LOGBOOKPSU swapped');
    expect(
      within(item).getByText('jdoe · part PSU 800 W · serial S1 · ticket RMA-1')
    ).toBeInTheDocument();
    expect(within(item).getByText('2 hours ago')).toBeInTheDocument();
  });

  it('says "Nothing happened in 24 h" when 24 h hold no line', () => {
    const old = lines(2).map((e) => ({ ...e, ts: AGO(30) }));
    const { region } = card(old, noStore);
    expect(region.getByText('Nothing happened in 24 h')).toBeInTheDocument();
    expect(region.queryAllByRole('listitem')).toHaveLength(0);
  });

  it('says that the store has not answered, with events or without, never that nothing happened', () => {
    const { region } = card(lines(1), storeUnread);
    expect(region.getByText("No answer yet from BBUI's store.")).toBeInTheDocument();
    expect(region.getAllByRole('listitem')).toHaveLength(1);
    expect(region.getByRole('textbox', { name: 'Add a note for the team' })).toBeInTheDocument();
    cleanup();
    const empty = card([], storeUnread).region;
    expect(empty.getByText("No answer yet from BBUI's store.")).toBeInTheDocument();
    expect(empty.queryByText(/Nothing happened/)).toBeNull();
  });

  it('says both silences, of the store and of Supervision', () => {
    const { region } = card([], (i) => {
      const unread = storeUnread(i);
      const reads = { ...unread.detail.reads, events: { asOf: null, failure: null } };
      return { ...unread, detail: { ...unread.detail, reads } };
    });
    expect(region.getByText("No answer yet from BBUI's store.")).toBeInTheDocument();
    expect(region.getByText('No data yet from Supervision')).toBeInTheDocument();
  });

  it('says that what it lists is old once the store no longer answers', () => {
    const failure = {
      kind: 'down',
      message: 'BBUI does not answer.',
      since: 1,
      count: 2,
      refusedLogin: false,
    } as const;
    const { region } = card(lines(1), (i) => ({
      ...i,
      detail: { ...i.detail, reads: { ...i.detail.reads, store: { asOf: 1, failure } } },
    }));
    expect(region.getByText('Could not refresh: BBUI does not answer.')).toBeInTheDocument();
    expect(region.queryByText(/No answer yet/)).toBeNull();
  });

  describe('without a store', () => {
    const events = (reads: HostDetail['reads']['events'], list = lines(1)) => {
      const base = hostFixture('c017');
      const detail = {
        ...base.detail,
        store: null,
        reads: { ...base.detail.reads, events: reads },
      };
      const input = { ...base, detail, events: list, now: NOW };
      render(
        <InUtc now={NOW}>
          <JournalCard input={input} onLogbook={() => {}} />
        </InUtc>
      );
      return screen.getByRole('region', { name: 'Events' });
    };

    it('is named Events, from the packs, with no badge', () => {
      const region = within(events(READ));
      expect(region.getByText('from the packs · 24 h')).toBeInTheDocument();
      expect(region.queryByText('Demo')).toBeNull();
      expect(region.getByRole('list', { name: 'Events of c017' })).toBeInTheDocument();
      expect(region.getByRole('link', { name: 'All events' })).toHaveAttribute(
        'href',
        '/hosts/c017/journal'
      );
    });

    it('says that nothing happened only once Supervision has answered', () => {
      expect(events({ asOf: null, failure: null }, [])).toHaveTextContent(
        'No data yet from Supervision'
      );
      cleanup();
      expect(events(READ, [])).toHaveTextContent('Supervision has no event of it in 24 h');
    });
  });

  // A live site with a store, whose audit of the packs, in Loki, BBUI has no code to read yet. These
  // sentences go once it reads it (#263, part 4b), and so do these tests.
  describe('while the audit of the packs is not read', () => {
    const notRead = (ui: ReactElement) => <MissingContext value={['loki']}>{ui}</MissingContext>;
    const noLoki = (ui: ReactElement) => (
      <ToolsContext value={new Set()}>{notRead(ui)}</ToolsContext>
    );
    const alone = (i: WholeInput) => withoutSupervision(noStore(i));

    it.each([
      ['with Supervision', noStore, notRead, 'No note, logbook entry or Supervision event in 24 h'],
      [
        'without Supervision',
        alone,
        notRead,
        'No note or logbook entry in 24 h. The events of the packs are not connected yet.',
      ],
      [
        'with Supervision and no Loki on the site',
        noStore,
        noLoki,
        'No note, logbook entry or Supervision event in 24 h',
      ],
      [
        'with neither Supervision nor Loki on the site',
        alone,
        noLoki,
        'No note or logbook entry in 24 h',
      ],
    ])('says what it has none of, %s', (_, over, site, said) => {
      const { region } = card([], over, site);
      expect(region.getByText(said)).toBeInTheDocument();
      expect(region.queryByText(/Nothing happened/)).toBeNull();
      expect(region.getByRole('textbox', { name: 'Add a note for the team' })).toBeInTheDocument();
    });

    it('lists what it has, and says nothing more', () => {
      const { region } = card(lines(1), noStore, notRead);
      expect(region.getAllByRole('listitem')).toHaveLength(1);
      expect(region.queryByText(/^No /)).toBeNull();
    });

    it('still says first that Supervision, or the store, has not answered', () => {
      const silent = (i: WholeInput): WholeInput => {
        const reads = { ...i.detail.reads, events: { asOf: null, failure: null } };
        return { ...i, detail: { ...i.detail, reads } };
      };
      const { region } = card([], (i) => silent(noStore(i)), notRead);
      expect(region.getByText('No data yet from Supervision')).toBeInTheDocument();
      expect(region.queryByText(/^No note/)).toBeNull();
      cleanup();
      const unread = card([], storeUnread, notRead).region;
      expect(unread.getByText("No answer yet from BBUI's store.")).toBeInTheDocument();
      expect(unread.queryByText(/^No note/)).toBeNull();
    });
  });

  it('All journal lines links to the Journal section', () => {
    const { region } = card(lines(1), noStore);
    const link = region.getByRole('link', { name: 'All journal lines' });
    expect(link).toHaveAttribute('href', '/hosts/c017/journal');
    expect(link).toHaveTextContent(/^All/);
  });
});

describe('the right column', () => {
  it('names each card by an h2', () => {
    const { detail } = hostFixture('c098');
    render(
      <InUtc now={Date.now()}>
        <IdentityCard
          host={HOST}
          inventory={detail.inventory}
          known={ALL_FACTS}
          supervision={detail.supervision}
          read={READ}
          partitions={detail.host.partitions}
        />
        <JournalCard input={hostFixture('c098')} onLogbook={() => {}} />
      </InUtc>
    );
    for (const name of ['Identity', 'Journal']) {
      const heading = screen.getByRole('heading', { level: 2, name });
      expect(heading).toHaveTextContent(new RegExp(`^${name}$`));
      expect(screen.getByRole('region', { name })).toContainElement(heading);
    }
  });
});
