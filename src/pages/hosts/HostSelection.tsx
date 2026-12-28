import type { RefObject } from 'react';
import type { MenuItem } from '../../components/actions/menuItems';
import { NodeMenus } from '../../components/actions/NodeMenus';
import type { Host } from '../../data/model';
import { fold } from '../../data/nodeset';

// The bar breaks its line on the whole width of what it holds, not on what is left once the set is
// cut. So on a bar with the room for one line, all this takes at most what the rest leaves, and the
// set gives way. The rest, as Cosmos 0.22.0 draws it, is 22.25rem: 2rem of padding, three gaps of
// 0.75rem, 7rem for "488 selected" and Clear, and the search, of 11rem. From 1360 px the search has
// 17.5rem, which makes 28.75rem.
const ON_ONE_LINE =
  '@min-[928px]:max-w-[calc(100cqw-22.25rem)] @min-[928px]:flex-nowrap @min-[1360px]:max-w-[calc(100cqw-28.75rem)]';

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
    // The margin takes back the padding that Cosmos puts before its bulk actions.
    <div
      className={`-ms-1 flex max-w-full min-w-0 flex-wrap items-center gap-2 *:not-first:shrink-0 ${ON_ONE_LINE}`}
    >
      {/* On one line the texts stand off the buttons, but on a bar where the hidden count already
          leaves the set little room. */}
      <div
        className={`flex min-w-0 items-center gap-3 @min-[1088px]:me-4 ${hidden > 0 ? '' : '@min-[928px]:me-2'}`}
      >
        {/* In a light theme the secondary text is too pale on the bar's blue: the gray of Clear. */}
        <span
          title={set}
          className="min-w-0 truncate font-mono text-sm text-gray-600 dark:text-(--color-text-secondary)"
        >
          {set}
        </span>
        {hidden > 0 && (
          <span className="text-xs whitespace-nowrap text-amber-700 dark:text-amber-400">
            {hidden} not in this list
          </span>
        )}
      </div>
      <NodeMenus hosts={hosts} onOpen={onOpen} probeVariant="secondary" />
    </div>
  );
}
