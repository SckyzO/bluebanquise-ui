import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoleContext, type Role } from '../../app/role';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { createPlan } from '../../sim/planner';
import { STEPS } from '../../sim/steps';
import { createWorld, tick, type World } from '../../sim/world';
import { HOUR, MINUTE, NOW } from './fixtures/ops';
import { nowWrapper } from './fixtures/source';
import { PlannedTab } from './PlannedTab';

// The seeded world at NOW, Friday 11 December 2026 09:00 UTC, held there: only Date is faked, so
// the source finds no tick due. Its plans: "rack r02 firmware" on Saturday 12, "Storage move" on
// Sunday 13, "Slurm 24.05.5 on partition gpu" on Monday 14, the next week.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  // jsdom has no matchMedia: the calendar draws its whole week from 40rem up.
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    matches: query === '(min-width: 40rem)',
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Where() {
  return <output aria-label="where">{useLocation().search}</output>;
}

/**
 * The simulator as the tab reads it, for jdoe in `role`, as the Shell tells the store: a viewer's
 * board has no plan reason. Its journal and its plan writes are spied on.
 */
function spiedSource(world: World, role: Role = 'operator') {
  const real = createSimulatorSource(world);
  real.director.setIdentity({ user: 'jdoe', role });
  const queryJournal = vi.fn(real.queryJournal);
  const cancelPlan = vi.fn(real.store.cancelPlan);
  const endPlan = vi.fn(real.store.endPlan);
  const source = {
    ...real,
    queryJournal,
    store: { ...real.store, cancelPlan, endPlan },
  } as DataSource;
  return { source, queryJournal, cancelPlan, endPlan };
}

function renderTab(url: string, role: Role = 'operator', world: World = createWorld(NOW)) {
  const spied = spiedSource(world, role);
  render(
    <>
      <PlannedTab />
      <Where />
    </>,
    { wrapper: nowWrapper(spied.source, role, url) }
  );
  return spied;
}

/** The id of the seeded plan with this reason. */
const seeded = (reason: string) => {
  const plan = createWorld(NOW).bbui.plans.find((p) => p.reason === reason);
  if (plan === undefined) throw new Error(`No seeded plan "${reason}"`);
  return plan.id;
};

const where = () => screen.getByLabelText('where').textContent;
const calendar = () => screen.getByRole('group', { name: /^Schedule for/ });
const day = (name: RegExp) => within(calendar()).getByRole('group', { name });
const panel = (name: string) => screen.getByRole('dialog', { name });

describe('PlannedTab', () => {
  it('the three seeded plans sit in their weeks, in their colors', () => {
    renderTab('/operations?tab=planned');
    const rack = within(day(/^Saturday,? 12 December 2026$/)).getByRole('button', {
      name: /^rack r02 firmware · 32 nodes · mlefevre/,
    });
    expect(rack).toHaveClass('border-brand-500');
    const storage = within(day(/^Sunday,? 13 December 2026$/)).getByRole('button', {
      name: /^Storage move · 16 nodes · alice/,
    });
    expect(storage).toHaveClass('border-amber-500');
    // The Update is the next week's.
    expect(
      within(calendar()).queryByRole('button', { name: /Slurm 24\.05\.5/ })
    ).not.toBeInTheDocument();
  });

  it('?week= opens the week of that day, from its Monday', () => {
    renderTab('/operations?tab=planned&week=2026-12-16');
    const update = within(day(/^Monday,? 14 December 2026$/)).getByRole('button', {
      name: /^Slurm 24\.05\.5 on partition gpu · 32 nodes · jdoe/,
    });
    expect(update).toHaveClass('border-violet-500');
    expect(day(/^Sunday,? 20 December 2026$/)).toBeInTheDocument();
    expect(
      within(calendar()).queryByRole('button', { name: /rack r02 firmware/ })
    ).not.toBeInTheDocument();
  });

  it('the next week goes in the URL, and the current one leaves it', () => {
    renderTab('/operations?tab=planned');
    fireEvent.click(screen.getByRole('button', { name: 'Next week' }));
    expect(where()).toBe('?tab=planned&week=2026-12-14');
    expect(within(calendar()).getByRole('button', { name: /Slurm 24\.05\.5/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }));
    expect(where()).toBe('?tab=planned');
  });

  it("Month shows the month of the shown week, and back to Week keeps the URL's week", () => {
    renderTab('/operations?tab=planned&week=2026-12-16');
    fireEvent.click(screen.getByRole('radio', { name: 'Month' }));
    expect(screen.getByRole('heading', { name: 'December 2026' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Slurm 24\.05\.5 on partition gpu · 32 nodes/ })
    ).toBeInTheDocument();
    expect(where()).toBe('?tab=planned&week=2026-12-16');
    fireEvent.click(screen.getByRole('radio', { name: 'Week' }));
    expect(where()).toBe('?tab=planned&week=2026-12-16');
    expect(day(/^Monday,? 14 December 2026$/)).toBeInTheDocument();

    // A month moved in Month stays out of the URL; back to Week opens the Monday of that month's
    // first day.
    fireEvent.click(screen.getByRole('radio', { name: 'Month' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('heading', { name: 'January 2027' })).toBeInTheDocument();
    expect(where()).toBe('?tab=planned&week=2026-12-16');
    fireEvent.click(screen.getByRole('radio', { name: 'Week' }));
    expect(where()).toBe('?tab=planned&week=2026-12-28');
    expect(day(/^Friday,? 1 January 2027$/)).toBeInTheDocument();
  });

  it('Day moves by a day, without touching the URL', () => {
    renderTab('/operations?tab=planned');
    fireEvent.click(screen.getByRole('radio', { name: 'Day' }));
    // The current week: today, Friday 11.
    expect(
      screen.getByRole('heading', { name: /^Friday,? 11 December 2026$/ })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next day' }));
    expect(
      screen.getByRole('heading', { name: /^Saturday,? 12 December 2026$/ })
    ).toBeInTheDocument();
    expect(
      within(calendar()).getByRole('button', { name: /^rack r02 firmware · 32 nodes/ })
    ).toBeInTheDocument();
    expect(where()).toBe('?tab=planned');
    // Into the next week, still out of the URL; back to Week opens that day's week.
    fireEvent.click(screen.getByRole('button', { name: 'Next day' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next day' }));
    expect(
      screen.getByRole('heading', { name: /^Monday,? 14 December 2026$/ })
    ).toBeInTheDocument();
    expect(where()).toBe('?tab=planned');
    fireEvent.click(screen.getByRole('radio', { name: 'Week' }));
    expect(where()).toBe('?tab=planned&week=2026-12-14');
  });

  it('a cancelled plan is not drawn', () => {
    const world = createWorld(NOW);
    const { source } = spiedSource(world);
    source.store.cancelPlan(seeded('rack r02 firmware'), 'Firmware not delivered', 'mlefevre');
    renderTab('/operations?tab=planned', 'operator', world);
    expect(
      within(calendar()).queryByRole('button', { name: /rack r02 firmware/ })
    ).not.toBeInTheDocument();
    expect(within(calendar()).getByRole('button', { name: /^Storage move/ })).toBeInTheDocument();
  });

  it('an event opens its panel with ?plan=', async () => {
    const id = seeded('rack r02 firmware');
    const { queryJournal } = renderTab('/operations?tab=planned');
    fireEvent.click(within(calendar()).getByRole('button', { name: /^rack r02 firmware/ }));
    expect(where()).toBe(`?tab=planned&plan=${id}`);

    const drawer = panel('rack r02 firmware');
    const field = (label: string) =>
      within(drawer).getByText(label, { selector: 'dt' }).nextElementSibling;
    expect(field('Kind')).toHaveTextContent('Maintenance');
    expect(field('State')).toHaveTextContent('Scheduled');
    expect(field('Reason')).toHaveTextContent('rack r02 firmware');
    expect(field('Start')).toHaveTextContent('12 Dec 2026 08:00 UTC');
    expect(field('End')).toHaveTextContent('12 Dec 2026 12:00 UTC');
    expect(field('Drain from')).toHaveTextContent('At the start');
    expect(field('Who intervenes')).toHaveTextContent('mlefevre');
    expect(field('Created')).toHaveTextContent('9 Dec 2026 09:00 UTC by mlefevre');
    expect(within(drawer).getByRole('link', { name: 'c[033-064]' })).toHaveAttribute(
      'href',
      '/hosts?nodes=c%5B033-064%5D'
    );
    expect(field('Nodes')).toHaveTextContent('c[033-064], 32 nodes');

    // The nodes and their state.
    const nodes = within(drawer).getByRole('table', { name: 'Nodes' });
    const c033 = within(nodes).getByRole('link', { name: 'c033' }).closest('tr') as HTMLElement;
    expect(c033).toHaveTextContent('OK');
    expect(within(drawer).getByRole('button', { name: 'Cancel…' })).toBeEnabled();
    expect(within(drawer).queryByRole('button', { name: 'End now…' })).not.toBeInTheDocument();

    // The plan's journal, as the Journal shows it.
    const journal = within(drawer).getByRole('table', { name: 'Journal' });
    expect(await within(journal).findByText(/Planned: rack r02 firmware/)).toBeInTheDocument();
    expect(queryJournal.mock.calls.at(-1)![0]).toMatchObject({ plan: id });

    fireEvent.click(within(drawer).getByRole('button', { name: 'Close drawer' }));
    expect(where()).toBe('?tab=planned');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('below md, a list of the next 7 days', () => {
    renderTab('/operations?tab=planned');
    const list = screen.getByRole('list', { name: 'Next 7 days' });
    const cards = within(list).getAllByRole('listitem');
    expect(cards).toHaveLength(3);
    expect(cards[0]).toHaveTextContent('rack r02 firmware');
    expect(cards[0]).toHaveTextContent('Maintenance');
    expect(cards[0]).toHaveTextContent('12 Dec 08:00 UTC to 12:00 UTC');
    expect(cards[0]).toHaveTextContent('c[033-064], 32 nodes');
    expect(cards[0]).toHaveTextContent('mlefevre');
    expect(cards[1]).toHaveTextContent('Storage move');
    expect(cards[1]).toHaveTextContent('Drain only');
    expect(cards[1]).toHaveTextContent('13 Dec 12:00 UTC to 16:00 UTC');
    expect(cards[2]).toHaveTextContent('Slurm 24.05.5 on partition gpu');
    expect(cards[2]).toHaveTextContent('Update');
    expect(cards[2]).toHaveTextContent('14 Dec 08:00 UTC to 14:00 UTC');
    // The Update is in the list, though the calendar shows this week only.
    fireEvent.click(within(cards[2]).getByRole('button', { name: /Slurm 24\.05\.5/ }));
    expect(where()).toBe(`?tab=planned&plan=${seeded('Slurm 24.05.5 on partition gpu')}`);
  });

  it('Cancel… asks a reason, then the plan is cancelled', async () => {
    const id = seeded('rack r02 firmware');
    const { cancelPlan, source } = renderTab(`/operations?tab=planned&plan=${id}`);
    fireEvent.click(within(panel('rack r02 firmware')).getByRole('button', { name: 'Cancel…' }));
    const ask = panel('Cancel "rack r02 firmware"');
    // It drains at its start, tomorrow: nothing to bring back yet.
    expect(within(ask).getByText('Its steps do not run.')).toBeInTheDocument();
    // One Cancel only: the dialog's own is "Keep the plan".
    expect(within(ask).queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(within(ask).getByRole('button', { name: 'Keep the plan' })).toBeEnabled();
    const confirm = within(ask).getByRole('button', { name: 'Cancel the plan' });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(ask).getByLabelText(/^Reason/), {
      target: { value: '  Firmware not delivered ' },
    });
    fireEvent.click(confirm);

    expect(cancelPlan).toHaveBeenCalledWith(id, 'Firmware not delivered', 'jdoe');
    expect(screen.queryByRole('dialog', { name: /^Cancel "/ })).not.toBeInTheDocument();
    expect(source.getSnapshot().board.plans.find((p) => p.id === id)?.state).toBe('cancelled');
    const drawer = panel('rack r02 firmware');
    expect(
      within(drawer).getByText('State', { selector: 'dt' }).nextElementSibling
    ).toHaveTextContent('Cancelled');
    expect(within(drawer).queryByRole('button', { name: 'Cancel…' })).not.toBeInTheDocument();
    expect(
      await within(drawer).findByText(/Cancelled: Firmware not delivered/)
    ).toBeInTheDocument();
    // Gone from the calendar.
    expect(
      within(calendar()).queryByRole('button', { name: /rack r02 firmware/ })
    ).not.toBeInTheDocument();
  });

  it('End now… asks a reason, then the plan ends', () => {
    // A plan of alice's on c003, running since NOW + 5 min until NOW + 1 h.
    const world = createWorld(NOW);
    const plan = createPlan(
      world,
      {
        kind: 'maintenance',
        hosts: ['c003'],
        reason: 'PSU swap',
        drainAt: NOW,
        startsAt: NOW + 5 * MINUTE,
        endsAt: NOW + HOUR,
        assignee: 'alice',
      },
      'alice'
    );
    for (let t = NOW + 10_000; t <= NOW + 6 * MINUTE; t += 10_000) tick(world, t, STEPS);
    expect(plan.state).toBe('running');
    vi.setSystemTime(world.now);

    const { endPlan, source } = renderTab(
      `/operations?tab=planned&plan=${plan.id}`,
      'operator',
      world
    );
    const drawer = panel('PSU swap');
    expect(
      within(drawer).getByText('State', { selector: 'dt' }).nextElementSibling
    ).toHaveTextContent('Running');
    expect(within(drawer).queryByRole('button', { name: 'Cancel…' })).not.toBeInTheDocument();
    fireEvent.click(within(drawer).getByRole('button', { name: 'End now…' }));
    const ask = panel('End "PSU swap" now');
    expect(within(ask).getByText(/^BBUI probes the nodes now\./)).toBeInTheDocument();
    expect(within(ask).getByRole('button', { name: 'Cancel' })).toBeEnabled();
    fireEvent.change(within(ask).getByLabelText(/^Reason/), { target: { value: 'Done early' } });
    fireEvent.click(within(ask).getByRole('button', { name: 'End now' }));

    expect(endPlan).toHaveBeenCalledWith(plan.id, 'Done early', 'jdoe');
    expect(screen.queryByRole('dialog', { name: /^End "/ })).not.toBeInTheDocument();
    // Its end is now: the end runs, and the panel offers no second one.
    expect(source.getSnapshot().board.plans.find((p) => p.id === plan.id)?.endsAt).toBe(world.now);
    expect(
      within(drawer).getByText('End', { selector: 'dt' }).nextElementSibling
    ).toHaveTextContent('11 Dec 2026 09:06 UTC');
    expect(within(drawer).queryByRole('button', { name: 'End now…' })).not.toBeInTheDocument();
  });

  it('an unknown plan says so', () => {
    renderTab('/operations?tab=planned&plan=p-999');
    const drawer = panel('Plan p-999');
    expect(within(drawer).getByText('This plan is not on the board.')).toBeInTheDocument();
    fireEvent.click(within(drawer).getByRole('button', { name: 'Close drawer' }));
    expect(where()).toBe('?tab=planned');
  });

  it('a viewer gets no reason, no journal, and disabled buttons', () => {
    const id = seeded('rack r02 firmware');
    const { queryJournal } = renderTab(`/operations?tab=planned&plan=${id}`, 'viewer');
    // The calendar and the list name each plan by its kind and its nodes.
    expect(
      within(calendar()).getByRole('button', {
        name: /^Maintenance on c\[033-064\] · 32 nodes · mlefevre/,
      })
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: 'Next 7 days' })).getAllByRole('listitem')[0]
    ).toHaveTextContent('Maintenance on c[033-064]');
    expect(screen.queryByText(/rack r02 firmware/)).not.toBeInTheDocument();

    const drawer = panel('Maintenance on c[033-064]');
    expect(within(drawer).queryByText('Reason', { selector: 'dt' })).not.toBeInTheDocument();
    expect(within(drawer).queryByRole('table', { name: 'Journal' })).not.toBeInTheDocument();
    expect(queryJournal).not.toHaveBeenCalled();
    const cancel = within(drawer).getByRole('button', { name: 'Cancel…' });
    expect(cancel).toBeDisabled();
    expect(cancel.parentElement).toHaveAccessibleDescription('Operator role needed.');
    // The node set is names, not free text: it still links to the Hosts page.
    expect(within(drawer).getByRole('link', { name: 'c[033-064]' })).toBeInTheDocument();
    // A viewer opens no host page.
    expect(within(drawer).queryByRole('link', { name: 'c033' })).not.toBeInTheDocument();
  });

  it('a role change closes the reason dialog and sends nothing', () => {
    const id = seeded('rack r02 firmware');
    const { source, cancelPlan } = spiedSource(createWorld(NOW));
    function Harness() {
      const [role, set] = useState<Role>('operator');
      return (
        <DataSourceProvider source={source}>
          <RoleContext value={{ role, setRole: set, canAct: role !== 'viewer' }}>
            <MemoryRouter initialEntries={[`/operations?tab=planned&plan=${id}`]}>
              <PlannedTab />
              <button onClick={() => set('viewer')}>Be a viewer</button>
              <button onClick={() => set('operator')}>Be an operator</button>
            </MemoryRouter>
          </RoleContext>
        </DataSourceProvider>
      );
    }
    render(<Harness />);
    fireEvent.click(within(panel('rack r02 firmware')).getByRole('button', { name: 'Cancel…' }));
    fireEvent.change(within(panel('Cancel "rack r02 firmware"')).getByLabelText(/^Reason/), {
      target: { value: 'Postponed' },
    });
    fireEvent.click(screen.getByText('Be a viewer'));
    expect(screen.queryByRole('dialog', { name: /^Cancel "/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Be an operator'));
    expect(screen.queryByRole('dialog', { name: /^Cancel "/ })).not.toBeInTheDocument();
    expect(cancelPlan).not.toHaveBeenCalled();
  });
});
