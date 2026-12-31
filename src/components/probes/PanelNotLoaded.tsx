import { Button, Modal } from '@sckyzo/cosmos-react';
import type { RefObject } from 'react';

export type PanelProps = { onClose(): void; returnFocus?: RefObject<HTMLElement | null> };

/** In the place of a panel when its code does not come. */
export function PanelNotLoaded({ title, onClose, returnFocus }: PanelProps & { title: string }) {
  return (
    <Modal open onClose={onClose} size="md" returnFocus={returnFocus}>
      <Modal.Header
        title={title}
        description="BBUI could not load this panel. A new version may be in place: reload the page to try again."
        onClose={onClose}
      />
      <Modal.Footer>
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
