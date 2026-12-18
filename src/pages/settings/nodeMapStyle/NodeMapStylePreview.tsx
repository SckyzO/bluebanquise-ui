import {
  Badge,
  NodeGrid,
  SectionLabel,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  type NodeGridGroup,
} from '@sckyzo/cosmos-react';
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
          status: STATE_STATUS[state],
        })),
      })),
    [layer]
  );
  const slurmLook = (id: string) => lookOf(style, 'slurm', id);
  const partitionStates = LAYER_STATES.slurm
    .filter((s) => s.id !== 'none')
    .map((s) => ({ key: s.id, label: s.label }));

  return (
    <section
      aria-labelledby="node-map-preview-title"
      className="flex flex-col gap-6 rounded-xl border border-(--color-border) bg-(--color-bg-base) p-6"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 id="node-map-preview-title" className="text-sm font-semibold">
          Preview
        </h3>
        <Badge size="sm">Sample nodes, not live data</Badge>
      </div>
      <div className="flex flex-col gap-3">
        <SectionLabel as="h4">Node map, {LAYER_LABELS[layer]} layer</SectionLabel>
        <NodeGrid
          groups={groups}
          states={layerStates(style, layer)}
          legend
          showGroupCounts
          groupLayout="stack"
          card
          groupLabelCase="asWritten"
          showCounts={false}
          labels={{ groupSize: GROUP_SIZE }}
          ariaLabel={`Preview of the ${LAYER_LABELS[layer]} layer`}
        />
      </div>
      {layer === 'slurm' && (
        <div className="flex flex-col gap-3">
          <SectionLabel as="h4">Partitions</SectionLabel>
          <ul
            aria-label="Sample partitions"
            className="@container flex flex-col gap-4 rounded-xl border border-(--color-border) bg-(--color-bg-elevated) p-5"
          >
            {PREVIEW_PARTITIONS.map((p) => {
              const total = Object.values(p.counts).reduce((a, b) => a + b, 0);
              return (
                <li
                  key={p.name}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 text-sm @md:grid-cols-[6rem_minmax(0,1fr)_5rem]"
                >
                  <span className="font-mono">{p.name}</span>
                  {/* Under the name on a narrow container, between name and total on a wide one. */}
                  <div className="order-last col-span-2 min-w-0 @md:order-none @md:col-span-1">
                    <StateBar
                      fill
                      states={partitionStates.map((s) => ({ ...s, count: p.counts[s.key] ?? 0 }))}
                      lookOf={slurmLook}
                    />
                  </div>
                  <span className="text-right text-(--color-text-secondary)">{total} nodes</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <div className="flex flex-col gap-3">
        <SectionLabel as="h4">Hosts table badges</SectionLabel>
        <Table aria-label="Sample Hosts rows">
          <TableHead>
            <TableRow>
              <TableHeaderCell>Host</TableHeaderCell>
              <TableHeaderCell>Federated</TableHeaderCell>
              <TableHeaderCell>Supervision</TableHeaderCell>
              <TableHeaderCell>Slurm</TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {PREVIEW_HOSTS.map((h) => (
              <TableRow key={h.name}>
                <TableCell className="font-mono">{h.name}</TableCell>
                {(
                  [
                    ['fed', h.fed],
                    ['sup', h.sup],
                    ['slurm', h.slurm],
                  ] as const
                ).map(([l, state]) => (
                  <TableCell key={l}>
                    <NodeStateBadgeView
                      label={badgeLabel(l, state)}
                      look={lookOf(style, l, state)}
                    />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
