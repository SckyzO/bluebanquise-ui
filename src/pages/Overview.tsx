import { PageHeader } from '@sckyzo/cosmos-react';
import { useWindow } from '../components/table/widths';
import { countText } from '../data/clusterSize';
import type { Snapshot } from '../data/model';
import { useSnapshot } from '../data/source';
import { useConfig } from '../config';
import { AllocatedProvider } from './overview/allocated';
import { DisplayButton } from './overview/DisplayButton';
import { HappenedCard } from './overview/HappenedCard';
import { Kpis } from './overview/Kpis';
import { LoadCard } from './overview/LoadCard';
import { MapCard } from './overview/MapCard';
import { NeedsCard } from './overview/NeedsCard';
import { NowDataProvider } from './overview/nowData';
import { OverviewChoicesProvider } from './overview/overviewChoices';
import { SourcesLine } from './overview/SourcesLine';
import { useHasHappened } from './overview/useHasHappened';
import { VisitLine } from './overview/VisitLine';

// null before the inventory has answered.
const selectHostCount = (s: Snapshot) =>
  s.reads.inventory.asOf === null ? null : s.inventory.length;

export function Overview() {
  const { clusterName } = useConfig();
  const hasHappened = useHasHappened();
  const { split, phone } = useWindow();
  const hostCount = useSnapshot(selectHostCount);
  // Two cards side by side share a height, whatever each holds.
  const columns = split ? 'grid-cols-[minmax(0,3fr)_minmax(0,2fr)]' : 'grid-cols-1';
  const title = (
    <PageHeader
      as="h1"
      title="Cluster overview"
      description={
        hostCount === null ? clusterName : `${clusterName}, ${countText(hostCount)} hosts`
      }
    />
  );
  return (
    <OverviewChoicesProvider>
      <NowDataProvider>
        <AllocatedProvider>
          {/* 20 px between the rows, 24 on the other pages: the page is whole in a window of 2560x1440. */}
          <div className="flex flex-col gap-5">
            {phone ? (
              <div className="flex flex-col gap-3">
                <div className="flex items-start justify-between gap-4">
                  {title}
                  <DisplayButton />
                </div>
                <SourcesLine />
              </div>
            ) : (
              <div className="flex items-start gap-4">
                {/* The sources go under the title, whole, where they do not fit beside it. */}
                <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-6 gap-y-3">
                  {title}
                  <SourcesLine />
                </div>
                <DisplayButton />
              </div>
            )}
            <VisitLine />
            <Kpis />
            <div className={`grid gap-x-6 gap-y-5 ${columns}`}>
              <NeedsCard />
              <MapCard />
            </div>
            <div className={`grid gap-x-6 gap-y-5 ${hasHappened ? columns : 'grid-cols-1'}`}>
              <LoadCard />
              {hasHappened && (
                // Beside the charts, which set the height of the row, it scrolls inside its card.
                <div className="relative">
                  <div className={split ? 'absolute inset-0' : ''}>
                    <HappenedCard />
                  </div>
                </div>
              )}
            </div>
          </div>
        </AllocatedProvider>
      </NowDataProvider>
    </OverviewChoicesProvider>
  );
}
