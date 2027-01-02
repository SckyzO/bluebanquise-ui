import { Menu } from '@sckyzo/cosmos-react';
import { useCallback, useRef } from 'react';
import { IconTip } from './IconTip';
import { ACTION_ICONS } from './actionIcons';
import { formatWhen, useTimeZone } from '../app/time';
import { selectNow, useSnapshot } from '../data/source';
import type { RemovableEntry } from './useRemoveText';

/** The "…" at the end of an entry's line, and its menu. */
export function RemoveTextMenu({
  entry,
  onRemove,
  onFocusLost,
}: {
  entry: RemovableEntry;
  onRemove: (opener: HTMLElement | null) => void;
  /** The "…" leaves the page with the focus, on it or in its open menu. Keep it stable. */
  onFocusLost: () => void;
}) {
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const trigger = useRef<HTMLButtonElement>(null);
  const setTrigger = useCallback(
    (el: HTMLButtonElement | null) => {
      trigger.current = el;
      return () => {
        trigger.current = null;
        if (el === null) return;
        if (document.activeElement === el || el.ariaExpanded === 'true') onFocusLost();
      };
    },
    [onFocusLost]
  );
  const what = entry.kind === 'note' ? 'note' : 'logbook entry';
  return (
    <Menu align="end">
      <IconTip content="More">
        <Menu.Trigger
          ref={setTrigger}
          aria-label={`More on the ${what} by ${entry.by}, ${formatWhen(entry.at, now, timeZone)}`}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-(--color-text-secondary) hover:bg-gray-100 aria-expanded:bg-gray-100 dark:hover:bg-white/10 dark:aria-expanded:bg-white/10"
        >
          <ACTION_ICONS.actions aria-hidden className="size-4" />
        </Menu.Trigger>
      </IconTip>
      <Menu.Content width="w-44">
        <Menu.Item
          intent="danger"
          icon={ACTION_ICONS.remove}
          onSelect={() => onRemove(trigger.current)}
        >
          Remove text…
        </Menu.Item>
      </Menu.Content>
    </Menu>
  );
}
