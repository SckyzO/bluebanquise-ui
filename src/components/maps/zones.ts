// The lines of the map by rack: one per island, then one per function group for what has none, each
// with its racks and its slices. The hosts that Slurm does not know keep one mark each, below.
import type { Host, Snapshot } from '../../data/model';
import { unitsOf, type Unit } from '../../data/units';
import { mapGroups } from '../mapLayers';

export interface Zone {
  key: string;
  label: string;
  /** `size`: every host that the inventory has in the rack, drawn or not; of a slice, its hosts. */
  units: (Unit & { size: number })[];
  /** The nodes the line draws. */
  hosts: number;
}

/** `marks`: the function groups that keep one mark a host, in the order the map draws groups. */
type Zones = { zones: Zone[]; marks: string[] };

// A larger group of hosts out of Slurm would be as long to read as the nodes: it is cut like them.
const MARKS_MAX = 200;

const { compare } = new Intl.Collator(undefined, { numeric: true });

const firstOf = (names: (string | null)[]): string | null =>
  names.reduce<string | null>(
    (first, name) =>
      name !== null && name !== first && (first === null || compare(name, first) < 0)
        ? name
        : first,
    null
  );

const nodes = (units: Zone['units']) => units.reduce((n, unit) => n + unit.hosts.length, 0);

/**
 * The groups that keep marks: none of their hosts is a Slurm node, and they are few enough. A group
 * goes whole one way or the other, so that no host is drawn twice.
 */
function marksOf(hosts: readonly Host[]): Set<string> {
  const groups = new Map<string, { count: number; slurm: boolean }>();
  for (const host of hosts) {
    const group = groups.get(host.group) ?? { count: 0, slurm: false };
    group.count += 1;
    group.slurm ||= host.slurm !== null;
    groups.set(host.group, group);
  }
  return new Set([...groups].flatMap(([id, g]) => (!g.slurm && g.count <= MARKS_MAX ? [id] : [])));
}

function allZones(hosts: readonly Host[]): Zones {
  const marks = marksOf(hosts);
  const sizes = new Map<string, number>();
  for (const { rack } of hosts) {
    if (rack !== null) sizes.set(rack, (sizes.get(rack) ?? 0) + 1);
  }

  const lines = new Map<string, Zone & { island: boolean }>();
  for (const unit of unitsOf(hosts.filter((h) => !marks.has(h.group)))) {
    // A rack of two islands, or of two groups without one, goes whole with the first.
    const island = firstOf(unit.hosts.map((h) => h.island));
    const label = island ?? firstOf(unit.hosts.map((h) => h.group))!;
    const key = `${island === null ? 'group' : 'island'} ${label}`;
    let line = lines.get(key);
    if (line === undefined) {
      line = { key, label, units: [], hosts: 0, island: island !== null };
      lines.set(key, line);
    }
    line.units.push({
      ...unit,
      size: unit.kind === 'rack' ? sizes.get(unit.name)! : unit.hosts.length,
    });
  }

  return {
    zones: [...lines.values()]
      .sort((a, b) => Number(b.island) - Number(a.island) || compare(a.label, b.label))
      .map(({ key, label, units }) => ({ key, label, units, hosts: nodes(units) })),
    // `mapGroups` reads the hosts of a snapshot and nothing else.
    marks: mapGroups({ hosts } as Snapshot, [...marks]).map(({ id }) => id),
  };
}

/** The same lines with the hosts of `groups` alone: no rack moves, and none changes size. */
function narrowed({ zones, marks }: Zones, groups: readonly string[]): Zones {
  const kept = new Set(groups);
  return {
    zones: zones.flatMap((zone) => {
      const units = zone.units.flatMap((unit) => {
        const hosts = unit.hosts.filter((h) => kept.has(h.group));
        return hosts.length > 0 ? [{ ...unit, hosts }] : [];
      });
      return units.length > 0 ? [{ ...zone, units, hosts: nodes(units) }] : [];
    }),
    marks: marks.filter((id) => kept.has(id)),
  };
}

// 10,000 hosts are cut once per list of hosts, however often the map is drawn.
const cuts = new WeakMap<
  readonly Host[],
  { all: Zones; byGroups: WeakMap<readonly string[], Zones> }
>();

/** The lines of the map for `hosts`, the whole inventory: `groups` narrows what they hold. */
export function zonesOf(hosts: readonly Host[], groups?: readonly string[]): Zones {
  let cut = cuts.get(hosts);
  if (cut === undefined) {
    cut = { all: allZones(hosts), byGroups: new WeakMap() };
    cuts.set(hosts, cut);
  }
  if (groups === undefined) return cut.all;
  let some = cut.byGroups.get(groups);
  if (some === undefined) {
    some = narrowed(cut.all, groups);
    cut.byGroups.set(groups, some);
  }
  return some;
}
