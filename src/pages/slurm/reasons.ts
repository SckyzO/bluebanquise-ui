// The nodes that Slurm keeps out of production, a row per reason: what a large cluster is read by, in
// place of its nodes.
import { badgeLabel } from '../../components/badgeLabel';
import { checksOfReason, checkTitle } from '../../data/checks';
import type { Host } from '../../data/model';
import { slurmOut, slurmReasonParts } from '../../data/production';
import { isNodeDown, isWhole, unitsOf } from '../../data/units';

export interface ReasonRow {
  /** Its own, and in words: the table names the button that opens the row by it. */
  key: string;
  state: 'down' | 'drain';
  /** Without its author: "DIMM swap", "Kernel errors (dmesg)"; empty when Slurm has none. */
  reason: string;
  /** The rack that is down whole, which has a row of its own; null for any other row. */
  rack: string | null;
  /** The racks that the nodes fill, when they are in no other. */
  racks: string[];
  /** Who wrote the reason, by name. */
  by: string[];
  hosts: string[];
  /** The times of the reasons, null when no node has one. */
  newest: number | null;
  oldest: number | null;
}

type Out = { host: Host; reason: string; by: string };

function outOf(host: Host): Out {
  const { by, reason } = slurmReasonParts(host.slurmReason);
  if (by !== 'supervision') return { host, reason, by: by ?? 'Slurm' };
  // The order in which the probes failed says nothing: the same ones are one reason.
  const checks = checksOfReason(host.slurmReason).map(checkTitle).sort();
  return { host, reason: checks.length > 0 ? checks.join(', ') : reason, by: 'Supervision' };
}

/** The reason of most of them, the first by name when several are as frequent. */
function mostFrequent(nodes: readonly Out[]): string {
  const counts = new Map<string, number>();
  for (const { reason } of nodes) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  return [...counts].sort(([a, n], [b, m]) => m - n || (a < b ? -1 : 1))[0]![0];
}

/**
 * One row per state and reason, whoever wrote it, and one per rack that is down whole: more than
 * `whole` % of every host that the inventory has in it. Down first, then the most nodes.
 */
export function reasonRows(hosts: readonly Host[], whole: number): ReasonRow[] {
  const racks = unitsOf(hosts.filter((h) => h.rack !== null));
  const sizes = new Map(racks.map((rack) => [rack.name, rack.hosts.length]));
  const isOutAndDown = (h: Host) => slurmOut(h) && isNodeDown(h);
  const down = new Set(
    racks
      .filter((r) => isWhole(r.hosts.filter(isOutAndDown).length, r.hosts.length, whole))
      .map((r) => r.name)
  );

  const groups = new Map<
    string,
    { state: ReasonRow['state']; rack: string | null; nodes: Out[] }
  >();
  for (const host of hosts) {
    if (!slurmOut(host)) continue;
    const out = outOf(host);
    const state = isNodeDown(host) ? 'down' : 'drain';
    const rack = state === 'down' && host.rack !== null && down.has(host.rack) ? host.rack : null;
    const key =
      rack !== null
        ? `Rack ${rack}`
        : [badgeLabel('slurm', state), out.reason].filter((part) => part !== '').join(', ');
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { state, rack, nodes: [out] });
    else group.nodes.push(out);
  }

  /** The racks that these nodes are the whole of; none when one of the nodes is elsewhere. */
  const filled = (nodes: readonly Out[]): string[] => {
    const counts = new Map<string | null, number>();
    for (const { host } of nodes) counts.set(host.rack, (counts.get(host.rack) ?? 0) + 1);
    const names = [...counts.keys()].filter((name) => name !== null);
    return names.length === counts.size &&
      names.every((name) => isWhole(counts.get(name)!, sizes.get(name)!, whole))
      ? names
      : [];
  };

  return [...groups]
    .map(([key, { state, rack, nodes }]): ReasonRow => {
      const times = nodes.map((n) => n.host.slurmReasonAt).filter((at) => at !== null);
      return {
        key,
        state,
        reason: rack === null ? nodes[0]!.reason : mostFrequent(nodes),
        rack,
        racks: filled(nodes),
        by: [...new Set(nodes.map((n) => n.by))].sort(),
        hosts: nodes.map((n) => n.host.name),
        // Not `Math.max(...times)`: a reason can be on more nodes than a call takes arguments.
        newest: times.length === 0 ? null : times.reduce((a, b) => Math.max(a, b)),
        oldest: times.length === 0 ? null : times.reduce((a, b) => Math.min(a, b)),
      };
    })
    .sort(
      (a, b) =>
        Number(b.state === 'down') - Number(a.state === 'down') ||
        b.hosts.length - a.hosts.length ||
        (a.reason === b.reason ? 0 : a.reason < b.reason ? -1 : 1)
    );
}
