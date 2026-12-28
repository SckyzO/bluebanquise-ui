// Which hosts a Supervision probe reaches, which of them a failure drains from Slurm, and which
// groups set the same probe. An operator reads it before adding a probe that can stop hundreds of
// nodes: what BBUI cannot see, it says, and never takes for "nothing is drained".
import { joinNames } from './joinNames';
import type { Host, ProbeGroup } from './model';
import { drainsNode } from './rules';

/** `block` is what the group sets, 'none' when it has no block, null when BBUI cannot know. */
export type SiteGroup = { name: string; hosts: string[]; block: ProbeGroup | 'none' | null };

/** Supervision's groups in the order written, then the function, hardware and OS groups with no block. */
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
  for (const kind of ['group', 'hw', 'os'] as const) {
    const members = new Map<string, string[]>();
    for (const host of hosts) {
      const name = host[kind];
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
  /** The Slurm nodes among them. null: BBUI cannot see. */
  nodes: string[] | null;
  /**
   * The hosts a failed probe drains, and the groups whose command does it. `unread`: the groups whose
   * command applies to a node BBUI does not see drained, and may drain it. null: BBUI cannot see.
   */
  drained: { hosts: string[]; by: string[]; unread: string[] } | null;
};

/** `slurmKnown` is false until the Slurm pack has answered: no host reads as a node then. */
export function reachOf(
  names: string[],
  hosts: readonly Host[],
  groups: readonly ProbeGroup[] | null,
  slurmKnown: boolean
): Reach {
  const reached = [...new Set(names)];
  const byName = new Map(hosts.map((h) => [h.name, h]));
  // A host the list lacks may be a node all the same.
  const known = slurmKnown && reached.every((name) => byName.has(name));
  const nodes = known ? reached.filter((name) => byName.get(name)!.slurm !== null) : null;
  if (nodes === null) return { hosts: reached, nodes, drained: null };
  if (nodes.length === 0) {
    return { hosts: reached, nodes, drained: { hosts: [], by: [], unread: [] } };
  }
  if (groups === null) return { hosts: reached, nodes, drained: null };

  // The on_fail of a host is that of the last of its groups that sets one.
  const lastOnFail = new Map<string, ProbeGroup>();
  for (const group of groups) {
    if (group.onFail === null) continue;
    for (const name of group.hosts) lastOnFail.set(name, group);
  }
  const by = new Set<ProbeGroup>();
  const unread = new Set<ProbeGroup>();
  const drained = nodes.filter((name) => {
    const group = lastOnFail.get(name);
    if (!group) return false;
    const drains = drainsNode(group.onFail!);
    (drains ? by : unread).add(group);
    return drains;
  });
  const inOrder = (set: Set<ProbeGroup>) => groups.filter((g) => set.has(g)).map((g) => g.name);
  return {
    hosts: reached,
    nodes,
    drained: { hosts: drained, by: inOrder(by), unread: inOrder(unread) },
  };
}

export type Setter = {
  group: string;
  args: string;
  /** Its hosts among the chosen ones. */
  shared: string[];
  /** Those of `shared` where it is the last of all the groups that set the probe, chosen or not. */
  wins: string[];
  /** Those of `shared` where a chosen group comes after it. */
  loses: string[];
  /** How many hosts are chosen. */
  total: number;
};

/**
 * The other groups that set `key` and share a host with the choice; only when none does, all the
 * others, `shared` empty. `at` is a chosen group's place in the order written, Infinity for a new
 * block.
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
    const loses = shared.filter((h) => at < last.get(h)!);
    return { group: group.name, args, shared, wins, loses, total: last.size };
  });
  const sharing = setters.filter((s) => s.shared.length > 0);
  return sharing.length > 0 ? sharing : setters;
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

/** What a failed probe does to the hosts. The count of hosts is the caller's to write. */
export function reachText(reach: Reach): string {
  return drainText(reach) + unreadText(reach.drained?.unread ?? []);
}

function drainText({ hosts, nodes, drained }: Reach): string {
  const one = hosts.length === 1;
  const them = one ? 'it' : 'them';
  if (nodes === null || drained === null) {
    return `BBUI cannot see whether a failed probe drains ${one ? 'this node' : 'these nodes'}.`;
  }
  if (nodes.length === 0) {
    const what = one
      ? 'This host is not drained: it is not a Slurm node.'
      : 'These hosts are not drained: they are not Slurm nodes.';
    return `${what} A failed probe puts ${them} in error.`;
  }
  const count = drained.hosts.length;
  if (count === 0) {
    const none = drained.unread.length === 0 ? 'No group drains' : 'BBUI sees no group that drains';
    return `${none} ${them}. A failed probe puts ${them} in error.`;
  }

  const verb = drained.by.length === 1 ? 'drains' : 'drain';
  const by = `${fewNames(drained.by)} ${verb}`;
  if (count < hosts.length) {
    const whose = count === 1 ? 'its' : 'their';
    return `${by} ${count} of them on ${whose} first failed probe. A failed probe puts the others in error.`;
  }
  return one
    ? `It is a Slurm node, and ${by} it on its first failed probe.`
    : `All of them are Slurm nodes, and ${by} a node on its first failed probe.`;
}

const withArgs = (args: string, form: string): string => {
  if (args === form) return 'with the same arguments';
  return args === '' ? 'with no arguments' : `with ${args}`;
};

/** A sentence for each that shares a host, or one for all when none does. `args` are those of the form. */
export function setterTexts(setters: Setter[], args: string): string[] {
  const sharing = setters.filter((s) => s.shared.length > 0);
  if (sharing.length === 0) {
    const [first, ...others] = setters;
    if (!first) return [];
    if (others.length === 0) {
      return [
        `${first.group} sets this probe too, ${withArgs(first.args, args)}. No host is in both groups.`,
      ];
    }
    const more = `${others.length} more ${others.length === 1 ? 'group' : 'groups'}`;
    return [`${first.group} and ${more} set this probe too. No host is in both.`];
  }
  return sharing.map((setter) => {
    const { group, shared, wins, loses, total } = setter;
    let on = `on ${shared.length} of them`;
    if (shared.length === total) on = total === 1 ? 'on it' : 'on them';
    const sets = `${group} sets this probe ${on} ${withArgs(setter.args, args)}.`;
    // With the same arguments the result is the same, whoever wins.
    if (setter.args === args) return sets;
    if (loses.length === shared.length) return `${sets} Yours wins, because its lines come after.`;
    // A later group beats it: neither it nor yours wins.
    if (wins.length === 0) return sets;
    const where = wins.length === shared.length ? 'there' : `on ${wins.length} of those`;
    return `${sets} It wins ${where}, because its lines come after.`;
  });
}
