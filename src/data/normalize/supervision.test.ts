import { describe, expect, it } from 'vitest';
import real from '../../../lab/packs/recorded/supervision.real.json';
import type {
  SupervisionEvents,
  SupervisionHostConfig,
  SupervisionHostDetail,
  SupervisionSetting,
  SupervisionGroups,
} from '../wire';
import {
  fromSupervisionConfig,
  fromSupervisionEvents,
  fromSupervisionGroups,
  fromProbeTest,
  fromSupervisionProbes,
  fromSupervisionHost,
  groupKind,
} from './supervision';

// A setting as the pack answers it when one group only sets it.
const set = <T>(value: T, group = 'fn_compute'): SupervisionSetting<T> => ({
  value,
  group,
  overrides: [],
});
const wireConfig = (over: Partial<SupervisionHostConfig> = {}): SupervisionHostConfig => ({
  host: 'c001',
  groups: [{ name: 'fn_compute', hosts: 384 }],
  probes: {},
  drift_check: { value: false, group: null, overrides: [] },
  actions: {},
  ssh_username: { value: 'bluebanquise', group: null, overrides: [] },
  ...over,
});

// Shapes from bluebanquise_supervision (lib/common.py read_events, README "Probe jobs") and
// bluebanquise_operation (lib/common.py request_job).
describe('fromSupervisionEvents', () => {
  const events: Record<string, SupervisionEvents> = {
    c001: {
      events: [
        { number: 1, kind: 'Error', time: '2026-11-05T10:15:00+01:00', message: 'Failed: ssh' },
        {
          number: 2,
          kind: 'Action',
          time: '2026-11-05T10:15:02+01:00',
          message: 'on_fail exited with code 0',
        },
        {
          number: 3,
          kind: 'Acknowledge',
          time: '2026-11-05T11:00:00+01:00',
          by: 'jdoe',
          message: 'disk replaced',
        },
      ],
    },
    c002: {
      events: [
        {
          number: 1,
          kind: 'MaintenanceStart',
          time: '2026-11-05T10:30:00+01:00',
          by: 'jdoe',
          message: 'seen',
        },
      ],
    },
  };

  it('keeps a note, and makes one of a kind it does not know, which its text names', () => {
    const at = '2026-11-05T12:00:00+01:00';
    const list = fromSupervisionEvents({
      c001: {
        events: [
          { number: 3, kind: 'Reboot', time: at, by: 'jdoe', message: 'new kernel' },
          { number: 4, kind: 'Note', time: at, by: 'jdoe', message: 'fan replaced' },
          // A kind of BBUI's own, which Supervision does not write.
          { number: 5, kind: 'Firing', time: at, message: 'x' },
        ],
      },
    });
    expect(list.map((e) => [e.kind, e.text])).toEqual([
      ['Note', 'Reboot: new kernel'],
      ['Note', 'fan replaced'],
      ['Note', 'Firing: x'],
    ]);
  });

  it('gives the events of every host, newest first, times in ms', () => {
    const list = fromSupervisionEvents(events);
    expect(list.map((e) => `${e.host}#${e.kind}`)).toEqual([
      'c001#Acknowledge',
      'c002#MaintenanceStart',
      'c001#Action',
      'c001#Error',
    ]);
    expect(list[3]).toEqual({
      id: 'supervision/c001/1',
      ts: Date.UTC(2026, 10, 5, 9, 15, 0),
      host: 'c001',
      src: 'supervision',
      kind: 'Error',
      text: 'Failed: ssh',
      user: 'supervision',
    });
  });

  it('an event of the probe daemon has no author, a user event has one', () => {
    const list = fromSupervisionEvents(events);
    expect(list.map((e) => e.user)).toEqual(['jdoe', 'jdoe', 'supervision', 'supervision']);
  });

  it('gives every event a unique id', () => {
    const list = fromSupervisionEvents(events);
    expect(new Set(list.map((e) => e.id)).size).toBe(list.length);
  });
});

describe('groupKind', () => {
  it('reads the kind from the prefix of the name', () => {
    expect(['fn_gpu', 'hw_dell_r660', 'os_rocky9'].map(groupKind)).toEqual([
      'function',
      'hardware',
      'os',
    ]);
  });

  it('a name with no known prefix is custom', () => {
    expect(['rack_g03', 'all', 'fnx', 'my_fn_gpu'].map(groupKind)).toEqual([
      'custom',
      'custom',
      'custom',
      'custom',
    ]);
  });
});

describe('fromSupervisionConfig', () => {
  it('keeps the groups in the order given, each with its kind and hosts', () => {
    const groups = [
      { name: 'os_rocky9', hosts: 488 },
      { name: 'fn_gpu', hosts: 64 },
      { name: 'rack_g03', hosts: 16 },
    ];
    expect(fromSupervisionConfig(wireConfig({ groups })).groups).toEqual([
      { name: 'os_rocky9', kind: 'os', hosts: 488 },
      { name: 'fn_gpu', kind: 'function', hosts: 64 },
      { name: 'rack_g03', kind: 'custom', hosts: 16 },
    ]);
  });

  it('null and number arguments become text, the lost ones too, in merge order', () => {
    const { probes } = fromSupervisionConfig(
      wireConfig({
        probes: {
          check_bmc: {
            value: 24,
            group: 'rack_g03',
            overrides: [
              { group: 'fn_gpu', value: null },
              { group: 'hw_x', value: 12 },
            ],
          },
          ssh_check_ib_errors: set(null),
        },
      })
    );
    expect(probes).toEqual([
      {
        id: 'check_bmc',
        args: {
          value: '24',
          group: 'rack_g03',
          overrides: [
            { group: 'fn_gpu', value: '' },
            { group: 'hw_x', value: '12' },
          ],
        },
      },
      { id: 'ssh_check_ib_errors', args: { value: '', group: 'fn_compute', overrides: [] } },
    ]);
  });

  it('gives the drift check, the on-fail action and the SSH user, each with its group', () => {
    const config = fromSupervisionConfig(
      wireConfig({
        drift_check: set(true, 'fn_gpu'),
        actions: { on_recover: set('true'), on_fail: set('drain', 'fn_gpu') },
        ssh_username: set('root', 'os_rocky9'),
      })
    );
    expect(config.driftCheck).toEqual({ value: true, group: 'fn_gpu', overrides: [] });
    expect(config.onFail).toEqual({ value: 'drain', group: 'fn_gpu', overrides: [] });
    expect(config.sshUser).toEqual({ value: 'root', group: 'os_rocky9', overrides: [] });
  });

  it('has no on-fail action when no group sets one', () => {
    expect(fromSupervisionConfig(wireConfig()).onFail).toBeNull();
  });

  it('runs the SSH gate for an SSH probe or the drift check, not for check_bmc alone', () => {
    const gate = (over: Partial<SupervisionHostConfig>) =>
      fromSupervisionConfig(wireConfig(over)).gate;
    expect(gate({ probes: { check_bmc: set(null) } })).toBe(false);
    expect(gate({ probes: { check_bmc: set(null), ssh_check_ib_errors: set(null) } })).toBe(true);
    expect(gate({ probes: { check_bmc: set(null) }, drift_check: set(true) })).toBe(true);
  });
});

describe('fromSupervisionHost', () => {
  const config = fromSupervisionConfig(
    wireConfig({ probes: { ssh_check_services: set('sshd') }, drift_check: set(true) })
  );
  const ok = { args: '', exit_code: 0, error: false, duration: 1, stdout: '', stderr: '' };
  const detail = (over: Partial<SupervisionHostDetail> = {}): SupervisionHostDetail => ({
    summary: {
      host: 'c001',
      group: 'fn_compute',
      state: 'error',
      latched: true,
      maintenance: false,
      last_probe: '2026-11-05T10:15:00+01:00',
      failed: ['ssh_check_services', 'drift'],
    },
    maintenance: { active: false, since: null, by: null, reason: null },
    probes: {
      host: 'c001',
      started: '2026-11-05T10:14:58+01:00',
      finished: '2026-11-05T10:15:00+01:00',
      request_id: null,
      ssh: true,
      failed: ['ssh_check_services', 'drift'],
      probes: {
        ssh_check_services: { ...ok, error: true, exit_code: 2, stderr: 'sshd inactive' },
      },
      drift: { error: true, duration: 1, findings: ['kernel differs'], stderr: '' },
    },
    ...over,
  });

  it('keeps the latched error of the answer', () => {
    const answer = detail();
    expect(fromSupervisionHost(answer, config).latched).toBe(true);
    answer.summary.latched = false;
    expect(fromSupervisionHost(answer, config).latched).toBe(false);
  });

  it('gives each check of the configuration, with the output of the failed ones', () => {
    const { probes: list, lastProbe } = fromSupervisionHost(detail(), config);
    expect(lastProbe).toBe(Date.UTC(2026, 10, 5, 9, 15, 0));
    expect(list).toEqual([
      { id: 'ssh', label: 'SSH reachable', args: '', ok: true, notChecked: false, output: '' },
      {
        id: 'ssh_check_services',
        label: 'Services running',
        args: 'sshd',
        ok: false,
        notChecked: false,
        output: 'sshd inactive',
      },
      {
        id: 'drift',
        label: 'Matches the inventory',
        args: '',
        ok: false,
        notChecked: false,
        output: 'kernel differs',
      },
    ]);
  });

  it('lists the gate, the probes by name, then the drift check', () => {
    // Written out of order: the pack answers them as the groups wrote them.
    const unsorted = fromSupervisionConfig(
      wireConfig({
        probes: {
          ssh_check_services: set('sshd'),
          check_bmc: set(null),
          ssh_check_fs_usage: set('/ 90'),
        },
        drift_check: set(true),
      })
    );
    const { probes } = fromSupervisionHost(detail(), unsorted);
    expect(probes.map((p) => p.id)).toEqual([
      'ssh',
      'check_bmc',
      'ssh_check_fs_usage',
      'ssh_check_services',
      'drift',
    ]);
    expect(probes[2]?.args).toBe('/ 90');
  });

  it('reads the result of SSH in the boolean of the pass', () => {
    const sshOf = (ssh: boolean | null) => {
      const read = detail();
      read.probes!.ssh = ssh;
      return fromSupervisionHost(read, config).probes[0];
    };
    expect(sshOf(true)).toMatchObject({ id: 'ssh', ok: true, output: '' });
    // The pack gives no output for it: the words are its own, from the probes it then skips.
    expect(sshOf(false)).toMatchObject({
      id: 'ssh',
      ok: false,
      output: 'SSH connection to the host failed',
    });
    // The last pass needed no SSH: the configuration has changed since.
    expect(sshOf(null)).toMatchObject({ id: 'ssh', ok: null, output: '' });
  });

  it('gives why SSH failed, when the pack says it', () => {
    const outputOf = (ssh: boolean, ssh_error: string | null) => {
      const read = detail();
      Object.assign(read.probes!, { ssh, ssh_error });
      return fromSupervisionHost(read, config).probes[0].output;
    };
    const why =
      'Host key verification failed. (host key changed: run "bluebanquise-supervision …")';
    expect(outputOf(false, why)).toBe(why);
    expect(outputOf(false, null)).toBe('SSH connection to the host failed');
    expect(outputOf(true, null)).toBe('');
  });

  describe('a probe that ends with', () => {
    const SILENT = 'Prometheus did not answer (http://mg1:9090, timeout after 10 s)';
    const resultOf = (result: Partial<typeof ok>) => {
      const read = detail();
      Object.assign(read.probes!.probes.ssh_check_services, { stdout: '', stderr: '', ...result });
      return fromSupervisionHost(read, config).probes[1];
    };

    it('code 3 and no error is not checked, with what it wrote', () => {
      const found = { ok: null, notChecked: true, output: SILENT };
      expect(resultOf({ exit_code: 3, error: false, stderr: SILENT })).toMatchObject(found);
      expect(resultOf({ exit_code: 3, error: false, stdout: SILENT })).toMatchObject(found);
    });

    it('code 3 and no error says what it last found, when the pack does', () => {
      const lastOf = (last_checked?: unknown) =>
        resultOf({ exit_code: 3, error: false, stderr: SILENT, last_checked } as never);
      const time = '2026-12-11T09:58:00+01:00';
      const at = Date.parse(time);
      expect(lastOf({ time, error: true }).lastChecked).toEqual({ ok: false, at });
      expect(lastOf({ time, error: false }).lastChecked).toEqual({ ok: true, at });
      // A failure stays one with a time that cannot be read.
      expect(lastOf({ time: 'x', error: true }).lastChecked).toEqual({ ok: false, at: null });
      expect(lastOf(null)).not.toHaveProperty('lastChecked');
      expect(lastOf()).not.toHaveProperty('lastChecked');
    });

    // Today's pack calls any code but 0 an error.
    it.each([3, null])('code %s and an error failed', (exit_code) => {
      expect(resultOf({ exit_code, error: true, stderr: 'inactive' } as never)).toMatchObject({
        ok: false,
        notChecked: false,
        output: 'inactive',
      });
    });
  });

  it('gives no gate to a host with check_bmc only', () => {
    const bmc = fromSupervisionConfig(wireConfig({ probes: { check_bmc: set(null) } }));
    expect(fromSupervisionHost(detail(), bmc).probes.map((p) => p.id)).toEqual(['check_bmc']);
  });

  it('a probe the last pass did not run is unknown', () => {
    const more = fromSupervisionConfig(wireConfig({ probes: { ssh_check_mce_errors: set(null) } }));
    expect(fromSupervisionHost(detail(), more).probes[1]).toMatchObject({
      id: 'ssh_check_mce_errors',
      notChecked: false,
      ok: null,
      output: '',
    });
  });

  it('keeps what the pass asked and printed of the services, not what the configuration asks since', () => {
    const args = 'sshd,slurmctld';
    const since = fromSupervisionConfig(
      wireConfig({ probes: { ssh_check_services: set(`${args},slurmdbd`) } })
    );
    const read = detail();
    const notRun = { ...read, probes: { ...read.probes!, probes: {} } };
    expect(fromSupervisionHost(notRun, since)).not.toHaveProperty('services');
    const result = { args, exit_code: 0, error: false, duration: 1, stdout: 'Up', stderr: '' };
    const servicesOf = (over: Partial<typeof result>) => {
      const ssh_check_services = { ...result, ...over };
      return fromSupervisionHost(
        { ...read, probes: { ...read.probes!, probes: { ssh_check_services } } },
        since
      ).services;
    };
    expect(servicesOf({})).toEqual({ args, ok: true, output: 'Up\n' });
    // A warning of the remote shell hides nothing.
    expect(servicesOf({ error: true, exit_code: 2, stderr: 'locale' })).toEqual({
      args,
      ok: false,
      output: 'Up\nlocale',
    });
    expect(servicesOf({ exit_code: 3 })?.ok).toBeNull();
  });

  it('has no last pass when its time is no time', () => {
    const read = detail();
    const summary = { ...read.summary, last_probe: 'soon' };
    expect(fromSupervisionHost({ ...read, summary }, null).lastProbe).toBeNull();
  });

  it('gives the configuration it read', () => {
    expect(fromSupervisionHost(detail(), config).config).toBe(config);
  });

  it('does not know the result of a host that was never probed', () => {
    const never = detail({ probes: null });
    never.summary.last_probe = null;
    const result = fromSupervisionHost(never, config);
    expect(result.lastProbe).toBeNull();
    expect(result.probes.map((p) => p.ok)).toEqual([null, null, null]);
  });

  it('gives the maintenance of a host, null when it is not in maintenance', () => {
    expect(fromSupervisionHost(detail(), config).maintenance).toBeNull();
    const maint = detail({
      maintenance: {
        active: true,
        since: '2026-11-05T11:00:00+01:00',
        by: 'jdoe',
        reason: 'disk swap',
      },
    });
    expect(fromSupervisionHost(maint, config).maintenance).toEqual({
      since: Date.UTC(2026, 10, 5, 10, 0, 0),
      by: 'jdoe',
      reason: 'disk swap',
    });
  });

  it.each([null, '', 'yesterday'])('gives no start for a maintenance since %o', (since) => {
    const maint = detail({ maintenance: { active: true, since, by: null, reason: null } });
    expect(fromSupervisionHost(maint, config).maintenance).toEqual({
      since: null,
      by: '',
      reason: '',
    });
  });
});

/** The answer of the real pack on a host, from a recorded run. */
const recorded = (id: string) =>
  real.seen.find((s) => s.case === id)!.body as unknown as SupervisionHostDetail;

describe('fromSupervisionHost, on a site that does not give the configuration', () => {
  const SKIPPED = 'Skipped: SSH connection to the host failed';

  it('gives the checks of the last pass, SSH first, with the arguments of the pass', () => {
    const body = recorded('no-ssh/host');
    const { config, probes, lastProbe, maintenance } = fromSupervisionHost(body, null);
    expect(config).toBeNull();
    // Each recording of the run has its own time.
    expect(lastProbe).toBe(Date.parse(body.summary.last_probe!));
    expect(maintenance).toBeNull();
    expect(probes.map(({ id, args, ok, output }) => [id, args, ok, output])).toEqual([
      ['ssh', '', false, 'SSH connection to the host failed'],
      ['check_bmc', '', true, ''],
      ['ssh_check_disk_smart', '', false, SKIPPED],
      ['ssh_check_dmesg_errors', 'crit', false, SKIPPED],
      ['ssh_check_fs_usage', '/ 90', false, SKIPPED],
      ['ssh_check_ib_errors', '', false, SKIPPED],
      ['ssh_check_mce_errors', '', false, SKIPPED],
      ['ssh_check_ram_ecc_errors', '', false, SKIPPED],
      ['ssh_check_services', 'sshd,slurmd', false, SKIPPED],
      ['drift', '', false, SKIPPED],
    ]);
  });

  it.each([
    ['skipped behind SSH', [], SKIPPED, true],
    ['with an output it cannot read', [], 'Could not parse gathered data: incomplete', true],
    ['with nothing to say', [], '', true],
    ['with findings', ['kernel differs'], '', undefined],
  ])('tells a drift check that compared nothing: %s', (_, findings, stderr, notCompared) => {
    const body = structuredClone(recorded('gpu-xid/host'));
    body.probes!.drift = { error: true, duration: 1, findings, stderr };
    const drift = fromSupervisionHost(body, null).probes.at(-1)!;
    expect(drift).toMatchObject({ id: 'drift', ok: false, output: findings[0] ?? stderr });
    expect(drift.notCompared).toBe(notCompared);
  });

  it('gives a number as text, and what the failed probe printed', () => {
    const { probes } = fromSupervisionHost(recorded('gpu-xid/host'), null);
    expect(probes.filter((p) => p.ok === false)).toEqual([
      {
        id: 'ssh_check_gpu_nvidia',
        label: 'NVIDIA GPUs',
        args: '85',
        ok: false,
        notChecked: false,
        output: expect.stringContaining('CRITICAL: Xid GPU errors detected in dmesg') as string,
      },
    ]);
    expect(probes.at(0)).toMatchObject({ id: 'ssh', ok: true });
    expect(probes.at(-1)).toMatchObject({ id: 'drift', ok: true });
  });

  it('lists neither the gate nor the drift check of a pass that ran none', () => {
    const answer = structuredClone(recorded('gpu-xid/host'));
    answer.probes!.ssh = null;
    delete answer.probes!.drift;
    const ids = fromSupervisionHost(answer, null).probes.map((p) => p.id);
    expect(ids).toEqual(Object.keys(answer.probes!.probes));
  });

  it('has no check for a host that was never probed', () => {
    expect(fromSupervisionHost(recorded('never/host'), null)).toEqual({
      config: null,
      lastProbe: null,
      latched: false,
      probes: [],
      maintenance: null,
    });
  });
});

describe('fromSupervisionProbes', () => {
  const read = (name: string, usage: string | null, runs_on: 'host' | 'management' = 'host') =>
    fromSupervisionProbes({ test: false, probes: [{ name, runs_on, usage }] }).scripts[0];

  it('takes the name of the script off its usage', () => {
    expect(read('ssh_check_fs_usage', 'ssh_check_fs_usage /path 80')).toEqual({
      name: 'ssh_check_fs_usage',
      onHost: true,
      usage: '/path 80',
      needsArgs: true,
    });
    expect(read('ssh_check_x', 'ssh_check_xy 1')).toMatchObject({ usage: 'ssh_check_xy 1' });
    expect(read('ssh_check_x', 'ssh_check_x')).toMatchObject({ usage: null, needsArgs: false });
    expect(read('check_bmc', null, 'management')).toMatchObject({ onHost: false, usage: null });
  });

  it('leaves out ssh_gather, which is no probe', () => {
    const gather = { name: 'ssh_gather', runs_on: 'host' as const, usage: null };
    expect(fromSupervisionProbes({ test: false, probes: [gather] }).scripts).toEqual([]);
  });

  it('says whether Supervision can run one probe alone', () => {
    for (const test of [true, false]) {
      expect(fromSupervisionProbes({ test, probes: [] })).toEqual({ test, scripts: [] });
    }
  });
});

describe('fromProbeTest', () => {
  const wire = { args: '', exit_code: 0, error: false, duration: 0.35, stdout: 'OK', stderr: '' };

  it.each([
    ['a pass', {}, { ok: true, exitCode: 0 }],
    ['a failure', { exit_code: 2, error: true }, { ok: false, exitCode: 2 }],
    ['one that could not check', { exit_code: 3 }, { ok: null, exitCode: 3 }],
    // Today's pack calls any code but 0 a failure.
    ['a 3 that is an error', { exit_code: 3, error: true }, { ok: false, exitCode: 3 }],
    ['a script that did not run', { exit_code: null, error: true }, { ok: false, exitCode: null }],
  ])('reads %s', (_, part, expected) => {
    expect(fromProbeTest({ ...wire, ...part })).toEqual({ ...expected, tookMs: 350, output: 'OK' });
  });

  it('gives the whole output, both streams', () => {
    expect(fromProbeTest({ ...wire, stdout: 'Checking…\n', stderr: 'no route\n' }).output).toBe(
      'Checking…\nno route'
    );
    expect(fromProbeTest({ ...wire, stdout: '' }).output).toBe('');
  });
});

describe('fromSupervisionGroups', () => {
  const block = (
    over: Partial<SupervisionGroups['groups'][number]> & { name: string }
  ): SupervisionGroups['groups'][number] => ({
    hosts: [],
    probes: {},
    drift_check: null,
    actions: {},
    ssh_username: null,
    ...over,
  });

  it('keeps the groups, their hosts and their probes in the order written', () => {
    const groups = fromSupervisionGroups({
      groups: [
        block({
          name: 'os_rocky9',
          hosts: ['g002', 'c001'],
          probes: { ssh_check_ib_errors: null, check_bmc: 24, ssh_check_fs_usage: '/ 95' },
        }),
        block({ name: 'fn_gpu' }),
        block({ name: 'all' }),
      ],
    });
    expect(groups.map(({ name, kind }) => [name, kind])).toEqual([
      ['os_rocky9', 'os'],
      ['fn_gpu', 'function'],
      ['all', 'custom'],
    ]);
    expect(groups[0].hosts).toEqual(['g002', 'c001']);
    // No argument is null on the wire, a number may be a number: the model has text for both.
    expect(groups[0].probes).toEqual([
      { id: 'ssh_check_ib_errors', args: '' },
      { id: 'check_bmc', args: '24' },
      { id: 'ssh_check_fs_usage', args: '/ 95' },
    ]);
  });

  it('gives what a group sets besides its probes, and null for what it does not', () => {
    const [set, unset] = fromSupervisionGroups({
      groups: [
        block({
          name: 'fn_gpu',
          drift_check: false,
          actions: { on_recover: 'true', on_fail: 'drain' },
          ssh_username: 'root',
        }),
        block({ name: 'fn_login', actions: { on_recover: 'true' } }),
      ],
    });
    expect(set).toMatchObject({ driftCheck: false, onFail: 'drain', sshUser: 'root' });
    expect(unset).toMatchObject({ driftCheck: null, onFail: null, sshUser: null });
  });
});
