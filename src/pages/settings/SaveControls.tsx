import { Button, StatefulSaveButton, UnsavedIndicator, type SaveState } from '@sckyzo/cosmos-react';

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
        state={state}
        aria-describedby={reason === null ? undefined : REASON_ID}
        onClick={onSave}
        labels={{ save: 'Save changes', retry: 'Save changes' }}
      />
    </>
  );
}
