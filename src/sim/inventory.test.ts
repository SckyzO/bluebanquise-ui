import { describe, expect, it } from 'vitest';
import { GROUPS, INVENTORY, probesFor } from './inventory';

const group = (id: string) => GROUPS.find((g) => g.id === id)!;

describe('inventory', () => {
  it('holds 488 hosts, 448 of them Slurm nodes', () => {
    expect(INVENTORY).toHaveLength(488);
    expect(GROUPS.filter((g) => g.partition !== null).flatMap((g) => g.hosts)).toHaveLength(448);
  });

  it('puts g042 in fn_gpu, rack g03, with its hardware and OS groups', () => {
    const g042 = INVENTORY.find((h) => h.name === 'g042')!;
    expect(g042).toMatchObject({
      group: 'fn_gpu',
      hw: 'hw_dell_xe8640',
      os: 'os_rocky9',
      rack: 'g03',
    });
  });

  it('gives a management host no InfiniBand address', () => {
    const mg1 = INVENTORY.find((h) => h.name === 'mg1')!;
    expect(mg1.ibIp).toBeNull();
    expect(mg1.bmcIp).toBe('10.30.0.1');
  });
});

describe('probesFor', () => {
  it('starts with the SSH gate and ends with the drift check on a Slurm node', () => {
    const probes = probesFor(group('fn_gpu'));
    expect(probes[0]).toEqual(['ssh', '']);
    expect(probes.at(-1)).toEqual(['drift', '']);
    expect(probes).toContainEqual(['ssh_check_gpu_nvidia', '85']);
    expect(probes).toContainEqual(['ssh_check_services', 'sshd,slurmd,nvidia-persistenced']);
  });

  it('gives a storage host its SMART check and no drift check', () => {
    const names = probesFor(group('fn_storage')).map(([name]) => name);
    expect(names).toContain('ssh_check_disk_smart');
    expect(names).not.toContain('drift');
  });
});
