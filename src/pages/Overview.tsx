import { Card, PageHeader } from '@sckyzo/cosmos-react';
import { RequireOperator } from '../app/RoleProvider';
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
        <div className="flex flex-col gap-6">
          <FiringAlerts />
          {/* Event texts (acknowledge reasons, notes, AUDIT lines) are not the summaries. */}
          <RequireOperator what="Activity events">
            <Card padding="none">
              <Card.Header>
                <h2 className="text-base font-semibold">Activity</h2>
              </Card.Header>
              <Card.Body>
                <Feed events={events} now={now} />
              </Card.Body>
            </Card>
          </RequireOperator>
        </div>
      </div>
      <RequireOperator what="Recent actions">
        <RecentActions />
      </RequireOperator>
    </div>
  );
}
