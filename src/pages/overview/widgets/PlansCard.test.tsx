import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '../../../app/role';
import { ConfigContext, DEFAULT_CONFIG } from '../../../config';
import type { Plan, PlanRunner, ReadFailure, ReadState } from '../../../data/model';
import { HOUR, NOW, makeBoard, makeHosts, makeSnapshot } from '../../operations/fixtures/ops';
import { makePlan } from '../../operations/fixtures/plans';
import { BOARD_UNREAD, fakeSource, nowWrapper } from '../../operations/fixtures/source';
import { OverviewChoicesProvider } from '../overviewChoices';
import { PlansCard } from './PlansCard';

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => void vi.useRealTimers());

// NOW is Friday 11 December 2026, 09:00 UTC.
const DAY = 24 * HOUR;
const MIDNIGHT = NOW - 9 * HOUR;
const SATURDAY = MIDNIGHT + DAY + 8 * HOUR;
const names = (set: string) => makeHosts(set).map((h) => h.name);

const DOWN: ReadFailure = {
  kind: 'down',
  message: 'It does not answer.',
  since: NOW - HOUR,
  count: 2,
  refusedLogin: false,
};

type Form = 'timeline' | 'list';
interface Site {
  role?: Role;
  board?: ReadState;
  user?: string;
  runner?: PlanRunner;
}
function open(plans: Plan[], form: Form = 'timeline', site: Site = {}) {
  const { role = 'operator', board, user, runner } = site;
  const snapshot = makeSnapshot({ board: makeBoard({ plans }) });
  const reads = board === undefined ? snapshot.reads : { ...snapshot.reads, board };
  const overview = { ...DEFAULT_CONFIG.overview, forms: { queue: 'partitions', plans: form } };
  const config = { ...DEFAULT_CONFIG, overview } as typeof DEFAULT_CONFIG;
  const { source } = fakeSource({ ...snapshot, reads });
  if (runner !== undefined) source.queryPlanRunner = () => Promise.resolve(runner);
  return render(
    <ConfigContext value={{ config, warning: null }}>
      <OverviewChoicesProvider>
        <PlansCard />
      </OverviewChoicesProvider>
    </ConfigContext>,
    { wrapper: nowWrapper(source, role, '/', user) }
  );
}
const card = () => screen.getByRole('region', { name: 'Maintenances' });
const rows = () =>
  within(screen.getByRole('list', { name: 'Maintenances' })).getAllByRole('listitem');
const texts = () => rows().map((row) => row.textContent);
const link = (name: string | RegExp) => within(card()).getByRole('link', { name });
const PLANNED = '/operations?tab=planned';
const many = (n: number) =>
  Array.from({ length: n }, (_, i) => makePlan(`p-${i + 1}`, SATURDAY + i * HOUR));

describe.each<Form>(['timeline', 'list'])('the planned maintenances, as a %s', (form) => {
  const max = form === 'timeline' ? 5 : 4;

  it('say how many there are, and how many nodes they take, each node once', () => {
    open(
      [
        makePlan('p-1', SATURDAY, { hosts: names('c[1-4]') }),
        makePlan('p-2', SATURDAY + DAY, { hosts: names('c[3-6]') }),
      ],
      form
    );
    expect(card()).toHaveTextContent('2 in the next 7 days, 6 nodes');
    expect(link('Planned')).toHaveAttribute('href', PLANNED);
  });

  it('open the panel of a plan', () => {
    open([makePlan('p-7', SATURDAY)], form);
    expect(link(/^Fan swap/)).toHaveAttribute('href', `${PLANNED}&plan=p-7`);
  });

  it('are cut, and a link says how many more', () => {
    const { unmount } = open(many(max), form);
    expect(rows()).toHaveLength(max);
    expect(screen.queryByText(/more$/)).toBeNull();
    unmount();
    open(many(15), form);
    expect(rows()).toHaveLength(max);
    expect(link(`${15 - max} more`)).toHaveAttribute('href', PLANNED);
  });

  it('keep the order in which two at the same hour were made', () => {
    const at = (id: string) => makePlan(id, SATURDAY, { reason: id });
    open([at('p-10'), at('p-9')], form);
    expect(
      within(card())
        .getAllByText(/^p-/)
        .map((el) => el.textContent?.slice(0, 4))
    ).toEqual([expect.stringContaining('p-9'), 'p-10']);
  });

  it('say that one was not started', () => {
    open([makePlan('p-1', NOW - 9 * DAY, { state: 'waiting' })], form);
    expect(rows()[0]).toHaveTextContent(/Not started/);
  });

  it('tell a viewer the kind and the nodes, and no reason', () => {
    open([makePlan('p-1', SATURDAY, { reason: null, hosts: names('c[1-4]') })], form, {
      role: 'viewer',
    });
    expect(link(/^Maintenance on c\[1-4\]/)).toBeVisible();
    // The name has the kind: it is not said twice.
    const said = rows()[0]!.textContent! + (link(/^Maint/).getAttribute('aria-label') ?? '');
    expect(said).not.toMatch(/maintenance.*, maintenance/i);
  });

  it('tell the kind of each one to who does not see its color', () => {
    open([makePlan('p-1', SATURDAY, { kind: 'update' })], form);
    const said = link(/^Fan swap/).getAttribute('aria-label') ?? rows()[0]!.textContent;
    expect(said).toMatch(/update/i);
  });

  it('say that nothing is planned, and not before the store has answered', () => {
    const { unmount } = open([], form);
    expect(screen.getByText('Nothing planned in 7 days')).toBeVisible();
    expect(card()).toHaveTextContent('The next 7 days');
    unmount();
    open([], form, { board: BOARD_UNREAD });
    expect(screen.queryByText('Nothing planned in 7 days')).toBeNull();
    expect(screen.getByText('No data yet')).toBeVisible();
  });

  it('never say that nothing is planned while the store is silent', () => {
    const silent = /^BBUI's store has no fresh data since 08:00 UTC/;
    const { unmount } = open([], form, { board: { asOf: NOW - HOUR, failure: DOWN } });
    expect(screen.queryByText('Nothing planned in 7 days')).toBeNull();
    expect(screen.getByText(silent)).toBeVisible();
    unmount();
    // Those it gave stay, and the card says how old they are.
    open([makePlan('p-1', SATURDAY)], form, { board: { asOf: NOW - HOUR, failure: DOWN } });
    expect(rows()).toHaveLength(1);
    expect(screen.getByText(silent)).toBeVisible();
  });

  it('say nothing of one failed read, which may be an accident', () => {
    open([], form, { board: { asOf: NOW - HOUR, failure: { ...DOWN, count: 1 } } });
    expect(screen.getByText('Nothing planned in 7 days')).toBeVisible();
    expect(screen.queryByText(/no fresh data/)).toBeNull();
  });

  it.each<[string, Partial<ReadFailure>]>([
    ['answers what makes no sense', { kind: 'unreadable' }],
    ['has not been asked again since BBUI failed', { unsure: true }],
  ])('do not say it either when the store %s', (_, over) => {
    open([], form, { board: { asOf: NOW - HOUR, failure: { ...DOWN, ...over } } });
    expect(screen.queryByText('Nothing planned in 7 days')).toBeNull();
    expect(screen.getByText(/^BBUI's store has no fresh data since/)).toBeVisible();
  });

  it.each<[string, PlanRunner]>([
    ['No BBUI server is at work on them.', { running: false, fault: null }],
    [
      'Supervision refuses bbui.',
      { running: true, fault: { why: 'Supervision refuses bbui.', since: NOW } },
    ],
  ])('say that BBUI does not run them: %s', async (why, runner) => {
    open([makePlan('p-1', SATURDAY)], form, { runner });
    expect(
      await screen.findByText(`BBUI does not run the plans at the moment: ${why}`)
    ).toBeVisible();
  });

  it('show the one that was not started before those that start earlier', () => {
    const late = makePlan('p-99', SATURDAY + 3 * DAY, { state: 'waiting', reason: 'PDU' });
    open([...many(6), late], form);
    expect(rows()).toHaveLength(max);
    expect(rows().at(-1)).toHaveTextContent(/Not started/);
    expect(link(/PDU/)).toBeVisible();
    expect(link(`${7 - max} more`)).toBeVisible();
  });

  it('do not show those of who was logged in before', () => {
    open([makePlan('p-1', SATURDAY)], form, { role: 'viewer', user: 'alice' });
    expect(card()).not.toHaveTextContent('Fan swap');
    expect(card()).not.toHaveTextContent('1 in the next 7 days');
    expect(screen.getByText('No data yet')).toBeVisible();
  });
});

describe('the list', () => {
  it('has when, for how long, what, how many nodes and who', () => {
    open(
      [
        makePlan('p-1', NOW - 11 * HOUR, { endsAt: NOW + 9 * DAY, state: 'running' }),
        makePlan('p-2', SATURDAY, { kind: 'update', hosts: names('c[1-4]'), assignee: 'alice' }),
      ],
      'list'
    );
    expect(texts()).toEqual([
      '10 Dec 22:00 UTCfor 9 d 11 hFan swapRunning, maintenance, 1 node, jdoe',
      'Sat 08:00 UTCfor 4 hFan swapUpdate, 4 nodes, alice',
    ]);
  });

  it('writes the kind for everybody, not only for a screen reader', () => {
    open(
      [
        makePlan('p-1', NOW - HOUR, { state: 'running' }),
        makePlan('p-2', SATURDAY, { kind: 'update' }),
      ],
      'list'
    );
    const hidden = rows().flatMap((row) => [...row.querySelectorAll('.sr-only')]);
    expect(hidden.map((part) => part.textContent)).toEqual([]);
  });
});

describe('a late one in the list', () => {
  const details = (plan: Plan) => {
    const { unmount } = open([plan], 'list');
    const row = rows()[0]!.textContent;
    unmount();
    return row.slice(row.indexOf('Fan swap') + 'Fan swap'.length);
  };

  it('says since when it should have started', () => {
    expect(details(makePlan('p-1', NOW - HOUR))).toBe(
      'Due since 08:00 UTC, maintenance, 1 node, jdoe'
    );
    expect(details(makePlan('p-1', NOW + HOUR))).toBe('Maintenance, 1 node, jdoe');
  });

  it('says when it should have ended', () => {
    const running = (endsAt: number) =>
      details(makePlan('p-1', NOW - 7 * HOUR, { state: 'running', endsAt }));
    expect(running(NOW - HOUR)).toBe(
      'Running, was due to end 08:00 UTC, maintenance, 1 node, jdoe'
    );
    expect(running(NOW + HOUR)).toBe('Running, maintenance, 1 node, jdoe');
  });

  it('only says that it was not started when it waits for somebody', () => {
    expect(details(makePlan('p-1', NOW - 7 * HOUR, { state: 'waiting' }))).toBe(
      'Not started, maintenance, 1 node, jdoe'
    );
  });
});

describe('the timeline', () => {
  const foot = (plans: Plan[]) => {
    const { unmount } = open(plans);
    const text = within(card()).getByText(
      /^(Next|Running|Not started|Due since .*): .* ?by /
    ).textContent;
    unmount();
    return text;
  };
  const next = makePlan('p-3', SATURDAY, { kind: 'update', assignee: 'alice' });
  const running = makePlan('p-2', NOW - HOUR, { state: 'running' });
  const waiting = makePlan('p-1', NOW - DAY, { state: 'waiting' });

  it('says what comes next, or what runs, and first what was not started', () => {
    expect(foot([next])).toBe('Next: Sat 08:00 UTC, update by alice');
    expect(foot([running, next])).toBe('Running: maintenance by jdoe, until 12:00 UTC');
    expect(foot([running, next, waiting])).toBe(
      'Not started: maintenance by jdoe, due 10 Dec 09:00 UTC'
    );
  });

  it('says when one is late, to start or to end', () => {
    const late = makePlan('p-4', NOW - HOUR);
    expect(foot([late, next])).toBe('Due since 08:00 UTC: maintenance by jdoe');
    const long = makePlan('p-5', NOW - DAY, { state: 'running', endsAt: NOW - 21 * HOUR });
    expect(foot([long, next])).toBe(
      'Running: maintenance by jdoe, was due to end 10 Dec 12:00 UTC'
    );
  });

  it('says one that was not started and that has no room in the week', () => {
    const far = makePlan('p-5', NOW + 9 * DAY, { state: 'waiting', drainAt: NOW - HOUR });
    open([next, far]);
    expect(rows()).toHaveLength(1);
    expect(card()).toHaveTextContent('Not started: maintenance by jdoe, due 08:00 UTC');
    expect(link('1 more')).toBeVisible();
  });

  it('counts a plan of the eighth day, and gives its date when it is alone', () => {
    const eighth = makePlan('p-9', MIDNIGHT + 7 * DAY + 8 * HOUR);
    const { unmount } = open([next, eighth]);
    expect(card()).toHaveTextContent('2 in the next 7 days');
    expect(rows()).toHaveLength(1);
    expect(link('1 more')).toHaveAttribute('href', PLANNED);
    unmount();
    open([eighth]);
    expect(screen.queryByRole('list', { name: 'Maintenances' })).toBeNull();
    expect(card()).toHaveTextContent('Next: 18 Dec 08:00 UTC, maintenance by jdoe');
    expect(screen.queryByText(/more$/)).toBeNull();
  });

  it('says when and for how long to who does not see the bars', () => {
    open([makePlan('p-1', SATURDAY, { hosts: names('c[1-4]') })]);
    expect(link('Fan swap, 4 nodes, Sat 08:00 UTC for 4 h, maintenance')).toBeVisible();
  });
});
