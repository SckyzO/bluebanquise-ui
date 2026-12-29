import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DirectorProvider } from '../../app/directorContext';
import type { Role } from '../../app/role';
import { DEFAULT_CONFIG, DEFAULT_OPERATIONS } from '../../config';
import { startOfDay } from '../../data/day';
import { CAN_ALL, CAN_NOTHING } from '../../data/fixtures/can';
import type { Plan } from '../../data/model';
import { expand } from '../../data/nodeset';
import type { DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import type { Director } from '../../sim/director';
import { createWorld } from '../../sim/world';
import { backRowsOf, hostsInItems } from '../operations/backToday';
import { makeReturn } from '../operations/fixtures/back';
import {
  HOUR,
  MINUTE,
  NOW,
  makeAlert,
  makeBoard,
  makeHost,
  makeSnapshot,
  seededOps,
} from '../operations/fixtures/ops';
import { fakeSource, nowWrapper, storeSource } from '../operations/fixtures/source';
import { maintenanceNode } from '../operations/fixtures/stages';
import { HandoverBand } from '../operations/HandoverBand';
import { handoverOf } from '../operations/handover';
import { itemsOf } from '../operations/issues';
import { upcomingPlans } from '../operations/planned';
import { stagesOf } from '../operations/stages';
import { OperationsTiles } from './OperationsTiles';

const DAY = 24 * HOUR;

// The seeded world at NOW, held there: only Date is faked, so the source finds no tick due.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

const seededSource = (role: Role = 'operator') => {
  const source = createSimulatorSource(createWorld(NOW));
  // The store answers the role the switcher gives it, as the Shell's useIdentify tells it.
  source.director.setIdentity({ user: 'jdoe', role });
  return source;
};

function renderTiles(role: Role = 'operator', source: DataSource = seededSource(role)) {
  return render(<OperationsTiles />, { wrapper: nowWrapper(source, role) });
}

/** The same on the demo, which has a Director. */
function renderDemo(source: DataSource = seededSource()) {
  return render(
    <DirectorProvider director={{} as Director}>
      <OperationsTiles />
    </DirectorProvider>,
    { wrapper: nowWrapper(source) }
  );
}

const LABELS = [
  'Issues, nobody on it',
  'In maintenance',
  'Back in production today',
  'Planned, next 7 days',
] as const;

/** A tile: the one link its label is in. */
const tile = (label: (typeof LABELS)[number]) => screen.getByText(label).closest('a')!;

/** What a tile reads: its value and its sub line, each by its own text. */
function expectTile(label: (typeof LABELS)[number], value: string, sub: string) {
  const card = tile(label);
  expect(within(card).getByText(value, { exact: true })).toBeInTheDocument();
  expect(within(card).getByText(sub, { exact: true })).toBeInTheDocument();
}

/** A board with a running plan on c[033-034] and one scheduled tomorrow, as an operator reads it. */
function withRunningPlan() {
  const plan: Plan = {
    id: 'p-1',
    kind: 'maintenance',
    hosts: ['c033', 'c034'],
    reason: 'rack r02 firmware',
    drainAt: NOW - HOUR,
    startsAt: NOW - HOUR,
    endsAt: NOW + 3 * HOUR,
    assignee: 'mlefevre',
    by: 'mlefevre',
    at: NOW - 2 * DAY,
    state: 'running',
    held: [],
  };
  const later: Plan = { ...plan, id: 'p-2', state: 'scheduled', startsAt: NOW + DAY };
  return makeSnapshot({ board: makeBoard({ plans: [later, plan] }) });
}

describe('OperationsTiles', () => {
  it('the four values equal the stage counters', () => {
    // The stage counters from their own inputs: the seeded world at NOW, Back today from
    // midnight in the Times zone (UTC here), as Now's default view counts.
    const { snapshot, board, details } = seededOps();
    const items = itemsOf(
      snapshot,
      board,
      details,
      DEFAULT_OPERATIONS,
      DEFAULT_CONFIG.alerts.hostDown
    );
    const from = startOfDay(NOW, 'UTC');
    const { counters } = stagesOf({
      items,
      back: backRowsOf(board, snapshot, hostsInItems(items), from),
      board,
      snapshot,
      details,
      config: DEFAULT_OPERATIONS,
      window: { kind: 'today', from },
      canRead: true,
      can: CAN_ALL,
      groupby: 'cause',
    });
    expect([counters.detected.count, counters.maintenance.count, counters.back.count]).toEqual([
      5, 2, 2,
    ]);
    // Planned's badge counts the same plans.
    expect(upcomingPlans(board.plans, NOW)).toHaveLength(3);

    renderDemo();
    // 8 issues, the Now badge's; svc4's NodeClockSkew is the oldest nobody is on.
    expectTile('Issues, nobody on it', '5', 'of 8 issues, oldest 3 h (svc4)');
    // g013 has been in maintenance since 04:00, c[211-212] since 07:00.
    expectTile('In maintenance', '2', '3 nodes, oldest since 04:00 UTC (g013)');
    // c088 out 3 h 12, c122 out 23 h 45: the counter's line.
    expectTile('Back in production today', '2', counters.back.line);
    expect(counters.back.line).toBe('median time out 13 h 28');
    // NOW is a Friday; rack r02's plan starts on Saturday at 08:00 UTC.
    expectTile('Planned, next 7 days', '3', 'next: Sat 08:00 UTC, rack r02 firmware (32 nodes)');
  });

  it('each tile links to Operations, filtered', () => {
    renderTiles();
    expect(LABELS.map((label) => tile(label).getAttribute('href'))).toEqual([
      '/operations?stage=detected',
      '/operations?stage=maintenance',
      '/operations?stage=back',
      '/operations?tab=planned',
    ]);
  });

  it('on a source with no action and no plan, has the two tiles it can count, under the news', () => {
    renderTiles('operator', { ...seededSource(), can: CAN_NOTHING });
    expectTile('Issues, nobody on it', '5', 'of 8 issues, oldest 3 h (svc4)');
    expectTile('In maintenance', '3 nodes', 'oldest since 04:00 UTC (g013)');
    for (const label of ['Back in production today', 'Planned, next 7 days']) {
      expect(screen.queryByText(label)).toBeNull();
    }
    const line = screen.getByRole('region', { name: 'Since your visit' });
    expect(line).toHaveTextContent(/7 new issues, 1 note/);
    expect(line).not.toHaveTextContent(/returned/);
  });

  describe('In maintenance on a live site', () => {
    const by: Record<string, string> = { c220: 'jdoe', c221: 'alice' };
    const nodes = Object.entries(by).map(([name, who]) =>
      maintenanceNode(name, { since: NOW - HOUR, by: who, reason: 'BIOS' })
    );
    const snapshot = makeSnapshot({ hosts: nodes.map((n) => n.host) });
    const read = (name: string) => nodes.find((n) => n.host.name === name)!.detail;
    const cases = {
      'no action': CAN_NOTHING,
      'the actions': { ...CAN_NOTHING, actions: true },
      everything: CAN_ALL,
    };

    it.each(Object.entries(cases))('counts nodes, whatever hosts were read, with %s', (_, can) => {
      // Before Now has read them, nothing tells one maintenance from the other.
      const unread = renderTiles('operator', { ...fakeSource(snapshot).source, can });
      expect(tile('In maintenance')).toHaveTextContent(/^In maintenance2 nodes$/);
      unread.unmount();
      renderTiles('operator', { ...fakeSource(snapshot, read).source, can });
      expect(tile('In maintenance')).toHaveTextContent(
        /^In maintenance2 nodesoldest since 08:00 UTC \(c220\)$/
      );
    });

    it('is a count of maintenances on the demo, whose hosts are all read', () => {
      renderDemo(fakeSource(snapshot, read).source);
      expectTile('In maintenance', '2', '2 nodes, oldest since 08:00 UTC (c220)');
    });
  });

  it('says how many nodes the oldest maintenance has when their names are long', () => {
    const nodes = expand('c[201,203,205,207,209,211,213]').map((name) =>
      maintenanceNode(name, { since: NOW - HOUR, by: 'jdoe', reason: 'BIOS' })
    );
    const snapshot = makeSnapshot({ hosts: nodes.map((n) => n.host) });
    const read = (name: string) => nodes.find((n) => n.host.name === name)!.detail;
    renderDemo(fakeSource(snapshot, read).source);
    expectTile('In maintenance', '1', '7 nodes, oldest since 08:00 UTC (7 nodes)');
  });

  it('says that the store has not answered in place of how many nobody is on, with no line', () => {
    renderTiles('operator', storeSource(seededSource()));
    expectTile('Issues, nobody on it', 'No data yet', "No answer yet from BBUI's store.");
    // Without the board, the issues date from their signals.
    expect(tile('Issues, nobody on it')).toHaveTextContent(/8 issues, oldest /);
    expect(tile('Issues, nobody on it')).not.toHaveTextContent(/of 8/);
    // The packs alone say who is in maintenance.
    expectTile('In maintenance', '3 nodes', 'oldest since 04:00 UTC (g013)');
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('says so of no issue too', () => {
    renderTiles('operator', storeSource(fakeSource(makeSnapshot()).source));
    expectTile('Issues, nobody on it', 'No data yet', "No answer yet from BBUI's store.");
  });

  it('the line names the store once it is silent instead of saying no news', () => {
    const failure = {
      kind: 'down',
      message: 'BBUI does not answer.',
      since: NOW - MINUTE,
      count: 3,
      refusedLogin: false,
    } as const;
    const { source } = fakeSource(makeSnapshot());
    renderTiles('operator', storeSource(source, { asOf: NOW - HOUR, failure }));
    expect(screen.getByRole('region', { name: 'In the last 24 hours' })).toHaveTextContent(
      /^BBUI's store has no fresh data since 08:00 UTC/
    );
  });

  it('the line names a source that is stale instead of saying no news', () => {
    const snapshot = makeSnapshot();
    const slurm = { ...snapshot.sources.slurm, asOf: NOW - HOUR };
    const sources = { ...snapshot.sources, slurm };
    renderTiles('operator', fakeSource({ ...snapshot, sources }).source);
    expect(screen.getByRole('region', { name: 'In the last 24 hours' })).toHaveTextContent(
      /^Slurm has no fresh data since 08:00 UTC/
    );
  });

  it('on a source with the actions but no plans, has the returns and no Planned tile', () => {
    renderTiles('operator', { ...seededSource(), can: { ...CAN_NOTHING, actions: true } });
    expectTile('Back in production today', '2', 'median time out 13 h 28');
    expect(screen.queryByText('Planned, next 7 days')).toBeNull();
  });

  it('on a source with no action and no news, the line does not say "Nothing new"', () => {
    // The board's maintenances come from actions such a source cannot send: not a fallback either.
    const board = makeBoard({
      me: { user: 'jdoe', lastVisit: NOW - 16 * HOUR },
      sinceLastVisit: { notes: 0, maintenances: 2 },
    });
    const { source } = fakeSource(makeSnapshot({ board }));
    renderTiles('operator', { ...source, can: CAN_NOTHING });
    expect(screen.getByRole('region', { name: 'Since your visit' })).toHaveTextContent(
      /^No new issue or note since your visit/
    );
  });

  it("the handover line keeps the band's words", () => {
    const source = seededSource();
    const { snapshot, board, details } = seededOps();
    const handover = handoverOf(
      itemsOf(snapshot, board, details, DEFAULT_OPERATIONS, DEFAULT_CONFIG.alerts.hostDown),
      board,
      snapshot
    );
    // The band, as Operations draws it, and the line, side by side.
    const { container: band } = render(
      <HandoverBand handover={handover} canRead missing={null} />,
      {
        wrapper: nowWrapper(source),
      }
    );
    const { container: tiles } = renderTiles('operator', source);
    const line = within(tiles).getByRole('region', { name: 'Since your visit' });
    const countsOf = (where: HTMLElement) =>
      within(where)
        .getAllByRole('link')
        .filter((a) => a.querySelector('strong') !== null)
        .map((a) => [a.textContent, a.getAttribute('href')]);

    expect(line).toHaveTextContent(
      // The lead and the counts are apart by the row's gap, not a space.
      /^Since your visit, 10 Dec 17:00 UTC:\s?7 new issues, 2 returned to production, 1 note/
    );
    expect(countsOf(line)).toEqual(countsOf(band));
    expect(countsOf(line)).toEqual([
      ['7 new issues', '/operations?since=visit'],
      ['2 returned to production', '/operations?since=visit&stage=back'],
      [
        '1 note',
        `/operations?tab=journal&kind=notes&since=${encodeURIComponent(new Date(NOW - 16 * HOUR + 1).toISOString())}`,
      ],
    ]);
    // Operations →, and none of the band's controls: they are the band's own (spec §10).
    expect(within(line).getByRole('link', { name: 'Operations' })).toHaveAttribute(
      'href',
      '/operations'
    );
    expect(within(line).getByRole('link', { name: 'Operations' })).toHaveTextContent(
      'Operations →'
    );
    expect(within(line).queryByRole('link', { name: 'See what changed' })).toBeNull();
    expect(within(line).queryByRole('button', { name: 'Mark as read' })).toBeNull();
  });

  it("a viewer's Planned tile has no reason", () => {
    const { container } = renderTiles('viewer');
    expectTile('Planned, next 7 days', '3', 'next: Sat 08:00 UTC, 32 nodes');
    expect(container.innerHTML).not.toContain('rack r02');
    // The counts stay, and the notes are plain text: the Journal is locked.
    const line = screen.getByRole('region', { name: 'Since your visit' });
    expect(line).toHaveTextContent('7 new issues, 2 returned to production, 1 note');
    expect(within(line).queryByRole('link', { name: '1 note' })).toBeNull();
  });

  it("a viewer's Planned tile has no reason before the store hears of the role either", () => {
    // The store still answers an operator: the role switcher tells it a layout effect later.
    const { container } = renderTiles('viewer', seededSource('operator'));
    expectTile('Planned, next 7 days', '3', 'next: Sat 08:00 UTC, 32 nodes');
    expect(container.innerHTML).not.toContain('rack r02');
  });

  it('a running plan reads "running:"; with no plan, "nothing planned"', () => {
    const { unmount } = renderTiles('operator', fakeSource(withRunningPlan()).source);
    expectTile('Planned, next 7 days', '2', 'running: rack r02 firmware (2 nodes)');
    unmount();

    renderDemo(fakeSource(makeSnapshot()).source);
    expectTile('Planned, next 7 days', '0', 'nothing planned');
    expectTile('In maintenance', '0', '0 nodes');
  });

  it('a viewer\'s running plan reads "running: 2 nodes", with no reason', () => {
    const { container } = renderTiles('viewer', fakeSource(withRunningPlan()).source);
    expectTile('Planned, next 7 days', '2', 'running: 2 nodes');
    expect(container.innerHTML).not.toContain('rack r02');
  });

  it('with no issue, the Issues tile reads "no issue"', () => {
    renderTiles('operator', fakeSource(makeSnapshot()).source);
    expectTile('Issues, nobody on it', '0', 'no issue');
  });

  it('with an old Slurm, no issue is no zero', () => {
    const snapshot = makeSnapshot();
    const slurm = { ...snapshot.sources.slurm, asOf: NOW - HOUR };
    const sources = { ...snapshot.sources, slurm };
    renderDemo(fakeSource({ ...snapshot, sources }).source);
    expectTile('Issues, nobody on it', 'Stale', 'Slurm data is stale');
    // Supervision alone says who is in maintenance.
    expectTile('In maintenance', '0', '0 nodes');
  });

  it('the line shows the three counts of the mockup; the band keeps its four', () => {
    // One new issue on c001, c002 back an hour ago, and what others wrote: a note and two
    // maintenances started.
    const snapshot = makeSnapshot({
      hosts: [makeHost('c001'), makeHost('c002')],
      alerts: [makeAlert({ name: 'NodeHighLoad', host: 'c001', since: NOW - 10 * MINUTE })],
      board: makeBoard({
        me: { user: 'jdoe', lastVisit: NOW - 16 * HOUR },
        back: [makeReturn({ id: 'j-1', hosts: ['c002'], at: NOW - HOUR })],
        sinceLastVisit: { notes: 1, maintenances: 2 },
      }),
    });
    const source = fakeSource(snapshot).source;
    const handover = handoverOf(
      itemsOf(
        snapshot,
        snapshot.board,
        new Map(),
        DEFAULT_OPERATIONS,
        DEFAULT_CONFIG.alerts.hostDown
      ),
      snapshot.board,
      snapshot
    );
    const { container: band } = render(
      <HandoverBand handover={handover} canRead missing={null} />,
      {
        wrapper: nowWrapper(source),
      }
    );
    const { container: tiles } = renderTiles('operator', source);
    const countsOf = (where: HTMLElement) =>
      within(within(where).getByRole('region', { name: 'Since your visit' }))
        .getAllByRole('link')
        .filter((a) => a.querySelector('strong') !== null)
        .map((a) => a.textContent);

    expect(countsOf(band)).toEqual([
      '1 new issue',
      '1 returned to production',
      '1 note',
      '2 maintenances started',
    ]);
    expect(countsOf(tiles)).toEqual(['1 new issue', '1 returned to production', '1 note']);
    expect(within(tiles).getByRole('region', { name: 'Since your visit' })).not.toHaveTextContent(
      /maintenance/
    );
  });

  it("the line falls back to the band's counts when its three are 0 and the band has news", () => {
    const news = (maintenances: number) =>
      makeSnapshot({
        board: makeBoard({
          me: { user: 'jdoe', lastVisit: NOW - 16 * HOUR },
          sinceLastVisit: { notes: 0, maintenances },
        }),
      });
    const { container, unmount } = renderTiles('operator', fakeSource(news(1)).source);
    const line = within(container).getByRole('region', { name: 'Since your visit' });
    expect(line).toHaveTextContent(/^Since your visit, 10 Dec 17:00 UTC:\s?1 maintenance started/);
    expect(line).not.toHaveTextContent('Nothing new');
    unmount();

    // "Nothing new" only when every count of the band is 0.
    renderTiles('operator', fakeSource(news(0)).source);
    expect(screen.getByRole('region', { name: 'Since your visit' })).toHaveTextContent(
      /^Nothing new since your visit/
    );
  });
});
