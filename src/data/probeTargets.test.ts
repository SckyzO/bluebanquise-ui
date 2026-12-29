import { describe, expect, it } from 'vitest';
import { createSimulatorSource } from '../sim';
import type { Host, ProbeGroup } from './model';
import {
  notCheckedIn,
  reachOf,
  reachText,
  setterTexts,
  settersOf,
  siteGroup,
  siteGroups,
  type Reach,
  type Setter,
} from './probeTargets';

const source = createSimulatorSource();
const { hosts } = source.getSnapshot();
const demo = await source.queryProbeGroups();

const names = (prefix: string) => hosts.filter((h) => h.name.startsWith(prefix)).map((h) => h.name);

const demoGroup = (name: string) => {
  const at = demo.findIndex((g) => g.name === name);
  if (at < 0) throw new Error(`The demo has no group ${name}`);
  return { group: name, hosts: demo[at].hosts, at };
};

const host = (name: string, over: Partial<Host> = {}): Host => ({
  ...hosts[0],
  name,
  group: 'fn_compute',
  hw: null,
  os: null,
  rack: null,
  rackGroup: null,
  slurm: 'idle',
  ...over,
});
const login = (name: string) => host(name, { group: 'fn_login', slurm: null });

const group = (name: string, list: string[], over: Partial<ProbeGroup> = {}): ProbeGroup => ({
  name,
  kind: 'custom',
  hosts: list,
  probes: [],
  driftCheck: null,
  onFail: null,
  sshUser: null,
  ...over,
});

const DRAIN = 'scontrol update nodename=$SUPERVISION_HOST state=drain';
const drains = (name: string, list: string[]) => group(name, list, { onFail: DRAIN });
const mails = (name: string, list: string[]) => group(name, list, { onFail: 'mail root' });
const sets = (name: string, list: string[], args = '') =>
  group(name, list, { probes: [{ id: 'ssh_check_fs_usage', args }] });

describe('siteGroups', () => {
  const inventory = [
    host('c1', { group: 'fn_compute', hw: 'hw_b', os: 'os_rocky9' }),
    host('a1', { group: 'fn_admin', hw: 'hw_a', os: 'os_rocky9' }),
  ];

  it('gives the groups of Supervision in the order written, then those with no block', () => {
    const rack = group('rack_g03', ['c1']);
    const compute = group('fn_compute', ['c1']);
    expect(siteGroups(inventory, [rack, compute])).toEqual([
      { name: 'rack_g03', hosts: ['c1'], block: rack },
      { name: 'fn_compute', hosts: ['c1'], block: compute },
      { name: 'fn_admin', hosts: ['a1'], block: 'none' },
      { name: 'hw_a', hosts: ['a1'], block: 'none' },
      { name: 'hw_b', hosts: ['c1'], block: 'none' },
      { name: 'os_rocky9', hosts: ['c1', 'a1'], block: 'none' },
    ]);
  });

  it('cannot say what a group sets when the site does not give its groups', () => {
    const list = siteGroups(inventory, null);
    expect(list.map((g) => g.name)).toEqual([
      'fn_admin',
      'fn_compute',
      'hw_a',
      'hw_b',
      'os_rocky9',
    ]);
    expect(list.every((g) => g.block === null)).toBe(true);
  });

  it('gives the racks last, each a group of the inventory', () => {
    const racked = [
      host('c2', { rack: 'r06', rackGroup: 'rack_r06' }),
      host('c1', { rack: '5', rackGroup: 'rack5' }),
      host('c3', { rack: '5', rackGroup: 'rack5' }),
      host('g1', { group: 'fn_gpu', rack: 'g03', rackGroup: 'rack_g03', os: 'os_rocky9' }),
      host('m1', { group: 'fn_gpu' }),
    ];
    // One with a block is where Supervision writes it, once, with its block.
    const written = group('rack_g03', ['g1']);
    expect(siteGroups(racked, [written])).toEqual([
      { name: 'rack_g03', hosts: ['g1'], block: written },
      { name: 'fn_compute', hosts: ['c2', 'c1', 'c3'], block: 'none' },
      { name: 'fn_gpu', hosts: ['g1', 'm1'], block: 'none' },
      { name: 'os_rocky9', hosts: ['g1'], block: 'none' },
      { name: 'rack5', hosts: ['c1', 'c3'], block: 'none' },
      { name: 'rack_r06', hosts: ['c2'], block: 'none' },
    ]);
    expect(siteGroups(racked, null).at(-1)).toEqual({
      name: 'rack_r06',
      hosts: ['c2'],
      block: null,
    });
  });
});

describe('siteGroup', () => {
  const inventory = [host('c1'), login('login1')];

  it('finds a group of the list, and none that nobody knows', () => {
    const list = siteGroups(inventory, []);
    expect(siteGroup('fn_login', list, inventory)).toEqual({
      name: 'fn_login',
      hosts: ['login1'],
      block: 'none',
    });
    expect(siteGroup('gpu_old', list, inventory)).toBeNull();
  });

  it('gives every host for all, which Ansible has everywhere', () => {
    expect(siteGroup('all', siteGroups(inventory, []), inventory)).toEqual({
      name: 'all',
      hosts: ['c1', 'login1'],
      block: 'none',
    });
    expect(siteGroup('all', siteGroups(inventory, null), inventory)?.block).toBeNull();
  });

  it('keeps the block of all when Supervision has one', () => {
    const all = group('all', ['c1']);
    expect(siteGroup('all', siteGroups(inventory, [all]), inventory)?.block).toBe(all);
  });
});

describe('reachOf', () => {
  const two = [host('c1'), host('c2'), login('login1')];

  it('tells the Slurm nodes and who drains them, each host once', () => {
    const groups = [drains('fn_compute', ['c1', 'c2']), group('fn_login', ['login1'])];
    expect(reachOf(['c1', 'login1', 'c1'], two, groups, true)).toEqual({
      hosts: ['c1', 'login1'],
      nodes: ['c1'],
      missing: [],
      drained: { hosts: ['c1'], by: ['fn_compute'], unread: [] },
    });
  });

  it('takes the on_fail of the last group of a host that sets one', () => {
    const groups = [
      drains('fn_gpu', ['c1', 'c2']),
      mails('rack_a', ['c1']),
      group('rack_b', ['c2']),
    ];
    expect(reachOf(['c1', 'c2'], two, groups, true).drained).toEqual({
      hosts: ['c2'],
      by: ['fn_gpu'],
      unread: ['rack_a'],
    });
  });

  it('names the groups whose command it cannot read, in the order written', () => {
    const groups = [mails('rack_b', ['c2']), mails('rack_a', ['c1'])];
    expect(reachOf(['c1', 'c2'], two, groups, true).drained).toEqual({
      hosts: [],
      by: [],
      unread: ['rack_b', 'rack_a'],
    });
  });

  it('has no command to read on a node with none, or on a host that is no node', () => {
    const groups = [group('fn_compute', ['c1']), mails('fn_login', ['login1'])];
    expect(reachOf(['c1', 'login1'], two, groups, true).drained?.unread).toEqual([]);
  });

  it('names the groups that drain in the order written, not in that of the hosts', () => {
    const groups = [drains('fn_b', ['c2']), drains('fn_a', ['c1'])];
    expect(reachOf(['c1', 'c2'], two, groups, true).drained?.by).toEqual(['fn_b', 'fn_a']);
  });

  it('drains no host that is not a Slurm node', () => {
    const groups = [drains('fn_login', ['login1'])];
    expect(reachOf(['login1'], two, groups, true)).toEqual({
      hosts: ['login1'],
      nodes: [],
      missing: [],
      drained: { hosts: [], by: [], unread: [] },
    });
  });

  it('cannot say what is drained when the site does not give its groups', () => {
    expect(reachOf(['c1'], two, null, true)).toEqual({
      hosts: ['c1'],
      nodes: ['c1'],
      missing: [],
      drained: null,
    });
    // No Slurm node, so nothing to drain, whatever the groups say.
    expect(reachOf(['login1'], two, null, true).drained).toEqual({
      hosts: [],
      by: [],
      unread: [],
    });
  });

  // Before the Slurm pack has answered, or on a site without it.
  describe('when no Slurm node is known', () => {
    const unread = two.map((h) => ({ ...h, slurm: null }));
    const NONE = { hosts: [], by: [], unread: [] };

    it.each<[string, ProbeGroup[] | null]>([
      ['a group drains them', [drains('fn_compute', ['c1'])]],
      ['a group runs a command of its own', [mails('fn_compute', ['c1'])]],
      ['the site does not give its groups', null],
    ])('cannot say what is drained when %s', (_, groups) => {
      expect(reachOf(['c1', 'login1'], unread, groups, false)).toEqual({
        hosts: ['c1', 'login1'],
        missing: [],
        nodes: null,
        drained: null,
      });
    });

    it('knows that nothing is drained where no on_fail applies', () => {
      const elsewhere = drains('fn_gpu', ['g1']);
      const emptied = [drains('fn_compute', ['c1']), group('rack_a', ['c1'], { onFail: ' ' })];
      for (const groups of [[], [group('fn_compute', ['c1'])], [elsewhere], emptied]) {
        expect(reachOf(['c1'], unread, groups, false)).toEqual({
          hosts: ['c1'],
          missing: [],
          nodes: null,
          drained: NONE,
        });
      }
    });

    it('says it of the listed hosts only', () => {
      const groups = [drains('fn_gpu', ['c9'])];
      expect(reachOf(['c1', 'c9'], unread, groups, false)).toEqual({
        hosts: ['c1', 'c9'],
        missing: ['c9'],
        nodes: null,
        drained: NONE,
      });
      expect(reachOf(['c8', 'c9'], unread, [], false).drained).toBeNull();
    });
  });

  it('keeps what it knows of the others when the list lacks a host', () => {
    expect(reachOf(['c1', 'c9'], two, [drains('fn_compute', ['c1', 'c9'])], true)).toEqual({
      hosts: ['c1', 'c9'],
      missing: ['c9'],
      nodes: ['c1'],
      drained: { hosts: ['c1'], by: ['fn_compute'], unread: [] },
    });
  });

  it('cannot say anything when the list lacks every host', () => {
    expect(reachOf(['c8', 'c9'], two, [], true)).toEqual({
      hosts: ['c8', 'c9'],
      missing: ['c8', 'c9'],
      nodes: null,
      drained: null,
    });
  });

  it('lets an empty on_fail override, and takes it for no command', () => {
    const groups = [drains('fn_compute', ['c1']), group('rack_a', ['c1'], { onFail: '' })];
    expect(reachOf(['c1'], two, groups, true).drained).toEqual({
      hosts: [],
      by: [],
      unread: [],
    });
  });

  it('reads the demo: every GPU node drains, no storage server does', () => {
    const gpus = demoGroup('fn_gpu').hosts;
    expect(reachOf(gpus, hosts, demo, true).drained).toEqual({
      hosts: gpus,
      by: ['fn_gpu'],
      unread: [],
    });
    expect(reachOf(names('io'), hosts, demo, true).nodes).toEqual([]);
  });
});

describe('settersOf', () => {
  const newBlock = (list: string[]) => [{ group: 'probes_x', hosts: list, at: Infinity }];

  it('finds the group of the demo that sets the probe on the chosen hosts, and loses', () => {
    expect(settersOf('ssh_check_fs_usage', newBlock(['io07', 'io08']), demo)).toEqual([
      {
        group: 'fn_storage',
        args: '/ 90',
        shared: ['io07', 'io08'],
        wins: [],
        loses: ['io07', 'io08'],
        total: 2,
      },
    ]);
  });

  it('finds the later group of the demo that wins on its hosts', () => {
    const setters = settersOf('ssh_check_fs_usage', [demoGroup('fn_gpu')], demo);
    expect(setters).toHaveLength(1);
    expect(setters[0].group).toBe('rack_g03');
    expect(setters[0].args).toBe('/ 95');
    expect(setters[0].shared).toHaveLength(16);
    expect(setters[0].wins).toEqual(setters[0].shared);
    expect(setters[0].loses).toEqual([]);
    expect(setters[0].total).toBe(demoGroup('fn_gpu').hosts.length);
  });

  it('gives all the others when none shares a host, the chosen group apart', () => {
    const compute = demoGroup('fn_compute');
    expect(settersOf('ssh_check_fs_mount', [compute], demo)).toEqual([
      {
        group: 'fn_login',
        args: '/scratch 10.20.5.1@o2ib:/scratch',
        shared: [],
        wins: [],
        loses: [],
        total: compute.hosts.length,
      },
    ]);
  });

  it('wins on a host only after every chosen group that holds it', () => {
    const groups = [
      group('first', ['c1', 'c2']),
      sets('middle', ['c1', 'c2', 'c3']),
      group('last', ['c2']),
    ];
    const chosen = [
      { group: 'first', hosts: ['c1', 'c2'], at: 0 },
      { group: 'last', hosts: ['c2'], at: 2 },
    ];
    expect(settersOf('ssh_check_fs_usage', chosen, groups)).toEqual([
      {
        group: 'middle',
        args: '',
        shared: ['c1', 'c2'],
        wins: ['c1'],
        loses: ['c2'],
        total: 2,
      },
    ]);
  });

  it('gives a host to the last of the later groups that set the probe on it', () => {
    const groups = [
      group('mine', ['c1', 'c2']),
      sets('middle', ['c1', 'c2']),
      sets('last', ['c2']),
    ];
    const [middle, last] = settersOf(
      'ssh_check_fs_usage',
      [{ group: 'mine', hosts: ['c1', 'c2'], at: 0 }],
      groups
    );
    expect(middle).toMatchObject({ group: 'middle', wins: ['c1'], loses: [] });
    expect(last).toMatchObject({ group: 'last', wins: ['c2'], loses: [] });
  });

  // A (/ 90), mine, then C (/ 95) on n1 only.
  const around = [
    sets('a', ['n1', 'n2'], '/ 90'),
    group('mine', ['n1', 'n2']),
    sets('c', ['n1'], '/ 95'),
  ];
  const mine = [{ group: 'mine', hosts: ['n1', 'n2'], at: 1 }];

  it('says yours wins only where no later group sets the probe', () => {
    const setters = settersOf('ssh_check_fs_usage', mine, around);
    expect(setters.map((s) => [s.group, s.wins, s.loses])).toEqual([
      ['a', [], ['n2']],
      ['c', ['n1'], []],
    ]);
    expect(setterTexts(setters, '/ 80')).toEqual([
      'a sets this probe on them with / 90. Yours wins on 1 of those, because its lines come after.',
      'c sets this probe on 1 of them with / 95. It wins there, because its lines come after.',
    ]);
  });

  it('does not say yours wins on the hosts of the demo that a later group takes', () => {
    const setters = settersOf('ssh_check_fs_usage', [demoGroup('os_rocky9')], demo);
    const gpu = setters.find((s) => s.group === 'fn_gpu')!;
    const rack = setters.find((s) => s.group === 'rack_g03')!;
    expect(gpu.loses).toEqual(gpu.shared.filter((h) => !rack.shared.includes(h)));
    expect(gpu.loses.length).toBeLessThan(gpu.shared.length);
    expect(setterTexts([gpu], '/ 80')).toEqual([
      `fn_gpu sets this probe on ${gpu.shared.length} of them with / 90. Yours wins on ${gpu.loses.length} of those, because its lines come after.`,
    ]);
  });

  it('never names a chosen group', () => {
    const groups = [sets('a', ['c1']), sets('b', ['c1'])];
    const chosen = [
      { group: 'a', hosts: ['c1'], at: 0 },
      { group: 'b', hosts: ['c1'], at: 1 },
    ];
    expect(settersOf('ssh_check_fs_usage', chosen, groups)).toEqual([]);
  });
});

describe('reachText', () => {
  const of = (
    count: number,
    nodes: number,
    drained: number | null,
    by = ['fn_gpu'],
    unread: string[] = []
  ): Reach => {
    const list = Array.from({ length: count }, (_, i) => `n${i}`);
    return {
      hosts: list,
      missing: [],
      nodes: list.slice(0, nodes),
      drained:
        drained === null
          ? null
          : { hosts: list.slice(0, drained), by: drained > 0 ? by : [], unread },
    };
  };

  const nodesUnknown = (reach: Reach): Reach => ({ ...reach, nodes: null });

  it.each<[Reach, string]>([
    [
      of(64, 64, 64),
      'All of them are Slurm nodes, and fn_gpu drains a node on its first failed probe.',
    ],
    [
      of(64, 64, 64, ['fn_a', 'fn_b']),
      'All of them are Slurm nodes, and fn_a and fn_b drain a node on its first failed probe.',
    ],
    [
      of(64, 64, 64, ['fn_a', 'fn_b', 'fn_c']),
      'All of them are Slurm nodes, and fn_a, fn_b and fn_c drain a node on its first failed probe.',
    ],
    [
      of(64, 64, 64, ['fn_a', 'fn_b', 'fn_c', 'fn_d']),
      'All of them are Slurm nodes, and fn_a and 3 more groups drain a node on its first failed probe.',
    ],
    [of(1, 1, 1), 'It is a Slurm node, and fn_gpu drains it on its first failed probe.'],
    [
      of(64, 64, 12),
      'fn_gpu drains 12 of them on their first failed probe. A failed probe puts the others in error.',
    ],
    [
      of(14, 12, 12, ['fn_a', 'fn_b']),
      'fn_a and fn_b drain 12 of them on their first failed probe. A failed probe puts the others in error.',
    ],
    [
      of(4, 4, 1),
      'fn_gpu drains 1 of them on its first failed probe. A failed probe puts the others in error.',
    ],
    [of(4, 4, 0), 'No group drains them. A failed probe puts them in error.'],
    [of(4, 2, 0), 'No group drains them. A failed probe puts them in error.'],
    [of(1, 1, 0), 'No group drains it. A failed probe puts it in error.'],
    [
      of(4, 0, 0),
      'These hosts are not drained: they are not Slurm nodes. A failed probe puts them in error.',
    ],
    [
      of(1, 0, 0),
      'This host is not drained: it is not a Slurm node. A failed probe puts it in error.',
    ],
    [
      of(4, 4, 0, [], ['fn_x']),
      'BBUI sees no group that drains them. A failed probe puts them in error. fn_x runs a command of its own on a failure: BBUI cannot see whether it drains.',
    ],
    [
      of(1, 1, 0, [], ['fn_x', 'fn_y']),
      'BBUI sees no group that drains it. A failed probe puts it in error. fn_x and fn_y run commands of their own on a failure: BBUI cannot see whether they drain.',
    ],
    [
      of(64, 64, 12, ['fn_gpu'], ['fn_x']),
      'fn_gpu drains 12 of them on their first failed probe. A failed probe puts the others in error. fn_x runs a command of its own on a failure: BBUI cannot see whether it drains.',
    ],
    [of(4, 4, null), 'BBUI cannot see whether a failed probe drains these nodes.'],
    [of(1, 1, null), 'BBUI cannot see whether a failed probe drains this node.'],
    [
      { hosts: ['n0', 'n1'], missing: [], nodes: null, drained: null },
      'BBUI cannot see whether a failed probe drains these hosts.',
    ],
    [
      { hosts: ['n0'], missing: [], nodes: null, drained: null },
      'BBUI cannot see whether a failed probe drains this host.',
    ],
    [nodesUnknown(of(4, 0, 0)), 'No group drains them. A failed probe puts them in error.'],
    [nodesUnknown(of(1, 0, 0)), 'No group drains it. A failed probe puts it in error.'],
  ])('says it: %j', (reach, text) => {
    expect(reachText(reach)).toBe(text);
  });

  // The last `lacking` hosts are not in the list: the others are as `of` has them.
  const lacking = (count: number, others: Reach): Reach => {
    const missing = Array.from({ length: count }, (_, i) => `m${i}`);
    return { ...others, hosts: [...others.hosts, ...missing], missing };
  };
  const ONE = 'BBUI cannot see what a failure does to 1 of them: it is not in the host list.';
  const THREE = 'BBUI cannot see what a failure does to 3 of them: they are not in the host list.';

  // Several listed hosts beside the missing ones, then one.
  it.each<[Reach, string]>([
    [
      lacking(1, of(4, 0, 0)),
      `${ONE} The others are not drained: they are not Slurm nodes. A failed probe puts them in error.`,
    ],
    [
      lacking(3, of(4, 4, 0)),
      `${THREE} No group drains the others. A failed probe puts them in error.`,
    ],
    [
      lacking(1, of(4, 4, 0, [], ['fn_x'])),
      `${ONE} BBUI sees no group that drains the others. A failed probe puts them in error. fn_x runs a command of its own on a failure: BBUI cannot see whether it drains.`,
    ],
    [lacking(1, of(4, 4, 4)), `${ONE} fn_gpu drains the others on their first failed probe.`],
    [
      lacking(1, of(20, 20, 12, ['fn_a', 'fn_b'])),
      `${ONE} fn_a and fn_b drain 12 of the others on their first failed probe. A failed probe puts the rest in error.`,
    ],
    [
      lacking(3, of(4, 4, 1)),
      `${THREE} fn_gpu drains 1 of the others on its first failed probe. A failed probe puts the rest in error.`,
    ],
    [
      lacking(3, of(1, 0, 0)),
      `${THREE} The other one is not drained: it is not a Slurm node. A failed probe puts it in error.`,
    ],
    [
      lacking(1, of(1, 1, 0)),
      `${ONE} No group drains the other one. A failed probe puts it in error.`,
    ],
    [
      lacking(1, of(1, 1, 0, [], ['fn_x'])),
      `${ONE} BBUI sees no group that drains the other one. A failed probe puts it in error. fn_x runs a command of its own on a failure: BBUI cannot see whether it drains.`,
    ],
    [lacking(1, of(1, 1, 1)), `${ONE} fn_gpu drains the other one on its first failed probe.`],
    [lacking(1, of(4, 4, null)), 'BBUI cannot see whether a failed probe drains these nodes.'],
    [
      { hosts: ['m0'], missing: ['m0'], nodes: null, drained: null },
      'BBUI cannot see whether a failed probe drains this host.',
    ],
    [
      nodesUnknown(lacking(3, of(4, 0, 0))),
      `${THREE} No group drains the others. A failed probe puts them in error.`,
    ],
    [
      nodesUnknown(lacking(1, of(1, 0, 0))),
      `${ONE} No group drains the other one. A failed probe puts it in error.`,
    ],
  ])('says what it cannot see of the hosts the list lacks: %j', (reach, text) => {
    expect(reachText(reach)).toBe(text);
  });
});

describe('setterTexts', () => {
  const list = (count: number) => Array.from({ length: count }, (_, i) => `n${i}`);
  // Yours wins on the shared hosts it does not, unless `loses` says on how many.
  const setter = (
    shared: number,
    wins: number,
    total: number,
    args = '/ 90',
    loses = shared - wins
  ): Setter => ({
    group: 'fn_storage',
    args,
    shared: list(shared),
    wins: list(wins),
    loses: list(shared).slice(shared - loses),
    total,
  });

  it.each<[Setter, string, string]>([
    [
      setter(8, 0, 8),
      '/ 80',
      'fn_storage sets this probe on them with / 90. Yours wins, because its lines come after.',
    ],
    [
      setter(4, 0, 8, ''),
      '/ 80',
      'fn_storage sets this probe on 4 of them with no arguments. Yours wins, because its lines come after.',
    ],
    [
      setter(1, 0, 1),
      '/ 80',
      'fn_storage sets this probe on it with / 90. Yours wins, because its lines come after.',
    ],
    [
      setter(16, 16, 64, '/ 95'),
      '/ 80',
      'fn_storage sets this probe on 16 of them with / 95. It wins there, because its lines come after.',
    ],
    [
      setter(1, 1, 1),
      '/ 80',
      'fn_storage sets this probe on it with / 90. It wins there, because its lines come after.',
    ],
    [
      setter(16, 4, 16),
      '/ 80',
      'fn_storage sets this probe on them with / 90. It wins on 4 of those and yours on 12, by the order of their lines.',
    ],
    // A later group beats it on the hosts, so neither it nor yours wins there.
    [setter(8, 0, 8, '/ 90', 0), '/ 80', 'fn_storage sets this probe on them with / 90.'],
    [
      setter(8, 0, 8, '/ 90', 3),
      '/ 80',
      'fn_storage sets this probe on them with / 90. Yours wins on 3 of those, because its lines come after.',
    ],
    [setter(8, 0, 8), '/ 90', 'fn_storage sets this probe on them with the same arguments.'],
    [setter(8, 8, 8, ''), '', 'fn_storage sets this probe on them with the same arguments.'],
    [
      setter(0, 0, 8),
      '/ 90',
      'fn_storage sets this probe too, with the same arguments. No host is in both groups.',
    ],
    [
      setter(0, 0, 8),
      '/ 80',
      'fn_storage sets this probe too, with / 90. No host is in both groups.',
    ],
  ])('says it: %j, the form with "%s"', (one, args, text) => {
    expect(setterTexts([one], args)).toEqual([text]);
  });

  it('writes a sentence for each group that shares a host', () => {
    const other = { ...setter(2, 2, 8, '/ 95'), group: 'rack_g03' };
    expect(setterTexts([setter(8, 0, 8), other], '/ 80')).toEqual([
      'fn_storage sets this probe on them with / 90. Yours wins, because its lines come after.',
      'rack_g03 sets this probe on 2 of them with / 95. It wins there, because its lines come after.',
    ]);
  });

  it('writes one for all the groups when none shares a host', () => {
    // A group of no supervised host, as the demo has none.
    const chosen = [{ group: 'fn_new', hosts: [], at: Infinity }];
    expect(setterTexts(settersOf('ssh_check_dmesg_errors', chosen, demo), 'crit')).toEqual([
      'fn_compute and 5 more groups set this probe too. No host is in both.',
    ]);
  });

  it('counts the other group when two set the probe and none shares a host', () => {
    const other = { ...setter(0, 0, 8), group: 'rack_g03' };
    expect(setterTexts([{ ...setter(0, 0, 8), group: 'fn_login' }, other], '/ 80')).toEqual([
      'fn_login and 1 more group set this probe too. No host is in both.',
    ]);
  });

  it('speaks of yours, not of both, when several groups are chosen', () => {
    const one = { ...setter(0, 0, 8), group: 'fn_login' };
    expect(setterTexts([one], '/ 90', true)).toEqual([
      'fn_login sets this probe too, with the same arguments. It shares no host with yours.',
    ]);
    const others = ['rack_g03', 'rack_g04'].map((group) => ({ ...one, group }));
    expect(setterTexts([one, ...others], '/ 90', true)).toEqual([
      'fn_login and 2 more groups set this probe too. They share no host with yours.',
    ]);
  });

  it('writes nothing when nobody sets the probe', () => {
    expect(setterTexts([], '')).toEqual([]);
  });
});

describe('notCheckedIn', () => {
  const PROBE = 'check_prometheus@node_temperature';
  const blocks = (list: [string, string[]][]) =>
    list.map(([name, members]) => group(name, members, { probes: [{ id: PROBE, args: '' }] }));
  const silent = (...list: string[]) => list.map((name) => host(name, { notChecked: [PROBE] }));

  it('counts the hosts of a group that say so, for the probe they name', () => {
    const [gpu, other] = [...blocks([['fn_gpu', ['g001', 'g002', 'g003']]]), sets('os', ['g001'])];
    const counts = notCheckedIn([...silent('g001', 'g002'), host('g003')], [gpu, other]);
    expect(counts.get(gpu)?.get(PROBE)).toBe(2);
    expect(counts.get(gpu)?.size).toBe(1);
    expect(counts.has(other)).toBe(false);
  });

  it('counts a host in the last group that sets the probe on it, and in no other', () => {
    const groups = blocks([
      ['fn_gpu', ['g001', 'g002']],
      ['rack_g01', ['g002', 'g003']],
      ['rack_g02', ['g009']],
    ]);
    const counts = notCheckedIn(silent('g001', 'g002', 'g003'), groups);
    expect(groups.map((g) => counts.get(g)?.get(PROBE))).toEqual([1, 2, undefined]);
  });

  it('leaves out a probe that no group sets on the host any more', () => {
    expect(notCheckedIn(silent('g001'), blocks([['fn_gpu', ['g002']]])).size).toBe(0);
  });
});
