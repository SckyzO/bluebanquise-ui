// Which groups of the inventory are racks, and which are islands. A group is one when its name
// starts with a prefix of the site's settings: `rack_r05` and `rack1` are the racks r05 and 1.

/** What starts the name of a rack's group and of an island's, in order of preference; [] for none. */
export type GroupPrefixes = { rack: string[]; island: string[] };

// BlueBanquise calls an island an iceberg. A site with both says that its islands are something else.
export const DEFAULT_GROUP_PREFIXES: GroupPrefixes = {
  rack: ['rack'],
  island: ['island', 'iceberg'],
};

/** A prefix without the `_` or `-` at its end: `rack` and `rack_` start the same groups. */
export const barePrefix = (prefix: string) => prefix.replace(/[_-]+$/, '');

/** A rack or an island: its group, and the name it is shown by, which no other one has. */
export type Place = { group: string; name: string };

type Found = { group: string; prefix: string; rest: string };

/**
 * What the group's name says after the prefix, null when it is no group of this prefix: `_`, `-` or
 * a digit must come next, so that `rack` does not take `racks_storage`. A prefix that ends with `_`
 * or `-` takes all that follows.
 */
function restOf(group: string, prefix: string): string | null {
  if (!group.startsWith(prefix)) return null;
  const after = group.slice(prefix.length);
  if (/[_-]$/.test(prefix)) return after || null;
  return /^[_\-\d]/.test(after) ? after.replace(/^[_-]/, '') || null : null;
}

/** The first prefix that a group of the host has decides, then `_` after it, then the first group. */
function find(groups: readonly string[], prefixes: readonly string[]): Found | null {
  for (const prefix of prefixes) {
    const found = groups.flatMap((group) => {
      const rest = restOf(group, prefix);
      return rest === null ? [] : [{ group, prefix, rest }];
    });
    if (found.length > 0) return found.find((f) => f.group[prefix.length] === '_') ?? found[0];
  }
  return null;
}

/**
 * The place of each host. Two groups that `nameOf` would show by one name are shown by their full
 * names: a name then stands for one group, and the pages compare names alone.
 */
function placesOf(
  hosts: readonly (readonly string[])[],
  prefixes: readonly string[],
  nameOf: (found: Found) => string
): (Place | null)[] {
  const found = hosts.map((groups) => find(groups, prefixes));
  const names = new Map(found.flatMap((f) => (f === null ? [] : [[f.group, nameOf(f)] as const])));
  // A full name can be the short one of another group: again, until no two are the same.
  for (let clash = true; clash;) {
    clash = false;
    const count = new Map<string, number>();
    for (const name of names.values()) count.set(name, (count.get(name) ?? 0) + 1);
    for (const [group, name] of names) {
      if (name === group || count.get(name) === 1) continue;
      names.set(group, group);
      clash = true;
    }
  }
  return found.map((f) => f && { group: f.group, name: names.get(f.group)! });
}

/** The rack of each host, from the groups of each: `rack_r05` is shown as r05. */
export const racksOf = (hosts: readonly (readonly string[])[], prefixes: readonly string[]) =>
  placesOf(hosts, prefixes, ({ rest }) => rest);

/** The island of each host. It keeps the word of its group: `iceberg2` is Iceberg 2. */
export const islandsOf = (hosts: readonly (readonly string[])[], prefixes: readonly string[]) =>
  placesOf(hosts, prefixes, ({ prefix, rest }) => {
    const word = barePrefix(prefix);
    return `${word.charAt(0).toUpperCase()}${word.slice(1)} ${rest}`;
  });
