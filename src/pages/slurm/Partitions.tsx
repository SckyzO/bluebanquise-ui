import {
  Card,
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
import { badgeLabel } from '../../components/badgeLabel';
import { NoDataYet } from '../../components/NoDataYet';
import { Panel } from '../../components/Panel';
import { lookOf as styleLook } from '../../components/nodeMapStyle';
import { StateMark } from '../../components/StateMark';
import { AppTable } from '../../components/table/AppTable';
import { Cut, Nothing } from '../../components/table/cells';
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

const nameOf = (r: PartitionRow) => r.name;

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

const countOf = (r: PartitionRow, state: string) =>
  r.states.find((e) => e.key === state)?.count ?? 0;

// The states of the table in the order of its columns, what works first, each as wide as its name
// with the arrow of its sort. The bar alone has the resuming nodes, which are few, and not for long.
const STATE_COLUMNS = [
  ['alloc', '7.5rem'],
  ['mix', '6.25rem'],
  ['idle', '5.625rem'],
  ['drain', '6.875rem'],
  ['down', '5.625rem'],
  ['unknown', '6.875rem'],
] as const;

/** One state of the table: a sortable column of counts, a zero shown as a dash. */
const stateColumn = ([state, width]: (typeof STATE_COLUMNS)[number]): ColumnDef<PartitionRow> => ({
  key: state,
  label: badgeLabel('slurm', state),
  align: 'end',
  width,
  sortable: true,
  sortValue: (r) => countOf(r, state),
  render: (r) => countOf(r, state) || <Nothing word="none" />,
});

/** The columns follow the style only through the bar. */
const columnsFor = (lookOf: (id: string) => MarkStyle): ColumnDef<PartitionRow>[] => [
  {
    key: 'name',
    label: 'Partition',
    width: '9.375rem',
    sortable: true,
    sortValue: nameOf,
    render: (r) => <Cut text={r.name} className="font-medium" />,
  },
  {
    key: 'states',
    label: 'States',
    render: (r) => <StateBar states={r.states} lookOf={lookOf} fill />,
  },
  {
    key: 'nodes',
    label: 'Nodes',
    align: 'end',
    width: '6.25rem',
    sortable: true,
    sortValue: (r) => r.nodes,
    render: (r) => r.nodes,
  },
  ...STATE_COLUMNS.map(stateColumn),
];

/** "64 nodes, 1 resuming, 1 drained, 2 down": how many there are, then those that do not work. */
function nodesText(r: PartitionRow): string {
  const out = (['resuming', 'drain', 'down'] as const)
    .filter((state) => countOf(r, state) > 0)
    .map((state) => `${countOf(r, state)} ${badgeLabel('slurm', state).toLowerCase()}`);
  return [`${r.nodes} ${r.nodes === 1 ? 'node' : 'nodes'}`, ...out].join(', ');
}

const phoneFor = (lookOf: (id: string) => MarkStyle) => (r: PartitionRow) => ({
  first: (
    <>
      <Cut text={r.name} className="font-medium" />
      <span className="text-xs">{nodesText(r)}</span>
    </>
  ),
  second: <StateBar states={r.states} lookOf={lookOf} fill />,
});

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
  const phone = useMemo(() => phoneFor(lookOf), [lookOf]);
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
        <AppTable
          place="card"
          aria-label="Partitions by node state"
          rows={rows}
          columns={columns}
          phone={phone}
          rowKey={nameOf}
          pagination={false}
        />
      )}
    </Panel>
  );
}
