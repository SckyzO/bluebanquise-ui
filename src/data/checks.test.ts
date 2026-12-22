import { describe, expect, it } from 'vitest';
import { CHECK_LABELS, checkLabel, checkShort } from './checks';

const PAIRS: [string, string][] = [
  ['ssh', 'SSH reachable'],
  ['check_bmc', 'BMC answers'],
  ['ssh_check_dmesg_errors', 'Kernel errors'],
  ['ssh_check_fs_usage', 'Filesystem usage'],
  ['ssh_check_fs_mount', 'Filesystem mounted'],
  ['ssh_check_services', 'Services running'],
  ['ssh_check_ib_errors', 'InfiniBand errors'],
  ['ssh_check_mce_errors', 'Machine check errors'],
  ['ssh_check_ram_ecc_errors', 'Memory ECC errors'],
  ['ssh_check_gpu_nvidia', 'NVIDIA GPUs'],
  ['ssh_check_pcie_aer_errors', 'PCIe errors'],
  ['ssh_check_disk_smart', 'Disk health (SMART)'],
  ['drift', 'Matches the inventory'],
];

describe('checkLabel', () => {
  it('holds the thirteen checks', () => {
    expect(Object.keys(CHECK_LABELS)).toHaveLength(13);
  });

  it.each(PAIRS)('labels the thirteen checks as validated: %s', (id, label) => {
    expect(checkLabel(id)).toBe(label);
  });

  it('gives an id it does not know as written', () => {
    expect(checkLabel('ssh_check_foo')).toBe('ssh_check_foo');
  });

  it('labels the pack names and keeps the short form', () => {
    expect(checkLabel('ssh_check_dmesg_errors')).toBe('Kernel errors');
    expect(checkShort('ssh_check_dmesg_errors')).toBe('dmesg');
    expect(checkShort('ssh_check_mce_errors')).toBe('mce');
    expect(checkShort('check_bmc')).toBe('bmc');
    expect(checkShort('drift')).toBe('drift');
  });

  it('a probe the table does not know keeps its name', () => {
    expect(checkLabel('ssh_check_site_quota')).toBe('ssh_check_site_quota');
    expect(checkShort('ssh_check_site_quota')).toBe('ssh_check_site_quota');
    expect(checkShort('constructor')).toBe('constructor');
  });
});
