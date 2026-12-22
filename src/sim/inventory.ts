// The simulated BlueBanquise inventory: function groups, their hosts, and what each host is.
import type { InventoryHost, ProbeDef } from '../data/model';
import { expand } from '../data/nodeset';
import { GPU_MODEL } from './gpus';

export interface Group {
  id: string;
  ns: string;
  hw: string;
  os: string;
  /** Network of the group: the third byte of its addresses is 2 × net (+ 1 past host 250). */
  net: number;
  /** Slurm partition, null for hosts that are not Slurm nodes. */
  partition: 'cpu' | 'gpu' | null;
  /** CPUs of a Slurm node, 0 for the others. */
  cpus: number;
  gpus: number;
  hosts: string[];
}

const group = (g: Omit<Group, 'hosts'>): Group => ({ ...g, hosts: expand(g.ns) });

export const GROUPS: readonly Group[] = [
  group({
    id: 'fn_compute',
    ns: 'c[001-384]',
    hw: 'hw_supermicro_as2125',
    os: 'os_rocky9',
    net: 2,
    partition: 'cpu',
    cpus: 128,
    gpus: 0,
  }),
  group({
    id: 'fn_gpu',
    ns: 'g[001-064]',
    hw: 'hw_dell_xe8640',
    os: 'os_rocky9',
    net: 4,
    partition: 'gpu',
    cpus: 96,
    gpus: 4,
  }),
  group({
    id: 'fn_management',
    ns: 'mg[1-2]',
    hw: 'hw_dell_r660',
    os: 'os_rocky9',
    net: 0,
    partition: null,
    cpus: 0,
    gpus: 0,
  }),
  group({
    id: 'fn_login',
    ns: 'login[1-4]',
    hw: 'hw_dell_r660',
    os: 'os_rocky9',
    net: 1,
    partition: null,
    cpus: 0,
    gpus: 0,
  }),
  group({
    id: 'fn_storage',
    ns: 'mds[1-2],io[01-24]',
    hw: 'hw_dell_r760xd2',
    os: 'os_rocky9',
    net: 5,
    partition: null,
    cpus: 0,
    gpus: 0,
  }),
  group({
    id: 'fn_service',
    ns: 'svc[1-8]',
    hw: 'hw_dell_r660',
    os: 'os_rocky9',
    net: 6,
    partition: null,
    cpus: 0,
    gpus: 0,
  }),
];

/**
 * The Slurm partitions of a node, as the site's slurm.conf would list them. They overlap: `cpu`
 * and `gpu` follow the group, `debug`, `interactive` and `bigmem` are slices of the compute
 * nodes, `preempt` takes every Slurm node. Hosts that are not Slurm nodes are in none.
 */
export function partitionsOf(name: string, g: Group): string[] {
  if (g.partition === null) return [];
  // The slices go by the node's number; a name with no number is in none of them.
  const digits = /\d+$/.exec(name)?.[0];
  const partitions: string[] = [g.partition];
  if (g.partition === 'cpu' && digits !== undefined) {
    const num = Number(digits);
    if (num <= 8) partitions.push('debug');
    else if (num <= 24) partitions.push('interactive');
    if (num >= 353) partitions.push('bigmem');
  }
  partitions.push('preempt');
  return partitions;
}

/**
 * The probes of a group, as `bluebanquise_supervision_checks` would define them: the SSH gate
 * first, the checks by id, then the drift check on Slurm nodes. Every check but the gate and the
 * BMC runs over SSH.
 */
export function probesFor(g: Group): ProbeDef[] {
  const services =
    g.partition !== null
      ? `sshd,slurmd${g.gpus > 0 ? ',nvidia-persistenced' : ''}`
      : g.id === 'fn_storage'
        ? 'sshd,lnet'
        : g.id === 'fn_management'
          ? 'sshd,httpd,slurmctld'
          : 'sshd,chronyd';
  const direct = (id: string, args = ''): ProbeDef => ({ id, args, viaSsh: false });
  const overSsh = (id: string, args = ''): ProbeDef => ({ id, args, viaSsh: true });
  const checks: ProbeDef[] = [
    direct('check_bmc'),
    overSsh('ssh_check_dmesg_errors', 'crit'),
    overSsh('ssh_check_fs_usage', '/ 90'),
    overSsh('ssh_check_services', services),
  ];
  if (g.id === 'fn_compute') {
    checks.push(
      overSsh('ssh_check_ib_errors'),
      overSsh('ssh_check_mce_errors'),
      overSsh('ssh_check_ram_ecc_errors')
    );
  }
  if (g.gpus > 0) {
    checks.push(
      overSsh('ssh_check_gpu_nvidia', '85'),
      overSsh('ssh_check_ib_errors'),
      overSsh('ssh_check_pcie_aer_errors')
    );
  }
  if (g.id === 'fn_storage')
    checks.push(overSsh('ssh_check_disk_smart'), overSsh('ssh_check_ib_errors'));
  if (g.id === 'fn_login')
    checks.push(overSsh('ssh_check_fs_mount', '/scratch 10.20.5.1@o2ib:/scratch'));
  checks.sort((a, b) => a.id.localeCompare(b.id));
  return [direct('ssh'), ...checks, ...(g.partition !== null ? [overSsh('drift')] : [])];
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

function inventoryHost(name: string, g: Group): InventoryHost {
  const num = Number(/\d+$/.exec(name)?.[0] ?? 1);
  const subnet = g.net * 2 + Math.floor((num - 1) / 250);
  const address = (first: number) => `10.${first}.${subnet}.${((num - 1) % 250) + 1}`;
  return {
    name,
    group: g.id,
    hw: g.hw,
    os: g.os,
    rack:
      g.id === 'fn_compute'
        ? `r${pad(Math.floor((num - 1) / 32) + 1)}`
        : g.id === 'fn_gpu'
          ? `g${pad(Math.floor((num - 1) / 16) + 1)}`
          : 'r00',
    ip: address(10),
    ibIp: g.id === 'fn_management' || g.id === 'fn_service' ? null : address(20),
    bmcIp: address(30),
    gpus: Array<string>(g.gpus).fill(GPU_MODEL),
    probes: probesFor(g),
  };
}

/** Every host of the inventory, group by group. */
export const INVENTORY: readonly InventoryHost[] = GROUPS.flatMap((g) =>
  g.hosts.map((name) => inventoryHost(name, g))
);
