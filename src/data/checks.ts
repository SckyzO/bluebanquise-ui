// The checks of the Supervision pack, by the id its `probes.yml` gives them.

/** The label of each check the pack ships, as the UI shows it beside the id. */
export const CHECK_LABELS: Readonly<Record<string, string>> = {
  ssh: 'SSH reachable',
  bmc: 'BMC answers',
  dmesg: 'Kernel errors',
  fs_usage: 'Filesystem usage',
  fs_mount: 'Filesystem mounted',
  services: 'Services running',
  ib_errors: 'InfiniBand errors',
  mce: 'Machine check errors',
  ram_ecc: 'Memory ECC errors',
  gpu_nvidia: 'NVIDIA GPUs',
  pcie_aer: 'PCIe errors',
  disk_smart: 'Disk health (SMART)',
  drift: 'Matches the inventory',
};

/** The label of a check; the id as written for one this table does not know. */
export function checkLabel(id: string): string {
  return Object.hasOwn(CHECK_LABELS, id) ? CHECK_LABELS[id] : id;
}
