import { Button } from '@sckyzo/cosmos-react';
import { Suspense, useRef, useState } from 'react';
import { ACTION_ICONS } from '../actionIcons';
import { useRole } from '../../app/role';
import { DrawerSlot } from '../AppDrawer';
import { AddProbePanel } from './panels';

/**
 * "Add a probe…", with the panel it opens, for an operator: BBUI only prepares the lines, and what it
 * tries leaves nothing. A viewer has neither, and a panel already open closes with the role.
 */
export function AddProbeButton() {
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
      <Button ref={button} variant="primary" icon={ACTION_ICONS.add} onClick={() => setOpen(true)}>
        Add a probe…
      </Button>
      <DrawerSlot of={open || null}>
        {() => (
          <Suspense>
            <AddProbePanel onClose={() => setOpen(false)} returnFocus={button} />
          </Suspense>
        )}
      </DrawerSlot>
    </>
  );
}
