import type { RefObject } from 'react';
import type { MenuItem } from '../../components/actions/menuItems';
import { NodeMenus } from '../../components/actions/NodeMenus';
import type { Host } from '../../data/model';
import { fold } from '../../data/nodeset';

// The bar breaks its line on the whole width of what it holds, not on what is left once the set is
// cut. So on a bar with the room for one line, all this takes at most what the count, Clear and the
// search leave, and the set gives way. The search is wider from 1360 px, as Cosmos draws it.
const ON_ONE_LINE =
  '@min-[928px]:max-w-[calc(100cqw-22.5rem)] @min-[928px]:flex-nowrap @min-[1360px]:max-w-[calc(100cqw-29rem)]';

/**
 * What the table's bar says after "4 selected" and Clear: which hosts, how many of them the list
 * does not show, and what to do with them all. The set is cut where its room ends, whole in its
 * title.
 */
export function HostSelection({
  hosts,
  hidden,
  onOpen,
}: {
  /** Every selected host, those the list does not show included. */
  hosts: readonly Host[];
  hidden: number;
  onOpen(item: MenuItem, returnFocus: RefObject<HTMLElement | null>): void;
}) {
  const set = fold(hosts.map((h) => h.name));
  return (
    <div
      className={`flex max-w-full min-w-0 flex-wrap items-center gap-2 *:not-first:shrink-0 ${ON_ONE_LINE}`}
    >
      <span
        title={set}
        className="min-w-0 truncate font-mono text-sm text-(--color-text-secondary)"
      >
        {set}
      </span>
      {hidden > 0 && (
        <span className="text-xs whitespace-nowrap text-amber-700 dark:text-amber-400">
          {hidden} not in this list
        </span>
      )}
      <NodeMenus hosts={hosts} onOpen={onOpen} probeVariant="secondary" />
    </div>
  );
}
