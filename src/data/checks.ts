// The checks of the Supervision pack, by the name its `probes.yml` gives them.

// Each check the pack ships: the short form of its name, and its label.
const CHECKS: Readonly<Record<string, readonly [short: string, label: string]>> = {
  ssh: ['ssh', 'SSH reachable'],
  check_bmc: ['bmc', 'BMC answers'],
  ssh_check_dmesg_errors: ['dmesg', 'Kernel errors'],
  ssh_check_fs_usage: ['fs_usage', 'Filesystem usage'],
  ssh_check_fs_mount: ['fs_mount', 'Filesystem mounted'],
  ssh_check_services: ['services', 'Services running'],
  ssh_check_ib_errors: ['ib_errors', 'InfiniBand errors'],
  ssh_check_mce_errors: ['mce', 'Machine check errors'],
  ssh_check_ram_ecc_errors: ['ram_ecc', 'Memory ECC errors'],
  ssh_check_gpu_nvidia: ['gpu_nvidia', 'NVIDIA GPUs'],
  ssh_check_pcie_aer_errors: ['pcie_aer', 'PCIe errors'],
  ssh_check_disk_smart: ['disk_smart', 'Disk health (SMART)'],
  drift: ['drift', 'Matches the inventory'],
};

/** The label of each check the pack ships, as the UI shows it beside the short form of its name. */
export const CHECK_LABELS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(CHECKS).map(([id, [, label]]) => [id, label])
);

/** The label of a check; the id as written for one this table does not know. */
export function checkLabel(id: string): string {
  return Object.hasOwn(CHECKS, id) ? CHECKS[id][1] : id;
}

/** What the UI writes beside a label, "Kernel errors (dmesg)"; the id as written for an unknown one. */
export function checkShort(id: string): string {
  return Object.hasOwn(CHECKS, id) ? CHECKS[id][0] : id;
}
