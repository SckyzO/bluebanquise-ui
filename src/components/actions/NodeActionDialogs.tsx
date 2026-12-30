import { useEffect, useState, type ReactNode, type RefObject } from 'react';
import { useRole } from '../../app/role';
import { NoteDialog } from '../NoteDialog';
import { ActionDialog } from './ActionDialog';
import { isActionItem } from './actionText';
import type { MenuItem } from './menuItems';
import { SilenceDialog } from './SilenceDialog';
import type { SentAction } from './useBatches';

/** A menu item picked, and where the focus goes back to when its dialog closes. */
export interface NodeActionRequest {
  item: MenuItem;
  returnFocus?: RefObject<HTMLElement | null>;
}

/**
 * The dialog of a menu item, whoever opened it: the action dialog, the silence dialog, or the note
 * dialog on the item's nodes. Edit inventory, which is not there yet, opens nothing. `onConfirm`,
 * when given, takes the reason in place of sending: the host page runs Take out of production as
 * its own run. Without it, the dialog sends the take-out's drain, and the Shell's runner chains
 * Start maintenance. Any change of the role closes the dialog and sends nothing (spec §12): an
 * admin who becomes an operator no longer powers several nodes.
 *
 * Hold the request in state: a new request object, even for the same item, opens a new dialog and
 * drops what was typed.
 */
export function NodeActionDialogs({
  request,
  alertname = null,
  context,
  prefill,
  hours,
  onClose,
  onConfirm,
  onSent,
  resultNote,
}: {
  request: NodeActionRequest | null;
  /**
   * The alert of the item the dialog comes from, the silence dialog's first scope; none on the host
   * page or in the palette, which come from no alert.
   */
  alertname?: string | null;
  /** Where the dialog comes from, after the system: "HostHighTemperature in rack r10". */
  context: string | null;
  /** The reason the action dialog opens with, and the silence's comment. */
  prefill: string;
  /** How long the silence dialog opens on: see `SilenceDialog`. */
  hours?: number;
  onClose(): void;
  /** Takes the reason, trimmed, in place of sending. */
  onConfirm?(reason: string): void;
  /** Hears of each action the action dialog sent: Confirm's, and each Retry's. */
  onSent?(sent: SentAction): void;
  /** A line the result shows under the journal's: "c[301-304] are now yours." */
  resultNote?: ReactNode;
}) {
  const { role } = useRole();
  // The role each request opened with, and a new dialog for each request: a dialog of the last one
  // keeps none of what was typed.
  const [opened, setOpened] = useState({ request, role, n: 0 });
  if (opened.request !== request) setOpened({ request, role, n: opened.n + 1 });
  const changed = request !== null && opened.request === request && opened.role !== role;
  useEffect(() => {
    if (changed) onClose();
  }, [changed, onClose]);

  if (request === null || changed) return null;
  const { item, returnFocus } = request;
  if (item.key === 'note') {
    return (
      <NoteDialog key={opened.n} hosts={item.hosts} returnFocus={returnFocus} onClose={onClose} />
    );
  }
  // A silence is not the team's problem taken: it hears of no send, and claims nothing.
  if (item.key === 'silence') {
    return (
      <SilenceDialog
        key={opened.n}
        item={{ ...item, key: item.key }}
        alertname={alertname}
        context={context}
        prefill={prefill}
        hours={hours}
        returnFocus={returnFocus}
        onClose={onClose}
      />
    );
  }
  if (!isActionItem(item)) return null;
  return (
    <ActionDialog
      key={opened.n}
      item={item}
      context={context}
      prefill={prefill}
      returnFocus={returnFocus}
      onClose={onClose}
      onConfirm={onConfirm}
      onSent={onSent}
      resultNote={resultNote}
    />
  );
}
