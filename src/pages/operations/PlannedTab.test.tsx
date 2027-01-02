import { EventCalendar, toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { setWindowWidth } from '../../test-window';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { PreferencesContext } from '../../app/preferencesContext';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { CAN_ALL } from '../../data/fixtures/can';
import { ReadError } from '../../data/readError';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { createPlan } from '../../sim/planner';
import { STEPS } from '../../sim/steps';
import { fold } from '../../data/nodeset';
import { createWorld, tick, type World } from '../../sim/world';
import type { Plan } from '../../data/model';
import { heldAnswer } from '../../test-answer';
import { HOUR, MINUTE, NOW, makeBoard, makeHosts, makeSnapshot } from './fixtures/ops';
import { fakeSource, nowWrapper } from './fixtures/source';
import { PlannedTab } from './PlannedTab';

// The toasts the store writes say, spied on. The calendar draws as Cosmos draws it, and keeps the
// events the tab hands it: a plan's kind is the color it asks for; drawing it is Cosmos's part.
vi.mock('@sckyzo/cosmos-react', async (importOriginal) => {
  const cosmos = await importOriginal<typeof import('@sckyzo/cosmos-react')>();
  return {
    ...cosmos,
    toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
    EventCalendar: vi.fn(cosmos.EventCalendar),
  };
});

// The seeded world at NOW, Friday 11 December 2026 09:00 UTC, held there: only Date is faked, so
// the source finds no tick due. Its plans: "rack r02 firmware" on Saturday 12, "Storage move" on
// Sunday 13, "Slurm 24.05.5 on partition gpu" on Monday 14, the next week.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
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
    <main>
      {/* The page's heading, where focusIfLost would send the focus, behind the drawer. */}
      <h1>Operations</h1>
      <PlannedTab />
      <Where />
    </main>,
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
/** The event titled `title` as the tab last handed it to the calendar. */
const handed = (title: string) =>
  vi.mocked(EventCalendar).mock.lastCall?.[0].events.find((e) => e.title === title);
const panel = (name: string) => screen.getByRole('dialog', { name });
/**
 * The value of a field of the panel, in its description list: the first of the drawer, as the
 * tables' phone cards hold lists of their own.
 */
const field = (drawer: HTMLElement, label: string) =>
  within(drawer.querySelector('dl') as HTMLElement).getByText(label, { selector: 'dt' })
    .nextElementSibling;

describe('PlannedTab', () => {
  it('the three seeded plans sit in their weeks, in their colors', () => {
    renderTab('/operations?tab=planned');
    expect(
      within(day(/^Saturday,? 12 December 2026$/)).getByRole('button', {
        name: /^rack r02 firmware, 32 nodes, mlefevre/,
      })
    ).toBeInTheDocument();
    expect(handed('rack r02 firmware, 32 nodes, mlefevre')).toMatchObject({ intent: 'brand' });
    expect(
      within(day(/^Sunday,? 13 December 2026$/)).getByRole('button', {
        // A drain says so first, then its nodes and its reason as typed.
        name: /^Drain c\[353-368\], Storage move/,
      })
    ).toBeInTheDocument();
    expect(handed('Drain c[353-368], Storage move')).toMatchObject({ intent: 'warning' });
    // The Update is the next week's.
    expect(
      within(calendar()).queryByRole('button', { name: /Slurm 24\.05\.5/ })
    ).not.toBeInTheDocument();
  });

  it('?week= opens the week of that day, from its Monday', () => {
    renderTab('/operations?tab=planned&week=2026-12-16');
    expect(
      within(day(/^Monday,? 14 December 2026$/)).getByRole('button', {
        name: /^Slurm 24\.05\.5 on partition gpu, 32 nodes, jdoe/,
      })
    ).toBeInTheDocument();
    expect(handed('Slurm 24.05.5 on partition gpu, 32 nodes, jdoe')).toMatchObject({
      intent: 'violet',
    });
    expect(day(/^Sunday,? 20 December 2026$/)).toBeInTheDocument();
    expect(
      within(calendar()).queryByRole('button', { name: /rack r02 firmware/ })
    ).not.toBeInTheDocument();
  });

  it('with UTC chosen, a plan in the hour a Paris browser skips in spring sits at its own time', () => {
    vi.stubEnv('TZ', 'Europe/Paris');
    const at = Date.UTC(2026, 2, 27, 9);
    vi.setSystemTime(at);
    // 02:30 UTC on 29 March: Paris goes from 02:00 to 03:00 that night.
    const startsAt = Date.UTC(2026, 2, 29, 2, 30);
    const plan: Plan = {
      id: 'p-1',
      kind: 'maintenance',
      hosts: ['c001'],
      reason: 'Fan swap',
      drainAt: startsAt,
      startsAt,
      endsAt: startsAt + 2 * HOUR,
      assignee: 'jdoe',
      by: 'jdoe',
      at: at - HOUR,
      state: 'scheduled',
      held: [],
      drained: null,
      maintained: [],
      failed: [],
    };
    const { source } = fakeSource(
      makeSnapshot({ now: at, hosts: makeHosts('c001'), board: makeBoard({ plans: [plan] }) })
    );
    const utc = {
      preferences: { ...DEFAULT_PREFERENCES, times: 'utc' as const },
      setPreference: () => {},
      appearance: DEFAULT_APPEARANCE,
      setAppearance: () => {},
    };
    render(
      <PreferencesContext value={utc}>
        <PlannedTab />
      </PreferencesContext>,
      { wrapper: nowWrapper(source, 'operator', '/operations?tab=planned') }
    );
    expect(
      within(day(/^Sunday,? 29 March 2026$/)).getByRole('button', { name: /^Fan swap/ })
    ).toHaveAccessibleName(/02:30/);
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
      screen.getByRole('button', { name: /Slurm 24\.05\.5 on partition gpu, 32 nodes/ })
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

  it("Today in Month, then Week, opens today's week", () => {
    renderTab('/operations?tab=planned&week=2027-01-04');
    fireEvent.click(screen.getByRole('radio', { name: 'Month' }));
    expect(screen.getByRole('heading', { name: 'January 2027' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(screen.getByRole('heading', { name: 'December 2026' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Week' }));
    // Today's week, Monday 7 to Sunday 13 December, is the default: out of the URL.
    expect(where()).toBe('?tab=planned');
    expect(day(/^Friday,? 11 December 2026$/)).toBeInTheDocument();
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
      within(calendar()).getByRole('button', { name: /^rack r02 firmware, 32 nodes/ })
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
    expect(
      within(calendar()).getByRole('button', { name: /^Drain c\[353-368\], Storage move/ })
    ).toBeInTheDocument();
  });

  it('an event opens its panel with ?plan=', async () => {
    const id = seeded('rack r02 firmware');
    const { queryJournal } = renderTab('/operations?tab=planned');
    fireEvent.click(within(calendar()).getByRole('button', { name: /^rack r02 firmware/ }));
    expect(where()).toBe(`?tab=planned&plan=${id}`);

    const drawer = panel('rack r02 firmware');
    expect(field(drawer, 'Kind')).toHaveTextContent('Maintenance');
    expect(field(drawer, 'State')).toHaveTextContent('Scheduled');
    expect(field(drawer, 'Reason')).toHaveTextContent('rack r02 firmware');
    expect(field(drawer, 'Start')).toHaveTextContent('12 Dec 2026 08:00 UTC');
    expect(field(drawer, 'End')).toHaveTextContent('12 Dec 2026 12:00 UTC');
    expect(field(drawer, 'Drain from')).toHaveTextContent('At the start');
    expect(field(drawer, 'Who intervenes')).toHaveTextContent('mlefevre');
    expect(field(drawer, 'Created')).toHaveTextContent('9 Dec 2026 09:00 UTC by mlefevre');
    expect(within(drawer).getByRole('link', { name: 'c[033-064]' })).toHaveAttribute(
      'href',
      '/hosts?nodes=c%5B033-064%5D'
    );
    expect(field(drawer, 'Nodes')).toHaveTextContent('c[033-064], 32 nodes');

    // The nodes and their state, 10 a page, so the journal is in reach.
    const nodes = within(drawer).getByRole('table', { name: 'Nodes' });
    const c033 = within(nodes).getByRole('link', { name: 'c033' }).closest('tr') as HTMLElement;
    expect(c033).toHaveTextContent('OK');
    expect(within(nodes).getByRole('link', { name: 'c042' })).toBeInTheDocument();
    expect(within(nodes).queryByRole('link', { name: 'c043' })).not.toBeInTheDocument();
    // The drawer is the frame of its tables.
    expect(nodes.closest('.rounded-2xl')).toBeNull();
    expect(within(drawer).getByRole('button', { name: 'Cancel…' })).toBeEnabled();
    expect(within(drawer).queryByRole('button', { name: 'End now…' })).not.toBeInTheDocument();

    // The plan's journal, narrowed to the drawer: no Kind (every entry is the plan's), a short
    // time, and who wrote it under what they wrote.
    const journal = within(drawer).getByRole('table', { name: 'Journal' });
    const created = (await within(journal).findByText(/Planned: rack r02 firmware/)).closest(
      'tr'
    ) as HTMLElement;
    expect(within(journal).queryByRole('columnheader', { name: /Kind/ })).not.toBeInTheDocument();
    expect(within(journal).queryByRole('columnheader', { name: /Who/ })).not.toBeInTheDocument();
    expect(created).toHaveTextContent('9 Dec 09:00 UTC');
    expect(created).not.toHaveTextContent('2026');
    expect(created).toHaveTextContent('mlefevre');
    expect(queryJournal.mock.calls.at(-1)![0]).toMatchObject({ plan: id });

    fireEvent.click(within(drawer).getByRole('button', { name: 'Close drawer' }));
    expect(where()).toBe('?tab=planned');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('on a phone, its nodes are their name and their states, and its journal has whole texts', async () => {
    setWindowWidth(390);
    const id = seeded('rack r02 firmware');
    renderTab(`/operations?tab=planned&plan=${id}`);
    const drawer = panel('rack r02 firmware');
    const node = within(drawer)
      .getByRole('list', { name: 'Nodes' })
      .querySelector<HTMLElement>('li[data-row-key="c033"]')!;
    expect(node).toHaveTextContent(/^c033\s*OK\s*Slurm: \w+$/);
    expect(within(node).getByRole('link')).toHaveAttribute('href', '/hosts/c033');
    const journal = await within(drawer).findByRole('list', { name: 'Journal' });
    const text = within(journal).getByText(/Planned: rack r02 firmware/);
    expect(text.closest('.truncate')).toBeNull();
    expect(text.closest('li')).toHaveTextContent(/9 Dec 09:00 UTC · mlefevre$/);
  });

  it('does not show the journal of the plan before while that of the next one is read', async () => {
    const { queryJournal } = renderTab('/operations?tab=planned');
    fireEvent.click(within(calendar()).getByRole('button', { name: /^rack r02 firmware/ }));
    await within(panel('rack r02 firmware')).findByText(/^Planned: rack r02 firmware/);
    queryJournal.mockReturnValue(new Promise(() => {}));
    fireEvent.click(within(calendar()).getByRole('button', { name: /Storage move/ }));
    const next = panel('Storage move');
    expect(within(next).queryByText(/^Planned: rack r02 firmware/)).not.toBeInTheDocument();
    await waitFor(() =>
      expect(within(next).getByRole('heading', { name: 'Storage move' })).toHaveFocus()
    );
  });

  it("keeps the rows of a plan's journal when a refresh fails, and says why", async () => {
    const id = seeded('rack r02 firmware');
    const { source, queryJournal } = renderTab(`/operations?tab=planned&plan=${id}`);
    const drawer = panel('rack r02 firmware');
    const journal = within(drawer).getByRole('table', { name: 'Journal' });
    await within(journal).findByText(/Planned: rack r02 firmware/);
    queryJournal.mockRejectedValue(new ReadError('down', 'BBUI does not answer.'));
    act(() => void source.store.addNote(['c001'], 'moves the revision', 'jdoe'));
    expect(
      await within(drawer).findByText('Could not refresh: BBUI does not answer.')
    ).toBeInTheDocument();
    expect(journal).toHaveTextContent('Planned: rack r02 firmware');
    expect(journal).not.toHaveTextContent('does not answer');
  });

  it('below md, a list of the next 7 days', () => {
    renderTab('/operations?tab=planned');
    const list = screen.getByRole('list', { name: 'Next 7 days' });
    const cards = within(list).getAllByRole('listitem');
    expect(cards).toHaveLength(3);
    expect(cards[0]).toHaveTextContent('rack r02 firmware');
    expect(cards[0]).toHaveTextContent('12 Dec 08:00 to 12:00 UTC: c[033-064], 32 nodes, mlefevre');
    expect(cards[1]).toHaveTextContent('Storage move');
    expect(cards[1]).toHaveTextContent('13 Dec 12:00 to 16:00 UTC: c[353-368], 16 nodes, alice');
    expect(cards[2]).toHaveTextContent('Slurm 24.05.5 on partition gpu');
    expect(cards[2]).toHaveTextContent('14 Dec 08:00 to 14:00 UTC: g[001-032], 32 nodes, jdoe');
    // The kind's color, as in the calendar.
    expect(within(cards[0]).getByText('Maintenance').closest('.bg-brand-50')).not.toBeNull();
    expect(within(cards[1]).getByText('Drain only').closest('.bg-amber-100')).not.toBeNull();
    expect(within(cards[2]).getByText('Update').closest('.bg-violet-100')).not.toBeNull();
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
    // Cancel… went with the write: the focus goes to the drawer's title, not behind the drawer.
    await waitFor(() => expect(within(drawer).getByRole('heading', { level: 2 })).toHaveFocus());
    expect(field(drawer, 'State')).toHaveTextContent('Cancelled');
    expect(within(drawer).queryByRole('button', { name: 'Cancel…' })).not.toBeInTheDocument();
    expect(
      await within(within(drawer).getByRole('table', { name: 'Journal' })).findByText(
        /Cancelled: Firmware not delivered/
      )
    ).toBeInTheDocument();
    // Gone from the calendar.
    expect(
      within(calendar()).queryByRole('button', { name: /rack r02 firmware/ })
    ).not.toBeInTheDocument();
  });

  it('leaves the room of its drawer beside the calendar, and takes it back', () => {
    setWindowWidth(1920);
    renderTab(`/operations?tab=planned&plan=${seeded('rack r02 firmware')}`);
    const days = calendar().closest('[class*="transition-[margin]"]')!;
    expect(days).toHaveClass('xl:me-110');
    act(() => setWindowWidth(2400));
    expect(days).toHaveClass('xl:me-128');
    fireEvent.click(screen.getByRole('button', { name: 'Close drawer' }));
    expect(days.className).not.toContain('xl:me-');
  });

  it('End now… asks a reason, then the plan ends', async () => {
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
    expect(field(drawer, 'State')).toHaveTextContent('Running');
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
    expect(field(drawer, 'End')).toHaveTextContent('11 Dec 2026 09:06 UTC');
    expect(within(drawer).queryByRole('button', { name: 'End now…' })).not.toBeInTheDocument();
    await waitFor(() => expect(within(drawer).getByRole('heading', { level: 2 })).toHaveFocus());
  });

  it('a reason dialog closed without a write gives the focus back to its button', async () => {
    const id = seeded('rack r02 firmware');
    const { cancelPlan } = renderTab(`/operations?tab=planned&plan=${id}`);
    const drawer = panel('rack r02 firmware');
    const opener = within(drawer).getByRole('button', { name: 'Cancel…' });
    opener.focus();
    fireEvent.click(opener);
    const field = within(panel('Cancel "rack r02 firmware"')).getByLabelText(/^Reason/);
    await waitFor(() => expect(document.activeElement).toBe(field));
    // Esc, as a keyboard user leaves it.
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /^Cancel "/ })).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(opener));
    // Keep the plan, the same.
    fireEvent.click(opener);
    fireEvent.click(
      within(panel('Cancel "rack r02 firmware"')).getByRole('button', { name: 'Keep the plan' })
    );
    await waitFor(() => expect(document.activeElement).toBe(opener));
    expect(cancelPlan).not.toHaveBeenCalled();
  });

  it('a refused write keeps the dialog open and says why', async () => {
    const id = seeded('rack r02 firmware');
    const { cancelPlan, source } = renderTab(`/operations?tab=planned&plan=${id}`);
    // As the store answers 409 when the plan started meanwhile.
    cancelPlan.mockRejectedValueOnce(
      new Error(`Plan ${id} is running: only a scheduled or waiting plan can be cancelled.`)
    );
    fireEvent.click(within(panel('rack r02 firmware')).getByRole('button', { name: 'Cancel…' }));
    const ask = panel('Cancel "rack r02 firmware"');
    fireEvent.change(within(ask).getByLabelText(/^Reason/), { target: { value: 'Postponed' } });
    fireEvent.click(within(ask).getByRole('button', { name: 'Cancel the plan' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Not saved', {
        description: `Plan ${id} is running: only a scheduled or waiting plan can be cancelled.`,
      })
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(panel('Cancel "rack r02 firmware"')).toBeInTheDocument();
    expect(within(ask).getByLabelText(/^Reason/)).toHaveValue('Postponed');
    expect(source.getSnapshot().board.plans.find((p) => p.id === id)?.state).toBe('scheduled');
  });

  it('a reason dialog closes once the store has answered, and not one asked again since', async () => {
    const id = seeded('rack r02 firmware');
    const { cancelPlan } = renderTab(`/operations?tab=planned&plan=${id}`);
    const question = () => screen.queryByRole('dialog', { name: 'Cancel "rack r02 firmware"' });
    /** Cancel… with a reason, sent to a store that has not answered. */
    const sendHeld = () => {
      const { answer, resolve } = heldAnswer<void>();
      cancelPlan.mockReturnValueOnce(answer);
      fireEvent.click(within(panel('rack r02 firmware')).getByRole('button', { name: 'Cancel…' }));
      const ask = within(question()!);
      fireEvent.change(ask.getByLabelText(/^Reason/), { target: { value: 'Postponed' } });
      fireEvent.click(ask.getByRole('button', { name: 'Cancel the plan' }));
      expect(question()).toBeInTheDocument();
      return () => act(async () => resolve());
    };
    const first = sendHeld();
    await first();
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('Cancelled: c[033-064]');
    expect(question()).toBeNull();

    // Closed and asked again while the store answers: the answer is to the first one.
    const second = sendHeld();
    fireEvent.click(within(question()!).getByRole('button', { name: 'Keep the plan' }));
    fireEvent.click(within(panel('rack r02 firmware')).getByRole('button', { name: 'Cancel…' }));
    await second();
    expect(toast.success).toHaveBeenCalledTimes(2);
    expect(question()).toBeInTheDocument();
  });

  it('says that a write went through once the drawer shows another plan', async () => {
    const { cancelPlan } = renderTab(`/operations?tab=planned&plan=${seeded('rack r02 firmware')}`);
    const { answer, resolve } = heldAnswer<void>();
    cancelPlan.mockReturnValueOnce(answer);
    fireEvent.click(within(panel('rack r02 firmware')).getByRole('button', { name: 'Cancel…' }));
    const ask = within(panel('Cancel "rack r02 firmware"'));
    fireEvent.change(ask.getByLabelText(/^Reason/), { target: { value: 'Postponed' } });
    fireEvent.click(ask.getByRole('button', { name: 'Cancel the plan' }));
    fireEvent.click(ask.getByRole('button', { name: 'Keep the plan' }));
    fireEvent.click(within(calendar()).getByRole('button', { name: /Storage move/ }));
    expect(panel('Storage move')).toBeInTheDocument();
    await act(async () => resolve());
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('Cancelled: c[033-064]');
  });

  it('a reason dialog closes, sending nothing, when the plan moves on', () => {
    const scheduled: Plan = {
      id: 'p-1',
      kind: 'maintenance',
      hosts: ['c001', 'c002'],
      reason: 'Fan swap',
      drainAt: NOW + HOUR,
      startsAt: NOW + HOUR,
      endsAt: NOW + 3 * HOUR,
      assignee: 'jdoe',
      by: 'jdoe',
      at: NOW - HOUR,
      state: 'scheduled',
      held: [],
      drained: null,
      maintained: [],
      failed: [],
    };
    const running: Plan = { ...scheduled, state: 'running' };
    const at = (plan: Plan, now: number) =>
      makeSnapshot({ now, hosts: makeHosts('c[001-002]'), board: makeBoard({ plans: [plan] }) });
    const fake = fakeSource(at(scheduled, NOW));
    const cancelPlan = vi.fn();
    const endPlan = vi.fn();
    const source = {
      ...fake.source,
      queryJournal: () => Promise.resolve({ entries: [], total: 0, authors: [] }),
      store: { cancelPlan, endPlan },
    } as unknown as DataSource;
    render(<PlannedTab />, {
      wrapper: nowWrapper(source, 'operator', '/operations?tab=planned&plan=p-1'),
    });

    // Cancel… was asked, then left for the page behind: the plan that starts leaves the focus there.
    fireEvent.click(within(panel('Fan swap')).getByRole('button', { name: 'Cancel…' }));
    fireEvent.click(
      within(panel('Cancel "Fan swap"')).getByRole('button', { name: 'Keep the plan' })
    );
    const behind = screen.getByRole('button', { name: 'Next week' });
    act(() => behind.focus());
    act(() => fake.publish(at(running, NOW + HOUR)));
    expect(behind).toHaveFocus();
    act(() => fake.publish(at(scheduled, NOW)));

    // Cancel… is open as the plan starts: it cannot be cancelled any more.
    fireEvent.click(within(panel('Fan swap')).getByRole('button', { name: 'Cancel…' }));
    fireEvent.change(within(panel('Cancel "Fan swap"')).getByLabelText(/^Reason/), {
      target: { value: 'Postponed' },
    });
    act(() => fake.publish(at(running, NOW + HOUR)));
    expect(screen.queryByRole('dialog', { name: /^Cancel "/ })).not.toBeInTheDocument();

    // End now… is open as the plan's own end comes.
    fireEvent.click(within(panel('Fan swap')).getByRole('button', { name: 'End now…' }));
    fireEvent.change(within(panel('End "Fan swap" now')).getByLabelText(/^Reason/), {
      target: { value: 'Done' },
    });
    act(() => fake.publish(at(running, NOW + 3 * HOUR)));
    expect(screen.queryByRole('dialog', { name: /^End "/ })).not.toBeInTheDocument();
    expect(cancelPlan).not.toHaveBeenCalled();
    expect(endPlan).not.toHaveBeenCalled();
  });

  it('a held plan names its held nodes, those still out, those a step failed on and those back', () => {
    // c002 and c004 failed their checks at the end, and c004 has come back since; a step failed on
    // c003 before it ever left production.
    const held: Plan = {
      id: 'p-1',
      kind: 'maintenance',
      hosts: ['c001', 'c002', 'c003', 'c004'],
      reason: 'Fan swap',
      drainAt: NOW - 3 * HOUR,
      startsAt: NOW - 3 * HOUR,
      endsAt: NOW - HOUR,
      assignee: 'jdoe',
      by: 'jdoe',
      at: NOW - 24 * HOUR,
      state: 'held',
      held: ['c002', 'c003', 'c004'],
      drained: ['c001', 'c002', 'c004'],
      maintained: ['c001', 'c002', 'c004'],
      failed: ['c003'],
    };
    const fake = fakeSource(
      makeSnapshot({
        now: NOW,
        hosts: [
          ...makeHosts('c001'),
          ...makeHosts('c002', { slurm: 'drain' }),
          ...makeHosts('c003'),
          ...makeHosts('c004'),
        ],
        board: makeBoard({ plans: [held] }),
      })
    );
    const source = {
      ...fake.source,
      queryJournal: () => Promise.resolve({ entries: [], total: 0, authors: [] }),
    } as unknown as DataSource;
    render(<PlannedTab />, {
      wrapper: nowWrapper(source, 'operator', '/operations?tab=planned&plan=p-1'),
    });
    const drawer = panel('Fan swap');
    expect(field(drawer, 'State')).toHaveTextContent('Held');
    expect(field(drawer, 'Still out of production')).toHaveTextContent('c002');
    expect(field(drawer, 'In production, but a step failed on it')).toHaveTextContent('c003');
    expect(field(drawer, 'Back in production')).toHaveTextContent('c004');
  });

  it('a held plan counts its held nodes when they are many and scattered', () => {
    const hosts = Array.from({ length: 40 }, (_, i) => `c${String(2 * i + 1).padStart(3, '0')}`);
    const world = createWorld(NOW);
    const plan = createPlan(
      world,
      {
        kind: 'maintenance',
        hosts,
        reason: 'PDU swap',
        drainAt: NOW + HOUR,
        startsAt: NOW + HOUR,
        endsAt: NOW + 2 * HOUR,
        assignee: 'alice',
      },
      'alice'
    );
    Object.assign(
      world.bbui.plans.find(({ id }) => id === plan.id)!,
      {
        state: 'held',
        held: hosts,
        drained: hosts,
        failed: hosts,
      }
    );
    renderTab(`/operations?tab=planned&plan=${plan.id}`, 'operator', world);
    // All but those that this cluster has out of production already.
    const failed = field(panel('PDU swap'), 'In production, but a step failed on it');
    expect(failed).toHaveTextContent(/^3\d nodes in 3 racks$/);
  });

  it('a 24 h drain lead reads in hours, as the plan dialog offers it', () => {
    const world = createWorld(NOW);
    const startsAt = NOW + 25 * HOUR;
    const plan = createPlan(
      world,
      {
        kind: 'maintenance',
        hosts: ['c004'],
        reason: 'BIOS update',
        drainAt: startsAt - 24 * HOUR,
        startsAt,
        endsAt: startsAt + 2 * HOUR,
        assignee: 'alice',
      },
      'alice'
    );
    renderTab(`/operations?tab=planned&plan=${plan.id}`, 'operator', world);
    expect(field(panel('BIOS update'), 'Drain from')).toHaveTextContent(
      '24 h before the start (10:00 UTC)'
    );
  });

  it('a long scattered set is counted, on its card and in the panel, which still give it all', () => {
    // One node in two: no range says them.
    const world = createWorld(NOW);
    const hosts = Array.from({ length: 40 }, (_, i) => `c${String(2 * i + 1).padStart(3, '0')}`);
    const set = fold(hosts);
    const startsAt = NOW + 2 * HOUR;
    const plan = createPlan(
      world,
      {
        kind: 'maintenance',
        hosts,
        reason: 'PDU swap',
        drainAt: startsAt,
        startsAt,
        endsAt: startsAt + HOUR,
        assignee: 'alice',
      },
      'alice'
    );
    renderTab(`/operations?tab=planned&plan=${plan.id}`, 'operator', world);
    const [card] = within(screen.getByRole('list', { name: 'Next 7 days' })).getAllByRole(
      'listitem'
    );
    expect(card).toHaveTextContent(/UTC: 40 nodes, alice$/);
    const nodes = field(panel('PDU swap'), 'Nodes') as HTMLElement;
    expect(nodes).toHaveTextContent(/^40 nodes in 3 racks$/);
    expect(within(nodes).getByTitle(set)).toBeInTheDocument();
    expect(within(nodes).getByRole('link', { name: '40 nodes' })).toHaveAttribute(
      'href',
      `/hosts?${new URLSearchParams({ nodes: set })}`
    );
  });

  it('Drain from says how long before the start, then the time', () => {
    const world = createWorld(NOW);
    const startsAt = NOW + 24 * HOUR;
    const plan = createPlan(
      world,
      {
        kind: 'drain',
        hosts: ['c003'],
        reason: 'PDU swap',
        drainAt: startsAt - 4 * HOUR,
        startsAt,
        endsAt: startsAt + 2 * HOUR,
        assignee: 'alice',
      },
      'alice'
    );
    renderTab(`/operations?tab=planned&plan=${plan.id}`, 'operator', world);
    expect(field(panel('PDU swap'), 'Drain from')).toHaveTextContent(
      '4 h before the start (12 Dec 05:00 UTC)'
    );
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
        name: /^Maintenance on c\[033-064\], 32 nodes, mlefevre/,
      })
    ).toBeInTheDocument();
    const card = within(screen.getByRole('list', { name: 'Next 7 days' })).getAllByRole(
      'listitem'
    )[0];
    expect(card).toHaveTextContent('Maintenance on c[033-064]');
    // The name gives the set: the line says it no more.
    expect(card).toHaveTextContent('12 Dec 08:00 to 12:00 UTC: 32 nodes, mlefevre');
    expect(card.textContent?.match(/c\[033-064\]/g)).toHaveLength(1);
    expect(screen.queryByText(/rack r02 firmware/)).not.toBeInTheDocument();

    const drawer = panel('Maintenance on c[033-064]');
    expect(
      within(drawer.querySelector('dl') as HTMLElement).queryByText('Reason', { selector: 'dt' })
    ).not.toBeInTheDocument();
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
          <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, set)}>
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
