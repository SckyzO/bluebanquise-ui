import { PageHeader } from '@sckyzo/cosmos-react';
import { useState } from 'react';
import { SourceBanner } from '../app/SourceBanner';
import { useMapMode } from '../components/maps/useMapMode';
import { NewsBanner } from '../components/news/NewsBanner';
import { NewsCounter } from '../components/news/NewsCounter';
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
import { NowDataProvider, useNowData } from './overview/nowData';
import { OverviewChoicesProvider } from './overview/overviewChoices';
import { ServicesLine } from './overview/ServicesLine';
import { useHasHappened } from './overview/useHasHappened';

// null before the inventory has answered.
const selectHostCount = (s: Snapshot) =>
  s.reads.inventory.asOf === null ? null : s.inventory.length;

// Under the provider, which the page is not.
const Counter = () => <NewsCounter now={useNowData()} />;
const Banner = ({ onShown }: { onShown: (isShown: boolean) => void }) => (
  <NewsBanner now={useNowData()} onShown={onShown} />
);

export function Overview() {
  const { clusterName } = useConfig();
  const hasHappened = useHasHappened();
  const { split, phone } = useWindow();
  const hostCount = useSnapshot(selectHostCount);
  const map = useMapMode('overview');
  const [hasNewsBanner, setHasNewsBanner] = useState(false);
  // Two cards side by side share a height, whatever each holds.
  const columns = split ? 'grid-cols-[minmax(0,3fr)_minmax(0,2fr)]' : 'grid-cols-1';
  const title = (
    <PageHeader
      as="h1"
      title="Cluster overview"
      description={
        hostCount === null ? clusterName : `${clusterName}, ${countText(hostCount)} hosts`
      }
      badge={<Counter />}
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
                <ServicesLine />
              </div>
            ) : (
              <div className="flex items-start gap-4">
                <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-6 gap-y-3">
                  {title}
                  <ServicesLine />
                </div>
                <DisplayButton />
              </div>
            )}
            <SourceBanner />
            <Banner onShown={setHasNewsBanner} />
            <Kpis />
            <div className={`grid gap-x-6 gap-y-5 ${columns}`}>
              <NeedsCard mapMode={map.mode} hasNewsBanner={hasNewsBanner} />
              <MapCard {...map} />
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
