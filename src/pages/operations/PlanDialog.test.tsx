import { EventCalendar, toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createElement, useState, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { DEFAULT_PREFERENCES, type TimeZonePref } from '../../app/preferences';
import { PreferencesContext } from '../../app/preferencesContext';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { CAN_ALL } from '../../data/fixtures/can';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { planReasonMax } from '../../data/validate';
import { createSimulatorSource } from '../../sim';
import { createPlan } from '../../sim/planner';
import { createWorld, type World } from '../../sim/world';
import { heldAnswer } from '../../test-answer';
import { Operations } from '../Operations';
import { HOUR, MINUTE, NOW } from './fixtures/ops';
import { PlanDialog } from './PlanDialog';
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

// jsdom has no scrollIntoView: Cosmos Tabs keeps the selected tab in view with it, and the
// calendar its keyboard cursor.
Element.prototype.scrollIntoView = () => {};

// The seeded world at NOW, Friday 11 December 2026 09:00 UTC, held there: only Date is faked, so
// the source finds no tick due. Its "rack r02 firmware" holds c[033-064] on Saturday 12, 08:00 to
// 12:00 UTC. The browser is in Paris, an hour ahead of the UTC the app shows: the pickers and the
// calendar draw in the browser's zone, and must still read and write the Times zone.
const savedTZ = process.env.TZ;
beforeEach(() => {
  process.env.TZ = 'Europe/Paris';
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  if (savedTZ === undefined) delete process.env.TZ;
  else process.env.TZ = savedTZ;
});

/** The simulator for jdoe, an operator, with its plan writes spied on. */
function spiedSource(world: World = createWorld(NOW)) {
  const real = createSimulatorSource(world);
  real.director.setIdentity({ user: 'jdoe', role: 'operator' });
  const plan = vi.fn(real.store.plan);
  const source = { ...real, store: { ...real.store, plan } } as DataSource;
  return { source, plan };
}

/** The providers of the page: the source, the role, the Times zone, a router at `url`. */
function providers(
  source: DataSource,
  role: Role,
  url = '/',
  times: TimeZonePref = 'utc',
  user = 'jdoe'
) {
  const preferences = {
    preferences: { ...DEFAULT_PREFERENCES, times },
    setPreference: () => {},
    appearance: DEFAULT_APPEARANCE,
    setAppearance: () => {},
  };
  return function Providers({ children }: { children: ReactNode }) {
    return (
      <DataSourceProvider source={source}>
        <RoleContext value={roleValue({ user, role }, CAN_ALL, () => {})}>
          <PreferencesContext value={preferences}>
            <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>
          </PreferencesContext>
        </RoleContext>
      </DataSourceProvider>
    );
  };
}

/** The dialog alone, opened at `at`, for `user`, an operator. */
function renderDialog(
  at: number | null,
  { world = createWorld(NOW), times = 'utc' as TimeZonePref, user = 'jdoe' } = {}
) {
  const spied = spiedSource(world);
  const onClose = vi.fn();
  const view = render(createElement(PlanDialog, { at, onClose }), {
    wrapper: providers(spied.source, 'operator', '/', times, user),
  });
  return { ...spied, onClose, ...view };
}

const dialog = () => screen.getByRole('dialog', { name: 'Plan a maintenance' });
const field = (label: string | RegExp) => within(dialog()).getByLabelText(label);
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const submit = () => within(dialog()).getByRole('button', { name: 'Plan maintenance' });
/** What is said under the field `label`: its description, then its error. */
const said = (label: string | RegExp) => {
  const ids = field(label).getAttribute('aria-describedby') ?? '';
  return ids
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');
};
/** Picks a day in the calendar of the date field `label`. */
const pickDay = (label: string, day: RegExp) => {
  fireEvent.click(field(label));
  const calendar = screen.getByRole('dialog', { name: `${label} calendar` });
  fireEvent.click(within(calendar).getByRole('button', { name: day }));
};

const calendar = () => screen.getByRole('group', { name: /^Schedule for/ });
const day = (name: RegExp) => within(calendar()).getByRole('group', { name });
/** A click on the empty slot of `day` at `hour`, as the grid places it: a column is 24 hours. */
const clickSlot = (name: RegExp, hour: number) => {
  const column = day(name);
  const hourHeight = parseFloat(column.style.height) / 24;
  fireEvent.click(column, { clientY: hour * hourHeight + 5 });
};
/** The event titled `title` as the tab last handed it to the calendar. */
const handed = (title: string) =>
  vi.mocked(EventCalendar).mock.lastCall?.[0].events.find((e) => e.title === title);

describe('PlanDialog', () => {
  it.each(['Start', 'End'])(
    'the %s calendar starts its week on Monday, as Planned does',
    (label) => {
      renderDialog(null);
      fireEvent.click(field(label));
      const calendar = screen.getByRole('dialog', { name: `${label} calendar` });
      const days = within(calendar).getAllByText(/^(Mo|Tu|We|Th|Fr|Sa|Su)$/);
      expect(days.map((d) => d.textContent)).toEqual(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']);
    }
  );

  it('plans an Update on c[065-068] and shows it in the calendar', async () => {
    const { source, plan } = spiedSource();
    render(<Operations />, { wrapper: providers(source, 'operator', '/operations?tab=planned') });
    fireEvent.click(screen.getByRole('button', { name: 'Plan a maintenance…' }));

    // Tomorrow 08:00 to 12:00 in the Times zone, drained 4 h before, by me.
    expect(field('Kind')).toHaveValue('maintenance');
    expect(field('Start')).toHaveTextContent('12 Dec 2026');
    expect(field('Start time')).toHaveValue('08:00');
    expect(field('End')).toHaveTextContent('12 Dec 2026');
    expect(field('End time')).toHaveValue('12:00');
    expect(field('Drain from')).toHaveValue('4');
    expect(said('Drain from')).toContain('Drains the Slurm nodes from 12 Dec 04:00 UTC.');
    expect(field('Who intervenes')).toHaveValue('jdoe');
    expect(document.activeElement).toBe(field('Nodes'));
    expect(submit()).toBeDisabled();

    type('Kind', 'update');
    type('Nodes', 'c[065-068]');
    type(/^Reason/, '  BIOS 2.4 ');
    fireEvent.click(submit());

    expect(plan).toHaveBeenCalledWith(
      {
        kind: 'update',
        hosts: ['c065', 'c066', 'c067', 'c068'],
        reason: 'BIOS 2.4',
        drainAt: Date.UTC(2026, 11, 12, 4),
        startsAt: Date.UTC(2026, 11, 12, 8),
        endsAt: Date.UTC(2026, 11, 12, 12),
        assignee: 'jdoe',
      },
      'jdoe'
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Plan a maintenance' })).not.toBeInTheDocument()
    );
    expect(toast.success).toHaveBeenCalledWith('Planned: 4 nodes (c[065-068])');
    // On Saturday, in the Update's violet, beside rack r02 firmware.
    expect(
      within(day(/^Saturday,? 12 December 2026$/)).getByRole('button', {
        name: /^BIOS 2\.4, 4 nodes, jdoe/,
      })
    ).toBeInTheDocument();
    expect(handed('BIOS 2.4, 4 nodes, jdoe')).toMatchObject({ intent: 'violet' });
  });

  it('refuses a start less than 5 minutes ahead, an end before the start, and more than 7 days', () => {
    const { plan } = renderDialog(NOW + 3 * MINUTE);
    type('Nodes', 'c[065-068]');
    type(/^Reason/, 'BIOS 2.4');
    expect(field('Start time')).toHaveValue('09:03');
    expect(within(dialog()).getByText('Start at least 5 minutes from now.')).toBeInTheDocument();
    expect(submit()).toBeDisabled();

    // A later start moves the end with it: the plan keeps its 4 hours.
    type('Start time', '10:00');
    expect(field('End time')).toHaveValue('14:00');
    expect(within(dialog()).queryByText(/minutes from now/)).not.toBeInTheDocument();
    expect(submit()).toBeEnabled();

    type('End time', '09:30');
    expect(within(dialog()).getByText('End after the start.')).toBeInTheDocument();
    expect(submit()).toBeDisabled();

    // Friday 18, 10:01: 7 days and a minute.
    type('End time', '10:01');
    pickDay('End', /December 18th, 2026/);
    expect(field('End')).toHaveTextContent('18 Dec 2026');
    // The End date says it, where it can be fixed; the time fields describe it too.
    expect(field('End').parentElement).toHaveTextContent('A plan lasts 7 days at most.');
    expect(within(dialog()).getAllByText('A plan lasts 7 days at most.')).toHaveLength(2);
    expect(said('End time')).toBe('A plan lasts 7 days at most.');
    expect(field('End time')).toHaveAttribute('aria-invalid', 'true');
    expect(submit()).toBeDisabled();

    // 7 days exactly is fine.
    type('End time', '10:00');
    expect(within(dialog()).queryByText(/7 days at most/)).not.toBeInTheDocument();
    expect(submit()).toBeEnabled();

    // A time field emptied.
    type('End time', '');
    expect(within(dialog()).getByText('Enter a start time and an end time.')).toBeInTheDocument();
    expect(submit()).toBeDisabled();
    expect(plan).not.toHaveBeenCalled();
  });

  it('moves the end with a start that was emptied first, and keeps the length', () => {
    renderDialog(NOW + 60 * MINUTE);
    expect(field('Start time')).toHaveValue('10:00');
    expect(field('End time')).toHaveValue('14:00');
    type('Start time', '');
    expect(submit()).toBeDisabled();
    type('Start time', '16:00');
    expect(field('End time')).toHaveValue('20:00');
  });

  it('sends the end time it shows on the day Paris skips 02:00 to 03:00', async () => {
    // Times in UTC, the browser in Paris: 02:30 does not exist there on 28 March 2027.
    const { plan, onClose } = renderDialog(Date.UTC(2027, 2, 27, 22, 30));
    expect(field('End')).toHaveTextContent('28 Mar 2027');
    type('End time', '02:30');
    type('Nodes', 'c[065-068]');
    type(/^Reason/, 'BIOS 2.4');
    expect(field('End time')).toHaveValue('02:30');
    fireEvent.click(submit());
    expect(plan).toHaveBeenCalledWith(
      expect.objectContaining({
        startsAt: Date.UTC(2027, 2, 27, 22, 30),
        endsAt: Date.UTC(2027, 2, 28, 2, 30),
      }),
      'jdoe'
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('refuses an overlap, naming the node and the plan in the Times zone', () => {
    // A plan of alice's on c003 that drains 4 h before its start: Saturday 04:00 to 12:00 UTC.
    const world = createWorld(NOW);
    createPlan(
      world,
      {
        kind: 'maintenance',
        hosts: ['c003'],
        reason: 'PSU swap',
        drainAt: Date.UTC(2026, 11, 12, 4),
        startsAt: Date.UTC(2026, 11, 12, 8),
        endsAt: Date.UTC(2026, 11, 12, 12),
        assignee: 'alice',
      },
      'alice'
    );
    const { plan, unmount } = renderDialog(null, { world });
    type(/^Reason/, 'BIOS 2.4');
    type('Nodes', 'c[030-033]');
    expect(said('Nodes')).toBe(
      '4 nodes, 4 Slurm nodes, 2 running jobs (hroux, jgarnier) ' +
        'c033 is in "rack r02 firmware" on Sat 08:00 to 12:00 UTC.'
    );
    expect(submit()).toBeDisabled();
    // The window a plan holds runs from its drain.
    type('Nodes', 'c003');
    expect(said('Nodes')).toBe(
      '1 node, 1 Slurm node, no running job c003 is in "PSU swap" on Sat 04:00 to 12:00 UTC.'
    );
    expect(submit()).toBeDisabled();

    // Saturday 13:00, drained at the start: after PSU swap, free.
    type('Drain from', '0');
    type('Start time', '13:00');
    expect(said('Nodes')).toBe('1 node, 1 Slurm node, no running job');
    expect(submit()).toBeEnabled();
    // Its own window runs from its drain too: 4 h before is 09:00, inside PSU swap.
    type('Drain from', '4');
    expect(said('Nodes')).toBe(
      '1 node, 1 Slurm node, no running job c003 is in "PSU swap" on Sat 04:00 to 12:00 UTC.'
    );
    expect(submit()).toBeDisabled();
    expect(plan).not.toHaveBeenCalled();
    unmount();

    // The browser's own zone, Paris: an hour ahead, and no zone said.
    renderDialog(null, { world, times: 'local' });
    type('Nodes', 'c[030-033]');
    expect(said('Nodes')).toBe(
      '4 nodes, 4 Slurm nodes, 2 running jobs (hroux, jgarnier) ' +
        'c033 is in "rack r02 firmware" on Sat 09:00 to 13:00.'
    );
  });

  it('names the day and month of a plan that starts a week out or more', () => {
    // Today is Friday 11: a weekday names a day up to Thursday 17. Friday 18 is a week out.
    const world = createWorld(NOW);
    const days = [
      { host: 'c003', reason: 'PSU swap', date: 17 },
      { host: 'c004', reason: 'Fan swap', date: 18 },
      { host: 'c005', reason: 'DIMM swap', date: 24 },
    ];
    for (const { host, reason, date } of days) {
      createPlan(
        world,
        {
          kind: 'maintenance',
          hosts: [host],
          reason,
          drainAt: Date.UTC(2026, 11, date, 8),
          startsAt: Date.UTC(2026, 11, date, 8),
          endsAt: Date.UTC(2026, 11, date, 12),
          assignee: 'alice',
        },
        'alice'
      );
    }
    const said17 = 'c003 is in "PSU swap" on Thu 08:00 to 12:00 UTC.';
    const said18 = 'c004 is in "Fan swap" on Fri 18 Dec 08:00 to 12:00 UTC.';
    const said24 = 'c005 is in "DIMM swap" on Thu 24 Dec 08:00 to 12:00 UTC.';
    for (const [date, host, jobs, message] of [
      [17, 'c003', 'no running job', said17],
      [18, 'c004', '1 running job (fpetit)', said18],
      [24, 'c005', '1 running job (emoreau)', said24],
    ] as const) {
      const { unmount } = renderDialog(Date.UTC(2026, 11, date, 9), { world });
      type('Nodes', host);
      expect(said('Nodes')).toBe(`1 node, 1 Slurm node, ${jobs} ${message}`);
      unmount();
    }
  });

  it('says that the jobs are not known while nothing has given them', () => {
    const { source } = spiedSource();
    const seen = source.getSnapshot();
    const never = { asOf: null, failure: null };
    const snapshot = {
      ...seen,
      reads: { ...seen.reads, jobs: never },
      jobs: { running: [], pending: [] },
    };
    render(createElement(PlanDialog, { at: null, onClose: () => {} }), {
      wrapper: providers({ ...source, getSnapshot: () => snapshot }, 'operator'),
    });
    type('Nodes', 'c[065-068]');
    expect(said('Nodes')).toBe('4 nodes, 4 Slurm nodes, running jobs not known');
  });

  it('leaves it to the store to find the Slurm nodes while Slurm has never answered', () => {
    const { source } = spiedSource();
    const seen = source.getSnapshot();
    const snapshot = {
      ...seen,
      hosts: seen.hosts.map((h) => ({ ...h, slurm: null })),
      reads: { ...seen.reads, slurmSummary: { asOf: null, failure: null } },
    };
    render(createElement(PlanDialog, { at: null, onClose: () => {} }), {
      wrapper: providers({ ...source, getSnapshot: () => snapshot }, 'operator'),
    });
    type('Kind', 'drain');
    type('Nodes', 'c[065-068]');
    type(/^Reason/, 'Network cut');
    expect(said('Nodes')).toMatch(/^4 nodes, Slurm nodes not known, [^.]*$/);
    expect(submit()).toBeEnabled();
  });

  it('says the node count, the Slurm nodes and their running jobs', () => {
    renderDialog(null);
    type('Nodes', 'c[065-068]');
    expect(said('Nodes')).toBe('4 nodes, 4 Slurm nodes, 1 running job (emoreau)');
    type('Nodes', 'g[001-004]');
    expect(said('Nodes')).toBe('4 nodes, 4 Slurm nodes, 3 running jobs (cnguyen, fpetit, hroux)');
    // Past three people, the rest are counted.
    type('Nodes', 'g[001-008]');
    expect(said('Nodes')).toBe(
      '8 nodes, 8 Slurm nodes, 5 running jobs (adupont, cnguyen, dlaurent and 2 more)'
    );
    type('Nodes', 'c001,login1');
    expect(said('Nodes')).toBe('2 nodes, 1 Slurm node, no running job');
    type('Nodes', 'login[1-2]');
    expect(said('Nodes')).toBe('2 nodes, no Slurm node');
    type('Nodes', 'x999');
    expect(said('Nodes')).toBe('Not in the inventory: x999');

    // A Drain only plan drains Slurm nodes, or nothing.
    type(/^Reason/, 'Network cut');
    type('Nodes', 'login[1-2]');
    expect(submit()).toBeEnabled();
    type('Kind', 'drain');
    expect(said('Kind')).toBe('Drain, then resume at the end.');
    expect(said('Nodes')).toBe('2 nodes, no Slurm node None of them is a Slurm node.');
    expect(submit()).toBeDisabled();
  });

  it("a slot click opens it at that time; a viewer's slot does nothing", async () => {
    // Not the zone of Times, UTC: midnight UTC is the day before in New York.
    process.env.TZ = 'America/New_York';
    const { source } = spiedSource();
    const { unmount } = render(<PlannedTab />, {
      wrapper: providers(source, 'operator', '/operations?tab=planned'),
    });
    clickSlot(/^Saturday,? 12 December 2026$/, 14);
    expect(field('Start')).toHaveTextContent('12 Dec 2026');
    expect(field('Start time')).toHaveValue('14:00');
    expect(field('End')).toHaveTextContent('12 Dec 2026');
    expect(field('End time')).toHaveValue('18:00');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Plan a maintenance' })).not.toBeInTheDocument();
    // The focus goes back to the calendar.
    await waitFor(() => expect(document.activeElement).toBe(calendar()));

    // The keyboard has a cursor on the slots.
    fireEvent.keyDown(calendar(), { key: 'ArrowDown' });
    expect(screen.getByText(/Press Enter to choose this time\.$/)).toBeInTheDocument();

    // The all-day row opens that day, at the dialog's own time. Its cells have no name: the
    // cursor reaches Sunday's, up from the first slot of Friday, today, two days on.
    for (const key of ['Home', 'ArrowRight', 'ArrowRight', 'ArrowUp']) {
      fireEvent.keyDown(calendar(), { key });
    }
    expect(
      screen.getByText(/^Sunday,? 13 December 2026, all-day\. Press Enter to choose this day\.$/)
    ).toBeInTheDocument();
    fireEvent.keyDown(calendar(), { key: 'Enter' });
    expect(field('Start')).toHaveTextContent('13 Dec 2026');
    expect(field('Start time')).toHaveValue('08:00');
    expect(field('End time')).toHaveValue('12:00');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    unmount();

    // A viewer's grid offers no slot: no cursor, no all-day row, no dialog.
    render(<PlannedTab />, { wrapper: providers(source, 'viewer', '/operations?tab=planned') });
    fireEvent.keyDown(calendar(), { key: 'ArrowDown' });
    fireEvent.keyDown(calendar(), { key: 'Enter' });
    expect(screen.queryByText(/Press Enter to choose/)).not.toBeInTheDocument();
    expect(
      within(calendar()).queryByRole('group', { name: 'All-day events' })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('a role change closes the dialog and sends nothing', () => {
    const { source, plan } = spiedSource();
    function Harness() {
      const [role, set] = useState<Role>('operator');
      return (
        <DataSourceProvider source={source}>
          <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, set)}>
            <MemoryRouter initialEntries={['/operations?tab=planned']}>
              <PlannedTab />
              <button onClick={() => set('viewer')}>Be a viewer</button>
              <button onClick={() => set('operator')}>Be an operator</button>
            </MemoryRouter>
          </RoleContext>
        </DataSourceProvider>
      );
    }
    render(<Harness />);
    clickSlot(/^Saturday,? 12 December 2026$/, 14);
    type('Nodes', 'c[065-068]');
    type(/^Reason/, 'BIOS 2.4');
    fireEvent.click(screen.getByText('Be a viewer'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Be an operator'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(plan).not.toHaveBeenCalled();
  });

  it('a start 30 minutes ahead with the default 4 h lead drains at once', async () => {
    const { plan, source, onClose } = renderDialog(NOW + 30 * MINUTE);
    expect(field('Drain from')).toHaveValue('4');
    expect(said('Drain from')).toContain('Drains the Slurm nodes at once: that time is past.');
    type('Nodes', 'c[065-068]');
    type(/^Reason/, 'Fan swap');
    expect(submit()).toBeEnabled();
    fireEvent.click(submit());
    expect(plan).toHaveBeenCalledWith(
      expect.objectContaining({
        drainAt: NOW + 30 * MINUTE - 4 * HOUR,
        startsAt: NOW + 30 * MINUTE,
        endsAt: NOW + 30 * MINUTE + 4 * HOUR,
      }),
      'jdoe'
    );
    // The store drains it now.
    const made = source.getSnapshot().board.plans.find((p) => p.reason === 'Fan swap');
    expect(made?.drainAt).toBe(NOW);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("plans as the session's user, who intervenes by default", async () => {
    const { plan, onClose } = renderDialog(null, { user: 'alice' });
    expect(field('Who intervenes')).toHaveValue('alice');
    type('Nodes', 'c[065-068]');
    expect(within(dialog()).getByText(`0/${planReasonMax('alice')}`)).toBeInTheDocument();
    type(/^Reason/, 'BIOS 2.4');
    fireEvent.click(submit());
    expect(plan).toHaveBeenCalledWith(expect.objectContaining({ assignee: 'alice' }), 'alice');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('checks the reason and who intervenes as the store does', () => {
    const max = planReasonMax('jdoe');
    renderDialog(null);
    type('Nodes', 'c[065-068]');
    // The reason's guide: what the drain takes, less what BBUI signs it with.
    expect(within(dialog()).getByText(`0/${max}`)).toBeInTheDocument();
    type(/^Reason/, '-x');
    expect(said(/^Reason/)).toBe('A reason cannot start with "-".');
    type(/^Reason/, 'x'.repeat(max + 1));
    expect(said(/^Reason/)).toBe(`At most ${max} characters: this reason has ${max + 1}.`);
    expect(submit()).toBeDisabled();
    type(/^Reason/, 'x'.repeat(max));
    expect(submit()).toBeEnabled();

    type('Who intervenes', ' ');
    expect(said('Who intervenes')).toBe('A user name is required.');
    expect(submit()).toBeDisabled();
    type('Who intervenes', 'a'.repeat(65));
    expect(said('Who intervenes')).toBe('At most 64 characters: this name has 65.');
    expect(submit()).toBeDisabled();
    // A user name, not a line of text: a viewer sees it.
    type('Who intervenes', 'the night shift');
    expect(said('Who intervenes')).toBe(
      'Who intervenes is a user name: letters, digits, . _ or -.'
    );
    expect(submit()).toBeDisabled();
    type('Who intervenes', '-jdoe');
    expect(said('Who intervenes')).toBe('A user name starts with a letter or a digit.');
    expect(submit()).toBeDisabled();
    type('Who intervenes', 'mlefevre');
    expect(submit()).toBeEnabled();
  });

  it('stays open with its button disabled until the store has the plan, then closes', async () => {
    const { answer, resolve } = heldAnswer<string>();
    const { plan, onClose } = renderDialog(null);
    plan.mockReturnValueOnce(answer);
    type('Nodes', 'c[065-068]');
    type(/^Reason/, 'BIOS 2.4');
    fireEvent.click(submit());
    expect(submit()).toBeDisabled();
    expect(plan).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => resolve('p-99'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('Planned: 4 nodes (c[065-068])');
  });

  it('holds its fields while it sends, and gives them back with their text on a refusal', async () => {
    const { answer, reject } = heldAnswer<string>();
    const { plan } = renderDialog(null);
    plan.mockReturnValueOnce(answer);
    type('Nodes', 'c[065-068]');
    type(/^Reason/, 'BIOS 2.4');
    const typed = [
      ['Nodes', 'c[065-068]'],
      [/^Reason/, 'BIOS 2.4'],
      ['Who intervenes', 'jdoe'],
    ] as const;
    // The selects and date pickers have no read only state; the time pickers are disabled with
    // them.
    const picked = ['Kind', 'Start', 'Start time', 'End', 'End time', 'Drain from'];
    act(() => field(/^Reason/).focus());
    // Enter in the field.
    fireEvent.submit(field(/^Reason/));
    for (const [label, value] of typed) {
      expect(field(label)).toHaveAttribute('readonly');
      // Not disabled: a browser would take the focus from it.
      expect(field(label)).toBeEnabled();
      expect(field(label)).toHaveValue(value);
    }
    expect(field(/^Reason/)).toHaveFocus();
    for (const label of picked) expect(field(label)).toBeDisabled();
    await act(async () => reject(new Error('Unknown host c065.')));
    for (const [label, value] of typed) {
      expect(field(label)).not.toHaveAttribute('readonly');
      expect(field(label)).toHaveValue(value);
    }
    expect(field(/^Reason/)).toHaveFocus();
    for (const label of picked) expect(field(label)).toBeEnabled();
  });

  it('gives the focus to its button when the field that had it was disabled', async () => {
    const { answer, reject } = heldAnswer<string>();
    const { plan } = renderDialog(null);
    plan.mockReturnValueOnce(answer);
    type('Nodes', 'c[065-068]');
    type(/^Reason/, 'BIOS 2.4');
    const kind = field('Kind');
    act(() => kind.focus());
    fireEvent.submit(kind);
    expect(kind).toBeDisabled();
    // As a browser does with a disabled field; jsdom leaves it the focus.
    act(() => kind.blur());
    await act(async () => reject(new Error('Unknown host c065.')));
    expect(submit()).toHaveFocus();
  });

  it('Cancel closes it at once while the store has not answered, and the toast still comes', async () => {
    const { answer, resolve } = heldAnswer<string>();
    const { plan, onClose, unmount } = renderDialog(null);
    plan.mockReturnValueOnce(answer);
    type('Nodes', 'c[065-068]');
    type(/^Reason/, 'BIOS 2.4');
    fireEvent.click(submit());
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    // As its opener does on onClose.
    unmount();
    await act(async () => resolve('p-99'));
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('Planned: 4 nodes (c[065-068])');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a refused write keeps the dialog open and says why', async () => {
    const { answer, reject } = heldAnswer<string>();
    const { plan, onClose } = renderDialog(null);
    plan.mockReturnValueOnce(answer);
    type('Nodes', 'c[065-068]');
    type(/^Reason/, 'BIOS 2.4');
    act(() => submit().focus());
    fireEvent.click(submit());
    // As a browser does with a disabled button; jsdom leaves it the focus.
    act(() => submit().blur());
    // As the store answers 409 when another plan took the node meanwhile.
    await act(async () =>
      reject(new Error('c065 is in "Fan swap" from 2026-12-12 08:00 to 12:00 UTC.'))
    );
    expect(toast.error).toHaveBeenCalledWith('Not saved', {
      description: 'c065 is in "Fan swap" from 2026-12-12 08:00 to 12:00 UTC.',
    });
    expect(toast.success).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(field(/^Reason/)).toHaveValue('BIOS 2.4');
    expect(submit()).toBeEnabled();
    expect(submit()).toHaveFocus();
  });
});
