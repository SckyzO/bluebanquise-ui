import { Card, PageHeader } from '@sckyzo/cosmos-react';
import { useRole } from '../app/role';
import { ScrollRegion } from '../components/ScrollRegion';
import { Feed } from '../components/Feed';
import type { Snapshot } from '../data/model';
import { useSnapshot } from '../data/source';
import { useConfig } from '../config';
import { FiringAlerts } from './overview/FiringAlerts';
import { Kpis } from './overview/Kpis';
import { MapCard } from './overview/MapCard';
import { PowerChart } from './overview/PowerChart';
import { RecentActions } from './overview/RecentActions';
import { SourceTiles } from './overview/SourceTiles';

const selectEvents = (s: Snapshot) => s.events;
const selectNow = (s: Snapshot) => s.now;
const selectHostCount = (s: Snapshot) => s.hosts.length;

export function Overview() {
  const { clusterName } = useConfig();
  const { canAct } = useRole();
  const events = useSnapshot(selectEvents);
  const now = useSnapshot(selectNow);
  const hostCount = useSnapshot(selectHostCount);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title="Cluster overview"
        description={`${clusterName} · ${hostCount} hosts · BlueBanquise packs, Alertmanager, Prometheus and Loki in one view`}
      />
      <Kpis />
      <SourceTiles />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex flex-col gap-6">
          <MapCard />
          <PowerChart />
        </div>
        {/* From xl the left column sets the row height and this one fills it, scrolling inside its cards. */}
        <div className="relative">
          <div className="flex flex-col gap-6 xl:absolute xl:inset-0">
            <FiringAlerts fill={!canAct} />
            {/* Event texts (acknowledge reasons, notes, AUDIT lines) are not the summaries. */}
            {canAct && (
              <Card padding="none" className="flex min-h-0 flex-1 flex-col">
                <Card.Header>
                  <h2 className="text-base font-semibold">Activity</h2>
                </Card.Header>
                <Card.Body className="flex min-h-0 flex-1 flex-col">
                  <ScrollRegion label="Activity, scrollable">
                    <Feed events={events} now={now} />
                  </ScrollRegion>
                </Card.Body>
              </Card>
            )}
          </div>
        </div>
      </div>
      {canAct && <RecentActions />}
    </div>
  );
}
