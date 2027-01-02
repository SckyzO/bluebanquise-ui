import { PageHeader } from '@sckyzo/cosmos-react';
import { Plus, SlidersHorizontal } from 'lucide-react';
import { useRef, useState } from 'react';
import { SourceBanner } from '../app/SourceBanner';
import { useMapMode } from '../components/maps/useMapMode';
import { NewsBanner } from '../components/news/NewsBanner';
import { NewsCounter } from '../components/news/NewsCounter';
import { DrawerSlot } from '../components/AppDrawer';
import { useWindow } from '../components/table/widths';
import { countText } from '../data/clusterSize';
import { selectInventorySize, useSnapshot } from '../data/source';
import { useConfig } from '../config';
import { AllocatedProvider, useAllocated } from './overview/allocated';
import { DisplayDrawer } from './overview/DisplayDrawer';
import { DrawerButton } from './overview/DrawerButton';
import { Kpis } from './overview/Kpis';
import { MapCard } from './overview/MapCard';
import { NeedsCard } from './overview/NeedsCard';
import { NowDataProvider, useNowData } from './overview/nowData';
import { OverviewChoicesProvider, useOverviewChoices } from './overview/overviewChoices';
import { RangeInUrl } from './overview/RangeMenu';
import { ServicesLine } from './overview/ServicesLine';
import { placeOf } from './overview/widgets/registry';
import { WidgetLines } from './overview/widgets/WidgetLines';
import { WidgetsDrawer } from './overview/WidgetsDrawer';

// Under the provider, which the page is not.
const Counter = () => <NewsCounter now={useNowData()} />;
const Banner = ({ onHeight }: { onHeight: (height: number) => void }) => (
  <NewsBanner now={useNowData()} onHeight={onHeight} />
);

/** Apart from the cards, which would all be drawn again at each answer of Prometheus. */
const Range = () => (useAllocated().followsRange ? <RangeInUrl /> : null);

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
      <Range />
    </>
  );
}

export function Overview() {
  const { clusterName } = useConfig();
  const { phone } = useWindow();
  const hostCount = useSnapshot(selectInventorySize);
  const [newsHeight, setNewsHeight] = useState(0);
  const [opened, setOpened] = useState<'widgets' | 'display' | null>(null);
  const adds = useRef<HTMLButtonElement>(null);
  const displays = useRef<HTMLButtonElement>(null);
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
  const buttonOf = (drawer: 'widgets' | 'display') => ({
    isOpen: opened === drawer,
    onClick: () => setOpened((was) => (was === drawer ? null : drawer)),
  });
  const buttons = (
    <div className="flex shrink-0 gap-2">
      <DrawerButton ref={adds} icon={Plus} {...buttonOf('widgets')}>
        {phone ? 'Add' : 'Add widget'}
      </DrawerButton>
      <DrawerButton ref={displays} icon={SlidersHorizontal} {...buttonOf('display')}>
        Display
      </DrawerButton>
    </div>
  );
  const close = () => setOpened(null);
  return (
    <OverviewChoicesProvider>
      <NowDataProvider>
        <AllocatedProvider>
          {/* 20 px between the rows, 24 on the other pages: the page is whole in a window of 2560x1440. */}
          <div className="flex flex-col gap-5">
            {phone ? (
              <div className="flex flex-col gap-3">
                {title}
                {/* Beside the title, they would leave no room for the count of the news. */}
                <div className="flex flex-wrap items-center gap-2">
                  <ServicesLine />
                  <div className="ms-auto">{buttons}</div>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-4">
                <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-6 gap-y-3">
                  {title}
                  <ServicesLine />
                </div>
                {buttons}
              </div>
            )}
            <SourceBanner />
            <Banner onHeight={setNewsHeight} />
            <Kpis />
            <Cards newsHeight={newsHeight} />
          </div>
          <DrawerSlot of={opened}>
            {(drawer) =>
              drawer === 'widgets' ? (
                <WidgetsDrawer onClose={close} returnFocus={adds} />
              ) : (
                <DisplayDrawer onClose={close} returnFocus={displays} />
              )
            }
          </DrawerSlot>
        </AllocatedProvider>
      </NowDataProvider>
    </OverviewChoicesProvider>
  );
}
