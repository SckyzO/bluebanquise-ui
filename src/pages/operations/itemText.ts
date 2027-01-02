// The words of a row of Now, which its cells (itemCells.tsx) and its card on a phone (cardLines.tsx)
// share. A viewer reads no free text (types.ts).
import { formatWhen } from '../../app/time';
import { formatDuration } from '../../data/age';
import { holderNames } from './rows';
import type { LastUpdate, Row } from './stages';
import type { Stage } from './types';

// The Nodes column, and the longest set it says whole, in mono characters: past it, how many nodes
// and in which racks. A phone's card says it on a line of its own, up to the longer one.
export const NODES_COLUMN = { width: '9rem', setMax: 13 };
export const NODES_COLUMN_WIDEST = { width: '13rem', setMax: 16 };

export const STAGE_LABELS: Record<Stage, string> = {
  detected: 'Detected',
  taken: 'Assigned',
  maintenance: 'Maintenance',
  back: 'Back',
};

// A note or a logbook entry has no event name: its kind says what it is.
const KIND_WORDS: Record<string, string> = {
  note: 'note',
  logbook: 'logbook entry',
  plan: 'plan',
};

// What a return to production reads in: done work recedes, its Stage badge aside (and the
// avatars, which keep their color). A drain that repeats its row does too.
export const MUTED = 'text-(--color-text-secondary)';

/**
 * The row's item when the row holds all its nodes; null for a part of one, or a return. Its racks
 * and its other signals are counted on the whole item.
 */
const wholeItem = (row: Row) =>
  row.item !== null && row.hosts.length === row.item.hosts.length ? row.item : null;

/** What else is wrong, and until when it is silenced: each other signal by its name, never its reason. */
export function factsOf(row: Row, now: number, timeZone: string | undefined): string {
  const also = wholeItem(row)?.also ?? [];
  const silencedUntil = row.item?.silencedUntil ?? null;
  return [
    also.length > 0 ? `Also: ${also.map((a) => `${a.label} (${a.count})`).join(', ')}` : null,
    silencedUntil !== null ? `Silenced until ${formatWhen(silencedUntil, now, timeZone)}` : null,
  ]
    .filter((fact) => fact !== null)
    .join(' · ');
}

/** "(32, r05)": the count of a set, then the racks that name the item; empty for one node. */
export function countOf(row: Row): string {
  const racks = wholeItem(row)?.racks ?? [];
  const parts = [
    row.hosts.length > 1 ? String(row.hosts.length) : null,
    racks.length > 0 ? racks.join(', ') : null,
  ].filter((part) => part !== null);
  return parts.length > 0 ? `(${parts.join(', ')})` : '';
}

/**
 * How long the row has been at it: since the issue or the maintenance started, or, for a return, the
 * time its nodes were out. Null when nobody knows: the snapshot's time, which stands for a start
 * neither the packs nor the store have, is no age.
 */
export function ageOf(row: Row, now: number): number | null {
  if (row.item?.startIsFallback) return null;
  if (row.stage === 'back') return row.lastUpdate?.kind === 'out' ? row.lastUpdate.ms : null;
  return now - row.at;
}

/** Who a row names, in words; null when nobody says. */
export function whoText(row: Row): string | null {
  const { holders, total, startedBy, unknown } = row.who;
  if (holders.length > 0) {
    const held = holders.reduce((n, h) => n + h.count, 0);
    const names = holderNames(holders);
    return held < total ? `${names}, on ${held} of ${total} nodes` : names;
  }
  if (startedBy !== null) return `started by ${startedBy}`;
  // Someone did start a maintenance: with no name, Supervision has not said who.
  return unknown || row.stage === 'maintenance' ? null : 'unassigned';
}

/**
 * "25 min ago: "rebooting it"", or, with no text to show, "25 min ago: note by jdoe" and
 * "25 min ago: Assigned to jdoe". The text of a
 * plan's entry is mostly the reason of the plan: what happened comes first, "Failed: "PDU swap"",
 * unless the text says it by itself.
 */
export function entryText(update: Extract<LastUpdate, { kind: 'entry' }>, now: number): string {
  const ago = `${formatDuration(now - update.at)} ago`;
  if (update.text !== null) {
    const isSaid = update.label === null || update.text.startsWith(`${update.label}: `);
    const lead = update.entryKind === 'plan' && !isSaid ? `${update.label}: ` : '';
    return `${ago}: ${lead}"${update.text}"`;
  }
  const what = update.label ?? KIND_WORDS[update.entryKind] ?? update.entryKind;
  return `${ago}: ${what} ${update.isToAuthor ? 'to' : 'by'} ${update.by}`;
}
