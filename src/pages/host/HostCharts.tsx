import { PageHeader } from '@sckyzo/cosmos-react';
import { useState } from 'react';
import { TimeRangeControls } from '../../components/TimeRangeControls';
import { Metrics } from './Metrics';

/**
 * The host page, whatever its section, until the host list says whether there is such a host: the
 * charts wait for nothing.
 */
export function HostCharts({ name }: { name: string }) {
  const [paused, setPaused] = useState(false);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title={name}
        actions={<TimeRangeControls paused={paused} onPaused={setPaused} />}
      />
      <Metrics host={name} paused={paused} />
    </div>
  );
}
