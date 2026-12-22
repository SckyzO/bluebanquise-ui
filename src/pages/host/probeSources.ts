import type { GroupKind, ProbeConfig, Setting } from '../../data/model';

/** What the UI calls each kind of inventory group. */
export const KIND_LABELS: Record<GroupKind, string> = {
  function: 'Function',
  hardware: 'Hardware',
  os: 'OS',
  custom: 'Custom',
};

/** The keys of the settings that are not probes: where each is in a group's block. */
export const ON_FAIL_KEY = 'actions.on_fail';
const DRIFT_KEY = 'drift_check';
const SSH_USER_KEY = 'ssh.username';

/** One setting as one group gives it. */
export interface Line {
  /** Its place in the group's block, `probes.check_bmc` or `ssh.username`. */
  key: string;
  name: string;
  value: string;
  /** The group whose value the host has, when this one lost. */
  wonBy: string | null;
  /** The groups it wins over, in merge order. */
  overrides: string[];
}

export interface GroupBlock {
  name: string;
  kind: GroupKind;
  hosts: number;
  lines: Line[];
  checks: string[];
}

/** One block per group; `checks` are the ids of the rows it lights: the values it wins. */
export function groupBlocks(config: ProbeConfig): GroupBlock[] {
  const blocks = config.groups.map((group): GroupBlock => ({ ...group, lines: [], checks: [] }));
  const byName = new Map(blocks.map((block) => [block.name, block]));

  function place<T>(key: string, name: string, setting: Setting<T>) {
    const { value, group, overrides } = setting;
    // The role's default belongs to no group.
    if (group === null) return;
    for (const lost of overrides) {
      byName
        .get(lost.group)
        ?.lines.push({ key, name, value: String(lost.value), wonBy: group, overrides: [] });
    }
    byName.get(group)?.lines.push({
      key,
      name,
      value: String(value),
      wonBy: null,
      overrides: overrides.map((o) => o.group),
    });
  }

  const light = (group: string | null, id: string) => {
    if (group !== null) byName.get(group)?.checks.push(id);
  };

  for (const { id, args } of config.probes) {
    place(`probes.${id}`, id, args);
    light(args.group, id);
  }
  place(DRIFT_KEY, 'drift_check', config.driftCheck);
  // A drift check turned off has no row to light.
  if (config.driftCheck.value) light(config.driftCheck.group, 'drift');
  if (config.onFail !== null) place(ON_FAIL_KEY, 'on_fail', config.onFail);
  place(SSH_USER_KEY, 'ssh.username', config.sshUser);
  return blocks;
}

/** Whether a line is a probe, and not one of the group's other settings. */
export const isProbe = (line: Line) => line.key.startsWith('probes.');

/** Whether an on-fail command drains the host's Slurm node. */
export const drainsNode = (command: string) => /\bscontrol\b.*\bstate=drain/i.test(command);
