// What the nodes of an item have in common, the issue panel's facts (spec §6): where they are,
// when they started, what Slurm runs on them, their other signals, the same cause on other nodes,
// and the silences on them. Computed from the snapshot and the items, never stored. A viewer reads
// no free text: another item's cause by its public label, a silence without its comment.
import { formatWhen } from '../../app/time';
import { formatDuration } from '../../data/age';
import { jobsOnHosts } from '../../data/jobsOnHosts';
import type { Board, Host, Silence, Snapshot } from '../../data/model';
import { waitingForStore } from '../../data/noData';
import { fold } from '../../data/nodeset';
import { hostsOf, silencesOn } from '../../data/silences';
import type { Can } from '../../data/source';
import { HOUR } from '../../data/validate';
import { holderNames } from './rows';
import { whoOf } from './stages';
import type { Item } from './types';

const MINUTE = 60_000;

/** One line of "What they have in common". */
export interface Fact {
  kind: 'where' | 'when' | 'slurm' | 'also' | 'elsewhere' | 'silence';
  text: string;
  /** The silence a `silence` fact is about. Its comment is free text: null for a viewer. */
  silence?: Omit<Silence, 'comment'> & { comment: string | null };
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
  const racks = new Set(nodes.map((h) => h.rack).filter((rack) => rack !== null));
  if (racks.size > 0) {
    const inRacks = (h: Host) => h.rack !== null && racks.has(h.rack);
    const of = snapshot.hosts.filter(inRacks).length;
    const text = `${named('Rack', [...racks])}: ${nodes.filter(inRacks).length} of ${of} nodes`;
    facts.push({ kind: 'where', text });
  }
  const first = nodes.at(0);
  if (first === undefined) return facts;
  const groups = (['group', 'hw'] as const).flatMap((key) => {
    const name = first[key];
    return name !== null && nodes.every((h) => h[key] === name) ? [name] : [];
  });
  if (groups.length > 0) facts.push({ kind: 'where', text: named('Group', groups) });
  return facts;
}

/**
 * How far apart the nodes' signals started, over the nodes with a time of their own: a stand-in
 * is the snapshot's time, not a start. Rounded up within the hour, so "within" holds. None when
 * the item is older than the signals that name it: they do not say how its nodes started.
 */
function whenOf(item: Item): Fact[] {
  const times = [...item.signals.values()].filter((s) => !s.atIsFallback).map((s) => s.at);
  // One time has nothing to compare with.
  if (times.length < 2 || item.start < Math.min(...times)) return [];
  const spread = Math.max(...times) - Math.min(...times);
  const text =
    spread === 0
      ? 'Started at the same time'
      : spread < HOUR
        ? `Started within ${formatDuration(Math.ceil(spread / MINUTE) * MINUTE)} of each other`
        : `Started over ${formatDuration(spread)}`;
  return [{ kind: 'when', text }];
}

/**
 * The partitions every node is in, and the running jobs on the nodes, once Slurm has given its
 * jobs. None for no Slurm node.
 */
function slurmOf(nodes: readonly Host[], hosts: readonly string[], snapshot: Snapshot): Fact[] {
  const first = nodes.find((h) => h.slurm !== null);
  if (first === undefined) return [];
  const facts: Fact[] = [];
  const partitions = first.partitions.filter((p) => nodes.every((h) => h.partitions.includes(p)));
  if (partitions.length > 0) facts.push({ kind: 'slurm', text: named('Partition', partitions) });
  if (snapshot.reads.jobs.asOf === null) return facts;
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
 * Who is on an item, by the rule of its Who column (`whoOf`): "mlefevre is on it", "alice and you
 * are on it", "alice, bob and 2 more are on it". Held by nobody: "started by jdoe" for a
 * maintenance, null while its detail is not read; for an issue "nobody on it", or null without a
 * store, which alone says who is, and before it has answered.
 */
export function whoIsOn(
  item: Item,
  board: Board,
  can: Pick<Can, 'store'>,
  reads: Snapshot['reads']
): string | null {
  const { holders, startedBy, unknown } = whoOf(
    item,
    item.hosts,
    board,
    waitingForStore(can, reads) !== null
  );
  if (holders.length === 0) {
    if (startedBy !== null) return `started by ${startedBy}`;
    return can.store && !unknown && item.kind === 'issue' ? 'nobody on it' : null;
  }
  const one = holders.length === 1 && !holders[0].mine;
  return `${holderNames(holders)} ${one ? 'is' : 'are'} on it`;
}

/**
 * The other items of the same cause, in the items' order: "Kernel errors (dmesg) also on c017,
 * for 3 h, mlefevre is on it".
 */
function elsewhereOf(
  item: Item,
  items: readonly Item[],
  { now, reads }: Snapshot,
  board: Board,
  canRead: boolean,
  can: Pick<Can, 'store'>
): Fact[] {
  const mine = new Set(item.hosts);
  const isDown = (i: Item) => [...i.signals.values()].some((s) => s.hostDown);
  const down = isDown(item);
  const others = items.filter(
    // A node is in one item at most: the item that holds one of this one's nodes is this one. Two
    // alerts can say that a host is down, and one of the same name something else.
    (other) =>
      isDown(other) === down &&
      (down || other.cause === item.cause) &&
      !other.hosts.some((h) => mine.has(h))
  );
  return others.map((other): Fact => {
    // The cause's own label, which its nodes share, never the other item's title: a rack may name
    // that one ("Rack r05 is down"). A viewer reads the public label.
    const [signal] = other.signals.values();
    const label = canRead ? signal.label : signal.publicLabel;
    // No time of its own yet: no age to say, as on its row.
    const age = other.startIsFallback ? '' : `, for ${formatDuration(now - other.start)}`;
    const on = whoIsOn(other, board, can, reads);
    const who = on === null ? '' : `, ${on}`;
    return { kind: 'elsewhere', text: `${label} also on ${fold(other.hosts)}${age}${who}` };
  });
}

/**
 * The active silences on the item's nodes, by their host matchers (`data/silences.ts`): "Silenced
 * until 15:00 by akim: chrony rework on svc4", "on c301" when it holds some of the nodes only. Its
 * end is the silence's own, so one "until the maintenance ends" reads its 7-day end. The comment
 * is free text: a viewer reads who and until when, and the fact's silence has no comment.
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
    if (!canRead) return { kind: 'silence', text: head, silence: { ...silence, comment: null } };
    const comment = silence.comment.trim();
    return { kind: 'silence', text: comment === '' ? head : `${head}: ${comment}`, silence };
  });
}

/**
 * What the nodes of `item` have in common, in spec §6's order: where, when, Slurm, their other
 * signals, the same cause elsewhere, the silences on them. A kind gives no fact, or several.
 * `items` are every item of the snapshot; `canRead` is false for a viewer, who reads no free text;
 * `timeZone` is the Times zone the silences' ends are read in; `can`, whether there is a store.
 */
export function factsOf(
  item: Item,
  snapshot: Snapshot,
  items: readonly Item[],
  board: Board,
  canRead: boolean,
  timeZone: string | undefined,
  can: Pick<Can, 'store'> = { store: true }
): Fact[] {
  const held = new Set(item.hosts);
  // In inventory order.
  const nodes = snapshot.hosts.filter((h) => held.has(h.name));
  return [
    ...whereOf(nodes, snapshot),
    ...whenOf(item),
    ...slurmOf(nodes, item.hosts, snapshot),
    ...alsoOf(item),
    ...elsewhereOf(item, items, snapshot, board, canRead, can),
    ...silencesOf(item, snapshot, canRead, timeZone),
  ];
}
