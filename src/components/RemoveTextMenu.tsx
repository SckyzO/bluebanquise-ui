import { Menu } from '@sckyzo/cosmos-react';
import { Ellipsis, Trash2 } from 'lucide-react';
import { useRef } from 'react';
import { formatWhen, useTimeZone } from '../app/time';
import type { Snapshot } from '../data/model';
import { useSnapshot } from '../data/source';
import type { RemovableEntry } from './useRemoveText';

const selectNow = (s: Snapshot) => s.now;

/** The "…" at the end of an entry's line, and its menu. */
export function RemoveTextMenu({
  entry,
  onRemove,
}: {
  entry: RemovableEntry;
  onRemove: (opener: HTMLElement | null) => void;
}) {
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const trigger = useRef<HTMLButtonElement>(null);
  const what = entry.kind === 'note' ? 'note' : 'logbook entry';
  return (
    <Menu align="end">
      <Menu.Trigger
        ref={trigger}
        aria-label={`More on the ${what} by ${entry.by}, ${formatWhen(entry.at, now, timeZone)}`}
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-(--color-text-secondary) hover:bg-gray-100 aria-expanded:bg-gray-100 dark:hover:bg-white/10 dark:aria-expanded:bg-white/10"
      >
        <Ellipsis aria-hidden className="size-4" />
      </Menu.Trigger>
      <Menu.Content width="w-44">
        <Menu.Item intent="danger" icon={Trash2} onSelect={() => onRemove(trigger.current)}>
          Remove text…
        </Menu.Item>
      </Menu.Content>
    </Menu>
  );
}
