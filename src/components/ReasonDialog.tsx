import { Button, Modal, Textarea, type ButtonProps } from '@sckyzo/cosmos-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { restoreFocus } from '../app/focus';
import { validateReason } from '../data/validate';

type Props = {
  title: string;
  /** What the action does, under the title. */
  text: string;
  /** The longest reason the pack takes, in characters. */
  max: number;
  /** What the field is called: a reason, or a note. Default `Reason`. */
  label?: string;
  confirmLabel: string;
  intent?: ButtonProps['intent'];
  /** A Slurm reason cannot start with "-": scontrol would read it as an option. */
  noLeadingDash?: boolean;
  /** Called with the text as the packs take it: without the spaces around it. */
  onConfirm: (reason: string) => void;
  onClose: () => void;
};

/**
 * Asks the reason of an action. Confirm stays disabled until the reason is valid; nothing is cut
 * silently: a reason that is too long is refused with its length, and the counter says how far it is.
 */
export function ReasonDialog({
  title,
  text,
  max,
  label = 'Reason',
  confirmLabel,
  intent,
  noLeadingDash,
  onConfirm,
  onClose,
}: Props) {
  const [value, setValue] = useState('');
  // Cosmos 0.12's Modal moves the focus to its first control, over `autoFocus` (see SavedFilters):
  // this effect runs after that and puts it on the field. The opener is read first, by a layout
  // effect, and gets the focus back on close: the Modal's own trap would give it to a field that
  // is gone. From the palette the opener is gone too, and the page heading takes it.
  const field = useRef<HTMLTextAreaElement>(null);
  const opener = useRef<Element | null>(null);
  useLayoutEffect(() => {
    opener.current = document.activeElement;
  }, []);
  useEffect(() => {
    field.current?.focus();
    return () => restoreFocus(opener.current);
  }, []);
  const error = validateReason(value, max, { noLeadingDash });
  // An empty field is not an error yet: Confirm is disabled, and the label says what is expected.
  const shown = value.trim() === '' ? undefined : (error ?? undefined);
  return (
    <Modal open onClose={onClose} size="md">
      <Modal.Header title={title} description={text} onClose={onClose} />
      <Modal.Body>
        <Textarea
          label={label}
          labelTrailing={
            <span className="font-mono text-xs text-(--color-text-secondary)">
              {[...value.trim()].length}/{max}
            </span>
          }
          rows={3}
          value={value}
          error={shown}
          ref={field}
          onChange={(e) => setValue(e.target.value)}
        />
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button intent={intent} disabled={error !== null} onClick={() => onConfirm(value.trim())}>
          {confirmLabel}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
