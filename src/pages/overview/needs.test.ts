import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '../../app/role';
import type { Plan, ReadState, Snapshot } from '../../data/model';
import { expand } from '../../data/nodeset';
import type { DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { createWorld } from '../../sim/world';
import {
  HOUR,
  MINUTE,
  NOW,
  makeAlert,
  makeBoard,
  makeHost,
  makeHosts,
  makeItem,
  makeSnapshot,
  playScenario,
} from '../operations/fixtures/ops';
import { fakeSource, nowWrapper } from '../operations/fixtures/source';
import { makeRow } from '../operations/fixtures/stages';
import { titleOf } from '../operations/rows';
import type { Row, Stages } from '../operations/stages';
import { useOperations } from '../operations/useOperations';
import { needsLinks, needsRows, type NeedsLink } from './needs';

// The rack scenario runs the 488 hosts for minutes of simulated time.
const SCENARIO_TIMEOUT = 30_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

/** What Now reads of a source, as the Overview asks it. */
const nowOf = (source: DataSource, role: Role = 'operator') =>
  renderHook(() => useOperations('today', 'cause', { watch: false }), {
    wrapper: nowWrapper(source, role),
  }).result.current;

const seeded = () => createSimulatorSource(createWorld(NOW));

const stagesOf = (rows: Row[]) => ({ rows }) as Stages;
const issue = (hosts: string[], over: Partial<Row> = {}, item = {}) =>
  makeRow({ item: makeItem({ hosts, ...item }), ...over });

describe('needsRows', () => {
  it('has the ten rows of the seeded world, c330 first, and no return', () => {
    const { stages } = nowOf(seeded());
    expect(stages.rows.some((r) => r.stage === 'back')).toBe(true);
    const rows = needsRows(stages, false);
    expect(rows).toHaveLength(10);
    expect(rows[0]!.hosts).toEqual(['c330']);
    expect(rows.every((r) => r.stage !== 'back')).toBe(true);
  });

  it(
    'names the rack that falls first',
    () => {
      const play = playScenario('rack');
      play.step();
      const [first] = needsRows(nowOf(play.source).stages, false);
      play.unsubscribe();
      expect(first!.hosts).toEqual(expand('c[129-160]'));
      expect(titleOf(first!, true)).toBe('Rack r05 is down');
    },
    SCENARIO_TIMEOUT
  );

  describe('of one stage and rank', () => {
    // As Now orders them: the oldest first.
    const one = issue(['c400'], { at: NOW - 3 * HOUR });
    const many = issue(expand('c[001-058]'), { at: NOW - 5 * MINUTE });

    it('keeps the order of Now', () => {
      expect(needsRows(stagesOf([one, many]), false)).toEqual([one, many]);
    });

    it('puts the most nodes first on a large cluster, then the oldest', () => {
      const other = issue(['c401'], { at: NOW - HOUR });
      expect(needsRows(stagesOf([one, other, many]), true)).toEqual([many, one, other]);
    });
  });

  describe('on a large cluster, puts a whole rack first in its stage', () => {
    const rack = { racks: ['r05'], rank: 5 };

    it('before a cause of a lower rank', () => {
      const drained = issue(expand('c[129-160]'), {}, rack);
      const critical = issue(['c001'], {}, { rank: 0 });
      expect(needsRows(stagesOf([critical, drained]), true)).toEqual([drained, critical]);
      expect(needsRows(stagesOf([critical, drained]), false)).toEqual([critical, drained]);
    });

    it('after what nobody is on, once someone has taken it', () => {
      const taken = issue(expand('c[129-160]'), { stage: 'taken' }, rack);
      const detected = issue(['c001'], {}, { rank: 0 });
      const other = issue(['c002'], { stage: 'taken' }, { rank: 0 });
      expect(needsRows(stagesOf([other, taken, detected]), true)).toEqual([detected, taken, other]);
    });
  });

  it('leaves the rows it was given in their order', () => {
    const [one, many] = [issue(['c400']), issue(['c001', 'c002'])];
    const stages = stagesOf([one, many]);
    needsRows(stages, true);
    expect(stages.rows).toEqual([one, many]);
  });
});

describe('needsLinks', () => {
  function linksOf(
    source: DataSource,
    { canRead = true, canPlan = true }: { canRead?: boolean; canPlan?: boolean } = {}
  ): Partial<Record<NeedsLink['key'], NeedsLink>> {
    const links = needsLinks({
      snapshot: source.getSnapshot(),
      ops: nowOf(source, canRead ? 'operator' : 'viewer'),
      canPlan,
      canRead,
      timeZone: 'UTC',
    });
    return Object.fromEntries(links.map((link) => [link.key, link]));
  }
  const linksIn = (over: Partial<Snapshot>, can?: Parameters<typeof linksOf>[1]) =>
    linksOf(fakeSource(makeSnapshot(over)).source, can);

  it('has three on the seeded world, in their order', () => {
    const source = seeded();
    const links = needsLinks({
      snapshot: source.getSnapshot(),
      ops: nowOf(source),
      canPlan: true,
      canRead: true,
      timeZone: 'UTC',
    });
    expect(links).toEqual([
      {
        key: 'alerts',
        text: '9 alerts fire, 1 of them about no host',
        href: '/alerts',
        old: null,
      },
      {
        key: 'unknown',
        text: '3 nodes in an unknown state: c[301-303]',
        href: '/hosts?nodes=c%5B301-303%5D',
        old: null,
      },
      {
        key: 'plan',
        text: 'Next plan: Sat 08:00 UTC, rack r02 firmware (32 nodes)',
        href: '/operations?tab=planned',
        old: null,
      },
    ]);
  });

  describe('of the alerts', () => {
    const hosts = [makeHost('c001')];
    const onHost = makeAlert({ name: 'NodeHighLoad', host: 'c001' });
    const onNone = makeAlert({ name: 'SlurmControllerSlow' });

    it('says one in the singular', () => {
      expect(linksIn({ hosts, alerts: [onHost] }).alerts?.text).toBe('1 alert fires');
      expect(linksIn({ hosts, alerts: [onNone] }).alerts?.text).toBe(
        '1 alert fires, about no host'
      );
    });

    it('is not there with none firing', () => {
      expect(linksIn({ hosts }).alerts).toBeUndefined();
      const silenced = { ...onHost, state: 'silenced' as const };
      expect(linksIn({ hosts, alerts: [silenced] }).alerts).toBeUndefined();
    });

    it('is not there before Alertmanager has answered', () => {
      const { reads } = makeSnapshot();
      const alerts: ReadState = { asOf: null, failure: null };
      const links = linksIn({ hosts, alerts: [onHost], reads: { ...reads, alerts } });
      expect(links.alerts).toBeUndefined();
    });

    it('says why the ones it has are old', () => {
      const { reads } = makeSnapshot();
      const failure = {
        kind: 'refused',
        message: 'Forbidden',
        since: NOW - 5 * MINUTE,
        count: 3,
        refusedLogin: false,
      } as const;
      const links = linksIn({
        hosts,
        alerts: [onHost],
        reads: { ...reads, alerts: { asOf: NOW - MINUTE, failure } },
      });
      expect(links.alerts).toMatchObject({
        text: '1 alert fires',
        old: 'Your account cannot read Alertmanager.',
      });
    });
  });

  describe('of the nodes in an unknown state', () => {
    const unknown = { fed: 'unknown' } as const;

    it('leaves out the ones of a row', () => {
      const hosts = makeHosts('c[001-002]', unknown);
      const alerts = [makeAlert({ name: 'NodeHighLoad', host: 'c001' })];
      expect(linksIn({ hosts, alerts }).unknown).toMatchObject({
        text: '1 node in an unknown state: c002',
        href: '/hosts?nodes=c002',
      });
    });

    it('counts a long set without its names', () => {
      const hosts = makeHosts('c[001,003,005,007,009,011,013]', unknown);
      expect(linksIn({ hosts }).unknown).toMatchObject({
        text: '7 nodes in an unknown state',
        href: `/hosts?nodes=${encodeURIComponent('c[001,003,005,007,009,011,013]')}`,
      });
    });

    it('leads to every unknown host when no address holds the set', () => {
      const names = Array.from({ length: 600 }, (_, i) => `c${String(2 * i).padStart(4, '0')}`);
      const hosts = names.map((name) => makeHost(name, unknown));
      expect(linksIn({ hosts }).unknown).toMatchObject({
        text: '600 nodes in an unknown state',
        href: '/hosts?state=unknown',
      });
    });

    it('is not there while Supervision has not answered since the page opened', () => {
      const { reads, sources } = makeSnapshot();
      const never: ReadState = { asOf: null, failure: null };
      const links = linksIn({
        hosts: makeHosts('c[001-002]', unknown),
        reads: { ...reads, supervisionSummary: never },
        sources: { ...sources, supervision: { ...sources.supervision, asOf: 0 } },
      });
      expect(links.unknown).toBeUndefined();
    });

    it('is not there on a site with no pack', () => {
      const { sources } = makeSnapshot();
      const absent = {
        kind: 'absent',
        message: 'Not there',
        since: NOW,
        count: 3,
        refusedLogin: false,
      } as const;
      const gone = { ...sources.slurm, asOf: 0, failure: absent };
      const links = linksIn({
        hosts: makeHosts('c[001-002]', unknown),
        sources: { ...sources, supervision: gone, operation: gone, slurm: gone },
      });
      expect(links.unknown).toBeUndefined();
    });
  });

  describe('of the plans', () => {
    const plan: Plan = {
      id: 'p-1',
      kind: 'maintenance',
      hosts: expand('c[033-064]'),
      reason: 'rack r02 firmware',
      drainAt: NOW + 20 * HOUR,
      startsAt: NOW + 23 * HOUR,
      endsAt: NOW + 27 * HOUR,
      assignee: 'mlefevre',
      by: 'mlefevre',
      at: NOW - 48 * HOUR,
      state: 'scheduled',
      held: [],
      drained: null,
      maintained: [],
      failed: [],
    };
    const withPlan = (over: Partial<Plan> = {}) => ({
      board: makeBoard({ plans: [{ ...plan, ...over }] }),
    });

    it('says the next one, and to a viewer no reason', () => {
      expect(linksIn(withPlan()).plan?.text).toBe(
        'Next plan: Sat 08:00 UTC, rack r02 firmware (32 nodes)'
      );
      expect(linksIn(withPlan(), { canRead: false }).plan?.text).toBe(
        'Next plan: Sat 08:00 UTC, 32 nodes'
      );
    });

    it('says the one running', () => {
      const all = expand('c[033-064]');
      const running = withPlan({ state: 'running', startsAt: NOW - HOUR, maintained: all });
      expect(linksIn(running).plan?.text).toBe('Plan running: rack r02 firmware (32 nodes)');
      expect(linksIn(running, { canRead: false }).plan?.text).toBe('Plan running: 32 nodes');
    });

    it('counts the nodes that a running one took, and not those it left', () => {
      const textOf = (over: Partial<Plan>, canRead = true) =>
        linksIn(withPlan({ state: 'running', ...over }), { canRead }).plan?.text;
      expect(textOf({ maintained: ['c033'] })).toBe('Plan running: rack r02 firmware (1 node)');
      expect(textOf({})).toBe('Plan running: rack r02 firmware (no node taken)');
      expect(textOf({}, false)).toBe('Plan running: no node taken');
      expect(textOf({ kind: 'drain', drained: ['c033', 'c034'] })).toBe(
        'Plan running: rack r02 firmware (2 nodes)'
      );
    });

    it('says first the one that was not started', () => {
      const running: Plan = { ...plan, id: 'p-2', state: 'running', startsAt: NOW - 5 * HOUR };
      const missed: Plan = { ...plan, state: 'waiting', startsAt: NOW - HOUR };
      const board = makeBoard({ plans: [running, missed] });
      expect(linksIn({ board }).plan?.text).toBe('Plan not started: rack r02 firmware (32 nodes)');
      expect(linksIn({ board }, { canRead: false }).plan?.text).toBe('Plan not started: 32 nodes');
    });

    it('is not there past 7 days, nor on a source that has no plans', () => {
      expect(linksIn(withPlan({ startsAt: NOW + 8 * 24 * HOUR })).plan).toBeUndefined();
      expect(linksIn(withPlan(), { canPlan: false }).plan).toBeUndefined();
    });
  });
});
