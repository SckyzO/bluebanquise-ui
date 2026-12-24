import { Badge, Sidebar, toast } from '@sckyzo/cosmos-react';
import { CircleHelp, CircleX, Hourglass, List, Wrench, type LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import type { Snapshot } from '../data/model';
import { hasNoPack, packAnswered } from '../data/packs';
import { useSnapshot } from '../data/source';
import type { PackState } from '../data/wire';
import { useRole } from './role';
import { NEEDS_A_LOOK, statesParam, watchList } from './watchList';

// The icon and the word say the state, so the list never relies on color.
const LOOKS: Record<Exclude<PackState, 'ok'>, { icon: LucideIcon; label: string }> = {
  error: { icon: CircleX, label: 'Error' },
  unknown: { icon: CircleHelp, label: 'Unknown' },
  maintenance: { icon: Wrench, label: 'Maint.' },
};

const selectHosts = (s: Snapshot) => s.hosts;
const selectInventoryRead = (s: Snapshot) => s.reads.inventory.asOf !== null;

// What another pack says of a host while the packs are waited for: unknown is then no news.
const SAID_MEANWHILE = new Set<PackState>(['error', 'maintenance']);

/**
 * The sidebar section of the hosts that need a look. Nothing when every host is OK, nor on a site
 * with no pack. While the host list or a pack is waited for (`waitingForPacks`), it holds the hosts
 * another pack puts in error or in maintenance, else "No host data yet": an empty list would read
 * as all is well. The label names the hosts: the collapsed sidebar does not draw the title.
 *
 * `compact`: the sidebar is in its compact variant, which pins a badge on the corner of the icon,
 * room for a count and not for a word. The word then goes to screen readers only; on screen, the
 * icon says the state by its shape.
 */
export function WatchList({ compact = false }: { compact?: boolean }) {
  const hosts = useSnapshot(selectHosts);
  const { canRead } = useRole();
  const answered = useSnapshot(packAnswered);
  const noPack = useSnapshot(hasNoPack);
  const inventoryRead = useSnapshot(selectInventoryRead);
  const states = answered ? NEEDS_A_LOOK : SAID_MEANWHILE;
  const listed = useMemo(() => hosts.filter((h) => states.has(h.fed)), [hosts, states]);
  const watched = useMemo(() => watchList(listed), [listed]);
  const total = listed.length;
  if (noPack || (answered && inventoryRead && total === 0)) return null;
  if (total === 0) {
    return (
      <Sidebar.Section label="Watch list">
        <Sidebar.Item icon={Hourglass} label="No host data yet" href="/hosts" />
      </Sidebar.Section>
    );
  }
  return (
    // The count is every host that needs a look, the rows only the worst of them.
    <Sidebar.Section label="Watch list" badge={<Badge size="sm">{total}</Badge>}>
      {watched.map((h) => {
        const { icon, label } = LOOKS[h.fed as Exclude<PackState, 'ok'>];
        return (
          <Sidebar.Item
            key={h.name}
            icon={icon}
            label={h.name}
            badge={compact ? <span className="sr-only">{label}</span> : label}
            href={canRead ? `/hosts/${h.name}` : undefined}
            onClick={
              canRead
                ? undefined
                : () =>
                    toast.warning('Operator level needed', {
                      description:
                        'Host pages need the operator level, as in the BlueBanquise packs.',
                    })
            }
          />
        );
      })}
      {/* The list stops at the worst few: the Hosts page has them all, a viewer included. */}
      <Sidebar.Item
        icon={List}
        label={`See all ${total}`}
        href={`/hosts?state=${statesParam(states)}`}
      />
    </Sidebar.Section>
  );
}
