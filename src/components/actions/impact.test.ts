import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../config';
import { parseMatchers } from '../../data/matchers';
import type { Alert, Host, Silence, SlurmJob } from '../../data/model';
import { createSimulatorSource } from '../../sim';
import type { NodeActionKey } from '../actionAsks';
import { impactOf, type SilenceScope } from './impact';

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
    slurm: 'alloc',
    draining: false,
    notResponding: false,
    slurmReason: '',
    slurmReasonAt: null,
    partitions: ['batch'],
    ...over,
  };
}

const job = (id: number, user: string, nodes: string): SlurmJob => ({
  id,
  name: `job${id}`,
  user,
  account: 'proj',
  partition: 'batch',
  nodes,
  cpus: 32,
  start: 0,
  submit: 0,
  reason: 'None',
});

// 6 running jobs of 4 users on c001-c004; c303 is idle and has none.
const hosts = [
  node('c001'),
  node('c002'),
  node('c003'),
  node('c004'),
  node('c303', { slurm: 'idle' }),
  node('c017', { latched: true, failed: ['ssh_check_dmesg_errors'] }),
  node('c211', { failed: ['ssh_check_dmesg_errors'] }),
  node('c212', { failed: ['ssh_check_dmesg_errors', 'ssh_check_disk_smart'] }),
  node('c145', { latched: true, failed: ['ipmi_sel'] }),
  node('c146', { latched: true }),
];
const jobs = [
  job(1, 'alice', 'c001'),
  job(2, 'alice', 'c002'),
  job(3, 'bob', 'c[001-002]'),
  job(4, 'carol', 'c003'),
  job(5, 'dave', 'c004'),
  job(6, 'dave', 'c[003-004]'),
  job(7, 'erin', 'c900'),
];
const { sources, reads } = createSimulatorSource().getSnapshot();
const snapshot = {
  hosts,
  jobs: { running: jobs, pending: [] },
  alerts: [],
  silences: [],
  sources,
  reads,
  hasSlurmrestd: true,
};
const NEVER = { asOf: null, failure: null };
/** Nothing has given the jobs. */
const unknown = {
  ...snapshot,
  jobs: { running: [], pending: [] },
  reads: { ...reads, jobs: NEVER },
};
const four = ['c001', 'c002', 'c003', 'c004'];
const info = (text: string) => ({ text, warning: false });

describe('impactOf', () => {
  it.each<[NodeActionKey, string[], { text: string; warning: boolean }[]]>([
    [
      'drain',
      [...four, 'c303'],
      [
        info('6 running jobs of 4 users keep running. No new job starts on these nodes.'),
        info('c303 is idle: it is drained at once.'),
      ],
    ],
    [
      'takeOut',
      [...four, 'c303'],
      [
        info('6 running jobs of 4 users keep running. No new job starts on these nodes.'),
        info('c303 is idle: it is drained at once.'),
        info('Then maintenance starts on the nodes the drain took: the probe loop skips them.'),
      ],
    ],
    [
      'drain',
      ['c303'],
      [
        info('No job runs on this node, and no new job starts on it.'),
        info('c303 is idle: it is drained at once.'),
      ],
    ],
    [
      'drain',
      ['c004'],
      [info('2 running jobs of 1 user keep running. No new job starts on this node.')],
    ],
    [
      'takeOut',
      ['c001'],
      [
        info('2 running jobs of 2 users keep running. No new job starts on this node.'),
        info('Then maintenance starts if the drain succeeds: the probe loop skips it.'),
      ],
    ],
    [
      'maintStart',
      ['c001', 'c017'],
      [
        info('The probe loop skips them: no event and no action until it ends.'),
        info('c017 keeps its latched error.'),
      ],
    ],
    [
      'maintStart',
      ['c017'],
      [
        info('The probe loop skips it: no event and no action until the maintenance ends.'),
        info('c017 keeps its latched error.'),
      ],
    ],
    [
      'maintStop',
      ['c001', 'c211'],
      [
        info('The probe loop takes them back at once.'),
        info(
          'c211 failed Kernel errors (dmesg) at its last pass: the next pass will latch an error.'
        ),
      ],
    ],
    [
      'maintStop',
      ['c211'],
      [
        info('The probe loop takes it back at once.'),
        info(
          'c211 failed Kernel errors (dmesg) at its last pass: the next pass will latch an error.'
        ),
      ],
    ],
    [
      'maintStop',
      ['c211', 'c212'],
      [
        info('The probe loop takes them back at once.'),
        info(
          'c211 failed Kernel errors (dmesg) at its last pass: the next pass will latch an error.'
        ),
        info(
          'c212 failed Kernel errors (dmesg) and Disk health (SMART) at its last pass: the next pass will latch an error.'
        ),
      ],
    ],
    [
      'ack',
      ['c017', 'c145', 'c146'],
      [
        info('Clears the latched error on 3 nodes.'),
        info('c[017,145] still fail: the next pass writes a new error.'),
      ],
    ],
    [
      'resume',
      ['c001', 'c002', 'c003', 'c017'],
      [
        info('4 nodes take jobs again.'),
        { text: 'c017 still has a latched error.', warning: true },
      ],
    ],
    ['powerOff', four, [info('Kills 6 running jobs of 4 users.')]],
    ['powerReset', ['c003', 'c004'], [info('Kills 3 running jobs of 2 users.')]],
    ['powerReset', ['c303'], [info('No job runs on this node.')]],
    ['powerOff', ['c303', 'c017'], [info('No job runs on these nodes.')]],
    ['powerOn', ['c001', 'c002', 'c003'], [info('Powers on 3 nodes.')]],
    ['powerOn', ['c001'], [info('Powers on 1 node.')]],
    ['bootPxe', four, [info('Sets the next boot of 4 nodes to the network (PXE).')]],
    ['bootDisk', ['c001'], [info('Sets the next boot of 1 node to the disk.')]],
    ['bootBios', four, [info('Sets the next boot of 4 nodes to the BIOS setup.')]],
    ['note', four, []],
    ['editInventory', ['c001'], []],
  ])('%s on %j', (key, names, lines) => {
    expect(impactOf(key, names, snapshot)).toEqual(lines);
  });

  it.each<[string[], string]>([
    [['c401'], 'No job listed on this node.'],
    [['c303', 'c401'], 'No job listed on these nodes.'],
    [['c001', 'c401'], 'Kills 2 running jobs of 2 users.'],
  ])('does not say that no job runs on a draining node: %j', (names, text) => {
    const draining = node('c401', { slurm: 'drain', draining: true });
    const s = { ...snapshot, hosts: [...hosts, draining] };
    expect(impactOf('powerOff', names, s)).toEqual([info(text)]);
    expect(impactOf('powerReset', names, s)).toEqual([info(text)]);
  });

  it("does not take a node for a draining one on Slurm's old data", () => {
    const packs = { supervision: 'ok', operation: 'ok', slurm: 'unknown' } as const;
    const s = { ...snapshot, hosts: [node('c401', { slurm: 'drain', draining: true, packs })] };
    for (const key of ['powerOff', 'powerReset'] as const) {
      expect(impactOf(key, ['c401'], s)).toEqual([info('No job runs on this node.')]);
    }
  });

  it('says it is the one job, for one job of one user', () => {
    expect(
      impactOf('drain', ['c004', 'c900'], {
        ...snapshot,
        jobs: { running: [jobs[4]], pending: [] },
      })[0].text
    ).toBe('1 running job of 1 user keeps running. No new job starts on these nodes.');
  });

  it('folds the idle nodes into one line', () => {
    const idle = [node('c301', { slurm: 'idle' }), node('c302', { slurm: 'idle' })];
    const lines = impactOf('drain', ['c301', 'c302'], {
      ...snapshot,
      hosts: idle,
      jobs: { running: [], pending: [] },
    });
    expect(lines.map((l) => l.text)).toEqual([
      'No job runs on these nodes, and no new job starts on them.',
      'c[301-302] are idle: they are drained at once.',
    ]);
  });

  it.each<[NodeActionKey, string[], string[]]>([
    ['drain', ['c001'], ['The jobs of this host are not known. No new job starts on it.']],
    [
      'drain',
      ['c001', 'c303'],
      [
        'The jobs of these hosts are not known. No new job starts on them.',
        'c303 is idle: it is drained at once.',
      ],
    ],
    [
      'takeOut',
      ['c001'],
      [
        'The jobs of this host are not known. No new job starts on it.',
        'Then maintenance starts if the drain succeeds: the probe loop skips it.',
      ],
    ],
    ['powerOff', ['c001'], ['The jobs of this host are not known.']],
    ['powerReset', four, ['The jobs of these hosts are not known.']],
  ])('says of %s on %j that the jobs are not known, not that none runs', (key, names, lines) => {
    expect(impactOf(key, names, unknown)).toEqual(lines.map(info));
  });

  describe('of a host that is not a Slurm node, while the jobs are not known', () => {
    const withIo01 = { ...unknown, hosts: [...hosts, node('io01', { slurm: null })] };
    const NOT_KNOWN = 'The jobs of this host are not known.';
    const said = (names: string[], s: Parameters<typeof impactOf>[2]) =>
      impactOf('powerOff', names, s).map((l) => l.text);

    it('says that no job runs on it, once Slurm has answered', () => {
      expect(said(['io01'], withIo01)).toEqual(['No job runs on this node.']);
    });

    it('says that they are not known beside a Slurm node', () => {
      expect(said(['c001', 'io01'], withIo01)).toEqual(['The jobs of these hosts are not known.']);
    });

    it('says that they are not known while nothing tells the Slurm nodes', () => {
      const unread = { ...withIo01.reads, slurmSummary: NEVER };
      expect(said(['io01'], { ...withIo01, reads: unread })).toEqual([NOT_KNOWN]);
    });

    describe('on a site without the Slurm pack', () => {
      const failure = {
        kind: 'absent' as const,
        message: '',
        since: 0,
        count: 2,
        refusedLogin: false,
      };
      const noSlurm = {
        ...withIo01,
        reads: { ...withIo01.reads, slurmSummary: { asOf: null, failure } },
        sources: { ...sources, slurm: { ...sources.slurm, asOf: 0, failure } },
      };

      it('says that no job runs on it without slurmrestd either', () => {
        const nothing = { ...noSlurm, hasSlurmrestd: false };
        expect(said(['io01'], nothing)).toEqual(['No job runs on this node.']);
      });

      it('says that they are not known until slurmrestd answers', () => {
        expect(said(['io01'], noSlurm)).toEqual([NOT_KNOWN]);
        const answered = { ...noSlurm, reads: { ...noSlurm.reads, jobs: reads.jobs } };
        expect(said(['io01'], answered)).toEqual(['No job runs on this node.']);
      });
    });
  });

  it('counts the seeded cluster’s running jobs for every host', () => {
    const s = { ...createSimulatorSource().getSnapshot(), hasSlurmrestd: true };
    const names = s.hosts.map((h) => h.name);
    const text = impactOf('powerOff', names, s)[0].text;
    expect(s.jobs.running.length).toBeGreaterThan(0);
    expect(text).toMatch(
      new RegExp(`^Kills ${s.jobs.running.length} running jobs? of \\d+ users?\\.$`)
    );
  });

  describe('the silence lines', () => {
    const only = (alertname: string, hostDown?: string): SilenceScope => ({
      alertname,
      hostDown: hostDown === undefined ? DEFAULT_CONFIG.alerts.hostDown : parseMatchers(hostDown)!,
    });
    const alert = (name: string, host: string | null, over: Partial<Alert> = {}): Alert => ({
      fp: `${name}-${host}`,
      name,
      severity: 'critical',
      host,
      summary: '',
      since: 0,
      state: 'firing',
      silencedBy: [],
      labels: { alertname: name, ...(host !== null && { host }) },
      ...over,
    });
    const silence = (id: string, hosts: string, alertname?: string): Silence => ({
      id,
      matchers: [
        ...(alertname === undefined
          ? []
          : [{ name: 'alertname', value: alertname, isRegex: false, isEqual: true }]),
        { name: 'host', value: hosts, isRegex: hosts.includes('|'), isEqual: true },
      ],
      createdBy: 'akim',
      comment: 'PSU swap',
      startsAt: 0,
      endsAt: 1,
      state: 'active',
    });
    const alerts = [
      ...four.map((h) => alert('HostHighTemperature', h)),
      alert('NodeDown', 'c001'),
      // Not firing, or on another node: not muted by a silence on the four.
      alert('HostHighTemperature', 'c303', { state: 'pending' }),
      alert('HostHighTemperature', 'c017'),
      alert('SlurmNodesDrainedLong', null),
    ];
    const s = { ...snapshot, alerts };

    it('Silence: the firing alerts it mutes, and what still notifies for one alert name', () => {
      expect(impactOf('silence', four, s, only('HostHighTemperature'))).toEqual([
        info('Mutes 4 firing alerts now.'),
        info('NodeDown and the other alerts on these nodes still notify.'),
      ]);
      expect(impactOf('silence', ['c001'], s, only('HostHighTemperature'))).toEqual([
        info('Mutes 1 firing alert now.'),
        info('NodeDown and the other alerts on this node still notify.'),
      ]);
      // NodeDown is the scope: the other alerts still notify.
      expect(impactOf('silence', four, s, only('NodeDown'))).toEqual([
        info('Mutes 1 firing alert now.'),
        info('The other alerts on these nodes still notify.'),
      ]);
      // Every alert of these nodes: the first sentence alone.
      expect(impactOf('silence', four, s, null)).toEqual([info('Mutes 5 firing alerts now.')]);
      // Nothing fires there yet: the silence comes before the alert.
      expect(impactOf('silence', ['c303'], s, null)).toEqual([
        info('No alert fires on this node now: the silence mutes them once they do.'),
      ]);
      expect(impactOf('silence', ['c303', 'c304'], s, only('NodeDown'))).toEqual([
        info('NodeDown does not fire on these nodes now: the silence mutes it once it does.'),
        info('The other alerts on these nodes still notify.'),
      ]);
    });

    // The second sentence, on c001: what a silence of `alertname` leaves notifying.
    const still = (alertname: string, hostDown: string) =>
      impactOf('silence', ['c001'], s, only(alertname, hostDown))[1].text;

    it('Silence: names the host-down alert of the configuration', () => {
      const one = 'alertname="HostInstanceDown", job=~".+_node"';
      expect(still('HostHighTemperature', one)).toBe(
        'HostInstanceDown and the other alerts on this node still notify.'
      );
      // Its other labels are not known here: the name alone says it is the one.
      expect(still('HostInstanceDown', one)).toBe('The other alerts on this node still notify.');
      expect(still('NodeDown', one)).toBe(
        'HostInstanceDown and the other alerts on this node still notify.'
      );
    });

    it('Silence: says "The host-down alert" when the matchers hold several names, or none', () => {
      const several = 'alertname=~"HostInstanceDown|DemoHostDown"';
      const other = 'The host-down alert and the other alerts on this node still notify.';
      expect(still('HostHighTemperature', several)).toBe(other);
      expect(still('DemoHostDown', several)).toBe('The other alerts on this node still notify.');
      // No matcher on the name: no name says that it is the host-down alert.
      expect(still('HostInstanceDown', 'job="node"')).toBe(other);
    });

    it('Expire silence: the alerts that no other silence still holds notify again', () => {
      const wide = silence('3f2a1b2c-0000', 'c001|c002|c003|c004', 'HostHighTemperature');
      const other = silence('9b1c0000-1111', 'c002');
      const muted = [
        alert('HostHighTemperature', 'c001', { state: 'silenced', silencedBy: [wide.id] }),
        // Held by another silence too, which the set does not end: it stays muted.
        alert('HostHighTemperature', 'c002', {
          state: 'silenced',
          silencedBy: [wide.id, 'kept'],
        }),
        alert('HostHighTemperature', 'c003', { state: 'silenced', silencedBy: [wide.id] }),
        alert('HostHighTemperature', 'c004', { state: 'silenced', silencedBy: [wide.id] }),
        alert('NodeDown', 'c002', { state: 'silenced', silencedBy: [other.id] }),
      ];
      const kept = silence('kept', 'c900');
      const state = { ...snapshot, alerts: muted, silences: [wide, other, kept] };
      // Checked on c002: both of its silences end, the wide one on its four nodes.
      expect(impactOf('expireSilence', ['c002'], state)).toEqual([
        info('4 alerts notify again.'),
        info('Ends silence 3f2a1b2c… on c[001-004]: HostHighTemperature, by akim, "PSU swap".'),
        info('Ends silence 9b1c0000… on c002: every alert, by akim, "PSU swap".'),
      ]);
      expect(impactOf('expireSilence', ['c002'], { ...state, silences: [other, kept] })[0]).toEqual(
        info('1 alert notifies again.')
      );
      expect(impactOf('expireSilence', ['c002'], { ...state, alerts: [] })[0]).toEqual(
        info('No alert notifies again: none is muted by these silences alone.')
      );
      const unsigned = { ...other, createdBy: null, comment: null };
      expect(impactOf('expireSilence', ['c002'], { ...state, silences: [unsigned] })[1]).toEqual(
        info('Ends silence 9b1c0000… on c002: every alert.')
      );
    });
  });
});
