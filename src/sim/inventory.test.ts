import { describe, expect, it } from 'vitest';
import { checkLabel } from '../data/checks';
import { GROUP_CHECKS, groupsOf, mergeChecks, passOf } from './checks';
import { GROUPS, INVENTORY, partitionsOf } from './inventory';

const group = (id: string) => GROUPS.find((g) => g.id === id)!;
const probesOf = (name: string) =>
  passOf(mergeChecks(GROUP_CHECKS, groupsOf(INVENTORY.find((h) => h.name === name)!)));

describe('inventory', () => {
  it('holds 488 hosts, 448 of them Slurm nodes', () => {
    expect(INVENTORY).toHaveLength(488);
    expect(GROUPS.filter((g) => g.partition !== null).flatMap((g) => g.hosts)).toHaveLength(448);
  });

  it('puts the Slurm nodes in six overlapping partitions', () => {
    const count = new Map<string, number>();
    const members = (name: string) =>
      INVENTORY.filter((h) => partitionsOf(h.name, group(h.group)).includes(name)).map(
        (h) => h.name
      );
    for (const g of GROUPS) {
      for (const host of g.hosts) {
        for (const p of partitionsOf(host, g)) count.set(p, (count.get(p) ?? 0) + 1);
      }
    }
    expect(Object.fromEntries(count)).toEqual({
      cpu: 384,
      gpu: 64,
      debug: 8,
      interactive: 16,
      bigmem: 32,
      preempt: 448,
    });
    expect(members('debug')[0]).toBe('c001');
    expect(members('debug').at(-1)).toBe('c008');
    expect(members('interactive')[0]).toBe('c009');
    expect(members('interactive').at(-1)).toBe('c024');
    expect(members('bigmem')[0]).toBe('c353');
    expect(members('bigmem').at(-1)).toBe('c384');
    expect(partitionsOf('login1', group('fn_login'))).toEqual([]);
  });

  it('puts a compute node with no number in its group partition and preempt only', () => {
    expect(partitionsOf('cnode', group('fn_compute'))).toEqual(['cpu', 'preempt']);
  });

  it('puts g042 in fn_gpu, rack g03, with its hardware and OS groups', () => {
    const g042 = INVENTORY.find((h) => h.name === 'g042')!;
    expect(g042).toMatchObject({
      group: 'fn_gpu',
      hw: 'hw_dell_xe8640',
      os: 'os_rocky9',
      rack: 'g03',
      rackGroup: 'rack_g03',
      island: null,
    });
  });

  it('gives a management host no InfiniBand address', () => {
    const mg1 = INVENTORY.find((h) => h.name === 'mg1')!;
    expect(mg1.ibIp).toBeNull();
    expect(mg1.bmcIp).toBe('10.30.0.1');
  });
});

describe('the probes of a host', () => {
  it('starts with the SSH gate and ends with the drift check on a Slurm node', () => {
    const probes = probesOf('g001');
    expect(probes[0]).toEqual({ id: 'ssh', args: '', viaSsh: false });
    expect(probes.at(-1)).toEqual({ id: 'drift', args: '', viaSsh: true });
    expect(probes).toContainEqual({ id: 'ssh_check_gpu_nvidia', args: '85', viaSsh: true });
    expect(probes).toContainEqual({ id: 'check_bmc', args: '', viaSsh: false });
    expect(probes).toContainEqual({
      id: 'ssh_check_services',
      args: 'sshd,slurmd,nvidia-persistenced',
      viaSsh: true,
    });
  });

  it('gives a storage host its SMART check and no drift check', () => {
    const ids = probesOf('io01').map((p) => p.id);
    expect(ids).toContain('ssh_check_disk_smart');
    expect(ids).not.toContain('drift');
  });

  it('lists the checks by id between the gate and the drift check', () => {
    const ids = probesOf('g001').map((p) => p.id);
    const middle = ids.slice(1, -1);
    expect(middle).toEqual([...middle].sort());
  });

  it('every probe has the name the pack gives it', () => {
    for (const name of ['g001', 'c001', 'io01', 'login1']) {
      for (const { id, viaSsh } of probesOf(name)) {
        expect(id).toMatch(/^(ssh|drift|check_bmc|check_prometheus@\w+|ssh_check_\w+)$/);
        expect(checkLabel(id), id).not.toBe(id);
        expect(viaSsh, id).toBe(id === 'drift' || id.startsWith('ssh_check_'));
      }
    }
  });
});
