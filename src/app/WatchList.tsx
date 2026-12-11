import { Sidebar, toast } from '@sckyzo/cosmos-react';
import { CircleHelp, CircleX, Wrench, type LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import type { Snapshot } from '../data/model';
import { useSnapshot } from '../data/source';
import type { PackState } from '../data/wire';
import { useRole } from './role';
import { watchList } from './watchList';

// The icon and the word say the state, so the list never relies on color.
const LOOKS: Record<Exclude<PackState, 'ok'>, { icon: LucideIcon; label: string }> = {
  error: { icon: CircleX, label: 'Error' },
  unknown: { icon: CircleHelp, label: 'Unknown' },
  maintenance: { icon: Wrench, label: 'Maint.' },
};

const selectHosts = (s: Snapshot) => s.hosts;

/** The sidebar section of the hosts that need a look. Nothing when every host is OK. */
export function WatchList() {
  const hosts = useSnapshot(selectHosts);
  const { canAct } = useRole();
  const navigate = useNavigate();
  const watched = useMemo(() => watchList(hosts), [hosts]);
  if (watched.length === 0) return null;
  return (
    <Sidebar.Section label="Watch list">
      {watched.map((h) => {
        const { icon, label } = LOOKS[h.fed as Exclude<PackState, 'ok'>];
        return (
          <Sidebar.Item
            key={h.name}
            icon={icon}
            label={h.name}
            badge={label}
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
    </Sidebar.Section>
  );
}
