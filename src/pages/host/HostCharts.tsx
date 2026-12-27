import { PageHeader } from '@sckyzo/cosmos-react';
import { useState } from 'react';
import { TimeRangeControls } from '../../components/TimeRangeControls';
import type { Snapshot } from '../../data/model';
import { noDataText, waitingForHosts } from '../../data/noData';
import { holds } from '../../data/normalize/parts';
import { useSnapshot } from '../../data/source';
import { Metrics } from './Metrics';

const selectReads = (s: Snapshot) => s.reads;

/**
 * The host page, whatever its section, until the host list says whether there is such a host: the
 * charts wait for nothing. It says why they are alone once the list has failed, not on each load.
 */
export function HostCharts({ name }: { name: string }) {
  const [paused, setPaused] = useState(false);
  const waiting = waitingForHosts(useSnapshot(selectReads));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title={name}
        actions={<TimeRangeControls paused={paused} onPaused={setPaused} />}
      />
      {waiting !== null && holds(waiting.read.failure) && (
        <p className="text-sm">{noDataText(waiting)}</p>
      )}
      <Metrics host={name} paused={paused} />
    </div>
  );
}
