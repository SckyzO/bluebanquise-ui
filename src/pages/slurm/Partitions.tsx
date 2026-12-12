import {
  Card,
  DataTable,
  EmptyState,
  SegmentedControl,
  type ColumnDef,
} from '@sckyzo/cosmos-react';
import { Layers } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useConfig } from '../../config';
import { legend, stateClass } from '../../components/mapLayers';
import { Panel } from '../../components/Panel';
import { useSnapshot } from '../../data/source';
import type { Snapshot } from '../../data/model';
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

// Far above any real count of partitions: the table does not page.
const NO_PAGING = 1000;

const wholeSnapshot = (s: Snapshot) => s;

/** The nodes of a partition in one bar, a segment per non-zero state, and each state in words. */
function StateBar({ states }: { states: PartitionRow['states'] }) {
  return (
    <div
      role="img"
      aria-label={
        states
          .filter((e) => e.count > 0)
          .map((e) => `${e.label} ${e.count}`)
          .join(', ') || 'No node'
      }
      className="flex h-3 w-full max-w-72 gap-0.5 overflow-hidden rounded-full"
    >
      {states
        .filter((e) => e.count > 0)
        .map((e) => (
          <div key={e.key} className={stateClass(e.key)} style={{ flexGrow: e.count }} />
        ))}
    </div>
  );
}

function PartitionCard({ name, nodes, states }: PartitionRow) {
  return (
    <section aria-label={`Partition ${name}`} className="h-full">
      <Card className="h-full">
        <Card.Body>
          <p className="mb-2 text-sm">
            <b className="font-mono">{name}</b>{' '}
            <span className="text-(--color-text-secondary)">· {nodes} nodes</span>
          </p>
          <StateBar states={states} />
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {states
              .filter((e) => e.count > 0)
              .map((e) => (
                <li key={e.key} className="inline-flex items-center gap-1.5">
                  <span aria-hidden className={`size-3 rounded-[3px] ${stateClass(e.key)}`} />
                  {e.label} <b>{e.count}</b>
                </li>
              ))}
          </ul>
        </Card.Body>
      </Card>
    </section>
  );
}

const count = (n: number) => (n === 0 ? '–' : n);

/** One state of the table: a sortable column of counts, a zero shown as a dash. */
function stateColumn(key: string, label: string): ColumnDef<PartitionRow> {
  const of = (r: PartitionRow) => r.states.find((e) => e.key === key)?.count ?? 0;
  return {
    key,
    label,
    align: 'end',
    sortable: true,
    sortValue: of,
    render: (r) => count(of(r)),
  };
}

/** The partitions as cards or as a table: the site's setting, until the user's switch says otherwise. */
export function Partitions({ rows }: { rows: PartitionRow[] }) {
  const { slurm } = useConfig();
  const snapshot = useSnapshot(wholeSnapshot);
  const [choice, setChoice] = useState(() => loadLayoutChoice(slurm));
  const layout = resolveLayout(slurm, rows.length, choice);
  const choose = (next: PartitionsLayout) => {
    saveLayoutChoice(next, slurm);
    setChoice(next);
  };
  const columns = useMemo<ColumnDef<PartitionRow>[]>(
    () => [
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
        sortable: true,
        sortValue: (r) => r.nodes,
        render: (r) => r.nodes,
      },
      {
        key: 'states',
        label: 'States',
        minWidth: '16rem',
        render: (r) => <StateBar states={r.states} />,
      },
      ...legend('slurm', snapshot, [])
        .filter((e) => e.key !== 'none')
        .map((e) => stateColumn(e.key, e.key === 'unknown' ? 'Unknown' : e.label)),
    ],
    [snapshot]
  );
  return (
    <Panel
      title="Partitions"
      sub="Nodes by Slurm state"
      action={
        <SegmentedControl
          aria-label="Partitions layout"
          size="sm"
          options={OPTIONS}
          value={layout}
          onChange={choose}
        />
      }
      flush={layout === 'table' && rows.length > 0}
    >
      {rows.length === 0 ? (
        <EmptyState icon={Layers} title="No partition in the Slurm data" />
      ) : layout === 'cards' ? (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] gap-4">
          {rows.map((r) => (
            <PartitionCard key={r.name} {...r} />
          ))}
        </div>
      ) : (
        <DataTable
          aria-label="Partitions"
          rows={rows}
          columns={columns}
          rowKey={(r) => r.name}
          pageSize={NO_PAGING}
        />
      )}
    </Panel>
  );
}
