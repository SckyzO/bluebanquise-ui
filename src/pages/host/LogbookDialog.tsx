import { Button, Input, Modal } from '@sckyzo/cosmos-react';
import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { focusIfLost } from '../../app/focus';
import { useRole } from '../../app/role';
import { useFormWrite } from '../../components/useStoreWrite';
import { useSource } from '../../data/source';
import {
  LOGBOOK_FIELD_MAX,
  STORE_TEXT_MAX,
  validateLogbookField,
  type LogbookField,
} from '../../data/validate';

// The four fields, in the order the dialog asks them: what was done, required, then the optional ones.
const FIELDS: { field: LogbookField; label: string; max: number }[] = [
  { field: 'text', label: 'What was done', max: STORE_TEXT_MAX },
  { field: 'part', label: 'Part', max: LOGBOOK_FIELD_MAX },
  { field: 'serial', label: 'Serial', max: LOGBOOK_FIELD_MAX },
  { field: 'ticket', label: 'Ticket or RMA', max: LOGBOOK_FIELD_MAX },
];

const EMPTY: Record<LogbookField, string> = { text: '', part: '', serial: '', ticket: '' };

/** A field as the store takes it: without the spaces around it, and null when left blank. */
const optional = (value: string): string | null => (value.trim() === '' ? null : value.trim());

/**
 * Asks a logbook entry for a host and writes it to BBUI's store as the user, through the one gate
 * of `useStoreWrite`. Each field is checked as it is typed, its message under it, naming it; Add
 * entry stays disabled until What was done is written and every field is valid, so a refused field
 * sends nothing. It closes once the store has the entry; until then the button is disabled and the
 * fields are read only, as what is typed then would be lost. A write the store refuses leaves it
 * open, and the toast says why.
 */
export function LogbookDialog({
  host,
  onClose,
  returnFocus,
  initialText,
  onAdded,
}: {
  host: string;
  onClose: () => void;
  /** Where the focus goes back to when it closes; by default, what had it when it opened. */
  returnFocus?: RefObject<HTMLElement | null>;
  /** What was done, filled in when it opens: the text of the Journal's field. */
  initialText?: string;
  /** Runs once the store has the entry, before the dialog closes. */
  onAdded?: () => void;
}) {
  const { store } = useSource();
  const addButton = useRef<HTMLButtonElement>(null);
  const { sending, storeWrite } = useFormWrite(addButton);
  const { user } = useRole();
  const [values, setValues] = useState({ ...EMPTY, text: initialText ?? '' });
  const first = useRef<HTMLInputElement>(null);
  // When the opener went with the write (step 1's buttons, once the entry ticks it) and nothing
  // took the focus, the page heading takes it, as `ReasonDialog` does.
  useEffect(() => focusIfLost, []);

  const errors = Object.fromEntries(
    FIELDS.map(({ field }) => [field, validateLogbookField(field, values[field])])
  ) as Record<LogbookField, string | null>;
  const valid = FIELDS.every(({ field }) => errors[field] === null);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    const entry = {
      text: values.text.trim(),
      part: optional(values.part),
      serial: optional(values.serial),
      ticket: optional(values.ticket),
    };
    const done = `Logbook entry added to ${host}`;
    if (await storeWrite(done, () => store.addLogbookEntry(host, entry, user))) {
      onAdded?.();
      onClose();
    }
  };

  return (
    <Modal open onClose={onClose} size="md" initialFocus={first} returnFocus={returnFocus}>
      <Modal.Header
        title={`Add a logbook entry for ${host}`}
        description="Kept by BBUI with your name and the time."
        onClose={onClose}
      />
      <form onSubmit={add}>
        <Modal.Body className="space-y-4">
          {FIELDS.map(({ field, label, max }) => (
            <Input
              key={field}
              label={label}
              required={field === 'text'}
              labelTrailing={
                <span className="font-mono text-xs text-(--color-text-secondary)">
                  {[...values[field].trim()].length}/{max}
                </span>
              }
              value={values[field]}
              readOnly={sending}
              // An empty field is not an error yet: Add entry is disabled, and the label says
              // what is expected.
              error={values[field].trim() === '' ? undefined : (errors[field] ?? undefined)}
              // Text already in: the first thing left to ask is the part.
              ref={field === (initialText ? 'part' : 'text') ? first : undefined}
              onChange={(e) => {
                const { value } = e.target;
                setValues((v) => ({ ...v, [field]: value }));
              }}
            />
          ))}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button ref={addButton} type="submit" disabled={!valid || sending}>
            Add entry
          </Button>
        </Modal.Footer>
      </form>
    </Modal>
  );
}
