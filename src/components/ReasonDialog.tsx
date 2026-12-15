import { Button, Modal, Textarea, type ButtonProps } from '@sckyzo/cosmos-react';
import { useEffect, useRef, useState } from 'react';
import { focusPageHeading, restoreFocus } from '../app/focus';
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
  // Cosmos's Modal moves the focus to its first control, over `autoFocus` (see SavedFilters):
  // this effect runs after that and puts it on the field. The opener is read first, in the
  // render, before the Modal's own layout effect moves the focus in, and gets the focus back on
  // close: the Modal's own trap would give it to a field that is gone. From the palette the
  // opener is gone too, and the page heading takes it.
  const field = useRef<HTMLTextAreaElement>(null);
  const [opener] = useState(() => document.activeElement);
  useEffect(() => {
    field.current?.focus();
    return () => {
      restoreFocus(opener);
      // The action may disable the opener (an acknowledged host's Acknowledge) a moment after the
      // dialog is gone, and the browser then drops the focus on `<body>`: if that happens at once,
      // the page heading takes it.
      const kept = document.activeElement;
      if (kept === null || kept === document.body) return;
      const lost = (e: Event) => {
        window.clearTimeout(stop);
        kept.removeEventListener('focusout', lost);
        if ((e as FocusEvent).relatedTarget === null) focusPageHeading();
      };
      const stop = window.setTimeout(() => kept.removeEventListener('focusout', lost), 1000);
      kept.addEventListener('focusout', lost);
    };
  }, [opener]);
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
