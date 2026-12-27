import {
  DataTable,
  ErrorState,
  Tag,
  type ColumnDef,
  type DataTableSort,
} from '@sckyzo/cosmos-react';
import { CircleCheck, CircleHelp, CircleX, Wrench, type LucideIcon } from 'lucide-react';
import { useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { useRole } from '../../app/role';
import { WORST_FIRST, statesParam } from '../../app/watchList';
import { withParams } from '../../app/withParams';
import { badgeLabel } from '../../components/badgeLabel';
import {
  POWER_LABEL,
  powerCellState,
  shownSlurmState,
  slurmCellState,
} from '../../components/mapLayers';
import { NoDataYet } from '../../components/NoDataYet';
import { NodeStateBadge } from '../../components/NodeStateBadge';
import { RefreshError } from '../../components/RefreshError';
import { ToggleChip } from '../../components/ToggleChip';
import { PACK_NAMES } from '../../data/actionNames';
import { factText, knownFacts } from '../../data/inventoryFacts';
import type { Host, PackId, Snapshot } from '../../data/model';
import { HOST_LIST, noDataText, waitingForHosts } from '../../data/noData';
import { fold } from '../../data/nodeset';
import {
  hasOperation,
  hasSlurm,
  hasSupervision,
  leftOutText,
  SUMMARY_READS,
  type waitingForStates,
} from '../../data/packs';
import { readRefreshError } from '../../data/refreshError';
import { useSnapshot } from '../../data/source';
import type { PackState } from '../../data/wire';

const STATE_CHIPS: Record<PackState, { label: string; icon: LucideIcon }> = {
  error: { label: 'Error', icon: CircleX },
  unknown: { label: 'Unknown', icon: CircleHelp },
  maintenance: { label: 'Maintenance', icon: Wrench },
  ok: { label: 'OK', icon: CircleCheck },
};

const NOT_IN_SUPERVISION = 'Not in Supervision';

/** The reads whose last answer the list shows, and what each asks. */
const LIST_READS = [{ key: 'inventory', source: HOST_LIST }, ...SUMMARY_READS] as const;

/** The pack each of these columns reads. */
const COLUMN_PACKS: Partial<Record<string, PackId>> = {
  supervision: 'supervision',
  power: 'operation',
  slurm: 'slurm',
};

/** Down first, then what needs a look, then what works; a host without Slurm comes last. */
const SLURM_ORDER: ReturnType<typeof slurmCellState>[] = [
  'down',
  'unknown',
  'drain',
  'alloc',
  'mix',
  'idle',
  'none',
];

const distinct = (hosts: Host[], value: (h: Host) => string) =>
  [...new Set(hosts.map(value))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

const packBadge = (state: PackState | undefined) =>
  state === undefined ? '—' : <NodeStateBadge layer="sup" state={state} />;

/**
 * The state chips and the table of the hosts, which sorts, searches and filters. A viewer gets no
 * link to the host pages. A pack the site does not have gives no column, and a site with none no
 * state.
 */
export function HostsTab({
  hosts,
  shown,
  states,
  group,
  nodes,
  reads,
  waiting,
  sort,
  onSortChange,
  page,
  onPageChange,
  showAll,
  onShowAllChange,
  columnFilters,
  onColumnFiltersChange,
  error,
  onRetry,
  notice,
}: {
  /** Every host: the chips count them all, whatever is filtered. */
  hosts: Host[];
  /** The hosts to list, or null while the members of the group are not known. */
  shown: Host[] | null;
  states: Set<PackState>;
  group: string | null;
  nodes: string[] | null;
  reads: Snapshot['reads'];
  waiting: ReturnType<typeof waitingForStates>;
  /** The table's sort, page, "Show all" and column filters, which the page keeps while the table is away. */
  sort: DataTableSort;
  onSortChange: (sort: DataTableSort) => void;
  page: number;
  onPageChange: (page: number) => void;
  showAll: boolean;
  onShowAllChange: (showAll: boolean) => void;
  columnFilters: Record<string, Set<string>>;
  onColumnFiltersChange: (filters: Record<string, Set<string>>) => void;
  /** Why the members of the group could not be read. */
  error: string | null;
  /** Absent when asking again could not help. */
  onRetry?: () => void;
  /** What keeps the groups from this account, said over the list. */
  notice: string | null;
}) {
  const { canRead } = useRole();
  const [params, setParams] = useSearchParams();
  const supervision = useSnapshot(hasSupervision);
  const operation = useSnapshot(hasOperation);
  const slurm = useSnapshot(hasSlurm);
  const leftOut = useSnapshot(leftOutText);
  const waitingHosts = waitingForHosts(reads);
  const slurmRead = reads.slurmSummary.asOf !== null;
  const noPack = waiting === 'noPack';
  const list = useRef<HTMLDivElement>(null);
  // A tag and Retry go with the press: the list, which stays through every answer, takes the focus.
  const focusList = () => list.current?.focus({ preventScroll: true });

  const counts = useMemo(() => {
    const byState = { error: 0, unknown: 0, maintenance: 0, ok: 0 } satisfies Record<
      PackState,
      number
    >;
    for (const h of hosts) byState[h.fed] += 1;
    return byState;
  }, [hosts]);

  const columns = useMemo<ColumnDef<Host>[]>(() => {
    const known = knownFacts(hosts);
    // Never empty: the column shows only when some host has a rack.
    const rackText = (h: Host) => factText(h, 'rack', known) ?? '';
    const slurmState = (h: Host) => shownSlurmState(h, slurmRead);
    return [
      {
        key: 'name',
        label: 'Host',
        render: (h) => <span className="font-mono">{h.name}</span>,
        sortable: true,
        sortValue: (h) => h.name,
        searchValue: (h) => h.name,
      },
      ...(noPack
        ? []
        : [
            {
              key: 'state',
              label: 'State',
              render: (h) => <NodeStateBadge layer="fed" state={h.fed} />,
              sortable: true,
              sortValue: (h) => WORST_FIRST.indexOf(h.fed),
            } satisfies ColumnDef<Host>,
          ]),
      {
        key: 'group',
        label: 'Group',
        render: (h) => <span className="font-mono">{h.group}</span>,
        sortable: true,
        sortValue: (h) => h.group,
        filterable: true,
        filterValue: (h) => h.group,
        filterOptions: distinct(hosts, (h) => h.group),
      },
      ...(known.has('rack')
        ? [
            {
              key: 'rack',
              label: 'Rack',
              render: (h) => <span className="font-mono">{rackText(h)}</span>,
              sortable: true,
              // The bare rack: the table puts a null last in both orders.
              sortValue: (h) => h.rack,
              filterable: true,
              filterValue: rackText,
              filterOptions: distinct(hosts, rackText),
            } satisfies ColumnDef<Host>,
          ]
        : []),
      ...(supervision
        ? [
            {
              key: 'supervision',
              label: 'Supervision',
              render: (h) => packBadge(h.packs.supervision),
              sortable: true,
              // A host the pack does not report comes after the ones it reports as OK.
              sortValue: (h) =>
                h.packs.supervision === undefined
                  ? WORST_FIRST.length
                  : WORST_FIRST.indexOf(h.packs.supervision),
              filterable: true,
              filterValue: (h) =>
                h.packs.supervision === undefined
                  ? NOT_IN_SUPERVISION
                  : STATE_CHIPS[h.packs.supervision].label,
              filterOptions: [...WORST_FIRST.map((s) => STATE_CHIPS[s].label), NOT_IN_SUPERVISION],
            } satisfies ColumnDef<Host>,
          ]
        : []),
      ...(operation
        ? [
            {
              key: 'power',
              label: 'Power',
              render: (h) => POWER_LABEL[powerCellState(h)],
              filterable: true,
              filterValue: (h) => POWER_LABEL[powerCellState(h)],
              filterOptions: Object.values(POWER_LABEL),
            } satisfies ColumnDef<Host>,
          ]
        : []),
      ...(slurm
        ? [
            {
              key: 'slurm',
              label: 'Slurm',
              render: (h) => {
                const state = slurmState(h);
                return state === 'none' ? '—' : <NodeStateBadge layer="slurm" state={state} />;
              },
              sortable: true,
              sortValue: (h) => SLURM_ORDER.indexOf(slurmState(h)),
              filterable: true,
              filterValue: (h) => badgeLabel('slurm', slurmState(h)),
              filterOptions: SLURM_ORDER.map((state) => badgeLabel('slurm', state)),
            } satisfies ColumnDef<Host>,
          ]
        : []),
    ];
  }, [hosts, noPack, supervision, operation, slurm, slurmRead]);

  const search = params.get('q') ?? '';
  const setSearch = (q: string) =>
    setParams((current) => withParams(current, ['q'], new URLSearchParams(q === '' ? {} : { q })), {
      replace: true,
    });

  const toggle = (state: PackState) => {
    const next = new Set(states);
    if (!next.delete(state)) next.add(state);
    const param = statesParam(next);
    setParams(
      (current) =>
        withParams(current, ['state'], new URLSearchParams(param === '' ? {} : { state: param })),
      {}
    );
  };

  const drop = (param: 'group' | 'nodes') => {
    setParams((current) => withParams(current, [param], new URLSearchParams()), {});
    focusList();
  };

  // What an empty table may still be waiting for. A state that no host is in yet: the packs waited
  // for may still put one in it. A filter on the column of a pack that has never answered.
  const unread = columns
    .map(({ key }) => (columnFilters[key]?.size ? COLUMN_PACKS[key] : undefined))
    .find((pack) => pack !== undefined && reads[`${pack}Summary`].asOf === null);
  const awaited =
    states.size > 0 && shown?.length === 0 && waiting !== null && waiting !== 'noPack'
      ? waiting
      : unread === undefined
        ? null
        : { read: reads[`${unread}Summary`], source: PACK_NAMES[unread] };

  const retry =
    onRetry &&
    (() => {
      onRetry();
      focusList();
    });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {!noPack && (
          <div role="group" aria-label="State" className="flex flex-wrap gap-2">
            {WORST_FIRST.map((state) => (
              <ToggleChip
                key={state}
                // A count while the list or a pack is waited for would read its silence as none.
                label={
                  waiting === null
                    ? `${STATE_CHIPS[state].label} (${counts[state]})`
                    : STATE_CHIPS[state].label
                }
                icon={STATE_CHIPS[state].icon}
                pressed={states.has(state)}
                onToggle={() => toggle(state)}
              />
            ))}
          </div>
        )}
        {group !== null && (
          <Tag intent="brand" onRemove={() => drop('group')}>
            Group <span className="font-mono">{group}</span>
          </Tag>
        )}
        {nodes !== null && <Tag onRemove={() => drop('nodes')}>Nodes {fold(nodes)}</Tag>}
        {group !== null && shown !== null && waitingHosts === null && (
          <span className="text-sm text-(--color-text-secondary)">
            {shown.length} of {hosts.length} hosts
          </span>
        )}
      </div>
      {notice !== null && <p className="text-sm text-(--color-text-secondary)">{notice}</p>}
      {/* The banner says that its last data shows: true of its column, not of the state. */}
      {leftOut !== null && waitingHosts === null && (
        <p className="text-sm">{`State without ${leftOut}`}</p>
      )}
      {/* What the list shows may be old. A silence is left to the banner. */}
      {LIST_READS.map(({ key, source }) => (
        <RefreshError key={key} error={readRefreshError(reads[key], source)} />
      ))}
      <div
        ref={list}
        tabIndex={-1}
        role="group"
        aria-label="Host list"
        className="focus-visible:focus-indicator rounded-xl"
      >
        {waitingHosts !== null ? (
          <NoDataYet waiting={waitingHosts} />
        ) : error !== null ? (
          // Not the table's own error state: it centers it on the table's width, off a phone's screen.
          <ErrorState title="Could not read the groups" description={error} onRetry={retry} />
        ) : (
          <DataTable
            data-shortcut-filter=""
            rows={shown ?? []}
            columns={columns}
            rowKey={(h) => h.name}
            rowHref={canRead ? (h) => `/hosts/${h.name}` : undefined}
            searchValue={search}
            onSearchChange={setSearch}
            sort={sort}
            onSortChange={onSortChange}
            page={page}
            onPageChange={onPageChange}
            showAll={showAll}
            onShowAllChange={onShowAllChange}
            filters={columnFilters}
            onFiltersChange={onColumnFiltersChange}
            pageSize={50}
            loading={shown === null}
            emptyTitle={awaited === null ? 'No host matches these filters' : 'No data yet'}
            emptyDescription={
              awaited === null
                ? `Clear the search, ${group === null ? '' : 'the group, '}the node set${noPack ? '' : ', the state chips'} or the column filters to see more.`
                : noDataText(awaited)
            }
          />
        )}
      </div>
    </div>
  );
}
