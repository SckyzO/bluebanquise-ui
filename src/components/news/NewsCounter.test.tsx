import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Blockage } from '../../app/blockage';
import { LoginBlockedContext, LoginRefusedContext, type Role } from '../../app/role';
import { CAN_ALL, CAN_NOTHING } from '../../data/fixtures/can';
import type { ReadFailure, Snapshot } from '../../data/model';
import type { DataSource } from '../../data/source';
import { makeReturn } from '../../pages/operations/fixtures/back';
import {
  HOUR,
  MINUTE,
  NOW,
  makeAlert,
  makeBoard,
  makeHosts,
  makeSnapshot,
  type BoardParts,
} from '../../pages/operations/fixtures/ops';
import { BOARD_UNREAD, fakeSource, nowWrapper } from '../../pages/operations/fixtures/source';
import { useOperations } from '../../pages/operations/useOperations';
import { Unconfirmed } from '../../store/errors';
import { heldAnswer } from '../../test-answer';
import { newsCounter, newsWindow, queryCounter, queryNews } from './fixtures';
import { NewsCounter } from './NewsCounter';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

const VISIT = NOW - 16 * HOUR;
const AFTER = encodeURIComponent(new Date(VISIT + 1).toISOString());

/** `issues` alerts since the visit, a minute apart, each on a host of its own: c001 has the newest. */
function newsOf(issues: number, board: BoardParts = {}, over: Partial<Snapshot> = {}): Snapshot {
  const names = Array.from({ length: issues }, (_, i) => `c${String(i + 1).padStart(3, '0')}`);
  return makeSnapshot({
    hosts: [...makeHosts('n[001-040]'), ...names.flatMap((name) => makeHosts(name))],
    alerts: names.map((host, i) =>
      makeAlert({ name: `Alert${i + 1}`, host, since: NOW - (i + 1) * MINUTE })
    ),
    board: makeBoard({ me: { user: 'jdoe', lastVisit: VISIT }, ...board }),
    ...over,
  });
}
/** What others did since the visit: 2 returns, 3 notes, 1 maintenance. */
const OTHERS: BoardParts = {
  back: [
    makeReturn({ id: 'j-1', hosts: ['n001'], at: NOW - HOUR }),
    makeReturn({ id: 'j-2', hosts: ['n002'], at: NOW - 2 * HOUR }),
  ],
  sinceLastVisit: { notes: 3, maintenances: 1 },
};

function Page() {
  return (
    <main>
      <h1>Cluster overview</h1>
      <NewsCounter now={useOperations('today', 'cause')} />
    </main>
  );
}

type Login = { refused?: boolean; blocked?: Blockage | null };
function renderNews(
  first: Snapshot,
  {
    role = 'operator',
    can = CAN_ALL,
    refused = false,
    blocked = null,
  }: { role?: Role; can?: DataSource['can'] } & Login = {}
) {
  const { source, publish } = fakeSource(first);
  const markRead = vi.fn<DataSource['store']['markRead']>(() => Promise.resolve(NOW));
  const store = { ...source.store, markRead };
  render(
    <LoginRefusedContext value={refused}>
      <LoginBlockedContext value={blocked}>
        <Page />
      </LoginBlockedContext>
    </LoginRefusedContext>,
    { wrapper: nowWrapper({ ...source, can, store } as DataSource, role) }
  );
  return { publish: (next: Snapshot) => act(() => publish(next)), markRead };
}
const links = () =>
  within(newsWindow())
    .getAllByRole('link')
    .map((a) => [a.textContent, a.getAttribute('href')]);
const issues = () =>
  within(within(newsWindow()).getByRole('list', { name: 'New issues' }))
    .getAllByRole('listitem')
    .map((li) => li.textContent);
const markButton = () => within(newsWindow()).getByRole('button', { name: 'Mark as seen' });
const mark = () => {
  const button = markButton();
  return act(async () => void fireEvent.click(button));
};

const down = (over: Partial<ReadFailure> = {}): ReadFailure => ({
  kind: 'down',
  message: 'It does not answer.',
  since: NOW - MINUTE,
  count: 2,
  refusedLogin: false,
  ...over,
});
const withReads = (snapshot: Snapshot, reads: Partial<Snapshot['reads']>): Snapshot => ({
  ...snapshot,
  reads: { ...snapshot.reads, ...reads },
});
const withOldSlurm = (snapshot: Snapshot): Snapshot => ({
  ...snapshot,
  sources: {
    ...snapshot.sources,
    slurm: { ...snapshot.sources.slurm, asOf: NOW - HOUR },
  },
});

describe('NewsCounter', () => {
  it('shows nothing when nothing is new', () => {
    renderNews(newsOf(0));
    expect(queryCounter()).toBeNull();
    expect(screen.getByRole('main')).toHaveTextContent(/^Cluster overview$/);
  });

  it('counts one, and lists it with its node, its title and its age', () => {
    renderNews(newsOf(1));
    expect(newsCounter()).toHaveTextContent('1 new');
    expect(newsWindow()).toHaveAccessibleName('New since 10 Dec 17:00 UTC');
    expect(issues()).toEqual(['c001Alert11 min']);
    expect(links()).toEqual([
      ['c001', '/operations?issue=c001'],
      ['All of it in Operations →', '/operations?since=visit'],
    ]);
  });

  it('counts all that is new, with the six newest issues, and a link for each other count', () => {
    renderNews(newsOf(10, OTHERS));
    expect(newsCounter()).toHaveTextContent('16 new');
    expect(issues()).toEqual([1, 2, 3, 4, 5, 6].map((n) => `c00${n}Alert${n}${n} min`));
    expect(links().slice(6)).toEqual([
      ['4 more issues', '/operations?since=visit'],
      ['2 back in production', '/operations?since=visit&stage=back'],
      ['3 notes', `/operations?tab=journal&kind=notes&since=${AFTER}`],
      ['1 maintenance started', `/operations?tab=journal&kind=maintenances&since=${AFTER}`],
      ['All of it in Operations →', '/operations?since=visit'],
    ]);
  });

  it('counts 150 in one pill, and says "1 more issue" of one', () => {
    const { publish } = renderNews(newsOf(150));
    expect(newsCounter()).toHaveTextContent('150 new');
    expect(issues()).toHaveLength(6);
    expect(newsWindow()).toHaveTextContent('144 more issues');
    publish(newsOf(7));
    expect(newsWindow()).toHaveTextContent('1 more issue');
    expect(newsWindow()).not.toHaveTextContent('1 more issues');
  });

  it('has no list of issues when none is new', () => {
    renderNews(newsOf(0, { sinceLastVisit: { notes: 1, maintenances: 0 } }));
    expect(newsCounter()).toHaveTextContent('1 new');
    expect(within(newsWindow()).queryByRole('list')).toBeNull();
    expect(links().map(([text]) => text)).toEqual(['1 note', 'All of it in Operations →']);
  });

  it('says how many nodes an issue has when their names are long', () => {
    const hosts = ['c001', 'c003', 'c005', 'c009'];
    const alerts = hosts.map((host) =>
      makeAlert({ name: 'NodeHighLoad', host, since: NOW - HOUR })
    );
    renderNews({ ...newsOf(0), hosts: hosts.flatMap((h) => makeHosts(h)), alerts });
    const link = within(newsWindow()).getByRole('link', { name: '4 nodes' });
    expect(link).toHaveAttribute('title', 'c[001,003,005,009]');
  });

  it('with no visit yet, has the last 24 hours', () => {
    renderNews(newsOf(1, { ...OTHERS, me: { user: 'jdoe', lastVisit: null } }));
    expect(newsWindow()).toHaveAccessibleName('New in the last 24 hours');
    expect(links()).toContainEqual(['3 notes', '/operations?tab=journal&kind=notes&period=24h']);
  });

  it('gives a viewer the counts, and no way to the Journal', () => {
    const { markRead } = renderNews(newsOf(1, OTHERS), { role: 'viewer' });
    expect(newsCounter()).toHaveTextContent('7 new');
    expect(newsWindow()).toHaveTextContent('3 notes');
    expect(newsWindow()).toHaveTextContent('1 maintenance started');
    expect(links().map(([text]) => text)).toEqual([
      'c001',
      '2 back in production',
      'All of it in Operations →',
    ]);
    fireEvent.click(markButton());
    expect(markRead).toHaveBeenCalledExactlyOnceWith('jdoe');
  });

  it('counts no return and no maintenance on a site that sends no action', () => {
    renderNews(newsOf(1, OTHERS), { can: CAN_NOTHING });
    expect(newsCounter()).toHaveTextContent('4 new');
    expect(newsWindow()).not.toHaveTextContent(/production|maintenance/);
  });

  it('closes when a link of its window is followed', () => {
    renderNews(newsOf(1));
    fireEvent.click(within(newsWindow()).getByRole('link', { name: /^All of it/ }));
    expect(newsCounter()).toHaveAttribute('aria-expanded', 'false');
  });

  describe('when a source is missing', () => {
    it('says that the news is not known, and why', () => {
      renderNews(withOldSlurm(newsOf(0)));
      expect(newsCounter()).toHaveTextContent('News not known');
      expect(newsWindow()).toHaveTextContent(
        'What is new is not known: Slurm has no fresh data since 08:00 UTC.'
      );
      expect(within(newsWindow()).queryByRole('button')).toBeNull();
    });

    it('is its triangle alone on a phone, with its name for a screen reader', () => {
      renderNews(withOldSlurm(newsOf(0)));
      expect(within(newsCounter()).getByText('News not known')).toHaveClass('max-sm:sr-only');
      expect(newsCounter()).toHaveAccessibleName('News not known');
    });

    it('still counts what came', () => {
      renderNews(withOldSlurm(newsOf(2)));
      expect(newsCounter()).toHaveTextContent('2 new');
    });

    it('says so as soon as the banner does, while its data is not old yet', () => {
      const failure = down({ since: NOW - 12 * MINUTE });
      const supervisionSummary = { asOf: NOW - 12 * MINUTE, failure };
      renderNews(withReads(newsOf(0), { supervisionSummary }));
      expect(newsCounter()).toHaveTextContent('News not known');
      expect(newsWindow()).toHaveTextContent(
        'What is new is not known: Supervision has not answered for 12 min.'
      );
    });

    it.each([
      [false, 'BBUI has not answered for 12 min.'],
      [true, 'BBUI has given only errors for 12 min.'],
    ])('names BBUI when it is what fails, with errors only: %s', (onlyErrors, why) => {
      const since = NOW - 12 * MINUTE;
      const alerts = { asOf: since, failure: down({ since, toolSince: null }) };
      const bbui = { since, failedAt: NOW, onlyErrors };
      renderNews({ ...withReads(newsOf(0), { alerts }), bbui });
      expect(newsWindow()).toHaveTextContent(`What is new is not known: ${why}`);
      expect(newsWindow()).not.toHaveTextContent('Alertmanager');
    });

    it('does not blame the host list that BBUI, back again, has not asked yet', () => {
      const since = NOW - 12 * MINUTE;
      const lost = (more: Partial<ReadFailure>) => ({
        inventory: { asOf: since, failure: down({ since, toolSince: null, ...more }) },
      });
      const { publish } = renderNews(withReads(newsOf(0), lost({ unsure: true })));
      expect(queryCounter()).toBeNull();
      publish(withReads(newsOf(0), lost({})));
      expect(newsCounter()).toHaveTextContent('News not known');
    });

    it('waits for one that has not answered yet, until its reads fail', () => {
      const none = newsOf(0);
      const { publish } = renderNews(withReads(none, { alerts: BOARD_UNREAD }));
      expect(queryCounter()).toBeNull();
      publish(withReads(none, { alerts: { asOf: null, failure: down({ count: 1 }) } }));
      expect(queryCounter()).toBeNull();
      publish(withReads(none, { alerts: { asOf: null, failure: down() } }));
      expect(newsWindow()).toHaveTextContent(
        'What is new is not known: Alertmanager has not answered for 1 min.'
      );
      publish(withReads(none, { alerts: { asOf: null, failure: down({ kind: 'unreadable' }) } }));
      expect(newsWindow()).toHaveTextContent(
        'What is new is not known: Alertmanager has given no answer BBUI can read for 1 min.'
      );
      const failure = down({ kind: 'refused', count: 1 });
      publish(withReads(none, { alerts: { asOf: null, failure } }));
      expect(newsWindow()).toHaveTextContent(
        'What is new is not known: Your account cannot read Alertmanager.'
      );
    });
  });

  // No service is at fault then, and the banner of the login says why nothing comes.
  it.each<[string, Login]>([
    ['refused', { refused: true }],
    ['blocked', { blocked: { reason: 'Too many failed logins', until: 0 } }],
  ])('blames no source while the login is %s, and keeps its counts', (_, login) => {
    const alerts = { asOf: NOW - MINUTE, failure: down({ kind: 'unreadable' }) };
    const { publish } = renderNews(withReads(newsOf(0), { alerts }), login);
    expect(queryCounter()).toBeNull();
    publish(withReads(newsOf(2), { alerts }));
    expect(newsCounter()).toHaveTextContent('2 new');
  });

  // After a sleep, the page shows the alerts it had before the new answers.
  it('says nothing of alerts that are old for want of a question', () => {
    const none = newsOf(0);
    const old = { asOf: NOW - 2 * HOUR, failure: null };
    const { publish } = renderNews(withReads(none, { alerts: old }));
    expect(queryCounter()).toBeNull();
    publish(withReads(none, { alerts: { ...old, failure: down({ count: 1 }) } }));
    expect(newsWindow()).toHaveTextContent('Alertmanager has no fresh data since 07:00 UTC.');
  });

  describe('with a store', () => {
    it('that has not answered, shows nothing, then its news', () => {
      const { publish } = renderNews(withReads(newsOf(3), { board: BOARD_UNREAD }));
      expect(queryCounter()).toBeNull();
      publish(withReads(newsOf(3), { board: { asOf: null, failure: down() } }));
      expect(queryCounter()).toBeNull();
      publish(newsOf(3));
      expect(newsCounter()).toHaveTextContent('3 new');
    });

    it.each([
      ['silent', down(), "BBUI's store has not answered for 1 min."],
      [
        'that answers something else',
        down({ kind: 'unreadable' }),
        "BBUI's store has given no answer BBUI can read for 1 min.",
      ],
    ])('%s, does not say that nothing is new', (_, failure, why) => {
      const board = { asOf: NOW - HOUR, failure };
      const { publish } = renderNews(withReads(newsOf(0), { board }));
      expect(newsWindow()).toHaveTextContent(`What is new is not known: ${why}`);
      // Its last counts are still news.
      publish(withReads(newsOf(0, OTHERS), { board }));
      expect(newsCounter()).toHaveTextContent('6 new');
    });

    it('that missed one read, says nothing of it', () => {
      const board = { asOf: NOW - MINUTE, failure: down({ count: 1 }) };
      renderNews(withReads(newsOf(0), { board }));
      expect(queryCounter()).toBeNull();
    });
  });

  describe('"Mark as seen"', () => {
    it('closes the window, and gives the focus to the title once the counter goes', async () => {
      const { publish, markRead } = renderNews(newsOf(2));
      markButton().focus();
      await mark();
      expect(markRead).toHaveBeenCalledExactlyOnceWith('jdoe');
      expect(newsCounter()).toHaveAttribute('aria-expanded', 'false');
      publish(newsOf(2, { me: { user: 'jdoe', lastVisit: NOW } }));
      expect(queryCounter()).toBeNull();
      expect(queryNews()).toBeNull();
      expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    });

    it('leaves the focus alone when the news goes by itself', () => {
      const { publish } = renderNews(newsOf(2));
      publish(newsOf(0));
      expect(queryCounter()).toBeNull();
      expect(document.body).toHaveFocus();
    });

    it('takes the focus to the title when the news goes by itself under it', () => {
      const { publish } = renderNews(newsOf(2));
      newsCounter().focus();
      publish(newsOf(0));
      expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    });

    it('forgets a mark that failed once the focus is elsewhere', async () => {
      const { publish, markRead } = renderNews(newsOf(2));
      markRead.mockRejectedValueOnce(new Error('The store does not answer'));
      markButton().focus();
      await mark();
      fireEvent.click(newsCounter());
      act(() => (document.activeElement as HTMLElement).blur());
      publish(newsOf(0));
      expect(document.body).toHaveFocus();
    });

    it('sends one mark at a time', async () => {
      const { markRead } = renderNews(newsOf(2));
      const { answer, resolve } = heldAnswer<number>();
      markRead.mockReturnValueOnce(answer);
      await mark();
      await mark();
      expect(markRead).toHaveBeenCalledTimes(1);
      await act(async () => resolve(NOW));
      await mark();
      expect(markRead).toHaveBeenCalledTimes(2);
    });

    it('says why it failed, stays open, and marks again on the next click', async () => {
      const { markRead } = renderNews(newsOf(2));
      markRead.mockRejectedValueOnce(new Error('The store does not answer'));
      await mark();
      expect(toast.error).toHaveBeenCalledExactlyOnceWith('Not marked as seen', {
        description: 'The store does not answer',
      });
      expect(newsCounter()).toHaveAttribute('aria-expanded', 'true');
      await mark();
      expect(markRead).toHaveBeenCalledTimes(2);
      expect(toast.error).toHaveBeenCalledTimes(1);
    });

    it('does not say "Not marked as seen" of a mark that got no clear answer', async () => {
      const { markRead } = renderNews(newsOf(2));
      const lost = new Unconfirmed(new Error('Failed to fetch'));
      markRead.mockRejectedValueOnce(lost);
      await mark();
      expect(toast.warning).toHaveBeenCalledExactlyOnceWith('Not confirmed', {
        description: lost.message,
      });
      expect(toast.error).not.toHaveBeenCalled();
    });
  });
});
