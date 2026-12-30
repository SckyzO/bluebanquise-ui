import { Badge, Sidebar, toast } from '@sckyzo/cosmos-react';
import { CircleHelp, CircleX, Hourglass, List, Wrench, type LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import { countText } from '../data/clusterSize';
import type { Host, Snapshot } from '../data/model';
import { hasNoPack, statesKnown } from '../data/packs';
import { useSnapshot } from '../data/source';
import { useSizeClass } from '../data/useSizeClass';
import type { PackState } from '../data/wire';
import { useRole } from './role';
import { NEEDS_A_LOOK, statesParam, watchList, WORST_FIRST } from './watchList';

// The icon and the word say the state, so the list never relies on color.
type WatchedState = Exclude<PackState, 'ok'>;

// `short`: beside the name of a host.
const LOOKS: Record<WatchedState, { icon: LucideIcon; label: string; short: string }> = {
  error: { icon: CircleX, label: 'Error', short: 'Error' },
  unknown: { icon: CircleHelp, label: 'Unknown', short: 'Unknown' },
  maintenance: { icon: Wrench, label: 'Maintenance', short: 'Maint.' },
};

const selectHosts = (s: Snapshot) => s.hosts;

// What another pack says of a host while the packs are waited for: unknown is then no news.
const SAID_MEANWHILE = new Set<PackState>(['error', 'maintenance']);

/** A large cluster: how many hosts are in each state, each line a link to them. */
function StateLines({ hosts, rail }: { hosts: readonly Host[]; rail: boolean }) {
  return WORST_FIRST.map((state) => {
    const count = hosts.filter((h) => h.fed === state).length;
    if (state === 'ok' || count === 0) return null;
    const { icon, label } = LOOKS[state];
    // The rail draws no badge, and names the line by its label alone.
    const counted = rail
      ? { label: `${label} ${countText(count)}` }
      : { label, badge: countText(count) };
    return <Sidebar.Item key={state} icon={icon} href={`/hosts?state=${state}`} {...counted} />;
  });
}

/**
 * The sidebar section of the hosts that need a look: the worst of them, or, on a large cluster, how
 * many there are in each state. Nothing when every host is OK, nor on a site
 * with no pack. While the host list or a pack is waited for (`waitingForStates`), it holds the hosts
 * another pack puts in error or in maintenance, else "No host data yet": an empty list would read
 * as all is well. The label names the hosts: the collapsed sidebar does not draw the title.
 *
 * `compact`: the sidebar is in its compact variant, which pins a badge on the corner of the icon,
 * room for a count and not for a word. The word then goes to screen readers only; on screen, the
 * icon says the state by its shape. `rail`: the sidebar is collapsed to its icons, for good or until
 * the pointer is on it.
 */
export function WatchList({
  compact = false,
  rail = false,
}: {
  compact?: boolean;
  rail?: boolean;
}) {
  const large = useSizeClass() === 'large';
  const hosts = useSnapshot(selectHosts);
  const { canRead } = useRole();
  const known = useSnapshot(statesKnown);
  const noPack = useSnapshot(hasNoPack);
  const states = known ? NEEDS_A_LOOK : SAID_MEANWHILE;
  const listed = useMemo(() => hosts.filter((h) => states.has(h.fed)), [hosts, states]);
  const watched = useMemo(() => watchList(listed), [listed]);
  const total = listed.length;
  if (noPack || (known && total === 0)) return null;
  if (total === 0) {
    return (
      <Sidebar.Section label="Watch list">
        <Sidebar.Item icon={Hourglass} label="No host data yet" href="/hosts" />
      </Sidebar.Section>
    );
  }
  if (large) {
    return (
      <Sidebar.Section label="Watch list" badge={<Badge size="sm">{countText(total)}</Badge>}>
        <StateLines hosts={listed} rail={rail} />
      </Sidebar.Section>
    );
  }
  return (
    // The count is every host that needs a look, the rows only the worst of them.
    <Sidebar.Section label="Watch list" badge={<Badge size="sm">{total}</Badge>}>
      {watched.map((h) => {
        const { icon, short } = LOOKS[h.fed as WatchedState];
        return (
          <Sidebar.Item
            key={h.name}
            icon={icon}
            label={h.name}
            badge={compact ? <span className="sr-only">{short}</span> : short}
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
