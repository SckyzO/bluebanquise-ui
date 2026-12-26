import { Card, SegmentedControl, Select } from '@sckyzo/cosmos-react';
import { useId, useState } from 'react';
import { ClusterMap } from '../../components/ClusterMap';
import { LAYER_LABELS, type Layer } from '../../components/mapLayers';
import type { Snapshot } from '../../data/model';
import { hasOperation, hasSlurm, hasSupervision, leftOutText } from '../../data/packs';
import { useSnapshot } from '../../data/source';

// In the words of the federator's own map. Before the host list there is no map.
const selectLeftOut = (s: Snapshot) => (s.reads.inventory.asOf === null ? null : leftOutText(s));

const LAYERS = Object.keys(LAYER_LABELS) as Layer[];

const SUBTITLES: Record<Layer, string> = {
  fed: 'One mark per host, the most important state given by the packs',
  sup: 'Supervision probes, drift check and latched errors',
  power: 'Power state read through the BMCs by the Operation pack',
  slurm: 'Slurm node states, read every 30 s by the Slurm pack',
  alerts: 'Firing alerts from Alertmanager, by host',
};

export function MapCard() {
  const [picked, setLayer] = useState<Layer>('fed');
  const id = useId();
  // A layer made of a pack is there only where the pack is.
  const installed: Partial<Record<Layer, boolean>> = {
    sup: useSnapshot(hasSupervision),
    power: useSnapshot(hasOperation),
    slurm: useSnapshot(hasSlurm),
  };
  const options = LAYERS.filter((value) => installed[value] !== false).map((value) => ({
    value,
    label: LAYER_LABELS[value],
  }));
  const leftOut = useSnapshot(selectLeftOut);
  const layer = installed[picked] === false ? 'fed' : picked;
  // A region named by its title, as a Panel is.
  return (
    <section aria-labelledby={id}>
      <Card padding="none">
        <Card.Header>
          <div className="flex w-full flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id={id} className="text-base font-semibold">
                Cluster map
              </h2>
              <p className="text-sm text-(--color-text-secondary)">{SUBTITLES[layer]}</p>
              {layer === 'fed' && leftOut !== null && (
                <p className="text-sm">{`Not on the map: ${leftOut}`}</p>
              )}
            </div>
            {/* Five layers do not fit a phone's width as a segmented control: a menu there. */}
            <div className="w-full sm:hidden">
              <Select
                aria-label="Map layer"
                options={options}
                value={layer}
                onChange={(e) => setLayer(e.target.value as Layer)}
              />
            </div>
            <div className="hidden sm:block">
              <SegmentedControl
                aria-label="Map layer"
                size="sm"
                options={options}
                value={layer}
                onChange={setLayer}
              />
            </div>
          </div>
        </Card.Header>
        <Card.Body>
          <ClusterMap layer={layer} />
        </Card.Body>
      </Card>
    </section>
  );
}
