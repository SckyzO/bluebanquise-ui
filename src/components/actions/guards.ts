// The guards of an action on many nodes, fixed by the maintainer and not settings: the typed count,
// the admin rule and the power batches. Pure: the dialog, the menus and the sender all read them.
import type { Need, StoreRole } from '../../data/source';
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
/** A power change on more nodes than this goes in batches of this many. */
export const BATCH_SIZE = 8;
/** The time between two batches. */
export const BATCH_GAP_MS = 10_000;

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

/**
 * The calls an action goes in: a power change on more than 8 hosts in batches of 8, in inventory
 * order (`order`, a host's place in it), so that a rack's nodes go together; anything else in one
 * call, as given. A host `order` does not know goes last.
 */
export function batchesOf(
  key: NodeActionKey,
  hosts: string[],
  order: ReadonlyMap<string, number>
): string[][] {
  if (!isPowerChange(key) || hosts.length <= BATCH_SIZE) return [hosts];
  const place = (name: string) => order.get(name) ?? order.size;
  const sorted = [...hosts].sort((a, b) => place(a) - place(b));
  const batches: string[][] = [];
  for (let i = 0; i < sorted.length; i += BATCH_SIZE) batches.push(sorted.slice(i, i + BATCH_SIZE));
  return batches;
}

/** How long `n` batches take to send: the first goes at once, then one every gap. */
function sendTime(n: number): string {
  const seconds = ((n - 1) * BATCH_GAP_MS) / 1000;
  if (seconds < 60) return `about ${seconds} seconds`;
  const minutes = Math.round(seconds / 60);
  return minutes === 1 ? 'about 1 minute' : `about ${minutes} minutes`;
}

/** What the dialog says of a batched power change, sent by this tab with no way to stop it. */
export function batchText(n: number): string {
  return `In ${n} batches of ${BATCH_SIZE}, ${BATCH_GAP_MS / 1000} s apart: ${sendTime(n)}. Keep this tab open until the last batch is sent. Batches cannot be stopped once started.`;
}
