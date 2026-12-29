import { describe, expect, it } from 'vitest';
import { CAN_ALL, CAN_NOTHING } from '../../data/fixtures/can';
import type { Host, Silence, Snapshot } from '../../data/model';
import { NO_SLURM_NODE } from '../../data/plans';
import { toHandle } from '../../data/production';
import type { Can, StoreRole } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { handleCount, menuItems, type MenuItem } from './menuItems';

const fresh = createSimulatorSource().getSnapshot().sources;

/** An active silence on these hosts: `host="c002"` for one, `host=~"c002|c004"` for more. */
function silenceOn(hosts: string[], over: Partial<Silence> = {}): Silence {
  return {
    id: `s-${hosts.join('-')}`,
    matchers: [
      { name: 'alertname', value: 'NodeDown', isRegex: false, isEqual: true },
      hosts.length === 1
        ? { name: 'host', value: hosts[0]!, isRegex: false, isEqual: true }
        : { name: 'host', value: hosts.join('|'), isRegex: true, isEqual: true },
    ],
    createdBy: 'akim',
    comment: 'PSU swap',
    startsAt: 0,
    endsAt: 1,
    state: 'active',
    ...over,
  };
}
// c002 is silenced, as the out node of MIXED would be.
const SILENCED = [silenceOn(['c002'])];

/** A compute node in production, on, that Slurm lists as idle: each test says what differs. */
function node(name: string, over: Partial<Host> = {}): Host {
  return {
    name,
    group: 'fn_compute',
    rack: 'r01',
    rackGroup: 'rack_r01',
    island: null,
    hw: 'hw_x',
    os: 'os_y',
    packs: { supervision: 'ok', operation: 'ok', slurm: 'ok' },
    fed: 'ok',
    hiddenError: false,
    latched: false,
    failed: [],
    notChecked: [],
    noneChecked: false,
    neverProbed: false,
    power: 'on',
    slurm: 'idle',
    draining: false,
    notResponding: false,
    slurmReason: '',
    slurmReasonAt: null,
    partitions: ['batch'],
    ...over,
  };
}

// Off, in maintenance, drained, with a latched error.
const out = (name: string) =>
  node(name, {
    packs: { supervision: 'maintenance', operation: 'ok', slurm: 'maintenance' },
    fed: 'maintenance',
    latched: true,
    power: 'off',
    slurm: 'drain',
  });
const io = (name: string) =>
  node(name, { group: 'fn_io', packs: { supervision: 'ok', operation: 'ok' }, slurm: null });
const down = (name: string) =>
  node(name, { packs: { supervision: 'ok', operation: 'ok', slurm: 'error' }, slurm: 'down' });

const MIXED = [node('c001'), out('c002'), io('io01'), down('c004')];

function items(
  hosts: Host[],
  role: StoreRole = 'admin',
  more: {
    sources?: Snapshot['sources'];
    running?: string | null;
    silences?: Silence[];
    can?: Can;
  } = {}
): Map<string, MenuItem> {
  const list = menuItems(hosts, {
    role,
    can: more.can ?? CAN_ALL,
    sources: more.sources ?? fresh,
    running: more.running,
    silences: more.silences ?? SILENCED,
  });
  return new Map(list.map((item) => [item.key, item]));
}
const keysOf = (hosts: Host[], role: StoreRole = 'operator', sources = fresh) =>
  menuItems(hosts, { role, can: CAN_ALL, sources, silences: [] }).map((item) => item.key);

/** The seeded cluster: its hosts and the time of each pack's data. */
function seeded(prepare?: (source: ReturnType<typeof createSimulatorSource>) => void) {
  const source = createSimulatorSource();
  prepare?.(source);
  const { hosts, sources } = source.getSnapshot();
  const host = (name: string) => hosts.find((h) => h.name === name)!;
  return { host, sources };
}

const POWER = ['powerOn', 'powerOff', 'powerReset', 'bootPxe', 'bootDisk', 'bootBios'];
const ALERTMANAGER = ['silence', 'expireSilence'];

describe('menuItems', () => {
  it('on two nodes or more, every item shows, in the order of the spec', () => {
    expect(keysOf(MIXED)).toEqual([
      ...POWER,
      'takeOut',
      'silence',
      'expireSilence',
      'ack',
      'maintStart',
      'maintStop',
      'note',
      'drain',
      'resume',
    ]);
    const all = items(MIXED);
    expect(all.get('powerReset')).toMatchObject({ group: 'power', label: 'Power reset…' });
    expect(all.get('bootPxe')).toMatchObject({ group: 'boot', label: 'Network (PXE)…' });
    expect(all.get('takeOut')).toMatchObject({
      group: 'production',
      label: 'Take out of production…',
    });
    expect(all.get('note')).toMatchObject({ group: 'supervision', label: 'Add note…' });
    expect(all.get('resume')).toMatchObject({
      group: 'slurm',
      label: 'Resume…',
      // On the two nodes it acts on.
      description: 'These nodes take jobs again.',
    });
    // No node checked, no menu.
    expect(
      menuItems([], { role: 'admin', can: CAN_ALL, sources: fresh, silences: SILENCED })
    ).toEqual([]);
  });

  it("each item's hosts and disabled reason on a mixed set", () => {
    const all = items(MIXED);
    const hosts = Object.fromEntries([...all].map(([key, item]) => [key, item.hosts]));
    expect(hosts).toEqual({
      powerOn: ['c002'],
      powerOff: ['c001', 'io01', 'c004'],
      powerReset: ['c001', 'io01', 'c004'],
      bootPxe: ['c001', 'c002', 'io01', 'c004'],
      bootDisk: ['c001', 'c002', 'io01', 'c004'],
      bootBios: ['c001', 'c002', 'io01', 'c004'],
      takeOut: ['c001'],
      silence: ['c001', 'c002', 'io01', 'c004'],
      expireSilence: ['c002'],
      ack: ['c002'],
      maintStart: ['c001', 'io01', 'c004'],
      maintStop: ['c002'],
      note: ['c001', 'c002', 'io01', 'c004'],
      // A down node can be drained: Slurm keeps it out once it is back.
      drain: ['c001', 'c004'],
      resume: ['c002', 'c004'],
    });
    expect([...all.values()].every((item) => item.disabled === null)).toBe(true);
    // An item that applies to some says its sentence.
    expect(all.get('drain')!.description).toBe('Running jobs finish, no new job starts.');
    // On more than one node, in the plural.
    expect(all.get('resume')!.description).toBe('These nodes take jobs again.');

    // Applied to none, an item says why, in the spec's words.
    const up = items([node('c001'), io('io01')]);
    expect(up.get('powerOn')!.disabled).toBe('Both are already on.');
    expect(up.get('ack')!.disabled).toBe('No latched error on these nodes.');
    expect(up.get('maintStop')!.disabled).toBe('None of them is in maintenance.');
    expect(up.get('resume')!.disabled).toBe('None of them is drained or down.');
    expect(up.get('expireSilence')!.disabled).toBe('No silence on these nodes.');
    // The disabled item says its reason in place of its sentence.
    expect(up.get('powerOn')!.description).toBe('Both are already on.');
    expect(up.get('powerOn')!.hosts).toEqual([]);

    const outs = items([out('c002'), out('c003'), out('c005')]);
    expect(outs.get('powerOff')!.disabled).toBe('All 3 are already off.');
    expect(outs.get('powerReset')!.disabled).toBe('None of them is on.');
    expect(outs.get('takeOut')!.disabled).toBe('None of them is a Slurm node in production.');
    expect(outs.get('maintStart')!.disabled).toBe('All 3 are in maintenance already.');
    expect(outs.get('drain')!.disabled).toBe('All 3 are drained already.');
    // Two are both.
    const pair = items([out('c002'), out('c003')]);
    expect(pair.get('powerOff')!.disabled).toBe('Both are already off.');
    expect(pair.get('maintStart')!.disabled).toBe('Both are in maintenance already.');
    expect(pair.get('drain')!.disabled).toBe('Both are drained already.');

    const ios = items([io('io01'), io('io02')]);
    expect(ios.get('drain')!.disabled).toBe(NO_SLURM_NODE);
    expect(ios.get('drain')!.disabled).toBe('None of them is a Slurm node.');
    // Some Slurm nodes, every one drained: neither text of the spec holds.
    expect(items([out('c002'), io('io01')]).get('drain')!.disabled).toBe(
      'Every Slurm node among them is drained already.'
    );
  });

  it('left-out hosts carry their word', () => {
    const all = items(MIXED);
    const leftOut = Object.fromEntries([...all].map(([key, item]) => [key, item.leftOut]));
    expect(leftOut).toEqual({
      powerOn: [
        { host: 'c001', why: 'already on' },
        { host: 'io01', why: 'already on' },
        { host: 'c004', why: 'already on' },
      ],
      powerOff: [{ host: 'c002', why: 'already off' }],
      powerReset: [{ host: 'c002', why: 'not on' }],
      bootPxe: [],
      bootDisk: [],
      bootBios: [],
      takeOut: [
        { host: 'c002', why: 'not a Slurm node in production' },
        { host: 'io01', why: 'not a Slurm node in production' },
        { host: 'c004', why: 'not a Slurm node in production' },
      ],
      silence: [],
      expireSilence: [
        { host: 'c001', why: 'no silence' },
        { host: 'io01', why: 'no silence' },
        { host: 'c004', why: 'no silence' },
      ],
      ack: [
        { host: 'c001', why: 'no latched error' },
        { host: 'io01', why: 'no latched error' },
        { host: 'c004', why: 'no latched error' },
      ],
      maintStart: [{ host: 'c002', why: 'already in maintenance' }],
      maintStop: [
        { host: 'c001', why: 'not in maintenance' },
        { host: 'io01', why: 'not in maintenance' },
        { host: 'c004', why: 'not in maintenance' },
      ],
      note: [],
      drain: [
        { host: 'c002', why: 'already drained' },
        { host: 'io01', why: 'not a Slurm node' },
      ],
      resume: [
        { host: 'c001', why: 'not drained or down' },
        { host: 'io01', why: 'not drained or down' },
      ],
    });
  });

  it('the admin rule on one node and on two', () => {
    // One node: the operator keeps every power item; c001 is on.
    const one = items([node('c001')], 'operator');
    expect(one.get('powerOn')!.disabled).toBe('Already on.');
    expect(one.get('powerOff')!.disabled).toBeNull();
    expect(one.get('powerReset')!.disabled).toBeNull();

    // Two nodes: on, off and reset are the admin's, Next boot device stays open.
    const two = items([node('c001'), out('c002')], 'operator');
    for (const key of ['powerOn', 'powerOff', 'powerReset']) {
      expect(two.get(key)!.disabled).toBe('Admin only on more than one node.');
      expect(two.get(key)!.description).toBe('Admin only on more than one node.');
    }
    // The nodes it would act on are still said.
    expect(two.get('powerOn')!.hosts).toEqual(['c002']);
    for (const key of ['bootPxe', 'bootDisk', 'bootBios', 'drain', 'maintStart']) {
      expect(two.get(key)!.disabled).toBeNull();
    }

    const admin = items([node('c001'), out('c002')], 'admin');
    expect(admin.get('powerOn')!.disabled).toBeNull();
    expect(admin.get('powerReset')!.disabled).toBeNull();
  });

  it("on one node, it is the host page's menu, with its texts", () => {
    const { host, sources } = seeded((source) =>
      source.act.maintStart(['io01'], 'RAID rebuild', 'jdoe')
    );
    // c001 is in production; c017 has a latched error and is drained; io01 is in maintenance and
    // is not a Slurm node: Start or End maintenance, Drain or Resume, whichever applies.
    expect(keysOf([host('c001')], 'operator', sources)).toEqual([
      ...POWER,
      'takeOut',
      ...ALERTMANAGER,
      'ack',
      'maintStart',
      'note',
      'drain',
    ]);
    expect(keysOf([host('c017')], 'operator', sources)).toEqual([
      ...POWER,
      ...ALERTMANAGER,
      'ack',
      'maintStart',
      'note',
      'resume',
    ]);
    expect(keysOf([host('io01')], 'operator', sources)).toEqual([
      ...POWER,
      ...ALERTMANAGER,
      'ack',
      'maintStop',
      'note',
    ]);

    const c001 = items([host('c001')], 'operator', { sources });
    expect(c001.get('powerOn')).toMatchObject({
      disabled: 'Already on.',
      description: 'Already on.',
      hosts: [],
      leftOut: [{ host: 'c001', why: 'already on' }],
    });
    expect(c001.get('ack')).toMatchObject({
      disabled: 'Nothing to acknowledge: no latched error.',
      description: 'Nothing to acknowledge: no latched error.',
    });
    expect(c001.get('maintStart')).toMatchObject({
      disabled: null,
      description: 'The probe loop skips this host: no event and no action until it ends.',
      hosts: ['c001'],
    });
    expect(c001.get('takeOut')).toMatchObject({
      disabled: null,
      description: 'Drains it in Slurm, then starts maintenance. Asks a reason first.',
    });

    // c212 is off: Power off says so, and Power reset is never disabled on one node.
    const c212 = items([host('c212')], 'operator', { sources });
    expect(host('c212').power).toBe('off');
    expect(c212.get('powerOff')!.disabled).toBe('Already off.');
    expect(c212.get('powerReset')).toMatchObject({ disabled: null, hosts: ['c212'], leftOut: [] });
  });

  it("on one node, the dots and N equal the host page's", () => {
    const { host, sources } = seeded((source) =>
      source.act.maintStart(['io01'], 'RAID rebuild', 'jdoe')
    );
    const dotted = (h: Host) =>
      menuItems([h], { role: 'operator', can: CAN_ALL, sources, silences: [] })
        .filter((item) => item.dot)
        .map((item) => item.key);

    // c017: two dots, as its header test counts them.
    expect(dotted(host('c017'))).toEqual(['ack', 'resume']);
    expect(
      handleCount(
        menuItems([host('c017')], { role: 'operator', can: CAN_ALL, sources, silences: [] })
      )
    ).toBe(2);
    expect(dotted(host('io01'))).toEqual(['maintStop']);
    expect(dotted(host('c001'))).toEqual([]);
    for (const name of ['c001', 'c017', 'io01', 'c212', 'g013', 'c145']) {
      const h = host(name);
      expect(
        handleCount(menuItems([h], { role: 'operator', can: CAN_ALL, sources, silences: [] })),
        name
      ).toBe(toHandle({ detail: { host: h }, sources }));
    }

    // A pack with no fresh data puts no dot on what it cannot vouch for, as `toHandle` counts.
    const silent = node('c009', {
      packs: { supervision: 'unknown', operation: 'ok', slurm: 'unknown' },
      latched: true,
      slurm: 'drain',
    });
    expect(dotted(silent)).toEqual([]);
    expect(toHandle({ detail: { host: silent }, sources })).toBe(0);
  });

  it('on a set, an item has its dot when one of the nodes has that state', () => {
    const dotted = menuItems(MIXED, {
      role: 'operator',
      can: CAN_ALL,
      sources: fresh,
      silences: SILENCED,
    })
      .filter((item) => item.dot)
      .map((item) => item.key);
    expect(dotted).toEqual(['ack', 'maintStop', 'resume']);
    expect(
      handleCount(
        menuItems(MIXED, { role: 'operator', can: CAN_ALL, sources: fresh, silences: SILENCED })
      )
    ).toBe(3);
  });

  it('Inventory on one node only, for the admin', () => {
    const admin = menuItems([node('c001')], {
      role: 'admin',
      can: CAN_ALL,
      sources: fresh,
      silences: [],
    });
    expect(admin.at(-1)).toEqual({
      key: 'editInventory',
      group: 'inventory',
      label: 'Edit inventory',
      description: 'Edits this host in the BlueBanquise inventory.',
      hosts: ['c001'],
      leftOut: [],
      disabled: 'Coming next',
      dot: false,
    });
    expect(keysOf([node('c001')], 'operator')).not.toContain('editInventory');
    expect(keysOf([node('c001'), node('c002')], 'admin')).not.toContain('editInventory');
  });

  it('with stale Operation data no power item is disabled', () => {
    // One node Operation answers `unknown` for: it says on, but nothing vouches for it.
    const unknown = node('c001', {
      packs: { supervision: 'ok', operation: 'unknown', slurm: 'ok' },
    });
    const one = items([unknown], 'operator');
    expect(one.get('powerOn')).toMatchObject({ disabled: null, hosts: ['c001'], leftOut: [] });
    expect(one.get('powerOff')!.disabled).toBeNull();

    // Operation never answered: every node is stale.
    const never = { ...fresh, operation: { ...fresh.operation, asOf: 0 } };
    const set = items([node('c001'), out('c002')], 'admin', { sources: never });
    for (const key of ['powerOn', 'powerOff', 'powerReset']) {
      expect(set.get(key)).toMatchObject({
        disabled: null,
        hosts: ['c001', 'c002'],
        leftOut: [],
      });
    }
  });

  it('a viewer gets every item disabled with "Operator role needed."', () => {
    for (const hosts of [[node('c001')], MIXED]) {
      const list = menuItems(hosts, {
        role: 'viewer',
        can: CAN_ALL,
        sources: fresh,
        silences: SILENCED,
      });
      expect(list.length).toBeGreaterThan(0);
      for (const item of list) {
        expect(item.disabled, item.key).toBe('Operator role needed.');
        expect(item.description, item.key).toBe('Operator role needed.');
      }
    }
    // The states are a viewer's to see: the dots stay.
    expect(
      handleCount(
        menuItems(MIXED, { role: 'viewer', can: CAN_ALL, sources: fresh, silences: SILENCED })
      )
    ).toBe(3);
  });

  it("the Alertmanager group's items and texts", () => {
    const all = items(MIXED, 'operator');
    expect(all.get('silence')).toEqual({
      key: 'silence',
      group: 'alertmanager',
      label: 'Silence…',
      description: 'Mutes an alert, or every alert, for a while or until the maintenance ends.',
      hosts: ['c001', 'c002', 'io01', 'c004'],
      leftOut: [],
      disabled: null,
      dot: false,
    });
    expect(all.get('expireSilence')).toMatchObject({
      group: 'alertmanager',
      label: 'Expire silence…',
      description: 'Ends the silences on it: their alerts notify again.',
      hosts: ['c002'],
      disabled: null,
      dot: false,
    });

    // Silence… acts on every node, never disabled: a silence can come before the alert. Expire
    // silence… needs an active silence whose host matcher holds one of the nodes.
    const none = items(MIXED, 'operator', { silences: [] });
    expect(none.get('silence')!.disabled).toBeNull();
    expect(none.get('expireSilence')).toMatchObject({
      disabled: 'No silence on these nodes.',
      description: 'No silence on these nodes.',
      hosts: [],
    });
    const one = items([node('c001')], 'operator', { silences: [] });
    expect(one.get('silence')!.disabled).toBeNull();
    expect(one.get('expireSilence')!.disabled).toBe('No silence on this node.');
    // An expired or a pending silence is on no node; nor is one with no host matcher.
    for (const silence of [
      silenceOn(['c002'], { state: 'expired' }),
      silenceOn(['c002'], { state: 'pending' }),
      silenceOn(['c002'], {
        matchers: [{ name: 'alertname', value: 'NodeDown', isRegex: false, isEqual: true }],
      }),
    ]) {
      expect(items(MIXED, 'operator', { silences: [silence] }).get('expireSilence')!.hosts).toEqual(
        []
      );
    }
    // A host regex holds each node it names, or the nodes of its prefix.
    const prefix = silenceOn(['c0'], {
      matchers: [{ name: 'host', value: 'c0.*', isRegex: true, isEqual: true }],
    });
    expect(items(MIXED, 'operator', { silences: [prefix] }).get('expireSilence')!.hosts).toEqual([
      'c001',
      'c002',
      'c004',
    ]);
    expect(
      items(MIXED, 'operator', { silences: [silenceOn(['c001', 'c004'])] }).get('expireSilence')!
        .hosts
    ).toEqual(['c001', 'c004']);

    // Both are an operator's on any number of nodes; a viewer's are disabled.
    const viewer = items(MIXED, 'viewer');
    expect(viewer.get('silence')!.disabled).toBe('Operator role needed.');
    expect(viewer.get('expireSilence')!.disabled).toBe('Operator role needed.');
    // No dot: N stays a count of production states.
    expect(
      handleCount(
        menuItems(MIXED, { role: 'operator', can: CAN_ALL, sources: fresh, silences: [] })
      )
    ).toBe(
      handleCount(
        menuItems(MIXED, { role: 'operator', can: CAN_ALL, sources: fresh, silences: SILENCED })
      )
    );
  });

  it("Take out of production stays while the host page's run goes, disabled with its reason", () => {
    const running = 'Back to production is still running.';
    const takeOut = items([node('c001')], 'operator', { running }).get('takeOut')!;
    expect(takeOut).toMatchObject({ disabled: running, description: running, hosts: ['c001'] });
    // The other items are not the run's.
    expect(items([node('c001')], 'operator', { running }).get('drain')!.disabled).toBeNull();
  });

  it('Silence… promises the end of the maintenance only where a source has plans', () => {
    const said = (can: Can) => items(MIXED, 'operator', { can }).get('silence')!.description;
    expect(said(CAN_ALL)).toBe(
      'Mutes an alert, or every alert, for a while or until the maintenance ends.'
    );
    expect(said({ ...CAN_ALL, plans: false })).toBe('Mutes an alert, or every alert, for a while.');
  });

  it('gives no item a source cannot serve, on one node or many, for any role', () => {
    for (const role of ['viewer', 'operator', 'admin'] as const) {
      for (const hosts of [[node('c001')], MIXED]) {
        const silences = { ...CAN_NOTHING, silences: true };
        expect([...items(hosts, role, { can: silences }).keys()]).toEqual([
          ...ALERTMANAGER,
          'note',
        ]);
        expect([...items(hosts, role, { can: CAN_NOTHING }).keys()]).toEqual(['note']);
      }
    }
    const actions = [...items(MIXED, 'admin', { can: { ...CAN_NOTHING, actions: true } }).keys()];
    expect(actions).toEqual([...items(MIXED).keys()].filter((key) => !ALERTMANAGER.includes(key)));
  });
});
