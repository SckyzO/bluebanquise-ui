// The simulated BlueBanquise inventories, one for each size of cluster: function groups, their hosts,
// and what each host is.
import type { InventoryHost } from '../data/model';
import { expand } from '../data/nodeset';
import { GPU_MODEL } from './gpus';

export interface Group {
  id: string;
  ns: string;
  hw: string;
  os: string;
  /** Network of the group: the third byte of its addresses is 2 × net, one more every 250 hosts. */
  net: number;
  /** Slurm partition, null for hosts that are not Slurm nodes. */
  partition: 'cpu' | 'gpu' | null;
  /** CPUs of a Slurm node, 0 for the others. */
  cpus: number;
  gpus: number;
  hosts: string[];
}

const group = (g: Omit<Group, 'hosts'>): Group => ({ ...g, hosts: expand(g.ns) });

/** The groups of the medium cluster. */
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
 * The Slurm partitions of a node of the medium cluster, as the site's slurm.conf would list them.
 * They overlap: `cpu` and `gpu` follow the group, `debug`, `interactive` and `bigmem` are slices of
 * the compute nodes, `preempt` takes every Slurm node. Hosts that are not Slurm nodes are in none.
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

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

// Where a host is, and in which island if the cluster has some. `num` is the number in its name,
// `place` its place in its group, from 1.
type PlaceOf = (
  g: Group,
  num: number,
  place: number
) => { rack: string; island: InventoryHost['island'] };

function inventoryHost(name: string, place: number, g: Group, placeOf: PlaceOf): InventoryHost {
  const num = Number(/\d+$/.exec(name)?.[0] ?? 1);
  // By place and not by number: hosts of two kinds in a group, as mds1 and io01, have the same one.
  const subnet = g.net * 2 + Math.floor((place - 1) / 250);
  const address = (first: number) => `10.${first}.${subnet}.${((place - 1) % 250) + 1}`;
  const { rack, island } = placeOf(g, num, place);
  return {
    name,
    group: g.id,
    hw: g.hw,
    os: g.os,
    rack,
    rackGroup: `rack_${rack}`,
    island,
    ip: address(10),
    ibIp: g.id === 'fn_management' || g.id === 'fn_service' ? null : address(20),
    bmcIp: address(30),
    gpus: Array<string>(g.gpus).fill(GPU_MODEL),
  };
}

const inventoryOf = (groups: readonly Group[], placeOf: PlaceOf): readonly InventoryHost[] =>
  groups.flatMap((g) => g.hosts.map((name, i) => inventoryHost(name, i + 1, g, placeOf)));

// 32 compute nodes a rack, 16 GPU nodes.
const rackOf = (num: number, size: number) => pad(Math.floor((num - 1) / size) + 1);

/** Every host of the medium cluster, group by group. */
export const INVENTORY = inventoryOf(GROUPS, (g, num) => {
  const rack =
    g.id === 'fn_compute'
      ? `r${rackOf(num, 32)}`
      : g.id === 'fn_gpu'
        ? `g${rackOf(num, 16)}`
        : 'r00';
  return { rack, island: null };
});

// ─── The small and the large cluster ─────────────────────────────────────────────

/** What a cluster has: its groups, their hosts, and the partitions of each. */
export interface Inventory {
  groups: readonly Group[];
  inventory: readonly InventoryHost[];
  partitionsOf(name: string, g: Group): string[];
}

const CPU_NODE = {
  hw: 'hw_supermicro_as2125',
  os: 'os_rocky9',
  partition: 'cpu',
  cpus: 128,
  gpus: 0,
} as const;
const GPU_NODE = {
  hw: 'hw_dell_xe8640',
  os: 'os_rocky9',
  partition: 'gpu',
  cpus: 96,
  gpus: 4,
} as const;
const SERVER = {
  hw: 'hw_dell_r660',
  os: 'os_rocky9',
  partition: null,
  cpus: 0,
  gpus: 0,
} as const;
const STORAGE = { ...SERVER, hw: 'hw_dell_r760xd2' } as const;

// The networks of the two, far enough apart for the 8,960 compute nodes of the large one.
const NET = { management: 0, login: 1, service: 2, storage: 3, bigmem: 4, gpu: 8, compute: 16 };

/** 20 hosts in one rack. */
export function smallInventory(): Inventory {
  const groups = [
    group({ id: 'fn_compute', ns: 'c[01-12]', net: NET.compute, ...CPU_NODE }),
    group({ id: 'fn_gpu', ns: 'g[01-04]', net: NET.gpu, ...GPU_NODE }),
    group({ id: 'fn_management', ns: 'mg1', net: NET.management, ...SERVER }),
    group({ id: 'fn_login', ns: 'login1', net: NET.login, ...SERVER }),
    group({ id: 'fn_storage', ns: 'io[1-2]', net: NET.storage, ...STORAGE }),
  ];
  return {
    groups,
    inventory: inventoryOf(groups, () => ({ rack: 'r01', island: null })),
    partitionsOf: (_name, g) => (g.partition === null ? [] : [g.partition]),
  };
}

// Iceberg 1 holds the servers, 2 to 8 the compute nodes, 40 racks each. The racks of GPU nodes and
// of large-memory nodes are in none.
const inIceberg = (iceberg: number, rack: string) => ({
  rack: `r${iceberg}${rack}`,
  island: `Iceberg ${iceberg}`,
});
const ICEBERG_NODES = 1280;
const icebergOf = (num: number) => Math.floor((num - 1) / ICEBERG_NODES) + 2;
const PLACES: Record<string, PlaceOf> = {
  fn_compute: (_g, num) => inIceberg(icebergOf(num), rackOf(((num - 1) % ICEBERG_NODES) + 1, 32)),
  fn_bigmem: (_g, num) => ({ rack: `l${rackOf(num, 32)}`, island: null }),
  fn_gpu: (_g, num) => ({ rack: `g${rackOf(num, 16)}`, island: null }),
  fn_management: () => inIceberg(1, '01'),
  fn_login: () => inIceberg(1, '01'),
  fn_storage: (_g, _num, place) => inIceberg(1, pad(Math.floor((place - 1) / 32) + 2)),
  fn_service: () => inIceberg(1, '05'),
};

// The projects that have 256 compute nodes each, from the first of Iceberg 4.
const PROJECTS = [
  'climate',
  'cfd',
  'genomics',
  'ai-lab',
  'materials',
  'astro',
  'fusion',
  'seismo',
  'nuclear',
  'ocean',
  'chem',
  'bio',
  'plasma',
  'energy',
];
const PROJECT_NODES = 256;

// 31 partitions, which overlap. The jobs of `cpu` run on the large-memory nodes too.
function largePartitions(name: string, g: Group): string[] {
  if (g.partition === null) return [];
  const num = Number(/\d+$/.exec(name)![0]);
  const partitions: string[] = [g.partition];
  if (g.id === 'fn_gpu') {
    if (num <= 16) partitions.push('gpu_debug');
    if (num > 512) partitions.push('gpu_long');
  } else if (g.id === 'fn_bigmem') {
    partitions.push('bigmem');
    if (num <= 32) partitions.push('viz');
  } else {
    partitions.push(`iceberg${icebergOf(num)}`);
    if (num <= 64) partitions.push('debug');
    else if (num <= 128) partitions.push('interactive');
    const project = PROJECTS[Math.floor((num - 1 - 2 * ICEBERG_NODES) / PROJECT_NODES)];
    if (project !== undefined) partitions.push(project);
    if (num > 7680) partitions.push('cpu_long');
  }
  partitions.push('preempt');
  return partitions;
}

/** 10,000 hosts in 8 icebergs, and racks out of them. */
export function largeInventory(): Inventory {
  const groups = [
    group({ id: 'fn_compute', ns: 'c[0001-8960]', net: NET.compute, ...CPU_NODE }),
    group({ id: 'fn_bigmem', ns: 'l[001-256]', net: NET.bigmem, ...CPU_NODE }),
    group({ id: 'fn_gpu', ns: 'g[001-640]', net: NET.gpu, ...GPU_NODE }),
    group({ id: 'fn_management', ns: 'mg[1-8]', net: NET.management, ...SERVER }),
    group({ id: 'fn_login', ns: 'login[1-16]', net: NET.login, ...SERVER }),
    group({ id: 'fn_storage', ns: 'mds[1-8],io[01-88]', net: NET.storage, ...STORAGE }),
    group({ id: 'fn_service', ns: 'svc[1-24]', net: NET.service, ...SERVER }),
  ];
  return {
    groups,
    inventory: inventoryOf(groups, (g, num, place) => PLACES[g.id](g, num, place)),
    partitionsOf: largePartitions,
  };
}
