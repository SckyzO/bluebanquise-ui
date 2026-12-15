import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { PreferencesContext } from '../../app/preferencesContext';
import type { ClusterEvent, HostDetail } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { hostFixture, type FixtureName } from './hostFixtures';
import { IdentityCard } from './IdentityCard';
import { OpenIn } from './OpenIn';
import { ShortTimeline } from './ShortTimeline';
import { StateCard } from './StateCard';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

// The zone is UTC, so "since HH:MM UTC" does not depend on the machine.
function InUtc({ now, children }: { now: number; children: ReactNode }) {
  const source = {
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
      <DataSourceProvider source={source}>{children}</DataSourceProvider>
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
    expect(supervision).toHaveTextContent(
      /Error latched .* ago: Kernel errors \(dmesg\) failed/
    );
  });

  it('says what the last pass found when the host is not in maintenance', () => {
    state('c098');
    expect(row('Supervision')).toHaveTextContent(/Every probe passed, last pass .* ago/);
  });

  it('says what fails at the last pass, with the latched error', () => {
    state('c017');
    expect(row('Supervision')).toHaveTextContent(/Kernel errors \(dmesg\) fails at the last pass, .* ago/);
    expect(row('Supervision')).toHaveTextContent(/Error latched .* ago: Kernel errors \(dmesg\) failed/);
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
    expect(slurm).toHaveTextContent(/Stale/);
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

  it('Supervision that never answered says "No data yet" too', () => {
    state('never-supervision', Date.now());
    expect(row('Supervision')).toHaveTextContent('No data yet');
    expect(row('Supervision')).not.toHaveTextContent(/1970/);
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
    expect(within(groups).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      inventory.group,
      inventory.hw,
      inventory.os,
    ]);
    expect(groups).toHaveClass('font-mono');
    expect(screen.getByText(inventory.ip)).toBeInTheDocument();
    expect(screen.getByText(`c017-bmc, ${inventory.bmcIp}`)).toBeInTheDocument();
    expect(screen.getByText(inventory.rack)).toBeInTheDocument();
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
    expect(screen.getByText('Matches the inventory')).toBeInTheDocument();
    rerender(show([]));
    expect(screen.getByText('No drift check')).toBeInTheDocument();
    rerender(show([{ ...DRIFT, ok: null }]));
    expect(screen.getByText('Not run yet')).toBeInTheDocument();
    rerender(show([{ ...DRIFT, ok: false, output: 'ip differs\nrack differs\n' }]));
    fireEvent.click(screen.getByRole('link', { name: 'Differs: 2 findings' }));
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
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/Grafana Explore/);
  });
});

const event = (n: number): ClusterEvent => ({
  id: `e${n}`,
  ts: 1_000_000 - n * 60_000,
  host: 'c017',
  src: 'supervision',
  kind: 'Error',
  user: 'supervision',
  text: `event number ${n}`,
});

describe('ShortTimeline', () => {
  it('shows the three newest events, newest first, and All events opens the Events tab', () => {
    const onTab = vi.fn();
    render(<ShortTimeline events={[1, 2, 3, 4, 5].map(event)} now={1_000_000} onTab={onTab} />);
    const text = screen.getByRole('region', { name: 'Timeline' }).textContent!;
    expect(text).toContain('event number 1');
    expect(text.indexOf('event number 1')).toBeLessThan(text.indexOf('event number 2'));
    expect(text.indexOf('event number 2')).toBeLessThan(text.indexOf('event number 3'));
    expect(text).not.toContain('event number 4');
    fireEvent.click(screen.getByRole('link', { name: 'All events' }));
    expect(onTab).toHaveBeenCalledWith('events');
  });

  it('says "Nothing happened on this host yet."', () => {
    render(<ShortTimeline events={[]} now={0} onTab={() => {}} />);
    expect(screen.getByText('Nothing happened on this host yet.')).toBeInTheDocument();
  });
});
