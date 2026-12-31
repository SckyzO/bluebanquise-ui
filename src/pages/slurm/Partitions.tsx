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
import { useHasTool } from '../../app/site';
import { useNodeMapStyle } from '../../app/useNodeMapStyle';
import { useConfig } from '../../config';
import { badgeLabel } from '../../components/badgeLabel';
import { NoDataYet } from '../../components/NoDataYet';
import { Panel } from '../../components/Panel';
import { lookOf as styleLook } from '../../components/nodeMapStyle';
import { StateMark } from '../../components/StateMark';
import { AppTable } from '../../components/table/AppTable';
import { Cut, Nothing } from '../../components/table/cells';
import { countText } from '../../data/clusterSize';
import { knownJobs } from '../../data/jobsOnHosts';
import { useSnapshot } from '../../data/source';
import { countOf, outShare, type PartitionRow } from './partitions';
import {
  loadLayoutChoice,
  resolveLayout,
  saveLayoutChoice,
  type PartitionsLayout,
} from './partitionsLayout';
import { waitingIn } from './waiting';

const OPTIONS: { value: PartitionsLayout; label: string }[] = [
  { value: 'cards', label: 'Cards' },
  { value: 'table', label: 'Table' },
];

const nameOf = (r: PartitionRow) => r.name;

// More partitions than that, and the table has a search.
const SEARCH_FROM = 20;
const LABELS = { searchPlaceholder: 'Search a partition' };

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

/** A sortable column of numbers, a zero shown as a dash. */
const numberColumn = (
  key: string,
  label: string,
  width: string,
  of: (r: PartitionRow) => number,
  text: (n: number) => string = countText
): ColumnDef<PartitionRow> => ({
  key,
  label,
  align: 'end',
  width,
  sortable: true,
  sortValue: of,
  render: (r) => (of(r) === 0 ? <Nothing word="none" /> : text(of(r))),
});

const stateColumn = ([state, width]: (typeof STATE_COLUMNS)[number]) =>
  numberColumn(state, badgeLabel('slurm', state), width, (r) => countOf(r, state));

// Above the size of a mark per host: what a partition has free and what it has lost.
const LARGE_STATES = ['idle', 'drain', 'down'];

/** "8.3 %"; a share too small for that is not none. */
const shareText = (share: number) => (share < 0.001 ? '< 0.1 %' : `${(100 * share).toFixed(1)} %`);

/** The columns follow the style only through the bar. `waiting`: the pending jobs of each one. */
const columnsFor = (
  lookOf: (id: string) => MarkStyle,
  large: boolean,
  /** Some node has no state that can be said, from old data mostly: its column is not to miss. */
  hasUnknown: boolean,
  waiting: ReadonlyMap<string, number> | null
): ColumnDef<PartitionRow>[] => [
  {
    key: 'name',
    label: 'Partition',
    width: '9.375rem',
    sortable: true,
    sortValue: nameOf,
    searchValue: nameOf,
    render: (r) => <Cut text={r.name} className="font-medium" />,
  },
  {
    key: 'states',
    label: 'States',
    render: (r) => <StateBar states={r.states} lookOf={lookOf} fill />,
  },
  numberColumn('nodes', 'Nodes', '6.25rem', (r) => r.nodes),
  ...STATE_COLUMNS.filter(
    ([state]) => !large || LARGE_STATES.includes(state) || (state === 'unknown' && hasUnknown)
  ).map(stateColumn),
  ...(large ? [numberColumn('out', 'Out', '6rem', outShare, shareText)] : []),
  ...(large && waiting !== null
    ? [numberColumn('waiting', 'Jobs waiting', '9rem', (r) => waiting.get(r.name) ?? 0)]
    : []),
];

/** "64 nodes, 1 resuming, 1 drained, 2 down": how many there are, then those that do not work. */
function nodesText(r: PartitionRow): string {
  const out = (['resuming', 'drain', 'down'] as const)
    .filter((state) => countOf(r, state) > 0)
    .map((state) => `${countText(countOf(r, state))} ${badgeLabel('slurm', state).toLowerCase()}`);
  return [`${countText(r.nodes)} ${r.nodes === 1 ? 'node' : 'nodes'}`, ...out].join(', ');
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

/**
 * The partitions as cards or as a table: the site's setting, until the user's switch says otherwise.
 * In a large cluster, the table alone, the ones with the largest share of nodes out first.
 */
export function Partitions({
  rows,
  waiting,
  large,
}: {
  /** By name. */
  rows: PartitionRow[];
  /** Why there is no partition to give yet; null once there is. */
  waiting: string | null;
  large: boolean;
}) {
  const { slurm } = useConfig();
  const { style } = useNodeMapStyle();
  const lookOf = useCallback((id: string) => styleLook(style, 'slurm', id), [style]);
  const jobs = useSnapshot(knownJobs);
  const hasJobs = useHasTool('slurmrestd');
  const waitingJobs = useMemo(
    () => (large && hasJobs && jobs !== null ? waitingIn(jobs.pending) : null),
    [large, hasJobs, jobs]
  );
  const hasUnknown = rows.some((r) => countOf(r, 'unknown') > 0);
  const columns = useMemo(
    () => columnsFor(lookOf, large, hasUnknown, waitingJobs),
    [lookOf, large, hasUnknown, waitingJobs]
  );
  // Those with as many out stay by name.
  const shown = useMemo(
    () => (large ? [...rows].sort((a, b) => outShare(b) - outShare(a)) : rows),
    [large, rows]
  );
  const phone = useMemo(() => phoneFor(lookOf), [lookOf]);
  const [choice, setChoice] = useState(() => loadLayoutChoice(slurm));
  const layout = large ? 'table' : resolveLayout(slurm, rows.length, choice);
  const choose = (next: PartitionsLayout) => {
    saveLayoutChoice(next, slurm);
    setChoice(next);
  };
  return (
    <Panel
      title="Partitions"
      sub={
        large && waiting === null
          ? `${rows.length} ${rows.length === 1 ? 'partition' : 'partitions'}, those with the most nodes out first. A node can be in several.`
          : 'Nodes by Slurm state'
      }
      action={
        waiting === null && !large ? (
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
          stickyHeader="page"
          aria-label="Partitions by node state"
          rows={shown}
          columns={columns}
          phone={phone}
          rowKey={nameOf}
          pagination={large ? 'auto' : false}
          defaultSearchValue={rows.length > SEARCH_FROM ? '' : undefined}
          labels={LABELS}
          emptyTitle="No partition matches"
          emptyDescription="Clear the search to see them all."
        />
      )}
    </Panel>
  );
}
