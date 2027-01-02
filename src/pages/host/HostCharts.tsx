import { useState } from 'react';
import { TimeRangeControls } from '../../components/TimeRangeControls';
import { noDataText, waitingForHosts } from '../../data/noData';
import { holds } from '../../data/normalize/parts';
import { selectReads, useSnapshot } from '../../data/source';
import { Metrics } from './Metrics';
import { PageHead } from '../../components/PageHead';
import { PageFrame } from '../../components/PageFrame';

/**
 * The host page, whatever its section, until the host list says whether there is such a host: the
 * charts wait for nothing. It says why they are alone once the list has failed, not on each load.
 */
export function HostCharts({ name }: { name: string }) {
  const [paused, setPaused] = useState(false);
  const waiting = waitingForHosts(useSnapshot(selectReads));
  return (
    <PageFrame>
      <PageHead
        title={name}
        settings={<TimeRangeControls paused={paused} onPaused={setPaused} />}
      />
      {waiting !== null && holds(waiting.read.failure) && (
        <p className="text-sm">{noDataText(waiting)}</p>
      )}
      <Metrics host={name} paused={paused} />
    </PageFrame>
  );
}
