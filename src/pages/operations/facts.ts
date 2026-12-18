// What the nodes of an item have in common, the issue panel's facts (spec §6): where they are,
// when they started, what Slurm runs on them, their other signals, the same cause on other nodes,
// and the silences on them. Computed from the snapshot and the items, never stored. A viewer reads
// no free text: another item by its public title, a silence without its comment.
import { formatWhen } from '../../app/time';
import { jobsOnHosts } from '../../data/jobsOnHosts';
import type { Board, Host, Silence, Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { hostsOf, silencesOn } from '../../data/silences';
import { formatDuration } from './age';
import type { Item } from './types';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** One line of "What they have in common". */
export interface Fact {
  kind: 'where' | 'when' | 'slurm' | 'also' | 'elsewhere' | 'silence';
  text: string;
  /** The silence a `silence` fact is about. */
  silence?: Silence;
}

/** "1 user", "4 users". */
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "Partition cpu", "Partitions cpu, preempt". */
const named = (word: string, names: string[]) =>
  `${word}${names.length === 1 ? '' : 's'} ${names.join(', ')}`;

/**
 * Their racks, against every inventory host of those racks whatever its type, as the rack rule
 * counts them: "Rack r10: 4 of 32 nodes". Then the function and hardware groups every node is in,
 * the two spec §6 names ("fn_compute, hw_supermicro_as2125").
 */
function whereOf(nodes: readonly Host[], snapshot: Snapshot): Fact[] {
  const facts: Fact[] = [];
  // In the order the nodes meet them; a host with no rack is in none.
  const racks = new Set(nodes.map((h) => h.rack).filter((rack) => rack !== ''));
  if (racks.size > 0) {
    const inRacks = (h: Host) => racks.has(h.rack);
    const of = snapshot.hosts.filter(inRacks).length;
    const text = `${named('Rack', [...racks])}: ${nodes.filter(inRacks).length} of ${of} nodes`;
    facts.push({ kind: 'where', text });
  }
  const first = nodes.at(0);
  if (first === undefined) return facts;
  const groups = (['group', 'hw'] as const)
    .filter((key) => first[key] !== '' && nodes.every((h) => h[key] === first[key]))
    .map((key) => first[key]);
  if (groups.length > 0) facts.push({ kind: 'where', text: named('Group', groups) });
  return facts;
}

/** How far apart the nodes' signals started: rounded up within the hour, so "within" holds. */
function whenOf(item: Item): Fact[] {
  // One node has nothing to compare; with no time of their own, the times are the snapshot's.
  if (item.hosts.length < 2 || item.startIsFallback) return [];
  const times = [...item.signals.values()].map((s) => s.at);
  const spread = Math.max(...times) - Math.min(...times);
  const text =
    spread === 0
      ? 'Started at the same time'
      : spread < HOUR
        ? `Started within ${formatDuration(Math.ceil(spread / MINUTE) * MINUTE)} of each other`
        : `Started over ${formatDuration(spread)}`;
  return [{ kind: 'when', text }];
}

/** The partitions every node is in, and the running jobs on the nodes. None for no Slurm node. */
function slurmOf(nodes: readonly Host[], hosts: readonly string[], snapshot: Snapshot): Fact[] {
  const first = nodes.find((h) => h.slurm !== null);
  if (first === undefined) return [];
  const facts: Fact[] = [];
  const partitions = first.partitions.filter((p) => nodes.every((h) => h.partitions.includes(p)));
  if (partitions.length > 0) facts.push({ kind: 'slurm', text: named('Partition', partitions) });
  const { jobs, users } = jobsOnHosts(snapshot.jobs.running, hosts);
  const text =
    jobs.length === 0
      ? 'No running job'
      : `${count(jobs.length, 'running job')}, ${count(users.length, 'user')}`;
  facts.push({ kind: 'slurm', text });
  return facts;
}

/** "Also on these nodes: Slurm down (32), BMC answers (32)": the item's own count, by name. */
function alsoOf(item: Item): Fact[] {
  if (item.also.length === 0) return [];
  const list = item.also.map((a) => `${a.label} (${a.count})`).join(', ');
  return [{ kind: 'also', text: `Also on these nodes: ${list}` }];
}

/**
 * Who holds these nodes, most nodes first, then by name, the reader as "you": "mlefevre is on
 * it", "alice and you are on it", "alice, bob and 2 more are on it", "nobody on it".
 */
function whoIsOn(hosts: readonly string[], board: Board): string {
  const held = new Map<string, number>();
  for (const name of hosts) {
    const by = board.claimByHost.get(name)?.by;
    if (by !== undefined) held.set(by, (held.get(by) ?? 0) + 1);
  }
  const names = [...held]
    .sort(([a, n], [b, m]) => m - n || (a < b ? -1 : a > b ? 1 : 0))
    .map(([user]) => (user === board.me.user ? 'you' : user));
  if (names.length === 0) return 'nobody on it';
  if (names.length === 1) return names[0] === 'you' ? 'you are on it' : `${names[0]} is on it`;
  const list =
    names.length === 2
      ? names.join(' and ')
      : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
  return `${list} are on it`;
}

/**
 * The other items of the same cause, in the items' order: "Kernel errors (dmesg) also on c017,
 * for 3 h, mlefevre is on it". A viewer reads the other item's public title.
 */
function elsewhereOf(
  item: Item,
  items: readonly Item[],
  now: number,
  board: Board,
  canRead: boolean
): Fact[] {
  const mine = new Set(item.hosts);
  const others = items.filter(
    // A node is in one item at most: the item that holds one of this one's nodes is this one.
    (other) => other.cause === item.cause && !other.hosts.some((h) => mine.has(h))
  );
  return others.map((other): Fact => {
    const title = canRead ? other.title : other.publicTitle;
    // No time of its own yet: no age to say, as on its row.
    const age = other.startIsFallback ? '' : `, for ${formatDuration(now - other.start)}`;
    const who = whoIsOn(other.hosts, board);
    return { kind: 'elsewhere', text: `${title} also on ${fold(other.hosts)}${age}, ${who}` };
  });
}

/**
 * The active silences on the item's nodes, by their host matchers (`data/silences.ts`): "Silenced
 * until 15:00 by akim: chrony rework on svc4", "on c301" when it holds some of the nodes only. Its
 * end is the silence's own, so one "until the maintenance ends" reads its 7-day end. The comment
 * is free text: a viewer reads who and until when.
 */
function silencesOf(
  item: Item,
  snapshot: Snapshot,
  canRead: boolean,
  timeZone: string | undefined
): Fact[] {
  return silencesOn(snapshot.silences, item.hosts).map((silence): Fact => {
    const on = hostsOf(silence, item.hosts);
    const where = on.length < item.hosts.length ? ` on ${fold(on)}` : '';
    const until = formatWhen(silence.endsAt, snapshot.now, timeZone);
    const head = `Silenced${where} until ${until} by ${silence.createdBy}`;
    const comment = canRead ? silence.comment.trim() : '';
    return { kind: 'silence', text: comment === '' ? head : `${head}: ${comment}`, silence };
  });
}

/**
 * What the nodes of `item` have in common, in spec §6's order: where, when, Slurm, their other
 * signals, the same cause elsewhere, the silences on them. A kind gives no fact, or several.
 * `items` are every item of the snapshot; `canRead` is false for a viewer, who reads no free text;
 * `timeZone` is the Times zone the silences' ends are read in.
 */
export function factsOf(
  item: Item,
  snapshot: Snapshot,
  items: readonly Item[],
  board: Board,
  canRead: boolean,
  timeZone: string | undefined
): Fact[] {
  const held = new Set(item.hosts);
  // In inventory order.
  const nodes = snapshot.hosts.filter((h) => held.has(h.name));
  return [
    ...whereOf(nodes, snapshot),
    ...whenOf(item),
    ...slurmOf(nodes, item.hosts, snapshot),
    ...alsoOf(item),
    ...elsewhereOf(item, items, snapshot.now, board, canRead),
    ...silencesOf(item, snapshot, canRead, timeZone),
  ];
}
