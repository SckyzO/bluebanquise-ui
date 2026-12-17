import { useEffect, useState, type RefObject } from 'react';
import { useRole } from '../../app/role';
import { NoteDialog } from '../NoteDialog';
import { ActionDialog } from './ActionDialog';
import { isActionItem } from './actionText';
import type { MenuItem } from './menuItems';

/** A menu item picked, and where the focus goes back to when its dialog closes. */
export interface NodeActionRequest {
  item: MenuItem;
  returnFocus?: RefObject<HTMLElement | null>;
}

/**
 * The dialog of a menu item, whoever opened it: the action dialog, the note dialog on the item's
 * nodes, or nothing for Edit inventory, which is not there yet. Any change of the role closes it
 * and sends nothing (spec §12): an admin who becomes an operator no longer powers several nodes.
 */
export function NodeActionDialogs({
  request,
  context,
  prefill,
  onClose,
}: {
  request: NodeActionRequest | null;
  /** Where the dialog comes from, after the system: "HostHighTemperature in rack r10". */
  context: string | null;
  /** The reason the action dialog opens with. */
  prefill: string;
  onClose(): void;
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
  if (!isActionItem(item)) return null;
  return (
    <ActionDialog
      key={opened.n}
      item={item}
      context={context}
      prefill={prefill}
      returnFocus={returnFocus}
      onClose={onClose}
    />
  );
}
