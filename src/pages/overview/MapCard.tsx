import { Card, SegmentedControl } from '@sckyzo/cosmos-react';
import { useId, useState } from 'react';
import { LAYER_LABELS, type Layer } from '../../components/mapLayers';
import { MapModes } from '../../components/maps/MapModes';
import { MapView } from '../../components/maps/MapView';
import { useMapMode, useModeSub } from '../../components/maps/useMapMode';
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
  const { modes, mode, setMode } = useMapMode('overview');
  const sub = useModeSub(mode);
  // A region named by its title, as a Panel is, and as tall as its cell.
  return (
    <section aria-labelledby={id} className="h-full">
      <Card padding="none" className="h-full">
        <Card.Header>
          <div className="@container/map w-full">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id={id} className="text-base font-semibold">
                  {mode === 'hosts' ? 'Hosts' : 'Cluster map'}
                </h2>
                <p className="text-sm text-(--color-text-secondary)">{sub ?? SUBTITLES[layer]}</p>
                {layer === 'fed' && leftOut !== null && (
                  <p className="text-sm">{`Not on the map: ${leftOut}`}</p>
                )}
              </div>
              {/* The views go under the layers, which then stay where they were, unless the card
                  has room for both beside the title. On screen as for Tab, the layers first. */}
              <div className="flex w-full flex-col items-start gap-2 sm:w-auto sm:items-end @min-[58rem]/map:flex-row @min-[58rem]/map:items-start">
                {/* Five layers do not fit a phone's width as a row: a menu there, as wide as the
                    card. */}
                <div className="w-full sm:w-auto">
                  <SegmentedControl
                    aria-label="Map layer"
                    size="sm"
                    narrow="select"
                    fullWidth
                    options={options}
                    value={layer}
                    onChange={setLayer}
                  />
                </div>
                <MapModes modes={modes} value={mode} onChange={setMode} />
              </div>
            </div>
          </div>
        </Card.Header>
        <Card.Body>
          <MapView mode={mode} layer={layer} />
        </Card.Body>
      </Card>
    </section>
  );
}
