import {
  Card,
  DataTable,
  EmptyState,
  SegmentedControl,
  NodeStateBar,
  type ColumnDef,
  type MarkStyle,
} from '@sckyzo/cosmos-react';
import { Layers } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { useNodeMapStyle } from '../../app/useNodeMapStyle';
import { useConfig } from '../../config';
import { legendStates } from '../../components/mapLayers';
import { NoDataYet } from '../../components/NoDataYet';
import { Panel } from '../../components/Panel';
import { lookOf as styleLook } from '../../components/nodeMapStyle';
import { StateMark } from '../../components/StateMark';
import type { PartitionRow } from './partitions';
import {
  loadLayoutChoice,
  resolveLayout,
  saveLayoutChoice,
  type PartitionsLayout,
} from './partitionsLayout';

const OPTIONS: { value: PartitionsLayout; label: string }[] = [
  { value: 'cards', label: 'Cards' },
  { value: 'table', label: 'Table' },
];

/**
 * The nodes of a partition in one bar, a segment per non-zero state, and each state in words.
 * It is as wide as its parent up to 18 rem, or all of it with `fill`.
 */
export function StateBar({
  states,
  lookOf,
  fill,
}: {
  states: PartitionRow['states'];
  lookOf: (id: string) => MarkStyle;
  fill?: boolean;
}) {
  return (
    <NodeStateBar
      states={states.map((e) => ({ id: e.key, label: e.label, ...lookOf(e.key) }))}
      counts={Object.fromEntries(states.map((e) => [e.key, e.count]))}
      className={fill ? undefined : 'max-w-72'}
    />
  );
}

function PartitionCard({
  name,
  nodes,
  states,
  lookOf,
}: PartitionRow & { lookOf: (id: string) => MarkStyle }) {
  return (
    <section aria-label={`Partition ${name}`} className="h-full">
      <Card className="h-full">
        <Card.Body>
          <p className="mb-2 text-sm">
            <b className="font-mono">{name}</b>{' '}
            <span className="text-(--color-text-secondary)">{nodes} nodes</span>
          </p>
          <StateBar states={states} lookOf={lookOf} />
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {states
              .filter((e) => e.count > 0)
              .map((e) => (
                <li key={e.key} className="inline-flex items-center gap-1.5">
                  <StateMark look={lookOf(e.key)} />
                  {e.label} <b>{e.count}</b>
                </li>
              ))}
          </ul>
        </Card.Body>
      </Card>
    </section>
  );
}

const count = (n: number) => (n === 0 ? '—' : n);

/** One state of the table: a sortable column of counts, a zero shown as a dash. */
function stateColumn(key: string, label: string): ColumnDef<PartitionRow> {
  const of = (r: PartitionRow) => r.states.find((e) => e.key === key)?.count ?? 0;
  return {
    key,
    label,
    align: 'end',
    // A sortable header, "Unknown" with its arrow, needs this much.
    width: '6.5rem',
    sortable: true,
    sortValue: of,
    render: (r) => count(of(r)),
  };
}

/** The columns follow the style only through the bar. */
const columnsFor = (lookOf: (id: string) => MarkStyle): ColumnDef<PartitionRow>[] => [
  {
    key: 'name',
    label: 'Partition',
    sortable: true,
    sortValue: (r) => r.name,
    render: (r) => <span className="font-mono">{r.name}</span>,
  },
  {
    key: 'nodes',
    label: 'Nodes',
    align: 'end',
    width: '5rem',
    sortable: true,
    sortValue: (r) => r.nodes,
    render: (r) => r.nodes,
  },
  {
    key: 'states',
    label: 'States',
    width: '16rem',
    render: (r) => <StateBar states={r.states} lookOf={lookOf} />,
  },
  ...legendStates('slurm')
    .filter((e) => e.key !== 'none')
    .map((e) => stateColumn(e.key, e.key === 'unknown' ? 'Unknown' : e.label)),
];

/** The partitions as cards or as a table: the site's setting, until the user's switch says otherwise. */
export function Partitions({
  rows,
  waiting,
}: {
  rows: PartitionRow[];
  /** Why there is no partition to give yet; null once there is. */
  waiting: string | null;
}) {
  const { slurm } = useConfig();
  const { style } = useNodeMapStyle();
  const lookOf = useCallback((id: string) => styleLook(style, 'slurm', id), [style]);
  const columns = useMemo(() => columnsFor(lookOf), [lookOf]);
  const [choice, setChoice] = useState(() => loadLayoutChoice(slurm));
  const layout = resolveLayout(slurm, rows.length, choice);
  const choose = (next: PartitionsLayout) => {
    saveLayoutChoice(next, slurm);
    setChoice(next);
  };
  return (
    <Panel
      title="Partitions"
      sub="Nodes by Slurm state"
      action={
        waiting === null ? (
          <SegmentedControl
            aria-label="Partitions layout"
            size="sm"
            options={OPTIONS}
            value={layout}
            onChange={choose}
          />
        ) : undefined
      }
      flush={waiting === null && layout === 'table' && rows.length > 0}
    >
      {waiting !== null ? (
        <NoDataYet waiting={waiting} />
      ) : rows.length === 0 ? (
        <EmptyState
          compact
          icon={Layers}
          title="No partition in the Slurm data"
          description="The Slurm pack lists no partition for this cluster."
        />
      ) : layout === 'cards' ? (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] gap-4">
          {rows.map((r) => (
            <PartitionCard key={r.name} {...r} lookOf={lookOf} />
          ))}
        </div>
      ) : (
        <DataTable
          aria-label="Partitions by node state"
          rows={rows}
          columns={columns}
          rowKey={(r) => r.name}
          pagination={false}
          card={false}
        />
      )}
    </Panel>
  );
}
