import { Button, Input, Modal, RelativeTime } from '@sckyzo/cosmos-react';
import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from 'react';
import { focusIsLost } from '../app/focus';
import { useRole } from '../app/role';
import { useTimeZone } from '../app/time';
import type { Snapshot } from '../data/model';
import { fold } from '../data/nodeset';
import { useSnapshot, useSource } from '../data/source';
import { STORE_TEXT_MAX, validateReason } from '../data/validate';
import { StoreError } from '../store/errors';
import { alreadyRemovedBy } from '../store/removal';
import { breakable } from './breakable';
import type { RemovableEntry } from './useRemoveText';
import { useFormWrite } from './useStoreWrite';

const selectNow = (s: Snapshot) => s.now;

const BOX = 'rounded-lg border border-(--color-border) bg-(--color-bg-base) px-3 py-2 text-sm';

/**
 * Asks why the text of `entry` goes, and removes it from the store. It says what stays and where
 * the text still is, and closes once the text is gone, whoever removed it; a removal that failed
 * leaves it open with its reason.
 */
export function RemoveTextDialog({
  entry,
  returnFocus,
  onRemoved,
  onClose,
}: {
  entry: RemovableEntry;
  returnFocus: RefObject<HTMLElement | null>;
  /** The entry has no text any more. The dialog is to close. */
  onRemoved: () => void;
  onClose: () => void;
}) {
  const { store } = useSource();
  const { user } = useRole();
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const removeButton = useRef<HTMLButtonElement>(null);
  const { sending, storeWrite } = useFormWrite(removeButton);
  const field = useRef<HTMLInputElement>(null);
  const [reason, setReason] = useState('');
  const effectId = useId();
  // After Cosmos's own return, which finds nothing when the opener leaves in the same update.
  useEffect(
    () => () => {
      if (focusIsLost()) returnFocus.current?.focus();
    },
    [returnFocus]
  );
  const error = validateReason(reason, STORE_TEXT_MAX);
  const isNote = entry.kind === 'note';

  const remove = async (e: FormEvent) => {
    e.preventDefault();
    if (error !== null) return;
    let gone = false;
    const write = async () => {
      try {
        await store.removeText(entry.id, reason.trim(), user);
      } catch (refusal) {
        gone = refusal instanceof StoreError && refusal.kind === 'conflict';
        // The user's own: an earlier try passed, though its answer was lost.
        if (gone && (refusal as StoreError).message === alreadyRemovedBy(user)) return;
        throw refusal;
      }
    };
    if ((await storeWrite('Text removed', write)) || gone) onRemoved();
  };

  return (
    <Modal open onClose={onClose} size="md" initialFocus={field} returnFocus={returnFocus}>
      <Modal.Header
        title={`Remove the text of this ${isNote ? 'note' : 'logbook entry'}`}
        onClose={onClose}
      />
      <form onSubmit={remove} noValidate>
        <Modal.Body className="space-y-4">
          <div className={BOX}>
            {/* It scrolls past 12 lines, so that the buttons stay on a phone; the keyboard scrolls it. */}
            <p
              role="group"
              aria-label="The text"
              tabIndex={0}
              className="max-h-60 overflow-y-auto wrap-anywhere whitespace-pre-line"
            >
              {entry.text}
            </p>
            <p className="mt-1 text-xs wrap-anywhere text-(--color-text-secondary)">
              {entry.by} on <span className="font-mono">{breakable(fold(entry.hosts))}</span>,{' '}
              <RelativeTime value={entry.at} now={now} timeZone={timeZone} />
            </p>
          </div>
          <Input
            ref={field}
            label="Reason"
            required
            labelTrailing={
              <span className="font-mono text-xs text-(--color-text-secondary)">
                {[...reason.trim()].length}/{STORE_TEXT_MAX}
              </span>
            }
            description="Operators read it in the journal: do not write the secret again."
            value={reason}
            autoComplete="off"
            readOnly={sending}
            // An empty field is not an error yet: the button is disabled, and the label says what is
            // expected.
            error={reason.trim() === '' ? undefined : (error ?? undefined)}
            onChange={(e) => setReason(e.target.value)}
          />
          <p id={effectId} className={`${BOX} font-medium`}>
            The {isNote ? 'note' : 'entry'} stays, with its author and its time. You cannot undo
            this. The backups, the copies made before an upgrade, and an action whose reason repeats
            it still hold the text: if it is a password, change it.
          </p>
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            ref={removeButton}
            type="submit"
            intent="danger"
            aria-describedby={effectId}
            disabled={error !== null || sending}
          >
            Remove text
          </Button>
        </Modal.Footer>
      </form>
    </Modal>
  );
}
