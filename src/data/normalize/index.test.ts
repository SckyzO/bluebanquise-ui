import { describe, expect, it } from 'vitest';
import amAlerts from '../fixtures/am-alerts.json';
import lokiQueryRange from '../fixtures/loki-query-range.json';
import promAlerts from '../fixtures/prom-alerts.json';
import slurmrestdJobs from '../fixtures/slurmrestd-jobs.json';
import { DEFAULT_ALERT_RULES, type AlertRules } from '../hostOf';
import type { InventoryHost, ReadFailure, Snapshot } from '../model';
import type {
  AmAlertV2,
  LokiQueryResponse,
  PromAlertsResponse,
  PromQueryRangeResponse,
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
  const matrix = (name: string, values: [number, string][]): PromQueryRangeResponse => ({
    status: 'success',
    data: { resultType: 'matrix', result: [{ metric: { __name__: name }, values }] },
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
        a: contractHost('ok', 'ok'),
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
      counts: { ok: 2, error: 0, maintenance: 1, unknown: 0 },
    },
    alerts: [],
    silences: [],
    pending: { status: 'success', data: { alerts: [] } },
    logs: { status: 'success', data: { resultType: 'streams', result: [] } },
    metrics: {
      cpuAllocRatio: matrix('cluster:slurm_cpus_alloc:ratio', [[T, '0.5']]),
      gpuAllocRatio: matrix('cluster:slurm_gpus_alloc:ratio', []),
    },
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

  it('reads the cluster metrics, an empty series for a query that found nothing', () => {
    const { metrics } = read(wire);
    expect(metrics.cpuAllocRatio).toEqual({
      name: 'cluster:slurm_cpus_alloc:ratio',
      points: [{ t: T * 1000, v: 0.5 }],
    });
    expect(metrics.gpuAllocRatio).toEqual({ name: 'cluster:slurm_gpus_alloc:ratio', points: [] });
  });

  it('drops the NaN samples of a GPU ratio on a cluster with no GPU, as an empty series', () => {
    // slurm_gpus_total is 0: the ratio is 0 / 0, and Prometheus answers "NaN" samples.
    const nan = matrix('', [
      [T, 'NaN'],
      [T + 5, 'NaN'],
    ]);
    const { metrics } = read({ ...wire, metrics: { ...wire.metrics, gpuAllocRatio: nan } });
    expect(metrics.gpuAllocRatio.points).toEqual([]);
  });

  it('reads a series whose result carries no __name__, as an expression answers', () => {
    const bare: PromQueryRangeResponse = {
      status: 'success',
      data: { resultType: 'matrix', result: [{ metric: {}, values: [[T, '0.5']] }] },
    };
    const { metrics } = read({ ...wire, metrics: { ...wire.metrics, gpuAllocRatio: bare } });
    expect(metrics.gpuAllocRatio).toEqual({ name: '', points: [{ t: T * 1000, v: 0.5 }] });
  });

  describe('when a read is missing, late or failed', () => {
    const AUDIT =
      'AUDIT user="jdoe" pack="operation" action="power" hosts="b" result="ok" job="" message="off"';
    // Every read with something to show. The tools: 2 firing alerts, 1 silenced, 1 pending, 4 lines.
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
          logs: lokiQueryRange as unknown as LokiQueryResponse,
          audit: {
            status: 'success',
            data: {
              resultType: 'streams',
              result: [
                {
                  stream: { unit: 'bluebanquise-operation-api' },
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
            supervision: [
              {
                job: 'p-1',
                action: 'probe',
                host: 'a',
                by: 'jdoe',
                state: 'running',
                message: 'Probe running',
                started: T,
                ended: null,
              },
            ],
            operation: [],
            slurm: [],
          },
          jobs: slurmrestdJobs as SlurmrestdJobs,
        },
        inventory,
        NOW
      );
    const snap = (parts: Partial<WireParts>, now = NOW) =>
      fromWire({ ...whole(), ...parts }, now, REFRESH);
    const failure: ReadFailure = { kind: 'down', message: 'x', since: NOW - 30_000, count: 3 };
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
      expect(sources.loki).toEqual({ ...tile, text: '4 lines', refresh: 30 });
    });

    it('gives the pending and the firing alerts of Prometheus as the rules see them', () => {
      // Without the inventory, which has neither host, the labels say which.
      const { ruleAlerts } = snap({ inventory: NO_PART });
      expect(ruleAlerts.map((a) => [a.name, a.host, a.state])).toEqual([
        ['NodeDown', 'c129', 'firing'],
        ['NodeMemoryPressure', 'c288', 'pending'],
      ]);
    });

    it.each([
      'alerts',
      'silences',
      'pending',
      'logs',
      'audit',
      'jobs',
      'supervisionHosts',
      'slurmHosts',
      'supervisionEvents',
      'packJobs',
      'inventory',
    ] as const)('gives a snapshot without %s', (key) => {
      expect(() => snap({ [key]: NO_PART })).not.toThrow();
    });

    // The reads with no tile, each with what the snapshot holds of it.
    const UNTILED = {
      audit: (s) => s.events.filter((e) => e.kind === 'AUDIT').map((e) => e.text),
      supervisionEvents: (s) => s.events.filter((e) => e.kind !== 'AUDIT').map((e) => e.text),
      packJobs: (s) => s.actions.map((a) => a.id),
      jobs: (s) => [...s.jobs.running, ...s.jobs.pending].map((j) => j.id),
    } satisfies Record<string, (s: Omit<Snapshot, 'board'>) => unknown[]>;
    const GIVEN = {
      audit: ['power: off'],
      supervisionEvents: ['failed: ssh'],
      packJobs: ['p-1'],
      jobs: [48107, 48121, 48055],
    };
    const untiled = (s: Omit<Snapshot, 'board'>) =>
      Object.fromEntries(Object.entries(UNTILED).map(([key, held]) => [key, held(s)]));

    it('holds what the audit, the events and the jobs answered', () => {
      expect(untiled(snap({}))).toEqual(GIVEN);
    });

    it.each(['audit', 'supervisionEvents', 'packJobs', 'jobs'] as const)(
      'loses what %s would give when it never answered, and nothing else',
      (key) => {
        expect(untiled(snap({ [key]: NO_PART }))).toEqual({ ...GIVEN, [key]: [] });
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
          packJobs: never,
        },
        alerts: [],
        ruleAlerts: [],
        unreached: [],
        silences: [],
        logs: [],
        jobs: { running: [], pending: [] },
        events: [],
        actions: [],
        metrics: {
          cpuAllocRatio: { name: '', points: [] },
          gpuAllocRatio: { name: '', points: [] },
        },
        notifications: [],
      });
      expect(Object.values(sources)).toHaveLength(6);
      for (const tile of Object.values(sources)) {
        expect(tile).toMatchObject({ state: 'unknown', asOf: 0, text: '', version: null });
      }
    });

    it.each([
      ['alertmanager', { alerts: NO_PART, silences: NO_PART }],
      ['prometheus', { pending: NO_PART }],
      ['loki', { logs: NO_PART }],
    ] as const)('%s has no age and no count when it never answered', (tool, parts) => {
      const { sources } = snap(parts);
      expect(sources[tool]).toMatchObject({ state: 'unknown', asOf: 0, text: '' });
      const others = { ...sources, [tool]: null };
      expect(others).toEqual({ ...snap({}).sources, [tool]: null });
    });

    it.each([
      ['alertmanager', 'alerts', '2 firing'],
      ['prometheus', 'pending', '1 pending'],
      ['loki', 'logs', '4 lines'],
    ] as const)('keeps the last data of %s, with its own time', (tool, key, text) => {
      const late = snap({ [key]: but<unknown>(whole()[key], { at: LATE, failure }) });
      const fresh = snap({});
      expect(late.alerts).toEqual(fresh.alerts);
      expect(late.alerts).toHaveLength(4);
      expect(late.logs).toEqual(fresh.logs);
      expect(late.logs).toHaveLength(4);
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

    it.each(['inventory', 'alerts', 'silences', 'pending', 'jobs', 'packJobs'] as const)(
      'says of %s when it answered, and its failure from the first',
      (key) => {
        const all = snap({}).reads;
        expect(all[key]).toEqual({ asOf: NOW, failure: null });
        const late = snap({ [key]: but<unknown>(whole()[key], { at: LATE, failure: once }) });
        expect(late.reads).toEqual({ ...all, [key]: { asOf: LATE, failure: once } });
        const never = snap({ [key]: { ...NO_PART, failure } });
        expect(never.reads).toEqual({ ...all, [key]: { asOf: null, failure } });
      }
    );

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
      expect(a).toMatchObject({ failed: [], packs: { supervision: 'ok' } });
      expect(c).toMatchObject({ latched: false, packs: { supervision: 'maintenance' } });
      expect(snap({ slurmHosts: NO_PART }).hosts[0]).toMatchObject({
        slurm: 'mix',
        slurmReason: '',
        slurmReasonAt: null,
        partitions: [],
      });
    });

    it('a series that never came is empty, and the other one stays', () => {
      const { cpuAllocRatio } = whole().metrics;
      const { metrics } = snap({ metrics: { cpuAllocRatio, gpuAllocRatio: NO_PART } });
      expect(metrics.cpuAllocRatio.points).toHaveLength(1);
      expect(metrics.gpuAllocRatio).toEqual({ name: '', points: [] });
    });

    it('unchanged answers give the same series, missing, late or failed', () => {
      const { cpuAllocRatio, gpuAllocRatio } = whole().metrics;
      const first = snap({ metrics: { cpuAllocRatio, gpuAllocRatio: NO_PART } }).metrics;
      const again = snap({
        metrics: {
          cpuAllocRatio: but(cpuAllocRatio, { at: LATE, failure }),
          gpuAllocRatio: NO_PART,
        },
      }).metrics;
      expect(again).toBe(first);
      const next = snap({ metrics: { cpuAllocRatio, gpuAllocRatio } }).metrics;
      expect(next).not.toBe(first);
      expect(next.cpuAllocRatio).toBe(first.cpuAllocRatio);
    });
  });
});
