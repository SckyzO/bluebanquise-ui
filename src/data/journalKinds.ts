// How the Journal tab files an entry: the chip that filters it, the badge that names it. The store
// filters by the same chips, so both sides read them from here.
import { TAKE_OUT_OF_PRODUCTION, actionName } from './actionNames';

export const JOURNAL_CHIPS = ['notes', 'maintenances', 'logbook', 'actions'] as const;

export type JournalChip = (typeof JOURNAL_CHIPS)[number];

// The actions that take nodes out of production or bring them back: Maintenances, not Actions.
const MAINTENANCES = new Set([
  actionName('supervision', 'maintenance start'),
  actionName('supervision', 'maintenance stop'),
  TAKE_OUT_OF_PRODUCTION,
]);

const isMaintenance = (action: string | null) => action !== null && MAINTENANCES.has(action);

// The two ways back to production, by name whatever the kind of entry: a plan's ending writes them
// too. When the nodes had left production is recorded with them.
const RETURNS = new Set([
  actionName('supervision', 'maintenance stop'),
  actionName('slurm', 'resume'),
]);

/** End maintenance or Resume: a return to production. */
export const isReturn = (action: string | null) => action !== null && RETURNS.has(action);

/** A maintenance started, by name whatever the kind, so a planned start counts. */
export const STARTS: readonly string[] = [
  actionName('supervision', 'maintenance start'),
  TAKE_OUT_OF_PRODUCTION,
];

/** Start maintenance or Take out of production: what the news counts as a maintenance started. */
export const isStart = (action: string | null) => action !== null && STARTS.includes(action);

/**
 * The chip an entry goes under; null for a kind this client does not know. Claims and the removals
 * of a text are Actions.
 */
export function chipOf(kind: string, action: string | null): JournalChip | null {
  switch (kind) {
    case 'note':
      return 'notes';
    case 'logbook':
      return 'logbook';
    case 'plan':
      return 'maintenances';
    case 'action':
      return isMaintenance(action) ? 'maintenances' : 'actions';
    case 'claim':
    case 'removal':
      return 'actions';
    default:
      return null;
  }
}

/** The badge of an entry; a kind this client does not know is named by itself, with a capital. */
export function badgeOf(kind: string, action: string | null): string {
  switch (kind) {
    case 'note':
      return 'Note';
    case 'logbook':
      return 'Logbook';
    case 'plan':
      return 'Plan';
    case 'action':
      return isMaintenance(action) ? 'Maintenance' : 'Action';
    case 'claim':
      return 'Assignment';
    case 'removal':
      return 'Removal';
    default:
      return kind.charAt(0).toUpperCase() + kind.slice(1);
  }
}

const CLAIM_LABELS: Record<string, string> = {
  take: 'Assigned',
  'take over': 'Reassigned',
  release: 'Unassigned',
  ended: 'Assignment ended',
};

/** An entry that gives the nodes to its author: "Assigned to jdoe", where others say "by". */
export const isAssignment = (kind: string, action: string | null): boolean =>
  kind === 'claim' && (action === 'take' || action === 'take over');

const PLAN_LABELS: Record<string, string> = {
  created: 'Planned',
  drained: 'Drained',
  failed: 'Failed',
  'not started': 'Not started',
  'start now': 'Started now',
  'end now': 'Ended early',
  ended: 'Ended',
  held: 'Held',
  cancelled: 'Cancelled',
};

// The pack actions a plan runs, which keep their own names.
const PLAN_PACK_ACTIONS = new Set([
  actionName('supervision', 'maintenance start'),
  actionName('supervision', 'maintenance stop'),
  actionName('slurm', 'resume'),
]);

/**
 * What an entry says before its text: a claim event in words, an action or a removal by its name;
 * null for a note, a logbook entry or a kind this client does not know, which are their text alone.
 */
export function eventLabel(kind: string, action: string | null): string | null {
  switch (kind) {
    case 'claim':
      return (action !== null && CLAIM_LABELS[action]) || null;
    case 'action':
    case 'removal':
      return action;
    case 'plan':
      if (action === null) return null;
      return PLAN_LABELS[action] ?? (PLAN_PACK_ACTIONS.has(action) ? action : null);
    default:
      return null;
  }
}
