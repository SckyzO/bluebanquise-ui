import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '../../../app/role';
import type { Host, HostRead, ReadFailure, Snapshot } from '../../../data/model';
import type { DataSource } from '../../../data/source';
import {
  HOUR,
  MINUTE,
  NOW,
  maintenanceDetail,
  makeAlert,
  makeBoard,
  makeHost,
  makeHosts,
  makeSnapshot,
} from '../../operations/fixtures/ops';
import { BOARD_UNREAD, fakeSource, nowWrapper } from '../../operations/fixtures/source';
import { NowDataProvider } from '../nowData';
import { MyNodesAndRacksCard, MyNodesCard, RacksCard } from './nodesAndRacks';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => void vi.useRealTimers());

const DOWN: ReadFailure = {
  kind: 'down',
  message: 'It does not answer.',
  since: NOW,
  count: 2,
  refusedLogin: false,
};

type Body = ComponentType<{ isBeside: boolean }>;
const mount = (source: DataSource, Card: Body, role: Role = 'operator') =>
  render(
    <NowDataProvider>
      <Card isBeside />
    </NowDataProvider>,
    { wrapper: nowWrapper(source, role) }
  );
const mountOf = (over: Partial<Snapshot>, Card: Body) =>
  mount(fakeSource(makeSnapshot(over)).source, Card);

const rows = (list: string) =>
  within(screen.getByRole('list', { name: list })).getAllByRole('listitem');
const texts = (list: string) => rows(list).map((row) => row.textContent);
const link = (name: string) => screen.getByRole('link', { name });

/** An alert of its own for each host, as many hours old as its place from the end. */
const alertsOn = (hosts: readonly Host[]) =>
  hosts.map(({ name }, i) =>
    makeAlert({ name: `Alert${i}`, host: name, since: NOW - (hosts.length - i) * HOUR })
  );
const claim = (by: string, ...hosts: string[]) => ({ id: by, by, hosts, since: NOW - MINUTE });

describe('my nodes', () => {
  it('are the issues that I took, with their state, what they have and since when', () => {
    const hosts = makeHosts('c[1-3]');
    const board = makeBoard({ claims: [claim('jdoe', 'c1'), claim('alice', 'c2')] });
    mountOf({ hosts, alerts: alertsOn(hosts), board }, MyNodesCard);
    expect(screen.getByRole('region', { name: 'My nodes' })).toHaveTextContent(
      'Those you took, or have in maintenance'
    );
    expect(texts('My nodes')).toEqual(['c1WarningAlert03 h']);
    expect(link('c1')).toHaveAttribute('href', '/operations?issue=c1');
    expect(link('Operations')).toHaveAttribute('href', '/operations');
  });

  it('are five at most, and a link says how many more', () => {
    const hosts = makeHosts('c[1-8]');
    const board = makeBoard({ claims: [claim('jdoe', ...hosts.map((h) => h.name))] });
    mountOf({ hosts, alerts: alertsOn(hosts), board }, MyNodesCard);
    expect(rows('My nodes')).toHaveLength(5);
    expect(link('3 more in Operations')).toHaveAttribute('href', '/operations');
  });

  it('are counted when their set is too long for the card', () => {
    const hosts = makeHosts('c[1,3,5,7,9,11,13,15,17,19,21]');
    const alerts = hosts.map(({ name }) =>
      makeAlert({ name: 'Hot', host: name, since: NOW - HOUR })
    );
    const board = makeBoard({ claims: [claim('jdoe', ...hosts.map((h) => h.name))] });
    mountOf({ hosts, alerts, board }, MyNodesCard);
    expect(texts('My nodes')).toEqual(['11 nodesWarningHot1 h']);
  });

  it('say that there is none, but only once what they need has answered', () => {
    const { unmount } = mountOf({ hosts: makeHosts('c[1-2]') }, MyNodesCard);
    expect(screen.getByText('You are on no node')).toBeVisible();
    unmount();
    const { reads } = makeSnapshot();
    const noBoard = mountOf({ reads: { ...reads, board: BOARD_UNREAD } }, MyNodesCard);
    expect(screen.queryByText('You are on no node')).toBeNull();
    expect(screen.getByText("No data yet from BBUI's store")).toBeVisible();
    noBoard.unmount();
    const alerts = { asOf: null, failure: DOWN };
    mountOf({ reads: { ...reads, alerts } }, MyNodesCard);
    expect(screen.queryByText('You are on no node')).toBeNull();
    expect(screen.getByText('No data yet from Alertmanager')).toBeVisible();
  });

  describe('in maintenance', () => {
    const hosts = makeHosts('c[1-4]', {
      fed: 'maintenance',
      packs: { supervision: 'maintenance', operation: 'ok', slurm: 'ok' },
    });
    const since = NOW - 2 * HOUR;
    /** c[1-3] for one reason, the last one taken by another person, and c4 for another. */
    const detailOf = (name: string): HostRead =>
      maintenanceDetail(
        hosts.find((h) => h.name === name)!,
        {
          since,
          by: 'jdoe',
          reason: name === 'c4' ? 'Fan' : 'DIMM swap',
        }
      );
    const board = makeBoard({ claims: [claim('jdoe', 'c1', 'c2'), claim('alice', 'c3', 'c4')] });
    const site = (details: (name: string) => HostRead) =>
      fakeSource(makeSnapshot({ hosts, board }), details);

    it('are read while the card shows, those of my rows alone', () => {
      const { source, watchHosts, unwatch } = site(detailOf);
      const { unmount } = mount(source, MyNodesCard);
      expect(watchHosts.mock.calls).toEqual([[['c1', 'c2', 'c3'], 'maintenance']]);
      unmount();
      expect(unwatch).toHaveBeenCalledTimes(1);
    });

    it('say how many are ready once they are read, and their age before', () => {
      const { unmount } = mount(site(detailOf).source, MyNodesCard);
      expect(texts('My nodes')).toEqual([
        expect.stringMatching(/^c\[1-3\]MaintenanceDIMM swap\d of 3 ready$/),
      ]);
      unmount();
      mount(site(() => null).source, MyNodesCard);
      expect(rows('My nodes')[0]).not.toHaveTextContent('ready');
    });
  });
});

/** `n` nodes of a rack, the first ones in these states. */
const rack = (name: string, n: number, ...states: Host['fed'][]) =>
  Array.from({ length: n }, (_, i) =>
    makeHost(`${name}n${i}`, { rack: name, fed: states[i] ?? 'ok' })
  );

describe('the racks to look at', () => {
  it('are those with a node not OK: the most errors first, then the share not OK', () => {
    const hosts = [
      ...rack('r01', 4),
      ...rack('r02', 4, 'maintenance', 'maintenance', 'maintenance'),
      ...rack('r03', 4, 'error'),
      ...rack('r04', 2, 'unknown'),
      ...rack('r05', 8, 'error', 'error', 'maintenance'),
    ];
    mountOf({ hosts }, RacksCard);
    expect(screen.getByRole('region', { name: 'Racks to look at' })).toHaveTextContent(
      '4 racks have a node not OK'
    );
    expect(rows('Racks to look at').map((row) => row.textContent)).toEqual([
      expect.stringMatching(/^r05.*2 errors, 1 maint\. of 8$/),
      expect.stringMatching(/^r03.*1 error of 4$/),
      expect.stringMatching(/^r02.*3 maint\. of 4$/),
      expect.stringMatching(/^r04.*1 unknown of 2$/),
    ]);
    // What is wrong starts the bar.
    expect(within(rows('Racks to look at')[0]!).getByRole('img')).toHaveAccessibleName(
      /error.*maint.*ok/i
    );
    expect(link('r03')).toHaveAttribute('href', '/hosts?nodes=r03n%5B0-3%5D');
    expect(link('Racks')).toHaveAttribute('href', '/hosts?tab=racks');
  });

  it('are five at most of 214, and a link says how many more', () => {
    const hosts = Array.from({ length: 214 }, (_, i) => rack(`r${i + 1}`, 32, 'error')).flat();
    mountOf({ hosts }, RacksCard);
    expect(rows('Racks to look at')).toHaveLength(5);
    expect(screen.getByText('214 racks have a node not OK')).toBeVisible();
    expect(link('209 more racks')).toHaveAttribute('href', '/hosts?tab=racks');
  });

  it('say that every rack is OK, but only once the states are known', () => {
    const hosts = rack('r01', 4);
    const { unmount } = mountOf({ hosts }, RacksCard);
    expect(screen.getByText('Every rack is OK')).toBeVisible();
    unmount();
    const { reads } = makeSnapshot();
    const supervisionSummary = { asOf: null, failure: null };
    mountOf({ hosts, reads: { ...reads, supervisionSummary } }, RacksCard);
    expect(screen.queryByText('Every rack is OK')).toBeNull();
    expect(screen.getByText('No data yet')).toBeVisible();
  });
});

describe('my nodes and the racks in one card', () => {
  it('has two of the first and three of the second', () => {
    const hosts = [1, 2, 3, 4, 5].flatMap((i) => rack(`r0${i}`, 4, 'error'));
    const mine = hosts.slice(0, 4);
    const board = makeBoard({ claims: [claim('jdoe', ...mine.map((h) => h.name))] });
    mountOf({ hosts, alerts: alertsOn(mine), board }, MyNodesAndRacksCard);
    expect(rows('My nodes')).toHaveLength(2);
    expect(rows('5 racks have a node not OK')).toHaveLength(3);
    expect(link('2 more in Operations')).toBeVisible();
    expect(link('2 more racks')).toBeVisible();
  });

  it('says both when there is nothing', () => {
    mountOf({ hosts: rack('r01', 4) }, MyNodesAndRacksCard);
    expect(screen.getByRole('heading', { name: 'My nodes' })).toBeVisible();
    expect(screen.getByText('You are on no node')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Racks' })).toBeVisible();
    expect(screen.getByText('Every rack is OK')).toBeVisible();
  });
});
