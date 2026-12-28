import { useState, type ReactNode, type RefObject } from 'react';
import { focusableHeading, pageHeading } from '../app/focus';
import { useRole } from '../app/role';
import { RemoveTextDialog } from './RemoveTextDialog';
import { RemoveTextMenu } from './RemoveTextMenu';

/** A note or a logbook entry that still has its text. */
export interface RemovableEntry {
  id: string;
  kind: 'note' | 'logbook';
  text: string;
  /** Its whole set: the text goes from every node of it. */
  hosts: string[];
  by: string;
  at: number;
}

/**
 * "Remove text…" on the entries of a list, for an admin: the "…" of each, and the one dialog, which
 * keeps the entry it was opened on whatever the list shows since. `fallback` takes the focus when
 * the "…" has gone with the text; by default, the page's heading.
 */
export function useRemoveText(fallback?: RefObject<HTMLElement | null>): {
  /** The "…" of an entry that still has its text; null for whoever cannot remove it. */
  menuOf(entry: RemovableEntry): ReactNode;
  /** The dialog, while one is open: once, beside the list. */
  dialog: ReactNode;
} {
  const { canRemoveText } = useRole();
  const [opened, setOpened] = useState<{
    entry: RemovableEntry;
    returnFocus: RefObject<HTMLElement | null>;
    onRemoved: () => void;
  } | null>(null);
  if (opened !== null && !canRemoveText) setOpened(null);

  const open = (entry: RemovableEntry, opener: HTMLElement | null) => {
    // The "…" of a text that is gone may stay until the next read: it would take the focus with it.
    let removed = false;
    setOpened({
      entry,
      returnFocus: {
        get current() {
          if (!removed && opener?.isConnected === true) return opener;
          return focusableHeading(fallback?.current ?? pageHeading());
        },
        set current(_) {},
      },
      onRemoved: () => {
        removed = true;
        setOpened((now) => (now?.entry === entry ? null : now));
      },
    });
  };

  return {
    menuOf: (entry) =>
      canRemoveText ? (
        <RemoveTextMenu entry={entry} onRemove={(opener) => open(entry, opener)} />
      ) : null,
    dialog: opened !== null && canRemoveText && (
      <RemoveTextDialog
        entry={opened.entry}
        returnFocus={opened.returnFocus}
        onRemoved={opened.onRemoved}
        onClose={() => setOpened(null)}
      />
    ),
  };
}
