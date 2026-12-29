import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '../../app/role';
import { DEFAULT_CONFIG, DEFAULT_OPERATIONS } from '../../config';
import { CAN_NOTHING } from '../../data/fixtures/can';
import type { DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { createWorld } from '../../sim/world';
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
import { HandoverBand } from '../operations/HandoverBand';
import { handoverOf } from '../operations/handover';
import { itemsOf } from '../operations/issues';
import { NowDataProvider } from './nowData';
import { VisitLine } from './VisitLine';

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

function renderLine(role: Role = 'operator', source: DataSource = seededSource(role)) {
  return render(
    <NowDataProvider>
      <VisitLine />
    </NowDataProvider>,
    { wrapper: nowWrapper(source, role) }
  );
}

describe('VisitLine', () => {
  it('has the news of the seeded world, without the returns on a source with no action', () => {
    renderLine('operator', { ...seededSource(), can: CAN_NOTHING });
    const line = screen.getByRole('region', { name: 'Since your visit' });
    expect(line).toHaveTextContent(/7 new issues, 1 note/);
    expect(line).not.toHaveTextContent(/returned/);
  });

  it('draws nothing before the store has answered', () => {
    const { container } = renderLine('operator', storeSource(seededSource()));
    expect(container).toBeEmptyDOMElement();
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
    renderLine('operator', storeSource(source, { asOf: NOW - HOUR, failure }));
    expect(screen.getByRole('region', { name: 'In the last 24 hours' })).toHaveTextContent(
      /^BBUI's store has no fresh data since 08:00 UTC/
    );
  });

  it('the line names a source that is stale instead of saying no news', () => {
    const snapshot = makeSnapshot();
    const slurm = { ...snapshot.sources.slurm, asOf: NOW - HOUR };
    const sources = { ...snapshot.sources, slurm };
    renderLine('operator', fakeSource({ ...snapshot, sources }).source);
    expect(screen.getByRole('region', { name: 'In the last 24 hours' })).toHaveTextContent(
      /^Slurm has no fresh data since 08:00 UTC/
    );
  });

  it('on a source with no action and no news, the line does not say "Nothing new"', () => {
    // The board's maintenances come from actions such a source cannot send: not a fallback either.
    const board = makeBoard({
      me: { user: 'jdoe', lastVisit: NOW - 16 * HOUR },
      sinceLastVisit: { notes: 0, maintenances: 2 },
    });
    const { source } = fakeSource(makeSnapshot({ board }));
    renderLine('operator', { ...source, can: CAN_NOTHING });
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
    const { container: overview } = renderLine('operator', source);
    const line = within(overview).getByRole('region', { name: 'Since your visit' });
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
    const { container: overview } = renderLine('operator', source);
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
    expect(countsOf(overview)).toEqual(['1 new issue', '1 returned to production', '1 note']);
    expect(
      within(overview).getByRole('region', { name: 'Since your visit' })
    ).not.toHaveTextContent(/maintenance/);
  });

  it("the line falls back to the band's counts when its three are 0 and the band has news", () => {
    const news = (maintenances: number) =>
      makeSnapshot({
        board: makeBoard({
          me: { user: 'jdoe', lastVisit: NOW - 16 * HOUR },
          sinceLastVisit: { notes: 0, maintenances },
        }),
      });
    const { container, unmount } = renderLine('operator', fakeSource(news(1)).source);
    const line = within(container).getByRole('region', { name: 'Since your visit' });
    expect(line).toHaveTextContent(/^Since your visit, 10 Dec 17:00 UTC:\s?1 maintenance started/);
    expect(line).not.toHaveTextContent('Nothing new');
    unmount();

    // "Nothing new" only when every count of the band is 0.
    renderLine('operator', fakeSource(news(0)).source);
    expect(screen.getByRole('region', { name: 'Since your visit' })).toHaveTextContent(
      /^Nothing new since your visit/
    );
  });

  it("a viewer's notes are plain text: the Journal is locked", () => {
    renderLine('viewer');
    const line = screen.getByRole('region', { name: 'Since your visit' });
    expect(line).toHaveTextContent('7 new issues, 2 returned to production, 1 note');
    expect(within(line).queryByRole('link', { name: '1 note' })).toBeNull();
  });
});
