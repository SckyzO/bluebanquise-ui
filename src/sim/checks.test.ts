import { describe, expect, it } from 'vitest';
import { GROUP_CHECKS, groupsOf, mergeChecks, passOf, type GroupChecks } from './checks';
import { INVENTORY } from './inventory';

const merge = (blocks: Record<string, GroupChecks>, ...memberOf: string[]) =>
  mergeChecks(new Map(Object.entries(blocks)), new Set(memberOf));
const hostNamed = (name: string) => INVENTORY.find((h) => h.name === name)!;
const merged = (name: string) => mergeChecks(GROUP_CHECKS, groupsOf(hostNamed(name)));

describe('mergeChecks', () => {
  it("merges the README's example", () => {
    const config = merge(
      {
        fn_compute: {
          drift_check: true,
          probes: {
            ssh_check_fs_usage: '/ 90',
            ssh_check_dmesg_errors: 'crit',
            ssh_check_services: 'sshd,slurmd',
          },
          actions: { on_fail: 'drain' },
        },
        hw_supermicro_X11: {
          probes: { check_bmc: null, ssh_check_disk_smart: null, ssh_check_ram_ecc_errors: null },
        },
        os_rhcos: { ssh: { username: 'core' } },
      },
      'fn_compute',
      'hw_supermicro_X11'
    );
    const from = <T>(group: string, value: T) => ({ value, group, overrides: [] });
    expect(config.groups).toEqual(['fn_compute', 'hw_supermicro_X11']);
    expect(config.probes).toEqual({
      ssh_check_fs_usage: from('fn_compute', '/ 90'),
      ssh_check_dmesg_errors: from('fn_compute', 'crit'),
      ssh_check_services: from('fn_compute', 'sshd,slurmd'),
      check_bmc: from('hw_supermicro_X11', null),
      ssh_check_disk_smart: from('hw_supermicro_X11', null),
      ssh_check_ram_ecc_errors: from('hw_supermicro_X11', null),
    });
    expect(config.actions).toEqual({ on_fail: from('fn_compute', 'drain') });
    expect(config.drift_check).toEqual(from('fn_compute', true));
    // The host is not in os_rhcos: the role's default.
    expect(config.ssh_username).toEqual({ value: 'bluebanquise', group: null, overrides: [] });
  });

  it('the later group wins and says what it overrides', () => {
    expect(merged('g042').probes.ssh_check_fs_usage).toEqual({
      value: '/ 95',
      group: 'rack_g03',
      overrides: [{ group: 'fn_gpu', value: '/ 90' }],
    });
  });

  it('keeps every value that lost, in merge order', () => {
    const block = (args: string) => ({
      probes: { check_bmc: args },
      actions: { on_fail: args },
      ssh: { username: args },
    });
    // Written c, a, b: neither the names nor the memberships give that order.
    const config = merge({ c: block('1'), a: block('2'), b: block('3') }, 'a', 'b', 'c');
    const third = {
      value: '3',
      group: 'b',
      overrides: [
        { group: 'c', value: '1' },
        { group: 'a', value: '2' },
      ],
    };
    expect(config.probes.check_bmc).toEqual(third);
    expect(config.actions.on_fail).toEqual(third);
    expect(config.ssh_username).toEqual(third);
  });

  it('a later drift_check: false turns it off', () => {
    const config = merge({ a: { drift_check: true }, b: { drift_check: false } }, 'a', 'b');
    expect(config.drift_check).toEqual({
      value: false,
      group: 'b',
      overrides: [{ group: 'a', value: true }],
    });
  });

  it("with no group that sets it, the SSH user is the role's default", () => {
    const config = merge({ a: { probes: { check_bmc: null } } }, 'a');
    expect(config.ssh_username).toEqual({ value: 'bluebanquise', group: null, overrides: [] });
  });

  it('`all` applies to every host, at its place in the order', () => {
    const config = merge(
      {
        z: { probes: { check_bmc: '1' } },
        all: { probes: { check_bmc: '2' } },
        a: { probes: { check_bmc: '3' } },
      },
      'a',
      'z'
    );
    expect(config.groups).toEqual(['z', 'all', 'a']);
    expect(config.probes.check_bmc).toEqual({
      value: '3',
      group: 'a',
      overrides: [
        { group: 'z', value: '1' },
        { group: 'all', value: '2' },
      ],
    });
  });

  it('a host in no group with checks gets nothing', () => {
    const config = merge({ a: { probes: { check_bmc: null }, drift_check: true } }, 'other');
    expect(config).toEqual({
      groups: [],
      probes: {},
      drift_check: { value: false, group: null, overrides: [] },
      actions: {},
      ssh_username: { value: 'bluebanquise', group: null, overrides: [] },
    });
    expect(passOf(config)).toEqual([]);
  });
});

describe('passOf', () => {
  it('runs the gate for the drift check alone, and not for check_bmc alone', () => {
    expect(passOf(merge({ a: { drift_check: true } }, 'a'))).toEqual([
      { id: 'ssh', args: '', viaSsh: false },
      { id: 'drift', args: '', viaSsh: true },
    ]);
    expect(passOf(merge({ a: { probes: { check_bmc: '24' } } }, 'a'))).toEqual([
      { id: 'check_bmc', args: '24', viaSsh: false },
    ]);
  });
});

describe('the simulated site', () => {
  it('every group has the hosts of the spec', () => {
    const hosts = [...GROUP_CHECKS.keys()].map((name) => [
      name,
      INVENTORY.filter((h) => groupsOf(h).has(name)).length,
    ]);
    expect(hosts).toEqual([
      ['fn_compute', 384],
      ['fn_gpu', 64],
      ['fn_storage', 26],
      ['fn_login', 4],
      ['fn_service', 8],
      ['fn_management', 2],
      ['hw_supermicro_as2125', 384],
      ['hw_dell_xe8640', 64],
      ['hw_dell_r760xd2', 26],
      ['hw_dell_r660', 14],
      ['os_rocky9', 488],
      ['rack_g03', 16],
    ]);
  });

  it('puts every host in its function, hardware, OS and rack groups, in that order', () => {
    expect([...groupsOf(hostNamed('c017'))]).toEqual([
      'fn_compute',
      'hw_supermicro_as2125',
      'os_rocky9',
      'rack_r01',
    ]);
    expect(INVENTORY.filter((h) => groupsOf(h).has('rack_r00'))).toHaveLength(40);
  });

  it('refuses a host with no rack, hardware or OS, naming it', () => {
    for (const fact of ['rackGroup', 'hw', 'os'] as const) {
      expect(() => groupsOf({ ...hostNamed('c017'), [fact]: null })).toThrow(/of c017/);
    }
  });

  it('a GPU node has 11 checks, a compute node 10, a storage host 7, a login host 6, a management or service host 5', () => {
    const checks = (name: string) => passOf(merged(name)).length;
    expect(['c001', 'g001', 'io01', 'login1', 'mg1', 'svc1'].map(checks)).toEqual([
      10, 11, 7, 6, 5, 5,
    ]);
  });
});
