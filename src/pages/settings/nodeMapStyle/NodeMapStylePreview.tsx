import { NodeGrid, type NodeGridGroup } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import { badgeLabel } from '../../../components/badgeLabel';
import { NodeStateBadgeView } from '../../../components/NodeStateBadge';
import {
  LAYER_LABELS,
  LAYER_STATES,
  STATE_STATUS,
  type Layer,
} from '../../../components/mapLayers';
import { layerStates, lookOf, type NodeMapStyle } from '../../../components/nodeMapStyle';
import { StateBar } from '../../slurm/Partitions';
import { PREVIEW_HOSTS, PREVIEW_PARTITIONS, PREVIEW_SAMPLE } from './previewSample';

type StateId = keyof typeof STATE_STATUS;

const GROUP_SIZE = (count: number) => `${count} ${count === 1 ? 'host' : 'hosts'}`;

/**
 * The style it is given, drawn on a fixed sample of nodes: a map of the layer with its legend, on
 * the Slurm layer two partition bars, and three Hosts rows with their badges. A draft, never the
 * saved style, and labelled as a sample so it never passes for data.
 */
export function NodeMapStylePreview({ style, layer }: { style: NodeMapStyle; layer: Layer }) {
  const groups = useMemo(
    (): NodeGridGroup[] =>
      PREVIEW_SAMPLE[layer].map(({ group, states }) => ({
        id: group,
        label: group,
        nodes: states.map((state, i) => ({
          id: `${group}-${i + 1}`,
          state,
          status: STATE_STATUS[state as StateId],
        })),
      })),
    [layer]
  );
  const slurmLook = (id: string) => lookOf(style, 'slurm', id);
  const partitionStates = LAYER_STATES.slurm
    .filter((s) => s.id !== 'none')
    .map((s) => ({ key: s.id, label: s.label }));

  return (
    <section aria-labelledby="node-map-preview-title" className="flex flex-col gap-4">
      <h3 id="node-map-preview-title" className="text-sm font-semibold">
        Preview, sample nodes
      </h3>
      <NodeGrid
        groups={groups}
        states={layerStates(style, layer)}
        legend
        showGroupCounts
        groupLayout="wrap"
        card={false}
        groupLabelCase="asWritten"
        showCounts={false}
        labels={{ groupSize: GROUP_SIZE }}
        ariaLabel={`Preview of the ${LAYER_LABELS[layer]} layer`}
      />
      {layer === 'slurm' && (
        <ul aria-label="Sample partitions" className="flex flex-col gap-2">
          {PREVIEW_PARTITIONS.map((p) => (
            <li key={p.name} className="text-xs">
              <b className="font-mono">{p.name}</b>
              <StateBar
                states={partitionStates.map((s) => ({ ...s, count: p.counts[s.key] ?? 0 }))}
                lookOf={slurmLook}
              />
            </li>
          ))}
        </ul>
      )}
      <table aria-label="Sample Hosts rows" className="text-left text-xs">
        <thead>
          <tr>
            <th scope="col">Host</th>
            <th scope="col">State</th>
            <th scope="col">Supervision</th>
            <th scope="col">Slurm</th>
          </tr>
        </thead>
        <tbody>
          {PREVIEW_HOSTS.map((h) => (
            <tr key={h.name}>
              <th scope="row" className="font-mono font-normal">
                {h.name}
              </th>
              {(
                [
                  ['fed', h.fed],
                  ['sup', h.sup],
                  ['slurm', h.slurm],
                ] as const
              ).map(([l, state]) => (
                <td key={l}>
                  <NodeStateBadgeView label={badgeLabel(l, state)} look={lookOf(style, l, state)} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
