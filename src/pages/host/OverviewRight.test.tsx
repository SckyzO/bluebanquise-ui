import { nodeGridStateClass, toast } from '@sckyzo/cosmos-react';
import {
  act,
  cleanup,
  fireEvent,
  render as rtlRender,
  screen,
  within,
} from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { PreferencesContext } from '../../app/preferencesContext';
import type { Layer } from '../../components/mapLayers';
import { DEFAULT_NODE_MAP_STYLE, lookOf } from '../../components/nodeMapStyle';
import type { Alert, ClusterEvent, HostDetail } from '../../data/model';
import type { HostInput } from '../../data/production';
import { RoleContext } from '../../app/role';
import { createSimulatorSource } from '../../sim';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { attentionRows } from './attention';
import { hostFixture, type FixtureName } from './fixtures/hosts';
import { IdentityCard } from './IdentityCard';
import { JournalCard } from './JournalCard';
import { OpenIn } from './OpenIn';
import { StateCard } from './StateCard';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

/** Identity and the Journal link to a tab with the page's parameters: they render under a router. */
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MemoryRouter });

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
        <RoleContext value={{ role: 'operator', setRole: () => {}, canAct: true }}>
          {children}
        </RoleContext>
      </DataSourceProvider>
    </PreferencesContext>
  );
}

function state(name: FixtureName, now?: number) {
  const input = hostFixture(name);
  const at = now ?? input.sources.slurm.asOf + 23_000;
  render(
    <InUtc now={at}>
      <StateCard input={input} />
    </InUtc>
  );
  return { input, now: at };
}

// A row of the card, by the pack it names.
const row = (name: string) => screen.getByRole('listitem', { name });

// A state's badge, by its words: neutral, its icon the mark the map draws for that state.
function expectMapBadge(scope: HTMLElement, words: string, layer: Layer, state: string) {
  const badge = within(scope).getByText(words).closest('span') as HTMLElement;
  expect(badge.className, words).not.toMatch(/green|red|amber|blue|brand/);
  const mark = badge.querySelector<HTMLElement>('.forced-color-adjust-none');
  expect(mark, `${words}: no mark`).not.toBeNull();
  const look = lookOf(DEFAULT_NODE_MAP_STYLE, layer, state);
  for (const c of nodeGridStateClass(look).trim().split(/\s+/)) {
    expect(mark!.classList.contains(c), `${words}: ${c}`).toBe(true);
  }
}

describe('StateCard', () => {
  it('heads with a "Federated state" group, and "Error under maintenance" when hidden', () => {
    const { input } = state('c017-mockup');
    expect(input.detail.host.hiddenError).toBe(true);
    const group = screen.getByRole('group', { name: 'Federated state' });
    expect(group).toHaveTextContent('Maintenance');
    expect(group).toHaveTextContent('Error under maintenance');
  });

  it('has no "Error under maintenance" on a host without a hidden error', () => {
    state('c098');
    expect(screen.queryByText('Error under maintenance')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Federated state' })).toBeInTheDocument();
  });

  it('lists the Supervision facts: Maintenance wins, the latched error is a fact under it', () => {
    state('c017-mockup');
    const supervision = row('Supervision');
    expect(within(supervision).getByText('Maintenance')).toBeInTheDocument();
    expect(supervision).toHaveTextContent(/In maintenance since .* UTC by mlefevre: disk swap/);
    expect(supervision).toHaveTextContent(/Error latched .* ago: Kernel errors \(dmesg\) failed/);
  });

  it('says what the last pass found when the host is not in maintenance', () => {
    state('c098');
    expect(row('Supervision')).toHaveTextContent(/Every probe passed, last pass .* ago/);
  });

  it('says what fails at the last pass, with the latched error', () => {
    state('c017');
    expect(row('Supervision')).toHaveTextContent(
      /Kernel errors \(dmesg\) fails at the last pass, .* ago/
    );
    expect(row('Supervision')).toHaveTextContent(
      /Error latched .* ago: Kernel errors \(dmesg\) failed/
    );
  });

  it('says the Slurm, Power and Alerts rows as the spec writes them', () => {
    state('c017-mockup', Date.now() + 2 * 3_600_000);
    expect(row('Slurm')).toHaveTextContent('Drained');
    expect(row('Slurm')).toHaveTextContent(/Drained .* ago by mlefevre: disk swap/);
    expect(row('Power')).toHaveTextContent('On');
    expect(row('Power')).toHaveTextContent('The BMC answers, the host is powered on');
    expect(row('Alerts')).toHaveTextContent(/BlueBanquiseHostError, \d+ (min|h|d)/);
  });

  it('says "Not a Slurm node" on io01, and "None firing" with no alert', () => {
    state('io01');
    expect(row('Slurm')).toHaveTextContent('Not a Slurm node');
    expect(row('Slurm')).not.toHaveTextContent('This host is not a Slurm node');
    expect(row('Alerts')).toHaveTextContent('None firing');
  });

  it('ends a pack row with StaleBadge, and the Supervision row with none', () => {
    state('c098');
    expect(row('Slurm')).toHaveTextContent('Updated 23 seconds ago');
    expect(row('Power')).toHaveTextContent(/Updated .* ago/);
    expect(row('Supervision')).not.toHaveTextContent(/Updated|Stale|No data yet/);
    expect(row('Alerts')).not.toHaveTextContent(/Updated|Stale|No data yet/);
  });

  it('a stale Slurm row says Unknown and "No fresh data from Slurm since HH:MM UTC", with no last state', () => {
    const { input } = state('stale-slurm', Date.now() + 10 * 60_000);
    const slurm = row('Slurm');
    expect(slurm).toHaveTextContent('Unknown');
    expect(slurm).toHaveTextContent(/No fresh data from Slurm since (\d+ \w+ )?\d\d:\d\d UTC/);
    expect(slurm).toHaveTextContent(/Stale, updated .* ago/);
    expect(slurm).not.toHaveTextContent(/Idle|Mixed|Allocated|Drained|Down/);
    expect(input.sources.slurm.asOf).toBeGreaterThan(0);
  });

  it('a pack that never answered says "No data yet", never a time in 1970', () => {
    state('never-operation', Date.now());
    const power = row('Power');
    expect(power).toHaveTextContent('No data yet');
    expect(power).not.toHaveTextContent(/1970|Jan/);
    expect(power).not.toHaveTextContent(/powered on|powered off/);
  });

  it('Supervision that never answered says what the band says, never a time in 1970', () => {
    const { input } = state('never-supervision', Date.now());
    expect(attentionRows(input).map((r) => r.kind)).toEqual(['stale']);
    expect(row('Supervision')).toHaveTextContent(
      /Never probed|No fresh data from Supervision, last pass at/
    );
    expect(row('Supervision')).not.toHaveTextContent(/1970/);
  });

  it('says "Never probed" for a host no probe pass has reached', () => {
    state('never-probed', Date.now());
    expect(row('Supervision')).toHaveTextContent('Never probed');
  });

  it('a stale Supervision says "No fresh data from Supervision, last pass at", as the pill does', () => {
    const input = hostFixture('c098');
    const stale = {
      ...input,
      detail: {
        ...input.detail,
        host: {
          ...input.detail.host,
          packs: { ...input.detail.host.packs, supervision: 'unknown' as const },
        },
      },
    };
    render(
      <InUtc now={Date.now()}>
        <StateCard input={stale} />
      </InUtc>
    );
    expect(row('Supervision')).toHaveTextContent(
      /^SupervisionUnknownNo fresh data from Supervision, last pass at .* UTC$/
    );
  });

  it('a Slurm that never answered: the band and the card agree, on a Slurm node', () => {
    const { input } = state('never-slurm', Date.now());
    expect(attentionRows(input)).toEqual([{ kind: 'stale', pack: 'slurm', since: null }]);
    expect(row('Slurm')).toHaveTextContent('No data yet from Slurm');
    expect(row('Slurm')).not.toHaveTextContent('Not a Slurm node');
  });

  it('writes its lines as the spec does, with no trailing period', () => {
    state('c017-mockup', Date.now() + 2 * 3_600_000);
    for (const li of within(screen.getByRole('list', { name: 'States by system' })).getAllByRole(
      'listitem'
    )) {
      for (const p of li.querySelectorAll('p'))
        expect(p.textContent, li.textContent!).not.toMatch(/\.$/);
    }
  });

  it('draws each layer state as the map does: federated, Supervision, Slurm, Power, Alerts', () => {
    state('c017-mockup', Date.now() + 2 * 3_600_000);
    expectMapBadge(
      screen.getByRole('group', { name: 'Federated state' }),
      'Maintenance',
      'fed',
      'maintenance'
    );
    expectMapBadge(row('Supervision'), 'Maintenance', 'sup', 'maintenance');
    expectMapBadge(row('Slurm'), 'Drained', 'slurm', 'drain');
    expectMapBadge(row('Power'), 'On', 'power', 'ok');
    expectMapBadge(row('Alerts'), 'Critical', 'alerts', 'error');
  });

  it('draws "Not a Slurm node", "None firing" and an unknown state as the map does', () => {
    state('io01');
    expectMapBadge(row('Slurm'), 'Not a Slurm node', 'slurm', 'none');
    expectMapBadge(row('Alerts'), 'None firing', 'alerts', 'none');
    cleanup();
    state('stale-slurm', Date.now() + 10 * 60_000);
    expectMapBadge(row('Slurm'), 'Unknown', 'slurm', 'unknown');
    cleanup();
    state('never-operation', Date.now());
    expectMapBadge(row('Power'), 'Unknown', 'power', 'unknown');
  });

  it('draws a warning alert as the map does, above an info one', () => {
    const input = hostFixture('c098');
    const alert = (fp: string, severity: Alert['severity']): Alert => ({
      fp,
      name: `Alert${fp}`,
      severity,
      host: 'c098',
      summary: 's',
      since: Date.now() - 60_000,
      state: 'firing',
    });
    input.alerts = [alert('1', 'info'), alert('2', 'warning')];
    render(
      <InUtc now={Date.now()}>
        <StateCard input={input} />
      </InUtc>
    );
    expectMapBadge(row('Alerts'), 'Warning', 'alerts', 'warning');
  });

  it('names a row by its title (aria-labelledby)', () => {
    state('c098');
    expect(row('Slurm')).toHaveAttribute('aria-labelledby');
  });

  it('writes each fact whole, its time included', () => {
    state('c017');
    const latched = within(row('Supervision')).getByText(/^Error latched/);
    expect(latched).toHaveTextContent(/^Error latched .* ago: Kernel errors \(dmesg\) failed$/);
  });

  it("names a pack row's freshness after the system, and leaves the reason a line of its own", () => {
    state('c098');
    const power = within(row('Power')).getByText('Power');
    expect(power.parentElement).toHaveTextContent(/^PowerUpdated .* ago$/);
    const slurm = within(row('Slurm')).getByText('Slurm');
    expect(slurm.parentElement).toHaveTextContent(/^SlurmUpdated 23 seconds ago$/);
    // The reason is the first line; the partitions follow it.
    const reason = row('Slurm').querySelector('p')!;
    expect(reason).toHaveTextContent(/^Drained .+ by mlefevre: IB link flapping, investigating$/);
  });
});

const detailOf = (name: FixtureName): HostDetail => hostFixture(name).detail;

function supervisionWith(probes: HostDetail['supervision']['probes']): HostDetail['supervision'] {
  return { ...detailOf('c098').supervision, probes };
}

const DRIFT = { id: 'drift', label: 'Inventory drift', args: '', ok: true, output: '' } as const;

describe('IdentityCard', () => {
  it('lists the groups in mono one per line, the address, the BMC and the rack', () => {
    const { inventory, supervision } = detailOf('c017');
    render(<IdentityCard inventory={inventory} supervision={supervision} onTab={() => {}} />);
    const groups = screen.getByRole('list', { name: 'Groups' });
    expect(
      within(groups)
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    ).toEqual([inventory.group, inventory.hw, inventory.os]);
    expect(groups).toHaveClass('font-mono');
    expect(screen.getByText(inventory.ip)).toBeInTheDocument();
    expect(screen.getByText(`c017-bmc, ${inventory.bmcIp}`)).toBeInTheDocument();
    expect(screen.getByText(inventory.rack)).toBeInTheDocument();
  });

  it('pairs each label with its value, as a description list', () => {
    const { inventory, supervision } = detailOf('c017');
    render(<IdentityCard inventory={inventory} supervision={supervision} onTab={() => {}} />);
    const terms = screen.getAllByRole('term');
    expect(terms.map((t) => t.textContent)).toEqual([
      'Groups',
      'Address',
      'InfiniBand',
      'BMC',
      'Rack',
      'Drift',
    ]);
    const value = (label: string) => {
      const dd = terms.find((t) => t.textContent === label)!.nextElementSibling;
      expect(dd?.tagName, label).toBe('DD');
      return dd as HTMLElement;
    };
    expect(value('Address')).toHaveTextContent(inventory.ip);
    expect(value('InfiniBand')).toHaveTextContent(inventory.ibIp!);
    expect(value('BMC')).toHaveTextContent(`c017-bmc, ${inventory.bmcIp}`);
    expect(value('Rack')).toHaveTextContent(inventory.rack);
  });

  it('shows InfiniBand only when the host has ib0', () => {
    const withIb = { ...detailOf('c017').inventory, ibIp: '10.20.0.17' };
    const { rerender } = render(
      <IdentityCard inventory={withIb} supervision={supervisionWith([])} onTab={() => {}} />
    );
    expect(screen.getByText('InfiniBand')).toBeInTheDocument();
    expect(screen.getByText('10.20.0.17')).toBeInTheDocument();
    rerender(
      <IdentityCard
        inventory={{ ...withIb, ibIp: null }}
        supervision={supervisionWith([])}
        onTab={() => {}}
      />
    );
    expect(screen.queryByText('InfiniBand')).not.toBeInTheDocument();
  });

  it('says the drift in its four ways, and "Differs: 2 findings" opens the Inventory tab', () => {
    const { inventory } = detailOf('c017');
    const onTab = vi.fn();
    const show = (probes: HostDetail['supervision']['probes']) => (
      <IdentityCard inventory={inventory} supervision={supervisionWith(probes)} onTab={onTab} />
    );
    const { rerender } = render(show([DRIFT]));
    expect(screen.getByText('Matches the inventory').closest('span')!.className).toMatch(/green/);
    rerender(show([]));
    expect(screen.getByText('No drift check')).toBeInTheDocument();
    rerender(show([{ ...DRIFT, ok: null }]));
    expect(screen.getByText('Not run yet')).toBeInTheDocument();
    rerender(show([{ ...DRIFT, ok: false, output: 'ip differs\nrack differs\n' }]));
    const link = screen.getByRole('link', { name: 'Differs: 2 findings' });
    expect(link.className).toMatch(/text-red/);
    fireEvent.click(link);
    expect(onTab).toHaveBeenCalledWith('inventory');
  });
});

describe('OpenIn', () => {
  it('has four buttons in a group "Open in", each toasting its target', () => {
    render(<OpenIn host="c017" />);
    const group = screen.getByRole('group', { name: 'Open in' });
    const buttons = within(group).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual([
      'Grafana',
      'Loki',
      'Prometheus',
      'Alertmanager',
    ]);
    fireEvent.click(within(group).getByRole('button', { name: 'Grafana' }));
    expect(toast).toHaveBeenLastCalledWith('Grafana', {
      description: expect.stringContaining('var-host=c017'),
    });
    fireEvent.click(within(group).getByRole('button', { name: 'Alertmanager' }));
    expect(toast).toHaveBeenLastCalledWith('Alertmanager', {
      description: expect.stringContaining('c017'),
    });
    fireEvent.click(within(group).getByRole('button', { name: 'Prometheus' }));
    expect(toast).toHaveBeenCalledWith('Prometheus', {
      description: expect.stringContaining('/query?g0.expr='),
    });
    fireEvent.click(within(group).getByRole('button', { name: 'Loki' }));
    expect(toast).toHaveBeenLastCalledWith('Loki', {
      description: expect.stringContaining('/explore?panes='),
    });
  });

  it("Loki's tooltip names Grafana Explore", async () => {
    render(<OpenIn host="c017" />);
    await act(async () => screen.getByRole('button', { name: 'Loki' }).focus());
    const tip = await screen.findByRole('tooltip');
    expect(tip).toHaveTextContent(/Grafana Explore/);
    expect(screen.getByRole('button', { name: 'Loki' })).toHaveAttribute(
      'aria-describedby',
      tip.id
    );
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
  const card = (events: ClusterEvent[], over: (i: HostInput) => HostInput = (i) => i) => {
    const input = over({ ...hostFixture('c017'), events, now: NOW });
    const onTab = vi.fn();
    render(
      <InUtc now={NOW}>
        <JournalCard input={input} onTab={onTab} onLogbook={() => {}} />
      </InUtc>
    );
    return { onTab, region: within(screen.getByRole('region', { name: 'Journal' })) };
  };
  const noStore = (i: HostInput): HostInput => ({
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

  it('lists 8 of 10 lines of the last 24 h', () => {
    const { region } = card(lines(10), noStore);
    expect(region.getAllByRole('listitem')).toHaveLength(8);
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

  it('All journal lines hands the Journal tab to the page', () => {
    const { onTab, region } = card(lines(1), noStore);
    const link = region.getByRole('link', { name: 'All journal lines' });
    expect(link).toHaveAttribute('href', expect.stringContaining('tab=journal'));
    expect(link).toHaveTextContent(/^All/);
    fireEvent.click(link);
    expect(onTab).toHaveBeenCalledWith('journal');
  });
});

describe('the right column', () => {
  it('names each card by an h2 in its words as written, the capitals coming from CSS', () => {
    const { detail } = hostFixture('c098');
    render(
      <InUtc now={Date.now()}>
        <StateCard input={hostFixture('c098')} />
        <IdentityCard
          inventory={detail.inventory}
          supervision={detail.supervision}
          onTab={() => {}}
        />
        <OpenIn host="c098" />
        <JournalCard input={hostFixture('c098')} onTab={() => {}} onLogbook={() => {}} />
      </InUtc>
    );
    for (const name of ['State', 'Identity', 'Open in', 'Journal']) {
      const heading = screen.getByRole('heading', { level: 2, name });
      expect(heading).toHaveTextContent(new RegExp(`^${name}$`));
      expect(screen.getByRole('region', { name })).toContainElement(heading);
    }
  });
});
