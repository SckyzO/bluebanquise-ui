import { Kbd, Modal } from '@sckyzo/cosmos-react';
import { useRole } from './role';
import { SHORTCUT_GROUPS } from './shortcuts';

/** Every keyboard shortcut of the app, with its keys. */
export function ShortcutsHelp({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { canAct } = useRole();
  const close = () => onOpenChange(false);
  return (
    <Modal open={open} onClose={close} size="md">
      <Modal.Header
        title="Keyboard shortcuts"
        description="Single-key shortcuts can be turned off in Settings."
        onClose={close}
      />
      <Modal.Body>
        <div className="flex flex-col gap-5">
          {SHORTCUT_GROUPS.map(({ title, items: all }) => {
            // A viewer sees only the keys that do something for them.
            const items = all.filter((item) => canAct || item.operator !== true);
            return (
              <section key={title} aria-label={title} className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold">{title}</h3>
                <dl className="flex flex-col gap-2">
                  {items.map(({ keys, label }) => (
                    <div key={label} className="flex items-center justify-between gap-4">
                      <dt className="text-sm">{label}</dt>
                      <dd className="flex items-center gap-1">
                        {keys.map((key, i) => (
                          <Kbd key={`${key}-${i}`}>{key}</Kbd>
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            );
          })}
        </div>
      </Modal.Body>
    </Modal>
  );
}
