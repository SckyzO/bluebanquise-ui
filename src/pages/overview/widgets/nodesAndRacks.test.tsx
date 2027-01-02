import { act, render, screen, within } from '@testing-library/react';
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
import { maintenanceNode } from '../../operations/fixtures/stages';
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
      'Assigned to you, or yours in maintenance'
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
    expect(screen.getByText('No node is assigned to you')).toBeVisible();
    unmount();
    const { reads } = makeSnapshot();
    const noBoard = mountOf({ reads: { ...reads, board: BOARD_UNREAD } }, MyNodesCard);
    expect(screen.queryByText('No node is yours')).toBeNull();
    expect(screen.getByText("No data yet from BBUI's store")).toBeVisible();
    noBoard.unmount();
    const supervisionSummary = { asOf: null, failure: DOWN };
    const noState = mountOf({ reads: { ...reads, supervisionSummary } }, MyNodesCard);
    expect(screen.queryByText('No node is yours')).toBeNull();
    expect(screen.getByText('No data yet from Supervision')).toBeVisible();
    noState.unmount();
    // The board is still the one of who was logged in before.
    const board = makeBoard({ claims: [claim('jdoe', 'c1')] });
    const { source } = fakeSource(makeSnapshot({ hosts: makeHosts('c[1-2]'), board }));
    render(
      <NowDataProvider>
        <MyNodesCard />
      </NowDataProvider>,
      { wrapper: nowWrapper(source, 'operator', '/', 'alice') }
    );
    expect(screen.queryByText('No node is yours')).toBeNull();
    expect(screen.queryByText('c1')).toBeNull();
    expect(screen.getByText("No data yet from BBUI's store")).toBeVisible();
  });

  it('say a claim on a node that Operations does not list', () => {
    const hosts = [makeHost('c1'), makeHost('c2', { fed: 'unknown' }), makeHost('c3')];
    const alerts = [makeAlert({ name: 'Hot', host: 'c1', since: NOW - HOUR })];
    const board = makeBoard({ claims: [claim('jdoe', 'c1', 'c2'), claim('alice', 'c3')] });
    const { unmount } = mountOf({ hosts, alerts, board }, MyNodesCard);
    expect(texts('My nodes')).toEqual([
      'c1WarningHot1 h',
      'c2Assigned, not in Operations now1 min',
    ]);
    expect(link('c2')).toHaveAttribute('href', '/hosts?nodes=c2');
    unmount();
    mountOf({ hosts, board }, MyNodesCard);
    expect(screen.queryByText('No node is yours')).toBeNull();
    expect(texts('My nodes')).toEqual(['c[1-2]Assigned, not in Operations now1 min']);
  });

  it('are never those of another person, nor those that nobody took', () => {
    const hosts = makeHosts('c[1-9]');
    const alerts = hosts.map(({ name }) =>
      makeAlert({ name: 'Hot', host: name, since: NOW - HOUR })
    );
    const board = makeBoard({ claims: [claim('jdoe', 'c1'), claim('alice', 'c2', 'c3')] });
    mountOf({ hosts, alerts, board }, MyNodesCard);
    expect(texts('My nodes')).toEqual(['c1WarningHot1 h']);
  });

  it('have the state and the age of mine alone, in an issue that others have too', () => {
    const hosts = makeHosts('c[1-3]');
    const alerts = [
      makeAlert({ name: 'Hot', host: 'c1', severity: 'warning', since: NOW - 6 * MINUTE }),
      makeAlert({ name: 'Hot', host: 'c2', severity: 'critical', since: NOW - 10 * MINUTE }),
    ];
    const board = makeBoard({ claims: [claim('jdoe', 'c1')] });
    mountOf({ hosts, alerts, board }, MyNodesCard);
    expect(texts('My nodes')).toEqual(['c1WarningHot6 min']);
  });

  it('are five lines at most, with the one that Operations does not list', () => {
    const hosts = makeHosts('c[1-9]');
    const board = makeBoard({ claims: [claim('jdoe', ...hosts.map((h) => h.name))] });
    mountOf({ hosts, alerts: alertsOn(hosts.slice(1)), board }, MyNodesCard);
    expect(rows('My nodes')).toHaveLength(5);
    expect(rows('My nodes')[4]).toHaveTextContent('c1Assigned, not in Operations now');
    expect(link('4 more in Operations')).toBeVisible();
  });

  it('say which source has nothing new, under the lines and alone', () => {
    const hosts = makeHosts('c[1-2]');
    const { sources } = makeSnapshot();
    const alertmanager = { ...sources.alertmanager, asOf: NOW - HOUR };
    const { reads } = makeSnapshot();
    const old = {
      sources: { ...sources, alertmanager },
      reads: { ...reads, alerts: { asOf: NOW - HOUR, failure: null } },
    };
    const board = makeBoard({ claims: [claim('jdoe', 'c1')] });
    mountOf({ hosts, board, ...old }, MyNodesCard);
    expect(texts('My nodes')).toEqual(['c1Assigned, not in Operations now1 min']);
    expect(screen.getByText(/^Alertmanager has no fresh data since .*\.$/)).toBeVisible();
  });

  describe('in maintenance', () => {
    const hosts = makeHosts('c[1-4]', {
      fed: 'maintenance',
      packs: { supervision: 'maintenance', operation: 'ok', slurm: 'ok' },
    });
    const since = NOW - 2 * HOUR;
    /** c[1-3] for one reason, started by me, and c4 for another by alice. */
    const detailOf = (name: string): HostRead =>
      maintenanceDetail(
        hosts.find((h) => h.name === name)!,
        {
          since,
          by: name === 'c4' ? 'alice' : 'jdoe',
          reason: name === 'c4' ? 'Fan' : 'DIMM swap',
        }
      );
    const taken = makeBoard({ claims: [claim('jdoe', 'c1', 'c2'), claim('alice', 'c3')] });
    /** A site whose details come one by one, as on a live site. */
    const site = (board: Snapshot['board']) => {
      const read = new Set<string>();
      const snapshot = makeSnapshot({ hosts, board });
      const fake = fakeSource(snapshot, (name) => (read.has(name) ? detailOf(name) : null));
      const answer = (...names: string[]) => {
        for (const name of names) read.add(name);
        act(() => fake.publish({ ...snapshot }));
      };
      return { ...fake, answer };
    };

    it('are read while the card shows, and asked for once', () => {
      const { source, watchHosts, unwatch, answer } = site(taken);
      const { unmount } = mount(source, MyNodesCard);
      answer('c1');
      answer('c2');
      expect(watchHosts.mock.calls).toEqual([[['c1', 'c2', 'c3', 'c4'], 'maintenance']]);
      unmount();
      expect(unwatch).toHaveBeenCalledTimes(1);
    });

    it('have the nodes of nobody else before they are read, and no count until all are', () => {
      const { source, answer } = site(taken);
      mount(source, MyNodesCard);
      // Nobody knows yet who started which, nor since when.
      expect(texts('My nodes')).toEqual(['c[1-2]MaintenanceIn maintenance—unknown']);
      answer('c1', 'c2');
      expect(texts('My nodes')).toEqual(['c[1-2]MaintenanceDIMM swap2 h']);
      // c3 is alice's.
      answer('c3', 'c4');
      expect(texts('My nodes')).toEqual(['c[1-2]MaintenanceDIMM swap2 h']);
    });

    it('say how many are ready when the whole maintenance is mine', () => {
      const all = makeBoard({ claims: [claim('jdoe', 'c1', 'c2', 'c3')] });
      const { source, answer } = site(all);
      mount(source, MyNodesCard);
      answer('c1', 'c2', 'c3');
      expect(texts('My nodes')).toEqual(['c[1-3]MaintenanceDIMM swap2 h']);
      answer('c4');
      expect(texts('My nodes')).toEqual([
        expect.stringMatching(/^c\[1-3\]MaintenanceDIMM swap\d of 3 ready$/),
      ]);
    });

    it('have their age for a node alone, which is ready or not', () => {
      const { source, answer } = site(makeBoard({ claims: [claim('jdoe', 'c4')] }));
      mount(source, MyNodesCard);
      answer('c1', 'c2', 'c3', 'c4');
      expect(texts('My nodes')).toContain('c4MaintenanceFan2 h');
    });

    it('stay mine when another person took a part of what I started', () => {
      const { source, answer } = site(makeBoard({ claims: [claim('alice', 'c3')] }));
      mount(source, MyNodesCard);
      answer('c1', 'c2', 'c3', 'c4');
      expect(texts('My nodes')).toEqual(['c[1-2]MaintenanceDIMM swap2 h']);
    });

    it("are not said to be nobody's when Supervision does not say who started them", () => {
      const byNobody = (name: string): HostRead => {
        const host = hosts.find((h) => h.name === name)!;
        return maintenanceDetail(host, { since, by: '', reason: 'Fan' });
      };
      mount(fakeSource(makeSnapshot({ hosts }), byNobody).source, MyNodesCard);
      expect(screen.queryByText('No node is yours')).toBeNull();
      expect(screen.getByText('No node is assigned to you')).toBeVisible();
    });

    it('wait for the claims, which may be of another person', () => {
      const { reads } = makeSnapshot();
      const unread = { ...reads, board: BOARD_UNREAD };
      mount(fakeSource(makeSnapshot({ hosts, reads: unread }), detailOf).source, MyNodesCard);
      expect(screen.queryByRole('list')).toBeNull();
      expect(screen.getByText("No data yet from BBUI's store")).toBeVisible();
    });

    it('say that a node alone is ready', () => {
      const { host, detail } = maintenanceNode(
        'c1',
        { since, by: 'jdoe', reason: 'Fan' },
        { record: since + MINUTE, probed: since + 2 * MINUTE }
      );
      mount(fakeSource(makeSnapshot({ hosts: [host] }), () => detail).source, MyNodesCard);
      expect(texts('My nodes')).toEqual(['c1MaintenanceFanready']);
    });

    it('may be missing from the lines, which say so', () => {
      const alerts = [makeAlert({ name: 'Hot', host: 'c9', since: NOW - HOUR })];
      const board = makeBoard({ claims: [claim('jdoe', 'c9')] });
      const snapshot = makeSnapshot({ hosts: [...hosts, makeHost('c9')], alerts, board });
      mount(fakeSource(snapshot).source, MyNodesCard);
      expect(texts('My nodes')).toEqual(['c9WarningHot1 h']);
      expect(screen.getByText('Who started some of the maintenances is not known.')).toBeVisible();
      // A source with nothing new does not hide it.
      const { sources } = snapshot;
      const alertmanager = { ...sources.alertmanager, asOf: NOW - HOUR };
      const reads = { ...snapshot.reads, alerts: { asOf: NOW - HOUR, failure: null } };
      const old = { ...snapshot, sources: { ...sources, alertmanager }, reads };
      mount(fakeSource(old).source, RacksCard);
      mount(fakeSource(old).source, MyNodesCard);
      expect(screen.getByText(/^Alertmanager has no fresh data since .*\.$/)).toBeVisible();
      expect(screen.getAllByText(/^Who started some of the maintenances/)).toHaveLength(2);
    });

    it('are not counted while the store has not given the record of one', () => {
      const unread = { asOf: null, failure: null };
      const withoutRecord = (lacking: string) => (name: string) => {
        const detail = detailOf(name);
        if (detail?.status !== 'ready' || name !== lacking) return detail;
        return { ...detail, reads: { ...detail.reads, store: unread } };
      };
      const all = makeBoard({ claims: [claim('jdoe', 'c1', 'c2', 'c3', 'c4')] });
      const snapshot = makeSnapshot({ hosts, board: all });
      const { unmount } = mount(fakeSource(snapshot, withoutRecord('c3')).source, MyNodesCard);
      expect(texts('My nodes')).toContain('c[1-3]MaintenanceDIMM swap2 h');
      unmount();
      // One node has a step to say, its record or not.
      mount(fakeSource(snapshot, withoutRecord('c4')).source, MyNodesCard);
      expect(texts('My nodes')).toContain('c4MaintenanceFan2 h');
    });

    it('are mine when I started them and nobody took them', () => {
      const { source, answer } = site(makeBoard());
      mount(source, MyNodesCard);
      expect(screen.queryByText('No node is yours')).toBeNull();
      expect(screen.getByText('No node is assigned to you')).toBeVisible();
      expect(screen.getByText('Who started some of the maintenances is not known.')).toBeVisible();
      answer('c1', 'c2', 'c3', 'c4');
      expect(texts('My nodes')).toEqual([expect.stringMatching(/^c\[1-3\]MaintenanceDIMM swap/)]);
    });
  });
});

/** `n` nodes of a rack, the first ones in these states. */
const rack = (name: string, n: number, ...states: Host['fed'][]) =>
  Array.from({ length: n }, (_, i) =>
    makeHost(`${name}n${i}`, { rack: name, fed: states[i] ?? 'ok' })
  );

describe('the racks of Rack health', () => {
  it('are those with a node not OK: the most errors first, then the share not OK', () => {
    const hosts = [
      ...rack('r01', 4),
      ...rack('r02', 4, 'maintenance', 'maintenance', 'maintenance'),
      ...rack('r03', 4, 'error'),
      ...rack('r04', 2, 'unknown'),
      ...rack('r05', 8, 'error', 'error', 'maintenance'),
    ];
    mountOf({ hosts }, RacksCard);
    expect(screen.getByRole('region', { name: 'Rack health' })).toHaveTextContent(
      '4 racks have a node not OK'
    );
    expect(rows('Rack health').map((row) => row.textContent)).toEqual([
      expect.stringMatching(/^r05.*2 errors, 1 maint\. of 8$/),
      expect.stringMatching(/^r03.*1 error of 4$/),
      expect.stringMatching(/^r02.*3 maint\. of 4$/),
      expect.stringMatching(/^r04.*1 unknown of 2$/),
    ]);
    // What is wrong starts the bar.
    expect(within(rows('Rack health')[0]!).getByRole('img')).toHaveAccessibleName(
      /error.*maint.*ok/i
    );
    expect(link('r03')).toHaveAttribute('href', '/hosts?nodes=r03n%5B0-3%5D');
    expect(link('Racks')).toHaveAttribute('href', '/hosts?tab=racks');
  });

  it('are five at most of 214, and a link says how many more', () => {
    const hosts = Array.from({ length: 214 }, (_, i) => rack(`r${i + 1}`, 32, 'error')).flat();
    mountOf({ hosts }, RacksCard);
    expect(rows('Rack health')).toHaveLength(5);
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

  describe('without a pack', () => {
    const { reads, sources } = makeSnapshot();
    const slurmSummary = { asOf: NOW - HOUR, failure: DOWN };

    it('say which one is left out, and never that every rack is OK', () => {
      const { unmount } = mountOf(
        { hosts: rack('r01', 4), reads: { ...reads, slurmSummary } },
        RacksCard
      );
      expect(screen.queryByText('Every rack is OK')).toBeNull();
      expect(screen.getByText('No rack to look at')).toBeVisible();
      expect(screen.getByText('State without Slurm (unavailable).')).toBeVisible();
      unmount();
      mountOf({ hosts: rack('r01', 4, 'error'), reads: { ...reads, slurmSummary } }, RacksCard);
      expect(rows('Rack health')).toHaveLength(1);
      expect(screen.getByText('State without Slurm (unavailable).')).toBeVisible();
    });

    it('wait for the first answer of each pack of the site before they say that all is OK', () => {
      const unread = { ...reads, slurmSummary: { asOf: null, failure: null } };
      const { unmount } = mountOf({ hosts: rack('r01', 4), reads: unread }, RacksCard);
      expect(screen.queryByText('Every rack is OK')).toBeNull();
      expect(screen.getByText('No data yet from Slurm.')).toBeVisible();
      unmount();
      const absent: ReadFailure = { ...DOWN, kind: 'absent' };
      const slurm = { ...sources.slurm, asOf: 0, failure: absent };
      mountOf({ hosts: rack('r01', 4), reads: unread, sources: { ...sources, slurm } }, RacksCard);
      expect(screen.getByText('Every rack is OK')).toBeVisible();
    });

    it('name under the list the one that has given nothing, or nothing new', () => {
      const hosts = rack('r01', 4, 'error');
      const unread = { ...reads, slurmSummary: { asOf: null, failure: null } };
      const { unmount } = mountOf({ hosts, reads: unread }, RacksCard);
      expect(rows('Rack health')).toHaveLength(1);
      expect(screen.getByText('No data yet from Slurm.')).toBeVisible();
      unmount();
      const supervision = { ...sources.supervision, asOf: NOW - HOUR };
      const operation = { ...sources.operation, asOf: NOW - HOUR };
      const silent = { ...reads, slurmSummary };
      const old = { ...sources, supervision, operation };
      mountOf({ hosts, sources: old, reads: silent }, RacksCard);
      expect(rows('Rack health')).toHaveLength(1);
      expect(screen.getByText('State without Slurm (unavailable).')).toBeVisible();
      expect(screen.getByText(/^Supervision has no fresh data since .*\.$/)).toBeVisible();
      expect(screen.getByText(/^Operation has no fresh data since .*\.$/)).toBeVisible();
      expect(screen.queryByText(/^Slurm has no fresh data/)).toBeNull();
    });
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
    expect(screen.getByText('No node is assigned to you')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Racks' })).toBeVisible();
    expect(screen.getByText('Every rack is OK')).toBeVisible();
  });
});
