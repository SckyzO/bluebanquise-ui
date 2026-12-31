// What the Now tab lists: the items computed from the packs (issues.ts), their stages and the
// returns to production.
//
// Viewers get no free text. `Item.title`, `Item.cause`, `Item.maintenance.reason`, and
// `Signal.cause` and `Signal.label`, in `Item.signals` too, carry Slurm and maintenance reasons: for
// a viewer they are never shown, searched, sorted on, or put in a tooltip, aria text, toast, DOM id
// or URL. A row is keyed by its node set. A viewer reads `publicTitle` and `publicLabel`. URLs
// carry node names.
import type { Chip, Signal } from '../../data/signals';

/**
 * One row of Now: the nodes that share a cause, grouped by the storm rule. The racks that fall whole
 * are in items of their own, apart from the other nodes.
 */
export interface Item {
  /** The cause key its nodes share, as `Signal.cause`: the same cause elsewhere is another item. */
  cause: string;
  kind: 'issue' | 'maintenance';
  title: string;
  /** The title with no free text, for a viewer: "In maintenance", "Slurm: drained". */
  publicTitle: string;
  chip: Chip;
  rank: number;
  /** Inventory order. */
  hosts: string[];
  /** The whole racks that name it, every host of it in one of them; empty when none does. */
  racks: string[];
  /**
   * Of an issue: the earliest `at` of the signals that name it, or before, when each node with a
   * time had an older signal: from when the last of them did. With no `at` of its own, as a failed
   * check on a live site, from when its last node failed. Of a maintenance: its own.
   */
  start: number;
  /**
   * No node gave a time yet, from the packs or a first-seen report: `start` is the snapshot's
   * time, not an age to show.
   */
  startIsFallback: boolean;
  /** The signal that put each node in the item, by host, in inventory order. */
  signals: ReadonlyMap<string, Signal>;
  /** The nodes' other signals, by name: "Also on these nodes: BMC answers (32), Slurm down (32)". */
  also: { label: string; count: number }[];
  /** Every node's signal is silenced: until the first of their silences ends. */
  silencedUntil: number | null;
  maintenance: { by: string; reason: string; since: number } | null;
}

export type Stage = 'detected' | 'taken' | 'maintenance' | 'back';

/** A row of Back today: nodes one End maintenance or Resume entry brought back to production. */
export interface BackRow {
  hosts: string[];
  title: string | null;
  by: string;
  at: number;
  outSince: number | null;
}
