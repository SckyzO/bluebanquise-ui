import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { CAN_ALL } from '../../data/fixtures/can';
import type { Plan, PlanRunner } from '../../data/model';
import { expand } from '../../data/nodeset';
import type { DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { createWorld } from '../../sim/world';
import { heldAnswer } from '../../test-answer';
import { Operations } from '../Operations';
import { HOUR, MINUTE, NOW, makeBoard, makeHosts, makeSnapshot } from './fixtures/ops';
import { fakeSource, nowWrapper } from './fixtures/source';
import { PlannedTab } from './PlannedTab';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

// jsdom has no scrollIntoView, which the tab list calls.
const realScrollIntoView = Element.prototype.scrollIntoView;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  Element.prototype.scrollIntoView = realScrollIntoView;
  vi.useRealTimers();
  vi.clearAllMocks();
});

const HOSTS = expand('c[033-064]');
// Due at 08:00, an hour ago, until 12:00.
const waiting = (over: Partial<Plan> = {}): Plan => ({
  id: 'p-1',
  kind: 'maintenance',
  hosts: HOSTS,
  reason: 'rack r02 firmware',
  drainAt: NOW - HOUR,
  startsAt: NOW - HOUR,
  endsAt: NOW + 3 * HOUR,
  assignee: 'mlefevre',
  by: 'mlefevre',
  at: NOW - 48 * HOUR,
  state: 'waiting',
  held: [],
  drained: null,
  maintained: [],
  failed: [],
  ...over,
});
const REASON =
  'Not started: due at 2026-12-11 08:00 UTC, BBUI was down from 2026-12-11 07:55 to 2026-12-11 08:40 UTC';

const Where = () => <output aria-label="where">{useLocation().search}</output>;

function planned(
  plan: Plan,
  {
    role = 'operator',
    runner = { running: true, fault: null },
    open = false,
    more = {},
  }: {
    role?: Role;
    runner?: PlanRunner;
    open?: boolean;
    more?: object;
  } = {}
) {
  const at = (p: Plan) =>
    makeSnapshot({ now: NOW, hosts: makeHosts('c[033-064]'), board: makeBoard({ plans: [p] }) });
  const fake = fakeSource(at(plan));
  const entry = { id: 'j-1', kind: 'plan', hosts: HOSTS, action: 'not started', by: 'bbui' };
  const rest = { at: NOW - 20 * MINUTE, part: null, serial: null, ticket: null, plan: plan.id };
  const entries = [{ ...entry, ...rest, text: REASON, removed: null, batches: null }];
  const queryJournal = vi.fn(() => Promise.resolve({ entries, total: 1, authors: ['bbui'] }));
  const store = { startPlan: vi.fn(async () => {}), cancelPlan: vi.fn(async () => {}), ...more };
  const queryPlanRunner = vi.fn(() => Promise.resolve(runner));
  const source = { ...fake.source, queryJournal, queryPlanRunner, store } as unknown as DataSource;
  render(
    <main>
      <h1 tabIndex={-1}>Operations</h1>
      <PlannedTab />
      <Where />
    </main>,
    { wrapper: nowWrapper(source, role, `/operations?tab=planned${open ? '&plan=p-1' : ''}`) }
  );
  return { store, queryJournal, publish: (p: Plan) => act(() => fake.publish(at(p))) };
}

/** The tab with a button for each role, as the page is when the role of its reader changes. */
function changing(open: boolean) {
  const startPlan = vi.fn(async () => {});
  const plans = [waiting()];
  const { source: base } = fakeSource(
    makeSnapshot({ now: NOW, hosts: makeHosts('c[033-064]'), board: makeBoard({ plans }) })
  );
  const queryJournal = () => Promise.resolve({ entries: [], total: 0, authors: [] });
  const source = { ...base, queryJournal, store: { startPlan } } as unknown as DataSource;
  function Harness() {
    const [role, set] = useState<Role>('operator');
    return (
      <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, set)}>
        <PlannedTab />
        <button onClick={() => set('viewer')}>Be a viewer</button>
        <button onClick={() => set('operator')}>Be an operator</button>
      </RoleContext>
    );
  }
  render(<Harness />, {
    wrapper: nowWrapper(source, 'operator', `/operations?tab=planned${open ? '&plan=p-1' : ''}`),
  });
  return { startPlan };
}

const banner = () => screen.getByText('rack r02 firmware did not start').closest('[role]')!;
/** The two sets of a banner's buttons are for two widths: jsdom shows both. */
const press = (within_: HTMLElement, name: string) =>
  fireEvent.click(within(within_).getAllByRole('button', { name })[0]!);
const dialog = (name: string) => screen.getByRole('dialog', { name });
const question = () => screen.getByRole('alertdialog', { name: 'Start "rack r02 firmware" now' });

describe('a plan that did not start', () => {
  it('has a banner above the calendar, and opens its panel', () => {
    planned(waiting());
    expect(banner()).toHaveTextContent(
      'It was due at 08:00 UTC on c[033-064], 32 nodes, for mlefevre. Nothing has changed on the nodes. Start it, or cancel it, before its end at 12:00 UTC.'
    );
    press(banner() as HTMLElement, 'Open the plan');
    expect(screen.getByLabelText('where')).toHaveTextContent('?tab=planned&plan=p-1');
  });

  it.each<[string, Partial<Plan>, string, string]>([
    [
      'drained, its start missed',
      { drainAt: NOW - 2 * HOUR, drained: HOSTS },
      'BBUI drained the nodes, and did not start the maintenance.',
      'c[033-064], 32 nodes: BBUI starts their maintenance at once.',
    ],
    [
      'half drained, its start missed',
      { drained: HOSTS.slice(0, 16) },
      'BBUI drained 16 of them, and did not start the maintenance.',
      'c[033-064], 32 nodes: BBUI starts their maintenance at once.',
    ],
    [
      'a Drain only one',
      { kind: 'drain' },
      'Nothing has changed on the nodes.',
      'c[033-064], 32 nodes: BBUI drains them at once.',
    ],
  ])('%s, says what BBUI did and will do', (_, over, did, will) => {
    planned(waiting(over));
    expect(banner()).toHaveTextContent(did);
    press(banner() as HTMLElement, 'Start now…');
    expect(question()).toHaveTextContent(`${will} The end stays at 12:00 UTC, in 3 h.`);
  });

  it('counts thousands of nodes in its banner and in its question', () => {
    const hosts = expand('c[0001-9999]').filter((_, i) => i % 7 !== 0);
    planned(waiting({ hosts }));
    expect(banner()).toHaveTextContent(/due at 08:00 UTC on 8\s570 nodes, for mlefevre\./);
    press(banner() as HTMLElement, 'Start now…');
    expect(question()).toHaveTextContent(/now8\s570 nodes: BBUI drains them at once/);
  });

  it('starts once asked, one time for two clicks, and gives the focus to the page', async () => {
    const { store, publish } = planned(waiting());
    const ask = () => {
      press(banner() as HTMLElement, 'Start now…');
      fireEvent.click(within(question()).getByRole('button', { name: 'Start now' }));
    };
    const held = heldAnswer<void>();
    store.startPlan.mockReturnValue(held.answer);
    ask();
    ask();
    expect(store.startPlan.mock.calls).toEqual([['p-1', 'jdoe']]);
    publish(waiting({ state: 'running' }));
    await act(async () => held.resolve());
    expect(toast.success).toHaveBeenCalledWith('Starting now: c[033-064]');
    expect(screen.queryByText('rack r02 firmware did not start')).toBeNull();
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus());
  });

  it('closes the question when somebody else has cancelled the plan', () => {
    const { store, publish } = planned(waiting());
    press(banner() as HTMLElement, 'Start now…');
    publish(waiting({ state: 'cancelled' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(store.startPlan).not.toHaveBeenCalled();
  });

  it.each([
    ['its banner', false],
    ['its panel', true],
  ])('a role change closes the question asked from %s, for good', (_, open) => {
    const { startPlan } = changing(open);
    press(open ? dialog('rack r02 firmware') : (banner() as HTMLElement), 'Start now…');
    expect(question()).toBeInTheDocument();
    fireEvent.click(screen.getByText('Be a viewer'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    fireEvent.click(screen.getByText('Be an operator'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(startPlan).not.toHaveBeenCalled();
  });

  it.each([
    ['its banner', false],
    ['its panel', true],
  ])('names a few of its thousands of nodes once started from %s', async (_, open) => {
    const hosts = expand('c[0001-9999]').filter((_, i) => i % 7 !== 0);
    planned(waiting({ hosts }), { open });
    press(open ? dialog('rack r02 firmware') : (banner() as HTMLElement), 'Start now…');
    fireEvent.click(within(question()).getByRole('button', { name: 'Start now' }));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Starting now: c[0002-0004] and 8567 more')
    );
  });

  it('a cancel while its drain runs says that the nodes already drained go back', () => {
    planned(waiting({ state: 'scheduled', startsAt: NOW + HOUR }), { open: true });
    press(dialog('rack r02 firmware'), 'Cancel…');
    expect(dialog('Cancel "rack r02 firmware"')).toHaveTextContent(
      'Its steps do not run, and any node it has drained goes back to production.'
    );
  });

  it('calls no Slurm state "none" in its panel while Slurm has never answered', () => {
    const never = { asOf: null, failure: null };
    const snapshot = makeSnapshot({
      now: NOW,
      hosts: makeHosts('c033', { slurm: null }),
      board: makeBoard({ plans: [waiting({ hosts: ['c033'] })] }),
    });
    const { source } = fakeSource({
      ...snapshot,
      reads: { ...snapshot.reads, slurmSummary: never },
    });
    const queryJournal = () => Promise.resolve({ entries: [], total: 0, authors: [] });
    render(<PlannedTab />, {
      wrapper: nowWrapper(
        { ...source, queryJournal } as unknown as DataSource,
        'operator',
        '/operations?tab=planned&plan=p-1'
      ),
    });
    const drawer = dialog('rack r02 firmware');
    expect(within(drawer).queryByText('not a Slurm node')).toBeNull();
  });

  it('says why in its panel, from the journal, and offers Cancel… and Start now…', async () => {
    planned(waiting(), { open: true });
    const drawer = dialog('rack r02 firmware');
    expect(
      await within(drawer).findByText(
        'Due at 2026-12-11 08:00 UTC, BBUI was down from 2026-12-11 07:55 to 2026-12-11 08:40 UTC. Nothing has changed on the nodes. Without a start, BBUI cancels it at its end.'
      )
    ).toBeInTheDocument();
    expect(within(drawer).getByText('Not started', { selector: 'dd *, dd' })).toBeInTheDocument();
    press(drawer, 'Cancel…');
    expect(dialog('Cancel "rack r02 firmware"')).toHaveTextContent('Its steps do not run.');
  });

  it('a cancel gives back the nodes that it drained', () => {
    planned(waiting({ drained: HOSTS }), { open: true });
    press(dialog('rack r02 firmware'), 'Cancel…');
    expect(dialog('Cancel "rack r02 firmware"')).toHaveTextContent(
      'Its steps do not run, and the nodes it drained go back to production.'
    );
  });

  it('Start now then Cancel in the panel both leave, one after the other', async () => {
    const { store } = planned(waiting(), { open: true });
    const held = heldAnswer<void>();
    store.startPlan.mockReturnValue(held.answer);
    const drawer = dialog('rack r02 firmware');
    press(drawer, 'Start now…');
    fireEvent.click(within(question()).getByRole('button', { name: 'Start now' }));
    press(drawer, 'Cancel…');
    const ask = dialog('Cancel "rack r02 firmware"');
    fireEvent.change(within(ask).getByLabelText(/^Reason/), { target: { value: 'Postponed' } });
    press(ask, 'Cancel the plan');
    expect(store.startPlan).toHaveBeenCalledTimes(1);
    expect(store.cancelPlan).not.toHaveBeenCalled();
    await act(async () => held.resolve());
    await waitFor(() =>
      expect(store.cancelPlan.mock.calls).toEqual([['p-1', 'Postponed', 'jdoe']])
    );
  });

  it('started from its panel, leaves the focus in the panel', async () => {
    const { publish } = planned(waiting(), { open: true });
    const drawer = dialog('rack r02 firmware');
    press(drawer, 'Start now…');
    fireEvent.click(within(question()).getByRole('button', { name: 'Start now' }));
    publish(waiting({ state: 'running' }));
    await waitFor(() => expect(drawer).toContainElement(document.activeElement as HTMLElement));
    expect(within(drawer).queryByRole('button', { name: 'Start now…' })).toBeNull();
    expect(within(drawer).getByRole('button', { name: 'End now…' })).toBeEnabled();
  });

  it('gives a viewer neither its reason nor a button to press', () => {
    const { queryJournal } = planned(waiting({ reason: null }), { role: 'viewer', open: true });
    const title = screen.getByText('Maintenance on c[033-064] did not start');
    // The title names the nodes: the text counts them.
    expect(title.closest('[role]')).toHaveTextContent(
      'It was due at 08:00 UTC on 32 nodes, for mlefevre. Nothing has changed on the nodes. BBUI cancels it at its end, 12:00 UTC, unless an operator starts it.'
    );
    const drawer = dialog('Maintenance on c[033-064]');
    expect(drawer).toHaveTextContent('It was due at 08:00 UTC. Nothing has changed on the nodes.');
    for (const name of ['Start now…', 'Cancel…']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(queryJournal).not.toHaveBeenCalled();
  });
});

describe('while BBUI runs no plan', () => {
  const TITLE = 'BBUI does not run the plans at the moment';
  const why = 'The packs refused the login of bbui.';

  it('says why and since when, and that Start now will wait', async () => {
    planned(waiting(), { runner: { running: true, fault: { why, since: NOW - 8 * MINUTE } } });
    const said = (await screen.findByText(TITLE)).closest('[role]');
    expect(said).toHaveTextContent(
      'The packs refused the login of bbui, since 08:52 UTC. A plan due now waits, and one more than 15 minutes late does not start on its own.'
    );
    press(banner() as HTMLElement, 'Start now…');
    await waitFor(() => expect(question()).toHaveTextContent(/this one waits for it, 15 minutes/));
  });

  it('says that no server is at work', async () => {
    planned(waiting(), { runner: { running: false, fault: null } });
    expect((await screen.findByText(TITLE)).closest('[role]')).toHaveTextContent(
      'No BBUI server is at work on them.'
    );
  });

  it('says nothing when BBUI cannot tell', async () => {
    planned(waiting(), { runner: { running: null, fault: null } });
    await act(async () => {});
    expect(screen.queryByText(TITLE)).toBeNull();
  });
});

describe('on Now, with the scenario of the demo', () => {
  function now(can = CAN_ALL) {
    const source = createSimulatorSource(createWorld(NOW));
    source.director.select('missed');
    act(() => source.director.next());
    render(
      <>
        <Operations />
        <Where />
      </>,
      { wrapper: nowWrapper({ ...source, can }, 'operator', '/operations') }
    );
  }

  it('the banner is there until the plan starts, and opens the plan in Planned', async () => {
    now();
    press(banner() as HTMLElement, 'Start now…');
    await act(async () => {
      fireEvent.click(within(question()).getByRole('button', { name: 'Start now' }));
    });
    expect(screen.queryByText('rack r02 firmware did not start')).toBeNull();
  });

  it('Open the plan goes to Planned', () => {
    now();
    press(banner() as HTMLElement, 'Open the plan');
    expect(screen.getByLabelText('where').textContent).toMatch(/^\?tab=planned&plan=p-\d+$/);
  });

  it('a source with no plan shows none', () => {
    now({ ...CAN_ALL, plans: false });
    expect(screen.queryByText('rack r02 firmware did not start')).toBeNull();
  });
});
