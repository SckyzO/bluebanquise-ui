import { describe, expect, it } from 'vitest';
import amAlerts from '../fixtures/am-alerts.json';
import promAlerts from '../fixtures/prom-alerts.json';
import slurmrestdJobs from '../fixtures/slurmrestd-jobs.json';
import { DEFAULT_ALERT_RULES, type AlertRules } from '../hostOf';
import type { InventoryHost, ReadFailure, Snapshot } from '../model';
import { isInstalled } from '../packs';
import type {
  AmAlertV2,
  LokiQueryResponse,
  PackJob,
  PromAlertsResponse,
  SlurmrestdJobs,
  SummaryV1,
  WireBundle,
} from '../wire';
import { fromWire, type Refresh } from './index';
import { NO_PART, NO_PARTS, partsOf, type Part, type WireParts } from './parts';

describe('fromWire', () => {
  const T = 1_794_746_790;
  const inventoryHost = (name: string): InventoryHost => ({
    name,
    group: 'fn_compute',
    hw: 'hw_x',
    os: 'os_y',
    rack: 'r01',
    rackGroup: 'rack_r01',
    island: null,
    ip: '10.10.0.1',
    ibIp: null,
    bmcIp: '10.30.0.1',
  });
  const contractHost = (state: SummaryV1['cluster']['state'], text: string) => ({
    state,
    text,
    url: 'hosts/x',
    as_of: T,
  });
  const pack = (name: string, hosts: SummaryV1['hosts']): SummaryV1 => ({
    contract: 1,
    pack: name,
    version: '1.0.0',
    as_of: T,
    refresh: 30,
    cluster: { state: 'ok', text: `${name} text` },
    hosts,
  });
  const wire: WireBundle = {
    slurmHosts: {
      hosts: [
        {
          host: 'a',
          group: 'fn_compute',
          slurm_state: 'mixed',
          reason: '',
          reason_time: '',
          partitions: ['cpu', 'debug'],
          state: 'ok',
          text: 'mixed',
          drained: false,
          as_of: T,
        },
      ],
      counts: { ok: 0, error: 0, maintenance: 0, unknown: 0 },
      cpus: { allocated: 0, idle: 0, other: 0, total: 0 },
      jobs: { running: 0, pending: 0 },
      as_of: T,
      error: null,
      refresh: 30,
    },
    summaries: [
      pack('supervision', {
        a: contractHost('error', 'failed: ssh, ssh_check_dmesg_errors'),
        b: contractHost('ok', 'ok'),
        c: contractHost('maintenance', 'maintenance'),
      }),
      pack('operation', {
        a: contractHost('ok', 'on'),
        b: contractHost('ok', 'off'),
        c: contractHost('error', 'BMC error: Redfish timeout after 10 s'),
      }),
      pack('slurm', {
        a: contractHost('ok', 'mixed'),
        b: contractHost('error', 'down* (not responding): Not responding'),
        c: contractHost('maintenance', 'draining: [jdoe] DIMM swap'),
      }),
    ],
    supervisionHosts: {
      hosts: [
        {
          host: 'a',
          group: 'fn_compute',
          state: 'error',
          latched: false,
          maintenance: false,
          last_probe: '2026-11-15T09:26:00Z',
          failed: ['ssh', 'ssh_check_dmesg_errors'],
        },
        {
          host: 'c',
          group: 'fn_compute',
          state: 'maintenance',
          latched: true,
          maintenance: true,
          last_probe: null,
          failed: [],
        },
      ],
      counts: { ok: 1, error: 1, maintenance: 1, unknown: 0 },
    },
    alerts: [],
    silences: [],
    pending: { status: 'success', data: { alerts: [] } },
    jobs: { jobs: [] },
    audit: { status: 'success', data: { resultType: 'streams', result: [] } },
    supervisionEvents: {},
    packJobs: { supervision: [], operation: [], slurm: [] },
  };
  const inventory = ['a', 'b', 'c', 'd'].map(inventoryHost);
  const NOW = T * 1000;
  const REFRESH: Refresh = { alertmanager: 1, prometheus: 1, loki: 1 };
  const read = (bundle: WireBundle) => fromWire(partsOf(bundle, inventory, NOW), NOW, REFRESH);
  const snapshot = read(wire);
  const at = (name: string) => snapshot.hosts.find((h) => h.name === name)!;

  it('keeps the failed checks of a host', () => {
    // In the pack's order, as the wire gives them; none for a host Supervision does not list.
    expect(at('a').failed).toEqual(['ssh', 'ssh_check_dmesg_errors']);
    expect(at('c').failed).toEqual([]);
    expect(at('d').failed).toEqual([]);
  });

  it('says which hosts Supervision never probed, by its text', () => {
    const said = pack('supervision', {
      a: contractHost('ok', 'ok'),
      b: contractHost('unknown', 'never probed'),
    });
    const neverProbed = (summaries: SummaryV1[]) =>
      read({ ...wire, summaries }).hosts.map((h) => h.neverProbed);
    // c and d are not in the summary.
    expect(neverProbed([said])).toEqual([false, true, false, false]);
    // A summary not read says it of no host.
    expect(neverProbed([])).toEqual([false, false, false, false]);
  });

  it('reads the power state from the Operation text', () => {
    expect(at('a').power).toBe('on');
    expect(at('b').power).toBe('off');
    expect(at('c').power).toBe('bmc');
  });

  it('reads the Slurm state from the Slurm text', () => {
    expect(at('a').slurm).toBe('mix');
    expect(at('b').slurm).toBe('down');
    expect(at('c').slurm).toBe('drain');
  });

  it('gives a Slurm node its partitions and any other host none', () => {
    expect(at('a').partitions).toEqual(['cpu', 'debug']);
    expect(at('b').partitions).toEqual([]);
    expect(at('d').partitions).toEqual([]);
  });

  it('carries the hardware and OS groups of the inventory', () => {
    expect(at('a')).toMatchObject({ hw: 'hw_x', os: 'os_y' });
  });

  it('carries the island of the inventory', () => {
    const inIsland = inventory.map((h) => (h.name === 'd' ? { ...h, island: 'Iceberg 2' } : h));
    const { hosts } = fromWire(partsOf(wire, inIsland, NOW), NOW, REFRESH);
    expect(hosts.map((h) => h.island)).toEqual([null, null, null, 'Iceberg 2']);
  });

  it('flags a latched error under maintenance', () => {
    expect(at('c')).toMatchObject({ latched: true, fed: 'maintenance', hiddenError: true });
  });

  it('keeps a host no pack lists, as unknown and not a Slurm node', () => {
    expect(at('d')).toMatchObject({
      packs: {},
      fed: 'unknown',
      power: 'unknown',
      slurm: null,
      latched: false,
      group: 'fn_compute',
      rack: 'r01',
      rackGroup: 'rack_r01',
    });
  });

  it('gives one tile per source', () => {
    expect(snapshot.sources.slurm).toEqual({
      state: 'ok',
      text: 'slurm text',
      version: '1.0.0',
      asOf: T * 1000,
      refresh: 30,
      failure: null,
    });
    expect(snapshot.sources.alertmanager).toEqual({
      state: 'ok',
      text: '0 firing',
      version: null,
      asOf: T * 1000,
      refresh: 1,
      failure: null,
    });
  });

  it('gives a pack that did not answer an unknown tile, with no refresh period', () => {
    const empty = read({ ...wire, summaries: [] });
    expect(empty.sources.operation).toEqual({
      state: 'unknown',
      text: '',
      version: null,
      asOf: 0,
      refresh: null,
      failure: null,
    });
  });

  describe('when a read is missing, late or failed', () => {
    const AUDIT =
      'AUDIT user="jdoe" pack="operation" action="power" hosts="b" result="ok" job="" message="off"';
    const packJob = (job: string, action: string): PackJob => ({
      job,
      action,
      host: 'a',
      by: 'jdoe',
      state: 'running',
      message: 'Running',
      started: T,
      ended: null,
    });
    // Every read with something to show. The tools: 2 firing alerts, 1 silenced, 1 pending, 1 pack event.
    const whole = (): WireParts =>
      partsOf(
        {
          ...wire,
          alerts: amAlerts as AmAlertV2[],
          silences: [
            {
              id: 's-1',
              matchers: [{ name: 'host', value: 'svc4', isRegex: false }],
              annotations: {},
              createdBy: 'jdoe',
              comment: 'clock',
              startsAt: '2026-11-15T09:30:00.000Z',
              endsAt: '2026-11-15T13:30:00.000Z',
              updatedAt: '2026-11-15T09:30:00.000Z',
              status: { state: 'active' },
            },
          ],
          pending: promAlerts as PromAlertsResponse,
          audit: {
            status: 'success',
            data: {
              resultType: 'streams',
              result: [
                {
                  stream: { app: 'bluebanquise-operation-api' },
                  values: [[`${T}000000000`, AUDIT]],
                },
              ],
            },
          },
          supervisionEvents: {
            a: {
              events: [
                { number: 7, kind: 'Error', time: '2026-11-15T09:26:00Z', message: 'failed: ssh' },
              ],
            },
          },
          packJobs: {
            supervision: [packJob('p-1', 'probe')],
            operation: [packJob('o-1', 'power')],
            slurm: [packJob('s-1', 'drain')],
          },
          jobs: slurmrestdJobs as SlurmrestdJobs,
        },
        inventory,
        NOW
      );
    const snap = (parts: Partial<WireParts>, now = NOW) =>
      fromWire({ ...whole(), ...parts }, now, REFRESH);
    const failure: ReadFailure = {
      kind: 'down',
      message: 'x',
      since: NOW - 30_000,
      count: 3,
      refusedLogin: false,
    };
    const once: ReadFailure = { ...failure, count: 1 };
    const LATE = NOW - 40_000;
    /** The same answer, read at another time or with a failure since. */
    const but = <T>(part: Part<T>, over: { at?: number; failure?: ReadFailure }): Part<T> =>
      part.at === null ? part : { ...part, ...over };

    describe('the hosts of the alerts', () => {
      const labelled = (labels: Record<string, string>): AmAlertV2 => ({
        ...(amAlerts as AmAlertV2[])[1],
        labels,
      });
      const alerts: Part<AmAlertV2[]> = {
        data: [
          labelled({ alertname: 'NodeDown', instance: 'a-bmc:9290' }),
          labelled({ alertname: 'Watchdog', instance: 'prometheus:9090' }),
        ],
        at: NOW,
        failure: null,
      };
      const hostsOf = (parts: Partial<WireParts>) =>
        snap({ alerts, pending: NO_PART, ...parts }).alerts.map((x) => x.host);

      it('are those of the inventory, once it answered', () => {
        expect(hostsOf({})).toEqual(['a', null]);
      });

      it('are those of its last answer when it fails since', () => {
        expect(hostsOf({ inventory: but(whole().inventory, { failure }) })).toEqual(['a', null]);
      });

      it('are those the labels give while it has not answered', () => {
        expect(hostsOf({ inventory: NO_PART })).toEqual(['a', 'prometheus']);
      });

      it('follow the rules of the site, and an ignored alert is not counted', () => {
        const rules: AlertRules = {
          ...DEFAULT_ALERT_RULES,
          bmcName: '{host}-ipmi',
          ignore: [{ name: 'alertname', op: '=', value: 'Watchdog' }],
        };
        const parts = { ...whole(), alerts, pending: NO_PART };
        const { alerts: read, sources } = fromWire(parts, NOW, REFRESH, rules);
        expect(read.map((x) => [x.name, x.host])).toEqual([['NodeDown', null]]);
        expect(sources.alertmanager.text).toBe('1 firing');
      });
    });

    it('says how much each tool gave, when it was read and how often it is', () => {
      const { sources } = fromWire(whole(), NOW + 500, {
        alertmanager: 10,
        prometheus: 15,
        loki: 30,
      });
      const tile = { state: 'ok', version: null, asOf: NOW, failure: null };
      expect(sources.alertmanager).toEqual({ ...tile, text: '2 firing', refresh: 10 });
      expect(sources.prometheus).toEqual({ ...tile, text: '1 pending', refresh: 15 });
      expect(sources.loki).toEqual({ ...tile, text: '1 pack event in 24 h', refresh: 30 });
    });

    it('gives the pending and the firing alerts of Prometheus as the rules see them', () => {
      // Without the inventory, which has neither host, the labels say which.
      const { ruleAlerts } = snap({ inventory: NO_PART });
      expect(ruleAlerts.map((a) => [a.name, a.host, a.state])).toEqual([
        ['HostOutOfMemory', 'mg1', 'pending'],
        ['NodeDown', 'c129', 'firing'],
      ]);
    });

    it.each([
      'alerts',
      'silences',
      'pending',
      'audit',
      'jobs',
      'supervisionHosts',
      'slurmHosts',
      'supervisionEvents',
      'inventory',
    ] as const)('gives a snapshot without %s', (key) => {
      expect(() => snap({ [key]: NO_PART })).not.toThrow();
    });

    const jobsOf = (s: Omit<Snapshot, 'board'>, pack: string) =>
      s.actions.filter((a) => a.pack === pack).map((a) => a.id);
    // The reads with no tile, each with what the snapshot holds of it.
    const UNTILED = {
      audit: (s) => s.events.filter((e) => e.kind === 'AUDIT').map((e) => e.text),
      supervisionEvents: (s) => s.events.filter((e) => e.kind !== 'AUDIT').map((e) => e.text),
      supervisionJobs: (s) => jobsOf(s, 'supervision'),
      operationJobs: (s) => jobsOf(s, 'operation'),
      slurmJobs: (s) => jobsOf(s, 'slurm'),
      jobs: (s) => [...s.jobs.running, ...s.jobs.pending].map((j) => j.id),
    } satisfies Record<string, (s: Omit<Snapshot, 'board'>) => unknown[]>;
    const GIVEN = {
      audit: ['power: off'],
      supervisionEvents: ['failed: ssh'],
      supervisionJobs: ['p-1'],
      operationJobs: ['o-1'],
      slurmJobs: ['s-1'],
      jobs: [48107, 48121, 48055],
    };
    const untiled = (s: Omit<Snapshot, 'board'>) =>
      Object.fromEntries(Object.entries(UNTILED).map(([key, held]) => [key, held(s)]));

    it('holds what the audit, the events and the jobs answered', () => {
      expect(untiled(snap({}))).toEqual(GIVEN);
    });

    it.each(['audit', 'supervisionEvents', 'jobs'] as const)(
      'loses what %s would give when it never answered, and nothing else',
      (key) => {
        expect(untiled(snap({ [key]: NO_PART }))).toEqual({ ...GIVEN, [key]: [] });
      }
    );

    it.each(['supervision', 'operation', 'slurm'] as const)(
      'loses the jobs of %s when it never gave them, and nothing else',
      (pack) => {
        const packJobs = { ...whole().packJobs, [pack]: NO_PART };
        expect(untiled(snap({ packJobs }))).toEqual({ ...GIVEN, [`${pack}Jobs`]: [] });
      }
    );

    it('gives empty lists before the first answer of any source', () => {
      const never = { asOf: null, failure: null };
      const { sources, ...rest } = fromWire(NO_PARTS, NOW, REFRESH);
      expect(rest).toEqual({
        now: NOW,
        hosts: [],
        inventory: [],
        reads: {
          inventory: never,
          alerts: never,
          silences: never,
          pending: never,
          jobs: never,
          supervisionSummary: never,
          operationSummary: never,
          slurmSummary: never,
          supervisionHosts: never,
          slurmHosts: never,
          operationJobs: never,
          slurmJobs: never,
          audit: never,
          board: never,
        },
        alerts: [],
        ruleAlerts: [],
        auditCut: false,
        unreached: [],
        silences: [],
        jobs: { running: [], pending: [] },
        jobCounts: null,
        events: [],
        actions: [],
        notifications: [],
      });
      expect(Object.values(sources)).toHaveLength(6);
      for (const tile of Object.values(sources)) {
        expect(tile).toMatchObject({ state: 'unknown', asOf: 0, text: '', version: null });
      }
    });

    describe("the count of Loki's tile", () => {
      const DAY = 24 * 3_600_000;
      /** The audit with one line at each of these ages, in ms. */
      const read = (ages: number[], line = AUDIT, more = false) => {
        const values = ages.map((age, i): [string, string] => [
          `${BigInt(NOW - age) * 1_000_000n + BigInt(i)}`,
          line,
        ]);
        const result = [{ stream: { app: 'bluebanquise-operation-api' }, values }];
        const lines: LokiQueryResponse = {
          status: 'success',
          data: { resultType: 'streams', result },
        };
        return snap({ audit: { data: { lines, more }, at: NOW, failure: null } });
      };
      const textOf = (...given: Parameters<typeof read>) => read(...given).sources.loki.text;
      const many = (n: number) => Array.from({ length: n }, () => 1000);

      it.each([
        [[], 'No pack event in 24 h'],
        [[0], '1 pack event in 24 h'],
        [many(12), '12 pack events in 24 h'],
        [many(1200), '1200 pack events in 24 h'],
      ])('says how many the packs wrote', (ages, text) => {
        expect(textOf(ages)).toBe(text);
      });

      it('says that Loki has others', () => {
        expect(textOf(many(1200), AUDIT, true)).toBe('More than 1000 pack events in 24 h');
        expect(read([0], AUDIT, true).auditCut).toBe(true);
        expect(read([0]).auditCut).toBe(false);
      });

      it('leaves out the events older than a day, and the lines that are no event', () => {
        expect(textOf([0, DAY, DAY + 1])).toBe('2 pack events in 24 h');
        expect(textOf([0], 'AUDIT of the disks')).toBe('No pack event in 24 h');
      });
    });

    it.each([
      ['alertmanager', { alerts: NO_PART, silences: NO_PART }],
      ['prometheus', { pending: NO_PART }],
      ['loki', { audit: NO_PART }],
    ] as const)('%s has no age and no count when it never answered', (tool, parts) => {
      const { sources } = snap(parts);
      expect(sources[tool]).toMatchObject({ state: 'unknown', asOf: 0, text: '' });
      const others = { ...sources, [tool]: null };
      expect(others).toEqual({ ...snap({}).sources, [tool]: null });
    });

    it.each([
      ['alertmanager', 'alerts', '2 firing'],
      ['prometheus', 'pending', '1 pending'],
      ['loki', 'audit', '1 pack event in 24 h'],
    ] as const)('keeps the last data of %s, with its own time', (tool, key, text) => {
      const late = snap({ [key]: but<unknown>(whole()[key], { at: LATE, failure }) });
      const fresh = snap({});
      expect(late.alerts).toEqual(fresh.alerts);
      expect(late.alerts).toHaveLength(4);
      expect(late.sources[tool]).toMatchObject({ state: 'unknown', asOf: LATE, text, failure });
    });

    it('one read without an answer changes nothing on the tile', () => {
      const { sources } = snap({ pending: but(whole().pending, { failure: once }) });
      expect(sources).toEqual(snap({}).sources);
    });

    it('one refusal makes the tile unknown at once', () => {
      const refused: ReadFailure = { ...once, kind: 'refused' };
      const { sources } = snap({ pending: but(whole().pending, { failure: refused }) });
      expect(sources.prometheus).toMatchObject({
        state: 'unknown',
        asOf: NOW,
        text: '1 pending',
        failure: refused,
      });
    });

    it('says the older failure when both reads of Alertmanager fail', () => {
      const older: ReadFailure = { ...failure, since: failure.since - 5000, message: 'y' };
      const both = snap({
        alerts: but(whole().alerts, { failure }),
        silences: but(whole().silences, { failure: older }),
      });
      expect(both.sources.alertmanager.failure).toEqual(older);
      // One that does not hold yet is not the tile's, however old.
      const one = snap({
        alerts: but(whole().alerts, { failure }),
        silences: but(whole().silences, { failure: { ...older, count: 1 } }),
      });
      expect(one.sources.alertmanager.failure).toEqual(failure);
    });

    /** The part of each read of `Snapshot.reads`, and the parts with another in its place. */
    const READS: Record<
      Exclude<keyof Snapshot['reads'], 'board'>,
      [(p: WireParts) => Part<unknown>, (part: Part<never>) => Partial<WireParts>]
    > = {
      inventory: [(p) => p.inventory, (inventory) => ({ inventory })],
      alerts: [(p) => p.alerts, (alerts) => ({ alerts })],
      silences: [(p) => p.silences, (silences) => ({ silences })],
      pending: [(p) => p.pending, (pending) => ({ pending })],
      jobs: [(p) => p.jobs, (jobs) => ({ jobs })],
      supervisionSummary: [
        (p) => p.summaries.supervision,
        (supervision) => ({ summaries: { ...whole().summaries, supervision } }),
      ],
      operationSummary: [
        (p) => p.summaries.operation,
        (operation) => ({ summaries: { ...whole().summaries, operation } }),
      ],
      slurmSummary: [
        (p) => p.summaries.slurm,
        (slurm) => ({ summaries: { ...whole().summaries, slurm } }),
      ],
      supervisionHosts: [(p) => p.supervisionHosts, (supervisionHosts) => ({ supervisionHosts })],
      slurmHosts: [(p) => p.slurmHosts, (slurmHosts) => ({ slurmHosts })],
      operationJobs: [
        (p) => p.packJobs.operation,
        (operation) => ({ packJobs: { ...whole().packJobs, operation } }),
      ],
      slurmJobs: [
        (p) => p.packJobs.slurm,
        (slurm) => ({ packJobs: { ...whole().packJobs, slurm } }),
      ],
      audit: [(p) => p.audit, (audit) => ({ audit })],
    };

    it.each(Object.keys(READS) as (keyof typeof READS)[])(
      'says of %s when it answered, and its failure from the first',
      (key) => {
        const [partOf, putBack] = READS[key];
        const all = snap({}).reads;
        expect(all[key]).toEqual({ asOf: NOW, failure: null });
        const late = but(partOf(whole()), { at: LATE, failure: once }) as Part<never>;
        expect(snap(putBack(late)).reads).toEqual({ ...all, [key]: { asOf: LATE, failure: once } });
        const never = snap(putBack({ ...NO_PART, failure }));
        expect(never.reads).toEqual({ ...all, [key]: { asOf: null, failure } });
      }
    );

    it('says of the board what its source does, which reads it apart', () => {
      const board = { asOf: LATE, failure: once };
      expect(snap({ board }).reads).toEqual({ ...snap({}).reads, board });
    });

    it.each(['alerts', 'silences'] as const)(
      'Alertmanager is as old as its %s when they are the older read',
      (key) => {
        const { sources } = snap({ [key]: but<unknown>(whole()[key], { at: LATE }) });
        expect(sources.alertmanager).toMatchObject({ state: 'ok', asOf: LATE, text: '2 firing' });
      }
    );

    it('Alertmanager is unknown when its silences fail or never came', () => {
      const failed = snap({ silences: but(whole().silences, { failure }) });
      expect(failed.sources.alertmanager).toMatchObject({ state: 'unknown', asOf: NOW });
      expect(failed.silences).toHaveLength(1);
      const never = snap({ silences: NO_PART });
      // As old as the read that answered.
      expect(never.sources.alertmanager).toMatchObject({
        state: 'unknown',
        asOf: NOW,
        text: '2 firing',
        failure: null,
      });
      expect(never.alerts).toHaveLength(4);
    });

    /** The parts with another summary for one pack: `over` changes the one it had. */
    const summaryBut = (
      pack: keyof WireParts['summaries'],
      over: { at?: number; failure?: ReadFailure }
    ) => {
      const { summaries } = whole();
      return { summaries: { ...summaries, [pack]: but(summaries[pack], over) } };
    };
    const absent = (count: number): ReadFailure => ({ ...failure, kind: 'absent', count });

    describe('a pack whose summary is a 404', () => {
      it('is not installed from the first one, when it never answered', () => {
        const slurm = { ...NO_PART, failure: absent(1) };
        const s = snap({ summaries: { ...whole().summaries, slurm } });
        expect(s.sources.slurm).toEqual({
          state: 'unknown',
          text: '',
          version: null,
          asOf: 0,
          refresh: null,
          failure: absent(1),
        });
        expect(isInstalled(s.sources.slurm)).toBe(false);
        expect(isInstalled(s.sources.operation)).toBe(true);
        expect(s.hosts.every((h) => !('slurm' in h.packs) && h.slurm === null)).toBe(true);
      });

      it('leaves nothing of Slurm once confirmed, when it had answered', () => {
        const s = snap(summaryBut('slurm', { failure: absent(2) }));
        expect(s.sources.slurm).toMatchObject({ state: 'unknown', asOf: 0, failure: absent(2) });
        expect(isInstalled(s.sources.slurm)).toBe(false);
        for (const host of s.hosts) {
          expect(host.packs).not.toHaveProperty('slurm');
          expect(host).toMatchObject({ slurm: null, slurmReason: '', partitions: [] });
        }
        expect(untiled(s)).toEqual({ ...GIVEN, slurmJobs: [] });
        const never = { asOf: null, failure: null };
        expect(s.reads).toEqual({
          ...snap({}).reads,
          slurmSummary: { asOf: null, failure: absent(2) },
          slurmHosts: never,
          slurmJobs: never,
        });
      });

      it('leaves no error, no failed check and no event of Supervision', () => {
        const s = snap(summaryBut('supervision', { failure: absent(2) }));
        for (const host of s.hosts) {
          expect(host.packs).not.toHaveProperty('supervision');
          expect(host).toMatchObject({ latched: false, failed: [] });
        }
        // The other packs still say what they know of a host.
        expect(s.hosts[1].fed).toBe('error');
        expect(untiled(s)).toEqual({ ...GIVEN, supervisionEvents: [], supervisionJobs: [] });
      });
    });

    describe('a summary that names no host', () => {
      const empty = (pack: 'slurm' | 'operation') => {
        const summaries = whole().summaries;
        const part = summaries[pack];
        const data = { ...part.data!, hosts: {} };
        return snap({ summaries: { ...summaries, [pack]: { ...part, data } } });
      };

      it('is no answer about the nodes for Slurm, whose tile stays', () => {
        const { reads, sources } = empty('slurm');
        expect(reads.slurmSummary).toEqual({ asOf: null, failure: null });
        expect(sources.slurm).toEqual(snapshot.sources.slurm);
      });

      it('is an answer for another pack', () => {
        expect(empty('operation').reads.operationSummary.asOf).toBe(NOW);
      });
    });

    describe('an installed Supervision that never answered', () => {
      it.each([
        ['yet', null],
        ['and is down', failure],
        ['and refuses', { ...once, kind: 'refused' as const }],
      ])('%s leaves every host unknown', (_, why) => {
        const supervision = { ...NO_PART, failure: why };
        const s = snap({ summaries: { ...whole().summaries, supervision } });
        expect(isInstalled(s.sources.supervision)).toBe(true);
        // Slurm calls it OK.
        expect(s.hosts[0]).toMatchObject({
          packs: { supervision: 'unknown', operation: 'ok', slurm: 'ok' },
          fed: 'unknown',
          failed: [],
          latched: false,
        });
        expect(s.hosts[3].packs).toEqual({ supervision: 'unknown' });
      });

      it('is not what an absent Operation or Slurm that never answered does', () => {
        const summaries = { ...whole().summaries, operation: NO_PART, slurm: NO_PART };
        expect(snap({ summaries }).hosts[1].packs).toEqual({ supervision: 'ok' });
      });
    });

    // The federator's rule: old data is gray, a pack that does not answer is not used.
    describe('a pack that does not answer', () => {
      const refused: ReadFailure = { ...failure, kind: 'refused' };
      const aged = (part: Part<SummaryV1>): Part<SummaryV1> => {
        const data = part.data!;
        const old = Object.entries(data.hosts).map(([name, h]) => [name, { ...h, as_of: T - 91 }]);
        return { ...part, at: NOW, data: { ...data, hosts: Object.fromEntries(old) } };
      };
      const silent = (id: keyof WireParts['summaries'], why: ReadFailure | null, old: boolean) => {
        const { summaries } = why === null ? whole() : summaryBut(id, { failure: why });
        const part = summaries[id];
        return snap({ summaries: { ...summaries, [id]: old ? aged(part) : part } });
      };

      it.each([
        ['is silent', failure, false],
        ['is silent, with old data', failure, true],
        ['refuses the account', refused, false],
      ])('is left out of the state of its hosts when it %s', (_, why, old) => {
        const [, b] = silent('slurm', why, old).hosts;
        // The others call it OK. What Slurm said last stays on its own layer.
        expect(b).toMatchObject({ fed: 'ok', slurm: 'down' });
        expect(b.packs.slurm).toBe(old ? 'unknown' : 'error');
      });

      it.each([
        ['one failure', once, false, 'error'],
        ['old data in a good answer', null, true, 'unknown'],
      ] as const)('still counts after %s', (_, why, old, fed) => {
        expect(silent('slurm', why, old).hosts[1].fed).toBe(fed);
      });

      it('hides no error of its own under a maintenance', () => {
        const [first] = wire.supervisionHosts.hosts;
        const list = { ...wire.supervisionHosts, hosts: [first] };
        const supervisionHosts = { data: list, at: NOW, failure: null };
        // Operation finds the BMC of c in error.
        expect(snap({ supervisionHosts }).hosts[2].hiddenError).toBe(true);
        const s = snap({ supervisionHosts, ...summaryBut('operation', { failure }) });
        expect(s.hosts[2]).toMatchObject({ fed: 'maintenance', hiddenError: false });
      });

      it('leaves gray a host that no other pack knows', () => {
        const { summaries } = summaryBut('slurm', { failure });
        const gone = { ...NO_PART, failure: absent(2) };
        const s = snap({ summaries: { ...summaries, supervision: gone, operation: gone } });
        expect(s.hosts.map((h) => h.fed)).toEqual(Array(4).fill('unknown'));
      });

      it('grays its hosts when it is Supervision, once its data is old', () => {
        // Slurm and Operation call it OK.
        expect(silent('supervision', failure, false).hosts[0].fed).toBe('error');
        expect(silent('supervision', failure, true).hosts[0].fed).toBe('unknown');
      });
    });

    describe('the errors of a host', () => {
      /** Host a, as the summary has it and as the list, which may be older, does. */
      const hostWith = (
        [state, text]: [SummaryV1['cluster']['state'], string],
        listed: { latched: boolean; failed: string[] }
      ) => {
        const supervision = pack('supervision', { a: contractHost(state, text) });
        const summaries = {
          ...whole().summaries,
          supervision: { data: supervision, at: NOW, failure: null },
        };
        const [first] = wire.supervisionHosts.hosts;
        const hosts = [{ ...first, ...listed }];
        const list = { data: { ...wire.supervisionHosts, hosts }, at: LATE, failure: null };
        const { failed, latched } = snap({ summaries, supervisionHosts: list }).hosts[0];
        return { failed, latched };
      };
      const OLD = { latched: true, failed: ['ssh'] };

      it('are none for one the summary calls OK, whatever an older list says', () => {
        expect(hostWith(['ok', 'ok'], OLD)).toEqual({ failed: [], latched: false });
      });

      it.each([true, false])(
        'take the checks of the text and latched, %s, of the list',
        (latched) => {
          expect(hostWith(['error', 'failed: check_ping'], { latched, failed: ['ssh'] })).toEqual({
            failed: ['check_ping'],
            latched,
          });
        }
      );

      it('are to acknowledge when the text says so, whatever an older list says', () => {
        const listed = { latched: false, failed: ['ssh'] };
        expect(hostWith(['error', 'error not acknowledged'], listed)).toEqual({
          failed: [],
          latched: true,
        });
      });

      it('come from the list for one in maintenance', () => {
        expect(hostWith(['maintenance', 'maintenance'], OLD)).toEqual(OLD);
      });

      it('are none for one the summary does not have', () => {
        const supervision = { data: pack('supervision', {}), at: NOW, failure: null };
        const s = snap({ summaries: { ...whole().summaries, supervision } });
        for (const host of s.hosts) expect(host).toMatchObject({ failed: [], latched: false });
      });
    });

    describe('the probes of a host that were not checked', () => {
      const TEMPERATURE = 'check_prometheus@node_temperature';
      /** Host a, as the summary has it at `asOf` and as the list does. */
      const hostWith = (
        [state, text]: [SummaryV1['cluster']['state'], string],
        not_checked: string[] | undefined,
        { asOf = T, last_probe = '2026-11-15T09:26:00Z' as string | null } = {}
      ) => {
        const a = { ...contractHost(state, text), as_of: asOf };
        const supervision = { data: pack('supervision', { a }), at: NOW, failure: null };
        const [first] = wire.supervisionHosts.hosts;
        const hosts = [{ ...first, state, failed: [], not_checked, last_probe }];
        const list = { data: { ...wire.supervisionHosts, hosts }, at: NOW, failure: null };
        const summaries = { ...whole().summaries, supervision };
        return snap({ summaries, supervisionHosts: list }).hosts[0];
      };

      it('are read whatever its state', () => {
        for (const state of ['ok', 'error', 'maintenance', 'unknown'] as const) {
          expect(hostWith([state, state], [TEMPERATURE]).notChecked).toEqual([TEMPERATURE]);
        }
      });

      it('are none on a site that does not say, and for a host that is not in the list', () => {
        expect(hostWith(['ok', 'ok'], undefined).notChecked).toEqual([]);
        expect(at('b').notChecked).toEqual([]);
      });

      it('leave it with none checked when Supervision has fresh data and calls it unknown', () => {
        const unknown = ['unknown', ''] as [SummaryV1['cluster']['state'], string];
        expect(hostWith(unknown, [TEMPERATURE])).toMatchObject({
          packs: { supervision: 'unknown' },
          noneChecked: true,
        });
        expect(hostWith(['ok', 'ok'], [TEMPERATURE]).noneChecked).toBe(false);
        // Unknown for another reason: old data, no pass, a site that does not say.
        expect(hostWith(unknown, [TEMPERATURE], { asOf: T - 91 }).noneChecked).toBe(false);
        expect(hostWith(unknown, [TEMPERATURE], { last_probe: null }).noneChecked).toBe(false);
        expect(hostWith(unknown, []).noneChecked).toBe(false);
        expect(hostWith(unknown, undefined).noneChecked).toBe(false);
      });
    });

    it('a Slurm that has not read its nodes yet has not answered', () => {
      const empty = { hosts: [], cpus: {}, jobs: {}, as_of: null };
      const slurmHosts = {
        data: { ...wire.slurmHosts, ...empty },
        at: NOW,
        failure: null,
      };
      const { reads, hosts } = snap({ slurmHosts });
      expect(reads.slurmHosts).toEqual({ asOf: null, failure: null });
      expect(hosts[0].partitions).toEqual([]);
    });

    it('reads the time of a reason in the zone of the Slurm server', () => {
      const [node] = wire.slurmHosts.hosts;
      const drained = { ...node, reason: 'DIMM', reason_time: '2026-12-24T12:00:00' };
      const slurmHosts = {
        data: { ...wire.slurmHosts, hosts: [drained] },
        at: NOW,
        failure: null,
      };
      const parts = { ...whole(), slurmHosts };
      const { hosts } = fromWire(parts, NOW, REFRESH, DEFAULT_ALERT_RULES, 'Asia/Tokyo');
      expect(hosts[0].slurmReasonAt).toBe(Date.parse('2026-12-24T03:00:00Z'));
    });

    describe('the tile of a pack', () => {
      it.each([
        ['supervision', { supervisionHosts: but(whole().supervisionHosts, { failure }) }],
        ['slurm', { slurmHosts: but(whole().slurmHosts, { failure }) }],
        [
          'operation',
          {
            packJobs: {
              ...whole().packJobs,
              operation: but(whole().packJobs.operation, { failure }),
            },
          },
        ],
        [
          'slurm',
          { packJobs: { ...whole().packJobs, slurm: but(whole().packJobs.slurm, { failure }) } },
        ],
      ] as const)('of %s is unknown when a list of it fails', (id, parts) => {
        const { sources } = snap(parts);
        const fresh = snap({}).sources;
        expect(sources).toEqual({ ...fresh, [id]: { ...fresh[id], state: 'unknown', failure } });
      });

      it('has the failure that began first', () => {
        const older: ReadFailure = { ...failure, since: failure.since - 5000, message: 'y' };
        const list = (of: ReadFailure) => ({
          slurmHosts: but(whole().slurmHosts, { failure: of }),
        });
        const both = { ...summaryBut('slurm', { failure }), ...list(older) };
        expect(snap(both).sources.slurm.failure).toEqual(older);
        const other = { ...summaryBut('slurm', { failure: older }), ...list(failure) };
        expect(snap(other).sources.slurm.failure).toEqual(older);
      });

      it('counts for nothing a list never asked, as for a viewer', () => {
        const parts = {
          supervisionHosts: NO_PART,
          slurmHosts: NO_PART,
          packJobs: { supervision: NO_PART, operation: NO_PART, slurm: NO_PART },
        };
        expect(snap(parts).sources).toEqual(snap({}).sources);
      });

      it('does not take the 404 of a list for a pack that is not installed', () => {
        const slurmHosts = { ...NO_PART, failure: absent(3) };
        const answered = snap({ slurmHosts }).sources.slurm;
        expect(answered).toMatchObject({ state: 'unknown', failure: absent(3) });
        expect(isInstalled(answered)).toBe(true);
        const summaries = { ...whole().summaries, slurm: { ...NO_PART, failure: once } };
        expect(isInstalled(snap({ summaries, slurmHosts }).sources.slurm)).toBe(true);
      });
    });

    it('a pack without a summary leaves no opinion on any host', () => {
      const s = snap({ summaries: { ...whole().summaries, slurm: NO_PART } });
      expect(s.hosts).toHaveLength(4);
      expect(s.hosts.every((h) => !('slurm' in h.packs) && h.slurm === null)).toBe(true);
      expect(s.sources.slurm).toMatchObject({ state: 'unknown', asOf: 0, text: '' });
      // Its list of nodes is another read: what it says stays.
      expect(s.hosts[0].partitions).toEqual(['cpu', 'debug']);
    });

    it('a pack that stopped answering has an unknown tile, as old as its data', () => {
      const { summaries } = whole();
      const slurm = but(summaries.slurm, { at: NOW + 20_000, failure });
      const s = snap({ summaries: { ...summaries, slurm } }, NOW + 25_000);
      expect(s.sources.slurm).toEqual({
        state: 'unknown',
        text: 'slurm text',
        version: '1.0.0',
        asOf: NOW,
        refresh: 30,
        failure,
      });
      expect(s.sources.operation.state).toBe('ok');
    });

    it('a pack that missed one read keeps its tile', () => {
      const { summaries } = whole();
      const slurm = but(summaries.slurm, { failure: once });
      expect(snap({ summaries: { ...summaries, slurm } }).sources).toEqual(snap({}).sources);
    });

    it('the hosts of a pack that stopped answering turn unknown after 3 refresh periods', () => {
      const { summaries } = whole();
      const parts = { summaries: { ...summaries, slurm: but(summaries.slurm, { failure }) } };
      expect(snap(parts, NOW + 90_000).hosts[1].packs.slurm).toBe('error');
      expect(snap(parts, NOW + 90_001).hosts[1].packs.slurm).toBe('unknown');
    });

    it('a list of hosts that never came takes its own fields only', () => {
      const [a, , c] = snap({ supervisionHosts: NO_PART }).hosts;
      // The summary's text has the checks that fail, for a viewer too.
      expect(a).toMatchObject({
        failed: ['ssh', 'ssh_check_dmesg_errors'],
        latched: false,
        packs: { supervision: 'error' },
      });
      expect(c).toMatchObject({ latched: false, packs: { supervision: 'maintenance' } });
      expect(snap({ slurmHosts: NO_PART }).hosts[0]).toMatchObject({
        slurm: 'mix',
        slurmReason: '',
        slurmReasonAt: null,
        partitions: [],
      });
    });
  });
});
