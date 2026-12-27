import { describe, expect, it } from 'vitest';
import { probePass } from '../supervision';
import { createWorld, host } from '../world';
import { supervisionConfig, supervisionGroups, supervisionHost } from './supervision';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const ON_FAIL =
  'sudo /usr/bin/scontrol update nodename=$SUPERVISION_HOST state=drain ' +
  'reason="[supervision] $SUPERVISION_PROBES"';

describe('supervisionConfig', () => {
  it('gives the merged configuration of g042, each setting with its group', () => {
    const from = <T>(group: string, value: T) => ({ value, group, overrides: [] });
    expect(supervisionConfig(createWorld(NOW), 'g042')).toEqual({
      host: 'g042',
      groups: [
        { name: 'fn_gpu', hosts: 64 },
        { name: 'hw_dell_xe8640', hosts: 64 },
        { name: 'os_rocky9', hosts: 488 },
        { name: 'rack_g03', hosts: 16 },
      ],
      probes: {
        ssh_check_dmesg_errors: from('fn_gpu', 'crit'),
        ssh_check_fs_usage: {
          value: '/ 95',
          group: 'rack_g03',
          overrides: [{ group: 'fn_gpu', value: '/ 90' }],
        },
        ssh_check_services: from('fn_gpu', 'sshd,slurmd,nvidia-persistenced'),
        ssh_check_gpu_nvidia: from('fn_gpu', '85'),
        ssh_check_ib_errors: from('fn_gpu', null),
        check_bmc: from('hw_dell_xe8640', null),
        ssh_check_pcie_aer_errors: from('hw_dell_xe8640', null),
        ssh_check_disk_smart: from('hw_dell_xe8640', null),
      },
      drift_check: from('fn_gpu', true),
      actions: { on_fail: from('fn_gpu', ON_FAIL) },
      ssh_username: from('os_rocky9', 'root'),
    });
  });

  it("does not list a host's rack group when the inventory sets no check on it", () => {
    const w = createWorld(NOW);
    expect(supervisionConfig(w, 'c017').groups.map((g) => g.name)).toEqual([
      'fn_compute',
      'hw_supermicro_as2125',
      'os_rocky9',
    ]);
    expect(supervisionGroups(w).groups).toHaveLength(12);
  });
});

describe('supervisionGroups', () => {
  it('gives the block of each group before any merge, in the order written', () => {
    const { groups } = supervisionGroups(createWorld(NOW));
    expect(groups.map((g) => g.name)).toEqual([
      'fn_compute',
      'fn_gpu',
      'fn_storage',
      'fn_login',
      'fn_service',
      'fn_management',
      'hw_supermicro_as2125',
      'hw_dell_xe8640',
      'hw_dell_r760xd2',
      'hw_dell_r660',
      'os_rocky9',
      'rack_g03',
    ]);
    expect(groups.at(-1)).toEqual({
      name: 'rack_g03',
      hosts: Array.from({ length: 16 }, (_, i) => `g0${33 + i}`),
      probes: { ssh_check_fs_usage: '/ 95' },
      drift_check: null,
      actions: {},
      ssh_username: null,
    });
    expect(groups[2]).toMatchObject({ drift_check: false, actions: {}, ssh_username: null });
  });
});

describe('the last pass', () => {
  it('gives the result of SSH as a boolean, and no probe of that name', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c001');
    const pass = () => {
      probePass(w, h, NOW);
      return supervisionHost(w, 'c001').probes!;
    };
    expect(pass().ssh).toBe(true);
    h.power = { state: 'off', detail: '' };
    expect(pass()).toMatchObject({
      ssh: false,
      failed: expect.arrayContaining(['ssh']) as string[],
    });
    expect(pass().probes).not.toHaveProperty('ssh');
  });
});

describe('the drift check of a pass', () => {
  const driftOf = (change: (h: ReturnType<typeof host>) => void) => {
    const w = createWorld(NOW);
    const h = host(w, 'c001');
    change(h);
    probePass(w, h, NOW);
    return supervisionHost(w, 'c001').probes!.drift;
  };

  it('gives why it was skipped in stderr, with no finding, as the pack does', () => {
    expect(driftOf((h) => (h.power = { state: 'off', detail: '' }))).toMatchObject({
      error: true,
      findings: [],
      stderr: 'Skipped: SSH connection to the host failed',
    });
  });

  it('gives what differs as findings', () => {
    expect(driftOf((h) => (h.faults.drift = 'kernel differs'))).toMatchObject({
      error: true,
      findings: ['kernel differs'],
      stderr: '',
    });
  });
});

describe('the configuration routes', () => {
  it('give no credential', () => {
    const w = createWorld(NOW);
    const answers = JSON.stringify([supervisionConfig(w, 'g042'), supervisionGroups(w)]);
    expect(answers).not.toMatch(/password|user"|protocol|bmcIp/);
  });

  it('configure what a pass runs, on each kind of host', () => {
    const w = createWorld(NOW);
    for (const name of ['c001', 'g042', 'io01', 'login1', 'mg1', 'svc1']) {
      probePass(w, host(w, name), NOW);
      const pass = supervisionHost(w, name).probes!;
      const config = supervisionConfig(w, name);
      expect(Object.keys(pass.probes), name).toEqual(Object.keys(config.probes).sort());
      expect(pass.drift !== undefined, name).toBe(config.drift_check.value);
    }
  });
});
