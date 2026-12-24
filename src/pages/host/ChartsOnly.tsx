import { PageHeader } from '@sckyzo/cosmos-react';
import { useCallback, useState } from 'react';
import { useParams } from 'react-router';
import { Needs } from '../../app/notConnected';
import { TimeRangeControls } from '../../components/TimeRangeControls';
import type { Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { Gpus } from './Gpus';
import { hostHasGpus } from './gpus';
import { Metrics } from './Metrics';
import { UnknownHost } from './UnknownHost';

const selectAnswered = (s: Snapshot) => s.reads.inventory.asOf !== null;

function Charts({ name }: { name: string }) {
  const answered = useSnapshot(selectAnswered);
  const inventory = useSnapshot(
    useCallback((s: Snapshot) => s.inventory.find((h) => h.name === name), [name])
  );
  const [paused, setPaused] = useState(false);
  if (answered && inventory === undefined) return <UnknownHost name={name} />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title={name}
        actions={<TimeRangeControls paused={paused} onPaused={setPaused} />}
      />
      <Metrics host={name} paused={paused} />
      {inventory !== undefined && hostHasGpus(inventory.gpus, null) && (
        <Gpus host={name} inventory={inventory} config={null} paused={paused} />
      )}
      <Needs part="hostDetails" title="BlueBanquise packs" />
    </div>
  );
}

/**
 * The host page while BBUI does not read the details of each host: what Prometheus has of the host,
 * at the address of every section. The charts do not wait for the inventory: only its answer tells
 * an unknown host.
 */
export function ChartsOnly() {
  const { name = '' } = useParams();
  // The pause of one host does not carry to the next.
  return <Charts key={name} name={name} />;
}
