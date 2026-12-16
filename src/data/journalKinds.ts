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

/** The chip an entry goes under; null for a kind this client does not know. Claims are Actions. */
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
      return 'Claim';
    default:
      return kind.charAt(0).toUpperCase() + kind.slice(1);
  }
}
