import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, DEFAULT_OPERATIONS } from '../../config';
import { readsAt } from '../../data/fixtures/snapshot';
import { parseMatchers, type AlertMatcher } from '../../data/matchers';
import type {
  Alert,
  Claim,
  ClusterEvent,
  Host,
  HostDetail,
  Silence,
  SlurmJob,
  Snapshot,
} from '../../data/model';
import { expand } from '../../data/nodeset';
import { SILENCE_UNTIL_MAINTENANCE_MS, hostMatcher } from '../../data/silences';
import { type Fact, factsOf, whoIsOn } from './facts';
import { itemOfHost, itemsOf } from './issues';
import {
  HOUR,
  MINUTE,
  NOW,
  errorEvent,
  maintenanceDetail,
  makeAlert,
  makeBoard,
  makeHost,
  makeHosts,
  makeItem,
  makeSnapshot,
  seededOps,
} from './fixtures/ops';
import { makeClaim } from './fixtures/stages';
import type { Signal } from '../../data/signals';

// NOW is 09:00 UTC.
const ZONE = 'UTC';

interface Case {
  hosts: Host[];
  alerts?: Alert[];
  events?: ClusterEvent[];
  silences?: Silence[];
  jobs?: SlurmJob[];
  claims?: Claim[];
  reads?: Snapshot['reads'];
  /** The alert that says a host is down; the default one when it is not set. */
  hostDown?: AlertMatcher[];
  /** The nodes in maintenance, with their detail. */
  maintenance?: Record<string, { since: number; by: string; reason: string }>;
}

/** The facts of the item that holds `node`, among the items of a snapshot by hand. */
function factsOn(node: string, c: Case, canRead = true): Fact[] {
  const maint = c.maintenance ?? {};
  const hosts = c.hosts.map((h) =>
    maint[h.name] === undefined
      ? h
      : { ...h, packs: { ...h.packs, supervision: 'maintenance' as const } }
  );
  const details = new Map<string, HostDetail>(
    hosts
      .filter((h) => maint[h.name] !== undefined)
      .map((h) => [h.name, maintenanceDetail(h, maint[h.name])])
  );
  const board = makeBoard({ claims: c.claims ?? [] });
  const snapshot = makeSnapshot({
    hosts,
    alerts: c.alerts ?? [],
    events: c.events ?? [],
    silences: c.silences ?? [],
    jobs: { running: c.jobs ?? [], pending: [] },
    ...(c.reads && { reads: c.reads }),
    board,
  });
  const items = itemsOf(
    snapshot,
    board,
    details,
    DEFAULT_OPERATIONS,
    c.hostDown ?? DEFAULT_CONFIG.alerts.hostDown
  );
  return factsOf(itemOfHost(items, node)!, snapshot, items, board, canRead, ZONE);
}

const texts = (facts: Fact[]) => facts.map((f) => [f.kind, f.text]);
const ofKind = (facts: Fact[], kind: Fact['kind']) =>
  facts.filter((f) => f.kind === kind).map((f) => f.text);

/** `hosts`, the nodes of `nodeset` bent by `over`. */
function bend(hosts: Host[], nodeset: string, over: Partial<Host>): Host[] {
  const bent = new Set(expand(nodeset));
  return hosts.map((h) => (bent.has(h.name) ? { ...h, ...over } : h));
}

// A node whose kernel log fills with errors: latched, its dmesg check failing.
const KERNEL: Partial<Host> = {
  latched: true,
  failed: ['ssh_check_dmesg_errors'],
  packs: { supervision: 'error', operation: 'ok', slurm: 'ok' },
};

const loads = (nodes: string[], since = NOW - MINUTE) =>
  nodes.map((host) => makeAlert({ name: 'NodeHighLoad', host, since }));

const job = (id: number, user: string, nodes: string): SlurmJob => ({
  id,
  name: `job-${id}`,
  user,
  account: 'physics',
  partition: 'cpu',
  nodes,
  cpus: 64,
  start: NOW - HOUR,
  submit: NOW - 2 * HOUR,
  reason: '',
});

/** akim's silence on these hosts until 15:00, as BBUI writes its host matcher. */
const silenceOn = (hosts: string[], over: Partial<Silence> = {}): Silence => ({
  id: 's-1',
  matchers: [hostMatcher(hosts)],
  createdBy: 'akim',
  comment: 'chrony rework',
  startsAt: NOW - HOUR,
  endsAt: NOW + 6 * HOUR,
  state: 'active',
  ...over,
});

/**
 * Rack r10 as the simulator lays it out: c[301-304] fail dmesg from 08:48 to 08:51, drained by
 * on_fail, six jobs on them, under akim's silence. c017, in no rack here, has failed dmesg for
 * 3 h, and mlefevre is on it.
 */
function rackCase(): Case & Required<Pick<Case, 'events' | 'claims'>> {
  const compute: Partial<Host> = { hw: 'hw_supermicro_as2125', partitions: ['cpu', 'preempt'] };
  const r10 = makeHosts('c[289-320]', { rack: 'r10', ...compute });
  return {
    hosts: [
      makeHost('c017', { ...compute, ...KERNEL }),
      ...bend(r10, 'c[301-304]', {
        ...KERNEL,
        slurm: 'drain',
        slurmReason: 'supervision: ssh_check_dmesg_errors',
        slurmReasonAt: NOW - 8 * MINUTE,
      }),
    ],
    events: [
      errorEvent('c017', NOW - 3 * HOUR, ['ssh_check_dmesg_errors']),
      ...expand('c[301-304]').map((n, i) =>
        errorEvent(n, NOW - (12 - i) * MINUTE, ['ssh_check_dmesg_errors'])
      ),
    ],
    claims: [makeClaim('c-1', ['c017'], 'mlefevre', NOW - 2 * HOUR)],
    jobs: [
      job(1, 'alice', 'c301'),
      job(2, 'alice', 'c302'),
      job(3, 'bob', 'c[303-304]'),
      // Half on the item's nodes: it runs on them.
      job(4, 'carol', 'c[300-301]'),
      job(5, 'dave', 'c304'),
      job(6, 'bob', 'c302'),
      // Elsewhere in the rack.
      job(7, 'erin', 'c290'),
    ],
    silences: [silenceOn(expand('c[301-304]'))],
  };
}

describe('factsOf', () => {
  it('the facts of c[301-304], in their order: where, when, Slurm, also, elsewhere, silences', () => {
    expect(texts(factsOn('c302', rackCase()))).toEqual([
      ['where', 'Rack r10: 4 of 32 nodes'],
      ['where', 'Groups fn_compute, hw_supermicro_as2125'],
      ['when', 'Started within 3 min of each other'],
      ['slurm', 'Partitions cpu, preempt'],
      ['slurm', '6 running jobs, 4 users'],
      ['also', 'Also on these nodes: Slurm drained (4)'],
      ['elsewhere', 'Kernel errors (dmesg) also on c017, for 3 h, assigned to mlefevre'],
      ['silence', 'Silenced until 15:00 UTC by akim: chrony rework'],
    ]);
  });

  it('names the racks of the nodes, and a group only when every node is in it', () => {
    const hosts = [
      ...makeHosts('c[129-160]', { rack: 'r05' }),
      ...makeHosts('c[161-192]', { rack: 'r06', hw: 'hw_other' }),
    ];
    expect(
      ofKind(factsOn('c160', { hosts, alerts: loads(expand('c[155-165]')) }), 'where')
    ).toEqual(['Racks r05, r06: 11 of 64 nodes', 'Group fn_compute']);
    // In no rack, and no group in common.
    const apart = [makeHost('c001'), makeHost('login1', { group: 'fn_login', hw: 'hw_dell_r660' })];
    expect(
      ofKind(factsOn('c001', { hosts: apart, alerts: loads(['c001', 'login1']) }), 'where')
    ).toEqual([]);
  });

  it('two nodes with no hardware share none, and one with no rack is in none', () => {
    const where = (hosts: Host[]) =>
      ofKind(factsOn('c001', { hosts, alerts: loads(['c001', 'c002']) }), 'where');
    expect(where(makeHosts('c[001-002]', { rack: null, hw: null }))).toEqual(['Group fn_compute']);
    expect(where([makeHost('c001', { rack: 'r01' }), makeHost('c002', { hw: null })])).toEqual([
      'Rack r01: 1 of 1 nodes',
      'Group fn_compute',
    ]);
  });

  it('says how far apart the nodes started; nothing on one node, or with no time of their own', () => {
    const snapshot = makeSnapshot({ hosts: makeHosts('c[001-002]') });
    const when = (item: ReturnType<typeof makeItem>) =>
      ofKind(factsOf(item, snapshot, [item], makeBoard(), true, ZONE), 'when');
    const apart = (first: number, second: number) => {
      const item = makeItem({ hosts: ['c001', 'c002'], start: Math.min(first, second) });
      const times = [first, second];
      const signals = new Map(
        [...item.signals].map(([host, s], i): [string, Signal] => [host, { ...s, at: times[i] }])
      );
      return when({ ...item, signals });
    };
    expect(apart(NOW, NOW)).toEqual(['Started at the same time']);
    // "Within": rounded up to the minute, so it holds.
    expect(apart(NOW, NOW + 30_000)).toEqual(['Started within 1 min of each other']);
    expect(apart(NOW + 3 * MINUTE, NOW)).toEqual(['Started within 3 min of each other']);
    expect(apart(NOW, NOW + 3 * MINUTE + 1000)).toEqual(['Started within 4 min of each other']);
    expect(apart(NOW - (2 * HOUR + 10 * MINUTE), NOW)).toEqual(['Started over 2 h 10']);
    // Older than the signal that names it, an alert about an old drain: the header has its age.
    const { signals } = makeItem({ hosts: ['c001', 'c002'], start: NOW });
    expect(when(makeItem({ hosts: ['c001', 'c002'], start: NOW - HOUR, signals }))).toEqual([]);
    expect(when(makeItem({ hosts: ['c001'] }))).toEqual([]);
    expect(when(makeItem({ hosts: ['c001', 'c002'], start: NOW, startIsFallback: true }))).toEqual(
      []
    );
  });

  it('spreads over the nodes with a time of their own, never over a stand-in one', () => {
    const hosts = ['c001', 'c002', 'c003'].map((name) => makeHost(name, KERNEL));
    // c003's check fails with no Error event naming it, and nobody saw it yet: it stands at NOW,
    // within the window of c001's, so in its item.
    const events = [
      errorEvent('c001', NOW - 3 * MINUTE, ['ssh_check_dmesg_errors']),
      errorEvent('c002', NOW - MINUTE, ['ssh_check_dmesg_errors']),
    ];
    expect(ofKind(factsOn('c003', { hosts, events }), 'when')).toEqual([
      'Started within 2 min of each other',
    ]);
    // One node with a time of its own: nothing to compare it with.
    expect(ofKind(factsOn('c003', { hosts, events: events.slice(0, 1) }), 'when')).toEqual([]);
  });

  it('names the partitions every node is in, and the running jobs on the nodes with their users', () => {
    const slurm = (partitions: [string[], string[]], jobs: SlurmJob[] = []) =>
      ofKind(
        factsOn('c001', {
          hosts: [
            makeHost('c001', { partitions: partitions[0] }),
            makeHost('c002', { partitions: partitions[1] }),
          ],
          alerts: loads(['c001', 'c002']),
          jobs,
        }),
        'slurm'
      );
    expect(
      slurm(
        [
          ['cpu', 'debug', 'preempt'],
          ['preempt', 'cpu'],
        ],
        [job(1, 'alice', 'c[001-002]')]
      )
    ).toEqual(['Partitions cpu, preempt', '1 running job, 1 user']);
    expect(
      slurm([
        ['cpu', 'debug'],
        ['cpu', 'interactive'],
      ])
    ).toEqual(['Partition cpu', 'No running job']);
    expect(slurm([['cpu'], ['gpu']])).toEqual(['No running job']);
    // Not a Slurm node: nothing to say of Slurm.
    const service = makeHost('svc1', { group: 'fn_service', slurm: null, partitions: [] });
    expect(ofKind(factsOn('svc1', { hosts: [service], alerts: loads(['svc1']) }), 'slurm')).toEqual(
      []
    );
  });

  it('the same cause elsewhere, with its holder', () => {
    const c = rackCase();
    c.hosts.push(
      makeHost('c050', KERNEL),
      makeHost('c060', KERNEL),
      makeHost('c061', KERNEL),
      // Its check fails with no Error event naming it, and nobody saw it yet: no time of its own.
      makeHost('c070', KERNEL),
      // The same words, another cause.
      makeHost('c080', {
        slurm: 'drain',
        slurmReason: 'supervision: ssh_check_dmesg_errors',
        slurmReasonAt: NOW,
      })
    );
    c.events.push(
      errorEvent('c050', NOW - HOUR, ['ssh_check_dmesg_errors']),
      errorEvent('c060', NOW - 2 * HOUR, ['ssh_check_dmesg_errors']),
      errorEvent('c061', NOW - 2 * HOUR, ['ssh_check_dmesg_errors'])
    );
    // jdoe reads it.
    c.claims.push(makeClaim('c-2', ['c060'], 'jdoe'), makeClaim('c-3', ['c061'], 'alice'));
    expect(ofKind(factsOn('c301', c), 'elsewhere')).toEqual([
      'Kernel errors (dmesg) also on c017, for 3 h, assigned to mlefevre',
      'Kernel errors (dmesg) also on c[060-061], for 2 h, assigned to alice and you',
      'Kernel errors (dmesg) also on c050, for 1 h, unassigned',
      'Kernel errors (dmesg) also on c070, unassigned',
    ]);
    // From c017's side, c[301-304] is one of the others, and c017 is not.
    const fromC017 = ofKind(factsOn('c017', c), 'elsewhere');
    expect(fromC017).toContain('Kernel errors (dmesg) also on c[301-304], for 12 min, unassigned');
    expect(fromC017.filter((text) => text.includes(' c017,'))).toEqual([]);
  });

  it('names a shared cause by its label, never by the rack that names the other item', () => {
    const r05 = expand('c[129-160]');
    const down = {
      hosts: [makeHost('c017'), ...makeHosts('c[129-160]', { rack: 'r05' })],
      alerts: [
        makeAlert({ name: 'NodeDown', severity: 'critical', host: 'c017', since: NOW - HOUR }),
        ...r05.map((host) =>
          makeAlert({ name: 'NodeDown', severity: 'critical', host, since: NOW - 10 * MINUTE })
        ),
      ],
    };
    // The other item is "Rack r05 is down".
    for (const canRead of [true, false]) {
      expect(ofKind(factsOn('c017', down, canRead), 'elsewhere')).toEqual([
        'Node down also on c[129-160], for 10 min, unassigned',
      ]);
    }
    // "Slurm: down, cable cut in rack r05", "Slurm: down in rack r05" for a viewer.
    const cut = (at: number): Partial<Host> => ({
      slurm: 'down',
      slurmReason: 'cable cut',
      slurmReasonAt: at,
    });
    const slurm = {
      hosts: [
        makeHost('c017', cut(NOW - HOUR)),
        ...makeHosts('c[129-160]', { rack: 'r05', ...cut(NOW - 10 * MINUTE) }),
      ],
    };
    expect(ofKind(factsOn('c017', slurm), 'elsewhere')).toEqual([
      'Slurm: down, cable cut also on c[129-160], for 10 min, unassigned',
    ]);
    expect(ofKind(factsOn('c017', slurm, false), 'elsewhere')).toEqual([
      'Slurm: down also on c[129-160], for 10 min, unassigned',
    ]);
  });

  it('a node down and the same alert for another job are not the same cause', () => {
    const target = (host: string, job: string, since: number) =>
      makeAlert({
        name: 'TargetDown',
        host,
        since,
        labels: { alertname: 'TargetDown', host, job },
      });
    const c = {
      hosts: makeHosts('c[001-003]'),
      alerts: [
        target('c001', 'hpc_node', NOW - 2 * HOUR),
        target('c002', 'ipmi', NOW - HOUR),
        target('c003', 'hpc_node', NOW - HOUR),
      ],
      hostDown: parseMatchers('alertname="TargetDown", job=~".+_node"')!,
    };
    expect(ofKind(factsOn('c001', c), 'elsewhere')).toEqual([
      'Node down also on c003, for 1 h, unassigned',
    ]);
    expect(ofKind(factsOn('c002', c), 'elsewhere')).toEqual([]);
  });

  it('nodes down under two names are down elsewhere, whatever the name', () => {
    const down = (name: string, host: string, since: number) => makeAlert({ name, host, since });
    const c = {
      hosts: makeHosts('c[001-002]'),
      alerts: [
        down('HostInstanceDown', 'c001', NOW - 2 * HOUR),
        down('DemoHostDown', 'c002', NOW - HOUR),
      ],
      hostDown: parseMatchers('alertname=~"HostInstanceDown|DemoHostDown"')!,
    };
    expect(ofKind(factsOn('c001', c), 'elsewhere')).toEqual([
      'Node down also on c002, for 1 h, unassigned',
    ]);
  });

  it('a whole rack and the nodes elsewhere each name the other', () => {
    const hosts = [
      ...makeHosts('c[129-160]', { rack: 'r05' }),
      ...makeHosts('c[161-163]', { rack: null }),
    ];
    const down = (h: Host) =>
      makeAlert({
        name: 'NodeDown',
        severity: 'critical',
        host: h.name,
        since: NOW - 10 * MINUTE,
      });
    const c: Case = { hosts, alerts: hosts.map(down) };
    expect(ofKind(factsOn('c129', c), 'elsewhere')).toEqual([
      'Node down also on c[161-163], for 10 min, unassigned',
    ]);
    expect(ofKind(factsOn('c161', c), 'elsewhere')).toEqual([
      'Node down also on c[129-160], for 10 min, unassigned',
    ]);
  });

  it('does not say that nobody is on a node before the store has answered', () => {
    const c: Case = {
      hosts: bend(makeHosts('c[016-017]'), 'c[016-017]', KERNEL),
      events: [
        errorEvent('c016', NOW - 3 * HOUR, ['ssh_check_dmesg_errors']),
        errorEvent('c017', NOW - HOUR, ['ssh_check_dmesg_errors']),
      ],
      reads: { ...readsAt(NOW), board: { asOf: null, failure: null } },
    };
    expect(ofKind(factsOn('c016', c), 'elsewhere')).toEqual([
      'Kernel errors (dmesg) also on c017, for 1 h',
    ]);
  });

  it('does not say that no job runs on a draining node, only that none is listed', () => {
    // Slurm says that jobs still run on c002.
    const hosts = [makeHost('c001'), makeHost('c002', { slurm: 'drain', draining: true })];
    const said = (jobs: SlurmJob[]) =>
      ofKind(factsOn('c001', { hosts, alerts: loads(['c001', 'c002']), jobs }), 'slurm').at(-1);
    expect(said([])).toBe('No job listed');
    expect(said([job(1, 'alice', 'c001')])).toBe('1 running job, 1 user');
  });

  it("does not take a node for a draining one on Slurm's old data", () => {
    const packs = { supervision: 'ok', operation: 'ok', slurm: 'unknown' } as const;
    const hosts = [makeHost('c001'), makeHost('c002', { slurm: 'drain', draining: true, packs })];
    const c: Case = { hosts, alerts: loads(['c001', 'c002']) };
    expect(ofKind(factsOn('c001', c), 'slurm').at(-1)).toBe('No running job');
  });

  it('says nothing of the jobs before Slurm has given any', () => {
    const c: Case = { hosts: makeHosts('c[001-002]'), alerts: loads(['c001', 'c002']) };
    const slurm = ofKind(factsOn('c001', c), 'slurm');
    expect(slurm.at(-1)).toBe('No running job');
    const unread = { ...c, reads: { ...readsAt(NOW), jobs: { asOf: null, failure: null } } };
    expect(ofKind(factsOn('c001', unread), 'slurm')).toEqual(slurm.slice(0, -1));
  });

  it('a maintenance nobody claims reads as in its Who column: started by whoever started it', () => {
    const dimm = (since: number) => ({ since, by: 'jdoe', reason: 'DIMM B2 swap' });
    const c: Case = {
      hosts: makeHosts('c[211-214]'),
      maintenance: {
        c211: dimm(NOW - 3 * HOUR),
        c212: dimm(NOW - 3 * HOUR),
        c213: dimm(NOW - HOUR),
        c214: dimm(NOW - HOUR),
      },
      // jdoe reads it, and holds the first two.
      claims: [makeClaim('c-1', ['c211', 'c212'], 'jdoe')],
    };
    expect(ofKind(factsOn('c211', c), 'elsewhere')).toEqual([
      'DIMM B2 swap also on c[213-214], for 1 h, started by jdoe',
    ]);
    expect(ofKind(factsOn('c213', c), 'elsewhere')).toEqual([
      'DIMM B2 swap also on c[211-212], for 3 h, assigned to you',
    ]);
    expect(ofKind(factsOn('c211', c, false), 'elsewhere')).toEqual([
      'In maintenance also on c[213-214], for 1 h, started by jdoe',
    ]);
  });

  it('never says that nobody is on a maintenance whose hosts are not read, as its Who column', () => {
    const maintenance = { since: NOW, by: '', reason: '' };
    const item = makeItem({ hosts: ['c211', 'c212'], kind: 'maintenance', maintenance });
    const on = (claims: Claim[]) => whoIsOn(item, makeBoard({ claims }), readsAt(NOW));
    expect(on([])).toBeNull();
    expect(on([makeClaim('c-1', ['c211'], 'alice')])).toBe('assigned to alice');
  });

  it("a viewer's facts hold no free text: the other item by its public title, a silence with no author and no comment", () => {
    const drained = (since: number): Partial<Host> => ({
      slurm: 'drain',
      slurmReason: '[alice] IB link flapping',
      slurmReasonAt: since,
    });
    const c: Case = {
      hosts: [
        makeHost('c098', drained(NOW - 26 * HOUR)),
        ...makeHosts('c[301-302]', drained(NOW - 10 * MINUTE)),
      ],
      claims: [makeClaim('c-1', ['c098'], 'alice', NOW - 3 * HOUR)],
      silences: [silenceOn(['c301', 'c302'])],
    };
    expect(
      texts(factsOn('c301', c)).filter(([kind]) => kind === 'elsewhere' || kind === 'silence')
    ).toEqual([
      [
        'elsewhere',
        'Slurm: drained, IB link flapping also on c098, for 1 d 2 h, assigned to alice',
      ],
      ['silence', 'Silenced until 15:00 UTC by akim: chrony rework'],
    ]);
    // As a viewer's snapshot has it.
    const unsigned = silenceOn(['c301', 'c302'], { createdBy: null, comment: null });
    const viewer = factsOn('c301', { ...c, silences: [unsigned] }, false);
    expect(texts(viewer).filter(([kind]) => kind === 'elsewhere' || kind === 'silence')).toEqual([
      ['elsewhere', 'Slurm: drained also on c098, for 1 d 2 h, assigned to alice'],
      ['silence', 'Silenced until 15:00 UTC'],
    ]);
    for (const fact of viewer) expect(JSON.stringify(fact)).not.toMatch(/IB link|chrony|akim/);
  });

  it('the silence of the demo, with its comment', () => {
    const { snapshot, board, details } = seededOps();
    const items = itemsOf(
      snapshot,
      board,
      details,
      DEFAULT_OPERATIONS,
      DEFAULT_CONFIG.alerts.hostDown
    );
    const svc4 = itemOfHost(items, 'svc4')!;
    const silences = factsOf(svc4, snapshot, items, board, true, ZONE).filter(
      (f) => f.kind === 'silence'
    );
    expect(silences.map((f) => f.text)).toEqual([
      'Silenced until 13:00 UTC by akim: chrony rework on svc4',
    ]);
    // The silence itself, for Expire…, and the same end as the row's "Silenced until".
    const [fact] = silences;
    expect(fact.silence).toBe(snapshot.silences.find((s) => s.comment === 'chrony rework on svc4'));
    expect(fact.silence!.endsAt).toBe(svc4.silencedUntil);
  });

  it('a silence on some of the nodes names them; one that ended, one to come and one on no node are no fact', () => {
    const highLoad = { name: 'alertname', value: 'NodeHighLoad', isRegex: false, isEqual: true };
    const silences = [
      silenceOn(['c301', 'c399'], { id: 's-part' }),
      silenceOn(expand('c[301-304]'), { id: 's-done', state: 'expired', endsAt: NOW - HOUR }),
      silenceOn(expand('c[301-304]'), { id: 's-later', state: 'pending', startsAt: NOW + HOUR }),
      silenceOn(expand('c[301-304]'), { id: 's-any', matchers: [highLoad] }),
    ];
    const facts = factsOn('c301', {
      hosts: makeHosts('c[301-304]'),
      alerts: loads(expand('c[301-304]')),
      silences,
    });
    expect(facts.filter((f) => f.kind === 'silence').map((f) => [f.text, f.silence!.id])).toEqual([
      ['Silenced on c301 until 15:00 UTC by akim: chrony rework', 's-part'],
    ]);
  });

  it('a silence until the maintenance ends reads its 7-day end', () => {
    const { snapshot, board, details } = seededOps();
    const until = silenceOn(expand('c[211-212]'), {
      id: 's-maint',
      createdBy: 'jdoe',
      comment: 'DIMM B2 swap',
      startsAt: NOW,
      endsAt: NOW + SILENCE_UNTIL_MAINTENANCE_MS,
    });
    const withIt = { ...snapshot, silences: [...snapshot.silences, until] };
    const items = itemsOf(
      withIt,
      board,
      details,
      DEFAULT_OPERATIONS,
      DEFAULT_CONFIG.alerts.hostDown
    );
    const facts = factsOf(itemOfHost(items, 'c211')!, withIt, items, board, true, ZONE);
    expect(ofKind(facts, 'silence')).toEqual([
      'Silenced until 18 Dec 09:00 UTC by jdoe: DIMM B2 swap',
    ]);
  });
});
