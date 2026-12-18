import { Button, StatefulSaveButton, UnsavedIndicator, type SaveState } from '@sckyzo/cosmos-react';
import { useLayoutEffect, useRef } from 'react';

const REASON_ID = 'save-reason';

/**
 * Save and Discard, for the page header: the reason Save does not save, or else the unsaved
 * indicator, then Discard while there is something to drop, then Save.
 */
export function SaveControls({
  dirty,
  state,
  reason,
  onSave,
  onDiscard,
}: {
  dirty: boolean;
  state: SaveState;
  reason: string | null;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const save = useRef<HTMLButtonElement>(null);
  // StatefulSaveButton takes no aria-describedby: it goes on the button it renders.
  useLayoutEffect(() => {
    const button = save.current;
    if (button === null) return;
    if (reason === null) button.removeAttribute('aria-describedby');
    else button.setAttribute('aria-describedby', REASON_ID);
  }, [reason]);
  return (
    <>
      {reason !== null ? (
        <span id={REASON_ID} className="max-w-xs text-sm text-(--color-text-secondary)">
          {reason}
        </span>
      ) : (
        <UnsavedIndicator visible={dirty} />
      )}
      {dirty && (
        <Button variant="secondary" onClick={onDiscard}>
          Discard
        </Button>
      )}
      <StatefulSaveButton
        ref={save}
        state={state}
        onClick={onSave}
        labels={{ retry: 'Save Changes' }}
      />
    </>
  );
}
