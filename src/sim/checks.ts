// The simulated `bluebanquise_supervision_checks`, and the merge the Supervision role makes of it
// for each host (`templates/hosts.yml.j2` of the pack).
import { required } from '../data/inventoryFacts';
import type { InventoryHost } from '../data/model';
import { NODE_TEMPERATURE } from '../data/promql';
import type { SupervisionHostConfig, SupervisionSetting } from '../data/wire';

/** The block of one group in the variable. */
export interface GroupChecks {
  /** Probe name to its arguments, null for none. */
  probes?: Record<string, string | null>;
  drift_check?: boolean;
  actions?: { on_fail?: string };
  ssh?: { username?: string };
}

const ON_FAIL =
  'sudo /usr/bin/scontrol update nodename=$SUPERVISION_HOST state=drain ' +
  'reason="supervision: $SUPERVISION_PROBES"';

// What every function group checks.
const base = (services: string) => ({
  ssh_check_dmesg_errors: 'crit',
  ssh_check_fs_usage: '/ 90',
  ssh_check_services: services,
});

/** `bluebanquise_supervision_checks` of the medium cluster, in the order written. */
export const GROUP_CHECKS: ReadonlyMap<string, GroupChecks> = new Map<string, GroupChecks>([
  [
    'fn_compute',
    {
      probes: {
        ...base('sshd,slurmd'),
        ssh_check_ib_errors: null,
        ssh_check_mce_errors: null,
        ssh_check_ram_ecc_errors: null,
      },
      drift_check: true,
      actions: { on_fail: ON_FAIL },
    },
  ],
  [
    'fn_gpu',
    {
      probes: {
        ...base('sshd,slurmd,nvidia-persistenced'),
        ssh_check_gpu_nvidia: '85',
        ssh_check_ib_errors: null,
        'check_prometheus@node_temperature': `'${NODE_TEMPERATURE}' above 95`,
      },
      drift_check: true,
      actions: { on_fail: ON_FAIL },
    },
  ],
  [
    'fn_storage',
    { probes: { ...base('sshd,lnet'), ssh_check_ib_errors: null }, drift_check: false },
  ],
  [
    'fn_login',
    {
      probes: {
        ...base('sshd,chronyd'),
        ssh_check_fs_mount: '/scratch 10.20.5.1@o2ib:/scratch',
      },
    },
  ],
  ['fn_service', { probes: base('sshd,chronyd') }],
  ['fn_management', { probes: base('sshd,httpd,slurmctld') }],
  ['hw_supermicro_as2125', { probes: { check_bmc: null, ssh_check_disk_smart: null } }],
  [
    'hw_dell_xe8640',
    { probes: { check_bmc: null, ssh_check_pcie_aer_errors: null, ssh_check_disk_smart: null } },
  ],
  ['hw_dell_r760xd2', { probes: { check_bmc: '24', ssh_check_disk_smart: null } }],
  ['hw_dell_r660', { probes: { check_bmc: null } }],
  ['os_rocky9', { ssh: { username: 'root' } }],
  ['rack_g03', { probes: { ssh_check_fs_usage: '/ 95' } }],
]);

// What `group` sets over what an earlier group set. The role's default, of no group, did not lose.
function over<T>(
  before: SupervisionSetting<T> | undefined,
  value: T,
  group: string
): SupervisionSetting<T> {
  const lost =
    before === undefined || before.group === null
      ? []
      : [...before.overrides, { group: before.group, value: before.value }];
  return { value, group, overrides: lost };
}

/**
 * The configuration of a host in the groups `memberOf`: the blocks of its groups and of `all`, in
 * the order written. For one probe or action name the later group wins; `drift_check` and the SSH
 * user come from the last group that sets them. `groups` lists the groups whose block applies.
 */
export function mergeChecks(
  checks: ReadonlyMap<string, GroupChecks>,
  memberOf: ReadonlySet<string>
): Omit<SupervisionHostConfig, 'host' | 'groups'> & { groups: string[] } {
  const groups: string[] = [];
  const probes: SupervisionHostConfig['probes'] = {};
  const actions: SupervisionHostConfig['actions'] = {};
  let drift: SupervisionSetting<boolean> = { value: false, group: null, overrides: [] };
  let username: SupervisionSetting<string> = {
    value: 'bluebanquise',
    group: null,
    overrides: [],
  };
  for (const [group, block] of checks) {
    if (group !== 'all' && !memberOf.has(group)) continue;
    groups.push(group);
    for (const [name, args] of Object.entries(block.probes ?? {})) {
      probes[name] = over(probes[name], args, group);
    }
    for (const [name, command] of Object.entries(block.actions ?? {})) {
      actions[name] = over(actions[name], command, group);
    }
    if (block.drift_check !== undefined) drift = over(drift, block.drift_check, group);
    if (block.ssh?.username !== undefined) username = over(username, block.ssh.username, group);
  }
  return { groups, probes, drift_check: drift, actions, ssh_username: username };
}

/** A check of a probe pass. */
export interface SimProbe {
  id: string;
  args: string;
  /** True when it runs over SSH, so the SSH gate must pass first. */
  viaSsh: boolean;
  /** What a probe on a Prometheus query asks, and the value above which it fails. */
  onQuery?: { query: string; above: number };
}

const ON_QUERY = 'check_prometheus';

/** Whether a probe asks Prometheus, whatever name the site gives it after the script's. */
export const isOnQuery = (id: string): boolean => id === ON_QUERY || id.startsWith(`${ON_QUERY}@`);

const QUERY_ARGS = /^'([^']+)' above (\d+(?:\.\d+)?)$/;

// The arguments of a probe on a query, split once for all its passes. Throws for others than those of
// the simulated site: a query in single quotes, then `above` and a number.
function questionOf(id: string, args: string): Pick<SimProbe, 'onQuery'> {
  if (!isOnQuery(id)) return {};
  const [, query, above] = QUERY_ARGS.exec(args) ?? [];
  if (query === undefined) throw new Error(`${id} has arguments the demo cannot read: ${args}`);
  return { onQuery: { query, above: Number(above) } };
}

/** What a pass runs: the SSH gate when needed, the probes by name, the drift check. */
export function passOf(merged: ReturnType<typeof mergeChecks>): SimProbe[] {
  const probes = Object.keys(merged.probes)
    .sort()
    .map((id): SimProbe => {
      const args = String(merged.probes[id].value ?? '');
      return { id, args, viaSsh: id.startsWith('ssh_'), ...questionOf(id, args) };
    });
  const drift = merged.drift_check.value;
  const gate = drift || probes.some((p) => p.viaSsh);
  return [
    ...(gate ? [{ id: 'ssh', args: '', viaSsh: false }] : []),
    ...probes,
    ...(drift ? [{ id: 'drift', args: '', viaSsh: true }] : []),
  ];
}

/** The inventory groups of a host: its function, hardware, OS and rack groups. */
export const groupsOf = (h: InventoryHost): ReadonlySet<string> =>
  new Set([
    h.group,
    required(h.hw, `the hardware group of ${h.name}`),
    required(h.os, `the OS group of ${h.name}`),
    required(h.rackGroup, `the rack of ${h.name}`),
  ]);

/** Of `checks`, the blocks of the groups that these hosts are in. */
export function checksOf(
  hosts: readonly InventoryHost[],
  checks: ReadonlyMap<string, GroupChecks>
): ReadonlyMap<string, GroupChecks> {
  const groups = new Set(hosts.flatMap((h) => [...groupsOf(h)]));
  return new Map([...checks].filter(([group]) => groups.has(group)));
}

/**
 * The checks of the large cluster: its large-memory nodes are checked as its compute nodes are. The
 * group is not in GROUP_CHECKS, which the medium cluster and the lab have whole.
 */
export const LARGE_CHECKS: ReadonlyMap<string, GroupChecks> = new Map([
  ['fn_compute', GROUP_CHECKS.get('fn_compute')!],
  ['fn_bigmem', GROUP_CHECKS.get('fn_compute')!],
  ...GROUP_CHECKS,
]);
