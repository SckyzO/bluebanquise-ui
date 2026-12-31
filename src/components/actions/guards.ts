// The guards of an action on many nodes: the typed count, the admin rule, the pace of the power
// changes and its warning. Pure: the dialog, the menus and the sender all read them.
import { countText } from '../../data/clusterSize';
import type { Host } from '../../data/model';
import { fold } from '../../data/nodeset';
import type { Need, StoreRole } from '../../data/source';
import { compare } from '../../data/units';
import type { NodeActionKey } from '../actionAsks';

/** A node action, or Probe now: every key a screen sends or shows. */
type AnyKey = NodeActionKey | 'probe';
/** The power changes: they go in batches, and on more than one node they are the admin's. */
export type PowerChangeKey = 'powerOn' | 'powerOff' | 'powerReset';

/**
 * What a source must do to serve `key`: Alertmanager's silences, or the actions on the packs. Null
 * for a note, which BBUI's store takes on every source.
 */
export function needOf(key: AnyKey): Need | null {
  if (key === 'silence' || key === 'expireSilence') return 'silences';
  return key === 'note' ? null : 'actions';
}

/** Above this many nodes, the dialog asks the count typed before it sends. */
export const TYPED_COUNT_ABOVE = 16;

export interface PowerPace {
  /** Nodes a minute, at most. */
  onPerMinute: number;
  resetPerMinute: number;
  /** Nodes in a part, which goes once the one before has ended. */
  offPerPart: number;
}
/**
 * How fast the power changes go. The nodes that start draw power and boot from the network together,
 * so they go in batches, `BATCH_GAP_MS` apart. The nodes that stop do neither: they go in parts, one
 * after the other, only so that what is left can be stopped.
 */
export const POWER_PACE: PowerPace = { onPerMinute: 300, resetPerMinute: 300, offPerPart: 200 };
/** Above this many nodes, the dialog of a power change carries the warning. */
export const LARGE_POWER_CHANGE = 50;
/** The time between two batches. */
export const BATCH_GAP_MS = 10_000;
/** What a late page sends at once, at most: the batches of this time. */
const CATCH_UP_MS = 60_000;
/** Later than this, nothing goes by itself: the page asks. */
export const ASK_AFTER_MS = 300_000;
/** The most characters that the packs take in the `hosts` of a request. */
const REQUEST_CHARS = 1000;

/** Why an operator cannot change the power of several nodes. */
export const ADMIN_ONLY = 'Admin only on more than one node.';
/** Why a viewer cannot act. */
export const OPERATOR_NEEDED = 'Operator role needed.';
/** Why the controls of a node list do nothing while none of its nodes is checked. */
export const NO_NODE_CHECKED = 'Check a node to act on it.';

/**
 * Every action on a pack or on Alertmanager asks the count above 16 nodes. A note is a store write,
 * not an action: it is not guarded.
 */
export function needsTypedCount(key: NodeActionKey, count: number): boolean {
  return key !== 'note' && count > TYPED_COUNT_ABOVE;
}

/** Power on, off and reset. Next boot device draws no power: it is not one. */
export function isPowerChange(key: AnyKey): key is PowerChangeKey {
  return key === 'powerOn' || key === 'powerOff' || key === 'powerReset';
}

/** A power change on two nodes or more is the admin's; Next boot device stays the operator's. */
export function adminOnly(key: AnyKey, count: number): boolean {
  return isPowerChange(key) && count > 1;
}

/**
 * Why `role` cannot act with `key` on `count` checked nodes, the left-out ones included; null when
 * it can. The menus draw it, and the sender reads it again when it sends: the role may have changed.
 */
export function roleRefusal(role: StoreRole, key: AnyKey, count: number): string | null {
  if (role === 'viewer') return OPERATOR_NEEDED;
  if (role !== 'admin' && adminOnly(key, count)) return ADMIN_ONLY;
  return null;
}

/** The rack of each host, '' for none, in the order of the inventory: what `batchesOf` reads. */
export const racksOf = (
  hosts: readonly Pick<Host, 'name' | 'rack'>[]
): ReadonlyMap<string, string> => new Map(hosts.map((h) => [h.name, h.rack ?? '']));

/**
 * `hosts` so that any run of them takes from each rack its share: host `i` of the `n` that a rack has
 * here gets the place `(i + 0.5) / n`, and they go by place, then as in the inventory. The current
 * that servers draw as they start adds up on the PDUs of their rack. The hosts with no rack count
 * together as one, with the ones that `racks` does not know.
 */
function spread(hosts: string[], racks: ReadonlyMap<string, string>): string[] {
  const order = new Map([...racks.keys()].map((name, i) => [name, i]));
  const at = (name: string) => order.get(name) ?? order.size;
  const byRack = new Map<string, string[]>();
  const sorted = [...hosts].sort((a, b) => at(a) - at(b));
  for (const name of sorted) {
    const rack = racks.get(name) ?? '';
    const inRack = byRack.get(rack);
    if (inRack === undefined) byRack.set(rack, [name]);
    else inRack.push(name);
  }
  const place = new Map<string, number>();
  for (const inRack of byRack.values()) {
    inRack.forEach((name, i) => place.set(name, (i + 0.5) / inRack.length));
  }
  return sorted.sort((a, b) => place.get(a)! - place.get(b)!);
}

/**
 * The calls an action goes in: a power on or a reset in batches spread over the racks, a power off
 * in parts that follow the names, and anything else in one call, as given. `racks` is the rack of
 * each host, in the order of the inventory.
 */
export function batchesOf(
  key: NodeActionKey,
  hosts: string[],
  racks: ReadonlyMap<string, string>
): string[][] {
  if (!isPowerChange(key)) return [hosts];
  const off = key === 'powerOff';
  const perMinute = key === 'powerOn' ? POWER_PACE.onPerMinute : POWER_PACE.resetPerMinute;
  const size = off
    ? POWER_PACE.offPerPart
    : Math.max(1, Math.floor((perMinute * BATCH_GAP_MS) / 60_000));
  if (hosts.length <= size) return [hosts];
  const sorted = off ? [...hosts].sort(compare) : spread(hosts, racks);
  const batches: string[][] = [];
  for (let i = 0; i < sorted.length; i += size) batches.push(sorted.slice(i, i + size));
  return batches;
}

/** What the calls of a power change are named: a power off goes in parts. */
export const callName = (key: AnyKey): 'part' | 'batch' => (key === 'powerOff' ? 'part' : 'batch');

/** "338 nodes were not sent", "1 node was not sent". */
export const notSentText = (nodes: number): string =>
  nodes === 1 ? '1 node was not sent' : `${countText(nodes)} nodes were not sent`;

/** "about 20 seconds", "about 1 minute", "about 9 minutes". */
export function aboutTime(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `about ${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  const minutes = Math.round(seconds / 60);
  return `about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

/**
 * What the dialog warns of before a power change on more than `LARGE_POWER_CHANGE` nodes, or in
 * several calls, whose page must stay open: a sentence a line. null for any other.
 */
export function powerWarning(key: NodeActionKey, batches: string[][]): string[] | null {
  if (!isPowerChange(key)) return null;
  const count = batches.flat().length;
  const calls = batches.length;
  if (count <= LARGE_POWER_CHANGE && calls === 1) return null;
  const off = key === 'powerOff';
  const nodes = `${countText(count)} nodes`;
  const load = off
    ? 'The load of the room drops as fast.'
    : 'They draw power and boot from the network together: the racks and the boot servers must take it.';
  if (calls === 1) {
    return [
      `${nodes} in one request, at the pace of the Operation pack.`,
      load,
      'Nothing can stop it once it is sent.',
    ];
  }
  const size = batches[0]!.length;
  const gap = BATCH_GAP_MS / 1000;
  return [
    off
      ? `${nodes} in ${calls} parts of ${size}, each once the one before has ended: the time shows after the first part.`
      : `${nodes} in ${calls} batches of ${size}, one every ${gap} s: ${aboutTime((calls - 1) * BATCH_GAP_MS)}, more if the BMCs are slow.`,
    load,
    `Keep this tab open and in view until the last ${callName(key)} is sent.`,
    'You can stop what is left.',
  ];
}

/**
 * How long a call waits for the end of the job before it: 1.2 s a node, a minute at least, so that a
 * job that hangs does not stop the rest.
 */
export const jobWaitMs = (nodes: number): number => Math.max(60_000, nodes * 1200);

/**
 * How many batches are due `late` ms after the next one was: a hidden tab wakes once a minute, and
 * catches up. 0 past `ASK_AFTER_MS`: a page that slept for hours asks before it sends more.
 */
export function dueNow(late: number): number {
  if (late > ASK_AFTER_MS) return 0;
  return Math.min(Math.floor(late / BATCH_GAP_MS) + 1, CATCH_UP_MS / BATCH_GAP_MS);
}

/** How many of these batches, from the first, one request can name: one at least. */
export function inOneRequest(batches: string[][]): number {
  let n = batches.length;
  while (n > 1 && fold(batches.slice(0, n).flat()).length > REQUEST_CHARS) n--;
  return n;
}
