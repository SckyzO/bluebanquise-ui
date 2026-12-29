import { Card, PageHeader } from '@sckyzo/cosmos-react';
import { useState } from 'react';
import { Needs } from '../app/Needs';
import { useRole } from '../app/role';
import { useHasTool } from '../app/site';
import { RefreshError } from '../components/RefreshError';
import { ScrollRegion } from '../components/ScrollRegion';
import { useWindow } from '../components/table/widths';
import { TimeRangeControls } from '../components/TimeRangeControls';
import { Feed } from '../components/Feed';
import { countText } from '../data/clusterSize';
import type { Snapshot } from '../data/model';
import { noDataText } from '../data/noData';
import { readRefreshError } from '../data/refreshError';
import { useSnapshot } from '../data/source';
import { useConfig } from '../config';
import { Kpis } from './overview/Kpis';
import { MapCard } from './overview/MapCard';
import { NeedsCard } from './overview/NeedsCard';
import { NowDataProvider } from './overview/nowData';
import { PowerChart } from './overview/PowerChart';
import { useTile } from './overview/useTile';
import { RecentActions } from './overview/RecentActions';
import { SourceTiles } from './overview/SourceTiles';
import { VisitLine } from './overview/VisitLine';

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
  const hasActivity = useHasTool('loki');
  const { split } = useWindow();
  const hostCount = useSnapshot(selectHostCount);
  // The pause belongs to this page: the range is the only thing that carries to another.
  const [paused, setPaused] = useState(false);
  const power = useTile('clusterPower', paused, 1 / 1000);
  // Two cards side by side share a height, whatever each holds.
  const columns = split ? 'grid-cols-[minmax(0,3fr)_minmax(0,2fr)]' : 'grid-cols-1';
  return (
    <NowDataProvider>
      <div className="flex flex-col gap-6">
        <PageHeader
          as="h1"
          title="Cluster overview"
          description={
            hostCount === null ? clusterName : `${clusterName}, ${countText(hostCount)} hosts`
          }
          actions={<TimeRangeControls paused={paused} onPaused={setPaused} />}
        />
        <VisitLine />
        <Kpis />
        <div className={`grid gap-6 ${columns}`}>
          <NeedsCard />
          <MapCard />
        </div>
        {/* A viewer has no Activity: the power takes the width. */}
        <div className={`grid gap-6 ${canRead ? columns : 'grid-cols-1'}`}>
          <PowerChart tile={power} />
          {/* Event texts (acknowledge reasons, notes, AUDIT lines) are not the summaries. */}
          {canRead && (
            // Beside the power, which sets the height of the row, it scrolls inside its card.
            <div className="relative">
              <div className={`flex flex-col ${split && hasActivity ? 'absolute inset-0' : ''}`}>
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
              </div>
            </div>
          )}
        </div>
        <SourceTiles />
        {canRead && <RecentActions />}
      </div>
    </NowDataProvider>
  );
}
