import { Badge, Sidebar, toast } from '@sckyzo/cosmos-react';
import { CircleHelp, CircleX, List, Wrench, type LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import type { Snapshot } from '../data/model';
import { useSnapshot } from '../data/source';
import type { PackState } from '../data/wire';
import { useRole } from './role';
import { statesParam } from '../pages/hosts/hostRows';
import { NEEDS_A_LOOK, watchList } from './watchList';

// The icon and the word say the state, so the list never relies on color.
const LOOKS: Record<Exclude<PackState, 'ok'>, { icon: LucideIcon; label: string }> = {
  error: { icon: CircleX, label: 'Error' },
  unknown: { icon: CircleHelp, label: 'Unknown' },
  maintenance: { icon: Wrench, label: 'Maint.' },
};

const selectHosts = (s: Snapshot) => s.hosts;

/**
 * The sidebar section of the hosts that need a look. Nothing when every host is OK.
 *
 * `compact`: the sidebar is in its compact variant, which pins a badge on the corner of the icon,
 * room for a count and not for a word. The word then goes to screen readers only; on screen, the
 * icon says the state by its shape.
 */
export function WatchList({ compact = false }: { compact?: boolean }) {
  const hosts = useSnapshot(selectHosts);
  const { canAct } = useRole();
  const navigate = useNavigate();
  const watched = useMemo(() => watchList(hosts), [hosts]);
  const total = useMemo(() => hosts.filter((h) => NEEDS_A_LOOK.has(h.fed)).length, [hosts]);
  if (watched.length === 0) return null;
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
            onClick={() =>
              canAct
                ? void navigate(`/hosts/${h.name}`)
                : toast.warning('Operator level needed', {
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
        href={`/hosts?state=${statesParam(NEEDS_A_LOOK)}`}
      />
    </Sidebar.Section>
  );
}
