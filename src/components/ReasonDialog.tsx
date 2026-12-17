import { Button, Modal, Textarea, type ButtonProps } from '@sckyzo/cosmos-react';
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { focusIfLost } from '../app/focus';
import { validateReason } from '../data/validate';

type Props = {
  title: string;
  /** What the action does, under the title. */
  text: string;
  /** The longest reason the pack takes, in characters. */
  max: number;
  /** What the field is called: a reason, or a note. Default `Reason`. */
  label?: string;
  /** What a refusal calls the text: "A note is required.". Default `reason`. */
  noun?: string;
  confirmLabel: string;
  /** The button that closes it and sends nothing. Default `Cancel`. */
  cancelLabel?: string;
  intent?: ButtonProps['intent'];
  /** A Slurm reason cannot start with "-": scontrol would read it as an option. */
  noLeadingDash?: boolean;
  /** What the field holds when it opens, such as a reason taken from a record. */
  initialValue?: string;
  /** Under the field: where the initial value comes from. */
  hint?: ReactNode;
  /** Where the focus goes back to when it closes; by default, what had it when it opened. */
  returnFocus?: RefObject<HTMLElement | null>;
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
  noun,
  confirmLabel,
  cancelLabel = 'Cancel',
  intent,
  noLeadingDash,
  initialValue = '',
  hint,
  returnFocus,
  onConfirm,
  onClose,
}: Props) {
  const [value, setValue] = useState(initialValue);
  const hintId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  // Cosmos's Modal gives the focus back to what opened it as it closes. When the opener went away
  // with the action, or the action disabled it, the page heading takes the focus. A passive
  // cleanup: it runs after the Modal's, once the whole update that closed the dialog is on the page.
  useEffect(() => focusIfLost, []);
  const error = validateReason(value, max, { noLeadingDash, noun });
  // An empty field is not an error yet: Confirm is disabled, and the label says what is expected.
  const shown = value.trim() === '' ? undefined : (error ?? undefined);
  return (
    <Modal open onClose={onClose} size="md" initialFocus={field} returnFocus={returnFocus}>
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
          aria-describedby={hint === undefined ? undefined : hintId}
          ref={field}
          onChange={(e) => setValue(e.target.value)}
        />
        {hint !== undefined && (
          <p id={hintId} className="mt-1 text-xs text-(--color-text-secondary)">
            {hint}
          </p>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onClose}>
          {cancelLabel}
        </Button>
        <Button intent={intent} disabled={error !== null} onClick={() => onConfirm(value.trim())}>
          {confirmLabel}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
