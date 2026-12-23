import { Card, PageHeader } from '@sckyzo/cosmos-react';
import { useState } from 'react';
import { useRole } from '../app/role';
import { ScrollRegion } from '../components/ScrollRegion';
import { TimeRangeControls } from '../components/TimeRangeControls';
import { Feed } from '../components/Feed';
import type { Snapshot } from '../data/model';
import { useSnapshot } from '../data/source';
import { useConfig } from '../config';
import { FiringAlerts } from './overview/FiringAlerts';
import { Kpis } from './overview/Kpis';
import { MapCard } from './overview/MapCard';
import { OperationsTiles } from './overview/OperationsTiles';
import { PowerChart } from './overview/PowerChart';
import { useTile } from './overview/useTile';
import { RecentActions } from './overview/RecentActions';
import { SourceTiles } from './overview/SourceTiles';

const selectEvents = (s: Snapshot) => s.events;
const selectNow = (s: Snapshot) => s.now;
const selectHostCount = (s: Snapshot) => s.hosts.length;

// A component of its own: the clock moves on every tick, and that draws the feed again, not the page.
function Activity() {
  const events = useSnapshot(selectEvents);
  const now = useSnapshot(selectNow);
  return <Feed events={events} now={now} />;
}

export function Overview() {
  const { clusterName } = useConfig();
  const { canRead } = useRole();
  const hostCount = useSnapshot(selectHostCount);
  // The pause belongs to this page: the range is the only thing that carries to another.
  const [paused, setPaused] = useState(false);
  // The Power tile and the Cluster power chart read one pair of queries.
  const power = useTile('clusterPower', paused, 1 / 1000);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title="Cluster overview"
        description={`${clusterName}, ${hostCount} hosts. BlueBanquise packs, Alertmanager, Prometheus and Loki in one view.`}
        actions={<TimeRangeControls paused={paused} onPaused={setPaused} />}
      />
      <Kpis paused={paused} power={power} />
      <OperationsTiles />
      <SourceTiles />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex flex-col gap-6">
          <MapCard />
          <PowerChart tile={power} />
        </div>
        {/* From xl the left column sets the row height and this one fills it, scrolling inside its cards. */}
        <div className="relative">
          <div className="flex flex-col gap-6 xl:absolute xl:inset-0">
            <FiringAlerts fill={!canRead} />
            {/* Event texts (acknowledge reasons, notes, AUDIT lines) are not the summaries. */}
            {canRead && (
              <Card padding="none" className="flex min-h-0 flex-1 flex-col">
                <Card.Header>
                  <h2 className="text-base font-semibold">Activity</h2>
                </Card.Header>
                <Card.Body className="flex min-h-0 flex-1 flex-col">
                  <ScrollRegion label="Activity, scrollable">
                    <Activity />
                  </ScrollRegion>
                </Card.Body>
              </Card>
            )}
          </div>
        </div>
      </div>
      {canRead && <RecentActions />}
    </div>
  );
}
