import { describe, expect, it } from 'vitest';
import { CHECK_LABELS, checkLabel } from './checks';

const PAIRS: [string, string][] = [
  ['ssh', 'SSH reachable'],
  ['bmc', 'BMC answers'],
  ['dmesg', 'Kernel errors'],
  ['fs_usage', 'Filesystem usage'],
  ['fs_mount', 'Filesystem mounted'],
  ['services', 'Services running'],
  ['ib_errors', 'InfiniBand errors'],
  ['mce', 'Machine check errors'],
  ['ram_ecc', 'Memory ECC errors'],
  ['gpu_nvidia', 'NVIDIA GPUs'],
  ['pcie_aer', 'PCIe errors'],
  ['disk_smart', 'Disk health (SMART)'],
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
});
