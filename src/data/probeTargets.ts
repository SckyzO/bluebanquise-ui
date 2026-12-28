// Which hosts a Supervision probe reaches, which of them a failure drains from Slurm, and which
// groups set the same probe. An operator reads it before adding a probe that can stop hundreds of
// nodes: what BBUI cannot see, it says, and never takes for "nothing is drained".
import { joinNames } from './joinNames';
import type { Host, ProbeGroup } from './model';
import { RACK_PREFIX } from './normalize/federator';
import { drainsNode } from './rules';

/** `block` is what the group sets, 'none' when it has no block, null when BBUI cannot know. */
export type SiteGroup = { name: string; hosts: string[]; block: ProbeGroup | 'none' | null };

// The groups of the inventory that a host names, a kind after the other.
const NAMED_BY_HOST: ((host: Host) => string | null)[] = [
  (h) => h.group,
  (h) => h.hw,
  (h) => h.os,
  (h) => (h.rack === null ? null : `${RACK_PREFIX}${h.rack}`),
];

/**
 * Supervision's groups in the order written, then the function, hardware, OS and rack groups with no
 * block. A group of another kind with no block is not there: nothing tells BBUI of it.
 */
export function siteGroups(
  hosts: readonly Host[],
  groups: readonly ProbeGroup[] | null
): SiteGroup[] {
  const list: SiteGroup[] = (groups ?? []).map((g) => ({
    name: g.name,
    hosts: g.hosts,
    block: g,
  }));
  const written = new Set(list.map((g) => g.name));
  const block = groups === null ? null : 'none';
  for (const nameOf of NAMED_BY_HOST) {
    const members = new Map<string, string[]>();
    for (const host of hosts) {
      const name = nameOf(host);
      if (name === null || written.has(name)) continue;
      const others = members.get(name);
      if (others) others.push(host.name);
      else members.set(name, [host.name]);
    }
    for (const name of [...members.keys()].sort()) {
      list.push({ name, hosts: members.get(name)!, block });
    }
  }
  return list;
}

/** The group of that name; `all`, which Ansible has everywhere; null for a group nobody knows. */
export function siteGroup(
  name: string,
  list: readonly SiteGroup[],
  hosts: readonly Host[]
): SiteGroup | null {
  const known = list.find((g) => g.name === name);
  if (known) return known;
  if (name !== 'all') return null;
  // `all` has no block only if the list shows that the site gives its groups.
  const given = list.length > 0 && list.every((g) => g.block !== null);
  return { name, hosts: hosts.map((h) => h.name), block: given ? 'none' : null };
}

export type Reach = {
  hosts: string[];
  /** Those the host list lacks: `nodes` and `drained` are of the others. */
  missing: string[];
  /**
   * The Slurm nodes among them. null: BBUI cannot see. `drained` may still be known then: hosts that
   * no command applies to are not drained, nodes or not.
   */
  nodes: string[] | null;
  /**
   * The hosts a failed probe drains, and the groups whose command does it. `unread`: the groups whose
   * command applies to a node BBUI does not see drained, and may drain it. null: BBUI cannot see.
   */
  drained: { hosts: string[]; by: string[]; unread: string[] } | null;
};

/**
 * `slurmKnown` is false until the Slurm pack has answered, and on a site without it: no host reads as
 * a node then, and an on_fail may drain one all the same. Do not pass an empty `names`, nor the hosts
 * of a group whose hosts are unknown: the answer would read as that of hosts no probe drains.
 */
export function reachOf(
  names: string[],
  hosts: readonly Host[],
  groups: readonly ProbeGroup[] | null,
  slurmKnown: boolean
): Reach {
  const reached = [...new Set(names)];
  const byName = new Map(hosts.map((h) => [h.name, h]));
  // A host the list lacks may be a node all the same: nothing is said of it.
  const missing = reached.filter((name) => !byName.has(name));
  const listed = reached.filter((name) => byName.has(name));
  if (listed.length === 0 && missing.length > 0) {
    return { hosts: reached, missing, nodes: null, drained: null };
  }
  const nodes = slurmKnown ? listed.filter((name) => byName.get(name)!.slurm !== null) : null;
  const reach = { hosts: reached, missing, nodes };
  if (nodes?.length === 0) return { ...reach, drained: { hosts: [], by: [], unread: [] } };
  if (groups === null) return { ...reach, drained: null };

  // The on_fail of a host is that of the last of its groups that sets one.
  const lastOnFail = new Map<string, ProbeGroup>();
  for (const group of groups) {
    if (group.onFail === null) continue;
    for (const name of group.hosts) lastOnFail.set(name, group);
  }
  const by = new Set<ProbeGroup>();
  const unread = new Set<ProbeGroup>();
  const drained = (nodes ?? listed).filter((name) => {
    const group = lastOnFail.get(name);
    if (!group) return false;
    const drains = drainsNode(group.onFail!);
    // An empty on_fail overrides the earlier ones, and runs nothing.
    if (drains) by.add(group);
    else if (group.onFail!.trim() !== '') unread.add(group);
    return drains;
  });
  // A command applies to hosts that may be nodes or not: whether it drains them is not known.
  if (nodes === null && by.size + unread.size > 0) return { ...reach, drained: null };
  const inOrder = (set: Set<ProbeGroup>) => groups.filter((g) => set.has(g)).map((g) => g.name);
  return { ...reach, drained: { hosts: drained, by: inOrder(by), unread: inOrder(unread) } };
}

export type Setter = {
  group: string;
  args: string;
  /** Its hosts among the chosen ones. */
  shared: string[];
  /** Those of `shared` where it is the last of all the groups that set the probe, chosen or not. */
  wins: string[];
  /** Those of `shared` where a chosen group is the last of all the groups that set the probe. */
  loses: string[];
  /** How many hosts are chosen. */
  total: number;
};

/**
 * The other groups that set `key` and share a host with the choice; only when none does, all the
 * others, `shared` empty. `at` is a chosen group's place in the order written, Infinity for a new
 * block. Do not pass a choice of no host, nor a group whose hosts are unknown: it would read as one
 * that shares no host with any group.
 */
export function settersOf(
  key: string,
  chosen: readonly { group: string; hosts: string[]; at: number }[],
  groups: readonly ProbeGroup[]
): Setter[] {
  const taken = new Set(chosen.map((c) => c.group));
  // For each chosen host, the place of the last chosen group that holds it.
  const last = new Map<string, number>();
  for (const { hosts, at } of chosen) {
    for (const host of hosts) last.set(host, Math.max(at, last.get(host) ?? at));
  }
  const others = groups.flatMap((group, at) => {
    const probe = group.probes.find((p) => p.id === key);
    return !probe || taken.has(group.name) ? [] : [{ group, args: probe.args, at }];
  });
  // For each host, the place of the last group that is not chosen and sets the probe on it.
  const lastOther = new Map<string, number>();
  for (const { group, at } of others) {
    for (const host of group.hosts) lastOther.set(host, at);
  }
  const setters = others.map(({ group, args, at }): Setter => {
    const shared = group.hosts.filter((h) => last.has(h));
    const wins = shared.filter((h) => at > last.get(h)! && at === lastOther.get(h));
    const loses = shared.filter((h) => last.get(h)! > lastOther.get(h)!);
    return { group: group.name, args, shared, wins, loses, total: last.size };
  });
  const sharing = setters.filter((s) => s.shared.length > 0);
  return sharing.length > 0 ? sharing : setters;
}

/**
 * How many hosts could not check a probe at their last pass, by group and by probe. A host counts for
 * the last group that sets the probe on it, whose arguments it ran with. `groups` are all those of
 * the site, in the order written; one with nothing to count is not there.
 */
export function notCheckedIn(
  hosts: readonly Pick<Host, 'name' | 'notChecked'>[],
  groups: readonly ProbeGroup[]
): Map<ProbeGroup, Map<string, number>> {
  // For each such probe, the group that sets it on a host.
  const setters = new Map<string, Map<string, ProbeGroup>>();
  for (const id of new Set(hosts.flatMap((h) => h.notChecked))) {
    const setting = groups.filter((g) => g.probes.some((p) => p.id === id));
    setters.set(id, new Map(setting.flatMap((g) => g.hosts.map((name) => [name, g] as const))));
  }
  const counts = new Map<ProbeGroup, Map<string, number>>();
  for (const { name, notChecked } of hosts) {
    for (const id of notChecked) {
      const group = setters.get(id)!.get(name);
      if (!group) continue;
      const own = counts.get(group) ?? new Map<string, number>();
      counts.set(group, own.set(id, (own.get(id) ?? 0) + 1));
    }
  }
  return counts;
}

function fewNames(groups: string[]): string {
  return groups.length <= 3
    ? joinNames(groups)
    : `${groups[0]} and ${groups.length - 1} more groups`;
}

// A command BBUI does not read as a drain may still be one: a site may drain with its own script.
function unreadText(unread: string[]): string {
  if (unread.length === 0) return '';
  const [runs, commands, they] =
    unread.length === 1
      ? ['runs', 'a command of its own', 'it drains']
      : ['run', 'commands of their own', 'they drain'];
  return ` ${fewNames(unread)} ${runs} ${commands} on a failure: BBUI cannot see whether ${they}.`;
}

function missingText(count: number): string {
  const why = count === 1 ? 'it is' : 'they are';
  return `BBUI cannot see what a failure does to ${count} of them: ${why} not in the host list.`;
}

/** What a failed probe does to the hosts. The count of hosts is the caller's to write. */
export function reachText({ hosts, missing, nodes, drained }: Reach): string {
  if (drained === null) {
    // Hosts that are not known to be nodes are not called so.
    const what = nodes === null ? 'host' : 'node';
    const these = hosts.length === 1 ? `this ${what}` : `these ${what}s`;
    return `BBUI cannot see whether a failed probe drains ${these}.`;
  }
  const listed = hosts.length - missing.length;
  const text =
    drainText(listed, missing.length > 0, nodes?.length === 0, drained) +
    unreadText(drained.unread);
  // What BBUI cannot see comes first: the rest is of the others only.
  return missing.length === 0 ? text : `${missingText(missing.length)} ${text}`;
}

// What it does to the `listed` hosts, those of the host list; `others` when some hosts are not, and
// `noNode` when none of the listed ones is a Slurm node.
function drainText(
  listed: number,
  others: boolean,
  noNode: boolean,
  drained: NonNullable<Reach['drained']>
): string {
  const one = listed === 1;
  const them = one ? 'it' : 'them';
  const rest = one ? 'the other one' : 'the others';
  if (noNode) {
    let what = one
      ? 'This host is not drained: it is not a Slurm node.'
      : 'These hosts are not drained: they are not Slurm nodes.';
    if (others) {
      what = one
        ? 'The other one is not drained: it is not a Slurm node.'
        : 'The others are not drained: they are not Slurm nodes.';
    }
    return `${what} A failed probe puts ${them} in error.`;
  }
  const count = drained.hosts.length;
  if (count === 0) {
    const none = drained.unread.length === 0 ? 'No group drains' : 'BBUI sees no group that drains';
    return `${none} ${others ? rest : them}. A failed probe puts ${them} in error.`;
  }

  const verb = drained.by.length === 1 ? 'drains' : 'drain';
  const by = `${fewNames(drained.by)} ${verb}`;
  const whose = count === 1 ? 'its' : 'their';
  if (count < listed) {
    const of = others ? 'the others' : 'them';
    const left = others ? 'the rest' : 'the others';
    return `${by} ${count} of ${of} on ${whose} first failed probe. A failed probe puts ${left} in error.`;
  }
  if (others) return `${by} ${rest} on ${whose} first failed probe.`;
  return one
    ? `It is a Slurm node, and ${by} it on its first failed probe.`
    : `All of them are Slurm nodes, and ${by} a node on its first failed probe.`;
}

const withArgs = (args: string, form: string): string => {
  if (args === form) return 'with the same arguments';
  return args === '' ? 'with no arguments' : `with ${args}`;
};

/**
 * A sentence for each that shares a host, or one for all when none does. `args` are those of the form,
 * and `several` is true when more than one group is chosen.
 */
export function setterTexts(setters: Setter[], args: string, several = false): string[] {
  const sharing = setters.filter((s) => s.shared.length > 0);
  if (sharing.length === 0) {
    const [first, ...others] = setters;
    if (!first) return [];
    if (others.length === 0) {
      const apart = several ? 'It shares no host with yours.' : 'No host is in both groups.';
      return [`${first.group} sets this probe too, ${withArgs(first.args, args)}. ${apart}`];
    }
    const more = `${others.length} more ${others.length === 1 ? 'group' : 'groups'}`;
    const apart = several ? 'They share no host with yours.' : 'No host is in both.';
    return [`${first.group} and ${more} set this probe too. ${apart}`];
  }
  return sharing.map((setter) => {
    const { group, shared, wins, loses, total } = setter;
    let on = `on ${shared.length} of them`;
    if (shared.length === total) on = total === 1 ? 'on it' : 'on them';
    const sets = `${group} sets this probe ${on} ${withArgs(setter.args, args)}.`;
    // With the same arguments the result is the same, whoever wins.
    if (setter.args === args) return sets;
    const after = 'because its lines come after.';
    if (loses.length === shared.length) return `${sets} Yours wins, ${after}`;
    if (wins.length > 0 && loses.length > 0) {
      return `${sets} It wins on ${wins.length} of those and yours on ${loses.length}, by the order of their lines.`;
    }
    if (loses.length > 0) return `${sets} Yours wins on ${loses.length} of those, ${after}`;
    // Where neither wins, a later group beats both: nothing is said of those hosts.
    if (wins.length === 0) return sets;
    const where = wins.length === shared.length ? 'there' : `on ${wins.length} of those`;
    return `${sets} It wins ${where}, ${after}`;
  });
}
