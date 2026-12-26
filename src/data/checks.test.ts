import { describe, expect, it } from 'vitest';
import { allPassed, checkLabel, checkShort } from './checks';

const PAIRS: [id: string, short: string, label: string][] = [
  ['ssh', 'ssh', 'SSH reachable'],
  ['check_bmc', 'bmc', 'BMC answers'],
  ['ssh_check_dmesg_errors', 'dmesg', 'Kernel errors'],
  ['ssh_check_fs_usage', 'fs_usage', 'Filesystem usage'],
  ['ssh_check_fs_mount', 'fs_mount', 'Filesystem mounted'],
  ['ssh_check_services', 'services', 'Services running'],
  ['ssh_check_ib_errors', 'ib_errors', 'InfiniBand errors'],
  ['ssh_check_mce_errors', 'mce', 'Machine check errors'],
  ['ssh_check_ram_ecc_errors', 'ram_ecc', 'Memory ECC errors'],
  ['ssh_check_gpu_nvidia', 'gpu_nvidia', 'NVIDIA GPUs'],
  ['ssh_check_pcie_aer_errors', 'pcie_aer', 'PCIe errors'],
  ['ssh_check_disk_smart', 'disk_smart', 'Disk health (SMART)'],
  ['drift', 'drift', 'Matches the inventory'],
];

describe('checkLabel', () => {
  it.each(PAIRS)('labels the thirteen checks as validated: %s', (id, short, label) => {
    expect(checkLabel(id)).toBe(label);
    expect(checkShort(id)).toBe(short);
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

describe('allPassed', () => {
  it('takes one check at least, and a result of each', () => {
    const pass = (...oks: (boolean | null)[]) => allPassed(oks.map((ok) => ({ ok })));
    expect(pass(true, true)).toBe(true);
    expect(pass(true, false)).toBe(false);
    expect(pass(true, null)).toBe(false);
    expect(pass()).toBe(false);
  });
});
