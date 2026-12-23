import { HelpOverlay } from '@sckyzo/cosmos-react';
import { useEffect } from 'react';
import { focusIfLost } from './focus';
import { useDirector } from './directorContext';
import { usePageAccess } from './pages';
import { useRole } from './role';
import { PRESENTER_GROUP, SHORTCUT_GROUPS } from './shortcuts';

/** Every keyboard shortcut of the app, with its keys, in Cosmos's help overlay. */
export function ShortcutsHelp({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { canSilence } = useRole();
  const access = usePageAccess();
  // The presenter keys exist only where the simulator's Director does.
  const groups = useDirector() === null ? SHORTCUT_GROUPS : [...SHORTCUT_GROUPS, PRESENTER_GROUP];
  // Cosmos gives the focus back to what opened the help. When nothing had it (the help opened
  // from a palette that had nothing to give back to), the page heading takes it.
  useEffect(() => (open ? focusIfLost : undefined), [open]);
  return (
    <HelpOverlay
      open={open}
      onOpenChange={onOpenChange}
      hotkey={null}
      description="Single-key shortcuts can be turned off in Profile."
    >
      {groups.map(({ title, items }) => (
        <HelpOverlay.Section key={title} title={title}>
          {/* Only the keys that do something here, for this role and this source. */}
          {items
            .filter(
              ({ to, silences }) =>
                (to === undefined || access(to) === 'open') && (canSilence || silences !== true)
            )
            .map(({ keys, label }, i) => (
              <HelpOverlay.Shortcut key={`${label}-${i}`} keys={keys} description={label} />
            ))}
        </HelpOverlay.Section>
      ))}
    </HelpOverlay>
  );
}
