import { Button, Modal } from '@sckyzo/cosmos-react';
import { Plus } from 'lucide-react';
import { lazy, Suspense, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { useRole } from '../../app/role';
import type { AddProbePanel as Panel } from './AddProbePanel';

type PanelProps = ComponentProps<typeof Panel>;

/** In the place of the panel when its code does not come. */
function PanelNotLoaded({ onClose, returnFocus }: PanelProps) {
  return (
    <Modal open onClose={onClose} size="md" returnFocus={returnFocus}>
      <Modal.Header
        title="Add a probe"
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

// On demand: the pages that have the button do not carry the panel. A failure left to React would
// take the whole page away, since nothing in the app catches one.
const AddProbePanel = lazy<(props: PanelProps) => ReactNode>(() =>
  import('./AddProbePanel').then(
    (module) => ({ default: module.AddProbePanel }),
    (error: unknown) => {
      // The panel's own code may have failed too, which the dialog cannot tell.
      console.error(error);
      return { default: PanelNotLoaded };
    }
  )
);

/**
 * "Add a probe", with the panel it opens, for an operator: it asks nothing of the source, since BBUI
 * only prepares the lines. A viewer has neither, and a panel already open closes with the role.
 */
export function AddProbeButton({
  variant,
  draft,
}: {
  variant: 'primary' | 'secondary';
  draft?: PanelProps['draft'];
}) {
  const { canRead } = useRole();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  if (!canRead) {
    // For good: it must not open by itself when the reader is an operator again.
    if (open) setOpen(false);
    return null;
  }
  return (
    <>
      <Button ref={button} variant={variant} icon={Plus} onClick={() => setOpen(true)}>
        Add a probe
      </Button>
      {open && (
        <Suspense>
          <AddProbePanel draft={draft} onClose={() => setOpen(false)} returnFocus={button} />
        </Suspense>
      )}
    </>
  );
}
