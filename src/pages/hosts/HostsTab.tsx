import { DataTable, ErrorState, Tag, type ColumnDef } from '@sckyzo/cosmos-react';
import { CircleCheck, CircleHelp, CircleX, Wrench, type LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useRole } from '../../app/role';
import { WORST_FIRST, statesParam } from '../../app/watchList';
import { withParams } from '../../app/withParams';
import { badgeLabel } from '../../components/badgeLabel';
import { POWER_LABEL, slurmCellState } from '../../components/mapLayers';
import { NodeStateBadge } from '../../components/NodeStateBadge';
import { ToggleChip } from '../../components/ToggleChip';
import { factText, knownFacts } from '../../data/inventoryFacts';
import type { Host } from '../../data/model';
import { fold } from '../../data/nodeset';
import type { PackState } from '../../data/wire';

const STATE_CHIPS: Record<PackState, { label: string; icon: LucideIcon }> = {
  error: { label: 'Error', icon: CircleX },
  unknown: { label: 'Unknown', icon: CircleHelp },
  maintenance: { label: 'Maintenance', icon: Wrench },
  ok: { label: 'OK', icon: CircleCheck },
};

const NOT_IN_SUPERVISION = 'Not in Supervision';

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
 * link to the host pages.
 */
export function HostsTab({
  hosts,
  shown,
  states,
  group,
  nodes,
  error,
  onRetry,
}: {
  /** Every host: the chips count them all, whatever is filtered. */
  hosts: Host[];
  /** The hosts to list, or null while the members of the group are not known. */
  shown: Host[] | null;
  states: Set<PackState>;
  group: string | null;
  nodes: string[] | null;
  /** Why the members of the group could not be read. */
  error: string | null;
  onRetry: () => void;
}) {
  const { canRead } = useRole();
  const [params, setParams] = useSearchParams();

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
    return [
      {
        key: 'name',
        label: 'Host',
        render: (h) => <span className="font-mono">{h.name}</span>,
        sortable: true,
        sortValue: (h) => h.name,
        searchValue: (h) => h.name,
      },
      {
        key: 'state',
        label: 'State',
        render: (h) => <NodeStateBadge layer="fed" state={h.fed} />,
        sortable: true,
        sortValue: (h) => WORST_FIRST.indexOf(h.fed),
      },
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
      },
      {
        key: 'power',
        label: 'Power',
        render: (h) => POWER_LABEL[h.power],
        filterable: true,
        filterValue: (h) => POWER_LABEL[h.power],
        filterOptions: Object.values(POWER_LABEL),
      },
      {
        key: 'slurm',
        label: 'Slurm',
        render: (h) => {
          const state = slurmCellState(h);
          return state === 'none' ? '—' : <NodeStateBadge layer="slurm" state={state} />;
        },
        sortable: true,
        sortValue: (h) => SLURM_ORDER.indexOf(slurmCellState(h)),
        filterable: true,
        filterValue: (h) => badgeLabel('slurm', slurmCellState(h)),
        filterOptions: SLURM_ORDER.map((state) => badgeLabel('slurm', state)),
      },
    ];
  }, [hosts]);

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

  const drop = (param: 'group' | 'nodes') =>
    setParams((current) => withParams(current, [param], new URLSearchParams()), {});

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="State" className="flex flex-wrap gap-2">
          {WORST_FIRST.map((state) => (
            <ToggleChip
              key={state}
              label={`${STATE_CHIPS[state].label} (${counts[state]})`}
              icon={STATE_CHIPS[state].icon}
              pressed={states.has(state)}
              onToggle={() => toggle(state)}
            />
          ))}
        </div>
        {group !== null && (
          <Tag intent="brand" onRemove={() => drop('group')}>
            Group <span className="font-mono">{group}</span>
          </Tag>
        )}
        {nodes !== null && <Tag onRemove={() => drop('nodes')}>Nodes {fold(nodes)}</Tag>}
        {group !== null && shown !== null && (
          <span className="text-sm text-(--color-text-secondary)">
            {shown.length} of {hosts.length} hosts
          </span>
        )}
      </div>
      {error !== null ? (
        // Not the table's own error state: it centers it on the table's width, off a phone's screen.
        <ErrorState title="Could not read the groups" description={error} onRetry={onRetry} />
      ) : (
        <DataTable
          data-shortcut-filter=""
          rows={shown ?? []}
          columns={columns}
          rowKey={(h) => h.name}
          rowHref={canRead ? (h) => `/hosts/${h.name}` : undefined}
          searchValue={search}
          onSearchChange={setSearch}
          pageSize={50}
          loading={shown === null}
          emptyTitle="No host matches these filters"
          emptyDescription={`Clear the search, ${group === null ? '' : 'the group, '}the node set, the state chips or the column filters to see more.`}
        />
      )}
    </div>
  );
}
