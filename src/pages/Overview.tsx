import { PageHeader } from '@sckyzo/cosmos-react';
import { useRef, useState } from 'react';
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
import { DisplayDrawer } from './overview/DisplayDrawer';
import { Kpis } from './overview/Kpis';
import { MapCard } from './overview/MapCard';
import { NeedsCard } from './overview/NeedsCard';
import { NowDataProvider, useNowData } from './overview/nowData';
import { OverviewChoicesProvider, useOverviewChoices } from './overview/overviewChoices';
import { ServicesLine } from './overview/ServicesLine';
import { placeOf } from './overview/widgets/registry';
import { WidgetLines } from './overview/widgets/WidgetLines';

// null before the inventory has answered.
const selectHostCount = (s: Snapshot) =>
  s.reads.inventory.asOf === null ? null : s.inventory.length;

// Under the provider, which the page is not.
const Counter = () => <NewsCounter now={useNowData()} />;
const Banner = ({ onHeight }: { onHeight: (height: number) => void }) => (
  <NewsBanner now={useNowData()} onHeight={onHeight} />
);

/** The list with the map beside it, or alone without it, then the widgets. */
function Cards({ newsHeight }: { newsHeight: number }) {
  const { map: hasMap, widgets } = useOverviewChoices();
  const { split } = useWindow();
  const map = useMapMode('overview');
  // Two cards side by side share a height, whatever each holds.
  const columns = split && hasMap ? 'grid-cols-[minmax(0,3fr)_minmax(0,2fr)]' : 'grid-cols-1';
  return (
    <>
      <div id={placeOf('map')} className={`grid scroll-my-5 gap-x-6 gap-y-5 ${columns}`}>
        <NeedsCard mapMode={map.mode} newsHeight={newsHeight} />
        {hasMap && <MapCard {...map} />}
      </div>
      <WidgetLines lines={widgets} />
    </>
  );
}

export function Overview() {
  const { clusterName } = useConfig();
  const { phone } = useWindow();
  const hostCount = useSnapshot(selectHostCount);
  const [newsHeight, setNewsHeight] = useState(0);
  const [isChoosing, setIsChoosing] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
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
  const display = (
    <DisplayButton ref={button} isOpen={isChoosing} onClick={() => setIsChoosing((was) => !was)} />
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
                  {display}
                </div>
                <ServicesLine />
              </div>
            ) : (
              <div className="flex items-start gap-4">
                <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-6 gap-y-3">
                  {title}
                  <ServicesLine />
                </div>
                {display}
              </div>
            )}
            <SourceBanner />
            <Banner onHeight={setNewsHeight} />
            <Kpis />
            <Cards newsHeight={newsHeight} />
          </div>
          {isChoosing && (
            <DisplayDrawer onClose={() => setIsChoosing(false)} returnFocus={button} />
          )}
        </AllocatedProvider>
      </NowDataProvider>
    </OverviewChoicesProvider>
  );
}
