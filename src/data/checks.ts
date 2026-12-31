// The checks of the Supervision pack, by the name its `probes.yml` gives them.

import { joinNames } from './joinNames';
import { runsOverSsh } from './rules';
import { supervisionReason } from './slurmReason';

type Check = readonly [
  short: string,
  label: string,
  what?: string,
  usage?: string,
  needsArgs?: boolean,
];

// Each check the pack ships: the short form of its name, and its label. A check that is a script
// also says what it checks, and takes the arguments of the script's "# Usage:" line. Those carry no
// quotes: the panel refuses a quote in an argument. The last one says that the script fails on every
// host without arguments; the others have a default, or take none.
const CHECKS: Readonly<Record<string, Check>> = {
  ssh: ['ssh', 'SSH reachable'],
  check_bmc: ['bmc', 'BMC answers', 'The BMC answers, and reports no fault.'],
  ssh_check_dmesg_errors: [
    'dmesg',
    'Kernel errors',
    'No kernel log entry at the level given.',
    'err',
  ],
  ssh_check_fs_usage: [
    'fs_usage',
    'Filesystem usage',
    'The file system is not too full.',
    '/path 80',
    true,
  ],
  ssh_check_fs_mount: [
    'fs_mount',
    'Filesystem mounted',
    'The file system is mounted, from the expected source.',
    '/mount/point expected_source',
    true,
  ],
  ssh_check_services: [
    'services',
    'Services running',
    'Each service of the list is running.',
    'sshd,cron,slurmctld',
    true,
  ],
  ssh_check_ib_errors: ['ib_errors', 'InfiniBand errors', 'No error on the InfiniBand counters.'],
  ssh_check_mce_errors: [
    'mce',
    'Machine check errors',
    'No machine check error in the kernel log.',
  ],
  ssh_check_ram_ecc_errors: ['ram_ecc', 'Memory ECC errors', 'No memory ECC error.'],
  ssh_check_gpu_nvidia: [
    'gpu_nvidia',
    'NVIDIA GPUs',
    'The GPUs answer, with no Xid or ECC error, and are not too hot.',
    '[max_temp_celsius]',
  ],
  ssh_check_pcie_aer_errors: ['pcie_aer', 'PCIe errors', 'No PCIe error in the kernel log.'],
  ssh_check_disk_smart: ['disk_smart', 'Disk health (SMART)', 'The disks report good health.'],
  drift: ['drift', 'Matches the inventory'],
};

/**
 * A probe script; `onHost` when it runs over SSH, `usage` null when the script gives no usage,
 * `needsArgs` when it fails on every host without arguments.
 */
export type ProbeScript = {
  name: string;
  onHost: boolean;
  usage: string | null;
  needsArgs: boolean;
};

/** The scripts installed, and whether Supervision can run one of them alone, on demand. */
export type ProbeScripts = { test: boolean; scripts: ProbeScript[] };

/** What one probe gave, run once on a host. */
export type ProbeTest = {
  /** Null when it could not check. */
  ok: boolean | null;
  /** Null when the script did not run, or did not end. */
  exitCode: number | null;
  tookMs: number;
  /** All that it wrote. */
  output: string;
};

/** The scripts the pack ships, `ssh` and `drift` aside: those are not scripts. */
export const PACK_SCRIPTS: readonly ProbeScript[] = Object.entries(CHECKS).flatMap(
  ([name, [, , what, usage = null, needsArgs = false]]) =>
    what === undefined ? [] : [{ name, onHost: runsOverSsh(name), usage, needsArgs }]
);

/** "The file system is mounted, from the expected source.", or null for a script BBUI does not know. */
export function whatItChecks(name: string): string | null {
  return Object.hasOwn(CHECKS, name) ? (CHECKS[name][2] ?? null) : null;
}

/** The probe on a Prometheus query. It has no label of its own: the site names each one. */
export const ON_QUERY = 'check_prometheus';
const CAPITALS = new Set(['gpu', 'cpu', 'bmc', 'ib', 'ssh']);

/**
 * The script of a probe and the name given after it, to run a script twice or to name a query:
 * `ssh_check_fs_usage@var`. null for an id without one.
 */
function namedOf(id: string): { script: string; name: string } | null {
  const at = id.indexOf('@');
  return at < 0 || at === id.length - 1
    ? null
    : { script: id.slice(0, at), name: id.slice(at + 1) };
}

/** A name as a site writes it, `gpu_memory_temperature`, as a label: "GPU memory temperature". */
function nameLabel(name: string): string {
  const words = name.split('_').map((w) => (CAPITALS.has(w) ? w.toUpperCase() : w));
  const text = words.join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The label of a check; the id as written for one this table does not know. */
export function checkLabel(id: string): string {
  if (Object.hasOwn(CHECKS, id)) return CHECKS[id][1];
  const named = namedOf(id);
  if (named?.script === ON_QUERY) return nameLabel(named.name);
  return named !== null && Object.hasOwn(CHECKS, named.script)
    ? `${CHECKS[named.script][1]} (${named.name})`
    : id;
}

/**
 * What the UI writes beside a label, "Kernel errors (dmesg)"; the id as written for an unknown one.
 */
export function checkShort(id: string): string {
  if (Object.hasOwn(CHECKS, id)) return CHECKS[id][0];
  const named = namedOf(id);
  if (named?.script === ON_QUERY) return 'prometheus';
  return named !== null && Object.hasOwn(CHECKS, named.script)
    ? `${CHECKS[named.script][0]}@${named.name}`
    : id;
}

/** A check as Now names it: "Kernel errors (dmesg)", or its id alone for one the UI does not know. */
export function checkTitle(id: string): string {
  const name = checkLabel(id);
  return name === id ? name : `${name} (${checkShort(id)})`;
}

const FAILED = /^Failed:(.*)$/s;

const checkIds = (list: string): string[] =>
  list
    .split(',')
    .map((id) => id.trim())
    .filter((id) => id !== '');

/** The checks that Supervision's Error event names, "Failed: ssh, drift"; none for another text. */
export const checksOfError = (text: string): string[] => checkIds(FAILED.exec(text)?.[1] ?? '');

/** The checks that Slurm's reason "supervision: ssh,drift" names; none for another text. */
export const checksOfReason = (text: string): string[] => checkIds(supervisionReason(text) ?? '');

/** Whether a pass found nothing wrong: it ran one check at least, and each of them passed. */
export const allPassed = (probes: readonly { ok: boolean | null }[]): boolean =>
  probes.length > 0 && probes.every((p) => p.ok === true);

/**
 * Whether a pass found nothing wrong, though it could not check everything: one check passed at
 * least, none failed, and each other one was not checked. One that never ran says nothing yet.
 */
export const nothingFailed = (
  probes: readonly { ok: boolean | null; notChecked: boolean }[]
): boolean =>
  probes.some((p) => p.ok === true) && probes.every((p) => p.ok === true || p.notChecked);

/** The probes not checked by their names: "Node temperature and GPU health were not checked". */
export const notCheckedText = (ids: readonly string[]): string =>
  `${joinNames(ids.map(checkLabel))} ${ids.length === 1 ? 'was' : 'were'} not checked`;

/** What is said of a host for its probes not checked: names one, and counts them from two. */
export const notCheckedCount = (ids: readonly string[]): string =>
  ids.length === 1 ? notCheckedText(ids) : `${ids.length} probes were not checked`;
