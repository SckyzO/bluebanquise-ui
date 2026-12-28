import { Card, PageHeader } from '@sckyzo/cosmos-react';
import { useState } from 'react';
import { Needs } from '../app/notConnected';
import { useRole } from '../app/role';
import { usePartState } from '../app/site';
import { RefreshError } from '../components/RefreshError';
import { ScrollRegion } from '../components/ScrollRegion';
import { TimeRangeControls } from '../components/TimeRangeControls';
import { Feed } from '../components/Feed';
import type { Snapshot } from '../data/model';
import { noDataText } from '../data/noData';
import { readRefreshError } from '../data/refreshError';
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
const selectReads = (s: Snapshot) => s.reads;
// null before the inventory has answered.
const selectHostCount = (s: Snapshot) =>
  s.reads.inventory.asOf === null ? null : s.inventory.length;

// A component of its own: the clock moves on every tick, and that draws the feed again, not the page.
function Activity() {
  const events = useSnapshot(selectEvents);
  const now = useSnapshot(selectNow);
  const { audit, alerts } = useSnapshot(selectReads);
  // Loki has the events of the packs, and Alertmanager's alerts make theirs: each comes alone.
  const waiting = [
    { read: audit, source: 'Loki' },
    { read: alerts, source: 'Alertmanager' },
  ].find(({ read }) => read.asOf === null);
  return (
    <>
      <Feed events={events} now={now} waiting={waiting ? noDataText(waiting) : null} />
      <RefreshError error={readRefreshError(audit, 'Loki')} className="mt-3" />
    </>
  );
}

export function Overview() {
  const { clusterName } = useConfig();
  const { canRead } = useRole();
  const hasActivity = usePartState('loki') === 'read';
  const hostCount = useSnapshot(selectHostCount);
  const cluster = hostCount === null ? clusterName : `${clusterName}, ${hostCount} hosts`;
  // The pause belongs to this page: the range is the only thing that carries to another.
  const [paused, setPaused] = useState(false);
  // The Power tile and the Cluster power chart read one pair of queries.
  const power = useTile('clusterPower', paused, 1 / 1000);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title="Cluster overview"
        description={`${cluster}. BlueBanquise packs, Alertmanager, Prometheus and Loki in one view.`}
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
        {/* From xl the left column sets the row height and this one fills it, scrolling inside its
            cards. With no Activity to read, nothing here scrolls for an operator: it has its own. */}
        <div className="relative">
          <div
            className={`flex flex-col gap-6 ${hasActivity || !canRead ? 'xl:absolute xl:inset-0' : ''}`}
          >
            <FiringAlerts fill={!canRead} />
            {/* Event texts (acknowledge reasons, notes, AUDIT lines) are not the summaries. */}
            {canRead && (
              <Needs part="loki" title="Activity">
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
              </Needs>
            )}
          </div>
        </div>
      </div>
      {canRead && <RecentActions />}
    </div>
  );
}
