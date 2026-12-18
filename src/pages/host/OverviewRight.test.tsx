import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render as rtlRender, screen, within } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { PreferencesContext } from '../../app/preferencesContext';
import type { ClusterEvent, HostDetail } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { hostFixture, type FixtureName } from './fixtures/hosts';
import { IdentityCard } from './IdentityCard';
import { OpenIn } from './OpenIn';
import { ShortTimeline } from './ShortTimeline';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

/** Identity and Timeline link to a tab with the page's parameters: they render under a router. */
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MemoryRouter });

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

  it("writes an event as its pack, then its title and the pack's own words, the time under it", () => {
    const text =
      'on_fail: scontrol update nodename=c017 state=drain reason="[supervision] dmesg" → exit 0';
    render(
      <ShortTimeline
        events={[{ ...event(1), kind: 'Action', text }]}
        now={1_000_000}
        onTab={() => {}}
      />
    );
    // Cut to two lines by CSS: the full text stays in the DOM, and the title gives it to the mouse.
    const line = screen.getByTitle(`Action: ${text}`);
    expect(line.textContent).toBe(`supervision Action: ${text}`);
    const item = line.closest('li')!;
    expect(item.textContent).toBe(`${line.textContent}1 minute ago`);
  });

  it('writes an audit line as "Audit line", as the feed does', () => {
    render(
      <ShortTimeline events={[{ ...event(1), kind: 'AUDIT' }]} now={1_000_000} onTab={() => {}} />
    );
    expect(screen.getByText('Audit line')).toBeInTheDocument();
  });

  it('says "Nothing happened on this host yet."', () => {
    render(<ShortTimeline events={[]} now={0} onTab={() => {}} />);
    expect(screen.getByText('Nothing happened on this host yet.')).toBeInTheDocument();
  });
});

describe('the right column', () => {
  it('names each card by an h2 in its words as written, the capitals coming from CSS', () => {
    const { detail } = hostFixture('c098');
    render(
      <InUtc now={Date.now()}>
        <IdentityCard
          inventory={detail.inventory}
          supervision={detail.supervision}
          onTab={() => {}}
        />
        <OpenIn host="c098" />
        <ShortTimeline events={[]} now={0} onTab={() => {}} />
      </InUtc>
    );
    for (const name of ['Identity', 'Open in', 'Timeline']) {
      const heading = screen.getByRole('heading', { level: 2, name });
      expect(heading).toHaveTextContent(new RegExp(`^${name}$`));
      expect(screen.getByRole('region', { name })).toContainElement(heading);
    }
  });
});
